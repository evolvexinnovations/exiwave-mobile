# ------------------------------------------------------------------ M-08: WAF for the public ALB
#
# PREPARED, NOT APPLIED. This file is written for review only — it has not been run through
# `terraform plan` or `terraform apply` against real AWS infrastructure, and must not be until the
# owner explicitly approves it (it adds an ongoing AWS cost: see the cost note at the bottom).
#
# What this adds: an AWS WAFv2 Web ACL, attached to the existing public ALB (aws_lb.public, main.tf),
# combining AWS Managed Rule Groups with a rate-based rule. It's a second, independent layer in front
# of the app-level protections (the OTP/login rate limiter fixed under H-01, and the account lockout
# logic in AuthService) — a flood or scripted attack is slowed or blocked at the edge before it ever
# reaches an ECS task, and WAF sees the same true client IP that H-01 made getRemoteAddr() trustworthy
# for, so the rate-based rule below cannot be defeated by an X-Forwarded-For forgery either.
#
# Scope is REGIONAL because this protects an Application Load Balancer, not CloudFront: a REGIONAL
# Web ACL lives in the same AWS region as the resource it protects (var.region) and associates via
# aws_wafv2_web_acl_association. (A CLOUDFRONT-scope ACL, which this is not, would have to be created
# in us-east-1 regardless of the distribution's region, and attaches via the distribution's own
# web_acl_id attribute instead of a separate association resource — out of scope here; see the note
# at the bottom about web.tf's CloudFront distributions.)

resource "aws_wafv2_web_acl" "public_alb" {
  name        = "${local.name}-alb-waf"
  description = "Edge protection for the ${local.name} public ALB: managed rule groups + a per-IP rate limit."
  scope       = "REGIONAL"

  default_action {
    allow {}
  }

  # --- AWS Managed Rule Groups -------------------------------------------------
  # Each is deployed in COUNT mode here (visible in CloudWatch/logs but not blocking) so the first
  # review of this file can watch what it *would* have blocked against real traffic before anyone
  # flips it to actually block. Flip override_action to `none {}` per rule once that's been checked.

  rule {
    name     = "aws-common-rule-set"
    priority = 1
    override_action {
      count {}
    }
    statement {
      managed_rule_group_statement {
        name        = "AWSManagedRulesCommonRuleSet"
        vendor_name = "AWS"
      }
    }
    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "${local.name}-common-rule-set"
      sampled_requests_enabled   = true
    }
  }

  rule {
    name     = "aws-known-bad-inputs"
    priority = 2
    override_action {
      count {}
    }
    statement {
      managed_rule_group_statement {
        name        = "AWSManagedRulesKnownBadInputsRuleSet"
        vendor_name = "AWS"
      }
    }
    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "${local.name}-known-bad-inputs"
      sampled_requests_enabled   = true
    }
  }

  rule {
    name     = "aws-ip-reputation"
    priority = 3
    override_action {
      count {}
    }
    statement {
      managed_rule_group_statement {
        name        = "AWSManagedRulesAmazonIpReputationList"
        vendor_name = "AWS"
      }
    }
    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "${local.name}-ip-reputation"
      sampled_requests_enabled   = true
    }
  }

  # --- Rate-based rules ---------------------------------------------------------
  # These start in blocking mode (not COUNT): a genuine client has no legitimate reason to send this
  # many requests to these specific paths in 5 minutes, so there's little false-positive risk, unlike
  # the broad managed rule groups above. Limits are per real client IP (WAF resolves this itself; it
  # does not rely on X-Forwarded-For at all, so H-01-style spoofing does not help an attacker here).

  rule {
    name     = "rate-limit-auth-endpoints"
    priority = 10
    action {
      block {}
    }
    statement {
      rate_based_statement {
        limit                 = var.waf_auth_per_ip_limit # requests / 5 min / IP across /api/v1/auth/* (shared carrier IPs: see variable)
        aggregate_key_type    = "IP"
        scope_down_statement {
          byte_match_statement {
            field_to_match {
              uri_path {}
            }
            positional_constraint = "STARTS_WITH"
            search_string         = "/api/v1/auth/"
            text_transformation {
              priority = 0
              type     = "LOWERCASE"
            }
          }
        }
      }
    }
    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "${local.name}-rate-limit-auth"
      sampled_requests_enabled   = true
    }
  }

  rule {
    name     = "rate-limit-link-endpoints"
    priority = 11
    action {
      block {}
    }
    statement {
      rate_based_statement {
        limit              = 300 # requests / 5 min / IP across all of /api/v1/link/* (device-linking QR flow)
        aggregate_key_type = "IP"
        scope_down_statement {
          byte_match_statement {
            field_to_match {
              uri_path {}
            }
            positional_constraint = "STARTS_WITH"
            search_string         = "/api/v1/link/"
            text_transformation {
              priority = 0
              type     = "LOWERCASE"
            }
          }
        }
      }
    }
    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "${local.name}-rate-limit-link"
      sampled_requests_enabled   = true
    }
  }

  # 29 Dec (two-phone test): the old flood rule counted per IP (3000 / 5 min). Indian mobile networks put
  # thousands of people behind one shared IP (carrier-grade NAT), so it blocked real users — it blocked our own
  # two test phones on one hotspot. Now:
  #  - per signed-in user (the Authorization header; each person's token is its own bucket), and
  #  - a much higher per-IP ceiling only as a last-resort flood guard.
  # Requests without a token (sign-in, OTP, link) are still limited per IP by the two rules above.
  rule {
    name     = "rate-limit-overall"
    priority = 12
    action {
      block {}
    }
    statement {
      rate_based_statement {
        limit              = var.waf_per_user_limit # requests / 5 min / signed-in user (token), any path
        aggregate_key_type = "CUSTOM_KEYS"
        custom_key {
          header {
            name = "authorization"
            text_transformation {
              priority = 0
              type     = "NONE"
            }
          }
        }
      }
    }
    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "${local.name}-rate-limit-overall"
      sampled_requests_enabled   = true
    }
  }

  rule {
    name     = "rate-limit-ip-flood"
    priority = 13
    action {
      block {}
    }
    statement {
      rate_based_statement {
        limit              = var.waf_per_ip_flood_limit # requests / 5 min / IP: only a real flood reaches this
        aggregate_key_type = "IP"
      }
    }
    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "${local.name}-rate-limit-ip-flood"
      sampled_requests_enabled   = true
    }
  }

  visibility_config {
    cloudwatch_metrics_enabled = true
    metric_name                = "${local.name}-alb-waf"
    sampled_requests_enabled   = true
  }
}

