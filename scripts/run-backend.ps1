# ExiWave backend runner (Windows PowerShell).
# Loads .env.rds, builds the jar if needed, then runs the backend against Amazon RDS.
# First run applies the Flyway schema to RDS automatically; sign-in works with the test OTP code.
#
#   cd C:\Users\gowth\IdeaProjects\exiwave
#   powershell -ExecutionPolicy Bypass -File scripts\run-backend.ps1
#
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (-not (Test-Path ".env.rds")) { Write-Error ".env.rds not found. Create it (see docs/RDS_QUICKSTART.md)."; exit 1 }
Get-Content ".env.rds" | ForEach-Object {
  if ($_ -match '^\s*#' -or $_ -notmatch '=') { return }
  $k, $v = $_ -split '=', 2
  [Environment]::SetEnvironmentVariable($k.Trim(), $v.Trim(), "Process")
}

$jar = Get-ChildItem -Path "target" -Filter "exiwave-backend-*.jar" -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $jar) {
  Write-Host "Building the backend (first time; downloads dependencies)..." -ForegroundColor Cyan
  & .\mvnw.cmd -q -DskipTests package
  $jar = Get-ChildItem -Path "target" -Filter "exiwave-backend-*.jar" | Select-Object -First 1
}

Write-Host "Starting ExiWave backend against RDS (Flyway migrates on first run)..." -ForegroundColor Green
Write-Host "Health:  http://localhost:8080/actuator/health" -ForegroundColor DarkGray
Write-Host "API docs: http://localhost:8080/swagger-ui" -ForegroundColor DarkGray
& java "-Duser.timezone=UTC" -jar $jar.FullName
