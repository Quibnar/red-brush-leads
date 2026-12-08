# Sets META_PAGE_TOKEN from a Meta system-user token and subscribes the Red Brush Page to leadgen.
# Run from the redbrush-app folder:  powershell -ExecutionPolicy Bypass -File scripts\set-meta-page-token.ps1
# Paste the system-user token ONLY at the hidden prompt. Nothing secret is printed or saved.
$ErrorActionPreference = 'Stop'
$pageId = '1377097848822087'
$graph  = 'https://graph.facebook.com/v24.0'

$secure = Read-Host 'Paste the system user token (input is hidden)' -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try { $userToken = ([Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)).Trim() }
finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
if (-not $userToken) { throw 'No token entered.' }

# 1. Exchange for the (non-expiring) Page token.
$page = Invoke-RestMethod "$graph/${pageId}?fields=name,access_token" -Headers @{ Authorization = "Bearer $userToken" }
if (-not $page.access_token) { throw 'Meta did not return a Page token. Check the system user has the Red Brush Page assigned.' }
Write-Host "Page token received for: $($page.name)"

# 2. Store it as a Firebase secret (via a temp file, deleted afterwards).
$tmp = Join-Path $env:TEMP ('pt-' + [guid]::NewGuid().ToString('N') + '.txt')
try {
  Set-Content -NoNewline -Encoding ascii -Path $tmp -Value $page.access_token
  firebase functions:secrets:set META_PAGE_TOKEN --data-file $tmp
  if ($LASTEXITCODE -ne 0) { throw 'firebase secrets:set failed (check: firebase login:list).' }
} finally { Remove-Item $tmp -ErrorAction SilentlyContinue }

# 3. Subscribe the Page to lead events for this app.
$sub = Invoke-RestMethod -Method Post "$graph/$pageId/subscribed_apps?subscribed_fields=leadgen" -Headers @{ Authorization = "Bearer $($page.access_token)" }
Write-Host "Page subscribed to leadgen: $($sub.success)"

Remove-Variable secure, userToken, page -ErrorAction SilentlyContinue