resource "aws_wafv2_web_acl_association" "public_alb" {
  resource_arn = aws_lb.public.arn
  web_acl_arn  = aws_wafv2_web_acl.public_alb.arn
}

# --- Not included here --------------------------------------------------------
# web.tf's CloudFront distributions (web.exiwave.org / www.exiwave.org) are a separate, CLOUDFRONT-
# scope Web ACL in us-east-1, attached via the distribution's own `web_acl_id`, not this association
# resource. The original M-08 finding and the owner's approval covered the ALB; the marketing/web
# CloudFront front end is lower risk (static content, no auth endpoints) and is left as a distinct,
# separately-scoped follow-up if the owner wants it too.
#
# --- Rollout plan once the owner approves applying this ----------------------
# 1. `terraform plan` and review — this changes nothing else (no other resource is touched).
# 2. `terraform apply` with the three managed rule groups still in `count {}` mode.
# 3. Watch CloudWatch metrics / WAF sampled requests for a few days against real traffic.
# 4. Switch each managed rule group's `override_action` from `count {}` to `none {}` once satisfied
#    it isn't flagging legitimate ExiWave traffic (the rate-based rules are already blocking from
#    the start — see note above on why that's lower-risk).
#
# --- Cost -----------------------------------------------------------------------
# WAFv2 pricing (us rates, check your region): ~$5/month per Web ACL + ~$1/month per rule (7 rules
# here: 3 managed groups + 4 rate-based rules ≈ $7) + $0.60 per million requests inspected. For
# ExiWave's current traffic this is roughly USD 10-20/month — small, but it is a new recurring AWS
# charge, which is why this was prepared for review rather than applied directly.

variable "waf_per_user_limit" {
  description = "Requests per 5 minutes one signed-in user (one token) may make before the firewall blocks them."
  type        = number
  default     = 3000
}

variable "waf_per_ip_flood_limit" {
  description = "Requests per 5 minutes from one IP before the firewall blocks it. High on purpose: mobile carriers share IPs."
  type        = number
  default     = 50000
}

variable "waf_auth_per_ip_limit" {
  description = "Sign-in/OTP requests per 5 minutes from one IP. Was 300; at launch many people sign up behind one shared carrier IP. The backend still limits OTPs per phone number."
  type        = number
  default     = 1500
}
