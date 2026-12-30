locals {
  name = "exiwave-${var.environment}"
}

# ------------------------------------------------------------------ registry and secrets
resource "aws_ecr_repository" "backend" {
  name                 = "exiwave/backend"
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration { scan_on_push = true }
}

resource "aws_ecr_lifecycle_policy" "backend" {
  repository = aws_ecr_repository.backend.name
  policy = jsonencode({ rules = [{ rulePriority = 1, description = "keep last 30", selection = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 30 }, action = { type = "expire" } }] })
}

# Values are set out-of-band (console/CLI), never in Terraform state or source.
resource "aws_secretsmanager_secret" "app" {
  for_each = toset(["jwt-secret", "hash-pepper", "internal-api-token", "db-password", "redis-auth", "turn-secret", "expo-push-token", "ai-api-key", "livekit-api-key", "livekit-api-secret", "connect-secret-key", "msg91-auth-key", "youtube-api-key", "spotify-client-secret", "giphy-api-key", "razorpay-key-secret", "razorpay-webhook-secret", "image-api-key", "ai-fallback-api-key", "sarvam-api-key", "web-search-api-key", "google-search-api-key"])
  name     = "${local.name}/${each.key}"
}

# ------------------------------------------------------------------ data stores
resource "aws_db_subnet_group" "db" {
  name       = "${local.name}-db"
  subnet_ids = var.private_subnet_ids
}

