"""clauditor - edit narrated screen recordings into finished videos (`sde` is a short alias). Run `clauditor <command> -h` for each command's options.

Pipeline (each step reads project.json):
  init VIDEO        create a project folder, probe the recording (taskbar, speech span)
  sheets            contact sheets + scene changes (cheap way to see the recording)
  transcribe        Whisper, chunked, native + English + romanised; drafts captions.json
  captions          captions.json -> burned-in .ass + .srt
  anchor            OCR: snap highlights/zooms to on-screen text -> plan.resolved.json
  render            zooms, motion blur, highlights, lower third, captions -> work/main.mp4
                    (--start/--end renders a patch that assemble splices in)
  audio             voice kept as recorded (clean gain) + ducked music bed + outro lift/fade
  assemble          main + patches + outro crossfade + fade to black + audio -> output
  audit             contact sheets of every highlight/zoom in the output, for checking
  run               captions -> anchor -> render -> audio -> assemble -> audit
  ui                clauditor studio: local web UI + MCP server for agents (needs Node.js 20+)
  mcp               MCP over stdio for agents (starts the studio when needed)
  agents            connect your AI agents (Claude Code, Codex, Cursor, ...) to clauditor
  style             show your personal style profile (defaults + preferences for every edit)
"""
import runpy, subprocess, sys

CMDS = ["init", "sheets", "transcribe", "captions", "anchor", "render", "audio", "assemble", "audit", "ui", "mcp", "agents", "style"]
PIPE = ["captions", "anchor", "render", "audio", "assemble", "audit"]

def main():
    if len(sys.argv) < 2 or sys.argv[1] in ("-h", "--help", "help"):
        print(__doc__); return
    cmd, rest = sys.argv[1], sys.argv[2:]
    if cmd == "run":
        if not rest:
            sys.exit("usage: clauditor run project.json [--from STEP] [--to STEP]")
        proj = rest[0]
        start = rest[rest.index("--from") + 1] if "--from" in rest else PIPE[0]
        stop = rest[rest.index("--to") + 1] if "--to" in rest else PIPE[-1]
        for step in PIPE[PIPE.index(start):PIPE.index(stop) + 1]:
            print(f"== clauditor {step}", flush=True)
            r = subprocess.run([sys.executable, "-m", "clauditor.cli", step, proj])
            if r.returncode:
                sys.exit(f"step {step} failed")
        return
    if cmd not in CMDS:
        sys.exit(f"unknown command {cmd}; one of: {', '.join(CMDS + ['run'])}")
    sys.argv = [f"clauditor {cmd}", *rest]
    runpy.run_module(f"clauditor.{cmd}", run_name="__main__")

if __name__ == "__main__":
    main()
