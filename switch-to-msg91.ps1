<#
  Switches ExiWave sign-in SMS to MSG91. Run from C:\Users\gowth\IdeaProjects\exiwave:
      powershell -ExecutionPolicy Bypass -File .\switch-to-msg91.ps1
  1. asks for your MSG91 auth key (hidden) and stores it in AWS Secrets Manager
  2. updates infra\terraform\terraform.tfvars (sms_provider = msg91, template id, secret switch)
  3. runs terraform apply (shows the plan, you type yes)
#>
$ErrorActionPreference = 'Continue'
Set-Location -Path $PSScriptRoot
function Fail($m) { Write-Host "`n$m" -ForegroundColor Red; exit 1 }

Write-Host "`n== 1. MSG91 auth key ==" -ForegroundColor Cyan
$sec = Read-Host "Paste your MSG91 auth key (nothing shows while you paste) and press Enter" -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
$key = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr).Trim(); [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
if ($key.Length -lt 10) { Fail "That doesn't look like an MSG91 auth key. Nothing was changed." }
aws secretsmanager put-secret-value --secret-id exiwave-prod/msg91-auth-key --secret-string $key --region ap-south-1 | Out-Null
$code = $LASTEXITCODE; $key = $null
if ($code -ne 0) { Fail "Couldn't store the key in AWS (is the AWS CLI signed in?). Nothing else was changed." }
Write-Host "  stored in exiwave-prod/msg91-auth-key" -ForegroundColor Green

Write-Host "`n== 2. Server settings ==" -ForegroundColor Cyan
$f = 'infra\terraform\terraform.tfvars'
$t = Get-Content $f -Raw
$t = $t -replace '(?m)^\s*sms_provider\s*=.*$', 'sms_provider  = "msg91"'
foreach ($kv in @(@('msg91_template_id', '"6ae30bee0acbce453a052192"'), @('msg91_secret_enabled', 'true'))) {
  if ($t -match "(?m)^\s*$($kv[0])\s*=") { $t = $t -replace "(?m)^\s*$($kv[0])\s*=.*$", "$($kv[0]) = $($kv[1])" }
  else { $t = $t.TrimEnd() + "`r`n$($kv[0]) = $($kv[1])`r`n" }
}
Set-Content -Path $f -Value $t -NoNewline
Write-Host "  sms_provider = msg91, template 6ae30bee0acbce453a052192, key switched on" -ForegroundColor Green

Write-Host "`n== 3. Terraform ==" -ForegroundColor Cyan
Write-Host "Expect: 2 to add, 0 to change, 2 to destroy (the app and migrate task definitions). Anything else -> type no." -ForegroundColor Yellow
Push-Location infra\terraform
terraform apply
$code = $LASTEXITCODE
Pop-Location
if ($code -ne 0) { Fail "Terraform didn't finish. Send Claude a screenshot." }

Write-Host "`nDone. Last step: GitHub -> Actions -> Deploy backend -> Run workflow (branch main). After it's green, real SMS codes are on." -ForegroundColor Green
