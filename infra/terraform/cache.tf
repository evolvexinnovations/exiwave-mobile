# ------------------------------------------------------------------ shared Redis (ElastiCache Serverless, Valkey)
# 29 Dec (auto-scaling): Redis used to run as a sidecar inside each backend task. With more than one task every
# copy had its own Redis, so a phone connected to copy A never got live frames sent through copy B. All copies now
# share one serverless cache: it grows and shrinks by itself and is billed for what is used (small idle minimum).
#
# Everything ExiWave keeps in Redis is short-lived (presence, rate-limit counters, privacy cache, socket routing),
# so no snapshots and nothing to migrate: the new cache starts empty and fills within a minute.
# The backend connects in cluster mode with TLS (SPRING_DATA_REDIS_CLUSTER_NODES + EXIWAVE_REDIS_SSL in main.tf);
# every Redis command it uses touches one key, and pub/sub is supported (checked 29 Dec).

variable "cache_max_ecpu_per_second" {
  description = "Ceiling for the serverless cache's compute (a cost cap, far above launch needs)."
  type        = number
  default     = 100000
}

variable "cache_max_storage_gb" {
  description = "Ceiling for data kept in the cache, in GB (ExiWave keeps only small, short-lived keys)."
  type        = number
  default     = 5
}

resource "aws_security_group" "cache" {
  name        = "${local.name}-cache"
  description = "Serverless Valkey: reachable only from the backend tasks"
  vpc_id      = var.vpc_id
  ingress {
    description     = "Valkey (6379 primary, 6380 reader endpoint)"
    from_port       = 6379
    to_port         = 6380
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

resource "aws_elasticache_serverless_cache" "main" {
  name                 = "${local.name}-cache"
  description          = "ExiWave shared presence, socket routing, rate limits"
  engine               = "valkey"
  major_engine_version = "8"
  security_group_ids   = [aws_security_group.cache.id]
  # Same subnets as the tasks (one per Availability Zone).
  subnet_ids = length(var.task_subnet_ids) > 0 ? var.task_subnet_ids : var.private_subnet_ids
  cache_usage_limits {
    data_storage {
      maximum = var.cache_max_storage_gb
      unit    = "GB"
    }
    ecpu_per_second {
      maximum = var.cache_max_ecpu_per_second
    }
  }
}

output "cache_endpoint" {
  value = "${aws_elasticache_serverless_cache.main.endpoint[0].address}:${aws_elasticache_serverless_cache.main.endpoint[0].port}"
}