resource "aws_security_group" "db" {
  name   = "${local.name}-db"
  vpc_id = var.vpc_id
  ingress {
    from_port = 5432
    to_port = 5432
    protocol = "tcp"
    security_groups = [aws_security_group.app.id]
  }
  egress {
    from_port = 0
    to_port = 0
    protocol = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_db_parameter_group" "pg" {
  name   = "${local.name}-pg16"
  family = "postgres16"
  parameter {
    name = "log_min_duration_statement"
    value = "500"
  }
  parameter {
    name = "idle_in_transaction_session_timeout"
    value = "60000"
  }
  parameter {
    name = "statement_timeout"
    value = "30000"
  }
}

resource "aws_db_instance" "pg" {
  identifier                      = "${local.name}-pg"
  engine                          = "postgres"
  engine_version                  = "16"
  instance_class                  = var.db_instance_class
  allocated_storage               = var.db_allocated_storage
  max_allocated_storage           = var.db_allocated_storage * 4
  storage_encrypted               = true
  db_name                         = "exiwave"
  username                        = "exiwave"
  manage_master_user_password     = true
  multi_az                        = var.db_multi_az
  db_subnet_group_name            = aws_db_subnet_group.db.name
  vpc_security_group_ids          = [aws_security_group.db.id]
  parameter_group_name            = aws_db_parameter_group.pg.name
  backup_retention_period         = 14
  deletion_protection             = var.environment == "prod"
  skip_final_snapshot             = var.environment != "prod"
  performance_insights_enabled    = true
  enabled_cloudwatch_logs_exports = ["postgresql"]
  apply_immediately               = false
}

# Redis: one shared ElastiCache Serverless (Valkey) cache for every backend copy — see cache.tf (29 Dec).

# ------------------------------------------------------------------ load balancer
resource "aws_security_group" "alb" {
  name   = "${local.name}-alb"
  vpc_id = var.vpc_id
  ingress {
    from_port = 443
    to_port = 443
    protocol = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
  ingress {
    from_port = 80
    to_port = 80
    protocol = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
  egress {
    from_port = 0
    to_port = 0
    protocol = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_lb" "public" {
  name               = "${local.name}-alb"
  load_balancer_type = "application"
  subnets            = var.public_subnet_ids
  security_groups    = [aws_security_group.alb.id]
  idle_timeout       = 120 # > STOMP heartbeat (20s) so idle sockets survive; WebSockets are proxied natively
  drop_invalid_header_fields = true
}

resource "aws_lb_target_group" "app" {
  name                 = "${local.name}-tg"
  port                 = 8080
  protocol             = "HTTP"
  target_type          = "ip"
  vpc_id               = var.vpc_id
  deregistration_delay = 30 # >= server.lifecycle.timeout-per-shutdown-phase (25s): connection draining
  health_check {
    path                = "/actuator/health/readiness"
    interval            = 15
    timeout             = 5
    healthy_threshold   = 2
    unhealthy_threshold = 3
    matcher             = "200"
  }
}

resource "aws_lb_listener" "https" {
  load_balancer_arn = aws_lb.public.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = local.https_certificate_arn
  default_action {
    type = "forward"
    target_group_arn = aws_lb_target_group.app.arn
  }
}

# Port 80 exists only to redirect to 443; no plaintext traffic is ever served.
resource "aws_lb_listener" "http_redirect" {
  load_balancer_arn = aws_lb.public.arn
  port              = 80
  protocol          = "HTTP"
  default_action {
    type = "redirect"
    redirect {
      port        = "443"
      protocol    = "HTTPS"
      status_code = "HTTP_301"
    }
  }
}

# /internal/** is never reachable through the public listener.
resource "aws_lb_listener_rule" "block_internal" {
  listener_arn = aws_lb_listener.https.arn
  priority     = 1
  action {
    type = "fixed-response"
    fixed_response {
      content_type = "application/json"
      status_code = "404"
      message_body = "{\"success\":false,\"errorCode\":\"NOT_FOUND\"}"
    }
  }
  condition {
    path_pattern {
      values = ["/internal/*", "/actuator/prometheus", "/actuator/metrics*"]
    }
  }
}

# ------------------------------------------------------------------ ECS / Fargate
resource "aws_ecs_cluster" "main" {
  name = local.name
  setting {
    name = "containerInsights"
    value = "enabled"
  }
}

resource "aws_cloudwatch_log_group" "app" {
  name              = "/ecs/${local.name}/backend"
  retention_in_days = 30
}

resource "aws_security_group" "app" {
  name   = "${local.name}-app"
  vpc_id = var.vpc_id
  ingress {
    from_port = 8080
    to_port = 8080
    protocol = "tcp"
    security_groups = [aws_security_group.alb.id]
  }
  egress {
    from_port = 0
    to_port = 0
    protocol = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

data "aws_iam_policy_document" "ecs_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

# Execution role: pull image, write logs, read the listed secrets. Nothing else.
resource "aws_iam_role" "execution" {
  name               = "${local.name}-ecs-execution"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}
resource "aws_iam_role_policy_attachment" "execution" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}
resource "aws_iam_role_policy" "execution_secrets" {
  role = aws_iam_role.execution.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = ["secretsmanager:GetSecretValue"],
      Resource = concat([for s in aws_secretsmanager_secret.app : s.arn], [aws_db_instance.pg.master_user_secret[0].secret_arn]) }]
  })
}

# Task role: SNS (OTP SMS, below) and the transfers bucket (transfers.tf). Least privilege per resource.
resource "aws_iam_role" "task" {
  name               = "${local.name}-ecs-task"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}

# Allow the app to send OTP SMS via SNS (SMS Publish targets a phone number, so no resource ARN).
resource "aws_iam_role_policy" "task_sns" {
  role = aws_iam_role.task.id
  policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = ["sns:Publish"], Resource = "*" }]
  })
}

