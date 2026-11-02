<#
  ExiWave: switch on GIF search and roll out the new server (WhatsApp parity rounds + Connect M2-M7 + chat sync).
  Run in PowerShell from C:\Users\gowth\IdeaProjects\exiwave:
      powershell -ExecutionPolicy Bypass -File .\enable-gifs-and-deploy.ps1
  Needs: git (signed in to GitHub), aws CLI (signed in, ap-south-1), terraform.

  The server code comes ready-merged in claude-release.bundle (built on top of your current
  prod/www-and-connect, 574 backend tests passing). No patch juggling.

  Order matters, because the ECS service picks up the newest task definition only when GitHub deploys:
    1. Terraform (GIF switch still off): creates the giphy-api-key secret + new web headers.
    2. You paste the GIPHY key (hidden) -> stored in AWS Secrets Manager. Never printed or saved.
    3. giphy_secret_enabled = true, Terraform again -> new task definition with the key.
    4. RDS snapshot, then push to main -> GitHub Actions builds and rolls out the server.
  It asks before every step that changes anything.
#>
$ErrorActionPreference = 'Continue'   # git/terraform write progress to stderr; we check exit codes ourselves
Set-Location -Path $PSScriptRoot
$env:AWS_REGION = 'ap-south-1'; $env:AWS_DEFAULT_REGION = 'ap-south-1'

function Need($cmd) { if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { Write-Host "Missing '$cmd'. Install it and sign in, then run this again." -ForegroundColor Red; exit 1 } }
function Check($what) { if ($LASTEXITCODE -ne 0) { Write-Host "`n$what failed (exit $LASTEXITCODE). Stopped here - nothing after this step was done." -ForegroundColor Red; exit 1 } }
function Ask($q) { (Read-Host "$q [y/N]") -match '^(y|yes)$' }
Need git; Need aws; Need terraform

$branch = 'prod/www-and-connect'
$bundle = Join-Path $PSScriptRoot 'claude-release.bundle'
if (-not (Test-Path $bundle)) { Write-Host "claude-release.bundle not found next to this script." -ForegroundColor Red; exit 1 }

aws sts get-caller-identity --query Account --output text; Check "AWS sign-in check"

