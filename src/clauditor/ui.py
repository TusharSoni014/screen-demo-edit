"""Start clauditor studio: a local web UI to review and run edits, with an MCP server
for agents at http://127.0.0.1:PORT/mcp.

usage: clauditor ui [--port 3210] [--dev] [--no-open]
Needs Node.js 20+ and the repo checkout (the ui/ folder). The first start installs
the UI's packages and builds it (a minute or two); later starts are instant.
Only this computer can reach it (it listens on 127.0.0.1 and refuses other hosts).
"""
import argparse, os, shutil, socket, subprocess, sys, threading, time, webbrowser

ap = argparse.ArgumentParser(prog="clauditor ui")
ap.add_argument("--port", type=int, default=3210)
ap.add_argument("--dev", action="store_true", help="run the Next.js dev server (hot reload)")
ap.add_argument("--no-open", action="store_true", help="don't open a browser tab")
a = ap.parse_args()

repo = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ui = os.path.join(repo, "ui")
if not os.path.exists(os.path.join(ui, "package.json")):
    sys.exit("clauditor ui needs the repo checkout (ui/ folder not found next to src/). "
             "Clone https://github.com/TusharSoni014/clauditor and install it with scripts/setup.ps1 or setup.sh.")

node, npm = shutil.which("node"), shutil.which("npm")
if not node or not npm:
    sys.exit("clauditor ui needs Node.js 20 or newer (https://nodejs.org); node/npm not found on PATH.")
ver = subprocess.run([node, "--version"], capture_output=True, text=True).stdout.strip()
if int(ver.lstrip("v").split(".")[0] or 0) < 20:
    sys.exit(f"clauditor ui needs Node.js 20 or newer; found {ver}.")

with socket.socket() as s:
    if s.connect_ex(("127.0.0.1", a.port)) == 0:
        sys.exit(f"port {a.port} is already in use (is clauditor ui already running? open http://127.0.0.1:{a.port}); "
                 "or pick another with --port")

def newest(paths):
    m = 0.0
    for p in paths:
        p = os.path.join(ui, p)
        if os.path.isfile(p):
            m = max(m, os.path.getmtime(p))
        for root, dirs, files in os.walk(p):
            dirs[:] = [d for d in dirs if d not in ("node_modules", ".next")]
            for f in files:
                m = max(m, os.path.getmtime(os.path.join(root, f)))
    return m

if not os.path.isdir(os.path.join(ui, "node_modules")):
    print("installing the UI's packages (first start only)...", flush=True)
    subprocess.run([npm, "ci", "--no-audit", "--no-fund"], cwd=ui, check=True)

next_bin = os.path.join(ui, "node_modules", "next", "dist", "bin", "next")
if not a.dev:
    build_id = os.path.join(ui, ".next", "BUILD_ID")
    src = newest(["app", "components", "lib", "proxy.ts", "next.config.ts", "package.json", "package-lock.json"])
    if not os.path.exists(build_id) or os.path.getmtime(build_id) < src:
        print("building the UI (after an update; takes a minute)...", flush=True)
        subprocess.run([node, next_bin, "build"], cwd=ui, check=True)

env = {**os.environ, "CLAUDITOR_PYTHON": sys.executable, "CLAUDITOR_REPO": repo, "NEXT_TELEMETRY_DISABLED": "1"}
url = f"http://127.0.0.1:{a.port}"
print(f"clauditor studio: {url}\nMCP for agents: {url}/mcp  (Claude Code: claude mcp add --transport http clauditor {url}/mcp)\n"
      "Ctrl+C to stop.", flush=True)
if not a.no_open:
    threading.Thread(target=lambda: (time.sleep(2.5), webbrowser.open(url)), daemon=True).start()
try:
    subprocess.run([node, next_bin, "dev" if a.dev else "start", "-H", "127.0.0.1", "-p", str(a.port)], cwd=ui, env=env)
except KeyboardInterrupt:
    pass