locals {
  container_env = [
    { name = "SPRING_PROFILES_ACTIVE", value = "prod" },
    { name = "EXIWAVE_DB_URL", value = "jdbc:postgresql://${aws_db_instance.pg.address}:5432/exiwave?sslmode=require" },
    { name = "EXIWAVE_DB_USERNAME", value = "exiwave" },
    { name = "EXIWAVE_DB_POOL_MAX", value = "10" },
    # 29 Dec: shared serverless Valkey (cache.tf), cluster mode + TLS. Spring Boot switches to cluster mode when
    # cluster nodes are set; adaptive refresh follows the cache as it scales.
    { name = "SPRING_DATA_REDIS_CLUSTER_NODES", value = "${aws_elasticache_serverless_cache.main.endpoint[0].address}:${aws_elasticache_serverless_cache.main.endpoint[0].port}" },
    { name = "SPRING_DATA_REDIS_LETTUCE_CLUSTER_REFRESH_ADAPTIVE", value = "true" },
    { name = "SPRING_DATA_REDIS_LETTUCE_CLUSTER_REFRESH_PERIOD", value = "60s" },
    { name = "EXIWAVE_REDIS_HOST", value = aws_elasticache_serverless_cache.main.endpoint[0].address },
    { name = "EXIWAVE_REDIS_SSL", value = "true" },
    { name = "EXIWAVE_ALLOWED_ORIGINS", value = var.allowed_origins },
    { name = "EXIWAVE_PUSH_PROVIDER", value = "expo" },
    { name = "EXIWAVE_FIREBASE_PROJECT_ID", value = var.firebase_project_id },  # Firebase Phone Auth (blank = off)
    { name = "EXIWAVE_SINGLE_DEVICE", value = "true" },
    { name = "EXIWAVE_LIVEKIT_URL", value = var.livekit_url },      # wss://<project>.livekit.cloud; media via LiveKit rooms
    { name = "EXIWAVE_AI_PROVIDER", value = var.ai_provider },    # "openai-compatible" turns on @Exi Q&A
    { name = "EXIWAVE_AI_BASE_URL", value = var.ai_base_url },
    { name = "EXIWAVE_AI_MODEL", value = var.ai_model },
    { name = "EXIWAVE_AI_BIG_MODEL", value = var.ai_big_model }, # 11 Dec: hard Exi questions; blank = off
    { name = "EXIWAVE_AI_FALLBACK_BASE_URL", value = var.ai_fallback_base_url }, # backup AI when the main one fails (6 Dec)
    { name = "EXIWAVE_AI_FALLBACK_MODEL", value = var.ai_fallback_model },
    { name = "EXIWAVE_GOOGLE_SEARCH_ENGINE_ID", value = var.google_search_engine_id }, # Exi web search (10 Dec): Google Programmable Search "cx" id (not secret)
    { name = "EXIWAVE_KAFKA_ENABLED", value = var.kafka_enabled ? "true" : "false" }, # messaging.tf (10 Dec): MSK event backbone, additive/feature-flagged
    { name = "EXIWAVE_KAFKA_BOOTSTRAP_SERVERS", value = var.kafka_enabled ? aws_msk_cluster.main[0].bootstrap_brokers_sasl_iam : "" },
    # Exi pictures (key: image-api-key below). "none" = off.
    { name = "EXIWAVE_IMAGE_PROVIDER", value = var.image_provider },
    { name = "EXIWAVE_IMAGE_BASE_URL", value = var.image_base_url },
    { name = "EXIWAVE_IMAGE_MODEL", value = var.image_model },
    { name = "EXIWAVE_IMAGE_SIZE", value = var.image_size },
    { name = "EXIWAVE_IMAGE_EXTRA_JSON", value = var.image_extra_json },
    { name = "EXIWAVE_IMAGE_LIMIT", value = tostring(var.image_limit_per_user) },
    { name = "EXIWAVE_IMAGE_QUOTA_PERIOD", value = var.image_quota_period },
    { name = "EXIWAVE_TURN_URIS", value = var.turn_uris },           # e.g. "turn:a.relay.metered.ca:80,turn:a.relay.metered.ca:443?transport=tcp"
    { name = "EXIWAVE_TURN_USERNAME", value = var.turn_username },   # hosted-TURN static creds (leave blank when using coturn's shared secret)
    { name = "EXIWAVE_TURN_CREDENTIAL", value = var.turn_credential },
    { name = "EXIWAVE_LOG_FORMAT", value = "ecs" },
    { name = "EXIWAVE_FLYWAY_AT_BOOT", value = "true" },  # single-task minimal deploy: the app runs Flyway on boot (no separate migration task)
    { name = "AWS_REGION", value = var.region },           # SNS client region
    { name = "EXIWAVE_TRANSFER_BUCKET", value = aws_s3_bucket.transfers.bucket },  # transfers.tf: large status videos (TC-151)
    # 10 Dec: official announcement image/video (app.tf) - empty when app hosting isn't configured, which
    # disables the feature (OfficialMediaStore falls back to "unavailable" the same way LargeObjectStore does).
    { name = "EXIWAVE_APP_BUCKET", value = local.app_enabled ? aws_s3_bucket.app[0].bucket : "" },
    { name = "EXIWAVE_APP_PUBLIC_URL", value = local.app_enabled ? "https://${var.app_domain}" : "" },
    { name = "EXIWAVE_SMS_PROVIDER", value = var.sms_provider },
    { name = "EXIWAVE_MAIL_PROVIDER", value = local.mail_on ? "ses" : "none" },  # mail.tf
    { name = "EXIWAVE_MAIL_FROM", value = var.mail_from },
    { name = "EXIWAVE_SMS_SENDER_ID", value = var.sms_sender_id },
    { name = "EXIWAVE_SMS_ENTITY_ID", value = var.sms_entity_id },
    { name = "EXIWAVE_SMS_TEMPLATE_ID", value = var.sms_template_id },
    { name = "EXIWAVE_SMS_OTP_TEMPLATE", value = var.sms_otp_template },
    { name = "EXIWAVE_MSG91_TEMPLATE_ID", value = var.msg91_template_id },  # MSG91 template id (sms_provider = "msg91")
    { name = "EXIWAVE_MSG91_OTP_VAR", value = var.msg91_otp_var },
    { name = "EXIWAVE_SPOTIFY_CLIENT_ID", value = var.spotify_client_id },  # Exi "play on Spotify" (secret below)
    { name = "EXIWAVE_OTP_DEV_CODE", value = var.otp_dev_code },
    { name = "EXIWAVE_OTP_TEST_NUMBERS", value = var.otp_test_numbers },
    { name = "EXIWAVE_PLATFORM_ADMIN_PHONES", value = var.platform_admin_phones },  # ExiWave Connect: bootstrap Super admins
    { name = "EXIWAVE_PUBLIC_BASE_URL", value = var.public_base_url },              # shown in webhook / API trigger URLs
    # ExiWave Connect business plans (verified business + paid plan before workflows go live)
    { name = "EXIWAVE_RAZORPAY_KEY_ID", value = var.razorpay_key_id },               # public key id (rzp_live_… / rzp_test_…)
    { name = "EXIWAVE_PLAN_MONTHLY_PAISE", value = tostring(var.plan_monthly_paise) },
    { name = "EXIWAVE_PLAN_YEARLY_PAISE", value = tostring(var.plan_yearly_paise) },
  ]
  container_secrets = concat([
    { name = "EXIWAVE_JWT_SECRET", valueFrom = aws_secretsmanager_secret.app["jwt-secret"].arn },
    { name = "EXIWAVE_HASH_PEPPER", valueFrom = aws_secretsmanager_secret.app["hash-pepper"].arn },
    { name = "EXIWAVE_INTERNAL_API_TOKEN", valueFrom = aws_secretsmanager_secret.app["internal-api-token"].arn },
    { name = "EXIWAVE_DB_PASSWORD", valueFrom = "${aws_db_instance.pg.master_user_secret[0].secret_arn}:password::" },
    { name = "EXIWAVE_AI_API_KEY", valueFrom = aws_secretsmanager_secret.app["ai-fallback-api-key"].arn },  # gpt-6-luna (7 Dec): primary @Exi provider; key already stored here
    { name = "EXIWAVE_LIVEKIT_API_KEY", valueFrom = aws_secretsmanager_secret.app["livekit-api-key"].arn },
    { name = "EXIWAVE_LIVEKIT_API_SECRET", valueFrom = aws_secretsmanager_secret.app["livekit-api-secret"].arn },
    { name = "EXPO_PUSH_ACCESS_TOKEN", valueFrom = aws_secretsmanager_secret.app["expo-push-token"].arn },
    # Redis is a no-auth sidecar; TURN and Expo push are not enabled in the minimal deploy, so those
    # secrets are omitted here to avoid empty-secret task-start failures. Add them back when enabled.
  ],
  # ExiWave Connect credential-encryption key. Only referenced once its value exists in Secrets Manager
  # (an empty secret blocks task start) — set connect_secret_enabled = true after storing it.
  var.connect_secret_enabled ? [{ name = "EXIWAVE_CONNECT_SECRET_KEY", valueFrom = aws_secretsmanager_secret.app["connect-secret-key"].arn }] : [],
  # MSG91 auth key for OTP SMS. Same rule: store the value first, then set msg91_secret_enabled = true.
  var.msg91_secret_enabled ? [{ name = "EXIWAVE_MSG91_AUTH_KEY", valueFrom = aws_secretsmanager_secret.app["msg91-auth-key"].arn }] : [],
  # Exi media lookups (exact YouTube video / Spotify song). Same rule: store the value, then enable.
  var.youtube_secret_enabled ? [{ name = "EXIWAVE_YOUTUBE_API_KEY", valueFrom = aws_secretsmanager_secret.app["youtube-api-key"].arn }] : [],
  # Backup AI provider (7 Dec): Claude Haiku via Anthropic, used only if the primary (gpt-6-luna, above)
  # fails. Key already stored in <name>/ai-api-key (the original primary slot).
  var.ai_fallback_secret_enabled ? [{ name = "EXIWAVE_AI_FALLBACK_API_KEY", valueFrom = aws_secretsmanager_secret.app["ai-api-key"].arn }] : [],
  var.spotify_secret_enabled ? [{ name = "EXIWAVE_SPOTIFY_CLIENT_SECRET", valueFrom = aws_secretsmanager_secret.app["spotify-client-secret"].arn }] : [],
  # GIF and online-sticker search in chats (the key stays on the server). Same rule: store the value, then enable.
  # Exi pictures: the image provider's key (e.g. OpenAI). Same rule: store the value, then set image_secret_enabled = true.
  var.image_secret_enabled ? [{ name = "EXIWAVE_IMAGE_API_KEY", valueFrom = aws_secretsmanager_secret.app["image-api-key"].arn }] : [],
  var.giphy_secret_enabled ? [{ name = "EXIWAVE_GIPHY_API_KEY", valueFrom = aws_secretsmanager_secret.app["giphy-api-key"].arn }] : [],
  # Exi web search (Tavily, 7 Dec): "weather/news/latest" questions get real live data instead of a guess.
  # Store the value in <name>/web-search-api-key, then set web_search_secret_enabled = true.
  var.web_search_secret_enabled ? [{ name = "EXIWAVE_WEB_SEARCH_API_KEY", valueFrom = aws_secretsmanager_secret.app["web-search-api-key"].arn }] : [],
  # Exi web search (Google, 10 Dec): preferred over Tavily when both its keys are set (google_search_engine_id
  # above + this key). Store the value in <name>/google-search-api-key, then set google_search_secret_enabled = true.
  var.google_search_secret_enabled ? [{ name = "EXIWAVE_GOOGLE_SEARCH_API_KEY", valueFrom = aws_secretsmanager_secret.app["google-search-api-key"].arn }] : [],
  # Razorpay key secret + webhook secret for business plan payments. Same rule: store both values, then enable.
  var.razorpay_secret_enabled ? [
    { name = "EXIWAVE_RAZORPAY_KEY_SECRET", valueFrom = aws_secretsmanager_secret.app["razorpay-key-secret"].arn },
    { name = "EXIWAVE_RAZORPAY_WEBHOOK_SECRET", valueFrom = aws_secretsmanager_secret.app["razorpay-webhook-secret"].arn },
  ] : [])
}

