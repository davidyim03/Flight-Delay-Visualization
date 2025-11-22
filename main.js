const airlineContainer = document.getElementById("airline-select");  // now a div with checkboxes
const originSelect = document.getElementById("origin-select");

//  Global state 
let flightsSample = [];
let airportsMeta = [];
let usMapData = null;
let globalColorDomain = null;
let delayRange = { min: null, max: null };

//  Data loading and initialization 
Promise.all([
  d3.csv("data/flight_data_sample_1M.csv", d => ({
    carrier: d.op_unique_carrier,
    origin: d.origin,
    dest: d.dest,
    arrDelay: d.arr_delay === "" ? NaN : +d.arr_delay,
    arrDelayed15: d.arr_delayed_15 === "" ? 0 : +d.arr_delayed_15,
    cancelled: d.cancelled === "" ? 0 : +d.cancelled,
    diverted: d.diverted === "" ? 0 : +d.diverted
  })),
  d3.csv("data/us-airports.csv", d => ({
    airport: d.iata_code,
    lat: +d.latitude_deg,
    lon: +d.longitude_deg,
  })),
  d3.json("data/states.json")
]).then(([flights, airports, usStates]) => {
  // Basic preprocessing and global stats
  flightsSample = flights.filter(d => d.carrier !== "G4");
  airportsMeta = airports;
  usMapData = usStates;

  const allDelays = flightsSample
    .map(d => d.arrDelay)
    .filter(v => !isNaN(v));

  const sortedDelays = allDelays.slice().sort(d3.ascending);
  const q5 = d3.quantileSorted(sortedDelays, 0.05);
  const q95 = d3.quantileSorted(sortedDelays, 0.95);
  globalColorDomain = [q5, q95];

  const globalMinDelay = Math.floor(d3.min(allDelays));
  const globalMaxDelay = Math.ceil(d3.max(allDelays));

  initSelectionBar();
  initDelaySlider(globalMinDelay, globalMaxDelay);
  updateView();
}).catch(err => {
  console.error("Error loading data:", err);
});

// Helpers for airline checkbox selection (up to 2)
function getSelectedAirlines() {
  return Array.from(
    airlineContainer.querySelectorAll('input[type="checkbox"]:checked')
  ).map(cb => cb.value);
}

// UI initialization (checkboxes + origin dropdown + slider)
function initSelectionBar() {
  // Airline checkboxes
  const carriers = Array.from(new Set(flightsSample.map(d => d.carrier))).sort();
  airlineContainer.innerHTML = "";  // clear any existing content

  carriers.forEach(c => {
    const wrapper = document.createElement("label");
    wrapper.style.display = "inline-flex";
    wrapper.style.alignItems = "center";
    wrapper.style.marginRight = "8px";
    wrapper.style.fontSize = "12px";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = c;
    checkbox.style.marginRight = "4px";

    // Enforce max 2 selected and trigger updates
    checkbox.addEventListener("change", () => {
      const selected = getSelectedAirlines();
      if (selected.length > 2) {
        // revert this one
        checkbox.checked = false;
        return;
      }
      updateView();
    });

    const span = document.createElement("span");
    span.textContent = c;

    wrapper.appendChild(checkbox);
    wrapper.appendChild(span);
    airlineContainer.appendChild(wrapper);
  });

  // Origin dropdown
  const origins = Array.from(new Set(flightsSample.map(d => d.origin))).sort();
  origins.forEach(o => {
    const opt = document.createElement("option");
    opt.value = o;
    opt.textContent = o;
    originSelect.appendChild(opt);
  });

  originSelect.addEventListener("change", updateView);
}

