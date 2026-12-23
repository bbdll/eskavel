/* Eskavel editor. Classic script so index.html works from a local file. */
(function (g) {
  const R = g.EskavelRaster;
  const HISTORY_MAX = 40;
  const AUTOSAVE_KEY = "eskavel-autosave-v1";
  const PALETTES = {
    ink: { name: "Ink", colors: ["#000000", "#ffffff"] },
    ash: { name: "Ash", colors: ["#000000", "#555555", "#a8a8a8", "#ffffff"] },
    ember: {
      name: "Ember",
      colors: [
        "#1a120c",
        "#3d2a1c",
        "#7a4a28",
        "#c47a3a",
        "#e8c27a",
        "#f3efe4",
        "#2c3a2a",
        "#6a8a58",
        "#8aa0b0",
        "#d8d0c4",
      ],
    },
  };

  const $ = (id) => document.getElementById(id);

  const view = $("view");
  const grid = $("grid");
  const overlay = $("overlay");
  const checker = $("checker");
  const stack = $("stack");
  const viewport = $("viewport");
  const vctx = view.getContext("2d");
  const gctx = grid.getContext("2d");
  const octx = overlay.getContext("2d");

  const state = {
    project: null,
    tool: "pencil",
    color: [255, 255, 255, 255],
    zoom: 16,
    panX: 0,
    panY: 0,
    space: false,
    panning: false,
    drawing: false,
    start: null,
    last: null,
    strokePts: [],
    strokeBase: null,
    preview: null,
    filled: false,
    perfect: true,
    symH: false,
    symV: false,
    onion: false,
    showGrid: true,
    playing: false,
    playTimer: 0,
    history: [],
    future: [],
    selection: null,
    moving: false,
    moveFrom: null,
    hover: { x: 0, y: 0 },
    dirty: false,
    saveTimer: 0,
  };

  function uid(prefix) {
    return prefix + "-" + Math.random().toString(36).slice(2, 8);
  }

  function clampSize(n) {
    n = Math.round(Number(n) || 1);
    return Math.max(1, Math.min(256, n));
  }

  function emptyLayer(name, w, h) {
    return {
      id: uid("layer"),
      name: name,
      visible: true,
      opacity: 1,
      pixels: new Uint8ClampedArray(w * h * 4),
    };
  }

  function cloneLayer(layer) {
    return {
      id: layer.id,
      name: layer.name,
      visible: layer.visible,
      opacity: layer.opacity,
      pixels: R.cloneBuf(layer.pixels),
    };
  }

  function cloneFrame(frame) {
    return { layers: frame.layers.map(cloneLayer) };
  }

  function cloneProject(p) {
    return {
      name: p.name,
      width: p.width,
      height: p.height,
      fps: p.fps,
      loop: p.loop,
      paletteName: p.paletteName,
      palette: p.palette.slice(),
      frames: p.frames.map(cloneFrame),
      currentFrame: p.currentFrame,
      currentLayer: p.currentLayer,
    };
  }

  function currentFrame() {
    return state.project.frames[state.project.currentFrame];
  }

  function currentLayer() {
    return currentFrame().layers[state.project.currentLayer];
  }

  function snapshot() {
    state.history.push(cloneProject(state.project));
    if (state.history.length > HISTORY_MAX) state.history.shift();
    state.future = [];
    updateHistoryLabel();
  }

  function restore(p) {
    state.project = cloneProject(p);
    state.selection = null;
    syncCanvasSize();
    renderAll();
    scheduleSave();
  }

  function undo() {
    if (!state.history.length) return;
    state.future.push(cloneProject(state.project));
    restore(state.history.pop());
    updateHistoryLabel();
  }

  function redo() {
    if (!state.future.length) return;
    state.history.push(cloneProject(state.project));
    restore(state.future.pop());
    updateHistoryLabel();
  }

  function updateHistoryLabel() {
    $("st-hist").textContent = "undo " + state.history.length + "/" + HISTORY_MAX;
  }

  function newProject(w, h) {
    w = clampSize(w);
    h = clampSize(h);
    state.project = {
      name: "Untitled",
      width: w,
      height: h,
      fps: 8,
      loop: true,
      paletteName: "Ash",
      palette: PALETTES.ash.colors.slice(),
      frames: [{ layers: [emptyLayer("Layer 1", w, h)] }],
      currentFrame: 0,
      currentLayer: 0,
    };
    state.history = [];
    state.future = [];
    state.selection = null;
    state.color = R.parseHex("#ffffff");
    fitZoom();
    syncCanvasSize();
    renderAll();
    scheduleSave();
  }

  function loadProject(p) {
    state.project = p;
    state.history = [];
    state.future = [];
    state.selection = null;
    $("fps").value = String(p.fps);
    $("loop").checked = !!p.loop;
    fitZoom();
    syncCanvasSize();
    renderAll();
  }

  function serialize(p) {
    return {
      app: "eskavel",
      version: 1,
      name: p.name,
      width: p.width,
      height: p.height,
      fps: p.fps,
      loop: p.loop,
      paletteName: p.paletteName,
      palette: p.palette,
      currentFrame: p.currentFrame,
      currentLayer: p.currentLayer,
      frames: p.frames.map((f) => ({
        layers: f.layers.map((l) => ({
          id: l.id,
          name: l.name,
          visible: l.visible,
          opacity: l.opacity,
          pixels: R.bytesToBase64(l.pixels),
        })),
      })),
    };
  }

  function deserialize(data) {
    if (!data || data.app !== "eskavel" || !data.frames) throw new Error("Not an Eskavel project");
    const w = clampSize(data.width);
    const h = clampSize(data.height);
    const frames = data.frames.map((f) => ({
      layers: f.layers.map((l) => {
        const pixels = R.base64ToBytes(l.pixels);
        if (pixels.length !== w * h * 4) throw new Error("Layer size mismatch");
        return {
          id: l.id || uid("layer"),
          name: l.name || "Layer",
          visible: l.visible !== false,
          opacity: typeof l.opacity === "number" ? l.opacity : 1,
          pixels: pixels,
        };
      }),
    }));
    return {
      name: data.name || "Untitled",
      width: w,
      height: h,
      fps: Math.max(1, Math.min(24, data.fps || 8)),
      loop: data.loop !== false,
      paletteName: data.paletteName || "Custom",
      palette: Array.isArray(data.palette) && data.palette.length ? data.palette : PALETTES.ash.colors.slice(),
      frames: frames,
      currentFrame: Math.max(0, Math.min(frames.length - 1, data.currentFrame || 0)),
      currentLayer: 0,
    };
  }

  function scheduleSave() {
    state.dirty = true;
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(autosave, 400);
  }

  function autosave() {
    try {
      localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(serialize(state.project)));
      state.dirty = false;
    } catch (err) {
      /* quota or private mode: keep editing */
    }
  }

  function download(name, blob) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function fitZoom() {
    const rect = viewport.getBoundingClientRect();
    const zx = Math.floor((rect.width - 80) / state.project.width);
    const zy = Math.floor((rect.height - 80) / state.project.height);
    state.zoom = Math.max(1, Math.min(32, Math.min(zx, zy) || 8));
    state.panX = 0;
    state.panY = 0;
  }

  function syncCanvasSize() {
    const w = state.project.width;
    const h = state.project.height;
    view.width = w;
    view.height = h;
    overlay.width = w;
    overlay.height = h;
    const dw = w * state.zoom;
    const dh = h * state.zoom;
    [view, overlay, checker].forEach((el) => {
      el.style.width = dw + "px";
      el.style.height = dh + "px";
    });
    grid.width = dw;
    grid.height = dh;
    grid.style.width = dw + "px";
    grid.style.height = dh + "px";
    stack.style.width = dw + "px";
    stack.style.height = dh + "px";
    applyPan();
    $("meta-size").textContent = w + "×" + h;
    $("meta-zoom").textContent = state.zoom * 100 + "%";
  }

  function applyPan() {
    stack.style.transform =
      "translate(calc(-50% + " + state.panX + "px), calc(-50% + " + state.panY + "px))";
  }

  function setZoom(next, cx, cy) {
    const prev = state.zoom;
    state.zoom = Math.max(1, Math.min(48, next));
    if (cx != null) {
      const rect = viewport.getBoundingClientRect();
      const ox = cx - rect.left - rect.width / 2 - state.panX;
      const oy = cy - rect.top - rect.height / 2 - state.panY;
      const k = state.zoom / prev;
      state.panX -= ox * (k - 1);
      state.panY -= oy * (k - 1);
    }
    syncCanvasSize();
    drawGrid();
  }

  function clientToPixel(ev) {
    const rect = view.getBoundingClientRect();
    const x = Math.floor(((ev.clientX - rect.left) / rect.width) * state.project.width);
    const y = Math.floor(((ev.clientY - rect.top) / rect.height) * state.project.height);
    return { x: x, y: y };
  }

  function clipFn() {
    const sel = state.selection;
    if (!sel) return null;
    return (x, y) => x >= sel.x && y >= sel.y && x < sel.x + sel.w && y < sel.y + sel.h;
  }

  function paintPixel(buf, x, y, rgba) {
    const w = state.project.width;
    const h = state.project.height;
    const clip = clipFn();
    R.plotSymmetry(w, h, x, y, { h: state.symH, v: state.symV }, (px, py) => {
      if (clip && !clip(px, py)) return;
      R.setPixel(buf, w, h, px, py, rgba);
    });
  }

  function paintPoints(buf, pts, rgba) {
    for (let i = 0; i < pts.length; i++) paintPixel(buf, pts[i][0], pts[i][1], rgba);
  }

  function compositeCurrent(frameIndex) {
    const frame = state.project.frames[frameIndex];
    return R.compositeLayers(frame.layers, state.project.width, state.project.height);
  }

  function drawView() {
    const w = state.project.width;
    const h = state.project.height;
    const img = vctx.createImageData(w, h);
    if (state.onion && !state.playing) {
      const prev = (state.project.currentFrame - 1 + state.project.frames.length) % state.project.frames.length;
      if (state.project.frames.length > 1) {
        const onion = compositeCurrent(prev);
        for (let i = 0; i < onion.length; i += 4) {
          img.data[i] = onion[i];
          img.data[i + 1] = onion[i + 1];
          img.data[i + 2] = onion[i + 2];
          img.data[i + 3] = Math.round(onion[i + 3] * 0.45);
        }
      }
    }
    const live = compositeCurrent(state.project.currentFrame);
    for (let i = 0; i < live.length; i += 4) {
      const sa = live[i + 3] / 255;
      if (sa <= 0) continue;
      const da = img.data[i + 3] / 255;
      const outA = sa + da * (1 - sa);
      img.data[i] = Math.round((live[i] * sa + img.data[i] * da * (1 - sa)) / outA);
      img.data[i + 1] = Math.round((live[i + 1] * sa + img.data[i + 1] * da * (1 - sa)) / outA);
      img.data[i + 2] = Math.round((live[i + 2] * sa + img.data[i + 2] * da * (1 - sa)) / outA);
      img.data[i + 3] = Math.round(outA * 255);
    }
    if (state.selection && state.selection.float) {
      blitFloat(img.data, state.selection);
    }
    vctx.putImageData(img, 0, 0);
    drawOverlay();
    drawGrid();
  }

  function blitFloat(dest, sel) {
    const w = state.project.width;
    const h = state.project.height;
    for (let y = 0; y < sel.h; y++) {
      for (let x = 0; x < sel.w; x++) {
        const si = (y * sel.w + x) * 4;
        if (sel.pixels[si + 3] === 0) continue;
        const dx = sel.x + sel.ox + x;
        const dy = sel.y + sel.oy + y;
        if (!R.inBounds(w, h, dx, dy)) continue;
        const di = (dy * w + dx) * 4;
        dest[di] = sel.pixels[si];
        dest[di + 1] = sel.pixels[si + 1];
        dest[di + 2] = sel.pixels[si + 2];
        dest[di + 3] = sel.pixels[si + 3];
      }
    }
  }

  function drawGrid() {
    gctx.clearRect(0, 0, grid.width, grid.height);
    if (!state.showGrid || state.zoom < 6) return;
    gctx.fillStyle = "rgba(255,255,255,0.12)";
    const z = state.zoom;
    for (let x = 0; x <= state.project.width; x++) gctx.fillRect(x * z, 0, 1, grid.height);
    for (let y = 0; y <= state.project.height; y++) gctx.fillRect(0, y * z, grid.width, 1);
  }

  function drawOverlay() {
    octx.clearRect(0, 0, overlay.width, overlay.height);
    const sel = state.selection;
    if (!sel) return;
    octx.strokeStyle = "#ffffff";
    octx.lineWidth = 1;
    octx.setLineDash([1, 1]);
    octx.strokeRect(sel.x + sel.ox + 0.5, sel.y + sel.oy + 0.5, sel.w - 1, sel.h - 1);
    octx.setLineDash([]);
  }

  function renderLayers() {
    const list = $("layer-list");
    list.innerHTML = "";
    const layers = currentFrame().layers;
    for (let i = layers.length - 1; i >= 0; i--) {
      const layer = layers[i];
      const row = document.createElement("button");
      row.type = "button";
      row.className = "layer-row";
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", i === state.project.currentLayer ? "true" : "false");
      row.dataset.index = String(i);
      const vis = document.createElement("span");
      vis.className = "icon-btn";
      vis.setAttribute("aria-hidden", "true");
      vis.innerHTML = layer.visible
        ? '<svg viewBox="0 0 16 16"><path d="M2 8s2.5-4 6-4 6 4 6 4-2.5 4-6 4-6-4-6-4z"/><circle cx="8" cy="8" r="1.5"/></svg>'
        : '<svg viewBox="0 0 16 16"><path d="M3 3l10 10M2 8s2.5-4 6-4c1.2 0 2.3.4 3.2 1"/></svg>';
      vis.querySelector("svg").setAttribute("aria-hidden", "true");
      vis.querySelector("svg").style.cssText =
        "width:16px;height:16px;stroke:currentColor;fill:none;stroke-width:1.25";
      const name = document.createElement("span");
      name.className = "layer-name";
      name.textContent = layer.name;
      const op = document.createElement("span");
      op.className = "meta";
      op.textContent = Math.round(layer.opacity * 100);
      row.append(vis, name, op);
      row.addEventListener("click", (ev) => {
        if (ev.target.closest(".icon-btn") || ev.offsetX < 32) {
          snapshot();
          layer.visible = !layer.visible;
          renderAll();
          scheduleSave();
          return;
        }
        state.project.currentLayer = i;
        $("layer-opacity").value = String(Math.round(layer.opacity * 100));
        $("layer-opacity-val").textContent = String(Math.round(layer.opacity * 100));
        renderLayers();
      });
      list.appendChild(row);
    }
    const cur = currentLayer();
    $("layer-opacity").value = String(Math.round(cur.opacity * 100));
    $("layer-opacity-val").textContent = String(Math.round(cur.opacity * 100));
  }

  function renderPalette() {
    const gridEl = $("palette-grid");
    gridEl.innerHTML = "";
    const hex = R.toHex(state.color);
    state.project.palette.forEach((c, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "swatch";
      b.style.background = c;
      b.setAttribute("aria-label", c);
      b.setAttribute("aria-selected", c.toLowerCase() === hex.toLowerCase() ? "true" : "false");
      b.addEventListener("click", () => setColor(c));
      b.addEventListener("contextmenu", (ev) => {
        ev.preventDefault();
        snapshot();
        state.project.palette.splice(i, 1);
        renderPalette();
        scheduleSave();
      });
      gridEl.appendChild(b);
    });
    $("color-native").value = hex;
    $("color-hex").value = hex;
  }

  function thumbCanvas(frame) {
    const c = document.createElement("canvas");
    c.width = state.project.width;
    c.height = state.project.height;
    const ctx = c.getContext("2d");
    const img = ctx.createImageData(c.width, c.height);
    img.data.set(R.compositeLayers(frame.layers, c.width, c.height));
    ctx.putImageData(img, 0, 0);
    return c;
  }

  function renderFrames() {
    const host = $("frames");
    host.innerHTML = "";
    state.project.frames.forEach((frame, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "frame-thumb";
      b.setAttribute("role", "option");
      b.setAttribute("aria-selected", i === state.project.currentFrame ? "true" : "false");
      b.appendChild(thumbCanvas(frame));
      const n = document.createElement("span");
      n.textContent = String(i + 1).padStart(2, "0");
      b.appendChild(n);
      b.addEventListener("click", () => {
        commitSelection();
        state.project.currentFrame = i;
        if (state.project.currentLayer >= currentFrame().layers.length) {
          state.project.currentLayer = currentFrame().layers.length - 1;
        }
        renderAll();
      });
      host.appendChild(b);
    });
  }

  function renderAll() {
    drawView();
    renderLayers();
    renderPalette();
    renderFrames();
    updateHistoryLabel();
    $("st-tool").textContent = toolLabel(state.tool);
    $("fps").value = String(state.project.fps);
    $("loop").checked = !!state.project.loop;
  }

  function toolLabel(t) {
    return {
      pencil: "Pencil",
      eraser: "Eraser",
      line: "Line",
      rect: "Rectangle",
      ellipse: "Ellipse",
      fill: "Fill",
      picker: "Picker",
      select: "Select",
    }[t];
  }

  function setTool(t) {
    state.tool = t;
    document.querySelectorAll("[data-tool]").forEach((btn) => {
      btn.setAttribute("aria-pressed", btn.dataset.tool === t ? "true" : "false");
    });
    $("st-tool").textContent = toolLabel(t);
  }

  function setColor(hex) {
    const rgba = R.parseHex(hex);
    if (!rgba) return;
    state.color = rgba;
    renderPalette();
  }

  function beginStroke() {
    snapshot();
    state.strokeBase = R.cloneBuf(currentLayer().pixels);
    state.strokePts = [];
  }

  function restoreStroke() {
    currentLayer().pixels.set(state.strokeBase);
  }

  function strokeTo(x, y, erase) {
    const rgba = erase ? [0, 0, 0, 0] : state.color;
    const last = state.strokePts[state.strokePts.length - 1];
    const pts = [];
    if (!last) pts.push([x, y]);
    else R.bresenham(last[0], last[1], x, y, (px, py) => pts.push([px, py]));
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (last && p[0] === last[0] && p[1] === last[1] && i === 0) continue;
      state.strokePts.push(p);
      if (state.perfect && state.tool === "pencil") {
        if (R.pixelPerfectTrim(state.strokePts)) restoreStroke();
        restoreStroke();
        for (let k = 0; k < state.strokePts.length; k++) {
          paintPixel(currentLayer().pixels, state.strokePts[k][0], state.strokePts[k][1], rgba);
        }
      } else {
        paintPixel(currentLayer().pixels, p[0], p[1], rgba);
      }
    }
    drawView();
  }

  function applyShape(x0, y0, x1, y1) {
    restoreStroke();
    let pts = [];
    if (state.tool === "line") {
      R.bresenham(x0, y0, x1, y1, (x, y) => pts.push([x, y]));
    } else if (state.tool === "rect") {
      pts = R.rectPoints(x0, y0, x1, y1, state.filled);
    } else if (state.tool === "ellipse") {
      pts = R.ellipsePoints(x0, y0, x1, y1, state.filled);
    }
    paintPoints(currentLayer().pixels, pts, state.color);
    drawView();
  }

  function commitSelection() {
    const sel = state.selection;
    if (!sel || !sel.float) {
      state.selection = sel && !sel.float ? sel : null;
      return;
    }
    const layer = currentLayer();
    const w = state.project.width;
    const h = state.project.height;
    for (let y = 0; y < sel.h; y++) {
      for (let x = 0; x < sel.w; x++) {
        const si = (y * sel.w + x) * 4;
        const dx = sel.x + sel.ox + x;
        const dy = sel.y + sel.oy + y;
        if (!R.inBounds(w, h, dx, dy)) continue;
        R.setPixel(layer.pixels, w, h, dx, dy, [
          sel.pixels[si],
          sel.pixels[si + 1],
          sel.pixels[si + 2],
          sel.pixels[si + 3],
        ]);
      }
    }
    sel.x += sel.ox;
    sel.y += sel.oy;
    sel.ox = 0;
    sel.oy = 0;
    sel.float = false;
  }

  function liftSelection() {
    const sel = state.selection;
    if (!sel || sel.float) return;
    snapshot();
    const layer = currentLayer();
    const w = state.project.width;
    const h = state.project.height;
    sel.pixels = new Uint8ClampedArray(sel.w * sel.h * 4);
    for (let y = 0; y < sel.h; y++) {
      for (let x = 0; x < sel.w; x++) {
        const sx = sel.x + x;
        const sy = sel.y + y;
        const px = R.getPixel(layer.pixels, w, h, sx, sy);
        const i = (y * sel.w + x) * 4;
        sel.pixels[i] = px[0];
        sel.pixels[i + 1] = px[1];
        sel.pixels[i + 2] = px[2];
        sel.pixels[i + 3] = px[3];
        R.setPixel(layer.pixels, w, h, sx, sy, [0, 0, 0, 0]);
      }
    }
    sel.float = true;
    sel.ox = 0;
    sel.oy = 0;
  }

  function inSel(sel, x, y) {
    return sel && x >= sel.x + sel.ox && y >= sel.y + sel.oy && x < sel.x + sel.ox + sel.w && y < sel.y + sel.oy + sel.h;
  }

  function onPointerDown(ev) {
    viewport.setPointerCapture(ev.pointerId);
    if (ev.button === 1 || state.space) {
      state.panning = true;
      state.last = { x: ev.clientX, y: ev.clientY };
      viewport.classList.add("is-panning");
      return;
    }
    if (ev.button !== 0) return;
    const p = clientToPixel(ev);
    state.hover = p;
    if (state.tool === "picker") {
      const px = R.getPixel(compositeCurrent(state.project.currentFrame), state.project.width, state.project.height, p.x, p.y);
      if (px[3] > 0) setColor(R.toHex(px));
      return;
    }
    if (state.tool === "fill") {
      snapshot();
      const rgba = state.color;
      const buf = currentLayer().pixels;
      const w = state.project.width;
      const h = state.project.height;
      const clip = clipFn();
      const fillAt = (x, y) => R.floodFill(buf, w, h, x, y, rgba, clip);
      R.plotSymmetry(w, h, p.x, p.y, { h: state.symH, v: state.symV }, fillAt);
      drawView();
      renderFrames();
      scheduleSave();
      return;
    }
    if (state.tool === "select") {
      if (inSel(state.selection, p.x, p.y)) {
        liftSelection();
        state.moving = true;
        state.moveFrom = p;
      } else {
        commitSelection();
        state.drawing = true;
        state.start = p;
        state.selection = { x: p.x, y: p.y, w: 1, h: 1, ox: 0, oy: 0, float: false };
      }
      drawView();
      return;
    }
    state.drawing = true;
    state.start = p;
    beginStroke();
    if (state.tool === "pencil" || state.tool === "eraser") {
      strokeTo(p.x, p.y, state.tool === "eraser");
    } else {
      applyShape(p.x, p.y, p.x, p.y);
    }
  }

  function onPointerMove(ev) {
    const p = clientToPixel(ev);
    state.hover = p;
    $("st-xy").textContent =
      "x " + String(Math.max(0, p.x)).padStart(2, "0") + "  y " + String(Math.max(0, p.y)).padStart(2, "0");
    if (state.panning) {
      state.panX += ev.clientX - state.last.x;
      state.panY += ev.clientY - state.last.y;
      state.last = { x: ev.clientX, y: ev.clientY };
      applyPan();
      return;
    }
    if (state.moving && state.selection) {
      state.selection.ox = p.x - state.moveFrom.x;
      state.selection.oy = p.y - state.moveFrom.y;
      drawView();
      return;
    }
    if (!state.drawing) return;
    if (state.tool === "select") {
      const x = Math.min(state.start.x, p.x);
      const y = Math.min(state.start.y, p.y);
      state.selection = {
        x: x,
        y: y,
        w: Math.abs(p.x - state.start.x) + 1,
        h: Math.abs(p.y - state.start.y) + 1,
        ox: 0,
        oy: 0,
        float: false,
      };
      drawView();
      return;
    }
    if (state.tool === "pencil" || state.tool === "eraser") {
      strokeTo(p.x, p.y, state.tool === "eraser");
    } else {
      applyShape(state.start.x, state.start.y, p.x, p.y);
    }
  }

  function onPointerUp() {
    if (state.panning) {
      state.panning = false;
      viewport.classList.remove("is-panning");
      return;
    }
    if (state.moving) {
      state.moving = false;
      commitSelection();
      renderFrames();
      scheduleSave();
      drawView();
      return;
    }
    if (!state.drawing) return;
    state.drawing = false;
    renderFrames();
    scheduleSave();
  }

  function addLayer() {
    snapshot();
    const frame = currentFrame();
    frame.layers.push(emptyLayer("Layer " + (frame.layers.length + 1), state.project.width, state.project.height));
    state.project.currentLayer = frame.layers.length - 1;
    renderAll();
    scheduleSave();
  }

  function deleteLayer() {
    const frame = currentFrame();
    if (frame.layers.length < 2) return;
    snapshot();
    frame.layers.splice(state.project.currentLayer, 1);
    state.project.currentLayer = Math.min(state.project.currentLayer, frame.layers.length - 1);
    renderAll();
    scheduleSave();
  }

  function moveLayer(dir) {
    const frame = currentFrame();
    const i = state.project.currentLayer;
    const j = i + dir;
    if (j < 0 || j >= frame.layers.length) return;
    snapshot();
    const tmp = frame.layers[i];
    frame.layers[i] = frame.layers[j];
    frame.layers[j] = tmp;
    state.project.currentLayer = j;
    renderAll();
    scheduleSave();
  }

  function mergeLayerDown() {
    const frame = currentFrame();
    const i = state.project.currentLayer;
    if (i < 1) return;
    snapshot();
    R.mergeDown(frame.layers[i - 1], frame.layers[i], state.project.width, state.project.height);
    frame.layers.splice(i, 1);
    state.project.currentLayer = i - 1;
    renderAll();
    scheduleSave();
  }

  function addFrame(dup) {
    snapshot();
    const src = currentFrame();
    const frame = dup
      ? cloneFrame(src)
      : {
          layers: src.layers.map((l) => emptyLayer(l.name, state.project.width, state.project.height)),
        };
    if (dup) {
      frame.layers.forEach((l) => {
        l.id = uid("layer");
      });
    }
    state.project.frames.splice(state.project.currentFrame + 1, 0, frame);
    state.project.currentFrame += 1;
    renderAll();
    scheduleSave();
  }

  function deleteFrame() {
    if (state.project.frames.length < 2) return;
    snapshot();
    state.project.frames.splice(state.project.currentFrame, 1);
    state.project.currentFrame = Math.min(state.project.currentFrame, state.project.frames.length - 1);
    renderAll();
    scheduleSave();
  }

  function moveFrame(dir) {
    const i = state.project.currentFrame;
    const j = i + dir;
    if (j < 0 || j >= state.project.frames.length) return;
    snapshot();
    const tmp = state.project.frames[i];
    state.project.frames[i] = state.project.frames[j];
    state.project.frames[j] = tmp;
    state.project.currentFrame = j;
    renderAll();
    scheduleSave();
  }

  function togglePlay() {
    state.playing = !state.playing;
    $("btn-play").setAttribute("aria-pressed", state.playing ? "true" : "false");
    if (state.playing) tickPlay();
    else clearTimeout(state.playTimer);
  }

  function tickPlay() {
    if (!state.playing) return;
    const fps = state.project.fps;
    state.playTimer = setTimeout(() => {
      let next = state.project.currentFrame + 1;
      if (next >= state.project.frames.length) {
        if (!state.project.loop) {
          state.playing = false;
          $("btn-play").setAttribute("aria-pressed", "false");
          return;
        }
        next = 0;
      }
      state.project.currentFrame = next;
      renderAll();
      tickPlay();
    }, 1000 / fps);
  }

  function exportPng(scale) {
    scale = Math.max(1, Math.min(16, scale | 0));
    const w = state.project.width;
    const h = state.project.height;
    const c = document.createElement("canvas");
    c.width = w * scale;
    c.height = h * scale;
    const ctx = c.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    const src = document.createElement("canvas");
    src.width = w;
    src.height = h;
    const sctx = src.getContext("2d");
    const img = sctx.createImageData(w, h);
    img.data.set(compositeCurrent(state.project.currentFrame));
    sctx.putImageData(img, 0, 0);
    ctx.drawImage(src, 0, 0, c.width, c.height);
    c.toBlob((blob) => download((state.project.name || "eskavel") + ".png", blob));
  }

  function exportSheet(layout, cols, scale) {
    scale = Math.max(1, Math.min(16, scale | 0));
    const fw = state.project.width;
    const fh = state.project.height;
    const n = state.project.frames.length;
    cols = layout === "h" ? n : Math.max(1, cols | 0);
    const rows = Math.ceil(n / cols);
    const c = document.createElement("canvas");
    c.width = cols * fw * scale;
    c.height = rows * fh * scale;
    const ctx = c.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    state.project.frames.forEach((frame, i) => {
      const src = document.createElement("canvas");
      src.width = fw;
      src.height = fh;
      const sctx = src.getContext("2d");
      const img = sctx.createImageData(fw, fh);
      img.data.set(R.compositeLayers(frame.layers, fw, fh));
      sctx.putImageData(img, 0, 0);
      const x = (i % cols) * fw * scale;
      const y = Math.floor(i / cols) * fh * scale;
      ctx.drawImage(src, x, y, fw * scale, fh * scale);
    });
    c.toBlob((blob) => download((state.project.name || "eskavel") + "-sheet.png", blob));
  }

  function saveJson() {
    const blob = new Blob([JSON.stringify(serialize(state.project))], { type: "application/json" });
    download((state.project.name || "eskavel") + ".json", blob);
  }

  function importPngFile(file) {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      snapshot();
      const w = state.project.width;
      const h = state.project.height;
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d");
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, 0, 0, w, h);
      const data = ctx.getImageData(0, 0, w, h).data;
      const layer = emptyLayer("Import", w, h);
      layer.pixels.set(data);
      const frame = {
        layers: currentFrame().layers.map((l) => emptyLayer(l.name, w, h)),
      };
      frame.layers[0] = layer;
      state.project.frames.splice(state.project.currentFrame + 1, 0, frame);
      state.project.currentFrame += 1;
      state.project.currentLayer = 0;
      URL.revokeObjectURL(url);
      renderAll();
      scheduleSave();
    };
    img.src = url;
  }

  function paletteFromCanvas() {
    snapshot();
    const colors = R.extractPalette(compositeCurrent(state.project.currentFrame), 48);
    if (colors.length) {
      state.project.palette = colors;
      state.project.paletteName = "From image";
      renderPalette();
      scheduleSave();
    }
  }

  function bind() {
    document.querySelectorAll("[data-tool]").forEach((btn) => {
      btn.addEventListener("click", () => setTool(btn.dataset.tool));
    });
    $("btn-sym-h").addEventListener("click", () => {
      state.symH = !state.symH;
      $("btn-sym-h").setAttribute("aria-pressed", state.symH ? "true" : "false");
    });
    $("btn-sym-v").addEventListener("click", () => {
      state.symV = !state.symV;
      $("btn-sym-v").setAttribute("aria-pressed", state.symV ? "true" : "false");
    });
    $("btn-perfect").addEventListener("click", () => {
      state.perfect = !state.perfect;
      $("btn-perfect").setAttribute("aria-pressed", state.perfect ? "true" : "false");
    });
    $("btn-filled").addEventListener("click", () => {
      state.filled = !state.filled;
      $("btn-filled").setAttribute("aria-pressed", state.filled ? "true" : "false");
    });
    $("btn-onion").addEventListener("click", () => {
      state.onion = !state.onion;
      $("btn-onion").setAttribute("aria-pressed", state.onion ? "true" : "false");
      drawView();
    });
    $("btn-grid").addEventListener("click", () => {
      state.showGrid = !state.showGrid;
      $("btn-grid").setAttribute("aria-pressed", state.showGrid ? "true" : "false");
      drawGrid();
    });
    $("btn-play").addEventListener("click", togglePlay);
    $("fps").addEventListener("change", () => {
      state.project.fps = Math.max(1, Math.min(24, Number($("fps").value) || 8));
      scheduleSave();
    });
    $("loop").addEventListener("change", () => {
      state.project.loop = $("loop").checked;
      scheduleSave();
    });
    $("layer-add").addEventListener("click", addLayer);
    $("layer-del").addEventListener("click", deleteLayer);
    $("layer-up").addEventListener("click", () => moveLayer(1));
    $("layer-down").addEventListener("click", () => moveLayer(-1));
    $("layer-merge").addEventListener("click", mergeLayerDown);
    $("layer-opacity").addEventListener("input", () => {
      currentLayer().opacity = Number($("layer-opacity").value) / 100;
      $("layer-opacity-val").textContent = $("layer-opacity").value;
      drawView();
      renderFrames();
    });
    $("layer-opacity").addEventListener("change", () => {
      snapshot();
      scheduleSave();
    });
    $("frame-add").addEventListener("click", () => addFrame(false));
    $("frame-dup").addEventListener("click", () => addFrame(true));
    $("frame-del").addEventListener("click", deleteFrame);
    $("frame-left").addEventListener("click", () => moveFrame(-1));
    $("frame-right").addEventListener("click", () => moveFrame(1));
    $("pal-builtin").addEventListener("change", () => {
      const pal = PALETTES[$("pal-builtin").value];
      snapshot();
      state.project.palette = pal.colors.slice();
      state.project.paletteName = pal.name;
      renderPalette();
      scheduleSave();
    });
    $("pal-add").addEventListener("click", () => {
      snapshot();
      const hex = R.toHex(state.color);
      if (!state.project.palette.includes(hex)) state.project.palette.push(hex);
      renderPalette();
      scheduleSave();
    });
    $("pal-del").addEventListener("click", () => {
      const hex = R.toHex(state.color);
      const i = state.project.palette.findIndex((c) => c.toLowerCase() === hex.toLowerCase());
      if (i < 0) return;
      snapshot();
      state.project.palette.splice(i, 1);
      renderPalette();
      scheduleSave();
    });
    $("pal-from").addEventListener("click", paletteFromCanvas);
    $("color-native").addEventListener("input", () => setColor($("color-native").value));
    $("color-hex").addEventListener("change", () => setColor($("color-hex").value));
    $("btn-new").addEventListener("click", () => $("dlg-new").showModal());
    $("dlg-new").querySelectorAll("[data-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        $("new-w").value = btn.dataset.preset;
        $("new-h").value = btn.dataset.preset;
      });
    });
    $("new-create").addEventListener("click", (ev) => {
      ev.preventDefault();
      newProject($("new-w").value, $("new-h").value);
      $("dlg-new").close();
    });
    $("btn-save").addEventListener("click", saveJson);
    $("btn-open").addEventListener("click", () => $("file-open").click());
    $("file-open").addEventListener("change", () => {
      const file = $("file-open").files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          loadProject(deserialize(JSON.parse(String(reader.result))));
          scheduleSave();
        } catch (err) {
          alert("Could not open that file. Use an Eskavel JSON project.");
        }
      };
      reader.readAsText(file);
      $("file-open").value = "";
    });
    $("btn-import").addEventListener("click", () => $("file-import").click());
    $("file-import").addEventListener("change", () => {
      const file = $("file-import").files[0];
      if (file) importPngFile(file);
      $("file-import").value = "";
    });
    $("btn-export").addEventListener("click", () => $("dlg-export").showModal());
    $("export-go").addEventListener("click", (ev) => {
      ev.preventDefault();
      exportPng(Number($("export-scale").value));
      $("dlg-export").close();
    });
    $("btn-sheet").addEventListener("click", () => $("dlg-sheet").showModal());
    $("sheet-go").addEventListener("click", (ev) => {
      ev.preventDefault();
      exportSheet($("sheet-layout").value, Number($("sheet-cols").value), Number($("sheet-scale").value));
      $("dlg-sheet").close();
    });
    $("btn-keys").addEventListener("click", () => $("dlg-keys").showModal());

    viewport.addEventListener("pointerdown", onPointerDown);
    viewport.addEventListener("pointermove", onPointerMove);
    viewport.addEventListener("pointerup", onPointerUp);
    viewport.addEventListener("pointercancel", onPointerUp);
    viewport.addEventListener("wheel", (ev) => {
      ev.preventDefault();
      const dir = ev.deltaY > 0 ? -1 : 1;
      setZoom(state.zoom + dir, ev.clientX, ev.clientY);
    }, { passive: false });
    viewport.addEventListener("contextmenu", (ev) => ev.preventDefault());

    window.addEventListener("keydown", (ev) => {
      if (ev.target.matches("input, select, textarea")) return;
      const k = ev.key;
      if (k === " " ) {
        state.space = true;
        viewport.classList.add("is-pan");
        ev.preventDefault();
      }
      if ((ev.ctrlKey || ev.metaKey) && k.toLowerCase() === "z") {
        ev.preventDefault();
        if (ev.shiftKey) redo();
        else undo();
        return;
      }
      if ((ev.ctrlKey || ev.metaKey) && k.toLowerCase() === "y") {
        ev.preventDefault();
        redo();
        return;
      }
      if ((ev.ctrlKey || ev.metaKey) && k.toLowerCase() === "s") {
        ev.preventDefault();
        saveJson();
        return;
      }
      const map = { b: "pencil", e: "eraser", l: "line", r: "rect", o: "ellipse", g: "fill", i: "picker", m: "select" };
      if (!ev.ctrlKey && !ev.metaKey && !ev.shiftKey && map[k.toLowerCase()]) setTool(map[k.toLowerCase()]);
      if (k === "h" || k === "H") $("btn-sym-h").click();
      if (k === "v" || k === "V") $("btn-sym-v").click();
      if (k === "p" || k === "P") $("btn-perfect").click();
      if (k === "f" || k === "F") $("btn-filled").click();
      if (k === "O" && ev.shiftKey) $("btn-onion").click();
      if (k === "+" || k === "=") setZoom(state.zoom + 1);
      if (k === "-" || k === "_") setZoom(state.zoom - 1);
      if (k === "Enter") togglePlay();
      if (k === ",") {
        state.project.currentFrame = (state.project.currentFrame - 1 + state.project.frames.length) % state.project.frames.length;
        renderAll();
      }
      if (k === ".") {
        state.project.currentFrame = (state.project.currentFrame + 1) % state.project.frames.length;
        renderAll();
      }
      if (k === "?" || (k === "/" && ev.shiftKey)) $("dlg-keys").showModal();
      if (k === "Escape") {
        commitSelection();
        state.selection = null;
        drawView();
      }
      if (k === "Delete" || k === "Backspace") {
        if (state.selection) {
          liftSelection();
          state.selection.float = false;
          state.selection = null;
          renderAll();
          scheduleSave();
        }
      }
    });
    window.addEventListener("keyup", (ev) => {
      if (ev.key === " ") {
        state.space = false;
        viewport.classList.remove("is-pan");
      }
    });
    window.addEventListener("beforeunload", (ev) => {
      if (!state.dirty) return;
      ev.preventDefault();
      ev.returnValue = "";
    });
    window.addEventListener("resize", () => {
      applyPan();
    });
  }

  function boot() {
    g.__eskavelErrors = [];
    window.addEventListener("error", (ev) => {
      g.__eskavelErrors.push(String(ev.message || ev.error || "error"));
    });
    window.addEventListener("unhandledrejection", (ev) => {
      g.__eskavelErrors.push(String(ev.reason || "rejection"));
    });
    bind();
    const params = new URLSearchParams(location.search);
    const demo = params.get("demo") === "1";
    const selftest = params.get("selftest") === "1";
    let loaded = false;
    if (!demo && !selftest) {
      try {
        const raw = localStorage.getItem(AUTOSAVE_KEY);
        if (raw) {
          loadProject(deserialize(JSON.parse(raw)));
          loaded = true;
        }
      } catch (err) {
        loaded = false;
      }
    }
    if (!loaded) {
      loadProject(g.EskavelSample.buildSample());
      $("pal-builtin").value = "ash";
    }
    if (demo) {
      state.onion = true;
      $("btn-onion").setAttribute("aria-pressed", "true");
      state.showGrid = true;
      state.project.currentFrame = 1;
      state.zoom = 20;
      state.panX = 0;
      state.panY = 4;
      syncCanvasSize();
      renderAll();
    }
    g.EskavelApp = {
      state,
      snapshot,
      undo,
      redo,
      newProject,
      serialize,
      deserialize,
      compositeCurrent,
      exportPng,
      exportSheet,
      PALETTES,
    };
    setTimeout(() => {
      document.documentElement.setAttribute("data-errors", (g.__eskavelErrors || []).join("|") || "none");
    }, 50);
    if (selftest && g.EskavelSelftest) g.EskavelSelftest.run();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})(window);