resource "aws_ecs_task_definition" "app" {
  family                   = "${local.name}-backend"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.task_cpu
  memory                   = var.task_memory
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn
  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture = "X86_64"
  }
  container_definitions = jsonencode([
    {
      name         = "backend"
      image        = var.image
      essential    = true
      portMappings = [{ containerPort = 8080, protocol = "tcp" }]
      environment  = local.container_env
      secrets      = local.container_secrets
      stopTimeout  = 30
      logConfiguration = { logDriver = "awslogs", options = { awslogs-group = aws_cloudwatch_log_group.app.name, awslogs-region = var.region, awslogs-stream-prefix = "backend" } }
      healthCheck  = { command = ["CMD-SHELL", "wget -qO- http://127.0.0.1:8080/actuator/health/liveness || exit 1"], interval = 30, timeout = 5, retries = 3, startPeriod = 150 }
    }
  ])
}

# One-off migration task: same image, runs Flyway and exits. Executed by the deploy workflow before rollout.
resource "aws_ecs_task_definition" "migrate" {
  family                   = "${local.name}-migrate"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 512
  memory                   = 1024
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn
  container_definitions = jsonencode([{
    name        = "migrate"
    image       = var.image
    essential   = true
    command     = ["java", "org.springframework.boot.loader.launch.JarLauncher", "--spring.main.web-application-type=none", "--spring.flyway.enabled=true", "--exiwave.migrate-only=true"]
    environment = concat(local.container_env, [{ name = "EXIWAVE_FLYWAY_AT_BOOT", value = "true" }])
    secrets     = local.container_secrets
    logConfiguration = { logDriver = "awslogs", options = { awslogs-group = aws_cloudwatch_log_group.app.name, awslogs-region = var.region, awslogs-stream-prefix = "migrate" } }
  }])
}

