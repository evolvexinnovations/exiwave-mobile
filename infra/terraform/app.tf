# ExiWave Web APP at https://web.exiwave.org — chat companion (QR device linking, E2EE chat) and the
# ExiWave Connect / Admin Console (#/console). Separate from the public website (web.tf, www.exiwave.org)
# so the app gets its own origin, its own CSP (allows the API) and independent deploys.
#
#   Browser ──► CloudFront (TLS, HTTP/2+3, security headers) ──► S3 (private, Origin Access Control)
#
# The SPA uses hash routes (#/admin, #/connect/...), so no rewrites are needed; 403/404 fall back to
# index.html. Deploy: exiwave-web/scripts/deploy-prod.ps1 (or .github/workflows/deploy.yml).

variable "app_domain" {
  type        = string
  default     = ""
  description = "Host name of the web app, e.g. \"web.exiwave.org\". Empty = no app hosting resources."
}

locals {
  app_enabled = local.manage_dns && var.app_domain != ""
}

# ------------------------------------------------------------------ storage
resource "aws_s3_bucket" "app" {
  count  = local.app_enabled ? 1 : 0
  bucket = "${local.name}-app-${data.aws_caller_identity.current.account_id}"
}

resource "aws_s3_bucket_ownership_controls" "app" {
  count  = local.app_enabled ? 1 : 0
  bucket = aws_s3_bucket.app[0].id
  rule { object_ownership = "BucketOwnerEnforced" }
}

resource "aws_s3_bucket_public_access_block" "app" {
  count                   = local.app_enabled ? 1 : 0
  bucket                  = aws_s3_bucket.app[0].id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "app" {
  count  = local.app_enabled ? 1 : 0
  bucket = aws_s3_bucket.app[0].id
  rule {
    apply_server_side_encryption_by_default { sse_algorithm = "AES256" }
  }
}

resource "aws_s3_bucket_versioning" "app" {
  count  = local.app_enabled ? 1 : 0
  bucket = aws_s3_bucket.app[0].id
  versioning_configuration { status = "Enabled" }
}

resource "aws_s3_bucket_lifecycle_configuration" "app" {
  count  = local.app_enabled ? 1 : 0
  bucket = aws_s3_bucket.app[0].id
  rule {
    id     = "expire-old-builds"
    status = "Enabled"
    filter {}
    noncurrent_version_expiration { noncurrent_days = 30 }
  }
}

# 10 Dec: the super-admin announcement's optional image/video (Status + Chat legs only, not Channel
# post - see AppAdminService.postAnnouncement / OfficialMediaStore). This account's broadcast content is
# deliberately plaintext (same precedent as its already-unencrypted announcement text), so unlike the
# private `transfers` bucket, objects under official/* here are served back out through this bucket's own
# CloudFront distribution at https://<app_domain>/official/... with no expiry - chat history is permanent.
# The console's browser uploads the bytes directly via a presigned PUT the API hands out, hence the CORS.
resource "aws_s3_bucket_cors_configuration" "app" {
  count  = local.app_enabled ? 1 : 0
  bucket = aws_s3_bucket.app[0].id
  cors_rule {
    allowed_methods = ["PUT", "GET"]
    allowed_origins = [for o in split(",", var.allowed_origins) : trimspace(o) if trimspace(o) != ""]
    allowed_headers = ["*"]
    expose_headers  = ["ETag"]
    max_age_seconds = 3000
  }
}

# The API (ECS task role) may only write/read under official/* - it never touches the site's own build output.
resource "aws_iam_role_policy" "task_official_media" {
  count = local.app_enabled ? 1 : 0
  role  = aws_iam_role.task.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["s3:PutObject", "s3:GetObject"]
      Resource = "${aws_s3_bucket.app[0].arn}/official/*"
    }]
  })
}

resource "aws_cloudfront_origin_access_control" "app" {
  count                             = local.app_enabled ? 1 : 0
  name                              = "${local.name}-app"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_s3_bucket_policy" "app" {
  count  = local.app_enabled ? 1 : 0
  bucket = aws_s3_bucket.app[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "CloudFrontReadOnly"
      Effect    = "Allow"
      Principal = { Service = "cloudfront.amazonaws.com" }
      Action    = "s3:GetObject"
      Resource  = "${aws_s3_bucket.app[0].arn}/*"
      Condition = { StringEquals = { "AWS:SourceArn" = aws_cloudfront_distribution.app[0].arn } }
    }]
  })
  depends_on = [aws_s3_bucket_public_access_block.app]
}

# ------------------------------------------------------------------ certificate (us-east-1)
resource "aws_acm_certificate" "app" {
  count             = local.app_enabled ? 1 : 0
  provider          = aws.us_east_1
  domain_name       = var.app_domain
  validation_method = "DNS"
  lifecycle { create_before_destroy = true }
}

