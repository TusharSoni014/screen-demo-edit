# Third-party software

The code in this repository is MIT licensed (see `LICENSE`). It ships one
third-party file and depends on other projects that are installed separately,
each under its own licence.

## Bundled

| File | Project | Licence |
|---|---|---|
| `src/screen_demo_edit/fonts/Inter-SemiBold.ttf` | Inter, by Rasmus Andersson | SIL Open Font License 1.1 (`src/screen_demo_edit/fonts/OFL.txt`) |

## Installed by pip (`pyproject.toml`)

| Package | Licence |
|---|---|
| faster-whisper, CTranslate2 | MIT |
| Whisper large-v3 model weights (downloaded on first `sde transcribe`) | MIT (OpenAI) |
| rapidocr-onnxruntime | Apache-2.0 |
| onnxruntime | MIT |
| opencv-python | Apache-2.0 |
| numpy | BSD-3-Clause (and others, see its wheel) |
| Pillow | MIT-CMU |
| PyAV (pulled in by faster-whisper; its wheels include FFmpeg libraries) | BSD-3-Clause, FFmpeg parts LGPL |
| nvidia-cublas-cu12, nvidia-cudnn-cu12 (optional `[cuda]` extra) | NVIDIA software licence |

## Installed by npm (`ui/package.json`)

| Package | Licence |
|---|---|
| next, react, react-dom, zod, tailwindcss | MIT |
| mcp-handler, @modelcontextprotocol/server | Apache-2.0 |
| lucide-react | ISC |

## Used as external programs

`ffmpeg` and `ffprobe` must be on PATH. They are run as separate programs and are
not distributed with this project; their licence (LGPL or GPL, depending on the
build) applies to the copy you install.

Music, recordings and outros you edit with sde are yours (or your music library's)
and are never part of this repository.
