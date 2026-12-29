# Public ExiWave website (marketing / product pages) at https://www.exiwave.org (+ exiwave.org → www).
# The web APP (chat companion, device linking, Connect / Admin Console) is separate: see app.tf
# (https://web.exiwave.org).
#
#   Browser ──► CloudFront (TLS, HTTP/2+3, security headers, apex→www redirect)
#                  └──► S3 (private bucket, read only through Origin Access Control)
#
# Enabled when var.web_domain is set AND Terraform manages DNS (var.domain_name, Route 53 zone).
# Deploy: exiwave-web/scripts/deploy-site.ps1 (uploads exiwave-web/site/).

variable "web_domain" {
  type        = string
  default     = ""
  description = "Host name of the public website, e.g. \"www.exiwave.org\". Empty = no website resources."
}

variable "web_redirect_apex" {
  type        = bool
  default     = true
  description = "Also serve the bare domain (exiwave.org) and 301-redirect it to web_domain."
}

variable "web_github_subject" {
  type        = string
  default     = ""
  description = "OIDC 'sub' prefix allowed to deploy the web app from GitHub Actions, e.g. \"repo:evolvexinnovations@189187012/exiwave-web@<repo-id>:*\". Empty = no CI role (deploy with the script)."
}

locals {
  web_enabled = local.manage_dns && var.web_domain != ""
  web_aliases = local.web_enabled ? (var.web_redirect_apex ? [var.web_domain, var.domain_name] : [var.web_domain]) : []
  # The API host the browser talks to (REST + STOMP WebSocket); used in the Content-Security-Policy.
  web_api_origin = local.manage_dns ? "${var.api_subdomain}.${var.domain_name}" : "api.exiwave.org"
}

# ------------------------------------------------------------------ storage
resource "aws_s3_bucket" "web" {
  count  = local.web_enabled ? 1 : 0
  bucket = "${local.name}-web-${data.aws_caller_identity.current.account_id}"
}

resource "aws_s3_bucket_ownership_controls" "web" {
  count  = local.web_enabled ? 1 : 0
  bucket = aws_s3_bucket.web[0].id
  rule { object_ownership = "BucketOwnerEnforced" }
}

resource "aws_s3_bucket_public_access_block" "web" {
  count                   = local.web_enabled ? 1 : 0
  bucket                  = aws_s3_bucket.web[0].id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "web" {
  count  = local.web_enabled ? 1 : 0
  bucket = aws_s3_bucket.web[0].id
  rule {
    apply_server_side_encryption_by_default { sse_algorithm = "AES256" }
  }
}

# Versioning keeps the previous build's files, so a bad deploy can be rolled back.
resource "aws_s3_bucket_versioning" "web" {
  count  = local.web_enabled ? 1 : 0
  bucket = aws_s3_bucket.web[0].id
  versioning_configuration { status = "Enabled" }
}

resource "aws_s3_bucket_lifecycle_configuration" "web" {
  count  = local.web_enabled ? 1 : 0
  bucket = aws_s3_bucket.web[0].id
  rule {
    id     = "expire-old-builds"
    status = "Enabled"
    filter {}
    noncurrent_version_expiration { noncurrent_days = 30 }
  }
}

resource "aws_cloudfront_origin_access_control" "web" {
  count                             = local.web_enabled ? 1 : 0
  name                              = "${local.name}-web"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_s3_bucket_policy" "web" {
  count  = local.web_enabled ? 1 : 0
  bucket = aws_s3_bucket.web[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "CloudFrontReadOnly"
      Effect    = "Allow"
      Principal = { Service = "cloudfront.amazonaws.com" }
      Action    = "s3:GetObject"
      Resource  = "${aws_s3_bucket.web[0].arn}/*"
      Condition = { StringEquals = { "AWS:SourceArn" = aws_cloudfront_distribution.web[0].arn } }
    }]
  })
  depends_on = [aws_s3_bucket_public_access_block.web]
}

# ------------------------------------------------------------------ certificate (us-east-1)
resource "aws_acm_certificate" "web" {
  count                     = local.web_enabled ? 1 : 0
  provider                  = aws.us_east_1
  domain_name               = var.web_domain
  subject_alternative_names = var.web_redirect_apex ? [var.domain_name] : []
  validation_method         = "DNS"
  lifecycle { create_before_destroy = true }
}

resource "aws_route53_record" "web_cert_validation" {
  for_each = local.web_enabled ? {
    for dvo in aws_acm_certificate.web[0].domain_validation_options : dvo.domain_name => {
      name = dvo.resource_record_name, type = dvo.resource_record_type, record = dvo.resource_record_value
    }
  } : {}
  zone_id         = data.aws_route53_zone.primary[0].zone_id
  name            = each.value.name
  type            = each.value.type
  records         = [each.value.record]
  ttl             = 60
  allow_overwrite = true
}

