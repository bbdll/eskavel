# Eskavel

Eskavel is a pixel art editor that runs in the browser. It has no backend and no account. Open `index.html` from disk, or serve this folder and load the page.

## Run

From this folder:

```bash
python3 -m http.server 8080
```

Then open `http://127.0.0.1:8080/`.

You can also open `index.html` directly. Autosave uses `localStorage`.

`?demo=1` loads the sample lantern, turns onion skin on, and zooms in. `?selftest=1` runs the logic checks and prints a report on the page.

## Features

- Canvases from 1×1 to 256×256, with 16, 32, and 64 presets
- Nearest-neighbour zoom, pan, and an optional pixel grid
- Pencil, eraser, line, rectangle, ellipse, fill, colour picker, select/move
- Horizontal and vertical mirror, plus a pixel-perfect stroke that drops L-shaped doubles
- Layers with opacity, visibility, reorder, and merge down
- Frames with thumbnails, onion skin, playback, FPS, and loop
- Built-in palettes, custom swatches, and a palette pulled from the current frame
- Undo and redo, up to 40 steps
- PNG export at a chosen scale, sprite sheet export, PNG import as a new frame
- Project save and load as JSON

The first visit opens a 32×32 lantern with four flicker frames.

Animated GIF export is not included. A GIF encoder would need either a library or a from-scratch LZW writer, and this build stays library-free. Use a sprite sheet or PNG frames instead.

## Controls

| Action | Input |
| --- | --- |
| Pencil, eraser, line, rectangle, ellipse | B, E, L, R, O |
| Fill, picker, select | G, I, M |
| Mirror horizontal / vertical | H, V |
| Pixel-perfect / filled shapes | P, F |
| Undo / redo | Ctrl+Z, Ctrl+Shift+Z |
| Save JSON | Ctrl+S |
| Zoom | Wheel, + / − |
| Pan | Space+drag, middle mouse |
| Play | Enter |
| Onion skin | Shift+O |
| Previous / next frame | , / . |
| Shortcut sheet | ? |

The Keys button opens the same list.

## Tech notes

The app is HTML, CSS, and JavaScript. There are no third-party libraries and no runtime network calls. Pixels live in `Uint8ClampedArray` buffers. The project JSON stores those buffers as base64.

## License

MIT. See [LICENSE](LICENSE).

Part of my [portfolio](https://github.com/bbdll/portfolio).
