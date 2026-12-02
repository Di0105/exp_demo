(() => {
  "use strict";

  const data = window.OCEAN_ATLAS_DATA;
  const plotly = window.Plotly;
  const byId = (id) => document.getElementById(id);
  const graph = byId("chart");
  const error = byId("chart-error");
  function showError(reason) {
    console.error(reason);
    graph.hidden = true;
    error.hidden = false;
  }
  if (!data || !plotly) {
    showError("Missing atlas data or Plotly bundle");
    return;
  }

  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const state = { site: data.sites[0].id, metric: data.metrics[0].id, period: "annual", year: null };
  const visibility = [true, true, true];
  const styles = getComputedStyle(document.documentElement);
  const color = (name) => styles.getPropertyValue(`--${name}`).trim();
  const yearSelect = byId("year-select");
  const stationSelect = byId("station-select");
  const back = byId("back-to-overview");
  const periods = Array.from(document.querySelectorAll("[data-period]"));
  const legend = Array.from(document.querySelectorAll("[data-series]"));
  const stationButtons = new Map();
  const metricButtons = new Map();
  const formatCoordinate = (site) => `${site.lat}\u00b0N, ${site.lon}\u00b0E`;
  const yearsLabel = `${data.years[0]}\u2013${data.years.at(-1)}`;
  const signedTicks = new Intl.NumberFormat("en-US", { useGrouping: false, maximumFractionDigits: 4,
    signDisplay: "exceptZero" });

  function pressed(element, selected) {
    element.setAttribute("aria-pressed", String(selected));
  }

  function change(patch) {
    Object.assign(state, patch);
    requestRender();
  }

  for (const site of data.sites) {
    const option = new Option(site.name, site.id);
    stationSelect.add(option);
    const button = document.createElement("button");
    button.type = "button";
    const label = document.createElement("span");
    label.textContent = site.name;
    const coords = document.createElement("span");
    coords.className = "coordinates";
    coords.textContent = formatCoordinate(site);
    button.append(label, coords);
    button.addEventListener("click", () => change({ site: site.id }));
    byId("stations").append(button);
    stationButtons.set(site.id, button);
  }

  for (const metric of data.metrics) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = metric.label;
    button.title = metric.description;
    button.addEventListener("click", () => change({ metric: metric.id }));
    byId("metrics").append(button);
    metricButtons.set(metric.id, button);
  }

  for (const year of data.years) yearSelect.add(new Option(String(year), String(year)));
  stationSelect.addEventListener("change", () => change({ site: stationSelect.value }));
  yearSelect.addEventListener("change", () => change({ year: Number(yearSelect.value) || null }));
  back.addEventListener("click", () => {
    change({ year: null });
    yearSelect.focus();
  });
  for (const button of periods) {
    button.addEventListener("click", () => change({ period: button.dataset.period, year: null }));
  }
  for (const button of legend) {
    button.addEventListener("click", () => {
      const series = Number(button.dataset.series);
      visibility[series] = !visibility[series];
      requestRender();
    });
  }
  byId("domain").textContent = `\u00b1${data.halfWidth}\u00b0 station boxes`;

  function seriesFor() {
    const monthly = state.period === "annual" && state.year !== null;
    const scale = monthly ? "monthly" : "overview";
    const dataset = data.datasets[monthly ? "monthly" : state.period];
    const site = data.sites.find((item) => item.id === state.site);
    const metric = data.metrics.find((item) => item.id === state.metric);
    const ocean = dataset.ocean[site.id][metric.id];
    const start = monthly ? data.years.indexOf(state.year) * months.length : 0;
    const steps = monthly ? months : data.years;
    const period = monthly ? `Monthly / ${state.year}` : `${dataset.title}, ${yearsLabel}`;
    const rows = steps.map((step, index) => {
      const value = ocean.values[start + index];
      const baseline = monthly ? ocean.baseline[index] : ocean.baseline;
      const [oni, pdo] = dataset.indices[start + index];
      return { label: String(step), value, baseline, anomaly: value - baseline, oni, pdo };
    });
    return { monthly, scale, site, metric, period, steps, rows };
  }

  function updateControls(view) {
    stationSelect.value = state.site;
    yearSelect.value = state.year ?? "";
    byId("year-controls").hidden = state.period !== "annual";
    back.hidden = !view.monthly;
    byId("site-coordinates").textContent = formatCoordinate(view.site);
    byId("site-name").textContent = view.site.name;
    byId("view-period").textContent = view.period;
    byId("metric-heading").textContent = `${view.metric.label} | ${view.metric.description}`;
    byId("ocean-axis").textContent = `Anomaly (${view.metric.unit})`;
    graph.classList.toggle("annual-overview", state.period === "annual" && !view.monthly);
    for (const [site, button] of stationButtons) pressed(button, site === state.site);
    for (const [metric, button] of metricButtons) pressed(button, metric === state.metric);
    for (const button of periods) pressed(button, button.dataset.period === state.period);
    legend.forEach((button, index) => pressed(button, visibility[index]));
  }

  function showValues({ rows, monthly, metric }) {
    const headings = [monthly ? "Month" : "Year", `Value (${metric.unit})`, `Climatology (${metric.unit})`,
      `Anomaly (${metric.unit})`, "ONI (\u00b0C)", "PDO"];
    const headingRow = document.createElement("tr");
    for (const name of headings) {
      const heading = document.createElement("th");
      heading.textContent = name;
      heading.scope = "col";
      headingRow.append(heading);
    }
    const body = document.createDocumentFragment();
    for (const row of rows) {
      const tr = document.createElement("tr");
      const label = document.createElement("th");
      label.scope = "row";
      label.textContent = row.label;
      tr.append(label);
      for (const value of [row.value, row.baseline, row.anomaly, row.oni, row.pdo]) {
        const cell = document.createElement("td");
        cell.textContent = value.toFixed(2);
        tr.append(cell);
      }
      body.append(tr);
    }
    byId("values-head").replaceChildren(headingRow);
    byId("values-body").replaceChildren(body);
  }

  function traces({ metric, monthly, steps, rows }) {
    const climate = monthly ? "Calendar-month climatology" : "Period climatology";
    const ocean = {
      type: "bar", x: steps, y: rows.map((row) => row.anomaly), yaxis: "y2", width: 0.63,
      customdata: rows.map((row) => [row.value, row.baseline]), visible: visibility[0],
      marker: { color: color("bar") }, name: "Ocean anomaly",
      hovertemplate: `Anomaly: %{y:+.2f} ${metric.unit}<br>Value: %{customdata[0]:.2f} ${metric.unit}`
        + `<br>${climate}: %{customdata[1]:.2f} ${metric.unit}<extra></extra>`,
    };
    const lines = [["oni", "ONI", " \u00b0C"], ["pdo", "PDO", ""]].map(([key, name, unit], index) => ({
      type: "scatter", mode: "lines", x: steps, y: rows.map((row) => row[key]), zorder: 2,
      name, visible: visibility[index + 1], line: { color: color(key), width: 2.4 },
      hovertemplate: `${name}: %{y:.2f}${unit}<extra></extra>`,
    }));
    return [ocean, ...lines];
  }

  function layout({ metric, monthly, scale, steps, rows }) {
    const compact = graph.clientWidth < 570;
    const oceanTicks = metric.ticks[scale];
    const indexTicks = data.indexTicks[scale];
    const baselines = rows[0].baseline.toFixed(2);
    const oceanLabels = oceanTicks.map((tick) => {
      if (Math.abs(tick) > 1e-8) return signedTicks.format(tick).replace("-", "\u2212");
      return monthly ? "0" : `0<br>(${baselines} ${metric.unit})`;
    });
    const axis = { fixedrange: true, showline: true, linecolor: color("ink"), linewidth: 1.2,
      ticks: "outside", ticklen: 4, tickwidth: 1.1, tickcolor: color("ink"), zeroline: false };
    const tickvals = monthly ? steps : [1996, 2000, 2005, 2010, 2015, 2020, 2025];
    const visibleTicks = compact && !monthly ? tickvals.filter((_, index) => index % 2 === 0) : tickvals;
    return {
      autosize: true, paper_bgcolor: color("paper"), plot_bgcolor: color("paper"),
      font: { family: "Trebuchet MS, Noto Sans, sans-serif", color: color("ink"), size: compact ? 11 : 13 },
      margin: { l: compact ? 34 : 51, r: monthly ? 39 : compact ? 90 : 106, t: 12, b: compact && monthly ? 46 : 36 },
      hovermode: "x unified", hoverdistance: 28, clickmode: "event", dragmode: false, showlegend: false,
      hoverlabel: { bgcolor: "#fff", bordercolor: color("edge"), font: { color: color("ink"), size: 13 } },
      xaxis: { ...axis, type: monthly ? "category" : "linear", categoryorder: "array", categoryarray: months,
        range: monthly ? [-0.6, months.length - 0.4] : [steps[0] - 0.6, steps.at(-1) + 0.6], tickvals: visibleTicks,
        ticktext: visibleTicks.map(String), tickangle: compact && monthly ? -55 : 0,
        hoverformat: monthly ? "" : "d", showgrid: false },
      yaxis: { ...axis, range: [indexTicks[0], indexTicks.at(-1)], tickvals: indexTicks,
        showgrid: true, gridcolor: color("edge"), gridwidth: 0.6 },
      yaxis2: { ...axis, range: [oceanTicks[0], oceanTicks.at(-1)], tickvals: oceanTicks,
        ticktext: oceanLabels, overlaying: "y", side: "right", showgrid: false },
      shapes: [{ type: "line", xref: "paper", yref: "y", x0: 0, x1: 1, y0: 0, y1: 0,
        layer: "below", line: { color: color("ink"), width: 1.1 } }],
    };
  }

  const config = { displayModeBar: false, displaylogo: false, responsive: true };
  let plotted = false;
  let rendering = false;
  let pending = false;

  async function requestRender() {
    pending = true;
    if (rendering) return;
    rendering = true;
    try {
      while (pending) {
        pending = false;
        const view = seriesFor();
        updateControls(view);
        showValues(view);
        if (plotted) {
          await plotly.react(graph, traces(view), layout(view), config);
        } else {
          await plotly.newPlot(graph, traces(view), layout(view), config);
          graph.on("plotly_click", ({ points }) => {
            const year = Number(points[0]?.x);
            if (state.period === "annual" && state.year === null && data.years.includes(year)) {
              change({ year });
            }
          });
          plotted = true;
        }
      }
    } catch (reason) {
      showError(reason);
    } finally {
      rendering = false;
    }
  }

  let compact = graph.clientWidth < 570;
  new ResizeObserver(() => {
    const next = graph.clientWidth < 570;
    if (compact !== next) {
      compact = next;
      requestRender();
    }
  }).observe(graph);
  requestRender();
})();