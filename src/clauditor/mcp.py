"""MCP over stdio for any agent: a bridge to the clauditor studio's MCP endpoint.

usage: clauditor mcp [--port 3210] [--no-start]
Agents start this as their MCP server command (stdio). It starts the studio in the
background if it isn't running yet (`clauditor ui --no-open`, log in
~/.clauditor/studio.log), then forwards each JSON-RPC message to
http://127.0.0.1:PORT/mcp and writes the answers back. Nothing else is printed on
stdout (it is the MCP channel); problems go to stderr.
"""
import argparse, json, os, socket, subprocess, sys, threading, time, urllib.error, urllib.request

ap = argparse.ArgumentParser(prog="clauditor mcp")
ap.add_argument("--port", type=int, default=int(os.environ.get("CLAUDITOR_PORT", 3210)))
ap.add_argument("--no-start", action="store_true", help="don't start the studio; fail if it isn't running")
a = ap.parse_args()
URL = f"http://127.0.0.1:{a.port}/mcp"
out_lock = threading.Lock()
ready = threading.Event()
start_error = []


def log(msg):
    print(f"clauditor mcp: {msg}", file=sys.stderr, flush=True)


def listening():
    with socket.socket() as s:
        s.settimeout(0.5)
        return s.connect_ex(("127.0.0.1", a.port)) == 0


def start_studio():
    if listening():
        ready.set()
        return
    if a.no_start:
        start_error.append(f"the studio is not running on port {a.port}; start it with `clauditor ui`")
        ready.set()
        return
    home = os.environ.get("CLAUDITOR_HOME") or os.path.join(os.path.expanduser("~"), ".clauditor")
    os.makedirs(home, exist_ok=True)
    logf = open(os.path.join(home, "studio.log"), "ab")
    flags = 0
    if os.name == "nt":
        flags = subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.DETACHED_PROCESS | subprocess.CREATE_NO_WINDOW
    log(f"starting the studio on port {a.port} (log: {logf.name})")
    proc = subprocess.Popen([sys.executable, "-m", "clauditor.cli", "ui", "--no-open", "--port", str(a.port)],
                            stdin=subprocess.DEVNULL, stdout=logf, stderr=logf, creationflags=flags,
                            start_new_session=os.name != "nt")
    deadline = time.time() + 300  # the very first start installs and builds the UI
    while time.time() < deadline:
        if listening():
            ready.set()
            return
        if proc.poll() is not None:
            start_error.append(f"the studio exited (code {proc.returncode}); see {logf.name}")
            ready.set()
            return
        time.sleep(0.5)
    start_error.append(f"the studio did not start within 5 minutes; see {logf.name}")
    ready.set()


def write(msg):
    data = (json.dumps(msg, ensure_ascii=False) + "\n").encode("utf-8")
    with out_lock:
        sys.stdout.buffer.write(data)
        sys.stdout.buffer.flush()


def error_reply(msg, text):
    if isinstance(msg, dict) and msg.get("id") is not None:
        write({"jsonrpc": "2.0", "id": msg["id"], "error": {"code": -32000, "message": text}})


def forward(raw, msg):
    ready.wait()
    if start_error:
        return error_reply(msg, start_error[0])
    req = urllib.request.Request(URL, data=raw, method="POST", headers={
        "Content-Type": "application/json",
        "Accept": "application/json, text/event-stream",
    })
    try:
        with urllib.request.urlopen(req, timeout=330) as r:
            ctype = r.headers.get("Content-Type", "")
            body = r.read().decode("utf-8")
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", "replace")
        try:
            write(json.loads(body))  # a JSON-RPC error from the server
        except Exception:
            error_reply(msg, f"studio answered HTTP {e.code}: {body[:200]}")
        return
    except Exception as e:
        return error_reply(msg, f"could not reach the studio at {URL}: {e}")
    if not body.strip():
        return  # notification accepted (202)
    if "text/event-stream" in ctype:
        for line in body.splitlines():
            if line.startswith("data:"):
                payload = line[5:].strip()
                if payload:
                    write(json.loads(payload))
    else:
        parsed = json.loads(body)
        for m in parsed if isinstance(parsed, list) else [parsed]:
            write(m)


threading.Thread(target=start_studio, daemon=True).start()
workers = []
for line in sys.stdin.buffer:
    line = line.strip()
    if not line:
        continue
    try:
        msg = json.loads(line)
    except Exception:
        log("ignored a line that is not JSON")
        continue
    # requests run in parallel: a long get_job wait must not hold up the next call
    t = threading.Thread(target=forward, args=(line, msg), daemon=True)
    t.start()
    workers.append(t)
    workers = [w for w in workers if w.is_alive()]
# stdin closed: let answers that are still on their way finish
for t in workers:
    t.join(timeout=60)
