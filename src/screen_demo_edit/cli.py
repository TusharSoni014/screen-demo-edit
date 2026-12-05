"""sde - screen demo edit. Run `sde <command> -h` for each command's options.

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
  ui                sde studio: local web UI + MCP server for agents (needs Node.js 20+)
"""
import runpy, subprocess, sys

CMDS = ["init", "sheets", "transcribe", "captions", "anchor", "render", "audio", "assemble", "audit", "ui"]
PIPE = ["captions", "anchor", "render", "audio", "assemble", "audit"]

def main():
    if len(sys.argv) < 2 or sys.argv[1] in ("-h", "--help", "help"):
        print(__doc__); return
    cmd, rest = sys.argv[1], sys.argv[2:]
    if cmd == "run":
        if not rest:
            sys.exit("usage: sde run project.json [--from STEP] [--to STEP]")
        proj = rest[0]
        start = rest[rest.index("--from") + 1] if "--from" in rest else PIPE[0]
        stop = rest[rest.index("--to") + 1] if "--to" in rest else PIPE[-1]
        for step in PIPE[PIPE.index(start):PIPE.index(stop) + 1]:
            print(f"== sde {step}", flush=True)
            r = subprocess.run([sys.executable, "-m", "screen_demo_edit.cli", step, proj])
            if r.returncode:
                sys.exit(f"step {step} failed")
        return
    if cmd not in CMDS:
        sys.exit(f"unknown command {cmd}; one of: {', '.join(CMDS + ['run'])}")
    sys.argv = [f"sde {cmd}", *rest]
    runpy.run_module(f"screen_demo_edit.{cmd}", run_name="__main__")

if __name__ == "__main__":
    main()
