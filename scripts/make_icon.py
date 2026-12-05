"""Redraw the plugin icon (.claude-plugin/icon.png): a screen with the camera's zoom box and a play mark.
usage: python scripts/make_icon.py [.claude-plugin/icon.png]   (needs Pillow, which clauditor installs)
"""
import sys
from PIL import Image, ImageDraw
S = 1024; k = 4  # draw at 4x, then downsample for smooth edges
W = S * k
im = Image.new("RGBA", (W, W), (0, 0, 0, 0))
d = ImageDraw.Draw(im)
d.rounded_rectangle([0, 0, W - 1, W - 1], radius=220 * k, fill=(20, 24, 33, 255))
# a screen frame
d.rounded_rectangle([170 * k, 230 * k, 854 * k, 700 * k], radius=36 * k, outline=(120, 132, 156, 255), width=26 * k)
d.rectangle([420 * k, 700 * k, 604 * k, 760 * k], fill=(120, 132, 156, 255))
d.rounded_rectangle([330 * k, 760 * k, 694 * k, 800 * k], radius=20 * k, fill=(120, 132, 156, 255))
# the camera's zoom box (corner brackets) around part of the screen
c = (64, 196, 255, 255); x0, y0, x1, y1 = 400 * k, 330 * k, 760 * k, 600 * k; L = 90 * k; w = 30 * k
for (x, y, dx, dy) in [(x0, y0, 1, 1), (x1, y0, -1, 1), (x0, y1, 1, -1), (x1, y1, -1, -1)]:
    d.rectangle(sorted([x, x + dx * L])[:1] + [min(y, y + dy * w)] + sorted([x, x + dx * L])[1:] + [max(y, y + dy * w)], fill=c)
    d.rectangle([min(x, x + dx * w), min(y, y + dy * L), max(x, x + dx * w), max(y, y + dy * L)], fill=c)
# play triangle inside the box
cx, cy = 580 * k, 465 * k; r = 70 * k
d.polygon([(cx - r * 0.7, cy - r), (cx - r * 0.7, cy + r), (cx + r, cy)], fill=c)
im.resize((S, S), Image.LANCZOS).save(sys.argv[1] if len(sys.argv) > 1 else ".claude-plugin/icon.png", optimize=True)
