"""Connect your AI agents to clauditor: the MCP server (and the skill, where the
agent reads skills).

usage: clauditor agents [--yes] [--only claude-code,cursor,...] [--home DIR]
Without --yes it only shows what it would change for each agent found on this
computer, then asks. With --yes (for scripts and agents) it writes straight away.
Every config file it changes is backed up once to <file>.clauditor-bak; other
servers and settings in it are kept. An existing "clauditor" entry is left alone.

Agents: claude-code (MCP via `claude mcp add`, skill in ~/.claude/skills),
codex (~/.codex/config.toml, skill in ~/.codex/skills), cursor (~/.cursor/mcp.json),
gemini (~/.gemini/settings.json), vscode (user mcp.json), claude-desktop
(claude_desktop_config.json), windsurf (~/.codeium/windsurf/mcp_config.json).
The MCP server they get is `clauditor mcp` (stdio), which starts the studio when needed.
"""
import argparse, json, os, shutil, subprocess, sys

ap = argparse.ArgumentParser(prog="clauditor agents")
ap.add_argument("--yes", action="store_true", help="write without asking")
ap.add_argument("--only", default="", help="comma-separated agent names")
ap.add_argument("--home", default=None, help="act on another home folder (tests)")
a = ap.parse_args()

HOME = os.path.abspath(a.home) if a.home else os.path.expanduser("~")
TEST = a.home is not None
if os.name == "nt":
    APPDATA = os.path.join(HOME, "AppData", "Roaming") if TEST else os.environ.get("APPDATA", os.path.join(HOME, "AppData", "Roaming"))
    APP = lambda name: os.path.join(APPDATA, name)
elif sys.platform == "darwin":
    APP = lambda name: os.path.join(HOME, "Library", "Application Support", name)
else:
    APP = lambda name: os.path.join(HOME, ".config", name)

exe_dir = os.path.dirname(sys.executable)
EXE = shutil.which("clauditor", path=exe_dir) or shutil.which("clauditor") or os.path.join(exe_dir, "clauditor")
EXE = os.path.abspath(EXE)
if EXE.endswith(".EXE"):
    EXE = EXE[:-4] + ".exe"
REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SKILL = os.path.join(REPO, "skills", "clauditor", "SKILL.md")
STDIO = {"command": EXE, "args": ["mcp"]}

changes = []  # (agent, description, apply_fn)


def json_server(agent, path, key, entry):
    if not os.path.exists(path):
        data = {}
    else:
        try:
            with open(path, encoding="utf-8") as f:
                text = f.read()
            data = json.loads(text) if text.strip() else {}
        except Exception as e:
            print(f"  {agent}: {path} is not plain JSON ({e}); not touched. Add this under \"{key}\":\n"
                  f"    \"clauditor\": {json.dumps(entry)}")
            return
    if not isinstance(data, dict):
        print(f"  {agent}: {path} is not a JSON object; not touched.")
        return
    servers = data.get(key) or {}
    if "clauditor" in servers:
        print(f"  {agent}: MCP already set in {path}")
        return

    def apply():
        os.makedirs(os.path.dirname(path), exist_ok=True)
        if os.path.exists(path) and not os.path.exists(path + ".clauditor-bak"):
            shutil.copy2(path, path + ".clauditor-bak")
        data.setdefault(key, {})["clauditor"] = entry
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, ensure_ascii=False)
            f.write("\n")
        os.replace(tmp, path)
    changes.append((agent, f"add MCP server \"clauditor\" to {path}", apply))


def skill(agent, skills_dir):
    if not os.path.exists(SKILL):
        print(f"  {agent}: skill file not found ({SKILL}); skipped")
        return
    dest = os.path.join(skills_dir, "clauditor", "SKILL.md")
    if os.path.exists(dest):
        same = open(dest, encoding="utf-8").read() == open(SKILL, encoding="utf-8").read()
        if same:
            print(f"  {agent}: skill already installed ({dest})")
            return
        desc = f"update the clauditor skill at {dest} (old copy kept as SKILL.md.clauditor-bak)"
    else:
        desc = f"install the clauditor skill at {dest}"

    def apply():
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        if os.path.exists(dest) and not os.path.exists(dest + ".clauditor-bak"):
            shutil.copy2(dest, dest + ".clauditor-bak")
        shutil.copyfile(SKILL, dest)
    changes.append((agent, desc, apply))


