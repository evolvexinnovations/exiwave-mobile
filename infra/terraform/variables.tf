variable "region" {
  type = string
  default = "ap-south-1"
}
variable "environment" { type = string }
variable "vpc_id" { type = string }
variable "public_subnet_ids" { type = list(string) }
variable "private_subnet_ids" { type = list(string) }
variable "certificate_arn" {
  type = string
  description = "ACM certificate for the public HTTPS listener"
}
variable "image" {
  type = string
  description = "ECR image URI incl. tag"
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
