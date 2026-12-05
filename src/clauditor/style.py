"""Show or create your personal edit style profile.

usage: clauditor style [--init] [--json]

The profile is ~/.clauditor/style.json (or $CLAUDITOR_HOME/style.json), kept outside
the repo because it holds your own paths and name:
  {"project": {...defaults for every new project.json...},
   "notes": ["preferences in words, for the agent: music mood, caption language, ..."]}
`clauditor init` merges "project" into each new project.json (its own flags win).
Agents read the whole profile before asking you anything, and add to it when you
state a lasting preference. Per-recording keys (source, voice, trim, crop, output,
plan, captions, work) can't be in it.
--init   create the file from templates/style.json if it doesn't exist
--json   print the raw profile only
"""
import argparse, json, os, shutil, sys
from clauditor.common import load_style, style_path

ap = argparse.ArgumentParser(prog="clauditor style")
ap.add_argument("--init", action="store_true")
ap.add_argument("--json", action="store_true")
a = ap.parse_args()
p = style_path()

if a.init:
    if os.path.exists(p):
        print(f"already exists, not changed: {p}")
    else:
        tpl = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "templates", "style.json")
        os.makedirs(os.path.dirname(p), exist_ok=True)
        shutil.copyfile(tpl, p)
        print(f"created {p} from the template; edit it to match your style")

try:
    s = load_style()
except ValueError as e:
    sys.exit(str(e))
if a.json:
    print(json.dumps(s, indent=1, ensure_ascii=False) if s else "null")
    raise SystemExit
if s is None:
    print(f"no style profile yet ({p}).\nCreate one with `clauditor style --init`, or let your agent write it from your answers.")
    raise SystemExit
print(f"style profile: {p}\n")
print("defaults for new projects:")
for k, v in s.get("project", {}).items():
    print(f"  {k}: {json.dumps(v, ensure_ascii=False)}")
if s.get("notes"):
    print("\nnotes:")
    for n in s["notes"]:
        print(f"  - {n}")
