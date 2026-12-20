<#
  Installs PR1ME on a Samsung Tizen TV from this PC.

  TV side, once: Apps panel > type 12345 on the remote > Developer mode ON > Host PC IP = this PC's IP > restart the TV.

  .\install.ps1 -TvIp 192.168.50.82 -CertDir C:\path\to\certs

  CertDir holds author.p12 and distributor.p12. The password comes from -Password, password.txt in CertDir, or a prompt.
  If it also has device-profile.xml, it is sent to the TV first (Samsung certificates made for your TV's DUID need it).
#>
param(
  [string]$TvIp,
  [string]$CertDir,
  [string]$Password,
  [string]$Sdb,
  [switch]$BuildOnly
)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$appId = 'PR1MEtizen.PR1ME'

# 1. Package app\ into dist\PR1ME.wgt (a zip). Entries need '/' separators, which Compress-Archive on PowerShell 5 does not write.
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$dist = Join-Path $root 'dist'
New-Item -ItemType Directory -Force $dist | Out-Null
$wgt = Join-Path $dist 'PR1ME.wgt'
if (Test-Path $wgt) { Remove-Item $wgt }
$appDir = (Resolve-Path (Join-Path $root 'app')).Path
$zip = [System.IO.Compression.ZipFile]::Open($wgt, 'Create')
try {
  Get-ChildItem $appDir -Recurse -File | ForEach-Object {
    $name = $_.FullName.Substring($appDir.Length + 1).Replace('\', '/')
    [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $name)
  }
} finally { $zip.Dispose() }
Write-Host "Packaged $wgt"
if ($BuildOnly) { return }

# 2. Find TizenSdb, the small sdb client that ships with Apps2Samsung / Jellyfin2Samsung.
if (-not $Sdb) {
  $Sdb = @(
    (Get-ChildItem (Join-Path $root 'tools') -Filter 'TizenSdb*.exe' -ErrorAction SilentlyContinue),
    (Get-ChildItem 'C:\Program Files\Apps2Samsung\Assets\TizenSDB' -Filter 'TizenSdb*.exe' -ErrorAction SilentlyContinue)
  ) | Where-Object { $_ } | Select-Object -First 1 -ExpandProperty FullName
}
if (-not $Sdb -or -not (Test-Path $Sdb)) { throw 'TizenSdb*.exe not found. Put it in tools\ or pass -Sdb <path>.' }

function Invoke-Sdb {
  $out = & $Sdb @args 2>&1 | Out-String
  Write-Host $out.Trim()
  # Exit code or a leading "Error:" only: TizenSdb prints harmless lines like "Pull skipped or failed".
  if ($LASTEXITCODE -ne 0 -or $out -match '(?im)^\s*Error:') { throw "TizenSdb $($args[0]) failed" }
  return $out
}

# 3. Sign with your certificate.
if (-not $CertDir) { throw 'Pass -CertDir: the folder with author.p12 and distributor.p12 (see README).' }
$author = Join-Path $CertDir 'author.p12'
$distributor = Join-Path $CertDir 'distributor.p12'
foreach ($f in $author, $distributor) { if (-not (Test-Path $f)) { throw "Missing $f" } }
if (-not $Password) {
  $pwFile = Join-Path $CertDir 'password.txt'
  if (Test-Path $pwFile) { $Password = (Get-Content $pwFile -Raw).Trim() }
  else {
    $sec = Read-Host 'Certificate password' -AsSecureString
    $Password = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
  }
}
Invoke-Sdb resign $wgt $author $distributor $Password | Out-Null

# 4. Install on the TV and start it.
if (-not $TvIp) { $TvIp = Read-Host 'TV IP address' }
Invoke-Sdb connect $TvIp | Out-Null
# The TV's own folder for pushed packages, e.g. /home/owner/share/tmp/sdk_tools
$toolPath = '/home/owner/share/tmp/sdk_tools'
if ((Invoke-Sdb capability $TvIp) -match 'sdk_toolpath:\s*(\S+)') { $toolPath = $Matches[1] }
$profileXml = Join-Path $CertDir 'device-profile.xml'
if (Test-Path $profileXml) { Invoke-Sdb permit-install $TvIp $profileXml $toolPath | Out-Null }
$res = Invoke-Sdb install $TvIp $wgt $toolPath
if ($res -notmatch 'install completed') { throw 'The TV did not confirm the install (see the output above).' }
Invoke-Sdb launch $TvIp $appId | Out-Null
Write-Host "PR1ME is installed on $TvIp." -ForegroundColor Green
