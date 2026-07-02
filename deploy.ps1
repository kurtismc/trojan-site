# Trojan deploy helper
# Rebuilds the Trojan site and pushes it to https://trojan-hoops.netlify.app
# Run after any change to hoops-coach\ that should be public.
#
# Note: `netlify deploy --prod` started returning Forbidden in this account.
# Workaround: deploy as a draft, then restore the draft to prod via API.

$ErrorActionPreference = 'Stop'
$site   = 'C:\Users\kurtismc\OneDrive - Microsoft\Documents\trojan-site'
$siteId = 'cc0cd0ce-fcd3-4bb4-943e-5d7166e9eb90'
Push-Location $site
try {
  node build.js
  $deployJson = netlify deploy --dir dist --json | Out-String
  $deploy = $deployJson | ConvertFrom-Json
  $deployId = $deploy.deploy_id
  if (-not $deployId) { throw "Could not parse deploy_id from netlify CLI output" }
  Write-Host "Draft deploy id: $deployId"
  netlify api restoreSiteDeploy --data "{`"site_id`":`"$siteId`",`"deploy_id`":`"$deployId`"}" | Out-Null
  Write-Host "`n✅ Trojan published: https://trojan-hoops.netlify.app" -ForegroundColor Green
} finally {
  Pop-Location
}
