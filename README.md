# PixelPrep

A clean, mobile-friendly, 100% client-side batch image resizer and format converter built with HTML5 Canvas API and JSZip. Images never leave your device.

## Features

- **Upload**: Drag-and-drop (including full-window drop overlay) and mobile gallery/file picker for JPG, PNG, WebP, GIF, and BMP images.
- **Resize Controls**:
  - **Pixels**: Exact Width × Height with a Lock/Unlock Aspect Ratio toggle.
  - **Scale %**: Quick chips (`25%`, `50%`, `75%`, `100%`) plus custom `%` slider & input (`5%`–`400%`).
  - **Presets**: Instagram Square (`1080×1080`), YouTube Thumbnail (`1280×720`), and Full HD (`1920×1080`) with `Crop`, `Contain`, and `Stretch` fit options.
  - Optional toggle to prevent enlarging smaller images.
- **Format & Compression**: Convert to **JPEG**, **PNG**, or **WebP**, with a quality slider (`10%`–`100%`) for JPEG/WebP and white/black transparency fill options for JPEG.
- **Preview & Export**:
  - Original vs. output resolution and estimated file size with percentage delta.
  - Interactive Before / After comparison modal.
  - Individual download per image and **Download All as ZIP** (powered by locally bundled JSZip).

## Local Development

No build step is required. Serve the folder with any static server:

```bash
python3 -m http.server 8080
```