resource "aws_acm_certificate_validation" "web" {
  count                   = local.web_enabled ? 1 : 0
  provider                = aws.us_east_1
  certificate_arn         = aws_acm_certificate.web[0].arn
  validation_record_fqdns = [for r in aws_route53_record.web_cert_validation : r.fqdn]
}

# ------------------------------------------------------------------ edge behaviour
# Edge request handling for the website (www):
#  - exiwave.org/anything -> https://www.exiwave.org/anything (when web_redirect_apex; keeps the #/route).
#  - /console -> /console/ (the ExiWave Connect / Admin console, a separate build under /console/).
#  - /call/<token>, /channel/<id> and /g/<token> (shared links) serve the home page, which shows the "open in app" card.
#  - any path ending in "/" serves that folder's index.html (S3 REST origins have no directory index).
resource "aws_cloudfront_function" "web_redirect" {
  count   = local.web_enabled ? 1 : 0
  name    = "${local.name}-web-apex-redirect"
  runtime = "cloudfront-js-2.0"
  publish = true
  code    = <<-JS
    function handler(event) {
      var req = event.request;
      var host = req.headers.host && req.headers.host.value;
      var qs = Object.keys(req.querystring).map(function (k) { return k + '=' + req.querystring[k].value; }).join('&');
      // 29 Dec (tester row 41: "Couldn't use a passkey"): passkeys use exiwave.org as their domain, and Android checks
      // https://exiwave.org/.well-known/assetlinks.json to trust the app for it - WITHOUT following redirects. So the
      // /.well-known/ files are served on the bare domain too; everything else still moves to www.
      if (${var.web_redirect_apex ? "true" : "false"} && host === '${var.domain_name}' && req.uri.indexOf('/.well-known/') !== 0) {
        return { statusCode: 301, statusDescription: 'Moved Permanently',
                 headers: { location: { value: 'https://${var.web_domain}' + req.uri + (qs ? '?' + qs : '') } } };
      }
      if (req.uri === '/console') {
        return { statusCode: 301, statusDescription: 'Moved Permanently',
                 headers: { location: { value: '/console/' + (qs ? '?' + qs : '') } } };
      }
      // Shared links (/call/<token>, /channel/<id>, /g/<token> group invites) are answered by the home page
      // (assets/links.js reads the path). /g/ was missing, so invite links showed the 404 page (15 Dec, TC9).
      if (/^\/(call|channel|g)\/[^\/]+\/?$/.test(req.uri)) {
        req.uri = '/index.html';
        return req;
      }
      if (req.uri.length > 1 && req.uri.charAt(req.uri.length - 1) === '/') {
        req.uri = req.uri + 'index.html';
      }
      return req;
    }
  JS
}

# index.html is uploaded with Cache-Control: no-cache, hashed assets with max-age=1y,immutable;
# this policy honours those headers (min TTL 0).
resource "aws_cloudfront_cache_policy" "web" {
  count       = local.web_enabled ? 1 : 0
  name        = "${local.name}-web"
  min_ttl     = 0
  default_ttl = 3600
  max_ttl     = 31536000
  parameters_in_cache_key_and_forwarded_to_origin {
    enable_accept_encoding_brotli = true
    enable_accept_encoding_gzip   = true
    cookies_config { cookie_behavior = "none" }
    headers_config { header_behavior = "none" }
    query_strings_config { query_string_behavior = "none" }
  }
}

resource "aws_cloudfront_response_headers_policy" "web" {
  count = local.web_enabled ? 1 : 0
  name  = "${local.name}-web-security"
  security_headers_config {
    strict_transport_security {
      access_control_max_age_sec = 31536000
      include_subdomains         = true
      preload                    = false
      override                   = true
    }
    content_type_options { override = true }
    frame_options {
      frame_option = "DENY"
      override     = true
    }
    referrer_policy {
      referrer_policy = "no-referrer"
      override        = true
    }
    content_security_policy {
      override = true
      content_security_policy = join("; ", [
        "default-src 'self'",
        # Razorpay Checkout (business plan payments in the console at /console/)
        "script-src 'self' https://checkout.razorpay.com",
        # React / React Flow set inline style attributes. Fonts are self-hosted (@fontsource/inter).
        "style-src 'self' 'unsafe-inline'",
        "font-src 'self' data:",
        "img-src 'self' data: blob: https://*.razorpay.com",
        "media-src 'self' blob:",
        # The console at /console/ calls the ExiWave API (REST + realtime websocket) and Razorpay Checkout.
        "connect-src 'self' https://${local.web_api_origin} wss://${local.web_api_origin} https://api.razorpay.com https://lumberjack.razorpay.com",
        "frame-src https://api.razorpay.com https://checkout.razorpay.com",
        "worker-src 'self' blob:",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "object-src 'none'",
      ])
    }
  }
  custom_headers_config {
    items {
      header   = "Permissions-Policy"
      value    = "camera=(), microphone=(), geolocation=(), payment=(self \"https://api.razorpay.com\")"
      override = true
    }
  }
}

