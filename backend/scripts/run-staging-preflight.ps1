# Staging preflight launcher (BL-2B).
#
#   cd C:\Projects\nexus-app\backend
#   .\scripts\run-staging-preflight.ps1
#
# Prompts for the staging connection string so it is never written to a file,
# never passed on a command line, and never pasted into a chat transcript. The
# expected host is typed separately and deliberately: it must come from the
# Render dashboard, not from the URL, or the independence check is meaningless.
#
# The variables stay set in this PowerShell session afterwards, so the follow-up
# commands (prisma migrate status, the holiday importer) target the same
# verified database without being re-entered.

$ErrorActionPreference = 'Stop'

Write-Host ''
Write-Host 'Staging preflight' -ForegroundColor Cyan
Write-Host 'Read these from the Render dashboard, not from the connection string.'
Write-Host ''

$expectedHost = Read-Host 'Staging DB host (external, ends in -postgres.render.com)'
if ([string]::IsNullOrWhiteSpace($expectedHost)) { throw 'Host is required.' }

$expectedName = Read-Host 'Staging DB name [apex_os_staging_db]'
if ([string]::IsNullOrWhiteSpace($expectedName)) { $expectedName = 'apex_os_staging_db' }

# Masked at the prompt, then converted back only into this process's environment.
$secure = Read-Host 'Staging External Database URL' -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
  $url = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
}
if ([string]::IsNullOrWhiteSpace($url)) { throw 'DATABASE_URL is required.' }

$env:APP_ENV                  = 'staging'
$env:EXPECTED_STAGING_DB_HOST = $expectedHost.Trim()
$env:EXPECTED_STAGING_DB_NAME = $expectedName.Trim()
$env:DATABASE_URL             = $url.Trim()

Write-Host ''
Write-Host 'Session configured (URL not shown):' -ForegroundColor Green
Write-Host "  APP_ENV                  = $env:APP_ENV"
Write-Host "  EXPECTED_STAGING_DB_HOST = $env:EXPECTED_STAGING_DB_HOST"
Write-Host "  EXPECTED_STAGING_DB_NAME = $env:EXPECTED_STAGING_DB_NAME"
Write-Host ''

npx ts-node scripts/staging-preflight.ts

Write-Host ''
Write-Host 'Keep this window open. The verified variables live in this session,' -ForegroundColor Yellow
Write-Host 'and backend\.env no longer supplies a fallback if they are lost.' -ForegroundColor Yellow
