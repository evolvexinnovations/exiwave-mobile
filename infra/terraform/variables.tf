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

variable "sms_provider" {
  type        = string
  default     = "none"
  description = "OTP SMS provider: none | log-metadata | sns | msg91. msg91 needs msg91_template_id and the msg91-auth-key secret (msg91_secret_enabled = true)."
}

variable "sms_sender_id" {
  type        = string
  default     = ""
  description = "DLT-registered Sender ID / Header for India SMS (e.g. EXIWVE)."
}

variable "sms_entity_id" {
  type        = string
  default     = ""
  description = "DLT Principal Entity ID (PEID). Required to deliver SMS to Indian numbers via SNS."
}

variable "sms_otp_template" {
  type        = string
  default     = ""
  description = "Exact text of the approved DLT OTP content template, with {#var#} where the code goes. Must match the DLT template character for character. Empty = backend default wording."
}

variable "sms_template_id" {
  type        = string
  default     = ""
  description = "DLT Content Template ID for the OTP message. Required for India; the message text must match the registered template exactly."
}

variable "otp_dev_code" {
  type        = string
  default     = ""
  description = "Pre-launch test code. Combined with otp_test_numbers, lets only those numbers sign in without real SMS. Leave empty (and clear otp_test_numbers) before public launch."
}

variable "otp_test_numbers" {
  type        = string
  default     = ""
  description = "Comma-separated E.164 numbers allowed to sign in with otp_dev_code while real SMS/DLT is pending."
}
variable "alarm_sns_topic_arn" {
  type = string
  default = ""
}
variable "monthly_budget_usd" {
  type = number
  default = 500
}

variable "firebase_project_id" {
  description = "Firebase project id used for Phone Auth sign-in (ID-token verification). Blank disables /auth/firebase/verify."
  type        = string
  default     = "exiwave"
}

variable "turn_uris" {
  description = "Comma-separated TURN URIs (hosted provider or coturn). Blank = STUN only (calls across mobile networks will fail)."
  type        = string
  default     = ""
}
variable "turn_username" {
  description = "Static TURN username for a hosted provider (Metered/Twilio/Xirsys)."
  type        = string
  default     = ""
}
variable "turn_credential" {
  description = "Static TURN credential for a hosted provider."
  type        = string
  default     = ""
  sensitive   = true
}

variable "ai_provider" {
  description = "@Exi answer provider: \"openai-compatible\" or \"none\". The API key lives in Secrets Manager (<name>/ai-fallback-api-key, 7 Dec: gpt-6-luna is primary)."
  type        = string
  default     = "openai-compatible"
}
variable "ai_base_url" {
  description = "OpenAI-compatible base URL (OpenAI: https://api.openai.com/v1; Groq: https://api.groq.com/openai/v1; Sarvam: https://api.sarvam.ai/v1; etc.)."
  type        = string
  default     = "https://api.openai.com/v1"
}
variable "ai_model" {
  description = "Model name for @Exi answers (a current OpenAI chat model when provider is OpenAI)."
  type        = string
  default     = "gpt-4o-mini"
}

variable "livekit_url" {
  description = "LiveKit server URL (wss://<project>.livekit.cloud). Key/secret live in Secrets Manager (livekit-api-key / livekit-api-secret)."
  type        = string
  default     = "wss://exiwave-0mo8jkpa.livekit.cloud"
}

# ------------------------------------------------------------------ ExiWave Connect / Admin Console
variable "platform_admin_phones" {
  type        = string
  default     = ""
  description = "Comma-separated E.164 numbers granted SUPER_ADMIN of the Admin Console once their ExiWave account exists."
}

variable "public_base_url" {
  type        = string
  default     = "https://api.exiwave.org"
  description = "Public API base used to display webhook and API-trigger URLs."
}

variable "connect_secret_enabled" {
  type        = bool
  default     = false
  description = "Set true after storing a base64 32-byte key in <name>/connect-secret-key (openssl rand -base64 32). Enables connector credentials and webhook secrets."
}

variable "msg91_template_id" {
  type        = string
  default     = ""
  description = "MSG91 template (flow) id for the OTP SMS — MSG91's own id, not the DLT template id. The DLT details are linked to it in the MSG91 panel."
}

variable "msg91_otp_var" {
  type        = string
  default     = "otp"
  description = "Variable name in the MSG91 template where the code goes (##otp## -> otp)."
}

variable "msg91_secret_enabled" {
  type        = bool
  default     = false
  description = "Set true after storing the MSG91 auth key in <name>/msg91-auth-key. An empty secret blocks task start."
}

variable "youtube_secret_enabled" {
  type        = bool
  default     = false
  description = "Set true after storing a YouTube Data API v3 key in <name>/youtube-api-key. Lets Exi open the exact video."
}

variable "spotify_client_id" {
  type        = string
  default     = ""
  description = "Spotify developer app Client ID (not secret). The Client Secret goes in <name>/spotify-client-secret."
}

variable "spotify_secret_enabled" {
  type        = bool
  default     = false
  description = "Set true after storing the Spotify Client Secret in <name>/spotify-client-secret. Lets Exi open the exact song."
}