resource "aws_cloudfront_distribution" "web" {
  count               = local.web_enabled ? 1 : 0
  enabled             = true
  is_ipv6_enabled     = true
  http_version        = "http2and3"
  comment             = "ExiWave website (${var.web_domain})"
  default_root_object = "index.html"
  aliases             = local.web_aliases
  price_class         = "PriceClass_200" # includes India / Asia edge locations

  origin {
    origin_id                = "web-s3"
    domain_name              = aws_s3_bucket.web[0].bucket_regional_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.web[0].id
  }

  default_cache_behavior {
    target_origin_id           = "web-s3"
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD", "OPTIONS"]
    cached_methods             = ["GET", "HEAD"]
    compress                   = true
    cache_policy_id            = aws_cloudfront_cache_policy.web[0].id
    response_headers_policy_id = aws_cloudfront_response_headers_policy.web[0].id
    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.web_redirect[0].arn
    }
  }

  # Unknown paths get the "Page not found" page with a real 404 status, so search engines don't index them as copies
  # of the home page. (S3 behind origin access control answers 403 for a missing file.) Shared /call/ and /channel/
  # links are rewritten to the home page by the edge function above, so they still work.
  custom_error_response {
    error_code            = 403
    response_code         = 404
    response_page_path    = "/404.html"
    error_caching_min_ttl = 60
  }
  custom_error_response {
    error_code            = 404
    response_code         = 404
    response_page_path    = "/404.html"
    error_caching_min_ttl = 60
  }

  restrictions {
    geo_restriction { restriction_type = "none" }
  }

  viewer_certificate {
    acm_certificate_arn      = aws_acm_certificate_validation.web[0].certificate_arn
    ssl_support_method       = "sni-only"
    minimum_protocol_version = "TLSv1.2_2021"
  }
}

# ------------------------------------------------------------------ DNS
resource "aws_route53_record" "web" {
  for_each = local.web_enabled ? { for pair in setproduct(local.web_aliases, ["A", "AAAA"]) : "${pair[0]}-${pair[1]}" => { name = pair[0], type = pair[1] } } : {}
  zone_id  = data.aws_route53_zone.primary[0].zone_id
  name     = each.value.name
  type     = each.value.type
  alias {
    name                   = aws_cloudfront_distribution.web[0].domain_name
    zone_id                = aws_cloudfront_distribution.web[0].hosted_zone_id
    evaluate_target_health = false
  }
}

# ------------------------------------------------------------------ CI deploy role (optional)
resource "aws_iam_role" "web_deploy" {
  count = local.web_enabled && var.web_github_subject != "" ? 1 : 0
  name  = "${local.name}-web-deploy"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect    = "Allow"
        Principal = { Federated = data.aws_iam_openid_connect_provider.github.arn }
        Action    = "sts:AssumeRoleWithWebIdentity"
        Condition = {
          StringEquals = { "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com" }
          StringLike   = { "token.actions.githubusercontent.com:sub" = var.web_github_subject }
        }
      },
      # ExiGit (owner decision 2026-12-14): Exiwave-web's deploy run by ExiGit. Its job host's
      # sandbox host assumes this role for one step of one job, bound by the job host's grant to
      # the Exiwave-web repository's ExiGit ID, refs/heads/main, the deploy job and the production
      # environment, and hands that step alone short-lived credentials inside its VM. Sessions are
      # named exigit-job-<job id>-a<attempt>. Remove the GitHub statement above at the cut-over.
      {
        Sid       = "ExiGitJobHostOnly"
        Effect    = "Allow"
        Principal = { AWS = var.exigit_job_host_role_arn }
        Action    = "sts:AssumeRole"
        Condition = { StringLike = { "sts:RoleSessionName" = "exigit-job-*" } }
      },
    ]
  })
}

resource "aws_iam_role_policy" "web_deploy" {
  count = local.web_enabled && var.web_github_subject != "" ? 1 : 0
  role  = aws_iam_role.web_deploy[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["s3:ListBucket"], Resource = aws_s3_bucket.web[0].arn },
      { Effect = "Allow", Action = ["s3:PutObject", "s3:DeleteObject", "s3:GetObject"], Resource = "${aws_s3_bucket.web[0].arn}/*" },
      { Effect = "Allow", Action = ["cloudfront:CreateInvalidation", "cloudfront:GetInvalidation"], Resource = aws_cloudfront_distribution.web[0].arn },
    ]
  })
}

# ------------------------------------------------------------------ outputs
output "web_url" { value = local.web_enabled ? "https://${var.web_domain}" : null }
output "web_bucket" { value = local.web_enabled ? aws_s3_bucket.web[0].bucket : null }
output "web_distribution_id" { value = local.web_enabled ? aws_cloudfront_distribution.web[0].id : null }
output "web_deploy_role_arn" { value = length(aws_iam_role.web_deploy) > 0 ? aws_iam_role.web_deploy[0].arn : null }
