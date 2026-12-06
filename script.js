(() => {
  const canvas = document.getElementById("graph");
  const ctx = canvas.getContext("2d", { alpha: false });
  const input = document.getElementById("expressions");
  const status = document.getElementById("status");
  const legend = document.getElementById("legend");
  const readout = document.getElementById("coordinateReadout");

  const colors = [
    [70, 150, 255], [255, 105, 125], [80, 220, 160],
    [255, 190, 75], [190, 130, 255], [70, 220, 225],
    [255, 130, 210], [190, 210, 90]
  ];
  let bounds = { xmin: -10, xmax: 10, ymin: -10, ymax: 10 };
  let compiledExpressions = [];

  function getBounds() {
    const b = {
      xmin: Number(document.getElementById("xmin").value),
      xmax: Number(document.getElementById("xmax").value),
      ymin: Number(document.getElementById("ymin").value),
      ymax: Number(document.getElementById("ymax").value)
    };
    if (!Object.values(b).every(Number.isFinite) || b.xmin >= b.xmax || b.ymin >= b.ymax) {
      throw new Error("Graph bounds must be valid numbers, with each minimum below its maximum.");
    }
    return b;
  }

  function parseRelation(source) {
    // math.js evaluates inequalities directly. For equations, turn the two sides
    // into a residual and draw pixels close to zero.
    const match = source.match(/^(.*?)(<=|>=|<|>|==|=)(.*)$/);
    if (!match) return { kind: "zero", node: math.compile(source) };

    const left = match[1].trim();
    const operator = match[2];
    const right = match[3].trim();
    if (!left || !right) throw new Error("Incomplete equation or inequality.");

    if (operator === "=" || operator === "==") {
      return { kind: "zero", node: math.compile(`(${left}) - (${right})`) };
    }
    return { kind: "inequality", node: math.compile(source) };
  }

  function makeLegend(items) {
    legend.replaceChildren();
    items.forEach((item, i) => {
      const el = document.createElement("div");
      el.className = "legend-item";
      const swatch = document.createElement("span");
      swatch.className = "swatch";
      swatch.style.background = `rgb(${colors[i % colors.length].join(",")})`;
      const label = document.createElement("span");
      label.textContent = item.source;
      el.append(swatch, label);
      legend.append(el);
    });
  }

  function drawGrid() {
    const w = canvas.width, h = canvas.height;
    ctx.fillStyle = "#080d18";
    ctx.fillRect(0, 0, w, h);
    const xStep = chooseStep((bounds.xmax - bounds.xmin) / 10);
    const yStep = chooseStep((bounds.ymax - bounds.ymin) / 10);
    const xPixel = x => (x - bounds.xmin) / (bounds.xmax - bounds.xmin) * w;
    const yPixel = y => (bounds.ymax - y) / (bounds.ymax - bounds.ymin) * h;

    if (document.getElementById("showGrid").checked) {
      ctx.strokeStyle = "#1a263c";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = Math.ceil(bounds.xmin / xStep) * xStep; x <= bounds.xmax; x += xStep) {
        const px = xPixel(x); ctx.moveTo(px, 0); ctx.lineTo(px, h);
      }
      for (let y = Math.ceil(bounds.ymin / yStep) * yStep; y <= bounds.ymax; y += yStep) {
        const py = yPixel(y); ctx.moveTo(0, py); ctx.lineTo(w, py);
      }
      ctx.stroke();
    }

    ctx.strokeStyle = "#8997b2";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (bounds.xmin <= 0 && bounds.xmax >= 0) {
      const x = xPixel(0); ctx.moveTo(x, 0); ctx.lineTo(x, h);
    }
    if (bounds.ymin <= 0 && bounds.ymax >= 0) {
      const y = yPixel(0); ctx.moveTo(0, y); ctx.lineTo(w, y);
    }
    ctx.stroke();

    ctx.fillStyle = "#8794ad";
    ctx.font = "12px system-ui";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (let x = Math.ceil(bounds.xmin / xStep) * xStep; x <= bounds.xmax; x += xStep) {
      if (Math.abs(x) < 1e-10) continue;
      ctx.fillText(formatTick(x), xPixel(x), bounds.ymin <= 0 && bounds.ymax >= 0 ? yPixel(0) + 5 : h - 18);
    }
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    for (let y = Math.ceil(bounds.ymin / yStep) * yStep; y <= bounds.ymax; y += yStep) {
      if (Math.abs(y) < 1e-10) continue;
      ctx.fillText(formatTick(y), bounds.xmin <= 0 && bounds.xmax >= 0 ? xPixel(0) + 5 : 5, yPixel(y));
    }
  }

  function chooseStep(raw) {
    const power = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 1e-12))));
    const fraction = raw / power;
    return (fraction < 1.5 ? 1 : fraction < 3.5 ? 2 : fraction < 7.5 ? 5 : 10) * power;
  }
  function formatTick(n) { return Number(n.toPrecision(4)).toString(); }

  function plotOne(item, index) {
    const [r, g, b] = colors[index % colors.length];
    const w = canvas.width, h = canvas.height;
    const dx = (bounds.xmax - bounds.xmin) / w;
    const dy = (bounds.ymax - bounds.ymin) / h;
    const image = ctx.createImageData(w, h);
    const data = image.data;
    const scope = {};
    const threshold = Math.max(dx, dy) * 1.15;

    for (let py = 0; py < h; py++) {
      const y = bounds.ymax - (py + 0.5) * dy;
      for (let px = 0; px < w; px++) {
        const x = bounds.xmin + (px + 0.5) * dx;
        scope.x = x; scope.y = y;
        let value;
        try { value = item.node.evaluate(scope); } catch { continue; }

        let visible = false;
        if (item.kind === "zero") {
          visible = typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= threshold;
        } else {
          visible = value === true;
        }
        if (!visible) continue;

        const p = (py * w + px) * 4;
        data[p] = r; data[p + 1] = g; data[p + 2] = b; data[p + 3] = item.kind === "zero" ? 245 : 88;
      }
    }
    ctx.putImageData(image, 0, 0);
  }

  function graph() {
    try {
      bounds = getBounds();
      const lines = input.value.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      const parsed = lines.map(source => ({ source, ...parseRelation(source) }));
      drawGrid();
      parsed.forEach(plotOne);
      compiledExpressions = parsed;
      makeLegend(parsed);
      status.className = "";
      status.textContent = parsed.length
        ? `Graphed ${parsed.length} expression${parsed.length === 1 ? "" : "s"}.`
        : "Enter one or more expressions, one per line.";
    } catch (error) {
      status.className = "error";
      status.textContent = error.message || "Could not graph those expressions.";
    }
  }

  document.getElementById("graphBtn").addEventListener("click", graph);
  document.getElementById("clearBtn").addEventListener("click", () => {
    input.value = "";
    graph();
  });
  document.getElementById("addExampleBtn").addEventListener("click", () => {
    const example = "x^2/16 + y^2/20 <= 1";
    input.value += (input.value.trim() ? "\n" : "") + example;
    graph();
  });
  document.getElementById("showGrid").addEventListener("change", graph);
  ["xmin", "xmax", "ymin", "ymax"].forEach(id => {
    document.getElementById(id).addEventListener("change", graph);
  });

  canvas.addEventListener("mousemove", event => {
    const rect = canvas.getBoundingClientRect();
    const px = (event.clientX - rect.left) / rect.width;
    const py = (event.clientY - rect.top) / rect.height;
    const x = bounds.xmin + px * (bounds.xmax - bounds.xmin);
    const y = bounds.ymax - py * (bounds.ymax - bounds.ymin);
    readout.textContent = `x: ${x.toFixed(3)}, y: ${y.toFixed(3)}`;
  });

  graph();
})();