resource "aws_ecs_service" "app" {
  name                               = "${local.name}-backend"
  cluster                            = aws_ecs_cluster.main.id
  task_definition                    = aws_ecs_task_definition.app.arn
  desired_count                      = var.desired_count
  launch_type                        = "FARGATE"
  health_check_grace_period_seconds  = 240 # backend cold-starts in ~110s on 1 vCPU; give ALB health checks headroom before the circuit breaker counts failures
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  deployment_circuit_breaker {
    enable = true
    rollback = true
  }
  network_configuration {
    subnets          = length(var.task_subnet_ids) > 0 ? var.task_subnet_ids : var.private_subnet_ids
    security_groups  = [aws_security_group.app.id]
    assign_public_ip = var.assign_public_ip
  }
  load_balancer {
    target_group_arn = aws_lb_target_group.app.arn
    container_name   = "backend"
    container_port   = 8080
  }
  # The GitHub deploy workflow owns the running image (it registers a new task-def revision from the
  # latest Terraform-defined one and rolls the service). Terraform still owns the task-def shape
  # (env, secrets, cpu/mem) and the service's desired/min/max count. So: config/infra changes go via
  # `terraform apply`; app code deploys go via the workflow (which picks up the latest task def).
  lifecycle {
    ignore_changes = [task_definition]
  }
}

