#!/usr/bin/env sh
# One-time setup on macOS/Linux: Python venv + the `clauditor` command, the studio UI build,
# and a `clauditor` link in ~/.local/bin so agents can start `clauditor mcp`.
# Options: --no-cuda  --no-ui  --no-launcher     (Windows: use scripts/setup.ps1)
set -e
repo="$(cd "$(dirname "$0")/.." && pwd)"
cuda=auto; ui=1; launcher=1
for arg in "$@"; do
  case "$arg" in
    --no-cuda) cuda=0 ;; --no-ui) ui=0 ;; --no-launcher) launcher=0 ;;
    *) echo "unknown option $arg"; exit 2 ;;
  esac
done
command -v ffmpeg >/dev/null || { echo "ffmpeg (with libass) must be on PATH"; exit 1; }
[ -d "$repo/.venv" ] || python3 -m venv "$repo/.venv"
py="$repo/.venv/bin/python"
"$py" -m pip install -q --upgrade pip
if [ "$cuda" = auto ] && [ "$(uname -s)" = Linux ] && command -v nvidia-smi >/dev/null; then
  echo "installing clauditor (with CUDA wheels for Whisper)..."; "$py" -m pip install -q -e "$repo[cuda]"
else
  echo "installing clauditor (CPU Whisper)..."; "$py" -m pip install -q -e "$repo"
fi

if [ "$ui" = 1 ]; then
  if command -v node >/dev/null && [ "$(node --version | sed 's/^v//; s/\..*//')" -ge 20 ]; then
    echo "installing and building the studio UI..."
    (cd "$repo/ui" && npm ci --no-audit --no-fund --loglevel=error && node node_modules/next/dist/bin/next build >/dev/null)
  else
    echo "warning: Node.js 20+ not found; skipped the studio UI (clauditor ui / clauditor mcp need it)"
  fi
fi

if [ "$launcher" = 1 ]; then
  mkdir -p "$HOME/.local/bin"
  ln -sf "$repo/.venv/bin/clauditor" "$HOME/.local/bin/clauditor"
  echo "launcher: $HOME/.local/bin/clauditor"
  case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) echo "  add $HOME/.local/bin to your PATH (or let 'clauditor agents' use the full path)";; esac
fi

echo
echo "clauditor is installed. Next:"
echo "  clauditor agents     connect Claude Code, Codex, Cursor, Gemini CLI, VS Code, Claude Desktop, Windsurf"
echo "  clauditor ui         open the studio in your browser"
