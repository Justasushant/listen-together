$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$cred=Import-Clixml "$env:LOCALAPPDATA/ListenTogether/atlas.clixml"
$env:ATLAS_USER=$cred.UserName
$env:ATLAS_PASSWORD=$cred.GetNetworkCredential().Password
try { node database.js @args } finally {Remove-Item Env:ATLAS_PASSWORD}
exit $LASTEXITCODE
