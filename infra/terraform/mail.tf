# Transactional email (work-email codes for business verification, etc.) through Amazon SES.
# Off until mail_enabled = true. Creates:
#   - the SES domain identity for var.domain_name (mail is sent as var.mail_from, e.g. no-reply@exiwave.org)
#   - its 3 DKIM records in the Route 53 zone (so Gmail/Outlook trust the mail)
#   - permission for the app to send mail as that domain
#   - optional test recipients (AWS emails each a link to click): while the SES account is in the
#     "sandbox", mail only reaches verified addresses. Ask AWS for production access to mail anyone:
#     SES console → Account dashboard → "Request production access".
# The app switches to SES via EXIWAVE_MAIL_PROVIDER (see container_env in main.tf).

variable "mail_enabled" {
  type        = bool
  default     = false
  description = "Send email through Amazon SES (needs domain_name with its Route 53 zone)."
}

variable "mail_from" {
  type        = string
  default     = "ExiWave <no-reply@exiwave.org>"
  description = "From address; its domain must be domain_name."
}

variable "mail_test_recipients" {
  type        = list(string)
  default     = []
  description = "Addresses to verify in SES for testing while the account is still in the SES sandbox."
}

locals {
  mail_on = var.mail_enabled && local.manage_dns
}

resource "aws_sesv2_email_identity" "domain" {
  count          = local.mail_on ? 1 : 0
  email_identity = var.domain_name
}

resource "aws_route53_record" "ses_dkim" {
  count   = local.mail_on ? 3 : 0
  zone_id = data.aws_route53_zone.primary[0].zone_id
  name    = "${aws_sesv2_email_identity.domain[0].dkim_signing_attributes[0].tokens[count.index]}._domainkey.${var.domain_name}"
  type    = "CNAME"
  ttl     = 600
  records = ["${aws_sesv2_email_identity.domain[0].dkim_signing_attributes[0].tokens[count.index]}.dkim.amazonses.com"]
}

resource "aws_sesv2_email_identity" "test_recipient" {
  for_each       = local.mail_on ? toset(var.mail_test_recipients) : toset([])
  email_identity = each.value
}

resource "aws_iam_role_policy" "task_ses" {
  count = local.mail_on ? 1 : 0
  role  = aws_iam_role.task.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["ses:SendEmail"]
      Resource = "*"
      Condition = { StringLike = { "ses:FromAddress" = "*@${var.domain_name}" } }
    }]
  })
}

output "mail_status" {
  value = local.mail_on ? "SES on for ${var.domain_name}. Check 'Verified' in the SES console (DKIM can take up to an hour)." : "mail off (set mail_enabled = true)"
}
