# Windows x64, PowerShell 5.1 or later. No admin permissions or policy changes.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

function Get-PaperVizRelease($Release) {
  if ($Release.draft -ne $false -or $Release.prerelease -ne $false -or
      $Release.tag_name -cnotmatch '^v[1-9][0-9]*\.[0-9]+(\.[1-9][0-9]*)?$') {
    throw 'No stable release with default setup.'
  }
  $tag = $Release.tag_name
  $base = "https://github.com/ZEVIN17/PaperViz/releases/download/$tag"
  $label = $tag.Substring(1)
  $name = "PaperViz-V$label-win-x64.exe"
  $digests = @{}
  foreach ($file in @($name,'SHA256SUMS.txt')) {
    $item = @($Release.assets | Where-Object { $_.name -ceq $file })
    if ($item.Count -ne 1 -or $item[0].state -cne 'uploaded' -or
        $item[0].browser_download_url -cne "$base/$file" -or
        $item[0].digest -cnotmatch '^sha256:[a-f0-9]{64}$') {
      throw 'Invalid release metadata.'
    }
    $digests[$file] = $item[0].digest.Substring(7)
  }
  if ($label.Split('.').Count -eq 2) { $label += '.0' }
  return @{ Base=$base; Name=$name; Version=$label; Digests=$digests }
}

function Get-PaperVizFile($Plan, $File, $Dir) {
  $path = Join-Path $Dir $File
  Invoke-WebRequest -UseBasicParsing -Uri "$($Plan.Base)/$File" -OutFile $path -TimeoutSec 600
  if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne $Plan.Digests[$File]) {
    throw 'Digest mismatch.'
  }
  return $path
}

function Install-PaperViz {
  $arch = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
  if ($env:OS -ne 'Windows_NT' -or $arch -ne 'AMD64' -or $env:PV_HOME) {
    throw 'Requires a current-user Windows x64 session without a test profile.'
  }
  if (Get-Process -Name PaperViz -ErrorAction SilentlyContinue) { throw 'PaperViz is open. No changes made.' }
  $plan = Get-PaperVizRelease (Invoke-RestMethod -Uri 'https://api.github.com/repos/ZEVIN17/PaperViz/releases/latest' -TimeoutSec 30)
  $dest = Join-Path $env:LOCALAPPDATA 'Programs\PaperViz'
  $rows = @(Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue |
    Where-Object { $_.DisplayName -eq 'PaperViz' -and $_.InstallLocation })
  if ($rows.Count -gt 1) { throw 'Multiple installations found.' }
  if ($rows.Count -eq 1) {
    $dest = [IO.Path]::GetFullPath($rows[0].InstallLocation)
    if ($dest -notmatch '^[A-Za-z]:\\' -or $dest -match '["\r\n]') { throw 'Invalid install location.' }
  }
  $exe = Join-Path $dest 'PaperViz.exe'
  if (Test-Path -LiteralPath $dest) {
    if (((Get-Item -LiteralPath $dest).Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        !(Test-Path -LiteralPath $exe -PathType Leaf)) { throw 'Installation directory occupied.' }
    $prior = (Get-Item -LiteralPath $exe).VersionInfo
    if ($prior.ProductName -cne 'PaperViz' -or $prior.ProductVersion -notmatch '^\d+\.\d+\.\d+(\.0)?$' -or
        [version]$prior.ProductVersion -gt [version]($plan.Version+'.0')) { throw 'Different or newer application installed.' }
  } elseif ($rows.Count) { throw 'Previous installation unavailable.' }

  $stage = Join-Path ([IO.Path]::GetTempPath()) ('paperviz-' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $stage | Out-Null
  try {
    $sums = Get-PaperVizFile $plan 'SHA256SUMS.txt' $stage
    $matchesForFile = @(Get-Content -LiteralPath $sums | Where-Object { $_.EndsWith('  '+$plan.Name) })
    if ($matchesForFile.Count -ne 1 -or $matchesForFile[0] -cne ($plan.Digests[$plan.Name]+'  '+$plan.Name)) {
      throw 'Release checksums disagree.'
    }
    $installer = Get-PaperVizFile $plan $plan.Name $stage
    if (Get-Process -Name PaperViz -ErrorAction SilentlyContinue) { throw 'PaperViz is open.' }
    $process = Start-Process -FilePath $installer -ArgumentList "/S /D=$dest" -PassThru -Wait
    if ($process.ExitCode -ne 0 -or !(Test-Path -LiteralPath $exe -PathType Leaf)) { throw 'Installation failed.' }
    $info = (Get-Item -LiteralPath $exe).VersionInfo
    if ($info.ProductName -cne 'PaperViz' -or $info.ProductVersion -notin @($plan.Version,($plan.Version+'.0'))) {
      throw 'Unexpected application version.'
    }
    $nonce = [guid]::NewGuid().ToString('N')
    $setup = Start-Process -FilePath $exe -ArgumentList "--setup-defaults=$nonce" -PassThru -Wait
    if ($setup.ExitCode -ne 0) { throw 'PaperViz could not prepare the library.' }
    $receipt = Get-Content -LiteralPath (Join-Path $env:APPDATA 'PaperViz\default-setup.json') -Encoding UTF8 -Raw | ConvertFrom-Json
    if ($receipt.ok -ne $true -or $receipt.nonce -cne $nonce -or $receipt.version -cne $plan.Version) {
      throw 'Could not verify PaperViz initialization.'
    }
    $receipt | ConvertTo-Json -Depth 4 -Compress
  } finally {
    Remove-Item -LiteralPath $stage -Recurse -Force
  }
}
if ($MyInvocation.InvocationName -ne '.') { Install-PaperViz }