function initDelaySlider(globalMin, globalMax) {
  const minSlider = document.getElementById("delay-min-slider");
  const maxSlider = document.getElementById("delay-max-slider");
  const minLabel = document.getElementById("delay-min-label");
  const maxLabel = document.getElementById("delay-max-label");

  // Slider setup and initial values
  minSlider.min = globalMin;
  minSlider.max = globalMax;
  maxSlider.min = globalMin;
  maxSlider.max = globalMax;

  minSlider.step = 5;
  maxSlider.step = 5;

  minSlider.value = globalMin;
  maxSlider.value = globalMax;

  delayRange.min = globalMin;
  delayRange.max = globalMax;

  minLabel.textContent = `${globalMin} min`;
  maxLabel.textContent = `${globalMax} min`;

  function syncRange() {
    let minVal = +minSlider.value;
    let maxVal = +maxSlider.value;

    if (minVal > maxVal) {
      const tmp = minVal;
      minVal = maxVal;
      maxVal = tmp;
      minSlider.value = minVal;
      maxSlider.value = maxVal;
    }

    delayRange.min = minVal;
    delayRange.max = maxVal;

    minLabel.textContent = `${minVal} min`;
    maxLabel.textContent = `${maxVal} min`;
  }

  // Update labels while dragging
  minSlider.addEventListener("input", () => {
    syncRange();
  });
  maxSlider.addEventListener("input", () => {
    syncRange();
  });

  // Apply filter when interaction finishes
  const applyFilter = () => {
    syncRange();
    updateView();
  };

  minSlider.addEventListener("change", applyFilter);
  maxSlider.addEventListener("change", applyFilter);
}

// Filtering and coordinated update
function getFilteredFlights() {
  const selectedAirlines = getSelectedAirlines();
  const origin = originSelect.value;
  const minDelay = delayRange.min;
  const maxDelay = delayRange.max;

  return flightsSample.filter(d => {
    // If no airline selected, treat as all airlines
    if (selectedAirlines.length > 0 && !selectedAirlines.includes(d.carrier)) {
      return false;
    }
    if (origin !== "ALL" && d.origin !== origin) return false;

    if (!isNaN(d.arrDelay)) {
      if (minDelay != null && d.arrDelay < minDelay) return false;
      if (maxDelay != null && d.arrDelay > maxDelay) return false;
    }
    return true;
  });
}

function updateView() {
  const filtered = getFilteredFlights();
  updateKPI(filtered);
  drawDelayDensity(filtered);
  drawAirlineBarChart(filtered);
  drawRouteMap(filtered);
}

// summary card
function updateKPI(flights) {
  const flightsEl = document.getElementById("kpi-flights");
  const avgDelayEl = document.getElementById("kpi-avg-delay");
  const delayRateEl = document.getElementById("kpi-delay-rate");
  const cancelRateEl = document.getElementById("kpi-cancel-rate");

  if (!flights.length) {
    flightsEl.textContent = "0";
    avgDelayEl.textContent = "–";
    delayRateEl.textContent = "–";
    cancelRateEl.textContent = "–";
    return;
  }

  const n = flights.length;
  const avgDelay = d3.mean(
    flights.map(d => d.arrDelay).filter(v => !isNaN(v))
  ) || 0;

  const delayRate = d3.mean(flights, d => d.arrDelayed15) || 0;
  const cancelRate =
    d3.mean(flights, d => (d.cancelled || d.diverted ? 1 : 0)) || 0;

  flightsEl.textContent = n.toLocaleString();
  avgDelayEl.textContent = avgDelay.toFixed(1) + " min";
  delayRateEl.textContent = (delayRate * 100).toFixed(1) + "%";
  cancelRateEl.textContent = (cancelRate * 100).toFixed(1) + "%";
}

