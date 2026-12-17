<#
.SYNOPSIS
  Build, run and test phpIDE (Windows PowerShell 5.1+ / PowerShell 7).

.DESCRIPTION
  build   Release build -> build\bin\phpide.exe (default)
  run     Debug build (console logs, web view devtools) -> build\bin\phpide-debug.exe, then start it
  dev     Hot-reload development mode (requires the Wails CLI)
  test    Go tests and UI tests
  clean   Remove build output and generated files

.EXAMPLE
  .\scripts\build.ps1
  .\scripts\build.ps1 run
  powershell -ExecutionPolicy Bypass -File .\scripts\build.ps1 run   # if scripts are blocked
#>
param(
  [ValidateSet('build', 'run', 'dev', 'test', 'clean')]
  [string]$Command = 'build'
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Ui = Join-Path $Root 'ui'
$Bin = Join-Path $Root 'build\bin'
$OnWindows = ($env:OS -eq 'Windows_NT')
$Npm = if ($OnWindows) { 'npm.cmd' } else { 'npm' }
$Exe = if ($OnWindows) { '.exe' } else { '' }

function Invoke-Native([string]$Title, [scriptblock]$Block) {
  Write-Host "==> $Title" -ForegroundColor Cyan
  $global:LASTEXITCODE = 0
  & $Block
  if ($LASTEXITCODE -ne 0) { throw "$Title failed (exit code $LASTEXITCODE)" }
}

function Test-Tool([string]$Name, [string]$Hint) {
  if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) { throw "$Name not found. $Hint" }
}

function Get-Version {
  if ($env:PHPIDE_VERSION) { return $env:PHPIDE_VERSION }
  if ((Test-Path (Join-Path $Root '.git')) -and (Get-Command git -ErrorAction SilentlyContinue)) {
    $ErrorActionPreference = 'Continue'
    $v = git -C $Root describe --tags --always --dirty 2>$null
    if ($LASTEXITCODE -eq 0 -and $v) { return "$v" }
  }
  return '0.0.0-dev'
}

function Build-Ui {
  Test-Tool 'node' 'Install Node.js 20+ from https://nodejs.org'
  if (-not (Test-Path (Join-Path $Ui 'node_modules'))) {
    Invoke-Native 'Installing UI dependencies' { & $Npm ci --prefix $Ui }
  }
  Invoke-Native 'Building UI' { & $Npm run build --prefix $Ui }
}

function Build-Go([switch]$DebugBuild) {
  Test-Tool 'go' 'Install Go from https://go.dev/dl/'
  New-Item -ItemType Directory -Force $Bin | Out-Null
  $version = Get-Version
  $ldflags = "-X phpide/internal/app.Version=$version"
  if ($DebugBuild) {
    $tags = 'desktop,production,debug'
    $out = Join-Path $Bin "phpide-debug$Exe"
  } else {
    $tags = 'desktop,production'
    $out = Join-Path $Bin "phpide$Exe"
    $ldflags += ' -s -w'
    if ($OnWindows) { $ldflags += ' -H windowsgui' }
  }
  Push-Location $Root
  try {
    Invoke-Native "Building Go ($tags, version $version)" { go build -tags $tags -ldflags $ldflags -o $out . }
  } finally { Pop-Location }
  Write-Host "    $out" -ForegroundColor Green
  return $out
}

switch ($Command) {
  'build' {
    Build-Ui
    $null = Build-Go
  }
  'run' {
    Build-Ui
    $out = Build-Go -DebugBuild
    Write-Host '==> Starting phpIDE (close the window to stop)' -ForegroundColor Cyan
    & $out
  }
  'dev' {
    Test-Tool 'wails' 'Install it with: go install github.com/wailsapp/wails/v2/cmd/wails@latest'
    Push-Location $Root
    try { Invoke-Native 'Starting wails dev' { wails dev } } finally { Pop-Location }
  }
  'test' {
    if (-not (Test-Path (Join-Path $Ui 'node_modules'))) {
      Invoke-Native 'Installing UI dependencies' { & $Npm ci --prefix $Ui }
    }
    Invoke-Native 'UI tests' { & $Npm test --prefix $Ui }
    Push-Location $Root
    try { Invoke-Native 'Go tests' { go test ./... } } finally { Pop-Location }
  }
  'clean' {
    Write-Host '==> Cleaning' -ForegroundColor Cyan
    $paths = @(
      $Bin,
      (Join-Path $Ui 'public\icons\material'),
      (Join-Path $Ui 'src\theme\icons\material.generated.json'),
      (Join-Path $Ui 'node_modules\.cache\phpide-icons.stamp')
    )
    foreach ($p in $paths) { if (Test-Path $p) { Remove-Item -Recurse -Force $p } }
    Get-ChildItem (Join-Path $Ui 'dist') -Force | Where-Object { $_.Name -ne '.gitkeep' } |
      Remove-Item -Recurse -Force
  }
}