def claude_code():
    root = os.path.join(HOME, ".claude")
    claude = None if TEST else shutil.which("claude")
    if not os.path.isdir(root) and not claude:
        return False
    if claude:
        r = subprocess.run([claude, "mcp", "get", "clauditor"], capture_output=True, text=True)
        if r.returncode == 0:
            print("  claude-code: MCP already set (claude mcp get clauditor)")
        else:
            cmd = [claude, "mcp", "add", "--scope", "user", "clauditor", "--", EXE, "mcp"]
            changes.append(("claude-code", "run: claude mcp add --scope user clauditor -- \"%s\" mcp" % EXE,
                            lambda: subprocess.run(cmd, check=True, capture_output=True)))
    else:
        print(f"  claude-code: `claude` not on PATH; add the MCP server with:\n"
              f"    claude mcp add --scope user clauditor -- \"{EXE}\" mcp")
    skill("claude-code", os.path.join(root, "skills"))
    return True


def codex():
    root = os.path.join(HOME, ".codex")
    if not os.path.isdir(root):
        return False
    path = os.path.join(root, "config.toml")
    text = open(path, encoding="utf-8").read() if os.path.exists(path) else ""
    if "[mcp_servers.clauditor]" in text:
        print(f"  codex: MCP already set in {path}")
    else:
        block = f"\n[mcp_servers.clauditor]\ncommand = '{EXE}'\nargs = [\"mcp\"]\nstartup_timeout_sec = 120\n"

        def apply():
            if os.path.exists(path) and not os.path.exists(path + ".clauditor-bak"):
                shutil.copy2(path, path + ".clauditor-bak")
            with open(path, "a", encoding="utf-8") as f:
                f.write(("\n" if text and not text.endswith("\n") else "") + block)
        changes.append(("codex", f"add [mcp_servers.clauditor] to {path}", apply))
    skill("codex", os.path.join(root, "skills"))
    return True


def simple(agent, folder, file, key, entry):
    if not os.path.isdir(folder):
        return False
    json_server(agent, os.path.join(folder, file), key, entry)
    return True


AGENTS = {
    "claude-code": claude_code,
    "codex": codex,
    "cursor": lambda: simple("cursor", os.path.join(HOME, ".cursor"), "mcp.json", "mcpServers", STDIO),
    "gemini": lambda: simple("gemini", os.path.join(HOME, ".gemini"), "settings.json", "mcpServers", {**STDIO, "timeout": 120000}),
    "vscode": lambda: simple("vscode", os.path.join(APP("Code"), "User"), "mcp.json", "servers", {"type": "stdio", **STDIO}),
    "claude-desktop": lambda: simple("claude-desktop", APP("Claude"), "claude_desktop_config.json", "mcpServers", STDIO),
    "windsurf": lambda: simple("windsurf", os.path.join(HOME, ".codeium", "windsurf"), "mcp_config.json", "mcpServers", STDIO),
}

only = [x.strip() for x in a.only.split(",") if x.strip()]
unknown = [x for x in only if x not in AGENTS]
if unknown:
    sys.exit(f"unknown agent(s): {', '.join(unknown)}; one of: {', '.join(AGENTS)}")
if not os.path.exists(EXE):
    sys.exit(f"could not find the clauditor executable (looked for {EXE}); install clauditor first")

print(f"MCP server command for agents: \"{EXE}\" mcp")
found = []
for name, fn in AGENTS.items():
    if only and name not in only:
        continue
    if fn():
        found.append(name)
missing = [n for n in AGENTS if n not in found and (not only or n in only)]
if missing:
    print(f"not found on this computer: {', '.join(missing)}")
if not changes:
    print("nothing to change.")
    raise SystemExit
print("\nchanges:")
for agent, desc, _ in changes:
    print(f"  [{agent}] {desc}")
if not a.yes:
    if not sys.stdin.isatty():
        print("\nnothing written. Run again with --yes to apply.")
        raise SystemExit
    try:
        answer = input("\nWrite these changes? [y/N] ")
    except EOFError:
        answer = ""
    if answer.strip().lower() not in ("y", "yes"):
        print("nothing written.")
        raise SystemExit
failed = 0
for agent, desc, fn in changes:
    try:
        fn()
        print(f"  done: [{agent}] {desc}")
    except Exception as e:
        failed += 1
        print(f"  FAILED: [{agent}] {desc}: {e}")
print("\nRestart the agents (or reload their MCP servers) to pick it up." + (f" {failed} change(s) failed." if failed else ""))
sys.exit(1 if failed else 0)
