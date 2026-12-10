
(function () {
  "use strict";

  const maps = window.atlasMaps, coast = window.atlasCoast, photos = window.atlasPhotos || [];
  const $ = selector => document.querySelector(selector);
  const fmt = (value, digits = 0) => new Intl.NumberFormat("fr-FR", {maximumFractionDigits:digits}).format(value);
  const metres = value => fmt(value, 1) + " m";
  const km = value => fmt(value / 1000, 2) + " km";
  const latLng = ([lon, lat]) => [lat, lon];
  const views = new Map();
  const roadsById = new Map(maps.roads.map(f => [f.properties.edge_id, f]));
  const coastById = new Map(coast.sites.map(site => [site[0], site]));
  const [west, south, east, north] = maps.bounds;
  const allBounds = [[south, west], [north, east]];
  const mapColors = {observed:"#077c91", historic:"#565388", forecast:"#ad5714", road:"#647c6f", bridge:"#b84a3c", selected:"#f4a341"};
  const state = {year:2025, forecast:false, horizon:2030, island:"", site:null, road:null, closed:null};

  function safeHash() {
    return new URLSearchParams(location.hash.slice(1).replace(/^([^?]+)\?/, "$1&"));
  }

  function showPage() {
    const route = location.hash.slice(1).split("?")[0];
    if (route === "content") return;
    const name = ["accueil","explorer","littoral","routes","resilience","methode"].includes(route) ? route : "accueil";
    const params = safeHash();
    for (const page of document.querySelectorAll(".page")) page.hidden = page.id !== name;
    for (const link of document.querySelectorAll("#navigation a")) {
      if (link.hash === "#" + name) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    const menu = $("#menu");
    menu.setAttribute("aria-expanded", "false");
    $("#navigation").classList.remove("open");
    const heading = $("#" + name + " h1");
    document.title = name === "accueil" ? "Kerkennah · Atlas côtier" : heading.textContent + " · Kerkennah";
    const active = views.get(name);
    if (!active && setup[name]) {
      views.set(name, setup[name]());
    }
    for (const [key, view] of views) {
      if (key !== name && view.leave) view.leave();
    }
    if (views.has(name)) views.get(name).enter(params);
    window.scrollTo(0, 0);
  }

  $("#menu").addEventListener("click", () => {
    const expanded = $("#navigation").classList.toggle("open");
    $("#menu").setAttribute("aria-expanded", String(expanded));
  });
  document.querySelectorAll("[data-count]").forEach(element => {
    element.textContent = fmt(maps.counts[Number(element.dataset.count)]);
  });

  function makeMap(id) {
    const map = L.map(id, {preferCanvas:true, scrollWheelZoom:false, boxZoom:true, minZoom:9, maxZoom:18, maxBounds:[[34.40,10.65],[35.05,11.60]]});
    map.attributionControl.setPrefix("Atlas Kerkennah");
    L.geoJSON(maps.islands, {interactive:false, style:{color:"#88a69a", fillColor:"#f1e9cd", fillOpacity:1, weight:1.3}}).addTo(map);
    for (const [name, coordinates] of [["Gharbi",[34.683,10.998]],["Chergui",[34.746,11.155]]]) {
      L.tooltip({permanent:true, direction:"center", className:"island-label", opacity:.86}).setLatLng(coordinates).setContent(name).addTo(map);
    }
    map.fitBounds(allBounds, {padding:[15,15], animate:false});
    return map;
  }

  function updateMapSize(map) {
    requestAnimationFrame(() => map.invalidateSize({pan:false}));
  }

  function makeLines(group, paths, style) {
    L.polyline(paths.map(path => path.map(latLng)), style).addTo(group);
  }

  function openTerrain() {
    const container = $("#terrain-map");
    let view;
    try {
      view = window.startAtlasTerrain(container, maps, coast, window.atlasTerrain);
    } catch (error) {
      const fallback = makeMap(container);
      const lines = L.layerGroup().addTo(fallback);
      const routes = L.geoJSON(maps.roads, {interactive:false,style:{color:mapColors.road,weight:1.4}}).addTo(fallback);
      $("#terrain-note").textContent = "Vue 2D de secours · WebGL indisponible";
      $("#tour").disabled = true;
      view = {
        setYear(year) { lines.clearLayers(); makeLines(lines, coast.observed[year], {color:mapColors.observed,weight:2}); },
        setRoads(visible) { if (visible) routes.addTo(fallback); else routes.remove(); },
        flyTo(name) {
          if (!name) fallback.fitBounds(allBounds);
          else fallback.fitBounds(L.geoJSON(maps.islands.find(f => f.properties.island === name)).getBounds());
        },
        zoom(value) { fallback.setZoom(fallback.getZoom() + (value < 1 ? 1 : -1)); },
        tour() {},
        stop() {}
      };
      updateMapSize(fallback);
    }

    function applyYear() {
      const year = Number($("#year-3d").value);
      $("#year-3d-value").value = year;
      $("#from-3d").href = "#littoral?year=" + year;
      view.setYear(year);
    }

    $("#year-3d").addEventListener("input", applyYear);
    $("#terrain-roads").addEventListener("change", event => view.setRoads(event.target.checked));
    $("#terrain-in").addEventListener("click", () => view.zoom(.81));
    $("#terrain-out").addEventListener("click", () => view.zoom(1.24));
    $("#terrain-reset").addEventListener("click", () => view.flyTo());
    $("#tour").addEventListener("click", view.tour);
    document.querySelectorAll("[data-fly]").forEach(button => button.addEventListener("click", () => view.flyTo(button.dataset.fly)));
    applyYear();
    return {enter(){}, leave:view.stop};
  }

  function drawCoastChart(site) {
    const canvas = $("#coast-chart");
    if (!site) {
      canvas.hidden = true;
      return;
    }
    canvas.hidden = false;
    const points = site[6].map((value, index) => [2000 + index, value]).filter(pair => Number.isFinite(pair[1]));
    const project = state.forecast ? site[7] : null;
    const endpoint = project ? project.years[state.horizon].offset : null;
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (!width || !height || !points.length) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);
    const values = [...points.map(point => point[1]), 0, ...(endpoint || [])];
    const low = Math.min(...values) - 1, high = Math.max(...values) + 1;
    const lastYear = state.forecast ? state.horizon : 2025;
    const x = year => 48 + (width - 62) * (year - 2000) / (lastYear - 2000);
    const y = value => 12 + (height - 38) * (high - value) / (high - low);
    ctx.font = "12px Segoe UI, sans-serif";
    ctx.fillStyle = "#435d61";
    ctx.strokeStyle = "#e0e9e6";
    ctx.lineWidth = 1;
    for (const value of [low, (low + high) / 2, high]) {
      ctx.beginPath(); ctx.moveTo(45, y(value)); ctx.lineTo(width - 13, y(value)); ctx.stroke();
      ctx.fillText(fmt(value) + " m", 4, y(value) + 4);
    }
    ctx.fillText("2000", x(2000), height - 7);
    ctx.fillText(String(lastYear), x(lastYear) - 26, height - 7);
    ctx.strokeStyle = "#0b7080";
    ctx.fillStyle = "#0b7080";
    ctx.lineJoin = "round";
    ctx.lineWidth = 1.8;
    for (let i = 0; i < points.length; i += 1) {
      const [year, value] = points[i];
      if (i && year === points[i - 1][0] + 1) {
        ctx.beginPath(); ctx.moveTo(x(points[i - 1][0]), y(points[i - 1][1]));
        ctx.lineTo(x(year), y(value)); ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(x(year), y(value), 2.0, 0, Math.PI * 2); ctx.fill();
    }
    if (endpoint) {
      const [value, lower, upper] = endpoint;
      const [lastObserved, lastValue] = points.at(-1);
      ctx.setLineDash([4,4]);
      ctx.strokeStyle = mapColors.forecast;
      ctx.beginPath(); ctx.moveTo(x(lastObserved), y(lastValue)); ctx.lineTo(x(lastYear), y(value)); ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath(); ctx.moveTo(x(lastYear), y(lower)); ctx.lineTo(x(lastYear), y(upper));
      ctx.moveTo(x(lastYear)-4, y(lower)); ctx.lineTo(x(lastYear)+4, y(lower));
      ctx.moveTo(x(lastYear)-4, y(upper)); ctx.lineTo(x(lastYear)+4, y(upper)); ctx.stroke();
    }
    canvas.setAttribute("aria-label", "Positions annuelles du point " + site[0] + " entre 2000 et " + lastYear);
  }

  function openCoast() {
    const map = makeMap("coast-map");
    const lines = L.layerGroup().addTo(map);
    const locations = L.layerGroup().addTo(map);
    const highlight = L.layerGroup().addTo(map);
    const field = $("#coast-site");

    function selectSite(id, focus) {
      const site = coastById.get(id);
      state.site = id;
      if (field.value !== id) field.value = id;
      highlight.clearLayers();
      if (site) {
        const [,lon,lat,island,trend,rate,values,prediction] = site;
        const point = [lat, lon];
        const current = state.forecast ? prediction?.years[state.horizon] : null;
        if (current) {
          L.polyline(current.positions.slice(1).map(latLng), {color:"#a65412", weight:4, opacity:.86, interactive:false}).addTo(highlight);
          L.circleMarker(latLng(current.positions[0]), {radius:6,color:"#fff",weight:2,fillColor:mapColors.forecast,fillOpacity:1}).addTo(highlight);
        } else {
          L.circleMarker(point, {radius:6,color:"#fff",weight:2,fillColor:state.forecast ? "#708687" : "#087b87",fillOpacity:1}).addTo(highlight);
        }
        if (focus) map.setView(point, Math.max(map.getZoom(), 13));
        let explanation = "<h3>" + island + " · " + id + "</h3>";
        if (state.forecast) {
          if (current) {
            const [position, lower, upper] = current.offset;
            explanation += "<p><strong>" + metres(position) + "</strong> par rapport à la référence du point en " + state.horizon + ". Intervalle à 95 % d’environ " + metres(lower) + " à " + metres(upper) + ".</p>";
            explanation += "<p class='note'>Erreur de validation moyenne de " + metres(prediction.mae) + ", contre " + metres(prediction.baseline) + " pour la côte stable.</p>";
          } else {
            explanation += "<p>Projection indisponible pour ce point. Consulte les observations dans le graphique.</p>";
          }
        } else {
          const value = values[state.year - 2000];
          explanation += "<p>" + (Number.isFinite(value) ? "En " + state.year + ", la position mesurée est de <strong>" + metres(value) + "</strong> par rapport à la référence du point." : "Aucune mesure disponible en " + state.year + " pour ce point.") + "</p>";
          explanation += "<p class='note'>Tendance calculée dans la source · " + trend + (Number.isFinite(rate) ? " (" + metres(rate) + "/an)" : "") + ".</p>";
        }
        $("#coast-insight").innerHTML = explanation;
      } else {
        $("#coast-insight").textContent = "Aucun point disponible dans ce filtre.";
      }
      drawCoastChart(site);
    }

    function refresh() {
      $("#observed-mode").setAttribute("aria-pressed", String(!state.forecast));
      $("#forecast-mode").setAttribute("aria-pressed", String(state.forecast));
      $("#observed-options").hidden = state.forecast;
      $("#forecast-options").hidden = !state.forecast;
      $("#year-coast-value").value = state.year;
      lines.clearLayers();
      locations.clearLayers();
      if (state.forecast || $("#compare-coast").checked && state.year !== 2000) {
        const comparisonYear = state.forecast ? 2025 : 2000;
        makeLines(lines, coast.observed[comparisonYear], {
          color:state.forecast ? mapColors.observed : mapColors.historic,
          weight:1.7, opacity:.76, dashArray:state.forecast ? null : "5 6", interactive:false
        });
      }
      if (!state.forecast) {
        makeLines(lines, coast.observed[state.year], {color:mapColors.observed,weight:2.5,opacity:.95,interactive:false});
      }
      const sites = coast.sites.filter(site => !state.island || site[3] === state.island);
      const date = coast.coverage[state.year];
      const eligible = sites.filter(site => site[7]);
      $("#coast-summary").textContent = state.forecast
        ? fmt(eligible.length) + " points projetés sur " + fmt(sites.length) + " points de mesure."
        : fmt(date[0],1) + " km de tracés pour l’archipel · " + fmt(date[1],1) + " % classés de bonne qualité.";
      const options = document.createDocumentFragment();
      for (const site of sites) {
        options.append(new Option(site[3] + " · " + site[0] + (state.forecast && !site[7] ? " · sans projection" : ""), site[0]));
      }
      field.replaceChildren(options);
      const sampleStep = state.forecast ? Math.max(1, Math.ceil(eligible.length / 750)) : Math.max(1, Math.ceil(sites.length / 420));
      const pointSet = state.forecast ? eligible : sites;
      for (let index = 0; index < pointSet.length; index += sampleStep) {
        const site = pointSet[index];
        const coordinate = state.forecast ? latLng(site[7].years[state.horizon].positions[0]) : [site[2],site[1]];
        const marker = L.circleMarker(coordinate, {
          radius:state.forecast ? 3.1 : 2.15, stroke:false, fillOpacity:state.forecast ? .8 : .61,
          fillColor:state.forecast ? mapColors.forecast : mapColors.observed,
          bubblingMouseEvents:false
        }).addTo(locations);
        marker.on("click", () => selectSite(site[0], false));
      }
      let selection = sites.find(site => site[0] === state.site);
      if (state.forecast && !selection?.[7]) selection = eligible.find(site => site[7].mae < 5) || eligible[0] || selection;
      selectSite((selection || sites.find(site => site[6].filter(Number.isFinite).length > 21) || sites[0])?.[0], false);
    }

    $("#observed-mode").addEventListener("click", () => { state.forecast = false; refresh(); });
    $("#forecast-mode").addEventListener("click", () => { state.forecast = true; refresh(); });
    $("#forecast-year").addEventListener("change", event => { state.horizon = Number(event.target.value); refresh(); });
    $("#year-coast").addEventListener("input", event => { state.year = Number(event.target.value); refresh(); });
    $("#compare-coast").addEventListener("change", refresh);
    $("#coast-island").addEventListener("change", event => {
      state.island = event.target.value;
      if (state.island) map.fitBounds(L.geoJSON(maps.islands.find(f => f.properties.island === state.island)).getBounds(), {padding:[25,25]});
      else map.fitBounds(allBounds);
      refresh();
    });
    field.addEventListener("change", () => selectSite(field.value, true));
    new ResizeObserver(() => drawCoastChart(coastById.get(state.site))).observe($("#coast-chart"));
    return {enter(params) {
      const yearParam = Number(params.get("year"));
      if (yearParam >= 2000 && yearParam <= 2025) {
        state.year = yearParam;
        state.forecast = false;
        $("#year-coast").value = yearParam;
      }
      updateMapSize(map);
      refresh();
    }};
  }

  function edgeLabel(props) {
    return "Tronçon " + props.edge_id + " · " + metres(props.length_m) + (props.rank ? " · arête-pont" : "");
  }

  function roadStyle(feature) {
    return {color:feature.properties.is_bridge ? mapColors.bridge : mapColors.road, weight:feature.properties.is_bridge ? 3 : 2.1, opacity:.86};
  }

  function openRoads() {
    const map = makeMap("road-map");
    const target = L.layerGroup().addTo(map);
    const field = $("#road-edge");
    let lines;
    let filtered;

    function selectEdge(id, focus) {
      const feature = roadsById.get(id);
      const props = feature.properties;
      state.road = id;
      field.value = id;
      target.clearLayers();
      const layer = L.geoJSON(feature,{interactive:false,style:{color:mapColors.selected,weight:6}}).addTo(target);
      layer.bringToFront();
      if (focus) map.fitBounds(layer.getBounds(),{padding:[65,65], maxZoom:15});
      $("#road-detail").innerHTML = "<h3>Tronçon " + id + "</h3><p><strong>" + metres(props.length_m) + "</strong> · nœuds " + props.u + " et " + props.v + ".</p><p>" +
        (props.is_bridge ? "Sa suppression sépare les nœuds de sa composante en deux groupes." : "Un autre chemin permet de relier ses deux extrémités dans le graphe.") + "</p><p class='note'>" +
        (props.cut_100m ? "Dans la bande côtière de 100 m." : props.cut_500m ? "Dans la bande côtière de 500 m." : "Hors de la bande côtière de 500 m.") + "</p>";
      $("#test-road").href = "#resilience?edge=" + id;
    }

    function refresh() {
      const filter = $("#road-filter").value;
      filtered = maps.roads.filter(feature => filter === "all" || (filter === "bridge" ? feature.properties.is_bridge : feature.properties.cut_100m));
      lines?.remove();
      lines = L.geoJSON(filtered,{style:roadStyle, onEachFeature(feature, layer) {
        layer.on("click", () => selectEdge(feature.properties.edge_id, false));
      }}).addTo(map);
      $("#road-summary").textContent = fmt(filtered.length) + " tronçons affichés · " + fmt(maps.counts[0]) + " nœuds dans le graphe.";
      field.replaceChildren(...filtered.map(feature => new Option(edgeLabel(feature.properties), feature.properties.edge_id)));
      let selected = filtered.find(feature => feature.properties.edge_id === state.road);
      if (!selected) selected = filtered.find(feature => feature.properties.rank === 1) || filtered[0];
      if (selected) selectEdge(selected.properties.edge_id, false);
    }

    $("#road-filter").addEventListener("change", refresh);
    field.addEventListener("change", () => selectEdge(Number(field.value), true));
    refresh();
    return {enter(){updateMapSize(map);}};
  }

  const adjacency = new Map();
  for (const {properties:edge} of maps.roads) {
    for (const [from, to] of [[edge.u, edge.v], [edge.v, edge.u]]) {
      if (!adjacency.has(from)) adjacency.set(from, []);
      adjacency.get(from).push({to, id:edge.edge_id, distance:edge.length_m});
    }
  }

  function shortestPaths(source, destination, closed) {
    const distance = new Map([[source,0]]);
    const prev = new Map();
    const pending = new Set(adjacency.keys());
    while (pending.size) {
      let node, current = Infinity;
      for (const candidate of pending) {
        const value = distance.get(candidate) ?? Infinity;
        if (value < current) { current = value; node = candidate; }
      }
      if (node === undefined) break;
      pending.delete(node);
      for (const edge of adjacency.get(node)) {
        if (edge.id === closed || !pending.has(edge.to)) continue;
        const next = current + edge.distance;
        if (next < (distance.get(edge.to) ?? Infinity)) {
          distance.set(edge.to, next);
          prev.set(edge.to, {node, id:edge.id});
        }
      }
    }
    const path = [];
    if (distance.has(destination)) {
      for (let node = destination; node !== source;) {
        const step = prev.get(node);
        path.push(step.id);
        node = step.node;
      }
      path.reverse();
    }
    return {length:distance.get(destination), reachable:distance.size, path};
  }

  function openResilience() {
    const map = makeMap("resilience-map");
    const overlay = L.layerGroup().addTo(map);
    const field = $("#cut-edge");
    const [start, end] = maps.endpoints;
    const src = start.properties.node_id, dst = end.properties.node_id;
    const baseline = shortestPaths(src,dst,null);
    const scenarios = new Set([...baseline.path, ...maps.roads.filter(f => f.properties.rank).sort((a,b) => a.properties.rank-b.properties.rank).map(f => f.properties.edge_id), ...roadsById.keys()]);
    field.replaceChildren(...Array.from(scenarios, id => new Option(edgeLabel(roadsById.get(id).properties) + (baseline.path.includes(id) ? " · sur le trajet initial" : ""), id)));
    L.geoJSON(maps.roads,{style:{color:"#738c7b",weight:2,opacity:.68},onEachFeature(feature, layer) {
      layer.on("click", () => { field.value = feature.properties.edge_id; simulate(); });
    }}).addTo(map);
    for (const [point,label] of [[start,"Départ · Gharbi"],[end,"Arrivée · Chergui"]]) {
      L.circleMarker(latLng(point.geometry.coordinates),{radius:6,color:"#fff",weight:2,fillColor:"#124c59",fillOpacity:1})
        .bindTooltip(label).addTo(map);
    }

    function refresh() {
      overlay.clearLayers();
      const result = state.closed === null ? baseline : shortestPaths(src,dst,state.closed);
      const routePaths = route => route.path.map(id => roadsById.get(id).geometry.coordinates);
      makeLines(overlay, routePaths(baseline), {color:"#236591",weight:5,opacity:.83,dashArray:"8 5",interactive:false});
      const resultPanel = $("#resilience-result");
      if (state.closed === null) {
        resultPanel.innerHTML = "<div class='route-score'><div>Trajet initial<b>" + km(baseline.length) + "</b></div><div>Nœuds accessibles<b>" + fmt(baseline.reachable) + "</b></div></div><p>Choisis ou clique sur un tronçon pour comparer les deux trajets.</p>";
        return;
      }

      if (result.length !== undefined && Math.abs(result.length - baseline.length) > .01) {
        makeLines(overlay, routePaths(result), {color:"#087665",weight:4,opacity:.98,interactive:false});
      }
      L.geoJSON(roadsById.get(state.closed),{interactive:false, style:{color:"#c14434",weight:8,dashArray:"3 5"}}).addTo(overlay);
      const lost = baseline.reachable - result.reachable;
      const distance = result.length === undefined ? "Coupé" : km(result.length);
      const difference = result.length === undefined ? "L’arrivée devient inaccessible depuis le départ." :
        result.length - baseline.length < .01 ? "La distance du plus court trajet reste identique." : "Le détour ajoute <strong>" + km(result.length - baseline.length) + "</strong> au trajet.";
      const isolation = lost === 0 ? " Tous les nœuds initialement accessibles le restent." :
        " " + fmt(lost) + (lost === 1 ? " nœud devient inaccessible" : " nœuds deviennent inaccessibles") + " depuis le départ.";
      resultPanel.innerHTML = "<div class='route-score'><div>Trajet initial<b>" + km(baseline.length) + "</b></div><div>Après fermeture<b>" + distance + "</b></div></div><h3>Fermeture du tronçon " + state.closed + "</h3><p>" + difference + isolation + "</p>";
    }

    function simulate() { state.closed = Number(field.value); refresh(); }
    $("#simulate").addEventListener("click", simulate);
    $("#reset-route").addEventListener("click", () => {state.closed = null; refresh();});
    return {enter(params){
      updateMapSize(map);
      if (params.has("edge") && roadsById.has(Number(params.get("edge")))) {
        field.value = params.get("edge");
        simulate();
      } else refresh();
    }};
  }

  const setup = {explorer:openTerrain, littoral:openCoast, routes:openRoads, resilience:openResilience};
  addEventListener("hashchange", showPage);
  showPage();

  const gallery = $("#gallery");
  const galleryToggle = $("#gallery-toggle");
  const dialog = $("#photo-dialog");
  const highlights = ["kerkennah-32-58-1.webp","kerkennah-32-59-3.webp","kerkennah-33-00-2.webp","kerkennah-33-16.webp",
    "kerkennah-33-17.webp","kerkennah-33-02-2.webp","kerkennah-32-51.webp","kerkennah-33-20.webp"];
  let photoIndex = 0;

  function showPhoto(index) {
    photoIndex = (index + photos.length) % photos.length;
    const [file, description] = photos[photoIndex];
    const image = dialog.querySelector("img");
    image.src = "assets/photos/" + file;
    image.alt = description;
    $("#photo-caption").textContent = description + " · " + (photoIndex+1) + " / " + photos.length;
  }

  function displayGallery(expanded) {
    const selected = expanded ? photos : highlights.map(filename => photos.find(photo => photo[0] === filename)).filter(Boolean);
    gallery.replaceChildren(...selected.map(photo => {
      const button = document.createElement("button");
      const image = document.createElement("img");
      image.src = "assets/photos/" + photo[0];
      image.alt = photo[1];
      image.loading = "lazy";
      image.width = photo[2];
      image.height = photo[3];
      button.append(image);
      button.addEventListener("click", () => { showPhoto(photos.indexOf(photo)); dialog.showModal(); });
      return button;
    }));
    galleryToggle.setAttribute("aria-expanded", String(expanded));
    galleryToggle.textContent = expanded ? "Réduire la galerie" : "Voir les " + photos.length + " photos";
  }

  galleryToggle.addEventListener("click", () => displayGallery(galleryToggle.getAttribute("aria-expanded") !== "true"));
  $(".photo-prev").addEventListener("click", () => showPhoto(photoIndex - 1));
  $(".photo-next").addEventListener("click", () => showPhoto(photoIndex + 1));
  $(".photo-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("keydown", event => {
    if (event.key === "ArrowLeft") showPhoto(photoIndex - 1);
    if (event.key === "ArrowRight") showPhoto(photoIndex + 1);
  });
  displayGallery(false);
}());

