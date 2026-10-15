# GitHub Actions OIDC deploy role.
#
# Lets the .github/workflows/deploy.yml workflow push images to ECR and roll the ECS service using a
# short-lived role assumed via GitHub's OIDC — no long-lived AWS keys in GitHub. Trust is scoped to
# this repository. `terraform output gha_deploy_role_arn` gives the value for the GitHub
# AWS_DEPLOY_ROLE_ARN variable.

variable "github_repo" {
  type        = string
  default     = "evolvexinnovations/exiwave"
  description = "owner/repo allowed to assume the deploy role via OIDC."
}

data "aws_caller_identity" "current" {}

# This account already has the GitHub OIDC provider (AWS allows one per URL per account), so we
# reference it rather than creating it.
data "aws_iam_openid_connect_provider" "github" {
  url = "https://token.actions.githubusercontent.com"
}

data "aws_iam_policy_document" "gha_assume" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]
    principals {
      type        = "Federated"
      identifiers = [data.aws_iam_openid_connect_provider.github.arn]
    }
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }
    condition {
      test     = "StringLike"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["repo:${var.github_repo}:*"]
    }
  }
}

resource "aws_iam_role" "gha_deploy" {
  name               = "${local.name}-gha-deploy"
  assume_role_policy = data.aws_iam_policy_document.gha_assume.json
}

resource "aws_iam_role_policy" "gha_deploy" {
  role = aws_iam_role.gha_deploy.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Sid = "EcrAuth", Effect = "Allow", Action = ["ecr:GetAuthorizationToken"], Resource = "*" },
      {
        Sid    = "EcrPush", Effect = "Allow",
        Action = [
          "ecr:BatchCheckLayerAvailability", "ecr:InitiateLayerUpload", "ecr:UploadLayerPart",
          "ecr:CompleteLayerUpload", "ecr:PutImage", "ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer"
        ],
        Resource = aws_ecr_repository.backend.arn
      },
      {
        Sid    = "EcsDeploy", Effect = "Allow",
        Action = [
          "ecs:DescribeServices", "ecs:DescribeTaskDefinition", "ecs:RegisterTaskDefinition",
          "ecs:UpdateService", "ecs:DescribeTasks", "ecs:ListTasks"
        ],
        Resource = "*"
      },
      {
        Sid      = "PassTaskRoles", Effect = "Allow", Action = ["iam:PassRole"],
        Resource = [aws_iam_role.execution.arn, aws_iam_role.task.arn]
      },
    ]
  })
}

output "gha_deploy_role_arn" {
  description = "Set this as the GitHub repo variable AWS_DEPLOY_ROLE_ARN."
  value       = aws_iam_role.gha_deploy.arn
}
