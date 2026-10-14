# ExiWave backend — deployment

The backend runs as a container on **ECS Fargate** behind an **Application Load Balancer**, with
**RDS for PostgreSQL** and **ElastiCache Redis**, all in `ap-south-1`. Everything is described by the
Terraform in `infra/terraform/`. This guide is the end-to-end path from an empty AWS account to a
live `https://api.exiwave.com`.

```
 phone/app  ──HTTPS/WSS──▶  ALB (443, ACM cert)  ──HTTP──▶  ECS Fargate (Spring Boot :8080)
                                                               ├─▶ RDS PostgreSQL (private)
                                                               └─▶ ElastiCache Redis (private)
```

---

## 0. Prerequisites (one-time)

- An AWS account and the AWS CLI configured (`aws sts get-caller-identity` works).
- Terraform ≥ 1.6 and Docker installed locally.
- A **VPC with at least two public and two private subnets** across two AZs. (The stack does not
  create the VPC — pass the existing IDs in.)
- To let Terraform manage HTTPS automatically: the domain's **Route 53 hosted zone** must exist.
  Register `exiwave.com` in Route 53 (Console → Route 53 → Registered domains), which creates the
  zone. If the domain is registered elsewhere, create a hosted zone for it and point the registrar's
  nameservers at Route 53.

### 0a. Remote state backend (recommended)

Terraform state holds sensitive values; keep it in S3 with DynamoDB locking, not on your laptop.
Create these once (names must be globally unique for the bucket):

```bash
aws s3api create-bucket --bucket exiwave-tfstate --region ap-south-1 \
  --create-bucket-configuration LocationConstraint=ap-south-1
aws s3api put-bucket-versioning --bucket exiwave-tfstate --versioning-configuration Status=Enabled
aws dynamodb create-table --table-name exiwave-tflock --billing-mode PAY_PER_REQUEST \
  --attribute-definitions AttributeName=LockID,AttributeType=S \
  --key-schema AttributeName=LockID,KeyType=HASH --region ap-south-1
```

Then uncomment and keep the `backend "s3"` block in `infra/terraform/versions.tf`.

---

## 1. Configure

```bash
cd infra/terraform
cp terraform.tfvars.example terraform.tfvars   # terraform.tfvars is gitignored
```

Edit `terraform.tfvars`: set `environment`, `vpc_id`, the subnet lists, and `domain_name`
(e.g. `exiwave.com`). Leave `image` as the placeholder for now — the first apply only needs the
ECR repo to exist.

---

## 2. First deploy

Because the ECR repository is created by this same stack, the image does not exist on the first
apply. Do it in stages.

**2.1 — Create the infrastructure (ECR, RDS, Redis, ALB, cert, DNS, ECS service):**

```bash
terraform init
terraform apply
```

ACM validation and the RDS instance take a few minutes. When it finishes, note the outputs:

```bash
terraform output ecr_repository_url   # where to push the image
terraform output api_url              # https://api.exiwave.com
```

The ECS service will be running but unhealthy until an image is pushed — that's expected.

**2.2 — Put the real secret values in Secrets Manager.** Terraform creates the secret *containers*
but never their values (so secrets never land in state). Set each one:

```bash
P=exiwave-prod
aws secretsmanager put-secret-value --secret-id $P/jwt-secret        --secret-string "$(openssl rand -base64 36)"
aws secretsmanager put-secret-value --secret-id $P/hash-pepper       --secret-string "$(openssl rand -base64 24)"
aws secretsmanager put-secret-value --secret-id $P/internal-api-token --secret-string "$(openssl rand -base64 24)"
aws secretsmanager put-secret-value --secret-id $P/db-password       --secret-string "$(openssl rand -base64 24)"
# redis-auth, turn-secret, expo-push-token: set when you enable those features.
```

**2.3 — Build and push the image:**

```bash
ECR=$(terraform output -raw ecr_repository_url)
aws ecr get-login-password --region ap-south-1 | docker login --username AWS --password-stdin "${ECR%/*}"
TAG=$(git rev-parse --short HEAD)
docker build -t "$ECR:$TAG" ../..          # Dockerfile is at the repo root
docker push "$ECR:$TAG"
```