resource "aws_route53_record" "app_cert_validation" {
  for_each = local.app_enabled ? {
    for dvo in aws_acm_certificate.app[0].domain_validation_options : dvo.domain_name => {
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

resource "aws_acm_certificate_validation" "app" {
  count                   = local.app_enabled ? 1 : 0
  provider                = aws.us_east_1
  certificate_arn         = aws_acm_certificate.app[0].arn
  validation_record_fqdns = [for r in aws_route53_record.app_cert_validation : r.fqdn]
}

# ------------------------------------------------------------------ edge behaviour
resource "aws_cloudfront_cache_policy" "app" {
  count       = local.app_enabled ? 1 : 0
  name        = "${local.name}-app"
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

resource "aws_cloudfront_response_headers_policy" "app" {
  count = local.app_enabled ? 1 : 0
  name  = "${local.name}-app-security"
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
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'", # React / React Flow inline style attributes; fonts are self-hosted
        "font-src 'self' data:",
        # GIF grid previews (the chosen GIF is re-sent end-to-end encrypted) and live-location map tiles.
        "img-src 'self' data: blob: https://*.giphy.com https://tile.openstreetmap.org",
        "media-src 'self' blob: https://*.giphy.com",
        # LiveKit (calls + screen share from ExiWave Web) and downloading the picked GIF before sending it.
        "connect-src 'self' https://${local.web_api_origin} wss://${local.web_api_origin} wss://*.livekit.cloud https://*.livekit.cloud https://*.giphy.com",
        "worker-src 'self' blob:",
        # Shared YouTube / Instagram / Spotify … links play in the chat with each service's official player
        # (loaded only when someone taps Play). Keep in sync with EMBED_FRAME_HOSTS in the web app (src/lib/embeds.ts).
        "frame-src https://www.youtube-nocookie.com https://www.instagram.com https://open.spotify.com https://player.vimeo.com https://w.soundcloud.com https://www.dailymotion.com https://embed.music.apple.com https://www.facebook.com",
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
      # Calls need the camera, microphone and screen capture; "Send location" needs geolocation. Our own origin only.
      value    = "camera=(self), microphone=(self), display-capture=(self), geolocation=(self), payment=()"
      override = true
    }
  }
}

resource "aws_cloudfront_distribution" "app" {
  count               = local.app_enabled ? 1 : 0
  enabled             = true
  is_ipv6_enabled     = true
  http_version        = "http2and3"
  comment             = "ExiWave Web app (${var.app_domain})"
  default_root_object = "index.html"
  aliases             = [var.app_domain]
  price_class         = "PriceClass_200"

  origin {
    origin_id                = "app-s3"
    domain_name              = aws_s3_bucket.app[0].bucket_regional_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.app[0].id
  }

  default_cache_behavior {
    target_origin_id           = "app-s3"
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD", "OPTIONS"]
    cached_methods             = ["GET", "HEAD"]
    compress                   = true
    cache_policy_id            = aws_cloudfront_cache_policy.app[0].id
    response_headers_policy_id = aws_cloudfront_response_headers_policy.app[0].id
  }

  custom_error_response {
    error_code            = 403
    response_code         = 200
    response_page_path    = "/index.html"
    error_caching_min_ttl = 0
  }
  custom_error_response {
    error_code            = 404
    response_code         = 200
    response_page_path    = "/index.html"
    error_caching_min_ttl = 0
  }

  restrictions {
    geo_restriction { restriction_type = "none" }
  }

  viewer_certificate {
    acm_certificate_arn      = aws_acm_certificate_validation.app[0].certificate_arn
    ssl_support_method       = "sni-only"
    minimum_protocol_version = "TLSv1.2_2021"
  }
}

resource "aws_route53_record" "app" {
  for_each = local.app_enabled ? toset(["A", "AAAA"]) : toset([])
  zone_id  = data.aws_route53_zone.primary[0].zone_id
  name     = var.app_domain
  type     = each.value
  alias {
    name                   = aws_cloudfront_distribution.app[0].domain_name
    zone_id                = aws_cloudfront_distribution.app[0].hosted_zone_id
    evaluate_target_health = false
  }
}

# The optional GitHub deploy role (web.tf, var.web_github_subject) may deploy the app too.
resource "aws_iam_role_policy" "app_deploy" {
  count = local.app_enabled && length(aws_iam_role.web_deploy) > 0 ? 1 : 0
  role  = aws_iam_role.web_deploy[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["s3:ListBucket"], Resource = aws_s3_bucket.app[0].arn },
      { Effect = "Allow", Action = ["s3:PutObject", "s3:DeleteObject", "s3:GetObject"], Resource = "${aws_s3_bucket.app[0].arn}/*" },
      { Effect = "Allow", Action = ["cloudfront:CreateInvalidation", "cloudfront:GetInvalidation"], Resource = aws_cloudfront_distribution.app[0].arn },
    ]
  })
}

output "app_url" { value = local.app_enabled ? "https://${var.app_domain}" : null }
output "app_bucket" { value = local.app_enabled ? aws_s3_bucket.app[0].bucket : null }
output "app_distribution_id" { value = local.app_enabled ? aws_cloudfront_distribution.app[0].id : null }
output "app_official_media_bucket" { value = local.app_enabled ? aws_s3_bucket.app[0].bucket : null }