# ---------------------------------------------------------------- 1. code (local only)
Write-Host "`n== 1. Server code ==" -ForegroundColor Cyan
git checkout $branch 2>&1 | Out-Host; Check "git checkout"
git fetch origin 2>&1 | Out-Host; Check "git fetch"
git diff --quiet HEAD -- src pom.xml infra/terraform/*.tf; if ($LASTEXITCODE -ne 0) { Write-Host "There are uncommitted changes in src/, pom.xml or infra/. Commit or stash them first." -ForegroundColor Red; exit 1 }
git fetch $bundle release:claude-release --force 2>&1 | Out-Host; Check "reading claude-release.bundle"
$already = ((git rev-parse "HEAD^{tree}") -eq (git rev-parse "claude-release^{tree}")) -and ((git rev-parse "HEAD~1") -eq (git rev-parse "origin/$branch"))
if (-not $already -and (git rev-parse HEAD) -ne (git rev-parse "origin/$branch")) { Write-Host "Your $branch differs from GitHub. Pull/push it first so nothing is lost." -ForegroundColor Red; exit 1 }
$msg = @"
WhatsApp parity rounds 1-7, Connect M2-M7, chat & history sync, GIF search

- Groups/privacy, channels, usernames, change number, call links, 1024-member groups
- Translate & writing help, GIF search proxy, community announcements, passkeys, profile languages
- Wave transfer mode (move chats between two phones of the same account)
- Connect conversations, catalog sources, alerts; chat settings and device history sync
- Migrations V27-V33, V40-V41 (additive)
- Terraform: GIPHY secret, web call/location headers

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Npmty7SzxAM4HoujHtVNyS
"@
$msgFile = Join-Path $env:TEMP 'exiwave-release-msg.txt'; [IO.File]::WriteAllText($msgFile, $msg)
git merge-base --is-ancestor HEAD claude-release 2>$null; $anc = $LASTEXITCODE
if ($already) {
  Write-Host "  release already committed locally" -ForegroundColor Green
  if (-not ([string](git log -1 --format=%s)).StartsWith('WhatsApp', [StringComparison]::Ordinal)) { git commit --amend -q -F $msgFile; Check "fixing the commit message" }
} elseif ($anc -ne 0) {
  git merge-base --is-ancestor claude-release HEAD
  if ($LASTEXITCODE -eq 0) { Write-Host "  release is already in $branch" -ForegroundColor Green }
  else { Write-Host "$branch has moved since the release was prepared. Ask Claude to rebuild claude-release.bundle." -ForegroundColor Red; exit 1 }
} else {
  git merge --squash claude-release 2>&1 | Out-Host; Check "git merge --squash"
  git commit -F $msgFile 2>&1 | Out-Host; Check "git commit"
  Write-Host "  committed locally (not pushed yet)" -ForegroundColor Green
}

# ---------------------------------------------------------------- 2. terraform, GIF switch off
Write-Host "`n== 2. Terraform: create the GIF secret and new web headers ==" -ForegroundColor Cyan
Push-Location infra\terraform
terraform init -input=false 2>&1 | Out-Host; Check "terraform init"
$tfvars = 'terraform.tfvars'
$t = Get-Content $tfvars -Raw
if ($t -match '(?m)^\s*giphy_secret_enabled\s*=\s*true') { Write-Host "  giphy_secret_enabled is already true in terraform.tfvars" }
Write-Host "Terraform will show its plan and ask 'yes'. Expect: 1 new secret, CloudFront header updates, maybe a new task definition." -ForegroundColor Yellow
Write-Host "Anything that destroys or replaces RDS, Redis, the ALB or the ECS service -> answer no and stop." -ForegroundColor Yellow
terraform apply -var 'giphy_secret_enabled=false'; Check "terraform apply (secret)"

# ---------------------------------------------------------------- 3. the key
Write-Host "`n== 3. GIPHY key ==" -ForegroundColor Cyan
$secretId = (aws secretsmanager describe-secret --secret-id exiwave-prod/giphy-api-key --query Name --output text)
if ($LASTEXITCODE -ne 0 -or -not $secretId) { Write-Host "Couldn't find the giphy-api-key secret in AWS." -ForegroundColor Red; Pop-Location; exit 1 }
$has = (aws secretsmanager list-secret-version-ids --secret-id $secretId --query "length(Versions)" --output text)
if ($has -ne '0' -and -not (Ask "  $secretId already has a value. Replace it?")) { Write-Host "  keeping the stored key" }
else {
  $sec = Read-Host "  Paste your GIPHY API key (hidden)" -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
  $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr); [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
  if ([string]::IsNullOrWhiteSpace($plain)) { Write-Host "No key entered." -ForegroundColor Red; Pop-Location; exit 1 }
  aws secretsmanager put-secret-value --secret-id $secretId --secret-string $plain.Trim() | Out-Null
  $code = $LASTEXITCODE; $plain = $null; $LASTEXITCODE = $code; Check "storing the key"
  Write-Host "  stored in $secretId" -ForegroundColor Green
}

# ---------------------------------------------------------------- 4. terraform, GIF switch on
Write-Host "`n== 4. Turn GIF search on ==" -ForegroundColor Cyan
$t = Get-Content $tfvars -Raw
if ($t -match '(?m)^\s*giphy_secret_enabled\s*=') { $t = $t -replace '(?m)^\s*giphy_secret_enabled\s*=.*$', 'giphy_secret_enabled = true' }
else { $t = $t.TrimEnd() + "`r`ngiphy_secret_enabled = true`r`n" }
Set-Content -Path $tfvars -Value $t -NoNewline
Write-Host "Expect: a new ECS task definition revision that adds EXIWAVE_GIPHY_API_KEY. The running server switches to it in step 5." -ForegroundColor Yellow
terraform apply; Check "terraform apply (GIF on)"
Pop-Location

# ---------------------------------------------------------------- 5. production rollout
Write-Host "`n== 5. Roll out the server ==" -ForegroundColor Cyan
Write-Host "Pushing to main starts GitHub Actions -> new image -> ECS. Database migrations V23-V33 and V40-V41 run on start (all additive)." -ForegroundColor Yellow
if ((Read-Host "Type DEPLOY to take a database snapshot and roll out (anything else stops here)") -ne 'DEPLOY') {
  Write-Host "Stopped before deploying. The GIF key and Terraform changes are in place; run this script again to deploy." ; exit 0
}
$snap = "exiwave-prod-pg-before-parity-" + (Get-Date -Format 'yyyyMMdd-HHmm')
Write-Host "  snapshot $snap (takes a few minutes)..."
aws rds create-db-snapshot --db-instance-identifier exiwave-prod-pg --db-snapshot-identifier $snap | Out-Null; Check "RDS snapshot"
aws rds wait db-snapshot-available --db-snapshot-identifier $snap; Check "waiting for the snapshot"
Write-Host "  snapshot ready" -ForegroundColor Green

git push origin $branch 2>&1 | Out-Host; Check "git push $branch"
git push origin "${branch}:main" 2>&1 | Out-Host; Check "git push to main"
Write-Host "Pushed. Watch it at https://github.com/evolvexinnovations/exiwave/actions (about 10 minutes)." -ForegroundColor Green
if (Get-Command gh -ErrorAction SilentlyContinue) { Start-Sleep 15; gh run watch --repo evolvexinnovations/exiwave --exit-status (gh run list --repo evolvexinnovations/exiwave --workflow deploy.yml --limit 1 --json databaseId -q '.[0].databaseId') }

Write-Host "`nWhen the deploy is green: GIFs show in the phone's sticker picker (GIF tab) and the GIF button on ExiWave Web." -ForegroundColor Green
Write-Host "If anything looks wrong, the snapshot $snap holds the database from just before the rollout."