resource "aws_appautoscaling_target" "app" {
  max_capacity       = var.max_count
  min_capacity       = var.min_count
  resource_id        = "service/${aws_ecs_cluster.main.name}/${aws_ecs_service.app.name}"
  scalable_dimension = "ecs:service:DesiredCount"
  service_namespace  = "ecs"
}

# 29 Dec (auto-scaling): copies are added quickly when busy and removed slowly when quiet. Three signals, whichever
# asks for more copies wins: CPU, memory, and requests per copy (reacts to a rush before CPU climbs).
# Scale-in waits 10 minutes so phones aren't moved between copies on every small dip (each removal re-connects
# the sockets that were on that copy; the apps reconnect by themselves).
resource "aws_appautoscaling_policy" "cpu" {
  name               = "${local.name}-cpu"
  policy_type        = "TargetTrackingScaling"
  resource_id        = aws_appautoscaling_target.app.resource_id
  scalable_dimension = aws_appautoscaling_target.app.scalable_dimension
  service_namespace  = aws_appautoscaling_target.app.service_namespace
  target_tracking_scaling_policy_configuration {
    target_value       = var.scale_cpu_target
    scale_in_cooldown  = 600
    scale_out_cooldown = 60
    predefined_metric_specification { predefined_metric_type = "ECSServiceAverageCPUUtilization" }
  }
}