// Density Plot
function drawDelayDensity(flights) {
  const svg = d3.select("#delay-density");
  const width = +svg.attr("width");
  const height = +svg.attr("height");
  svg.selectAll("*").remove();

  const selectedAirlines = getSelectedAirlines();

  if (!flights.length) return;

  const margin = { top: 30, right: 20, bottom: 40, left: 60 };
  const innerWidth = width - margin.left - margin.right;
  const innerHeight = height - margin.top - margin.bottom;

  const g = svg.append("g")
    .attr("transform", `translate(${margin.left},${margin.top})`);

  // Case 1: 0 or 1 airline selected, then single density over all flights
  if (selectedAirlines.length <= 1) {
    const delays = flights
      .map(d => d.arrDelay)
      .filter(v => !isNaN(v));

    if (!delays.length) return;

    const x = d3.scaleLinear()
      .domain(d3.extent(delays))
      .nice()
      .range([0, innerWidth]);

    const kde = kernelDensityEstimator(kernelEpanechnikov(10), x.ticks(80));
    const density = kde(delays);

    const y = d3.scaleLinear()
      .domain([0, d3.max(density, d => d[1]) || 0])
      .nice()
      .range([innerHeight, 0]);

    g.append("g")
      .attr("transform", `translate(0,${innerHeight})`)
      .call(d3.axisBottom(x));

    g.append("g")
      .call(d3.axisLeft(y));

    const area = d3.area()
      .curve(d3.curveBasis)
      .x(d => x(d[0]))
      .y0(innerHeight)
      .y1(d => y(d[1]));

    g.append("path")
      .datum(density)
      .attr("fill", "#60a5fa")
      .attr("fill-opacity", 0.6)
      .attr("stroke", "#1d4ed8")
      .attr("stroke-width", 1.5)
      .attr("d", area);

    g.append("text")
      .attr("x", innerWidth / 2)
      .attr("y", -8)
      .attr("text-anchor", "middle")
      .style("font-size", "12px")
      .text("Arrival Delay Density (minutes)");

    g.append("text")
      .attr("x", innerWidth / 2)
      .attr("y", innerHeight + 30)
      .attr("text-anchor", "middle")
      .style("font-size", "11px")
      .text("Arrival delay (min)");

    g.append("text")
      .attr("transform", "rotate(-90)")
      .attr("x", -innerHeight / 2)
      .attr("y", -45)
      .attr("text-anchor", "middle")
      .style("font-size", "11px")
      .text("Density");

    return;
  }

  // Case 2: 2 airlines selected, then overlay two density curves
  const [a1, a2] = selectedAirlines;

  const flights1 = flights.filter(d => d.carrier === a1);
  const flights2 = flights.filter(d => d.carrier === a2);

  const delays1 = flights1.map(d => d.arrDelay).filter(v => !isNaN(v));
  const delays2 = flights2.map(d => d.arrDelay).filter(v => !isNaN(v));

  if (!delays1.length && !delays2.length) return;

  const allDelays = delays1.concat(delays2);

  const x = d3.scaleLinear()
    .domain(d3.extent(allDelays))
    .nice()
    .range([0, innerWidth]);

  const kdeBase = kernelDensityEstimator(kernelEpanechnikov(10), x.ticks(80));
  const density1 = delays1.length ? kdeBase(delays1) : [];
  const density2 = delays2.length ? kdeBase(delays2) : [];

  const maxY = d3.max([
    d3.max(density1, d => d[1]) || 0,
    d3.max(density2, d => d[1]) || 0
  ]);

  const y = d3.scaleLinear()
    .domain([0, maxY])
    .nice()
    .range([innerHeight, 0]);

  g.append("g")
    .attr("transform", `translate(0,${innerHeight})`)
    .call(d3.axisBottom(x));

  g.append("g")
    .call(d3.axisLeft(y));

  const area = d3.area()
    .curve(d3.curveBasis)
    .x(d => x(d[0]))
    .y0(innerHeight)
    .y1(d => y(d[1]));

  if (density1.length) {
    g.append("path")
      .datum(density1)
      .attr("fill", "#60a5fa")
      .attr("fill-opacity", 0.35)
      .attr("stroke", "#1d4ed8")
      .attr("stroke-width", 1.5)
      .attr("d", area);
  }

  if (density2.length) {
    g.append("path")
      .datum(density2)
      .attr("fill", "#fb923c")
      .attr("fill-opacity", 0.35)
      .attr("stroke", "#ea580c")
      .attr("stroke-width", 1.5)
      .attr("d", area);
  }

  g.append("text")
    .attr("x", innerWidth / 2)
    .attr("y", -8)
    .attr("text-anchor", "middle")
    .style("font-size", "12px")
    .text("Arrival Delay Density by Airline");

  g.append("text")
    .attr("x", innerWidth / 2)
    .attr("y", innerHeight + 30)
    .attr("text-anchor", "middle")
    .style("font-size", "11px")
    .text("Arrival delay (min)");

  g.append("text")
    .attr("transform", "rotate(-90)")
    .attr("x", -innerHeight / 2)
    .attr("y", -45)
    .attr("text-anchor", "middle")
    .style("font-size", "11px")
    .text("Density");

  const legend = g.append("g")
    .attr("transform", `translate(${innerWidth - 150}, 0)`);

  legend.append("rect")
    .attr("x", 0)
    .attr("y", 0)
    .attr("width", 10)
    .attr("height", 10)
    .attr("fill", "#60a5fa");

  legend.append("text")
    .attr("x", 16)
    .attr("y", 9)
    .style("font-size", "11px")
    .text(a1);

  legend.append("rect")
    .attr("x", 0)
    .attr("y", 16)
    .attr("width", 10)
    .attr("height", 10)
    .attr("fill", "#fb923c");

  legend.append("text")
    .attr("x", 16)
    .attr("y", 25)
    .style("font-size", "11px")
    .text(a2);
}

