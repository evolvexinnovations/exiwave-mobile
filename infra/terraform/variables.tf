variable "region" {
  type = string
  default = "ap-south-1"
}
variable "environment" { type = string }
variable "vpc_id" { type = string }
variable "public_subnet_ids" { type = list(string) }
variable "private_subnet_ids" { type = list(string) }
variable "domain_name" {
  type        = string
  default     = ""
  description = "Apex domain with a Route 53 hosted zone, e.g. \"exiwave.com\". When set, Terraform provisions an ACM certificate (DNS-validated) and an alias record for <api_subdomain>.<domain_name> pointing at the ALB. Leave empty to supply certificate_arn and manage DNS yourself."
}

variable "api_subdomain" {
  type        = string
  default     = "api"
  description = "Subdomain for the backend API under domain_name (api.exiwave.com)."
}

variable "certificate_arn" {
  type        = string
  default     = ""
  description = "ACM certificate ARN for the HTTPS listener. Only used when domain_name is empty; otherwise the certificate created from domain_name is used. Must be an ACM cert in var.region."
}
variable "image" {
  type = string
  description = "ECR image URI incl. tag"
}
variable "assign_public_ip" {
  type        = bool
  default     = false
  description = "Give Fargate tasks a public IP so they reach ECR/Secrets Manager/outbound directly, avoiding a NAT gateway (~$32/mo). Set true for a low-cost deploy with tasks in public subnets; keep false when tasks sit in private subnets behind NAT."
}

variable "task_subnet_ids" {
  type        = list(string)
  default     = []
  description = "Subnets for the ECS tasks. Empty = use private_subnet_ids. For a no-NAT low-cost deploy, set these to public subnets and assign_public_ip=true."
}

variable "desired_count" {
  type = number
  default = 2
}
variable "min_count" {
  type = number
  default = 2
}
variable "max_count" {
  type = number
  default = 10
}
variable "task_cpu" {
  type = number
  default = 1024
}
variable "task_memory" {
  type = number
  default = 2048
}
variable "db_instance_class" {
  type = string
  default = "db.t4g.medium"
}
variable "db_allocated_storage" {
  type = number
  default = 50
}
variable "db_multi_az" {
  type = bool
  default = true
}
variable "redis_node_type" {
  type = string
  default = "cache.t4g.small"
}
variable "allowed_origins" {
  type = string
  default = "https://app.exiwave.com"
}
variable "alarm_sns_topic_arn" {
  type = string
  default = ""
}
variable "monthly_budget_usd" {
  type = number
  default = 500
}
