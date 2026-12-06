
(() => {
  const canvas = document.getElementById("graph");
  const ctx = canvas.getContext("2d", { alpha: false });

  const input = document.getElementById("expressions");
  const status = document.getElementById("status");
  const colorList = document.getElementById("colorList");
  const countLabel = document.getElementById("expressionCount");
  const readout = document.getElementById("coordinateReadout");

  const DEFAULT_COLOR = "#111111";

  let colors = [];
  let bounds = {
    xmin: -10,
    xmax: 10,
    ymin: -10,
    ymax: 10
  };

  let renderTimer = null;

  function getLines() {
    return input.value.split(/\r?\n/);
  }

  function syncColorControls() {
    const lines = getLines();

    while (colors.length < lines.length) {
      colors.push(DEFAULT_COLOR);
    }

    colors.length = lines.length;

    colorList.replaceChildren();

    const activeLines = lines
      .map((text, index) => ({
        text: text.trim(),
        index
      }))
      .filter(item => item.text);

    countLabel.textContent =
      `${activeLines.length} expression${activeLines.length === 1 ? "" : "s"}`;

    activeLines.forEach(({ text, index }) => {
      const row = document.createElement("div");
      row.className = "color-row";

      const picker = document.createElement("input");
      picker.type = "color";
      picker.value = colors[index];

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
      remove.title = "Remove expression";

      remove.addEventListener("click", () => {
        const next = getLines();
        next.splice(index, 1);

        input.value = next.join("\n");
        colors.splice(index, 1);

        syncColorControls();
        graph();
      });

      row.append(picker, label, remove);
      colorList.append(row);
    });
  }

  function getBounds() {
    const b = {
      xmin: Number(document.getElementById("xmin").value),
      xmax: Number(document.getElementById("xmax").value),
      ymin: Number(document.getElementById("ymin").value),
      ymax: Number(document.getElementById("ymax").value)
    };

    if (
      !Object.values(b).every(Number.isFinite) ||
      b.xmin >= b.xmax ||
      b.ymin >= b.ymax
    ) {
      throw new Error("Invalid graph boundaries.");
    }

    return b;
  }

  function parseRelation(source) {
    const match = source.match(
      /^(.*?)(<=|>=|<|>|==|=)(.*)$/
    );

    if (!match) {
      return {
        kind: "zero",
        node: math.compile(source)
      };
    }

    const left = match[1].trim();
    const operator = match[2];
    const right = match[3].trim();

    if (!left || !right) {
      throw new Error("Incomplete expression.");
    }

    if (operator === "=" || operator === "==") {
      return {
        kind: "zero",
        node: math.compile(`(${left}) - (${right})`)
      };
    }

    return {
      kind: "inequality",
      node: math.compile(source)
    };
  }

  function chooseStep(raw) {
    const power = Math.pow(
      10,
      Math.floor(Math.log10(Math.max(raw, 1e-12)))
    );

    const fraction = raw / power;

    return (
      fraction < 1.5 ? 1 :
      fraction < 3.5 ? 2 :
      fraction < 7.5 ? 5 : 10
    ) * power;
  }

  function formatTick(n) {
    return Number(n.toPrecision(4)).toString();
  }

  function drawGrid() {
    const w = canvas.width;
    const h = canvas.height;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);

    if (!document.getElementById("showGrid").checked) {
      return;
    }

    const xStep = chooseStep(
      (bounds.xmax - bounds.xmin) / 10
    );

    const yStep = chooseStep(
      (bounds.ymax - bounds.ymin) / 10
    );

    const xPixel = x =>
      (x - bounds.xmin) /
      (bounds.xmax - bounds.xmin) * w;

    const yPixel = y =>
      (bounds.ymax - y) /
      (bounds.ymax - bounds.ymin) * h;

    // Grid lines
    ctx.strokeStyle = "#dedede";
    ctx.lineWidth = 1;
    ctx.beginPath();

    for (
      let x = Math.ceil(bounds.xmin / xStep) * xStep;
      x <= bounds.xmax;
      x += xStep
    ) {
      const px = xPixel(x);
      ctx.moveTo(px, 0);
      ctx.lineTo(px, h);
    }

    for (
      let y = Math.ceil(bounds.ymin / yStep) * yStep;
      y <= bounds.ymax;
      y += yStep
    ) {
      const py = yPixel(y);
      ctx.moveTo(0, py);
      ctx.lineTo(w, py);
    }

    ctx.stroke();

    // Black axes
    ctx.strokeStyle = "#111111";
    ctx.lineWidth = 1.5;
    ctx.beginPath();

    if (bounds.xmin <= 0 && bounds.xmax >= 0) {
      const x = xPixel(0);
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }

    if (bounds.ymin <= 0 && bounds.ymax >= 0) {
      const y = yPixel(0);
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }

    ctx.stroke();

    // Axis numbers
    ctx.fillStyle = "#111111";
    ctx.font = "12px system-ui";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";

    for (
      let x = Math.ceil(bounds.xmin / xStep) * xStep;
      x <= bounds.xmax;
      x += xStep
    ) {
      if (Math.abs(x) < 1e-10) continue;

      ctx.fillText(
        formatTick(x),
        xPixel(x),
        bounds.ymin <= 0 && bounds.ymax >= 0
          ? yPixel(0) + 5
          : h - 18
      );
    }

    ctx.textAlign = "left";
    ctx.textBaseline = "middle";

    for (
      let y = Math.ceil(bounds.ymin / yStep) * yStep;
      y <= bounds.ymax;
      y += yStep
    ) {
      if (Math.abs(y) < 1e-10) continue;

      ctx.fillText(
        formatTick(y),
        bounds.xmin <= 0 && bounds.xmax >= 0
          ? xPixel(0) + 5
          : 5,
        yPixel(y)
      );
    }
  }

  function hexToRgb(hex) {
    const value = hex.replace("#", "");

    return [
      parseInt(value.slice(0, 2), 16),
      parseInt(value.slice(2, 4), 16),
      parseInt(value.slice(4, 6), 16)
    ];
  }

  function plotOne(item) {
    const [r, g, b] = hexToRgb(item.color);

    const w = canvas.width;
    const h = canvas.height;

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

        scope.x = x;
        scope.y = y;

        let value;

        try {
          value = item.node.evaluate(scope);
        } catch {
          continue;
        }

        const visible = item.kind === "zero"
          ? typeof value === "number" &&
            Number.isFinite(value) &&
            Math.abs(value) <= threshold
          : value === true;

        if (!visible) continue;

        const p = (py * w + px) * 4;

        data[p] = r;
        data[p + 1] = g;
        data[p + 2] = b;
        data[p + 3] = item.kind === "zero" ? 255 : 75;
      }
    }

    ctx.putImageData(image, 0, 0);
  }

  function graph() {
    try {
      bounds = getBounds();

      const lines = getLines()
        .map(s => s.trim())
        .filter(Boolean);

      const parsed = lines.map((source, index) => ({
        source,
        color: colors[index] || DEFAULT_COLOR,
        ...parseRelation(source)
      }));

      drawGrid();

      parsed.forEach(plotOne);

      status.className = "";

      status.textContent = parsed.length
        ? `Showing ${parsed.length} expression${parsed.length === 1 ? "" : "s"}.`
        : "Add an expression to begin graphing.";

    } catch (error) {
      status.className = "error";
      status.textContent =
        error.message || "Could not graph expressions.";
    }
  }

  function scheduleGraph() {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(graph, 180);
  }

  // Live expression editing
  input.addEventListener("input", () => {
    syncColorControls();
    scheduleGraph();
  });

  // Add expression
  document.getElementById("addExpression")
    .addEventListener("click", () => {
      const lines = getLines();
      lines.push("");

      input.value = lines.join("\n");

      syncColorControls();
      input.focus();

      const end = input.value.length;
      input.setSelectionRange(end, end);
    });

  // Make all expressions black
  document.getElementById("sameColor")
    .addEventListener("click", () => {
      colors = colors.map(() => DEFAULT_COLOR);

      syncColorControls();
      graph();
    });

  // Update graph boundaries
  ["xmin", "xmax", "ymin", "ymax", "showGrid"]
    .forEach(id => {
      document.getElementById(id)
        .addEventListener("input", scheduleGraph);
    });

  // Mouse coordinates
  canvas.addEventListener("mousemove", event => {
    const rect = canvas.getBoundingClientRect();

    const px = (event.clientX - rect.left) / rect.width;
    const py = (event.clientY - rect.top) / rect.height;

    const x = bounds.xmin +
      px * (bounds.xmax - bounds.xmin);

    const y = bounds.ymax -
      py * (bounds.ymax - bounds.ymin);

    readout.textContent =
      `x: ${x.toFixed(3)}, y: ${y.toFixed(3)}`;
  });

  syncColorControls();
  graph();
})();
