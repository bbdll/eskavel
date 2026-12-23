/* Pixel raster helpers. No DOM. */
(function (g) {
  function idx(w, x, y) {
    return (y * w + x) * 4;
  }

  function inBounds(w, h, x, y) {
    return x >= 0 && y >= 0 && x < w && y < h;
  }

  function getPixel(buf, w, h, x, y) {
    if (!inBounds(w, h, x, y)) return [0, 0, 0, 0];
    const i = idx(w, x, y);
    return [buf[i], buf[i + 1], buf[i + 2], buf[i + 3]];
  }

  function setPixel(buf, w, h, x, y, rgba) {
    if (!inBounds(w, h, x, y)) return;
    const i = idx(w, x, y);
    buf[i] = rgba[0];
    buf[i + 1] = rgba[1];
    buf[i + 2] = rgba[2];
    buf[i + 3] = rgba[3];
  }

  function cloneBuf(buf) {
    return new Uint8ClampedArray(buf);
  }

  function clearBuf(buf) {
    buf.fill(0);
  }

  function parseHex(hex) {
    let s = String(hex || "").trim().replace("#", "");
    if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    if (!/^[0-9a-fA-F]{6}$/.test(s)) return null;
    return [
      parseInt(s.slice(0, 2), 16),
      parseInt(s.slice(2, 4), 16),
      parseInt(s.slice(4, 6), 16),
      255,
    ];
  }

  function toHex(rgba) {
    const h = (n) => n.toString(16).padStart(2, "0");
    return "#" + h(rgba[0]) + h(rgba[1]) + h(rgba[2]);
  }

  function sameRgba(a, b) {
    return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
  }

  function plotSymmetry(w, h, x, y, flags, plot) {
    plot(x, y);
    if (flags.h) plot(w - 1 - x, y);
    if (flags.v) plot(x, h - 1 - y);
    if (flags.h && flags.v) plot(w - 1 - x, h - 1 - y);
  }

  function bresenham(x0, y0, x1, y1, plot) {
    let dx = Math.abs(x1 - x0);
    let sx = x0 < x1 ? 1 : -1;
    let dy = -Math.abs(y1 - y0);
    let sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      plot(x0, y0);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x0 += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y0 += sy;
      }
    }
  }

  function rectPoints(x0, y0, x1, y1, filled) {
    const minX = Math.min(x0, x1);
    const maxX = Math.max(x0, x1);
    const minY = Math.min(y0, y1);
    const maxY = Math.max(y0, y1);
    const pts = [];
    if (filled) {
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) pts.push([x, y]);
      }
      return pts;
    }
    for (let x = minX; x <= maxX; x++) {
      pts.push([x, minY]);
      if (maxY !== minY) pts.push([x, maxY]);
    }
    for (let y = minY + 1; y < maxY; y++) {
      pts.push([minX, y]);
      if (maxX !== minX) pts.push([maxX, y]);
    }
    return pts;
  }

  function ellipsePoints(x0, y0, x1, y1, filled) {
    const minX = Math.min(x0, x1);
    const maxX = Math.max(x0, x1);
    const minY = Math.min(y0, y1);
    const maxY = Math.max(y0, y1);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const rx = Math.max((maxX - minX) / 2, 0.5);
    const ry = Math.max((maxY - minY) / 2, 0.5);
    const inside = (x, y) => {
      const nx = (x - cx) / rx;
      const ny = (y - cy) / ry;
      return nx * nx + ny * ny <= 1.05;
    };
    const pts = [];
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (!inside(x, y)) continue;
        if (filled) {
          pts.push([x, y]);
          continue;
        }
        if (
          !inside(x - 1, y) ||
          !inside(x + 1, y) ||
          !inside(x, y - 1) ||
          !inside(x, y + 1)
        ) {
          pts.push([x, y]);
        }
      }
    }
    return pts;
  }

  function floodFill(buf, w, h, x, y, rgba, clip) {
    if (!inBounds(w, h, x, y)) return;
    if (clip && !clip(x, y)) return;
    const target = getPixel(buf, w, h, x, y);
    if (sameRgba(target, rgba)) return;
    const stack = [[x, y]];
    const seen = new Uint8Array(w * h);
    while (stack.length) {
      const [cx, cy] = stack.pop();
      if (!inBounds(w, h, cx, cy)) continue;
      const k = cy * w + cx;
      if (seen[k]) continue;
      seen[k] = 1;
      if (clip && !clip(cx, cy)) continue;
      if (!sameRgba(getPixel(buf, w, h, cx, cy), target)) continue;
      setPixel(buf, w, h, cx, cy, rgba);
      stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
    }
  }

  /* Drop the corner pixel of an L so a 1px stroke stays 1px thick. */
  function pixelPerfectTrim(points) {
    if (points.length < 3) return false;
    const a = points[points.length - 3];
    const b = points[points.length - 2];
    const c = points[points.length - 1];
    const d1x = b[0] - a[0];
    const d1y = b[1] - a[1];
    const d2x = c[0] - b[0];
    const d2y = c[1] - b[1];
    const step1 = Math.abs(d1x) + Math.abs(d1y) === 1;
    const step2 = Math.abs(d2x) + Math.abs(d2y) === 1;
    if (!step1 || !step2) return false;
    const turned = (d1x === 0 && d2y === 0) || (d1y === 0 && d2x === 0);
    if (!turned) return false;
    points.splice(points.length - 2, 1);
    return true;
  }

  function compositeLayers(layers, w, h) {
    const out = new Uint8ClampedArray(w * h * 4);
    for (let li = 0; li < layers.length; li++) {
      const layer = layers[li];
      if (!layer.visible) continue;
      const op = layer.opacity;
      const src = layer.pixels;
      for (let i = 0; i < src.length; i += 4) {
        const sa = (src[i + 3] / 255) * op;
        if (sa <= 0) continue;
        const da = out[i + 3] / 255;
        const outA = sa + da * (1 - sa);
        if (outA <= 0) continue;
        out[i] = Math.round((src[i] * sa + out[i] * da * (1 - sa)) / outA);
        out[i + 1] = Math.round((src[i + 1] * sa + out[i + 1] * da * (1 - sa)) / outA);
        out[i + 2] = Math.round((src[i + 2] * sa + out[i + 2] * da * (1 - sa)) / outA);
        out[i + 3] = Math.round(outA * 255);
      }
    }
    return out;
  }

  function mergeDown(lower, upper, w, h) {
    const merged = compositeLayers(
      [
        { visible: true, opacity: 1, pixels: lower.pixels },
        { visible: upper.visible, opacity: upper.opacity, pixels: upper.pixels },
      ],
      w,
      h
    );
    lower.pixels.set(merged);
  }

  function extractPalette(buf, maxColors) {
    const counts = new Map();
    for (let i = 0; i < buf.length; i += 4) {
      if (buf[i + 3] < 16) continue;
      const key = (buf[i] << 16) | (buf[i + 1] << 8) | buf[i + 2];
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const ranked = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
    const limit = maxColors || 48;
    return ranked.slice(0, limit).map(([key]) => {
      const r = (key >> 16) & 255;
      const g = (key >> 8) & 255;
      const b = key & 255;
      return toHex([r, g, b, 255]);
    });
  }

  function bytesToBase64(bytes) {
    let s = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(s);
  }

  function base64ToBytes(b64) {
    const s = atob(b64);
    const out = new Uint8ClampedArray(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  g.EskavelRaster = {
    idx,
    inBounds,
    getPixel,
    setPixel,
    cloneBuf,
    clearBuf,
    parseHex,
    toHex,
    sameRgba,
    plotSymmetry,
    bresenham,
    rectPoints,
    ellipsePoints,
    floodFill,
    pixelPerfectTrim,
    compositeLayers,
    mergeDown,
    extractPalette,
    bytesToBase64,
    base64ToBytes,
  };
})(window);
