# Kafka (Amazon MSK) — the event backbone for message-delivery fan-out, decoupled from the
# synchronous API request path (realtime push, push-notification dispatch, receipt aggregation
# each become their own consumer group instead of running inline in the HTTP request thread).
# Off until kafka_enabled = true: the app works fully on the existing DB-driven delivery path
# without it (envelope + per-device delivery rows already give durable, idempotent delivery).
#
# Start minimal, keep correctness non-negotiable:
#   - 3 brokers is the practical minimum for real replication (RF=3) across AZs — this is about
#     not losing data if one broker/AZ goes down, not about volume, so it doesn't shrink further
#     even at low traffic.
#   - acks=all / min.insync.replicas=2 / idempotent producer are the actual "guaranteed delivery"
#     knobs; they cost nothing extra to have on even at small scale.
#   - Broker instance size, partition count and consumer instance count are the cheap-to-resize
#     dials for volume — bump those later from actual load numbers, no redesign needed.
# IAM-based SASL auth (client uses the ECS task role) — no separate secret to store/rotate.

variable "kafka_enabled" {
  type        = bool
  default     = false
  description = "Provision an MSK (Kafka) cluster as the message-delivery event backbone. Off by default."
}

variable "kafka_instance_type" {
  type        = string
  default     = "kafka.t3.small"
  description = "MSK broker instance type. Resize up once load testing shows the need; no architecture change required."
}

variable "kafka_broker_count" {
  type        = number
  default     = 3
  description = "Number of MSK brokers. Keep at 3 minimum (one per AZ) for real replication even at low volume."
}

variable "kafka_volume_size_gb" {
  type        = number
  default     = 20
  description = "EBS volume size per broker, in GB. 20 is plenty for early testing (no real traffic yet) — raise this once you're running real production volume and want longer retention headroom."
}

resource "aws_security_group" "kafka" {
  count  = var.kafka_enabled ? 1 : 0
  name   = "${local.name}-kafka"
  vpc_id = var.vpc_id
  ingress {
    from_port       = 9098
    to_port         = 9098
    protocol        = "tcp"
    security_groups = [aws_security_group.app.id]
  }
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_cloudwatch_log_group" "kafka" {
  count             = var.kafka_enabled ? 1 : 0
  name              = "/msk/${local.name}"
  retention_in_days = 14
}

resource "aws_msk_configuration" "main" {
  count          = var.kafka_enabled ? 1 : 0
  name           = "${local.name}-kafka"
  kafka_versions = ["3.9.x"]
  server_properties = <<-PROPERTIES
    auto.create.topics.enable=false
    default.replication.factor=3
    min.insync.replicas=2
    num.partitions=12
    unclean.leader.election.enable=false
  PROPERTIES
}

resource "aws_msk_cluster" "main" {
  count                  = var.kafka_enabled ? 1 : 0
  cluster_name           = "${local.name}-kafka"
  kafka_version          = "3.9.x"
  number_of_broker_nodes = var.kafka_broker_count

  broker_node_group_info {
    instance_type   = var.kafka_instance_type
    client_subnets  = var.private_subnet_ids
    security_groups = [aws_security_group.kafka[0].id]
    storage_info {
      ebs_storage_info {
        volume_size = var.kafka_volume_size_gb
      }
    }
  }

  configuration_info {
    arn      = aws_msk_configuration.main[0].arn
    revision = aws_msk_configuration.main[0].latest_revision
  }

  encryption_info {
    encryption_in_transit {
      client_broker = "TLS"
      in_cluster    = true
    }
  }

  # IAM SASL only (port 9098) — the ECS task role authenticates and is authorized per-topic/group
  # below, so there's no Kafka-side secret to store or rotate.
  client_authentication {
    sasl {
      iam = true
    }
  }

  enhanced_monitoring = "DEFAULT"

  logging_info {
    broker_logs {
      cloudwatch_logs {
        enabled   = true
        log_group = aws_cloudwatch_log_group.kafka[0].name
      }
    }
  }
}

# Least privilege: connect to the cluster, read/write only this cluster's topics, join only this
# cluster's consumer groups. No wildcard across other MSK clusters in the account.
resource "aws_iam_role_policy" "task_kafka" {
  count = var.kafka_enabled ? 1 : 0
  role  = aws_iam_role.task.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["kafka-cluster:Connect", "kafka-cluster:DescribeCluster"]
        Resource = aws_msk_cluster.main[0].arn
      },
      {
        Effect = "Allow"
        Action = [
          "kafka-cluster:DescribeTopic", "kafka-cluster:CreateTopic", "kafka-cluster:WriteData", "kafka-cluster:ReadData"
        ]
        Resource = "${replace(aws_msk_cluster.main[0].arn, ":cluster/", ":topic/")}/*"
      },
      {
        Effect   = "Allow"
        Action   = ["kafka-cluster:AlterGroup", "kafka-cluster:DescribeGroup"]
        Resource = "${replace(aws_msk_cluster.main[0].arn, ":cluster/", ":group/")}/*"
      }
    ]
  })
}

output "kafka_bootstrap_brokers_sasl_iam" {
  value       = var.kafka_enabled ? aws_msk_cluster.main[0].bootstrap_brokers_sasl_iam : null
  description = "IAM-SASL bootstrap broker list, wired to EXIWAVE_KAFKA_BOOTSTRAP_SERVERS (see container_env in main.tf)."
}
