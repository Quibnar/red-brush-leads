# deploy-portal.ps1 — ships the Painter Portal release to production.
#
#   1. Cloud Functions (new portal callables + role-aware admin/users/pages) and
#      Firestore + Storage security rules          (from redbrush-app\redbrush-app)
#   2. Admin dashboard (Applications page, Users roles)   (from admin-dashboard)
#   3. Painter portal static site -> hosting site "red-brush-portal"  (this folder)
#
# Prereq: `firebase login` with the account that owns the red-brush project.
# Run from anywhere:   .\deploy-portal.ps1

$ErrorActionPreference = "Stop"
$root   = Split-Path -Parent $PSScriptRoot           # ...\Red Brush Leads
$app    = Join-Path $root "redbrush-app\redbrush-app"
$admin  = Join-Path $root "admin-dashboard"
$portal = $PSScriptRoot

function Step($msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }
function Check($what) { if ($LASTEXITCODE -ne 0) { Write-Host "$what failed." -ForegroundColor Red; if ($Host.Name -eq 'ConsoleHost') { Read-Host "Press Enter to close" }; exit 1 } }

Step "Building + testing functions"
Set-Location (Join-Path $app "functions")
npm run build; Check "Functions build"
npx vitest run; Check "Functions tests"

Step "Deploying functions + security rules"
Set-Location $app
firebase deploy --project red-brush --only "functions:painterRegister,functions:painterSaveApplication,functions:adminReviewApplication,functions:portalSendVerification,functions:manageAdmins,functions:grantAdmin,functions:pages,firestore:rules,storage"
Check "Functions/rules deploy"

Step "Ensuring hosting site red-brush-portal exists"
$sites = firebase hosting:sites:list --project red-brush 2>&1 | Out-String
if ($sites -notmatch "red-brush-portal") {
  firebase hosting:sites:create red-brush-portal --project red-brush; Check "Create hosting site"
}

Step "Deploying admin dashboard"
Set-Location $admin
firebase deploy --project red-brush --only hosting; Check "Admin deploy"

Step "Deploying painter portal"
Set-Location $portal
firebase deploy --project red-brush --only hosting; Check "Portal deploy"

Write-Host "`nDone. Portal: https://red-brush-portal.web.app  (custom domain: https://redbrushleads.com once DNS is connected)" -ForegroundColor Green
Write-Host "One-time: Firebase console > Authentication > Settings > Authorized domains: add redbrushleads.com and red-brush-portal.web.app" -ForegroundColor Yellow
if ($Host.Name -eq 'ConsoleHost') { Read-Host "Press Enter to close" }
