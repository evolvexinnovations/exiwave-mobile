# ------------------------------------------------------------------ alerts (29 Dec)
# Before this, every alarm pointed at var.alarm_sns_topic_arn, which was empty: nothing ever reached anyone.
# Now there is one topic; put your email in var.alarm_email (AWS emails a "Confirm subscription" link once —
# click it, or nothing arrives).

variable "alarm_email" {
  description = "Email that receives ExiWave alarms and budget warnings. Blank = topic only, nobody subscribed."
  type        = string
  default     = ""
}

resource "aws_sns_topic" "alarms" {
  name = "${local.name}-alarms"
}

resource "aws_sns_topic_subscription" "alarm_email" {
  count     = var.alarm_email == "" ? 0 : 1
  topic_arn = aws_sns_topic.alarms.arn
  protocol  = "email"
  endpoint  = var.alarm_email
}

locals {
  # An existing topic (var.alarm_sns_topic_arn) still wins if one is set.
  alarm_actions = [var.alarm_sns_topic_arn != "" ? var.alarm_sns_topic_arn : aws_sns_topic.alarms.arn]
}

# Backend copies running hot even after scaling: usually means max_count is reached.
resource "aws_cloudwatch_metric_alarm" "backend_cpu_high" {
  alarm_name          = "${local.name}-backend-cpu-high"
  alarm_description   = "Backend copies above 85% CPU for 10 minutes: check whether auto-scaling hit max_count."
  namespace           = "AWS/ECS"
  metric_name         = "CPUUtilization"
  statistic           = "Average"
  period              = 300
  evaluation_periods  = 2
  threshold           = 85
  comparison_operator = "GreaterThanThreshold"
  dimensions          = { ClusterName = aws_ecs_cluster.main.name, ServiceName = aws_ecs_service.app.name }
  alarm_actions       = local.alarm_actions
  ok_actions          = local.alarm_actions
}

resource "aws_cloudwatch_metric_alarm" "db_cpu_high" {
  alarm_name          = "${local.name}-rds-cpu-high"
  alarm_description   = "Database above 80% CPU for 10 minutes: time to move up a size (or to Aurora Serverless)."
  namespace           = "AWS/RDS"
  metric_name         = "CPUUtilization"
  statistic           = "Average"
  period              = 300
  evaluation_periods  = 2
  threshold           = 80
  comparison_operator = "GreaterThanThreshold"
  dimensions          = { DBInstanceIdentifier = aws_db_instance.pg.identifier }
  alarm_actions       = local.alarm_actions
  ok_actions          = local.alarm_actions
}

resource "aws_cloudwatch_metric_alarm" "db_storage_low" {
  alarm_name          = "${local.name}-rds-storage-low"
  alarm_description   = "Database disk under 3 GB free (it grows by itself up to 4x the starting size)."
  namespace           = "AWS/RDS"
  metric_name         = "FreeStorageSpace"
  statistic           = "Minimum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 3 * 1024 * 1024 * 1024
  comparison_operator = "LessThanThreshold"
  dimensions          = { DBInstanceIdentifier = aws_db_instance.pg.identifier }
  alarm_actions       = local.alarm_actions
}

resource "aws_cloudwatch_metric_alarm" "cache_throttled" {
  alarm_name          = "${local.name}-cache-throttled"
  alarm_description   = "The shared Redis refused commands (hit its cost ceiling): raise cache_max_ecpu_per_second."
  namespace           = "AWS/ElastiCache"
  metric_name         = "ThrottledCmds"
  statistic           = "Sum"
  period              = 60
  evaluation_periods  = 3
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  dimensions          = { clusterId = aws_elasticache_serverless_cache.main.name }
  alarm_actions       = local.alarm_actions
}

# Real users being blocked by the firewall's flood rule (what happened in the 29 Dec two-phone test).
resource "aws_cloudwatch_metric_alarm" "waf_flood_blocks" {
  alarm_name          = "${local.name}-waf-flood-blocks"
  alarm_description   = "The firewall's flood rules blocked over 200 requests in 5 minutes: an attack, or a limit too low for real users."
  namespace           = "AWS/WAFV2"
  metric_name         = "BlockedRequests"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 200
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  dimensions          = { WebACL = aws_wafv2_web_acl.public_alb.name, Region = var.region, Rule = "ALL" }
  alarm_actions       = local.alarm_actions
}
