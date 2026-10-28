# ExiWave — production setup: www.exiwave.org (website) + web.exiwave.org (web app)

_Prepared 2026-10-27, updated 2026-10-28 (website and web app split onto separate hosts). Every step below changes production and is run by you._

Status 2026-10-28: the www/apex infrastructure (web.tf) is applied and Deployed (no content yet). `app.tf` (web.exiwave.org) is not applied yet.

## Target

| Host | Serves | How |
|---|---|---|
| `https://www.exiwave.org` | public website (static, `exiwave-web/site/`) — no API access in its CSP | S3 (private) → CloudFront (TLS, HTTP/3, security headers) — `web.tf` |
| `https://exiwave.org` | 301 → `https://www.exiwave.org` (path + query kept) | same CloudFront distribution, CloudFront Function |
| `https://web.exiwave.org` | ExiWave Web app: device linking (QR) + chat (`/`) and Connect / Admin Console (`/#/console`) | separate S3 bucket + CloudFront distribution + certificate — `app.tf` |
| `https://api.exiwave.org` | backend (already live) | ALB → ECS Fargate |

Everything is Terraform in `infra/terraform/web.tf` (enabled by `web_domain`) and `infra/terraform/app.tf` (enabled by `app_domain`), using the Route 53 zone `exiwave.org`
that the stack already manages. Cost: CloudFront + S3 for a static site is typically a few USD/month at launch traffic
(PriceClass_200 so India is served from local edges).

## 0. Blockers before you announce the site — read first

1. **Anyone can sign in as anyone today.** `terraform.tfvars` has `otp_dev_code = "123456"` with
   `otp_test_numbers = "*"`. On a public website that means any visitor can sign in to **any** account (including
   a future Admin Console super admin) with code 123456. Before go-live set `otp_test_numbers` to an explicit list
   (your own numbers) — or empty both once SMS/DLT delivery works — and `terraform apply`.
   Do **not** set `platform_admin_phones` while the wildcard is on.
2. Real SMS (SNS + DLT sender ID/template) is still pending → until then only the allow-listed numbers can sign in.
   That is fine for a soft launch, not for public sign-ups.
3. From the earlier status doc: rotate the RDS password used during testing and make RDS not publicly accessible.
4. Terraform state is a local file on your PC (`infra/terraform/terraform.tfstate`). Back it up before applying;
   moving it to S3 + DynamoDB locking is recommended before anyone else runs Terraform.

## 1. Backend changes (one branch, one PR)

```powershell
cd C:\Users\gowth\IdeaProjects\exiwave
git checkout -b prod/www-and-connect
git apply exiwave-connect-backend.patch      # ExiWave Connect + Admin Console (if you're shipping it now)
git apply exiwave-prod-web.patch             # web.tf (www.exiwave.org), provider alias, this runbook
git add -A; git commit -m "Prod: www.exiwave.org hosting + ExiWave Connect"
git push -u origin prod/www-and-connect      # open a PR -> CI runs tests + terraform validate
```
Merge to `main` only after CI is green (merging deploys the backend; Flyway V22 runs on boot).
The two patches are independent — `exiwave-prod-web.patch` alone is enough for hosting the site.

## 2. Terraform variables (`infra/terraform/terraform.tfvars`)

```hcl
web_domain        = "www.exiwave.org"
web_redirect_apex = true                     # exiwave.org -> www
app_domain        = "web.exiwave.org"        # the web app (linking, chat, console)
allowed_origins   = "https://web.exiwave.org,https://www.exiwave.org,https://exiwave.org,https://api.exiwave.org"

otp_test_numbers  = "+91XXXXXXXXXX"          # explicit list - NOT "*" (see 0.1)

# ExiWave Connect (only with exiwave-connect-backend.patch):
# platform_admin_phones  = "+91XXXXXXXXXX"   # your number, only after otp_test_numbers is no longer "*"
# connect_secret_enabled = true              # only after step 3
```
(The backend already allows `https://*.exiwave.org` for CORS/WebSocket; `allowed_origins` just makes it explicit.)

## 3. Secret for ExiWave Connect (skip if not shipping Connect yet)

```powershell
$k = [Convert]::ToBase64String((1..32 | ForEach-Object { Get-Random -Max 256 }))   # or: openssl rand -base64 32
aws secretsmanager put-secret-value --region ap-south-1 --secret-id exiwave-prod/connect-secret-key --secret-string $k
```
The secret resource is created by the first `terraform apply`; run that apply, store the value, then set
`connect_secret_enabled = true` and apply again. (An empty secret referenced by the task blocks ECS task start.)

