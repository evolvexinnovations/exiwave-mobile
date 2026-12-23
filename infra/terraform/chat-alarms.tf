# 23 Dec (workflow audit F3): alarm when customers wait too long for business chat replies.
# The backend logs "CHAT_REPLY_SLOW business=<id> ms=<n>" for every reply that took over 3 s from the customer's
# message reaching ExiWave (BusinessChatRuntime.recordReply). App metrics are not exported to CloudWatch, so the
# log line is counted here.
resource "aws_cloudwatch_log_metric_filter" "chat_reply_slow" {
  name           = "${local.name}-chat-reply-slow"
  log_group_name = aws_cloudwatch_log_group.app.name
  pattern        = "\"CHAT_REPLY_SLOW\""
  metric_transformation {
    name          = "ChatReplySlow"
    namespace     = "ExiWave/Connect"
    value         = "1"
    default_value = "0"
  }
}

resource "aws_cloudwatch_metric_alarm" "chat_reply_slow" {
  alarm_name          = "${local.name}-chat-replies-slow"
  alarm_description   = "More than 20 business chat replies took over 3 seconds in 5 minutes. Check slow Call API / order systems and the chat workers (exiwave.connect.chat.workers)."
  namespace           = "ExiWave/Connect"
  metric_name         = "ChatReplySlow"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 20
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = var.alarm_sns_topic_arn == "" ? [] : [var.alarm_sns_topic_arn]
}
