# Disposable, per-user install on GitHub-hosted Windows only.
$ErrorActionPreference = "Stop"
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') {
  throw 'Run on a clean GitHub-hosted Windows runner'
}
$installer = Get-Item 'release/PaperViz-*-win-x64.exe'
if (@($installer).Count -ne 1) { throw 'Expected a single NSIS candidate' }
$dest = Join-Path $env:RUNNER_TEMP ("PaperViz-" + [guid]::NewGuid().ToString("N"))
$env:PV_APP = Join-Path $dest 'PaperViz.exe'
$candidate = (Get-Content -Raw package.json | ConvertFrom-Json).version
$version = if ($env:PV_PUBLIC_VERSION) { $env:PV_PUBLIC_VERSION } else { $candidate }
$report = [ordered]@{ installer=(Get-FileHash $installer.FullName).Hash.ToLower(); runs=@() }
for ($i = 0; $i -lt 2; $i++) {
  $exe = Start-Process -FilePath $installer.FullName -ArgumentList "/S /D=$dest" -PassThru -Wait
  if ($exe.ExitCode -ne 0 -or !(Test-Path $env:PV_APP)) { throw 'Installation failed' }
  $pe = [System.IO.File]::ReadAllBytes($env:PV_APP)
  $header = [BitConverter]::ToInt32($pe, 0x3c)
  if ([BitConverter]::ToUInt16($pe, $header + 4) -ne 0x8664) { throw 'Expected x64 runtime' }
  if ($i -eq 0 -and $version -eq $candidate) {
    if ($env:PV_PREVIOUS_05) {
      node tests/upgrade-installed.cjs
      if ($LASTEXITCODE) { throw 'Upgrade verification failed' }
    }
    node tests/setup-installed.cjs
    if ($LASTEXITCODE) { throw 'Default setup failed' }
    node tests/inbox-ui.cjs
    if ($LASTEXITCODE) { throw 'Installed Inbox test failed' }
    node tests/inbox-startup.cjs
    if ($LASTEXITCODE) { throw 'Inbox startup and deletion test failed' }
    node tests/guide-roundtrip.cjs
    if ($LASTEXITCODE) { throw 'Installed guide test failed' }
  }
  node tests/reader.cjs
  if ($LASTEXITCODE) { throw 'Installed application test failed' }
  $test = Get-Content -Raw evidence/nightly/release/installed-reader.json | ConvertFrom-Json
  if (!$test.passed -or !$test.packaged -or $test.platform -ne 'win32' -or $test.version -ne $version) { throw 'Wrong test target' }
  $remove = Join-Path $dest 'Uninstall PaperViz.exe'
  $uninstaller = Start-Process -FilePath $remove -ArgumentList '/S' -PassThru -Wait
  if ($uninstaller.ExitCode -ne 0 -or (Test-Path $env:PV_APP)) { throw 'Uninstall failed' }
  $report.runs += $test
}
$report['passed'] = $true
$report | ConvertTo-Json -Depth 8 | Set-Content -Encoding utf8NoBOM evidence/nightly/release/windows-native.json