## 4. Apply

```powershell
cd C:\Users\gowth\IdeaProjects\exiwave\infra\terraform
copy terraform.tfstate terraform.tfstate.before-www
terraform init        # picks up the us-east-1 provider alias (no new providers to download)
terraform plan -out www.plan
terraform apply www.plan
terraform output web_url; terraform output app_url; terraform output app_bucket; terraform output app_distribution_id
```
Expected plan for `app.tf` (≈ 15 to add): app S3 bucket + ownership/public-block/encryption/versioning/lifecycle/policy, OAC,
ACM certificate in **us-east-1** for web.exiwave.org + 1 validation record, cache policy, response-headers policy,
distribution, 2 alias records — plus an in-place update of the www response-headers policy (CSP `connect-src 'self'`).
For reference, the earlier www part (already applied) was ≈ 17: S3 bucket + ownership/public-block/encryption/versioning/lifecycle/policy,
OAC, ACM certificate in **us-east-1** (www + apex) + 2 validation records, CloudFront function, cache policy,
response-headers policy, distribution, 4 alias records (A/AAAA for www and apex).
If you applied the Connect patch, also expect an updated ECS task definition (new env vars) and one new
Secrets Manager secret. Anything touching RDS, the ALB or the ECS service other than that → stop and check.

Timing: certificate validation ~2–5 min, CloudFront deployment ~5–15 min.
If apply fails with "record already exists" for `exiwave.org`, the apex already has an A record (e.g. registrar
parking) — delete it in Route 53 or set `web_redirect_apex = false`.

**After every `terraform apply`, run the GitHub workflow "Deploy backend"** — apply resets the ECS task to the image
in tfvars (`v3`), the workflow puts the latest image back.

## 5. Deploy the website and the web app

```powershell
cd C:\Users\gowth\IdeaProjects\exiwave-web
.\scripts\deploy-site.ps1            # site\ -> www.exiwave.org (s3 sync + invalidation)
.\scripts\deploy-prod.ps1            # web app -> web.exiwave.org (npm ci, typecheck, tests, build, s3 sync, invalidation)
```
CI alternative: put `exiwave-web` in its own GitHub repo, set `web_github_subject` (its OIDC subject, e.g.
`repo:evolvexinnovations@189187012/exiwave-web@<repo-id>:*`) and apply → `terraform output web_deploy_role_arn`;
in the repo set secret `AWS_DEPLOY_ROLE_ARN` and variables `AWS_REGION=ap-south-1`,
`WEB_S3_BUCKET` = app_bucket, `CLOUDFRONT_DISTRIBUTION_ID` = app_distribution_id (the role may deploy both buckets). Pushes to `main` then deploy (`.github/workflows/deploy.yml`).

## 6. Verify

```powershell
curl.exe -sI https://www.exiwave.org          # 200, strict-transport-security, content-security-policy, x-frame-options: DENY
curl.exe -sI https://web.exiwave.org          # 200, same headers; CSP connect-src includes api.exiwave.org
curl.exe -sI https://exiwave.org              # 301 location: https://www.exiwave.org/
curl.exe -sI http://www.exiwave.org           # 301 to https
curl.exe -s https://api.exiwave.org/actuator/health/readiness   # {"status":"UP"}
```
Then in a browser: `https://www.exiwave.org` (website), `https://web.exiwave.org` (QR linking page), `https://web.exiwave.org/#/console` (sign in with an
allow-listed number). Browser dev-tools console must show no CSP errors.
The CSP was tested locally against a production build (console, builder, connectors, analytics: 0 violations);
the app CSP allows only `self`, `https://api.exiwave.org` and `wss://api.exiwave.org`; the website CSP allows `self` only.

## 7. Rollback

* Site: S3 versioning keeps previous objects 30 days — redeploy the previous build (or restore object versions) and
  invalidate `/index.html`. Taking a host down entirely: set `web_domain = ""` or `app_domain = ""` and apply (removes records + distribution).
* Backend: revert the merge commit on `main` (deploy rolls back the image). V22 is additive; it does not need reverting.

## 8. After launch

* Mobile app: the "Linked devices" hint already says `web.exiwave.org` — matches the app host.
* Remove `otp_dev_code` / `otp_test_numbers` once SMS works; turn on Multi-AZ RDS and ≥ 2 tasks when traffic grows.
* Add uptime monitoring (e.g. CloudWatch Synthetics on www + api) — the Admin Console shows uptime as N/A until then.
