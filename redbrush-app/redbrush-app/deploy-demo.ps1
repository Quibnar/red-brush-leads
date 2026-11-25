# deploy-demo.ps1
# Builds the Red Brush demo (three style versions + switcher) in stub-API mode
# and deploys it to a Firebase Hosting PREVIEW CHANNEL named "demo".
#
# One-time setup first (run these yourself in this same folder):
#   firebase logout                 # sign out of the old Google account
#   firebase login                  # sign in with the account that owns the project
#   firebase use --add              # pick the Firebase project, alias it "default"
#
# Then just run this script:  .\deploy-demo.ps1
# It prints a temporary https://<project>--demo-xxxx.web.app URL to share.

$ErrorActionPreference = "Stop"
Set-Location -Path $PSScriptRoot

Write-Host "==> Building demo (VITE_API_MODE=stub so the quote form works without a backend)..." -ForegroundColor Cyan
$env:VITE_API_MODE = "stub"
npm run build
if ($LASTEXITCODE -ne 0) { Write-Host "Build failed." -ForegroundColor Red; exit 1 }

Write-Host "==> Deploying to Firebase preview channel 'demo' (expires in 30 days)..." -ForegroundColor Cyan
firebase hosting:channel:deploy demo --expires 30d
if ($LASTEXITCODE -ne 0) { Write-Host "Deploy failed. Are you logged in (firebase login) and is a project selected (firebase use --add)?" -ForegroundColor Red; exit 1 }

Write-Host ""
Write-Host "Done. Share the Channel URL printed above with the client." -ForegroundColor Green
Write-Host "Tip: append ?style=v1 / ?style=v2 / ?style=v3 to deep-link a specific version;" -ForegroundColor Green
Write-Host "     the floating 'Style' control (bottom-right) toggles between all three." -ForegroundColor Green
if ($Host.Name -eq 'ConsoleHost') { Read-Host "Press Enter to close" }
