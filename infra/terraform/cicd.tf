# GitHub Actions OIDC deploy role.
#
# Lets the .github/workflows/deploy.yml workflow push images to ECR and roll the ECS service using a
# short-lived role assumed via GitHub's OIDC — no long-lived AWS keys in GitHub. Trust is scoped to
# this repository. `terraform output gha_deploy_role_arn` gives the value for the GitHub
# AWS_DEPLOY_ROLE_ARN variable.

variable "github_repo" {
  type = string
  # This org customized the GitHub OIDC subject claim to embed immutable database IDs
  # (org-login@org-id / repo-name@repo-id), so the token 'sub' is
  # "repo:evolvexinnovations@189187012/exiwave@1418462015:ref:...". We match that exact
  # prefix; pinning to the numeric IDs is rename-proof. If the org later turns off subject
  # customization, change this back to "evolvexinnovations/exiwave".
  default     = "evolvexinnovations@189187012/exiwave@1418462015"
  description = "The 'repo:...' segment of the GitHub OIDC subject claim allowed to assume the deploy role."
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
      # Hardcoded (not var.github_repo) so a tfvars override cannot silently change it. This org
      # customizes the GitHub OIDC subject claim to embed immutable database IDs
      # (org-login@org-id / repo-name@repo-id); pinning to the IDs is rename-proof. If the org turns
      # off subject customization, change this to "repo:evolvexinnovations/exiwave:*".
      values = ["repo:evolvexinnovations@189187012/exiwave@1418462015:*"]
    }
  }

  # ExiGit (owner decision 2026-12-14): the same deploy, run by ExiGit instead of GitHub Actions.
  # ExiGit has no GitHub OIDC token; its job host's sandbox host assumes this role for one step of
  # one job (ExiGit internal/sandbox/awscreds) and hands that step alone short-lived STS
  # credentials inside its Firecracker VM, which cannot reach the instance metadata service. The
  # job host's grant binds the role to this repository's ExiGit ID, refs/heads/main, the deploy
  # job and the production environment. Sessions are named exigit-job-<job id>, so CloudTrail
  # names the ExiGit job behind every call. Remove the GitHub statement above at the cut-over.
  statement {
    sid     = "ExiGitJobHostOnly"
    effect  = "Allow"
    actions = ["sts:AssumeRole"]
    principals {
      type        = "AWS"
      identifiers = [var.exigit_job_host_role_arn]
    }
    condition {
      test     = "StringLike"
      variable = "sts:RoleSessionName"
      values   = ["exigit-job-*"]
    }
  }
}

variable "exigit_job_host_role_arn" {
  type        = string
  default     = "arn:aws:iam::345594562922:role/exigit-kvm-lab"
  description = "The ExiGit job host's instance role: the only ExiGit principal that may assume the deploy role."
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
        # Lets the Deploy workflow print the dead task's log tail when a rollout is rolled back.
        Sid      = "ReadAppLogs", Effect = "Allow", Action = ["logs:GetLogEvents", "logs:DescribeLogStreams"],
        Resource = "${aws_cloudwatch_log_group.app.arn}:*"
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
