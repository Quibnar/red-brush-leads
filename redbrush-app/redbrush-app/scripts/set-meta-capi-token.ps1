# Meta Conversions API token for the "Red Brush CRM" dataset (29486601394331719).
# Run from the redbrush-app folder:
#   powershell -ExecutionPolicy Bypass -File scripts\set-meta-capi-token.ps1             # check token + save as META_CAPI_TOKEN secret
#   powershell -ExecutionPolicy Bypass -File scripts\set-meta-capi-token.ps1 -Backfill   # check token + send the last 7 days of Meta leads
# Paste the token ONLY at the hidden prompt. Nothing secret is printed or kept.
param([switch]$Backfill)
$ErrorActionPreference = 'Stop'
$datasetId = '29486601394331719'
$graph = 'https://graph.facebook.com/v24.0'

$secure = Read-Host 'Paste the Conversions API token (input is hidden)' -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try { $token = ([Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)).Trim() }
finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
if (-not $token) { throw 'No token entered.' }

# 1. Check the token can see the dataset.
$ds = Invoke-RestMethod "$graph/${datasetId}?fields=name" -Headers @{ Authorization = "Bearer $token" }
Write-Host "Token works for dataset: $($ds.name)"

$tmp = Join-Path $env:TEMP ('capi-' + [guid]::NewGuid().ToString('N') + '.txt')
try {
  Set-Content -NoNewline -Encoding ascii -Path $tmp -Value $token
  if ($Backfill) {
    node scripts/backfill-meta-crm.mjs --apply --token-file $tmp
    if ($LASTEXITCODE -ne 0) { throw 'backfill failed (see above).' }
  } else {
    # 2. Store it as a Firebase secret (via a temp file, deleted afterwards).
    firebase functions:secrets:set META_CAPI_TOKEN --data-file $tmp
    if ($LASTEXITCODE -ne 0) { throw 'firebase secrets:set failed (check: firebase login:list).' }
    Write-Host 'Saved as META_CAPI_TOKEN.'
  }
} finally { Remove-Item $tmp -ErrorAction SilentlyContinue }
Remove-Variable secure, token -ErrorAction SilentlyContinue
