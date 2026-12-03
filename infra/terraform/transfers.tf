# ------------------------------------------------------------------ large status videos (QA TC-151, 30 Nov)
#
# Status videos above the 25 MiB relay limit are uploaded by the app STRAIGHT to this private bucket in
# parts, with presigned URLs the API hands out after its own checks (the bytes never pass through the API
# servers; no AWS credentials ever reach a phone). The files are already end-to-end encrypted on the phone.
# Viewers get a 10-minute presigned download URL after the status-audience check.
#
# Bounded on purpose: objects expire after 2 days (a status lives 24 h), unfinished multipart uploads are
# aborted after 1 day, nothing is public, encryption at rest is on.

resource "aws_s3_bucket" "transfers" {
  bucket = "${local.name}-transfers-${data.aws_caller_identity.current.account_id}"
}

resource "aws_s3_bucket_ownership_controls" "transfers" {
  bucket = aws_s3_bucket.transfers.id
  rule { object_ownership = "BucketOwnerEnforced" }
}

resource "aws_s3_bucket_public_access_block" "transfers" {
  bucket                  = aws_s3_bucket.transfers.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "transfers" {
  bucket = aws_s3_bucket.transfers.id
  rule {
    apply_server_side_encryption_by_default { sse_algorithm = "AES256" }
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "transfers" {
  bucket = aws_s3_bucket.transfers.id
  rule {
    id     = "expire-transfers"
    status = "Enabled"
    filter { prefix = "transfers/" }
    expiration { days = 2 }
    abort_incomplete_multipart_upload { days_after_initiation = 1 }
  }
}

# ExiWave Web (browser) uploads/downloads need CORS; the phone app doesn't.
resource "aws_s3_bucket_cors_configuration" "transfers" {
  bucket = aws_s3_bucket.transfers.id
  cors_rule {
    allowed_methods = ["PUT", "GET"]
    allowed_origins = [for o in split(",", var.allowed_origins) : trimspace(o) if trimspace(o) != ""]
    allowed_headers = ["*"]
    expose_headers  = ["ETag"]
    max_age_seconds = 3000
  }
}

# The API (ECS task role) may create / complete / abort uploads, sign URLs and delete objects in this bucket only.
resource "aws_iam_role_policy" "task_transfers" {
  role = aws_iam_role.task.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["s3:PutObject", "s3:GetObject", "s3:DeleteObject", "s3:AbortMultipartUpload", "s3:ListMultipartUploadParts"]
      Resource = "${aws_s3_bucket.transfers.arn}/transfers/*"
    }]
  })
}

output "transfers_bucket" {
  value = aws_s3_bucket.transfers.bucket
}