variable "giphy_secret_enabled" {
  type        = bool
  default     = false
  description = "Set true after storing a GIPHY API key in <name>/giphy-api-key. Turns on GIF and sticker search in chats."
}

# ------------------------------------------------------------------ ExiWave Connect business plans
variable "razorpay_key_id" {
  type        = string
  default     = ""
  description = "Razorpay key id (rzp_live_… or rzp_test_…). Public — the browser needs it to open Checkout. The key secret goes to Secrets Manager."
}

variable "razorpay_secret_enabled" {
  type        = bool
  default     = false
  description = "Set true after storing the Razorpay key secret in <name>/razorpay-key-secret and the webhook secret in <name>/razorpay-webhook-secret."
}

variable "plan_monthly_paise" {
  type        = number
  default     = 49900
  description = "Starting monthly verification (tick) subscription price in paise (₹499 = 49900). Used only until the price exists in the database; then Admin → Pricing owns it."
}

variable "plan_yearly_paise" {
  type        = number
  default     = 598800
  description = "Starting yearly verification subscription price in paise (₹5,988 = 12 × ₹499). Used only until the price exists in the database; then Admin → Pricing owns it."
}

# ------------------------------------------------------------------ Exi pictures (2 Dec 2026)
variable "image_provider" {
  description = "Exi image creation: \"openai-compatible\" or \"none\" (off). Key in Secrets Manager (<name>/image-api-key) with image_secret_enabled = true."
  type        = string
  default     = "none"
}
variable "image_base_url" {
  description = "Images API base URL (OpenAI: https://api.openai.com/v1; Together AI: https://api.together.xyz/v1)."
  type        = string
  default     = "https://api.openai.com/v1"
}
variable "image_model" {
  description = "Image model, e.g. gpt-image-2.6-flare (OpenAI) or black-forest-labs/FLUX.1-schnell (Together)."
  type        = string
  default     = "gpt-image-2.6-flare"
}
variable "image_size" {
  description = "size sent to the images API (OpenAI style, e.g. 1024x1024). Empty for providers that use width/height in image_extra_json."
  type        = string
  default     = "1024x1024"
}
variable "image_extra_json" {
  description = "Extra provider fields as JSON, e.g. {\"quality\":\"low\"} or {\"width\":768,\"height\":768,\"steps\":4,\"response_format\":\"base64\"}."
  type        = string
  default     = ""
}
variable "image_limit_per_user" {
  description = "Pictures each account may create."
  type        = number
  default     = 10
}
variable "image_quota_period" {
  description = "total = image_limit_per_user ever; month = that many every calendar month."
  type        = string
  default     = "total"
}
variable "image_secret_enabled" {
  description = "Reference <name>/image-api-key in the task. Store the value first (an empty secret blocks task start)."
  type        = bool
  default     = false
}

variable "web_search_secret_enabled" {
  description = "Set true after storing a Tavily (or compatible) web-search API key in <name>/web-search-api-key. Lets Exi answer weather/news/\"latest\" questions with real live data instead of guessing."
  type        = bool
  default     = false
}

# 10 Dec: Google Programmable Search as a web-search provider for Exi, preferred over Tavily when set.
variable "google_search_engine_id" {
  description = "Google Programmable Search Engine id (\"cx\") from programmablesearchengine.google.com. Not secret - blank disables Google search (Exi falls back to Tavily, if configured)."
  type        = string
  default     = ""
}
variable "google_search_secret_enabled" {
  description = "Set true after storing a Google Cloud API key (Custom Search JSON API enabled) in <name>/google-search-api-key. Needs google_search_engine_id set too."
  type        = bool
  default     = false
}

# 6 Dec: backup AI provider for Exi, used whenever the main one fails (no credit, bad key, quota, outage).
variable "ai_fallback_base_url" {
  description = "Backup OpenAI-compatible endpoint, e.g. https://api.openai.com/v1. Empty = no backup."
  type        = string
  default     = ""
}
variable "ai_fallback_model" {
  description = "Backup model name (a current OpenAI chat model when the backup is OpenAI)."
  type        = string
  default     = ""
}
variable "ai_fallback_secret_enabled" {
  description = "Set true once the exiwave-<env>/ai-fallback-api-key secret has a value in Secrets Manager (an empty secret blocks task start)."
  type        = bool
  default     = false
}

# 11 Dec: a bigger model on the main AI provider for hard Exi questions (explain, write, code, maths, plans).
variable "ai_big_model" {
  description = "Model id on the main provider (same base URL and key as ai_model) for hard questions. Blank = off."
  type        = string
  default     = ""
}

# 29 Dec (auto-scaling)
variable "scale_cpu_target" {
  description = "Average CPU % across backend copies that auto-scaling aims for (lower = more headroom, more copies)."
  type        = number
  default     = 55
}
variable "scale_requests_per_copy_per_minute" {
  description = "Requests per minute per backend copy before another copy is added."
  type        = number
  default     = 1500
}