Set `image = "<ECR>:<TAG>"` in `terraform.tfvars`, then:

```bash
terraform apply    # registers the task definitions against the real image
```

**2.4 — Run the database migration** (Flyway creates the ~38 tables). The stack defines a one-off
`migrate` task definition:

```bash
terraform output -raw migrate_task_definition   # family name
# Run it once on the private subnets (fill in subnet/SG ids), or use the deploy.yml workflow which
# does this automatically. It exits 0 when migration succeeds.
```

**2.5 — Verify:**

```bash
curl -fsS "$(terraform output -raw api_url)/actuator/health/readiness"   # -> {"status":"UP"}
```

Point the mobile app at the `api_url` (`EXPO_PUBLIC_API_BASE_URL=https://api.exiwave.com`).

---

## 3. Subsequent deploys

Use the **Deploy (manual)** GitHub Actions workflow (`.github/workflows/deploy.yml`): it builds and
pushes the image, runs the migration task, rolls the service with a circuit breaker, and verifies
health — all gated behind a GitHub Environment approval. It assumes an AWS OIDC deploy role; create
one and set the repo/Environment variables it reads (`AWS_DEPLOY_ROLE_ARN`, `AWS_REGION`,
`ECR_REPOSITORY`, `ECS_CLUSTER`, `ECS_SERVICE`, `ECS_TASKDEF`, `ECS_MIGRATE_TASKDEF`,
`ECS_NETWORK_CONFIG`, `HEALTH_URL`). Until that's set up, repeat steps 2.3–2.5 from the CLI.

---

## 4. Local run against RDS (smoke test, no deploy)

To run the backend on your machine against the RDS database (the app must be able to reach RDS:
RDS **Publicly accessible = Yes** and its security group must allow your IP on 5432):

```powershell
cd C:\Users\gowth\IdeaProjects\exiwave
$env:EXIWAVE_DB_URL="jdbc:postgresql://exiwave-prod.cnook00i2qj5.ap-south-1.rds.amazonaws.com:5432/postgres?sslmode=require"
$env:EXIWAVE_DB_USERNAME="postgres"; $env:EXIWAVE_DB_PASSWORD="<db password>"
$env:EXIWAVE_JWT_SECRET="<32+ chars>"; $env:EXIWAVE_HASH_PEPPER="<random>"; $env:EXIWAVE_INTERNAL_API_TOKEN="<random>"
$env:EXIWAVE_OTP_DEV_CODE="123456"; $env:EXIWAVE_SMS_PROVIDER="log-metadata"
.\mvnw.cmd -DskipTests spring-boot:run
```

Then `POST /api/v1/auth/otp/request` with `{"phoneNumber":"+9198..."}`, and
`POST /api/v1/auth/otp/verify` with the dev code `123456` returns an access token.

---

## 5. Before a public launch (hardening checklist)

- [ ] **Rotate the RDS password** used during early testing (it was shared in chat/this repo's
      `.env.rds`) and store the new one only in Secrets Manager (`$P/db-password`).
- [ ] Run with the **prod Spring profile** and **remove `EXIWAVE_OTP_DEV_CODE`** so the fixed test
      code no longer signs anyone in.
- [ ] Wire a **real SMS provider** for OTP delivery (`EXIWAVE_SMS_PROVIDER`) — e.g. an Indian gateway
      (MSG91), AWS SNS, or Twilio.
- [ ] Set the **Expo push token** (`$P/expo-push-token`) and `EXIWAVE_PUSH_PROVIDER=expo` for
      notifications.
- [ ] Stand up a **TURN server** (coturn) for WebRTC and set `EXIWAVE_TURN_*` / `turn-secret`; a
      `turn.exiwave.com` cert is covered if you used a wildcard ACM cert.
- [ ] Confirm RDS is **not** publicly accessible in production (only the local smoke test needs that).
- [ ] Restrict `allowed_origins` to the real app/web origins.
