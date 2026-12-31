# Disposable, per-user install on GitHub-hosted Windows only.
$ErrorActionPreference = "Stop"
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') {
  throw 'Run on a clean GitHub-hosted Windows runner'
}
$installer = Get-Item 'release/PaperViz-*-win-x64.exe'
if (@($installer).Count -ne 1) { throw 'Expected a single NSIS candidate' }
$dest = Join-Path $env:RUNNER_TEMP ("PaperViz-" + [guid]::NewGuid().ToString("N"))
$env:PV_APP = Join-Path $dest 'PaperViz.exe'
$report = [ordered]@{ installer=(Get-FileHash $installer.FullName).Hash.ToLower(); runs=@() }
for ($i = 0; $i -lt 2; $i++) {
  $exe = Start-Process -FilePath $installer.FullName -ArgumentList "/S /D=$dest" -PassThru -Wait
  if ($exe.ExitCode -ne 0 -or !(Test-Path $env:PV_APP)) { throw 'Installation failed' }
  node tests/reader.cjs
  if ($LASTEXITCODE) { throw 'Installed application test failed' }
  $test = Get-Content -Raw evidence/nightly/release/installed-reader.json | ConvertFrom-Json
  if (!$test.passed -or !$test.packaged -or $test.platform -ne 'win32') { throw 'Wrong test target' }
  $remove = Join-Path $dest 'Uninstall PaperViz.exe'
  $uninstaller = Start-Process -FilePath $remove -ArgumentList '/S' -PassThru -Wait
  if ($uninstaller.ExitCode -ne 0 -or (Test-Path $env:PV_APP)) { throw 'Uninstall failed' }
  $report.runs += $test
}
$report['passed'] = $true
$report | ConvertTo-Json -Depth 8 | Set-Content -Encoding utf8NoBOM evidence/nightly/release/windows-native.json
