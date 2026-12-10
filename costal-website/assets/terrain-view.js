
(function () {
  const islandCenters = { Gharbi: [10.995, 34.668], Chergui: [11.153, 34.727] };

  window.startAtlasTerrain = function startAtlasTerrain(container, maps, coast, elevation) {
    const T = window.THREE;
    if (!T || !elevation) throw new Error("Terrain or renderer unavailable");

    const [west, south, east, north] = elevation.bounds;
    const midLon = (east + west) / 2;
    const midLat = (north + south) / 2;
    const metresLon = Math.cos(midLat * Math.PI / 180) * 111.32;
    const metresLat = 110.94;
    const width = (east - west) * metresLon;
    const depth = (north - south) * metresLat;
    const verticalScale = .014;
    const rows = elevation.rows, cols = elevation.cols;
    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(41, 1, .1, 400);
    const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = T.SRGBColorSpace;
    renderer.domElement.setAttribute("aria-hidden", "true");
    container.prepend(renderer.domElement);
    scene.add(new T.HemisphereLight(0xfff1d8, 0x7099a0, 2.1));
    const sun = new T.DirectionalLight(0xffdc9c, 2.15);
    sun.position.set(-30, 65, -15);
    scene.add(sun);

    const textureCanvas = document.createElement("canvas");
    textureCanvas.width = 1600;
    textureCanvas.height = Math.round(1600 * depth / width);
    const ctx = textureCanvas.getContext("2d");
    const tw = textureCanvas.width, th = textureCanvas.height;
    const sea = ctx.createLinearGradient(0, 0, tw, th);
    sea.addColorStop(0, "#204c64");
    sea.addColorStop(.47, "#31687a");
    sea.addColorStop(1, "#204d63");
    ctx.fillStyle = sea;
    ctx.fillRect(0, 0, tw, th);
    ctx.strokeStyle = "#d5f8ec13";
    ctx.lineWidth = 1;
    for (let y = 0; y < th; y += 20) {
      ctx.beginPath();
      for (let x = 0; x <= tw; x += 6) ctx.lineTo(x, y + Math.sin(x / 55 + y / 70) * 1.8);
      ctx.stroke();
    }
    for (const feature of maps.islands) {
      ctx.beginPath();
      for (const ring of feature.geometry.coordinates) {
        ring.forEach(([lon, lat], index) => {
          const px = (lon - west) / (east - west) * tw;
          const py = (north - lat) / (north - south) * th;
          if (index === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        });
        ctx.closePath();
      }
      ctx.strokeStyle = "#9cd2be58";
      ctx.lineWidth = 16;
      ctx.stroke();
      ctx.strokeStyle = "#acc9a8";
      ctx.lineWidth = 4;
      ctx.stroke();
      const land = ctx.createLinearGradient(0, 0, tw, th);
      land.addColorStop(0, "#929974");
      land.addColorStop(1, "#cbb284");
      ctx.fillStyle = land;
      ctx.fill("evenodd");
    }

    const texture = new T.CanvasTexture(textureCanvas);
    texture.colorSpace = T.SRGBColorSpace;
    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const surface = new T.PlaneGeometry(width, depth, cols - 1, rows - 1);
    surface.rotateX(-Math.PI / 2);
    for (let i = 0; i < elevation.values.length; i += 1) {
      surface.attributes.position.setY(i, elevation.values[i] * verticalScale);
    }
    surface.computeVertexNormals();
    scene.add(new T.Mesh(surface, new T.MeshStandardMaterial({map: texture, roughness: .93})));
    const water = new T.Mesh(new T.PlaneGeometry(420, 420), new T.MeshBasicMaterial({color: "#2c5870", transparent:true, opacity:.93}));
    water.rotation.x = -Math.PI / 2;
    water.position.y = -.045;
    scene.add(water);

    function height(lon, lat) {
      const x = Math.max(0, Math.min(cols - 1, (lon - west) / (east - west) * (cols - 1)));
      const y = Math.max(0, Math.min(rows - 1, (north - lat) / (north - south) * (rows - 1)));
      const j = Math.floor(y), i = Math.floor(x);
      const j2 = Math.min(rows - 1, j + 1), i2 = Math.min(cols - 1, i + 1);
      const first = elevation.values[j * cols + i] * (1 - x + i) + elevation.values[j * cols + i2] * (x - i);
      const second = elevation.values[j2 * cols + i] * (1 - x + i) + elevation.values[j2 * cols + i2] * (x - i);
      return (first * (1 - y + j) + second * (y - j)) * verticalScale;
    }

    function position(lon, lat, extra = 0) {
      return [(lon - midLon) * metresLon, height(lon, lat) + extra, (midLat - lat) * metresLat];
    }

    function makeLines(paths, color, opacity, lift) {
      const coords = [];
      for (const line of paths) {
        for (let i = 1; i < line.length; i += 1) {
          coords.push(...position(...line[i - 1], lift), ...position(...line[i], lift));
        }
      }
      const geometry = new T.BufferGeometry();
      geometry.setAttribute("position", new T.Float32BufferAttribute(coords, 3));
      const material = new T.LineBasicMaterial({color, transparent:true, opacity, depthTest:false});
      return new T.LineSegments(geometry, material);
    }

    const roads = makeLines(maps.roads.map(f => f.geometry.coordinates), 0x443e38, .68, .025);
    roads.renderOrder = 1;
    scene.add(roads);
    let shoreline;
    const labelElements = Object.entries(islandCenters).map(([name, coords]) => {
      const label = document.createElement("button");
      label.className = "terrain-label";
      label.textContent = name;
      label.addEventListener("click", () => flyTo(name));
      container.append(label);
      return [label, new T.Vector3(...position(...coords, .27))];
    });

    const pose = { x: 0, z: 0, angle: -.5, elevation: .81, distance: 47 };
    let frame = 0;
    let animation = 0;
    const tourButton = document.querySelector("#tour");
    const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

    function render() {
      frame = 0;
      if (!container.clientWidth || !container.clientHeight) return;
      camera.aspect = container.clientWidth / container.clientHeight;
      camera.updateProjectionMatrix();
      const distance = pose.distance * Math.max(1, .95 / camera.aspect);
      const radial = distance * Math.cos(pose.elevation);
      camera.position.set(pose.x + radial * Math.sin(pose.angle), distance * Math.sin(pose.elevation), pose.z + radial * Math.cos(pose.angle));
      camera.lookAt(pose.x, 0, pose.z);
      renderer.render(scene, camera);
      for (const [label, world] of labelElements) {
        const point = world.clone().project(camera);
        label.hidden = Math.abs(point.x) > .92 || Math.abs(point.y) > .9 || point.z > 1;
        label.style.left = ((point.x + 1) * 50) + "%";
        label.style.top = ((1 - point.y) * 50) + "%";
      }
    }

    function schedule() {
      if (!frame) frame = requestAnimationFrame(render);
    }

    function stop() {
      if (animation) cancelAnimationFrame(animation);
      animation = 0;
      tourButton.textContent = "Lancer le survol";
    }

    function view(name) {
      if (!name) return { x: 0, z: 0, angle: -.5, elevation: .81, distance: 47 };
      const [x, , z] = position(...islandCenters[name]);
      return { x, z, angle: name === "Gharbi" ? -.8 : .23, elevation: .58, distance: name === "Gharbi" ? 18 : 25 };
    }

    function fly(place, duration, after) {
      const from = { ...pose };
      const start = performance.now();
      function step(time) {
        const t = reduceMotion ? 1 : Math.min(1, (time - start) / duration);
        const easing = t * t * (3 - 2 * t);
        for (const key of Object.keys(place)) pose[key] = from[key] + (place[key] - from[key]) * easing;
        schedule();
        if (t < 1) animation = requestAnimationFrame(step);
        else {
          animation = 0;
          if (after) after();
        }
      }
      animation = requestAnimationFrame(step);
    }

    function flyTo(name) {
      stop();
      fly(view(name), 1100);
    }

    function tour() {
      if (animation) { stop(); return; }
      tourButton.textContent = "Arrêter le survol";
      fly(view("Gharbi"), 4000, () => fly(view("Chergui"), 5800, () => fly(view(), 3500, stop)));
    }

    function zoom(factor) {
      stop();
      pose.distance = Math.min(96, Math.max(6, pose.distance * factor));
      schedule();
    }

    let drag;
    renderer.domElement.addEventListener("pointerdown", event => {
      stop();
      drag = { x: event.clientX, y: event.clientY, pan: event.shiftKey };
      renderer.domElement.setPointerCapture(event.pointerId);
    });
    renderer.domElement.addEventListener("pointermove", event => {
      if (!drag) return;
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      if (drag.pan) {
        const scale = pose.distance * .0013;
        pose.x = Math.max(-40, Math.min(40, pose.x - (dx * Math.cos(pose.angle) + dy * Math.sin(pose.angle)) * scale));
        pose.z = Math.max(-40, Math.min(40, pose.z + (dx * Math.sin(pose.angle) - dy * Math.cos(pose.angle)) * scale));
      } else {
        pose.angle -= dx * .007;
        pose.elevation = Math.max(.28, Math.min(1.48, pose.elevation + dy * .006));
      }
      drag.x = event.clientX;
      drag.y = event.clientY;
      schedule();
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
      renderer.domElement.addEventListener(type, () => { drag = null; });
    }
    container.addEventListener("wheel", event => {
      if (document.activeElement !== container && !event.ctrlKey) return;
      event.preventDefault();
      zoom(Math.exp(event.deltaY * .0013));
    }, {passive:false});
    container.addEventListener("keydown", event => {
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "+", "-", "="].includes(event.key)) return;
      event.preventDefault();
      stop();
      if (event.key === "+") zoom(.83);
      if (event.key === "=") zoom(.83);
      if (event.key === "-") zoom(1.2);
      if (event.key === "ArrowLeft") pose.angle -= .14;
      if (event.key === "ArrowRight") pose.angle += .14;
      if (event.key === "ArrowUp") pose.elevation = Math.min(1.48, pose.elevation + .10);
      if (event.key === "ArrowDown") pose.elevation = Math.max(.28, pose.elevation - .10);
      schedule();
    });
    new ResizeObserver(() => {
      if (container.clientWidth && container.clientHeight) {
        renderer.setSize(container.clientWidth, container.clientHeight, false);
        schedule();
      }
    }).observe(container);

    function setYear(year) {
      if (shoreline) {
        scene.remove(shoreline);
        shoreline.geometry.dispose();
        shoreline.material.dispose();
      }
      shoreline = makeLines(coast.observed[year], 0x98fff0, 1, .04);
      shoreline.renderOrder = 2;
      scene.add(shoreline);
      schedule();
    }
    setYear(2025);
    return {setYear, flyTo, tour, stop, zoom, setRoads(visible) { roads.visible = visible; schedule(); }};
  };
}());

