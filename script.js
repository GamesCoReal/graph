(() => {
  const canvas = document.getElementById("graph");
  const ctx = canvas.getContext("2d", { alpha: false });
  const input = document.getElementById("expressions");
  const status = document.getElementById("status");
  const colorList = document.getElementById("colorList");
  const countLabel = document.getElementById("expressionCount");
  const readout = document.getElementById("coordinateReadout");
  const DEFAULT_COLOR = "#111111";
  const AUTO_PADDING = 10;
  let colors = [];
  let bounds = { xmin: -10, xmax: 10, ymin: -10, ymax: 10 };
  let renderTimer = null;
  let autoFitEnabled = true;

  const boundInputs = ["xmin", "xmax", "ymin", "ymax"];
  const byId = id => document.getElementById(id);
  const getLines = () => input.value.split(/\r?\n/);

  function syncColorControls() {
    const lines = getLines();
    while (colors.length < lines.length) colors.push(DEFAULT_COLOR);
    if (colors.length > lines.length) colors.length = lines.length;
    colorList.replaceChildren();
    const active = lines.map((text, index) => ({ text: text.trim(), index })).filter(item => item.text);
    countLabel.textContent = `${active.length} expression${active.length === 1 ? "" : "s"}`;

    active.forEach(({ text, index }) => {
      const row = document.createElement("div");
      row.className = "color-row";
      const picker = document.createElement("input");
      picker.type = "color";
      picker.value = colors[index];
      picker.title = `Default color for expression ${index + 1}`;
      picker.setAttribute("aria-label", `Color for expression ${index + 1}`);
      picker.addEventListener("input", () => {
        colors[index] = picker.value;
        scheduleGraph();
      });
      const label = document.createElement("span");
      label.textContent = `${index + 1}. ${text}`;
      label.title = text;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "×";
      remove.title = "Remove this expression";
      remove.setAttribute("aria-label", `Remove expression ${index + 1}`);
      remove.addEventListener("click", () => {
        const next = getLines();
        next.splice(index, 1);
        input.value = next.join("\n");
        colors.splice(index, 1);
        syncColorControls();
        autoFitEnabled = true;
        graph();
      });
      row.append(picker, label, remove);
      colorList.append(row);
    });
  }

  function readBoundsFromInputs() {
    const b = {
      xmin: Number(byId("xmin").value), xmax: Number(byId("xmax").value),
      ymin: Number(byId("ymin").value), ymax: Number(byId("ymax").value)
    };
    if (!Object.values(b).every(Number.isFinite) || b.xmin >= b.xmax || b.ymin >= b.ymax) {
      throw new Error("Graph bounds must be valid numbers, with each minimum below its maximum.");
    }
    return b;
  }

  function writeBounds(b) {
    bounds = b;
    for (const id of boundInputs) byId(id).value = Number(b[id].toFixed(5));
  }

  function splitDirectives(source) {
    let expression = source;
    let outline = null;
    let fill = null;
    expression = expression.replace(/#([a-zA-Z]+|[0-9a-fA-F]{6})/g, (_, color) => {
      outline = normalizeColor(color);
      return " ";
    });
    expression = expression.replace(/:([a-zA-Z]+|#[0-9a-fA-F]{6}|[0-9a-fA-F]{6})/g, (_, color) => {
      fill = normalizeColor(color.startsWith("#") ? color : color);
      return " ";
    });
    return { expression: expression.trim(), outline, fill };
  }

  function normalizeColor(value) {
    const probe = document.createElement("canvas").getContext("2d");
    probe.fillStyle = "#000000";
    probe.fillStyle = value.startsWith("#") ? value : value;
    const result = probe.fillStyle;
    if (result.startsWith("#")) {
      if (result.length === 4) return "#" + [...result.slice(1)].map(c => c + c).join("");
      return result;
    }
    const m = result.match(/\d+/g);
    return m ? "#" + m.slice(0, 3).map(n => Number(n).toString(16).padStart(2, "0")).join("") : "#000000";
  }

  function parseRelation(source, index) {
    const directives = splitDirectives(source);
    const match = directives.expression.match(/^(.*?)(<=|>=|<|>|==|=)(.*)$/);
    let relation;
    if (!match) relation = { kind: "zero", node: math.compile(directives.expression) };
    else {
      const left = match[1].trim(), operator = match[2], right = match[3].trim();
      if (!left || !right) throw new Error(`Expression ${index + 1}: incomplete equation or inequality.`);
      if (operator === "=" || operator === "==") relation = { kind: "zero", node: math.compile(`(${left}) - (${right})`) };
      else relation = { kind: "inequality", node: math.compile(directives.expression) };
    }
    return { ...relation, source, color: colors[index] || DEFAULT_COLOR, outline: directives.outline, fill: directives.fill };
  }

  function safeEvaluate(item, x, y) {
    try { return item.node.evaluate({ x, y }); } catch { return null; }
  }

  // Estimate the visible extent of bounded shapes. The scan expands when a shape
  // touches the edge, so shapes larger than the initial window can still be found.
  function estimateAutoBounds(parsed) {
    if (!parsed.length) return { xmin: -10, xmax: 10, ymin: -10, ymax: 10 };
    let extent = null;
    const scanSize = 260;
    let foundAnything = false;
    for (const item of parsed) {
      let range = 10;
      let itemExtent = null;
      for (let attempt = 0; attempt < 5; attempt++) {
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        let hits = 0;
        const dx = (range * 2) / scanSize;
        const dy = (range * 2) / scanSize;
        const threshold = Math.max(dx, dy) * 1.7;
        for (let py = 0; py <= scanSize; py++) {
          const y = range - py * dy;
          for (let px = 0; px <= scanSize; px++) {
            const x = -range + px * dx;
            const value = safeEvaluate(item, x, y);
            const hit = item.kind === "inequality" ? value === true
              : typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= threshold;
            if (!hit) continue;
            hits++;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
        if (!hits) { range *= 3; continue; }
        itemExtent = { xmin: minX, xmax: maxX, ymin: minY, ymax: maxY };
        const touchesEdge = minX <= -range + dx * 2 || maxX >= range - dx * 2 || minY <= -range + dy * 2 || maxY >= range - dy * 2;
        if (!touchesEdge) break;
        range *= 3;
      }
      if (!itemExtent) continue;
      foundAnything = true;
      if (!extent) extent = { ...itemExtent };
      else {
        extent.xmin = Math.min(extent.xmin, itemExtent.xmin);
        extent.xmax = Math.max(extent.xmax, itemExtent.xmax);
        extent.ymin = Math.min(extent.ymin, itemExtent.ymin);
        extent.ymax = Math.max(extent.ymax, itemExtent.ymax);
      }
    }
    if (!foundAnything || !extent) return { xmin: -10, xmax: 10, ymin: -10, ymax: 10 };
    if (Math.abs(extent.xmax - extent.xmin) < 0.01) { extent.xmin -= 1; extent.xmax += 1; }
    if (Math.abs(extent.ymax - extent.ymin) < 0.01) { extent.ymin -= 1; extent.ymax += 1; }
    return {
      xmin: extent.xmin - AUTO_PADDING, xmax: extent.xmax + AUTO_PADDING,
      ymin: extent.ymin - AUTO_PADDING, ymax: extent.ymax + AUTO_PADDING
    };
  }

  function chooseStep(raw) {
    const power = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 1e-12))));
    const fraction = raw / power;
    return (fraction < 1.5 ? 1 : fraction < 3.5 ? 2 : fraction < 7.5 ? 5 : 10) * power;
  }
  const formatTick = n => Number(n.toPrecision(4)).toString();
  const xPixel = x => (x - bounds.xmin) / (bounds.xmax - bounds.xmin) * canvas.width;
  const yPixel = y => (bounds.ymax - y) / (bounds.ymax - bounds.ymin) * canvas.height;

  function drawGrid() {
    const w = canvas.width, h = canvas.height;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    if (!byId("showGrid").checked) return;
    const xStep = chooseStep((bounds.xmax - bounds.xmin) / 10);
    const yStep = chooseStep((bounds.ymax - bounds.ymin) / 10);
    ctx.strokeStyle = "#dedede"; ctx.lineWidth = 1; ctx.beginPath();
    for (let x = Math.ceil(bounds.xmin / xStep) * xStep; x <= bounds.xmax; x += xStep) {
      const px = xPixel(x); ctx.moveTo(px, 0); ctx.lineTo(px, h);
    }
    for (let y = Math.ceil(bounds.ymin / yStep) * yStep; y <= bounds.ymax; y += yStep) {
      const py = yPixel(y); ctx.moveTo(0, py); ctx.lineTo(w, py);
    }
    ctx.stroke();
    ctx.strokeStyle = "#111111"; ctx.lineWidth = 1.5; ctx.beginPath();
    if (bounds.xmin <= 0 && bounds.xmax >= 0) { const x = xPixel(0); ctx.moveTo(x, 0); ctx.lineTo(x, h); }
    if (bounds.ymin <= 0 && bounds.ymax >= 0) { const y = yPixel(0); ctx.moveTo(0, y); ctx.lineTo(w, y); }
    ctx.stroke();
    ctx.fillStyle = "#111111"; ctx.font = "12px system-ui"; ctx.textAlign = "center"; ctx.textBaseline = "top";
    for (let x = Math.ceil(bounds.xmin / xStep) * xStep; x <= bounds.xmax; x += xStep) {
      if (Math.abs(x) < 1e-10) continue;
      ctx.fillText(formatTick(x), xPixel(x), bounds.ymin <= 0 && bounds.ymax >= 0 ? yPixel(0) + 5 : h - 18);
    }
    ctx.textAlign = "left"; ctx.textBaseline = "middle";
    for (let y = Math.ceil(bounds.ymin / yStep) * yStep; y <= bounds.ymax; y += yStep) {
      if (Math.abs(y) < 1e-10) continue;
      ctx.fillText(formatTick(y), bounds.xmin <= 0 && bounds.xmax >= 0 ? xPixel(0) + 5 : 5, yPixel(y));
    }
  }

  function rgb(hex) {
    const v = hex.replace("#", "");
    return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
  }

  function plotOne(item) {
    const w = canvas.width, h = canvas.height;
    const dx = (bounds.xmax - bounds.xmin) / w;
    const dy = (bounds.ymax - bounds.ymin) / h;
    const pixels = new Uint8Array(w * h);
    const image = new ImageData(w, h);
    const data = image.data;
    const threshold = Math.max(dx, dy) * 1.15;
    const fillColor = rgb(item.fill || item.color);
    const lineColor = rgb(item.outline || item.color);

    for (let py = 0; py < h; py++) {
      const y = bounds.ymax - (py + 0.5) * dy;
      for (let px = 0; px < w; px++) {
        const x = bounds.xmin + (px + 0.5) * dx;
        const value = safeEvaluate(item, x, y);
        const hit = item.kind === "zero"
          ? typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= threshold
          : value === true;
        if (hit) pixels[py * w + px] = 1;
      }
    }

    for (let py = 0; py < h; py++) {
      for (let px = 0; px < w; px++) {
        const index = py * w + px;
        if (!pixels[index]) continue;
        let isEdge = false;
        if (item.kind === "inequality" && item.outline) {
          isEdge = px === 0 || py === 0 || px === w - 1 || py === h - 1 ||
            !pixels[index - 1] || !pixels[index + 1] || !pixels[index - w] || !pixels[index + w];
        }
        const color = isEdge ? lineColor : fillColor;
        const p = index * 4;
        data[p] = color[0]; data[p + 1] = color[1]; data[p + 2] = color[2]; data[p + 3] = 255;
      }
    }

    // Composite a transparent layer; unlike putImageData on the main canvas,
    // this leaves earlier expressions and the grid intact.
    const layer = document.createElement("canvas");
    layer.width = w; layer.height = h;
    layer.getContext("2d").putImageData(image, 0, 0);
    ctx.drawImage(layer, 0, 0);
  }

  function graph() {
    try {
      const lines = getLines().map(s => s.trim()).filter(Boolean);
      const parsed = lines.map((source, index) => parseRelation(source, index));
      if (autoFitEnabled && parsed.length) writeBounds(estimateAutoBounds(parsed));
      else bounds = readBoundsFromInputs();
      drawGrid();
      parsed.forEach(plotOne);
      status.className = "";
      status.textContent = parsed.length
        ? `Showing ${parsed.length} expression${parsed.length === 1 ? "" : "s"}. Bounds include 10 units of padding.`
        : "Add an expression to begin graphing.";
    } catch (error) {
      status.className = "error";
      status.textContent = error.message || "Could not graph those expressions.";
    }
  }

  function scheduleGraph() {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(graph, 140);
  }

  function zoom(factor, anchorX = (bounds.xmin + bounds.xmax) / 2, anchorY = (bounds.ymin + bounds.ymax) / 2) {
    autoFitEnabled = false;
    const xSpan = (bounds.xmax - bounds.xmin) / factor;
    const ySpan = (bounds.ymax - bounds.ymin) / factor;
    const rx = (anchorX - bounds.xmin) / (bounds.xmax - bounds.xmin);
    const ry = (bounds.ymax - anchorY) / (bounds.ymax - bounds.ymin);
    const xmin = anchorX - xSpan * rx;
    const ymax = anchorY + ySpan * ry;
    writeBounds({ xmin, xmax: xmin + xSpan, ymin: ymax - ySpan, ymax });
    graph();
  }

  input.addEventListener("input", () => {
    syncColorControls();
    autoFitEnabled = true;
    scheduleGraph();
  });

  byId("addExpression").addEventListener("click", () => {
    const current = input.value;
    input.value = current + (current && !current.endsWith("\n") ? "\n" : "") + "";
    const lines = getLines();
    lines.push("");
    input.value = lines.join("\n");
    syncColorControls();
    autoFitEnabled = true;
    input.focus();
    const end = input.value.length;
    input.setSelectionRange(end, end);
  });

  byId("autoFit").addEventListener("click", () => { autoFitEnabled = true; graph(); });
  byId("zoomIn").addEventListener("click", () => zoom(1.35));
  byId("zoomOut").addEventListener("click", () => zoom(1 / 1.35));

  boundInputs.forEach(id => {
    byId(id).addEventListener("input", () => { autoFitEnabled = false; scheduleGraph(); });
    byId(id).addEventListener("change", () => { autoFitEnabled = false; scheduleGraph(); });
  });
  byId("showGrid").addEventListener("change", scheduleGraph);

  canvas.addEventListener("wheel", event => {
    event.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const px = (event.clientX - rect.left) / rect.width;
    const py = (event.clientY - rect.top) / rect.height;
    const anchorX = bounds.xmin + px * (bounds.xmax - bounds.xmin);
    const anchorY = bounds.ymax - py * (bounds.ymax - bounds.ymin);
    zoom(event.deltaY < 0 ? 1.15 : 1 / 1.15, anchorX, anchorY);
  }, { passive: false });

  canvas.addEventListener("mousemove", event => {
    const rect = canvas.getBoundingClientRect();
    const px = (event.clientX - rect.left) / rect.width;
    const py = (event.clientY - rect.top) / rect.height;
    const x = bounds.xmin + px * (bounds.xmax - bounds.xmin);
    const y = bounds.ymax - py * (bounds.ymax - bounds.ymin);
    readout.textContent = `x: ${x.toFixed(3)}, y: ${y.toFixed(3)}`;
  });

  syncColorControls();
  graph();
})();
