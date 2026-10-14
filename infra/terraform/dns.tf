# HTTPS certificate and DNS.
#
# When var.domain_name is set (and its Route 53 hosted zone exists), Terraform:
#   1. requests an ACM certificate for <api_subdomain>.<domain_name>,
#   2. writes the DNS validation records into the zone,
#   3. waits for ACM to validate, and
#   4. points <api_subdomain>.<domain_name> at the ALB with an alias record.
# The HTTPS listener then uses this certificate (see local.https_certificate_arn in main.tf).
#
# When var.domain_name is empty, none of this is created and the listener uses
# var.certificate_arn, which you supply yourself. The ACM certificate MUST live in var.region
# (ap-south-1) because an ALB can only use a certificate from its own region.

locals {
  manage_dns  = var.domain_name != ""
  api_fqdn    = local.manage_dns ? "${var.api_subdomain}.${var.domain_name}" : ""
  # The listener uses the Terraform-managed cert when a domain is configured, otherwise the supplied ARN.
  https_certificate_arn = local.manage_dns ? one(aws_acm_certificate_validation.api[*].certificate_arn) : var.certificate_arn
}

data "aws_route53_zone" "primary" {
  count        = local.manage_dns ? 1 : 0
  name         = "${var.domain_name}."
  private_zone = false
}

resource "aws_acm_certificate" "api" {
  count             = local.manage_dns ? 1 : 0
  domain_name       = local.api_fqdn
  validation_method = "DNS"
  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_route53_record" "cert_validation" {
  for_each = local.manage_dns ? {
    for dvo in aws_acm_certificate.api[0].domain_validation_options : dvo.domain_name => {
      name   = dvo.resource_record_name
      type   = dvo.resource_record_type
      record = dvo.resource_record_value
    }
  } : {}
  zone_id         = data.aws_route53_zone.primary[0].zone_id
  name            = each.value.name
  type            = each.value.type
  records         = [each.value.record]
  ttl             = 60
  allow_overwrite = true
}

resource "aws_acm_certificate_validation" "api" {
  count                   = local.manage_dns ? 1 : 0
  certificate_arn         = aws_acm_certificate.api[0].arn
  validation_record_fqdns = [for r in aws_route53_record.cert_validation : r.fqdn]
}

# api.exiwave.com -> ALB
resource "aws_route53_record" "api" {
  count   = local.manage_dns ? 1 : 0
  zone_id = data.aws_route53_zone.primary[0].zone_id
  name    = local.api_fqdn
  type    = "A"
  alias {
    name                   = aws_lb.public.dns_name
    zone_id                = aws_lb.public.zone_id
    evaluate_target_health = true
  }
}