resource "aws_appautoscaling_policy" "memory" {
  name               = "${local.name}-memory"
  policy_type        = "TargetTrackingScaling"
  resource_id        = aws_appautoscaling_target.app.resource_id
  scalable_dimension = aws_appautoscaling_target.app.scalable_dimension
  service_namespace  = aws_appautoscaling_target.app.service_namespace
  target_tracking_scaling_policy_configuration {
    target_value       = 75
    scale_in_cooldown  = 600
    scale_out_cooldown = 60
    predefined_metric_specification { predefined_metric_type = "ECSServiceAverageMemoryUtilization" }
  }
}

resource "aws_appautoscaling_policy" "requests" {
  name               = "${local.name}-requests"
  policy_type        = "TargetTrackingScaling"
  resource_id        = aws_appautoscaling_target.app.resource_id
  scalable_dimension = aws_appautoscaling_target.app.scalable_dimension
  service_namespace  = aws_appautoscaling_target.app.service_namespace
  target_tracking_scaling_policy_configuration {
    target_value       = var.scale_requests_per_copy_per_minute
    scale_in_cooldown  = 600
    scale_out_cooldown = 60
    predefined_metric_specification {
      predefined_metric_type = "ALBRequestCountPerTarget"
      resource_label         = "${aws_lb.public.arn_suffix}/${aws_lb_target_group.app.arn_suffix}"
    }
  }
}

# ------------------------------------------------------------------ alarms and budget
resource "aws_cloudwatch_metric_alarm" "alb_5xx" {
  alarm_name          = "${local.name}-alb-5xx"
  namespace           = "AWS/ApplicationELB"
  metric_name         = "HTTPCode_Target_5XX_Count"
  statistic           = "Sum"
  period              = 60
  evaluation_periods  = 3
  threshold           = 20
  comparison_operator = "GreaterThanThreshold"
  dimensions          = { LoadBalancer = aws_lb.public.arn_suffix }
  alarm_actions       = local.alarm_actions
}

resource "aws_cloudwatch_metric_alarm" "db_connections" {
  alarm_name          = "${local.name}-rds-connections"
  namespace           = "AWS/RDS"
  metric_name         = "DatabaseConnections"
  statistic           = "Average"
  period              = 60
  evaluation_periods  = 5
  threshold           = var.max_count * 10 * 0.8 # tasks x pool size, 80%
  comparison_operator = "GreaterThanThreshold"
  dimensions          = { DBInstanceIdentifier = aws_db_instance.pg.identifier }
  alarm_actions       = local.alarm_actions
}

resource "aws_budgets_budget" "monthly" {
  name         = "${local.name}-monthly"
  budget_type  = "COST"
  limit_amount = tostring(var.monthly_budget_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"
  cost_filter {
    name = "TagKeyValue"
    values = ["user:Project$exiwave"]
  }
  # 29 Dec: tell someone. 80% of the month's budget actually spent, and 100% forecast.
  dynamic "notification" {
    for_each = var.alarm_email == "" ? [] : [["ACTUAL", 80], ["FORECASTED", 100]]
    content {
      comparison_operator        = "GREATER_THAN"
      notification_type          = notification.value[0]
      threshold                  = notification.value[1]
      threshold_type             = "PERCENTAGE"
      subscriber_email_addresses = [var.alarm_email]
    }
  }
}

output "alb_dns_name" { value = aws_lb.public.dns_name }
output "api_url" {
  description = "Public HTTPS base URL for the backend API."
  value       = local.manage_dns ? "https://${local.api_fqdn}" : "https://${aws_lb.public.dns_name}"
}
output "ecr_repository_url" { value = aws_ecr_repository.backend.repository_url }
output "ecs_cluster" { value = aws_ecs_cluster.main.name }
output "ecs_service" { value = aws_ecs_service.app.name }
output "migrate_task_definition" { value = aws_ecs_task_definition.migrate.family }
