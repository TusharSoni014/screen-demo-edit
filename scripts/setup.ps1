# One-time setup: creates .venv in the repo and installs the `sde` command.
# Usage (PowerShell, from anywhere):  & "<repo>\scripts\setup.ps1"   [-NoCuda]
param([switch]$NoCuda)
$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) { throw "ffmpeg (with libass) must be on PATH" }
$py = (Get-Command py -ErrorAction SilentlyContinue) ? "py -3" : "python"
if (-not (Test-Path "$repo\.venv")) { Invoke-Expression "$py -m venv `"$repo\.venv`"" }
$pip = "$repo\.venv\Scripts\python.exe"
& $pip -m pip install -q --upgrade pip
if ($LASTEXITCODE) { throw "pip upgrade failed" }
$target = if ($NoCuda) { "$repo" } else { "$repo[cuda]" }
& $pip -m pip install -q -e $target
if ($LASTEXITCODE) { throw "pip install failed (see the error above)" }
& "$repo\.venv\Scripts\sde.exe" --help | Select-Object -First 3
Write-Host "sde installed: $repo\.venv\Scripts\sde.exe"
