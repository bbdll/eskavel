/* Logic checks for ?selftest=1. Writes a report into the page. */
(function (g) {
  function assert(cond, msg) {
    if (!cond) throw new Error(msg);
  }

  function run() {
    const R = g.EskavelRaster;
    const report = [];
    let failed = 0;
    function check(name, fn) {
      try {
        fn();
        report.push("ok  " + name);
      } catch (err) {
        failed++;
        report.push("fail  " + name + "  " + err.message);
      }
    }

    check("sample frames", () => {
      const p = g.EskavelSample.buildSample();
      assert(p.width === 32 && p.height === 32, "size");
      assert(p.frames.length === 4, "frames");
      assert(p.frames[0].layers.length === 2, "layers");
    });

    check("pixel perfect trim", () => {
      const pts = [
        [0, 0],
        [1, 0],
        [1, 1],
      ];
      assert(R.pixelPerfectTrim(pts), "should trim");
      assert(pts.length === 2, "length");
      assert(pts[0][0] === 0 && pts[1][0] === 1 && pts[1][1] === 1, "kept ends");
    });

    check("bresenham line", () => {
      const pts = [];
      R.bresenham(0, 0, 3, 0, (x, y) => pts.push([x, y]));
      assert(pts.length === 4, "len " + pts.length);
    });

    check("flood fill", () => {
      const w = 4;
      const h = 4;
      const buf = new Uint8ClampedArray(w * h * 4);
      R.floodFill(buf, w, h, 0, 0, [255, 255, 255, 255], null);
      assert(buf[0] === 255 && buf[3] === 255, "filled");
      assert(buf[(3 * w + 3) * 4] === 255, "corner");
    });

    check("symmetry plot", () => {
      const hits = [];
      R.plotSymmetry(8, 8, 1, 2, { h: true, v: true }, (x, y) => hits.push(x + "," + y));
      assert(hits.length === 4, "four plots");
    });

    check("rect filled count", () => {
      const pts = R.rectPoints(0, 0, 2, 2, true);
      assert(pts.length === 9, "9 px");
    });

    check("json roundtrip", () => {
      const app = g.EskavelApp;
      const data = app.serialize(app.state.project);
      const back = app.deserialize(data);
      assert(back.frames.length === app.state.project.frames.length, "frames");
      assert(back.width === app.state.project.width, "width");
    });

    check("undo redo", () => {
      const app = g.EskavelApp;
      const before = app.state.project.frames.length;
      app.snapshot();
      app.state.project.frames.push(app.state.project.frames[0]);
      app.undo();
      assert(app.state.project.frames.length === before, "undone");
      app.redo();
      assert(app.state.project.frames.length === before + 1, "redone");
      app.undo();
    });

    check("merge down", () => {
      const w = 2;
      const h = 2;
      const lower = { visible: true, opacity: 1, pixels: new Uint8ClampedArray(w * h * 4) };
      const upper = { visible: true, opacity: 1, pixels: new Uint8ClampedArray(w * h * 4) };
      R.setPixel(upper.pixels, w, h, 0, 0, [255, 0, 0, 255]);
      R.mergeDown(lower, upper, w, h);
      const px = R.getPixel(lower.pixels, w, h, 0, 0);
      assert(px[0] === 255 && px[3] === 255, "merged");
    });

    check("palette extract", () => {
      const buf = new Uint8ClampedArray(8);
      buf[0] = 10;
      buf[1] = 20;
      buf[2] = 30;
      buf[3] = 255;
      buf[4] = 10;
      buf[5] = 20;
      buf[6] = 30;
      buf[7] = 255;
      const pal = R.extractPalette(buf, 8);
      assert(pal.length === 1 && pal[0] === "#0a141e", pal.join(","));
    });

    const pageErrors = g.__eskavelErrors || [];
    if (pageErrors.length) {
      failed++;
      report.push("fail  page errors  " + pageErrors.join(" | "));
    } else {
      report.push("ok  page errors");
    }

    const el = document.getElementById("selftest-report");
    el.hidden = false;
    el.textContent = (failed ? "SELFTEST FAIL " + failed : "SELFTEST PASS") + "\n" + report.join("\n");
    document.title = failed ? "Eskavel selftest fail" : "Eskavel selftest pass";
    console.log(el.textContent);
  }

  g.EskavelSelftest = { run };
})(window);