// Airline comparison view (bar chart, showing selected airlines)
function drawAirlineBarChart(flights) {
  const svg = d3.select("#airline-bar-chart");
  const width = +svg.attr("width");
  const height = +svg.attr("height");
  svg.selectAll("*").remove();

  if (!flights.length) return;

  const selectedAirlines = getSelectedAirlines();

  const margin = { top: 30, right: 10, bottom: 80, left: 60 };
  const innerWidth = width - margin.left - margin.right;
  const innerHeight = height - margin.top - margin.bottom;

  const statsByCarrier = Array.from(
    d3.rollup(
      flights,
      v => ({
        flights: v.length,
        avgDelay: d3.mean(
          v.map(d => d.arrDelay).filter(x => !isNaN(x))
        )
      }),
      d => d.carrier
    ),
    ([carrier, vals]) => ({ carrier, ...vals })
  )
    .filter(d => !isNaN(d.avgDelay));
  
  // If airlines are selected, only show those; otherwise show all
  const filteredStats = (selectedAirlines.length > 0)
    ? statsByCarrier.filter(d => selectedAirlines.includes(d.carrier))
    : statsByCarrier;

  filteredStats.sort((a, b) => d3.descending(a.avgDelay, b.avgDelay));

  if (!filteredStats.length) return;

  const x = d3.scaleBand()
    .domain(filteredStats.map(d => d.carrier))
    .range([0, innerWidth])
    .padding(0.2);

  let minDelay = d3.min(filteredStats, d => d.avgDelay);
  let maxDelay = d3.max(filteredStats, d => d.avgDelay);
    
  if (minDelay > 0) minDelay = 0;
  if (maxDelay < 0) maxDelay = 0;
    
  const y = d3.scaleLinear()
    .domain([minDelay-1, maxDelay])
    .nice()
    .range([innerHeight, 0]);

  const g = svg.append("g")
    .attr("transform", `translate(${margin.left},${margin.top})`);

  g.append("g")
    .attr("transform", `translate(0,${innerHeight})`)
    .call(d3.axisBottom(x))
    .selectAll("text")
    .attr("transform", "rotate(-45)")
    .style("text-anchor", "end")
    .style("font-size", "10px");

  g.append("g")
    .call(d3.axisLeft(y));

  const colorScale = d3.scaleOrdinal()
    .domain(selectedAirlines)
    .range(["#1d4ed8", "#fb923c"]);

  g.selectAll("rect")
    .data(filteredStats)
    .enter()
    .append("rect")
    .attr("x", d => x(d.carrier))
    .attr("y", d => y(d.avgDelay))
    .attr("width", x.bandwidth())
    .attr("height", d => innerHeight - y(d.avgDelay))
    .attr("fill", d => {
      if (selectedAirlines.length === 0) return "#4f46e5";
      const idx = selectedAirlines.indexOf(d.carrier);
      return idx >= 0 ? colorScale(d.carrier) : "#4f46e5";
    })
    .attr("opacity", 0.85)
    .style("cursor", "pointer")
    .on("click", (event, d) => {
      // Toggle checkbox selection with max 2
      const current = getSelectedAirlines();
      const already = current.includes(d.carrier);
      let nextSelection;

      if (already) {
        nextSelection = current.filter(c => c !== d.carrier);
      } else {
        nextSelection = current.concat(d.carrier);
        if (nextSelection.length > 2) {
          nextSelection = nextSelection.slice(1); // drop oldest
        }
      }

      // Apply to DOM
      const checkboxes = airlineContainer.querySelectorAll('input[type="checkbox"]');
      checkboxes.forEach(cb => {
        cb.checked = nextSelection.includes(cb.value);
      });

      updateView();
    })
    .append("title")
    .text(d => `${d.carrier}\nAvg delay: ${d.avgDelay.toFixed(1)} min\nFlights: ${d.flights}`);

  g.append("text")
    .attr("x", innerWidth / 2)
    .attr("y", -10)
    .attr("text-anchor", "middle")
    .style("font-size", "12px")
    .text(selectedAirlines.length > 0
      ? "Average Arrival Delay by Airline (selected)"
      : "Average Arrival Delay by Airline");

  g.append("text")
    .attr("x", innerWidth / 2)
    .attr("y", innerHeight + 45)
    .attr("text-anchor", "middle")
    .style("font-size", "11px")
    .text("Airline (carrier code)");

  g.append("text")
    .attr("transform", "rotate(-90)")
    .attr("x", -innerHeight / 2)
    .attr("y", -45)
    .attr("text-anchor", "middle")
    .style("font-size", "11px")
    .text("Average arrival delay (min)");
}

