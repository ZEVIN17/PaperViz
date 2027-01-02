# Run only the release parser. PV_HOME also prevents installation in this test.
$ErrorActionPreference = 'Stop'
if (!$env:PV_META -or !$env:PV_HOME) { throw 'Missing fixture' }
. (Join-Path $PSScriptRoot '../integrations/paperviz-install/scripts/install-windows.ps1')
$fixtures = Get-Content -LiteralPath $env:PV_META -Encoding UTF8 -Raw | ConvertFrom-Json
foreach ($fixture in $fixtures) {
  try {
    $plan = Get-PaperVizRelease $fixture
    Write-Output "$($plan.Version) $($plan.Name)"
  } catch {
    if ($_.Exception.Message -notin @('No stable release with default setup.', 'Invalid release metadata.')) {
      throw
    }
    Write-Output 'rejected'
  }
}
