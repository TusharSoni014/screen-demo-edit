#!/usr/bin/env sh
# One-time setup (macOS/Linux/Git Bash): creates .venv and installs `sde`. Pass --no-cuda to skip GPU wheels.
set -e
repo="$(cd "$(dirname "$0")/.." && pwd)"
command -v ffmpeg >/dev/null || { echo "ffmpeg (with libass) must be on PATH"; exit 1; }
[ -d "$repo/.venv" ] || python3 -m venv "$repo/.venv" 2>/dev/null || python -m venv "$repo/.venv"
py="$repo/.venv/bin/python"; [ -x "$py" ] || py="$repo/.venv/Scripts/python.exe"
"$py" -m pip install -q --upgrade pip
if [ "$1" = "--no-cuda" ]; then "$py" -m pip install -q -e "$repo"; else "$py" -m pip install -q -e "$repo[cuda]"; fi
"$py" -m screen_demo_edit.cli --help | head -3