// Map view: origin overview and route details
function drawRouteMap(flights) {
  const svg = d3.select("#us-map");

  let width = svg.node().clientWidth || +svg.attr("width") || 900;
  const height = +svg.attr("height") || 450;

  svg.attr("width", width).attr("height", height);

  svg.selectAll("*").remove();

  if (!usMapData || !airportsMeta.length) return;

  const projection = d3.geoAlbersUsa()
    .translate([width / 2 - 30, height / 2.5])
    .scale(Math.min(width, height) * 1.5);

  const path = d3.geoPath().projection(projection);

  let states;
  const firstKey = Object.keys(usMapData.objects)[0];
  states = topojson.feature(usMapData, usMapData.objects[firstKey]);
  

  const g = svg.append("g");

  g.selectAll("path")
    .data(states.features)
    .enter()
    .append("path")
    .attr("d", path)
    .attr("fill", "#f3f4f6")
    .attr("stroke", "#d1d5db")
    .attr("stroke-width", 0.7);

  d3.selectAll(".map-tooltip").remove();
  const tooltip = d3.select("body")
    .append("div")
    .attr("class", "tooltip map-tooltip")
    .style("position", "absolute")
    .style("pointer-events", "none")
    .style("background", "rgba(17,24,39,0.9)")
    .style("color", "#fff")
    .style("padding", "6px 8px")
    .style("border-radius", "6px")
    .style("font-size", "12px")
    .style("opacity", 0);

  // Legend helper 
  function drawDelayLegend(colorScale, domain) {
    // Remove old legend if exists
    svg.selectAll(".delay-legend").remove();

    const legendWidth = 160;
    const legendHeight = 10;
    const paddingRight = 16;
    const paddingTop = 16;

    const x0 = width - legendWidth - paddingRight;
    const y0 = paddingTop;

    const legendGroup = svg.append("g")
      .attr("class", "delay-legend")
      .attr("transform", `translate(${x0},${y0})`);

    const steps = 5;
    const stepWidth = legendWidth / steps;

    for (let i = 0; i < steps; i++) {
      const t = i / (steps - 1); // 0 → 1
      const value = domain[0] + t * (domain[1] - domain[0]);

      legendGroup.append("rect")
        .attr("x", i * stepWidth)
        .attr("y", 0)
        .attr("width", stepWidth)
        .attr("height", legendHeight)
        .attr("fill", colorScale(value))
        .attr("stroke", "#374151")
        .attr("stroke-width", 0.3);
    }

    // min / max labels
    legendGroup.append("text")
      .attr("x", 0)
      .attr("y", legendHeight + 12)
      .attr("text-anchor", "start")
      .style("font-size", "10px")
      .text(`${Math.round(domain[0])} min`);

    legendGroup.append("text")
      .attr("x", legendWidth)
      .attr("y", legendHeight + 12)
      .attr("text-anchor", "end")
      .style("font-size", "10px")
      .text(`${Math.round(domain[1])} min`);

    legendGroup.append("text")
      .attr("x", legendWidth / 2)
      .attr("y", -6)
      .attr("text-anchor", "middle")
      .style("font-size", "11px")
      .text("Avg arrival delay (min)");
  }
  const originCode = originSelect.value;
  const airportMap = new Map(airportsMeta.map(a => [a.airport, a]));

  // Overview mode
  if (originCode === "ALL") {
    if (!flights.length) {
      svg.append("text")
        .attr("x", width / 2)
        .attr("y", height / 2)
        .attr("text-anchor", "middle")
        .style("fill", "#9ca3af")
        .style("font-size", "14px")
        .text("No flights for current filters");
      return;
    }

    const byOrigin = Array.from(
      d3.rollup(
        flights,
        v => ({
          origin: v[0].origin,
          flights: v.length,
          avgDelay: d3.mean(
            v.map(d => d.arrDelay).filter(x => !isNaN(x))
          )
        }),
        d => d.origin
      ),
      ([origin, vals]) => vals
    ).filter(d => !isNaN(d.avgDelay));

    const points = byOrigin.map(d => {
      const meta = airportMap.get(d.origin);
      if (!meta || isNaN(meta.lat) || isNaN(meta.lon)) return null;
      const proj = projection([meta.lon, meta.lat]);
      if (!proj) return null;
      const [x, y] = proj;
      return {
        origin: d.origin,
        flights: d.flights,
        avgDelay: d.avgDelay,
        x, y,
        airport_name: meta.airport_name,
        city: meta.city,
        state: meta.state
      };
    }).filter(d => d !== null);

    if (!points.length) {
      svg.append("text")
        .attr("x", width / 2)
        .attr("y", height / 2)
        .attr("text-anchor", "middle")
        .style("fill", "#9ca3af")
        .style("font-size", "14px")
        .text("No origin airports with coordinate data");
      return;
    }

    const delayExtent = globalColorDomain;
    const color = d3.scaleSequential()
      .domain(delayExtent)
      .interpolator(d3.interpolateReds);

    const r = d3.scaleSqrt()
      .domain([0, d3.max(points, d => d.flights) || 1])
      .range([3, 14]);

    g.append("g")
      .selectAll("circle.origin")
      .data(points)
      .enter()
      .append("circle")
      .attr("class", "origin")
      .attr("cx", d => d.x)
      .attr("cy", d => d.y)
      .attr("r", d => r(d.flights))
      .attr("fill", d => color(d.avgDelay))
      .attr("stroke", "#111827")
      .attr("stroke-width", 0.6)
      .attr("opacity", 0.9)
      .style("cursor", "pointer")
      .on("mouseover", (event, d) => {
        tooltip
          .style("opacity", 1)
          .html(`
            <div><strong>${d.origin}</strong></div>
            <div>${d.airport_name || ""}</div>
            <div>${d.city || ""} ${d.state || ""}</div>
            <div>Flights (filtered): ${d.flights}</div>
            <div>Avg delay: ${d.avgDelay.toFixed(1)} min</div>
          `);
      })
      .on("mousemove", event => {
        tooltip
          .style("left", (event.pageX + 10) + "px")
          .style("top", (event.pageY - 28) + "px");
      })
      .on("mouseout", () => {
        tooltip.style("opacity", 0);
      })
      .on("click", (event, d) => {
        originSelect.value = d.origin;
        originSelect.dispatchEvent(new Event("change"));
      });

    drawDelayLegend(color, delayExtent);

    svg.append("text")
      .attr("x", width / 2)
      .attr("y", height - 20)
      .attr("text-anchor", "middle")
      .style("fill", "#6b7280")
      .style("font-size", "12px")
      .text("Select an origin airport to see destination routes");
    return;
  }

  // specific origin
  if (!flights.length) return;

  const originFlights = flights.filter(d => d.origin === originCode);
  if (!originFlights.length) {
    svg.append("text")
      .attr("x", width / 2)
      .attr("y", height / 2)
      .attr("text-anchor", "middle")
      .style("fill", "#9ca3af")
      .style("font-size", "14px")
      .text(`No flights found for origin ${originCode} under current filters`);
    return;
  }

  const originMeta = airportMap.get(originCode);
  let originPoint = null;
  if (originMeta && !isNaN(originMeta.lat) && !isNaN(originMeta.lon)) {
    originPoint = projection([originMeta.lon, originMeta.lat]);
  }

  const byDest = Array.from(
    d3.rollup(
      originFlights,
      v => ({
        dest: v[0].dest,
        flights: v.length,
        avgDelay: d3.mean(
          v.map(d => d.arrDelay).filter(x => !isNaN(x))
        )
      }),
      d => d.dest
    ),
    ([dest, vals]) => vals
  ).filter(d => !isNaN(d.avgDelay));

  const pointsDest = byDest.map(d => {
    const meta = airportMap.get(d.dest);
    if (!meta || isNaN(meta.lat) || isNaN(meta.lon)) return null;
    const proj = projection([meta.lon, meta.lat]);
    if (!proj) return null;
    const [x, y] = proj;
    return {
      dest: d.dest,
      flights: d.flights,
      avgDelay: d.avgDelay,
      x, y,
      airport_name: meta.airport_name,
      city: meta.city,
      state: meta.state
    };
  }).filter(d => d !== null);

  if (!pointsDest.length) {
    svg.append("text")
      .attr("x", width / 2)
      .attr("y", height / 2)
      .attr("text-anchor", "middle")
      .style("fill", "#9ca3af")
      .style("font-size", "14px")
      .text(`No destinations with coord data for origin ${originCode}`);
    return;
  }

  const delayExtent2 = globalColorDomain;
  const color2 = d3.scaleSequential()
    .domain(delayExtent2)
    .interpolator(d3.interpolateReds);

  const r2 = d3.scaleSqrt()
    .domain([0, d3.max(pointsDest, d => d.flights) || 1])
    .range([3, 14]);

  if (originPoint) {
    g.append("circle")
      .attr("cx", originPoint[0])
      .attr("cy", originPoint[1])
      .attr("r", 6)
      .attr("fill", "#1d4ed8")
      .attr("stroke", "#111827")
      .attr("stroke-width", 1.5)
      .style("cursor", "pointer")
      .on("click", () => {
        originSelect.value = "ALL";
        originSelect.dispatchEvent(new Event("change"));
      });
  }

  g.append("g")
    .selectAll("circle.dest")
    .data(pointsDest)
    .enter()
    .append("circle")
    .attr("class", "dest")
    .attr("cx", d => d.x)
    .attr("cy", d => d.y)
    .attr("r", d => r2(d.flights))
    .attr("fill", d => color2(d.avgDelay))
    .attr("stroke", "#111827")
    .attr("stroke-width", 0.6)
    .attr("opacity", 0.9)
    .on("mouseover", (event, d) => {
      tooltip
        .style("opacity", 1)
        .html(`
          <div><strong>${originCode} → ${d.dest}</strong></div>
          <div>${d.airport_name || ""}</div>
          <div>${d.city || ""} ${d.state || ""}</div>
          <div>Flights (filtered): ${d.flights}</div>
          <div>Avg delay: ${d.avgDelay.toFixed(1)} min</div>
        `);
    })
    .on("mousemove", event => {
      tooltip
        .style("left", (event.pageX + 10) + "px")
        .style("top", (event.pageY - 28) + "px");
    })
    .on("mouseout", () => {
      tooltip.style("opacity", 0);
    });

  drawDelayLegend(color2, delayExtent2);

}

// Density kernel helpers
function kernelDensityEstimator(kernel, X) {
  return function (V) {
    return X.map(x => [x, d3.mean(V, v => kernel(x - v))]);
  };
}

function kernelEpanechnikov(bandwidth) {
  return function (u) {
    u = u / bandwidth;
    return Math.abs(u) <= 1 ? 0.75 * (1 - u * u) / bandwidth : 0;
  };
}
