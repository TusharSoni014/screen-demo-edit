# One-time setup on Windows: Python venv + the `clauditor` command, the studio UI build,
# and a `clauditor` launcher in ~\.local\bin so agents can start `clauditor mcp`.
# Usage (PowerShell):  & "<repo>\scripts\setup.ps1"  [-NoCuda] [-NoUI] [-NoLauncher] [-LauncherDir <dir>]
param([switch]$NoCuda, [switch]$NoUI, [switch]$NoLauncher, [string]$LauncherDir = "$HOME\.local\bin")
$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) { throw "ffmpeg (with libass) must be on PATH" }
$py = (Get-Command py -ErrorAction SilentlyContinue) ? "py -3" : "python"
if (-not (Test-Path "$repo\.venv")) { Invoke-Expression "$py -m venv `"$repo\.venv`"" }
$python = "$repo\.venv\Scripts\python.exe"
& $python -m pip install -q --upgrade pip
if ($LASTEXITCODE) { throw "pip upgrade failed" }
$gpu = -not $NoCuda -and (Get-Command nvidia-smi -ErrorAction SilentlyContinue)
$target = if ($gpu) { "$repo[cuda]" } else { "$repo" }
Write-Host "installing clauditor $(if ($gpu) { '(with CUDA wheels for Whisper)' } else { '(CPU Whisper)' })..."
& $python -m pip install -q -e $target
if ($LASTEXITCODE) { throw "pip install failed (see the error above)" }
$exe = "$repo\.venv\Scripts\clauditor.exe"

if (-not $NoUI) {
  $node = Get-Command node -ErrorAction SilentlyContinue
  if (-not $node) { Write-Warning "Node.js 20+ not found: skipped the studio UI (clauditor ui / clauditor mcp need it)." }
  elseif ([int]((& node --version).TrimStart('v').Split('.')[0]) -lt 20) { Write-Warning "Node.js 20+ needed for the studio; found $(& node --version). Skipped the UI." }
  else {
    Push-Location "$repo\ui"
    try {
      Write-Host "installing and building the studio UI..."
      & npm ci --no-audit --no-fund --loglevel=error
      if ($LASTEXITCODE) { throw "npm ci failed" }
      & node node_modules/next/dist/bin/next build | Out-Null
      if ($LASTEXITCODE) { throw "the UI build failed (run: cd ui; npx next build)" }
    } finally { Pop-Location }
  }
}

if (-not $NoLauncher) {
  New-Item -ItemType Directory -Force $LauncherDir | Out-Null
  # the pip launcher keeps the venv's python path inside it, so a copy works from anywhere
  Copy-Item -Force $exe (Join-Path $LauncherDir "clauditor.exe")
  $onPath = ($env:PATH -split ';') -contains $LauncherDir
  Write-Host "launcher: $(Join-Path $LauncherDir 'clauditor.exe')"
  if (-not $onPath) {
    Write-Host "  $LauncherDir is not on your PATH. Add it (Settings > Environment Variables > Path)" -ForegroundColor Yellow
    Write-Host "  or use the full path $exe in agent configs (clauditor agents does that for you)." -ForegroundColor Yellow
  }
}

& $exe --help | Select-Object -First 1
Write-Host ""
Write-Host "clauditor is installed. Next:"
Write-Host "  clauditor agents     connect Claude Code, Codex, Cursor, Gemini CLI, VS Code, Claude Desktop, Windsurf"
Write-Host "  clauditor ui         open the studio in your browser"
