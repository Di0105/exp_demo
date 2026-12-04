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
  const slaMetric = data.metrics.find((metric) => metric.id === "sla_cm");
  const state = { site: data.sites[0].id, metric: data.metrics[0].id, period: "annual", year: null, compare: false };
  let lastOceanMetric = state.metric;
  const visibility = [true, true, true];
  const styles = getComputedStyle(document.documentElement);
  const color = (name) => styles.getPropertyValue(`--${name}`).trim();
  const yearSelect = byId("year-select");
  const stationSelect = byId("station-select");
  const back = byId("back-to-overview");
  const compareButton = byId("compare-sla");
  const plotSection = graph.closest(".plot-section");
  const periods = Array.from(document.querySelectorAll("[data-period]"));
  const legend = Array.from(document.querySelectorAll("[data-series]"));
  const stationButtons = new Map();
  const metricButtons = new Map();
  const formatCoordinate = (site) => `${site.lat}\u00b0N, ${site.lon}\u00b0E`;
  const yearsLabel = `${data.years[0]}\u2013${data.years.at(-1)}`;
  const signedTicks = new Intl.NumberFormat("en-US", { useGrouping: false, maximumFractionDigits: 4,
    signDisplay: "exceptZero" });
  // Guard against JavaScript coercing JSON null to 0 in arithmetic (e.g., 1996-2002 SLA).
  const isFiniteNum = (value) => value !== null && value !== undefined && Number.isFinite(value);
  const cleanZero = (value) => (Math.abs(value) < 1e-10 ? 0 : value);
  const formatTableNum = (value) => (isFiniteNum(value) ? cleanZero(value).toFixed(2) : "\u2014");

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
    button.addEventListener("click", () => {
      if (metric === slaMetric) change({ metric: metric.id, compare: false });
      else {
        lastOceanMetric = metric.id;
        change({ metric: metric.id });
      }
    });
    byId("metrics").append(button);
    metricButtons.set(metric.id, button);
  }

  for (const year of data.years) yearSelect.add(new Option(String(year), String(year)));
  stationSelect.addEventListener("change", () => change({ site: stationSelect.value }));
  yearSelect.addEventListener("change", () => change({ year: Number(yearSelect.value) || null }));
  compareButton.addEventListener("click", () => change({
    compare: !state.compare,
    metric: state.metric === slaMetric.id ? lastOceanMetric : state.metric,
    year: !state.compare && state.year !== null && state.year < slaMetric.startYear ? null : state.year,
  }));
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
    const compare = state.compare;
    const series = dataset.ocean[site.id];
    const ocean = series[metric.id];
    const sla = series[slaMetric.id];
    const first = compare ? data.years.indexOf(slaMetric.startYear) : 0;
    const start = monthly ? data.years.indexOf(state.year) * months.length : first;
    const steps = monthly ? months : data.years.slice(first);
    const refPeriod = compare ? slaMetric.refPeriod : metric.refPeriod;
    const baselines = compare ? ocean.comparisonBaseline : ocean.baseline;
    const period = monthly
      ? `Monthly / ${state.year} (${metric === slaMetric && state.year < slaMetric.startYear
        ? "No SLA data" : `${refPeriod} calendar-month baseline`})`
      : compare ? `${dataset.title}, ${refPeriod}` : metric.startYear
        ? `${dataset.title}, ${yearsLabel} (${metric.label} available ${refPeriod})`
        : `${dataset.title}, ${yearsLabel}`;
    const rows = steps.map((step, index) => {
      const value = ocean.values[start + index];
      const baseline = monthly ? baselines[index] : baselines;
      const [oni, pdo] = dataset.indices[start + index];
      const anomaly = isFiniteNum(value) && isFiniteNum(baseline) ? value - baseline : null;
      const slaAnomaly = compare ? sla.values[start + index] - (monthly ? sla.baseline[index] : sla.baseline) : null;
      return { label: String(step), value: isFiniteNum(value) ? value : null, baseline, anomaly, oni, pdo, slaAnomaly };
    });
    return { compare, monthly, scale, site, metric, period, refPeriod, steps, rows };
  }

  function updateControls(view) {
    stationSelect.value = state.site;
    yearSelect.value = state.year ?? "";
    for (const option of yearSelect.options) {
      option.disabled = view.compare && option.value !== "" && Number(option.value) < slaMetric.startYear;
    }
    pressed(compareButton, view.compare);
    byId("year-controls").hidden = state.period !== "annual";
    back.hidden = !view.monthly;
    byId("site-coordinates").textContent = formatCoordinate(view.site);
    byId("site-name").textContent = view.site.name;
    byId("view-period").textContent = view.period;
    byId("metric-heading").textContent = view.compare ? `SLA vs. ${view.metric.label}` : `${view.metric.label} | ${view.metric.description}`;
    byId("left-axis").textContent = view.compare ? "CMEMS SLA (cm)" : "Climate indices";
    byId("ocean-axis").textContent = `${view.compare ? `${view.metric.label} anomaly` : "Anomaly"} (${view.metric.unit})`;
    plotSection.classList.toggle("comparing", view.compare);
    legend[0].parentElement.hidden = view.compare;
    graph.classList.toggle("annual-overview", state.period === "annual" && !view.monthly);
    for (const [site, button] of stationButtons) pressed(button, site === state.site);
    for (const [metric, button] of metricButtons) pressed(button, metric === state.metric);
    for (const button of periods) pressed(button, button.dataset.period === state.period);
    legend.forEach((button, index) => pressed(button, visibility[index]));
  }

  function showValues({ rows, monthly, metric, refPeriod, compare }) {
    const headings = [monthly ? "Month" : "Year", `Value (${metric.unit})`,
      `Climatology ${refPeriod} (${metric.unit})`, `Anomaly (${metric.unit})`,
      ...(compare ? ["SLA (cm)"] : ["ONI (\u00b0C)", "PDO"])];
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
      for (const value of [row.value, row.baseline, row.anomaly, ...(compare ? [row.slaAnomaly] : [row.oni, row.pdo])]) {
        const cell = document.createElement("td");
        cell.textContent = formatTableNum(value);
        tr.append(cell);
      }
      body.append(tr);
    }
    byId("values-head").replaceChildren(headingRow);
    byId("values-body").replaceChildren(body);
  }

  function traces({ metric, monthly, refPeriod, steps, rows, compare }) {
    const climate = monthly ? `Calendar-month climatology (${refPeriod})` : `Period climatology (${refPeriod})`;
    if (compare) return [
      { type: "bar", x: steps, y: rows.map((row) => row.slaAnomaly), width: 0.63,
        marker: { color: color("sla") }, name: "SLA",
        hovertemplate: "SLA: %{y:+.2f} cm<extra></extra>" },
      { type: "scatter", mode: "lines+markers", x: steps, y: rows.map((row) => row.anomaly), yaxis: "y2",
        name: metric.label, line: { color: color("comparison"), width: 2.5 }, marker: { size: 5 },
        customdata: rows.map((row) => [row.value, row.baseline]),
        hovertemplate: `${metric.label} anomaly: %{y:+.2f} ${metric.unit}<br>Value: %{customdata[0]:.2f} ${metric.unit}`
          + `<br>${climate}: %{customdata[1]:.2f} ${metric.unit}<extra></extra>` },
    ];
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

  function layout({ metric, monthly, scale, steps, rows, compare }) {
    const compact = graph.clientWidth < 570;
    const oceanTicks = compare ? data.comparisonTicks[metric.id][scale] : metric.ticks[scale];
    const leftTicks = compare ? slaMetric.ticks[scale] : data.indexTicks[scale];
    const baselines = isFiniteNum(rows[0].baseline) ? cleanZero(rows[0].baseline).toFixed(2) : "0.00";
    const oceanLabels = oceanTicks.map((tick) => {
      if (Math.abs(tick) > 1e-8) return signedTicks.format(tick).replace("-", "\u2212");
      return monthly ? "0" : `0<br>(${baselines} ${metric.unit})`;
    });
    const axis = { fixedrange: true, showline: true, linecolor: color("ink"), linewidth: 1.2,
      ticks: "outside", ticklen: 4, tickwidth: 1.1, tickcolor: color("ink"), zeroline: false };
    const tickvals = monthly ? steps : compare ? [steps[0], 2005, 2010, 2015, 2020, steps.at(-1)]
      : [1996, 2000, 2005, 2010, 2015, 2020, 2025];
    const visibleTicks = compact && !monthly ? tickvals.filter((_, index) =>
      compare ? index === 0 || index === 2 || index === 3 || index === 5 : index % 2 === 0) : tickvals;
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
      yaxis: { ...axis, range: [leftTicks[0], leftTicks.at(-1)], tickvals: leftTicks,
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