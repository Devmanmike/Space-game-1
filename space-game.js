/* Space Colonizer V8.0 — Beyond the Rim (Main Engine) */
(function () {
  "use strict";

  const World = window.SpaceWorld;
  const AudioFX = window.SpaceAudio;

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");
  const radarCanvas = document.getElementById("radarCanvas");
  const rctx = radarCanvas.getContext("2d");

  const SAVE_KEY = "space_colonizer_v8_save";

  // Ship sprite (local relative path — works offline & on GitHub Pages)
  const shipImg = new Image();
  shipImg.src = "./Polish_20260516_231834569.png";

  // Resize handling
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(window.innerWidth * dpr);
    canvas.height = Math.floor(window.innerHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize();
  window.addEventListener("resize", resize);
  radarCanvas.width = 160;
  radarCanvas.height = 160;

  // =========================
  // STATE & PROGRESSION
  // =========================
  const UPGRADE_DEFS = [
    {
      id: "thrusters",
      name: "Pulse Thrusters",
      maxLv: 5,
      desc: "Increases ship flight, walk, and pulse-boost speed.",
      baseCost: { units: 180, ferrite: 25, carbon: 15 }
    },
    {
      id: "hyperdrive",
      name: "Hyperdrive Core",
      maxLv: 5,
      desc: "Expands galaxy warp range to reach distant star systems.",
      baseCost: { units: 260, cobalt: 20, gold: 8 }
    },
    {
      id: "scanner",
      name: "Analysis Visor",
      maxLv: 5,
      desc: "Widens pulse scanner range and boosts discovery Unit payouts.",
      baseCost: { units: 200, carbon: 20, cobalt: 12 }
    },
    {
      id: "laser",
      name: "Mining Laser",
      maxLv: 5,
      desc: "Increases mining speed, beam reach, and resource yield.",
      baseCost: { units: 220, ferrite: 30, cobalt: 10 }
    },
    {
      id: "shields",
      name: "Deflector & Cargo",
      maxLv: 5,
      desc: "Boosts shield integrity, black-hole resistance, and cargo hold.",
      baseCost: { units: 240, ferrite: 25, gold: 10 }
    }
  ];

  function createDefaultState() {
    return {
      units: 300,
      res: { ferrite: 60, carbon: 35, cobalt: 20, gold: 5 },
      warpCells: 2,
      upgrades: { thrusters: 1, hyperdrive: 1, scanner: 1, laser: 1, shields: 1 },
      systemId: "sys-0",
      discoveredSystems: { "sys-0": true },
      discoveredBodies: {},
      discoveredSpecies: {},
      claimedArtifacts: {},
      extractorsByLoc: {}, // locKey -> [{x, y, resType}]
      dronesCount: 0,
      totalScans: 0,
      totalMined: 0
    };
  }

  let state = createDefaultState();

  function loadSave() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.res && parsed.upgrades) {
        state = Object.assign(createDefaultState(), parsed);
        state.res = Object.assign({ ferrite: 60, carbon: 35, cobalt: 20, gold: 5 }, parsed.res);
        state.upgrades = Object.assign({ thrusters: 1, hyperdrive: 1, scanner: 1, laser: 1, shields: 1 }, parsed.upgrades);
      }
    } catch (e) {}
  }

  let saveTimer = 0;
  function saveState() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(state));
    } catch (e) {}
  }

  loadSave();

  // Derived stats from upgrades
  function getMaxCargo() {
    return 180 + (state.upgrades.shields - 1) * 110;
  }
  function getTotalCargo() {
    return Math.floor(state.res.ferrite + state.res.carbon + state.res.cobalt + state.res.gold);
  }
  function getMaxShield() {
    return 100 + (state.upgrades.shields - 1) * 35;
  }
  function getWarpRange() {
    return 1.6 + (state.upgrades.hyperdrive - 1) * 1.15;
  }
  function getScanRadius() {
    return 520 + (state.upgrades.scanner - 1) * 210;
  }
  function getScanPayoutMult() {
    return 1 + (state.upgrades.scanner - 1) * 0.45;
  }
  function getLaserDamage() {
    return 2.4 + (state.upgrades.laser - 1) * 1.35;
  }
  function getLaserRange() {
    return 440 + (state.upgrades.laser - 1) * 90;
  }
  function getYieldMult() {
    return 1 + (state.upgrades.laser - 1) * 0.35;
  }

  // =========================
  // WORLD & RUNTIME OBJECTS
  // =========================
  const galaxySystems = World.getGalaxySystems(10);
  let currentSystem = null;
  let mode = "space"; // "space" | "surface" | "interior"
  let prevModeBeforeInterior = "space";
  let landedBody = null;
  let surfaceData = null;

  const player = {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    angle: -Math.PI / 2,
    shield: getMaxShield()
  };

  let savedSpacePos = { x: 0, y: 0 };
  let savedSurfacePos = { x: 0, y: 0 };
  let boost = false;
  let started = false;
  let activeModal = null;
  let upgradeTab = "upgrades";

  // Visual effects
  const particles = [];
  const floatTexts = [];
  const scanWaves = [];
  let screenShake = 0;
  let transitionFlash = 0;
  let warpAnim = 0;
  let radarAngle = 0;
  let timeSec = 0;

  // Background parallax stars
  const bgStars = [];
  for (let i = 0; i < 210; i++) {
    bgStars.push({
      x: Math.random() * 2000,
      y: Math.random() * 2000,
      r: 0.7 + Math.random() * 1.7,
      depth: i < 90 ? 0.12 : i < 160 ? 0.28 : 0.5,
      twinkle: Math.random() * Math.PI * 2
    });
  }

  // Ambient surface particles
  const ambientDust = [];
  for (let i = 0; i < 45; i++) {
    ambientDust.push({
      x: Math.random() * 1400,
      y: Math.random() * 900,
      vx: -12 - Math.random() * 18,
      vy: 6 + Math.random() * 14,
      r: 1.5 + Math.random() * 2.5
    });
  }

  // Chunked asteroids in space
  const CHUNK_SIZE = 1000;
  let chunks = new Map();
  let drones = [];

  function syncDrones() {
    while (drones.length < state.dronesCount) {
      const a = Math.random() * Math.PI * 2;
      drones.push({
        x: player.x + Math.cos(a) * 90,
        y: player.y + Math.sin(a) * 90,
        laserTarget: null
      });
    }
  }

  function enterSystem(sysId, resetPos) {
    const meta = galaxySystems.find(function (s) { return s.id === sysId; }) || galaxySystems[0];
    state.systemId = meta.id;
    currentSystem = World.generateSystem(meta);
    chunks = new Map();
    mode = "space";
    landedBody = null;
    surfaceData = null;
    if (resetPos) {
      player.x = 0;
      player.y = 0;
      player.vx = 0;
      player.vy = 0;
    }
    if (!state.discoveredSystems[meta.id]) {
      state.discoveredSystems[meta.id] = true;
      const bonus = Math.round(250 * getScanPayoutMult());
      state.units += bonus;
      showToast("System Discovered: " + meta.name + " (+" + bonus + " \u20B5)", "violet");
      AudioFX.discover();
    }
    syncDrones();
    saveState();
    updateHUD();
  }

  enterSystem(state.systemId, true);

  function getLocKey() {
    if (mode === "surface" && landedBody) return "surf:" + landedBody.id;
    return "sys:" + currentSystem.meta.id;
  }

  function getCurrentExtractors() {
    const k = getLocKey();
    if (!state.extractorsByLoc[k]) state.extractorsByLoc[k] = [];
    return state.extractorsByLoc[k];
  }

  function generateChunk(cx, cy) {
    const key = cx + "," + cy;
    if (chunks.has(key)) return chunks.get(key);
    const rng = World.mulberry32(World.hashStr(currentSystem.meta.id + ":" + key));
    const list = [];
    const count = 6 + Math.floor(rng() * 4);
    for (let i = 0; i < count; i++) {
      const x = cx * CHUNK_SIZE + rng() * CHUNK_SIZE;
      const y = cy * CHUNK_SIZE + rng() * CHUNK_SIZE;
      if (Math.hypot(x, y) < 220) continue;
      const roll = rng();
      const resource = roll > 0.85 ? "gold" : roll > 0.56 ? "cobalt" : "ferrite";
      const r = 18 + rng() * 34;
      const hp = Math.round(45 + r * 1.4);
      const verts = [];
      const nVerts = 7 + Math.floor(rng() * 4);
      for (let v = 0; v < nVerts; v++) {
        const ang = (v / nVerts) * Math.PI * 2;
        const rad = r * (0.76 + rng() * 0.32);
        verts.push({ x: Math.cos(ang) * rad, y: Math.sin(ang) * rad });
      }
      list.push({
        x: x,
        y: y,
        r: r,
        hp: hp,
        maxHp: hp,
        vx: (rng() - 0.5) * 0.35,
        vy: (rng() - 0.5) * 0.35,
        rot: rng() * Math.PI * 2,
        vrot: (rng() - 0.5) * 0.012,
        resource: resource,
        yieldAmt: resource === "gold" ? 5 : resource === "cobalt" ? 6 : 8,
        splitLevel: 0,
        verts: verts
      });
    }
    chunks.set(key, list);
    return list;
  }

  function getNearbyAsteroids() {
    const cx = Math.floor(player.x / CHUNK_SIZE);
    const cy = Math.floor(player.y / CHUNK_SIZE);
    const out = [];
    for (let yy = -1; yy <= 1; yy++) {
      for (let xx = -1; xx <= 1; xx++) {
        const list = generateChunk(cx + xx, cy + yy);
        for (let i = 0; i < list.length; i++) out.push(list[i]);
      }
    }
    return out;
  }

  function removeAsteroidFromChunks(target) {
    chunks.forEach(function (list) {
      const idx = list.indexOf(target);
      if (idx !== -1) list.splice(idx, 1);
    });
  }

  function fragmentTarget(a, collection) {
    spawnBurst(a.x, a.y, getResColor(a.resource), 14);
    AudioFX.shatter();
    screenShake = Math.min(10, screenShake + 4);

    const splitLevel = a.splitLevel || 0;
    const canSplit = a.r >= 15 && splitLevel < 2 && a.kind !== "flora" && a.kind !== "artifact";

    if (collection) {
      if (canSplit) {
        const pieces = 2 + Math.floor(Math.random() * 2);
        for (let i = 0; i < pieces; i++) {
          collection.push({
            id: a.id + "-s" + i + "-" + Math.random(),
            kind: a.kind || "mineral",
            speciesKey: a.speciesKey,
            name: a.name + " Shard",
            x: a.x + (Math.random() - 0.5) * 32,
            y: a.y + (Math.random() - 0.5) * 32,
            r: a.r * 0.52,
            hp: Math.round(a.maxHp * 0.45),
            maxHp: Math.round(a.maxHp * 0.45),
            color: a.color,
            resource: a.resource,
            yieldAmt: Math.max(3, Math.round((a.yieldAmt || 5) * 0.6)),
            scanUnits: 0,
            splitLevel: splitLevel + 1
          });
        }
      }
      const idx = collection.indexOf(a);
      if (idx !== -1) collection.splice(idx, 1);
      return;
    }

    if (canSplit) {
      let parentList = null;
      chunks.forEach(function (list) {
        if (list.indexOf(a) !== -1) parentList = list;
      });
      if (parentList) {
        const pieces = 2 + Math.floor(Math.random() * 2);
        for (let i = 0; i < pieces; i++) {
          const nr = a.r * (0.46 + Math.random() * 0.12);
          const verts = [];
          for (let v = 0; v < 7; v++) {
            const ang = (v / 7) * Math.PI * 2;
            const rad = nr * (0.75 + Math.random() * 0.35);
            verts.push({ x: Math.cos(ang) * rad, y: Math.sin(ang) * rad });
          }
          parentList.push({
            x: a.x + (Math.random() - 0.5) * 28,
            y: a.y + (Math.random() - 0.5) * 28,
            r: nr,
            hp: Math.round(a.maxHp * 0.45),
            maxHp: Math.round(a.maxHp * 0.45),
            vx: (Math.random() - 0.5) * 2.2,
            vy: (Math.random() - 0.5) * 2.2,
            rot: Math.random() * Math.PI * 2,
            vrot: (Math.random() - 0.5) * 0.04,
            resource: a.resource,
            yieldAmt: Math.max(3, Math.round(a.yieldAmt * 0.6)),
            splitLevel: splitLevel + 1,
            verts: verts
          });
        }
      }
    }
    removeAsteroidFromChunks(a);
  }

  function getResColor(type) {
    if (type === "carbon") return "#34d399";
    if (type === "cobalt") return "#38e8ff";
    if (type === "gold") return "#fde047";
    return "#cbd5e1";
  }

  function getResShort(type) {
    if (type === "carbon") return "C";
    if (type === "cobalt") return "Co";
    if (type === "gold") return "Au";
    return "Fe";
  }

  function addResource(type, amt, wx, wy) {
    const cap = getMaxCargo();
    const cur = getTotalCargo();
    const room = Math.max(0, cap - cur);
    const actual = Math.min(room, amt);
    if (actual > 0) {
      state.res[type] = (state.res[type] || 0) + actual;
      state.totalMined += actual;
      if (wx !== undefined) {
        addFloatText(wx, wy, "+" + Math.round(actual) + " " + getResShort(type), getResColor(type));
      }
    } else if (wx !== undefined && Math.random() < 0.25) {
      addFloatText(wx, wy, "Cargo Full!", "#fb7185");
    }
  }

  function spawnBurst(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 1.2 + Math.random() * 4.2;
      particles.push({
        x: x,
        y: y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 0.45 + Math.random() * 0.45,
        maxLife: 0.9,
        r: 1.5 + Math.random() * 3,
        color: color
      });
    }
  }

  function addFloatText(x, y, text, color) {
    floatTexts.push({ x: x, y: y, text: text, color: color || "#fff", life: 1.4, maxLife: 1.4 });
  }

  function showToast(msg, variant) {
    const stack = document.getElementById("toastStack");
    const el = document.createElement("div");
    el.className = "toast" + (variant ? " " + variant : "");
    el.textContent = msg;
    stack.appendChild(el);
    while (stack.children.length > 3) stack.removeChild(stack.firstChild);
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 3400);
  }

  // =========================
  // SHIP INTERIOR MAP (Preserved & Upgraded from original index.html)
  // =========================
  const interiorWalls = [
    { x: -450, y: -300, w: 900, h: 36 },
    { x: -450, y: 264, w: 900, h: 36 },
    { x: -450, y: -300, w: 36, h: 600 },
    { x: 414, y: -300, w: 36, h: 600 },
    { x: -120, y: -300, w: 36, h: 175 },
    { x: -120, y: 45, w: 36, h: 255 },
    { x: 120, y: -115, w: 36, h: 415 },
    { x: -450, y: -18, w: 215, h: 36 },
    { x: 205, y: 118, w: 245, h: 36 }
  ];

  const interiorRooms = [
    { x: -395, y: -235, label: "ENGINE ROOM", sub: "Ship & Multi-Tool Tech" },
    { x: 185, y: -235, label: "BRIDGE", sub: "Galaxy Warp Navigation" },
    { x: 195, y: 195, label: "CARGO BAY", sub: "Resources & Trade" },
    { x: -395, y: 195, label: "CREW QUARTERS", sub: "Aethelred-01" }
  ];

  const interiorTerminals = [
    { x: 285, y: -185, w: 58, h: 32, label: "Navigation Console", action: "galaxy", color: "#a78bfa" },
    { x: -325, y: -185, w: 58, h: 32, label: "Engine Controls", action: "upgrades", color: "#38e8ff" },
    { x: 270, y: 205, w: 58, h: 32, label: "Cargo & Trade Terminal", action: "trade", color: "#fbbf24" }
  ];

  function rectOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  function canMoveInterior(nx, ny) {
    const r = 15;
    const box = { x: nx - r, y: ny - r, w: r * 2, h: r * 2 };
    for (let i = 0; i < interiorWalls.length; i++) {
      if (rectOverlap(box, interiorWalls[i])) return false;
    }
    return true;
  }

  function nearestTerminal() {
    let best = Infinity;
    let found = null;
    for (let i = 0; i < interiorTerminals.length; i++) {
      const t = interiorTerminals[i];
      const d = Math.hypot(player.x - (t.x + t.w / 2), player.y - (t.y + t.h / 2));
      if (d < best) {
        best = d;
        found = t;
      }
    }
    return best < 86 ? found : null;
  }

  // =========================
  // CONTEXT DETECTION & ACTIONS
  // =========================
  function getAllSpaceBodies() {
    const list = [];
    for (let i = 0; i < currentSystem.planets.length; i++) {
      const p = currentSystem.planets[i];
      list.push(p);
      for (let m = 0; m < p.moons.length; m++) list.push(p.moons[m]);
    }
    return list;
  }

  function getNearbyBody() {
    if (mode !== "space") return null;
    const bodies = getAllSpaceBodies();
    let best = null;
    let bestDist = Infinity;
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      const d = Math.hypot(b.x - player.x, b.y - player.y);
      if (d < b.r + 115 && d < bestDist) {
        bestDist = d;
        best = b;
      }
    }
    return best;
  }

  function isNearStation() {
    if (mode !== "space") return false;
    const st = currentSystem.station;
    return Math.hypot(st.x - player.x, st.y - player.y) < st.r + 130;
  }

  function getNearbyArtifact() {
    if (mode !== "surface" || !surfaceData) return null;
    for (let i = 0; i < surfaceData.props.length; i++) {
      const p = surfaceData.props[i];
      if (p.kind === "artifact" && !state.claimedArtifacts[p.id]) {
        if (Math.hypot(p.x - player.x, p.y - player.y) < 88) return p;
      }
    }
    return null;
  }

  function getContextAction() {
    if (mode === "interior") {
      const t = nearestTerminal();
      if (t) return { label: "Use " + t.label + " [E]", run: function () { useTerminal(t); } };
      return { label: "Exit Ship Interior [E]", run: toggleInterior };
    }
    if (mode === "surface") {
      const art = getNearbyArtifact();
      if (art) return { label: "Activate " + art.name + " [E]", run: function () { claimArtifact(art); } };
      const distShip = Math.hypot(player.x, player.y);
      if (distShip < 135) return { label: "Board & Takeoff [E]", run: toggleLanding };
      return { label: "Summon & Takeoff [E]", run: toggleLanding };
    }
    if (isNearStation()) {
      return { label: "Dock at " + currentSystem.station.name + " [E]", run: dockStation };
    }
    const body = getNearbyBody();
    if (body) {
      return { label: "Land on " + body.name + " [E]", run: toggleLanding };
    }
    return null;
  }

  function useTerminal(t) {
    AudioFX.click();
    if (t.action === "galaxy") openModal("galaxy");
    else if (t.action === "upgrades") { upgradeTab = "upgrades"; openModal("upgrades"); }
    else if (t.action === "trade") { upgradeTab = "trade"; openModal("upgrades"); }
  }

  function dockStation() {
    AudioFX.upgrade();
    player.shield = getMaxShield();
    showToast("Docked at " + currentSystem.station.name + " — Shields Recharged & +30% Trade Bonus!", "green");
    upgradeTab = "trade";
    openModal("upgrades");
  }

  function claimArtifact(art) {
    state.claimedArtifacts[art.id] = true;
    const uBonus = Math.round(art.scanUnits * getScanPayoutMult());
    state.units += uBonus;
    addResource("gold", art.yieldAmt, art.x, art.y);
    spawnBurst(art.x, art.y, "#38e8ff", 24);
    AudioFX.discover();
    showToast(art.name + ": +" + uBonus + " \u20B5 & +" + art.yieldAmt + " Au — " + art.lore, "gold");
    saveState();
    updateHUD();
  }

  function toggleLanding() {
    AudioFX.unlock();
    if (mode === "interior") {
      toggleInterior();
      return;
    }
    if (mode === "space") {
      const b = getNearbyBody();
      if (!b) {
        showToast("Fly closer to a planet or moon to land!", "");
        return;
      }
      savedSpacePos = { x: player.x, y: player.y };
      landedBody = b;
      surfaceData = World.generatePlanetSurface(b);
      mode = "surface";
      player.x = 0;
      player.y = 75;
      player.vx = 0;
      player.vy = 0;
      transitionFlash = 0.85;
      scanCooldown = 0;
      AudioFX.land();

      if (!state.discoveredBodies[b.id]) {
        state.discoveredBodies[b.id] = {
          name: b.name,
          biome: b.biome.label,
          systemName: currentSystem.meta.name
        };
        const bonus = Math.round(180 * getScanPayoutMult());
        state.units += bonus;
        showToast("First Footfall on " + b.name + " (" + b.biome.label + ") +" + bonus + " \u20B5", "gold");
        AudioFX.discover();
      } else {
        showToast("Landed on " + b.name + " (" + b.biome.label + ")", "green");
      }
      saveState();
      updateHUD();
    } else if (mode === "surface") {
      mode = "space";
      player.x = savedSpacePos.x;
      player.y = savedSpacePos.y;
      player.vx = 0;
      player.vy = 0;
      landedBody = null;
      surfaceData = null;
      transitionFlash = 0.85;
      scanCooldown = 0;
      AudioFX.takeoff();
      showToast("Launched back into " + currentSystem.meta.name + " orbit", "");
      updateHUD();
    }
  }

  function toggleInterior() {
    AudioFX.unlock();
    AudioFX.click();
    if (mode !== "interior") {
      prevModeBeforeInterior = mode;
      if (mode === "space") savedSpacePos = { x: player.x, y: player.y };
      else savedSurfacePos = { x: player.x, y: player.y };
      mode = "interior";
      player.x = 0;
      player.y = 0;
      player.vx = 0;
      player.vy = 0;
      showToast("Entered Aethelred-01 Ship Interior — Walk to consoles & press E", "");
    } else {
      mode = prevModeBeforeInterior;
      if (mode === "space") {
        player.x = savedSpacePos.x;
        player.y = savedSpacePos.y;
      } else {
        player.x = savedSurfacePos.x;
        player.y = savedSurfacePos.y;
      }
      player.vx = 0;
      player.vy = 0;
      showToast("Returned to cockpit", "");
    }
    updateHUD();
  }

  // =========================
  // PULSE SCANNER (NMS Analysis Visor)
  // =========================
  let scanCooldown = 0;
  function triggerScan() {
    AudioFX.unlock();
    if (mode === "interior") {
      showToast("Exit ship interior to use the Analysis Scanner", "");
      return;
    }
    if (scanCooldown > 0) return;
    scanCooldown = 1.6;
    const maxR = getScanRadius();
    scanWaves.push({ x: player.x, y: player.y, r: 10, maxR: maxR, life: 1 });
    AudioFX.scan();

    let discoveries = 0;
    let unitsEarned = 0;

    if (mode === "space") {
      const bodies = getAllSpaceBodies();
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        const d = Math.hypot(b.x - player.x, b.y - player.y);
        if (d <= maxR + b.r + 350 && !state.discoveredBodies[b.id]) {
          state.discoveredBodies[b.id] = {
            name: b.name,
            biome: b.biome.label,
            systemName: currentSystem.meta.name
          };
          const pay = Math.round((b.isMoon ? 130 : 200) * getScanPayoutMult());
          unitsEarned += pay;
          discoveries++;
          addFloatText(b.x, b.y - b.r - 12, "SCANNED +" + pay + " \u20B5", "#fbbf24");
        }
      }
      if (discoveries > 0) {
        state.units += unitsEarned;
        state.totalScans += discoveries;
        AudioFX.discover();
        showToast("Orbital Scan: " + discoveries + " world(s) cataloged (+" + unitsEarned + " \u20B5)", "gold");
        saveState();
      } else {
        showToast("Orbital Pulse complete — fly toward uncharted planets!", "");
      }
    } else if (mode === "surface" && surfaceData) {
      for (let i = 0; i < surfaceData.props.length; i++) {
        const p = surfaceData.props[i];
        const d = Math.hypot(p.x - player.x, p.y - player.y);
        if (d <= maxR && p.scanUnits > 0 && !state.discoveredSpecies[p.speciesKey]) {
          state.discoveredSpecies[p.speciesKey] = {
            name: p.name,
            kind: p.kind,
            planet: landedBody.name
          };
          const pay = Math.round(p.scanUnits * getScanPayoutMult());
          unitsEarned += pay;
          discoveries++;
          addFloatText(p.x, p.y - p.r - 10, p.name + " +" + pay + " \u20B5", "#38e8ff");
        }
      }
      if (discoveries > 0) {
        state.units += unitsEarned;
        state.totalScans += discoveries;
        AudioFX.discover();
        showToast("Analysis Visor: " + discoveries + " new specimen(s) scanned (+" + unitsEarned + " \u20B5)", "gold");
        saveState();
      } else {
        showToast("No new specimens in scanner range — explore further!", "");
      }
    }
    updateHUD();
  }

  // =========================
  // INPUT (Desktop Keyboard/Mouse + Mobile Multi-Touch Joysticks)
  // =========================
  const keys = {};
  const moveJoy = { active: false, pointerId: null, x: 0, y: 0 };
  const aimJoy = { active: false, pointerId: null, holding: false, x: 0, y: -1 };
  const mouse = { x: window.innerWidth / 2, y: window.innerHeight / 2, down: false };

  const joyMoveBase = document.getElementById("joyMoveBase");
  const moveStick = document.getElementById("moveStick");
  const joyAimBase = document.getElementById("joyAimBase");
  const aimStick = document.getElementById("aimStick");

  window.addEventListener("keydown", function (e) {
    const k = e.key.toLowerCase();
    keys[k] = true;
    if (!started) return;
    if (k === "escape") { closeModal(); return; }
    if (activeModal) return;
    if (k === "q") triggerScan();
    else if (k === "e") {
      const act = getContextAction();
      if (act) act.run();
    } else if (k === "u") { upgradeTab = "upgrades"; openModal("upgrades"); }
    else if (k === "m") openModal("galaxy");
    else if (k === "l") openModal("log");
    else if (k === "i") toggleInterior();
    else if (k === "f") toggleFullscreen();
    else if (k === "shift") {
      if (!boost) AudioFX.boost();
      boost = true;
      updateHUD();
    }
  });

  window.addEventListener("keyup", function (e) {
    const k = e.key.toLowerCase();
    keys[k] = false;
    if (k === "shift") {
      boost = false;
      updateHUD();
    }
  });

  canvas.addEventListener("pointermove", function (e) {
    if (e.pointerType === "mouse") {
      mouse.x = e.clientX;
      mouse.y = e.clientY;
    }
  });

  canvas.addEventListener("pointerdown", function (e) {
    if (!started || activeModal) return;
    AudioFX.unlock();
    if (e.pointerType === "mouse" && e.button === 0) {
      mouse.down = true;
      mouse.x = e.clientX;
      mouse.y = e.clientY;
    }
  });

  window.addEventListener("pointerup", function (e) {
    if (e.pointerType === "mouse") mouse.down = false;
    if (moveJoy.active && e.pointerId === moveJoy.pointerId) {
      moveJoy.active = false;
      moveJoy.pointerId = null;
      moveJoy.x = 0;
      moveJoy.y = 0;
      moveStick.style.transform = "translate(0px, 0px)";
    }
    if (aimJoy.active && e.pointerId === aimJoy.pointerId) {
      aimJoy.active = false;
      aimJoy.holding = false;
      aimJoy.pointerId = null;
      aimStick.style.transform = "translate(0px, 0px)";
    }
  });

  function updateJoy(joy, baseEl, stickEl, e) {
    const rect = baseEl.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = e.clientX - cx;
    let dy = e.clientY - cy;
    const dist = Math.hypot(dx, dy);
    const maxR = rect.width * 0.34;
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    stickEl.style.transform = "translate(" + dx + "px, " + dy + "px)";
    joy.x = dx / maxR;
    joy.y = dy / maxR;
  }

  joyMoveBase.addEventListener("pointerdown", function (e) {
    e.stopPropagation();
    AudioFX.unlock();
    moveJoy.active = true;
    moveJoy.pointerId = e.pointerId;
    updateJoy(moveJoy, joyMoveBase, moveStick, e);
  });

  joyAimBase.addEventListener("pointerdown", function (e) {
    e.stopPropagation();
    AudioFX.unlock();
    aimJoy.active = true;
    aimJoy.holding = true;
    aimJoy.pointerId = e.pointerId;
    updateJoy(aimJoy, joyAimBase, aimStick, e);
  });

  window.addEventListener("pointermove", function (e) {
    if (moveJoy.active && e.pointerId === moveJoy.pointerId) {
      updateJoy(moveJoy, joyMoveBase, moveStick, e);
    }
    if (aimJoy.active && e.pointerId === aimJoy.pointerId) {
      updateJoy(aimJoy, joyAimBase, aimStick, e);
    }
  });

  // =========================
  // MODALS: UPGRADES / CRAFT / TRADE, GALAXY MAP, DISCOVERY LOG
  // =========================
  const modalBackdrop = document.getElementById("modalBackdrop");
  const modalTitle = document.getElementById("modalTitle");
  const modalTabs = document.getElementById("modalTabs");
  const modalBody = document.getElementById("modalBody");

  function openModal(which) {
    AudioFX.unlock();
    AudioFX.click();
    activeModal = which;
    mouse.down = false;
    AudioFX.stopLaser();
    modalBackdrop.classList.add("open");
    renderModal();
  }

  function closeModal() {
    if (!activeModal) return;
    activeModal = null;
    modalBackdrop.classList.remove("open");
  }

  document.getElementById("modalCloseBtn").addEventListener("click", closeModal);
  modalBackdrop.addEventListener("click", function (e) {
    if (e.target === modalBackdrop) closeModal();
  });

  function getUpgradeCost(def, lv) {
    const mult = Math.pow(1.65, lv - 1);
    const out = {};
    for (const k in def.baseCost) {
      out[k] = Math.round(def.baseCost[k] * mult);
    }
    return out;
  }

  function canAfford(cost) {
    if (cost.units && state.units < cost.units) return false;
    if (cost.ferrite && state.res.ferrite < cost.ferrite) return false;
    if (cost.carbon && state.res.carbon < cost.carbon) return false;
    if (cost.cobalt && state.res.cobalt < cost.cobalt) return false;
    if (cost.gold && state.res.gold < cost.gold) return false;
    return true;
  }

  function spendCost(cost) {
    if (cost.units) state.units -= cost.units;
    if (cost.ferrite) state.res.ferrite -= cost.ferrite;
    if (cost.carbon) state.res.carbon -= cost.carbon;
    if (cost.cobalt) state.res.cobalt -= cost.cobalt;
    if (cost.gold) state.res.gold -= cost.gold;
  }

  function formatCost(cost) {
    const parts = [];
    if (cost.units) parts.push(cost.units + " \u20B5");
    if (cost.ferrite) parts.push(cost.ferrite + " Fe");
    if (cost.carbon) parts.push(cost.carbon + " C");
    if (cost.cobalt) parts.push(cost.cobalt + " Co");
    if (cost.gold) parts.push(cost.gold + " Au");
    return parts.join(" · ");
  }

  function renderModal() {
    modalTabs.innerHTML = "";
    modalBody.innerHTML = "";

    if (activeModal === "upgrades") {
      modalTitle.textContent = "Ship, Multi-Tool & Craft Bay";
      const tabs = [
        { id: "upgrades", label: "Upgrades" },
        { id: "craft", label: "Deploy & Craft" },
        { id: "trade", label: isNearStation() ? "Station Trade (+30%)" : "Quick Trade" }
      ];
      tabs.forEach(function (t) {
        const b = document.createElement("button");
        b.className = "tab-btn" + (upgradeTab === t.id ? " active" : "");
        b.textContent = t.label;
        b.onclick = function () {
          AudioFX.click();
          upgradeTab = t.id;
          renderModal();
        };
        modalTabs.appendChild(b);
      });

      if (upgradeTab === "upgrades") {
        const grid = document.createElement("div");
        grid.className = "item-grid";
        UPGRADE_DEFS.forEach(function (def) {
          const lv = state.upgrades[def.id] || 1;
          const maxed = lv >= def.maxLv;
          const cost = maxed ? null : getUpgradeCost(def, lv);
          const card = document.createElement("div");
          card.className = "upgrade-item";
          card.innerHTML =
            '<div class="upgrade-head"><span class="upgrade-name">' + def.name +
            '</span><span class="upgrade-lv">Lv ' + lv + "/" + def.maxLv + "</span></div>" +
            '<div class="upgrade-desc">' + def.desc + "</div>";
          const foot = document.createElement("div");
          foot.className = "upgrade-foot";
          const ct = document.createElement("span");
          ct.className = "cost-text";
          ct.textContent = maxed ? "MAXED OUT" : formatCost(cost);
          const btn = document.createElement("button");
          btn.className = "buy-btn";
          btn.textContent = maxed ? "Maxed" : "Upgrade";
          btn.disabled = maxed || !canAfford(cost);
          btn.onclick = function () {
            if (maxed || !canAfford(cost)) return;
            spendCost(cost);
            state.upgrades[def.id] = lv + 1;
            if (def.id === "shields") player.shield = getMaxShield();
            AudioFX.upgrade();
            showToast(def.name + " upgraded to Lv " + state.upgrades[def.id] + "!", "green");
            saveState();
            updateHUD();
            renderModal();
          };
          foot.appendChild(ct);
          foot.appendChild(btn);
          card.appendChild(foot);
          grid.appendChild(card);
        });
        modalBody.appendChild(grid);
      } else if (upgradeTab === "craft") {
        const grid = document.createElement("div");
        grid.className = "item-grid";
        const craftables = [
          {
            name: "Auto-Extractor",
            badge: getCurrentExtractors().length + " Here",
            desc: "Deploys an automated mineral rig at your current spot that continuously harvests local resources.",
            cost: { ferrite: 20, carbon: 10 },
            run: function () {
              const resType = mode === "surface" && landedBody ? landedBody.biome.primaryRes : "ferrite";
              getCurrentExtractors().push({ x: player.x, y: player.y, resType: resType });
              showToast("Auto-Extractor deployed! Harvesting " + getResShort(resType), "green");
            }
          },
          {
            name: "Mining Drone",
            badge: state.dronesCount + " Active",
            desc: "Autonomous companion drone that orbits your ship and mines nearby asteroids and surface minerals.",
            cost: { ferrite: 25, cobalt: 10 },
            run: function () {
              state.dronesCount += 1;
              syncDrones();
              showToast("Mining Drone launched! (" + state.dronesCount + " active)", "green");
            }
          },
          {
            name: "Warp Cell",
            badge: state.warpCells + " Owned",
            desc: "Antimatter hyperdrive fuel required to jump between star systems on the Galaxy Map.",
            cost: { carbon: 20, cobalt: 15 },
            run: function () {
              state.warpCells += 1;
              showToast("Crafted 1 Warp Cell!", "violet");
            }
          },
          {
            name: "Shield Battery",
            badge: Math.round(player.shield) + "/" + getMaxShield(),
            desc: "Instantly restores ship deflector shields to 100%.",
            cost: { ferrite: 10, carbon: 5 },
            run: function () {
              player.shield = getMaxShield();
              showToast("Deflector shields restored to 100%!", "green");
            }
          }
        ];

        craftables.forEach(function (item) {
          const card = document.createElement("div");
          card.className = "upgrade-item";
          card.innerHTML =
            '<div class="upgrade-head"><span class="upgrade-name">' + item.name +
            '</span><span class="upgrade-lv">' + item.badge + "</span></div>" +
            '<div class="upgrade-desc">' + item.desc + "</div>";
          const foot = document.createElement("div");
          foot.className = "upgrade-foot";
          const ct = document.createElement("span");
          ct.className = "cost-text";
          ct.textContent = formatCost(item.cost);
          const btn = document.createElement("button");
          btn.className = "buy-btn";
          btn.textContent = "Build";
          btn.disabled = !canAfford(item.cost);
          btn.onclick = function () {
            if (!canAfford(item.cost)) return;
            spendCost(item.cost);
            item.run();
            AudioFX.upgrade();
            saveState();
            updateHUD();
            renderModal();
          };
          foot.appendChild(ct);
          foot.appendChild(btn);
          card.appendChild(foot);
          grid.appendChild(card);
        });
        modalBody.appendChild(grid);
      } else if (upgradeTab === "trade") {
        const stationBonus = isNearStation() ? 1.3 : 1.0;
        const note = document.createElement("div");
        note.className = "upgrade-desc";
        note.textContent = isNearStation()
          ? "Docked at " + currentSystem.station.name + " — receiving +30% Orbital Trade premium!"
          : "Remote trade link active. Fly near the Orbital Space Station for +30% Unit payouts.";
        modalBody.appendChild(note);

        const prices = [
          { key: "ferrite", label: "Ferrite (Fe)", base: 4 },
          { key: "carbon", label: "Carbon (C)", base: 5 },
          { key: "cobalt", label: "Cobalt (Co)", base: 10 },
          { key: "gold", label: "Gold (Au)", base: 24 }
        ];

        const grid = document.createElement("div");
        grid.className = "item-grid";
        prices.forEach(function (p) {
          const owned = Math.floor(state.res[p.key] || 0);
          const unitPrice = Math.round(p.base * stationBonus);
          const card = document.createElement("div");
          card.className = "upgrade-item";
          card.innerHTML =
            '<div class="upgrade-head"><span class="upgrade-name">' + p.label +
            '</span><span class="upgrade-lv">' + owned + " in Hold</span></div>" +
            '<div class="upgrade-desc">Market Rate: ' + unitPrice + " \u20B5 per unit</div>";
          const foot = document.createElement("div");
          foot.className = "upgrade-foot";
          const b10 = document.createElement("button");
          b10.className = "buy-btn sell";
          const sellAmt = Math.min(owned, 10);
          b10.textContent = "Sell " + (sellAmt || 10) + " (+" + (sellAmt * unitPrice) + " \u20B5)";
          b10.disabled = owned < 1;
          b10.onclick = function () {
            const amt = Math.min(Math.floor(state.res[p.key]), 10);
            if (amt <= 0) return;
            state.res[p.key] -= amt;
            state.units += amt * unitPrice;
            AudioFX.trade();
            saveState();
            updateHUD();
            renderModal();
          };
          const bAll = document.createElement("button");
          bAll.className = "buy-btn sell";
          bAll.textContent = "Sell All";
          bAll.disabled = owned < 1;
          bAll.onclick = function () {
            const amt = Math.floor(state.res[p.key]);
            if (amt <= 0) return;
            state.res[p.key] -= amt;
            state.units += amt * unitPrice;
            AudioFX.trade();
            showToast("Sold " + amt + " " + p.label + " for +" + (amt * unitPrice) + " \u20B5", "gold");
            saveState();
            updateHUD();
            renderModal();
          };
          foot.appendChild(b10);
          foot.appendChild(bAll);
          card.appendChild(foot);
          grid.appendChild(card);
        });
        modalBody.appendChild(grid);
      }
    } else if (activeModal === "galaxy") {
      modalTitle.textContent = "Galaxy Warp Map";
      const gCanvas = document.createElement("canvas");
      gCanvas.id = "galaxyCanvas";
      gCanvas.width = 640;
      gCanvas.height = 240;
      modalBody.appendChild(gCanvas);
      drawGalaxyMapCanvas(gCanvas);

      const info = document.createElement("div");
      info.className = "upgrade-desc";
      info.textContent =
        "Hyperdrive Range: " + getWarpRange().toFixed(1) + " LY (Lv " + state.upgrades.hyperdrive +
        ") · Warp Cells: " + state.warpCells + " · Craft more Warp Cells in Upgrades > Deploy & Craft.";
      modalBody.appendChild(info);

      const curMeta = currentSystem.meta;
      galaxySystems.forEach(function (sys) {
        const dist = Math.hypot(sys.gx - curMeta.gx, sys.gy - curMeta.gy);
        const isCurrent = sys.id === curMeta.id;
        const inRange = dist <= getWarpRange() + 0.01;
        const star = World.STAR_CLASSES[sys.starClass % World.STAR_CLASSES.length];
        const card = document.createElement("div");
        card.className = "sys-card" + (isCurrent ? " current" : "");
        card.innerHTML =
          '<div><div class="upgrade-name" style="color:' + star.color + '">' + sys.name +
          (state.discoveredSystems[sys.id] ? ' <span class="badge">Explored</span>' : ' <span class="badge">Uncharted</span>') +
          '</div><div class="upgrade-desc">' + star.name + " · Distance: " + dist.toFixed(2) + " LY</div></div>";
        const btn = document.createElement("button");
        btn.className = "buy-btn warp";
        if (isCurrent) {
          btn.textContent = "Current System";
          btn.disabled = true;
        } else if (!inRange) {
          btn.textContent = "Need Hyperdrive Lv " + Math.min(5, Math.ceil((dist - 1.6) / 1.15) + 1);
          btn.disabled = true;
        } else if (state.warpCells < 1) {
          btn.textContent = "Need 1 Warp Cell";
          btn.disabled = true;
        } else {
          btn.textContent = "Warp (1 Cell)";
          btn.onclick = function () {
            state.warpCells -= 1;
            closeModal();
            warpToSystem(sys.id);
          };
        }
        card.appendChild(btn);
        modalBody.appendChild(card);
      });
    } else if (activeModal === "log") {
      modalTitle.textContent = "Discovery Log";
      const sysCount = Object.keys(state.discoveredSystems).length;
      const bodyCount = Object.keys(state.discoveredBodies).length;
      const specCount = Object.keys(state.discoveredSpecies).length;
      const artCount = Object.keys(state.claimedArtifacts).length;

      const stats = document.createElement("div");
      stats.className = "item-grid";
      stats.innerHTML =
        '<div class="upgrade-item"><div class="upgrade-name">Star Systems</div><div class="upgrade-lv">' + sysCount + " / " + galaxySystems.length + "</div></div>" +
        '<div class="upgrade-item"><div class="upgrade-name">Worlds Cataloged</div><div class="upgrade-lv">' + bodyCount + "</div></div>" +
        '<div class="upgrade-item"><div class="upgrade-name">Flora & Minerals</div><div class="upgrade-lv">' + specCount + "</div></div>" +
        '<div class="upgrade-item"><div class="upgrade-name">Ancient Artifacts</div><div class="upgrade-lv">' + artCount + "</div></div>";
      modalBody.appendChild(stats);

      const heading = document.createElement("div");
      heading.className = "upgrade-name";
      heading.style.marginTop = "6px";
      heading.textContent = "Cataloged Worlds";
      modalBody.appendChild(heading);

      const bodyKeys = Object.keys(state.discoveredBodies);
      if (bodyKeys.length === 0) {
        const empty = document.createElement("div");
        empty.className = "upgrade-desc";
        empty.textContent = "Press Q (or tap SCAN) near planets or land on a world to begin cataloging the galaxy.";
        modalBody.appendChild(empty);
      } else {
        bodyKeys.forEach(function (k) {
          const b = state.discoveredBodies[k];
          const row = document.createElement("div");
          row.className = "sys-card";
          row.innerHTML =
            '<div><div class="upgrade-name">' + b.name +
            '</div><div class="upgrade-desc">' + b.systemName + " · " + b.biome + " Biome</div></div>";
          modalBody.appendChild(row);
        });
      }

      const resetRow = document.createElement("div");
      resetRow.style.marginTop = "10px";
      resetRow.style.display = "flex";
      resetRow.style.justifyContent = "flex-end";
      const resetBtn = document.createElement("button");
      resetBtn.className = "modal-close";
      resetBtn.textContent = "Reset Save Progress";
      resetBtn.onclick = function () {
        localStorage.removeItem(SAVE_KEY);
        state = createDefaultState();
        drones = [];
        closeModal();
        enterSystem("sys-0", true);
        showToast("Save reset — fresh expedition started!", "");
      };
      resetRow.appendChild(resetBtn);
      modalBody.appendChild(resetRow);
    }
  }

  function drawGalaxyMapCanvas(c) {
    const g = c.getContext("2d");
    const w = c.width;
    const h = c.height;
    g.clearRect(0, 0, w, h);
    const cur = currentSystem.meta;
    const scale = 30;
    const ox = w / 2 - cur.gx * scale;
    const oy = h / 2 - cur.gy * scale;

    // Warp range circle
    g.strokeStyle = "rgba(167, 139, 250, 0.35)";
    g.setLineDash([5, 5]);
    g.beginPath();
    g.arc(w / 2, h / 2, getWarpRange() * scale, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);

    // Star nodes
    galaxySystems.forEach(function (sys) {
      const sx = ox + sys.gx * scale;
      const sy = oy + sys.gy * scale;
      const star = World.STAR_CLASSES[sys.starClass % World.STAR_CLASSES.length];
      const dist = Math.hypot(sys.gx - cur.gx, sys.gy - cur.gy);
      if (dist <= getWarpRange() + 0.01 && sys.id !== cur.id) {
        g.strokeStyle = "rgba(56, 232, 255, 0.25)";
        g.beginPath();
        g.moveTo(w / 2, h / 2);
        g.lineTo(sx, sy);
        g.stroke();
      }
      g.fillStyle = star.color;
      g.beginPath();
      g.arc(sx, sy, sys.id === cur.id ? 7 : 5, 0, Math.PI * 2);
      g.fill();
      if (sys.id === cur.id) {
        g.strokeStyle = "#34d399";
        g.lineWidth = 2;
        g.beginPath();
        g.arc(sx, sy, 12, 0, Math.PI * 2);
        g.stroke();
      }
      g.fillStyle = "#dbeafe";
      g.font = "11px sans-serif";
      g.fillText(sys.name, sx + 9, sy + 4);
    });
  }

  function warpToSystem(sysId) {
    warpAnim = 1.0;
    transitionFlash = 0.9;
    AudioFX.warp();
    enterSystem(sysId, true);
  }

  // =========================
  // HUD UPDATES & BUTTON WIRING
  // =========================
  function updateHUD() {
    document.getElementById("sysName").textContent = currentSystem.meta.name;
    const sub =
      mode === "interior"
        ? "Ship Interior · Aethelred-01"
        : mode === "surface" && landedBody
        ? landedBody.name + " · " + landedBody.biome.label + " Surface"
        : currentSystem.star.name + " · Deep Space";
    document.getElementById("locSub").textContent = sub;

    document.getElementById("valUnits").textContent = Math.floor(state.units);
    document.getElementById("valFe").textContent = Math.floor(state.res.ferrite);
    document.getElementById("valC").textContent = Math.floor(state.res.carbon);
    document.getElementById("valCo").textContent = Math.floor(state.res.cobalt);
    document.getElementById("valAu").textContent = Math.floor(state.res.gold);
    document.getElementById("valWarp").textContent = state.warpCells;

    const shPct = Math.max(0, Math.min(100, (player.shield / getMaxShield()) * 100));
    const cgPct = Math.max(0, Math.min(100, (getTotalCargo() / getMaxCargo()) * 100));
    document.getElementById("shieldFill").style.width = shPct + "%";
    document.getElementById("cargoFill").style.width = cgPct + "%";

    const boostBtn = document.getElementById("btnBoost");
    boostBtn.classList.toggle("active", boost);

    const landBtn = document.getElementById("btnLand");
    const act = getContextAction();
    if (mode === "interior") {
      landBtn.innerHTML = 'Exit Ship <span class="kbd-hint">E</span>';
      landBtn.className = "action-btn interior-exit";
    } else if (mode === "surface") {
      landBtn.innerHTML = 'Takeoff <span class="kbd-hint">E</span>';
      landBtn.className = "action-btn land ready";
    } else if (isNearStation()) {
      landBtn.innerHTML = 'Dock <span class="kbd-hint">E</span>';
      landBtn.className = "action-btn land ready";
    } else if (getNearbyBody()) {
      landBtn.innerHTML = 'Land <span class="kbd-hint">E</span>';
      landBtn.className = "action-btn land ready";
    } else {
      landBtn.innerHTML = 'Land <span class="kbd-hint">E</span>';
      landBtn.className = "action-btn land";
    }

    const prompt = document.getElementById("contextPrompt");
    if (act && started && !activeModal) {
      prompt.textContent = act.label;
      prompt.classList.add("show");
    } else {
      prompt.classList.remove("show");
    }

    document.getElementById("radarLabel").textContent =
      mode === "interior" ? "INTERIOR" : mode === "surface" ? "SURFACE" : "ORBITAL";
    document.getElementById("joyAimBase").style.display = mode === "interior" ? "none" : "block";
    document.getElementById("btnScan").style.display = mode === "interior" ? "none" : "inline-flex";
    document.getElementById("btnBoost").style.display = mode === "interior" ? "none" : "inline-flex";
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(function () {});
    } else {
      if (document.exitFullscreen) document.exitFullscreen().catch(function () {});
    }
  }

  document.getElementById("launchBtn").addEventListener("click", function () {
    started = true;
    AudioFX.unlock();
    AudioFX.takeoff();
    document.getElementById("titleOverlay").classList.add("hidden");
    showToast("Welcome aboard Aethelred-01! Press Q to Scan or fly toward Terra Nova.", "green");
    updateHUD();
  });

  document.getElementById("btnUpgrades").addEventListener("click", function () {
    upgradeTab = "upgrades";
    openModal("upgrades");
  });
  document.getElementById("btnGalaxy").addEventListener("click", function () {
    openModal("galaxy");
  });
  document.getElementById("btnLog").addEventListener("click", function () {
    openModal("log");
  });
  document.getElementById("btnInterior").addEventListener("click", toggleInterior);
  document.getElementById("btnMute").addEventListener("click", function () {
    const m = AudioFX.setMuted(!AudioFX.isMuted());
    document.getElementById("btnMute").textContent = m ? "Muted" : "Audio";
  });
  document.getElementById("btnFS").addEventListener("click", toggleFullscreen);

  document.getElementById("btnScan").addEventListener("click", triggerScan);
  document.getElementById("btnBoost").addEventListener("click", function () {
    AudioFX.unlock();
    boost = !boost;
    if (boost) AudioFX.boost();
    updateHUD();
  });
  document.getElementById("btnLand").addEventListener("click", function () {
    const act = getContextAction();
    if (act) act.run();
    else toggleLanding();
  });
  document.getElementById("contextPrompt").addEventListener("click", function () {
    const act = getContextAction();
    if (act) act.run();
  });

  // =========================
  // LASER & DRONES LOGIC
  // =========================
  function distToSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    let t = lenSq === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / lenSq;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  function updateAndDrawLaser(dt) {
    if (mode === "interior" || activeModal || !started) {
      AudioFX.stopLaser();
      return;
    }

    const firing = aimJoy.holding || mouse.down;
    if (!firing) {
      AudioFX.stopLaser();
      return;
    }

    AudioFX.startLaser(mode === "surface");

    const sx = window.innerWidth / 2;
    const sy = window.innerHeight / 2;
    let dx, dy;
    if (aimJoy.holding && Math.hypot(aimJoy.x, aimJoy.y) > 0.08) {
      const m = Math.hypot(aimJoy.x, aimJoy.y);
      dx = aimJoy.x / m;
      dy = aimJoy.y / m;
    } else if (mouse.down) {
      const mdx = mouse.x - sx;
      const mdy = mouse.y - sy;
      const m = Math.hypot(mdx, mdy) || 1;
      dx = mdx / m;
      dy = mdy / m;
    } else {
      dx = Math.cos(player.angle);
      dy = Math.sin(player.angle);
    }

    player.angle = Math.atan2(dy, dx);

    const maxLen = getLaserRange();
    let hitDist = maxLen;
    let hitObj = null;
    const targets = mode === "surface" && surfaceData ? surfaceData.props : getNearbyAsteroids();

    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      if (t.kind === "artifact") continue;
      const tx = t.x - player.x + sx;
      const ty = t.y - player.y + sy;
      const d = distToSegment(tx, ty, sx, sy, sx + dx * maxLen, sy + dy * maxLen);
      if (d < t.r + 4) {
        const dd = Math.hypot(tx - sx, ty - sy);
        if (dd < hitDist) {
          hitDist = dd;
          hitObj = t;
        }
      }
    }

    const ex = sx + dx * hitDist;
    const ey = sy + dy * hitDist;

    if (hitObj) {
      hitObj.hp -= getLaserDamage() * (dt * 60);
      if (Math.random() < 0.45) {
        spawnBurst(player.x + dx * hitDist, player.y + dy * hitDist, getResColor(hitObj.resource), 1);
      }
      if (hitObj.hp <= 0) {
        const yieldAmt = Math.round((hitObj.yieldAmt || 6) * getYieldMult());
        addResource(hitObj.resource || "ferrite", yieldAmt, hitObj.x, hitObj.y);
        if (mode === "surface") fragmentTarget(hitObj, surfaceData.props);
        else fragmentTarget(hitObj, null);
        updateHUD();
      }
    }

    // Draw glowing beam
    ctx.save();
    ctx.lineCap = "round";
    ctx.strokeStyle = mode === "surface" ? "rgba(52, 211, 153, 0.35)" : "rgba(251, 113, 133, 0.35)";
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    ctx.strokeStyle = mode === "surface" ? "#6ee7b7" : "#fda4af";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    if (hitObj) {
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(ex, ey, 5 + Math.random() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function updateDrones(dt) {
    if (mode === "interior" || drones.length === 0) return;
    const targets = mode === "surface" && surfaceData ? surfaceData.props : getNearbyAsteroids();
    const sx0 = window.innerWidth / 2;
    const sy0 = window.innerHeight / 2;

    for (let i = 0; i < drones.length; i++) {
      const d = drones[i];
      let target = null;
      let best = 650;
      for (let j = 0; j < targets.length; j++) {
        const t = targets[j];
        if (t.kind === "artifact") continue;
        const dist = Math.hypot(t.x - d.x, t.y - d.y);
        if (dist < best) {
          best = dist;
          target = t;
        }
      }

      if (!target) {
        // Orbit player smoothly
        const oa = timeSec * 1.4 + i * 2.1;
        const gx = player.x + Math.cos(oa) * 95;
        const gy = player.y + Math.sin(oa) * 95;
        d.x += (gx - d.x) * 0.04;
        d.y += (gy - d.y) * 0.04;
        continue;
      }

      const dx = target.x - d.x;
      const dy = target.y - d.y;
      const len = Math.hypot(dx, dy) || 1;
      if (len > 190) {
        d.x += (dx / len) * 3.1 * (dt * 60);
        d.y += (dy / len) * 3.1 * (dt * 60);
      } else {
        target.hp -= 0.45 * (dt * 60);
        ctx.strokeStyle = "#fb923c";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(d.x - player.x + sx0, d.y - player.y + sy0);
        ctx.lineTo(target.x - player.x + sx0, target.y - player.y + sy0);
        ctx.stroke();

        if (target.hp <= 0) {
          addResource(target.resource || "ferrite", Math.round((target.yieldAmt || 5) * 0.8), target.x, target.y);
          if (mode === "surface") fragmentTarget(target, surfaceData.props);
          else fragmentTarget(target, null);
        }
      }
    }
  }

  // =========================
  // RENDERING HELPERS
  // =========================
  function drawSpaceBackground(w, h) {
    ctx.fillStyle = "#04070f";
    ctx.fillRect(0, 0, w, h);

    // Nebula glows
    const neb = currentSystem.star.nebula;
    const g1 = ctx.createRadialGradient(w * 0.25, h * 0.3, 20, w * 0.25, h * 0.3, w * 0.65);
    g1.addColorStop(0, neb[0]);
    g1.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, w, h);

    const g2 = ctx.createRadialGradient(w * 0.8, h * 0.72, 20, w * 0.8, h * 0.72, w * 0.55);
    g2.addColorStop(0, neb[1]);
    g2.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, w, h);

    // Parallax stars
    for (let i = 0; i < bgStars.length; i++) {
      const s = bgStars[i];
      let sx = ((s.x - player.x * s.depth) % w + w) % w;
      let sy = ((s.y - player.y * s.depth) % h + h) % h;
      const alpha = 0.45 + 0.45 * Math.sin(timeSec * 2 + s.twinkle);
      ctx.fillStyle = "rgba(225, 240, 255, " + alpha.toFixed(2) + ")";
      if (warpAnim > 0.05) {
        ctx.strokeStyle = "rgba(180, 235, 255, " + (warpAnim * 0.8).toFixed(2) + ")";
        ctx.lineWidth = s.r;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + (sx - w / 2) * warpAnim * 0.35, sy + (sy - h / 2) * warpAnim * 0.35);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(sx, sy, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawPlanetBody(b, w, h) {
    const sx = b.x - player.x + w / 2;
    const sy = b.y - player.y + h / 2;
    if (sx < -b.r * 2.5 || sx > w + b.r * 2.5 || sy < -b.r * 2.5 || sy > h + b.r * 2.5) return;

    // Back ring half
    if (b.hasRings) {
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(b.ringTilt);
      ctx.strokeStyle = b.ringColor;
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.ellipse(0, 0, b.r * 1.65, b.r * 0.42, 0, Math.PI, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Atmosphere halo
    const atmo = ctx.createRadialGradient(sx, sy, b.r * 0.85, sx, sy, b.r * 1.32);
    atmo.addColorStop(0, b.biome.atmo);
    atmo.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = atmo;
    ctx.beginPath();
    ctx.arc(sx, sy, b.r * 1.32, 0, Math.PI * 2);
    ctx.fill();

    // Planet sphere with lighting gradient
    const grad = ctx.createRadialGradient(sx - b.r * 0.35, sy - b.r * 0.35, b.r * 0.12, sx, sy, b.r);
    grad.addColorStop(0, b.color2);
    grad.addColorStop(0.65, b.color);
    grad.addColorStop(1, "#060a14");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(sx, sy, b.r, 0, Math.PI * 2);
    ctx.fill();

    // Subtle cloud/biome bands clipped to sphere
    ctx.save();
    ctx.beginPath();
    ctx.arc(sx, sy, b.r, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.fillRect(sx - b.r, sy - b.r * 0.45, b.r * 2, b.r * 0.16);
    ctx.fillRect(sx - b.r, sy + b.r * 0.18, b.r * 2, b.r * 0.12);
    ctx.restore();

    // Front ring half
    if (b.hasRings) {
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(b.ringTilt);
      ctx.strokeStyle = b.ringColor;
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.ellipse(0, 0, b.r * 1.65, b.r * 0.42, 0, 0, Math.PI);
      ctx.stroke();
      ctx.restore();
    }

    // Label
    const disc = !!state.discoveredBodies[b.id];
    ctx.fillStyle = "#eef6ff";
    ctx.font = "700 13px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(b.name, sx, sy - b.r - 16);
    ctx.fillStyle = disc ? "#34d399" : "#93adc9";
    ctx.font = "600 11px sans-serif";
    ctx.fillText(disc ? b.biome.label + " · Cataloged" : "Uncharted · Press Q to Scan", sx, sy - b.r - 3);
    ctx.textAlign = "left";
  }

  function drawSpaceStation(w, h) {
    const st = currentSystem.station;
    const sx = st.x - player.x + w / 2;
    const sy = st.y - player.y + h / 2;
    if (sx < -200 || sx > w + 200 || sy < -200 || sy > h + 200) return;

    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(timeSec * 0.25);
    ctx.strokeStyle = "#38e8ff";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, st.r * 0.72, 0, Math.PI * 2);
    ctx.stroke();

    // Spokes & octagonal core
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 16, Math.sin(a) * 16);
      ctx.lineTo(Math.cos(a) * st.r * 0.9, Math.sin(a) * st.r * 0.9);
      ctx.stroke();
    }
    ctx.fillStyle = "#1e293b";
    ctx.beginPath();
    ctx.arc(0, 0, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#fbbf24";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = "#fbbf24";
    ctx.font = "700 12px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(st.name + " (Trade +30%)", sx, sy - st.r - 8);
    ctx.textAlign = "left";
  }

  function drawBlackHoles(w, h) {
    for (let i = 0; i < currentSystem.blackholes.length; i++) {
      const b = currentSystem.blackholes[i];
      const sx = b.x - player.x + w / 2;
      const sy = b.y - player.y + h / 2;
      if (sx < -300 || sx > w + 300 || sy < -300 || sy > h + 300) continue;

      const g = ctx.createRadialGradient(sx, sy, b.r * 0.4, sx, sy, b.r * 2.1);
      g.addColorStop(0, "rgba(0,0,0,1)");
      g.addColorStop(0.45, "rgba(167, 139, 250, 0.75)");
      g.addColorStop(0.75, "rgba(56, 232, 255, 0.25)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(sx, sy, b.r * 2.1, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#000000";
      ctx.beginPath();
      ctx.arc(sx, sy, b.r * 0.65, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#c084fc";
      ctx.font = "700 11px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Singularity (Warp Anomaly)", sx, sy - b.r - 12);
      ctx.textAlign = "left";
    }
  }

  function drawWaypoints(w, h) {
    if (mode === "interior") return;
    const markers = [];
    if (mode === "space") {
      markers.push({ x: currentSystem.station.x, y: currentSystem.station.y, label: "Station", color: "#fbbf24" });
      for (let i = 0; i < currentSystem.planets.length; i++) {
        const p = currentSystem.planets[i];
        markers.push({
          x: p.x,
          y: p.y,
          label: p.name,
          color: state.discoveredBodies[p.id] ? "#34d399" : "#38e8ff"
        });
      }
    } else if (mode === "surface" && surfaceData) {
      markers.push({ x: 0, y: 0, label: "Aethelred-01", color: "#fbbf24" });
      for (let i = 0; i < surfaceData.props.length; i++) {
        const p = surfaceData.props[i];
        if (p.kind === "artifact" && !state.claimedArtifacts[p.id]) {
          markers.push({ x: p.x, y: p.y, label: p.name, color: "#38e8ff" });
        }
      }
    }

    const pad = 42;
    for (let i = 0; i < markers.length; i++) {
      const m = markers[i];
      const dx = m.x - player.x;
      const dy = m.y - player.y;
      const sx = dx + w / 2;
      const sy = dy + h / 2;
      if (sx > pad && sx < w - pad && sy > pad + 45 && sy < h - pad) continue;

      const ang = Math.atan2(dy, dx);
      const dist = Math.round(Math.hypot(dx, dy));
      const ex = Math.max(pad, Math.min(w - pad, w / 2 + Math.cos(ang) * (w * 0.45)));
      const ey = Math.max(pad + 54, Math.min(h - pad - 20, h / 2 + Math.sin(ang) * (h * 0.42)));

      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate(ang);
      ctx.fillStyle = m.color;
      ctx.beginPath();
      ctx.moveTo(9, 0);
      ctx.lineTo(-6, -5);
      ctx.lineTo(-6, 5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = m.color;
      ctx.font = "600 10px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(m.label + " " + dist + "m", ex, ey + 16);
      ctx.textAlign = "left";
    }
  }

  function drawSurface(w, h, dt) {
    const biome = landedBody.biome;
    ctx.fillStyle = biome.ground;
    ctx.fillRect(0, 0, w, h);

    const ox = w / 2 - player.x;
    const oy = h / 2 - player.y;

    // Terrain patches
    ctx.fillStyle = biome.groundPatch;
    for (let i = 0; i < surfaceData.patches.length; i++) {
      const p = surfaceData.patches[i];
      ctx.save();
      ctx.translate(p.x + ox, p.y + oy);
      ctx.rotate(p.rot);
      ctx.beginPath();
      ctx.ellipse(0, 0, p.rx, p.ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Pools / lava / ice lakes
    ctx.fillStyle = biome.poolColor;
    ctx.globalAlpha = 0.45;
    for (let i = 0; i < surfaceData.pools.length; i++) {
      const p = surfaceData.pools[i];
      ctx.save();
      ctx.translate(p.x + ox, p.y + oy);
      ctx.rotate(p.rot);
      ctx.beginPath();
      ctx.ellipse(0, 0, p.rx, p.ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;

    // Landing pad & Parked Aethelred-01 ship at (0,0)
    ctx.strokeStyle = "rgba(56, 232, 255, 0.35)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(ox, oy, 54, 0, Math.PI * 2);
    ctx.stroke();

    ctx.save();
    ctx.translate(ox, oy);
    if (shipImg.complete && shipImg.naturalWidth > 0) {
      ctx.drawImage(shipImg, -36, -36, 72, 72);
    } else {
      ctx.fillStyle = "#38e8ff";
      ctx.beginPath();
      ctx.moveTo(0, -24);
      ctx.lineTo(18, 20);
      ctx.lineTo(-18, 20);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Surface props (Flora, Minerals, Artifacts)
    for (let i = 0; i < surfaceData.props.length; i++) {
      const p = surfaceData.props[i];
      const sx = p.x + ox;
      const sy = p.y + oy;
      if (sx < -80 || sx > w + 80 || sy < -80 || sy > h + 80) continue;

      if (p.kind === "artifact") {
        const claimed = !!state.claimedArtifacts[p.id];
        ctx.save();
        ctx.translate(sx, sy);
        ctx.strokeStyle = claimed ? "#64748b" : "#38e8ff";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, p.r + 6 + Math.sin(timeSec * 3) * 3, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = claimed ? "#334155" : "#0ea5e9";
        ctx.beginPath();
        ctx.moveTo(0, -p.r);
        ctx.lineTo(p.r * 0.72, 0);
        ctx.lineTo(0, p.r);
        ctx.lineTo(-p.r * 0.72, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else if (p.kind === "flora") {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(sx, sy, p.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.28)";
        ctx.beginPath();
        ctx.arc(sx - p.r * 0.25, sy - p.r * 0.25, p.r * 0.35, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Mineral cluster
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(sx, sy - p.r);
        ctx.lineTo(sx + p.r * 0.85, sy - p.r * 0.2);
        ctx.lineTo(sx + p.r * 0.55, sy + p.r * 0.85);
        ctx.lineTo(sx - p.r * 0.7, sy + p.r * 0.75);
        ctx.lineTo(sx - p.r * 0.9, sy - p.r * 0.25);
        ctx.closePath();
        ctx.fill();
      }

      // Unscanned indicator diamond
      if (p.scanUnits > 0 && !state.discoveredSpecies[p.speciesKey]) {
        ctx.strokeStyle = "rgba(56, 232, 255, 0.7)";
        ctx.lineWidth = 1.5;
        ctx.strokeRect(sx - 5, sy - p.r - 14, 10, 10);
      }

      // HP bar when damaged
      if (p.hp < p.maxHp && p.kind !== "artifact") {
        ctx.fillStyle = "rgba(0,0,0,0.6)";
        ctx.fillRect(sx - p.r, sy - p.r - 10, p.r * 2, 4);
        ctx.fillStyle = "#34d399";
        ctx.fillRect(sx - p.r, sy - p.r - 10, p.r * 2 * Math.max(0, p.hp / p.maxHp), 4);
      }
    }

    // Ambient biome particles (snow, spores, ash)
    ctx.fillStyle = biome.particleColor;
    for (let i = 0; i < ambientDust.length; i++) {
      const d = ambientDust[i];
      d.x = ((d.x + d.vx * dt) % w + w) % w;
      d.y = ((d.y + d.vy * dt) % h + h) % h;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawInterior(w, h) {
    ctx.fillStyle = "#060b16";
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w / 2 - player.x, h / 2 - player.y);

    // Hull floor
    ctx.fillStyle = "#111b2e";
    ctx.fillRect(-450, -300, 900, 600);

    // Subtle deck grid
    ctx.strokeStyle = "rgba(56, 232, 255, 0.06)";
    ctx.lineWidth = 1;
    for (let x = -450; x <= 450; x += 50) {
      ctx.beginPath();
      ctx.moveTo(x, -300);
      ctx.lineTo(x, 300);
      ctx.stroke();
    }
    for (let y = -300; y <= 300; y += 50) {
      ctx.beginPath();
      ctx.moveTo(-450, y);
      ctx.lineTo(450, y);
      ctx.stroke();
    }

    // Walls
    ctx.fillStyle = "#334155";
    for (let i = 0; i < interiorWalls.length; i++) {
      const wl = interiorWalls[i];
      ctx.fillRect(wl.x, wl.y, wl.w, wl.h);
    }

    // Room labels
    for (let i = 0; i < interiorRooms.length; i++) {
      const rm = interiorRooms[i];
      ctx.fillStyle = "rgba(255,255,255,0.65)";
      ctx.font = "800 16px sans-serif";
      ctx.fillText(rm.label, rm.x, rm.y);
      ctx.fillStyle = "rgba(147,173,201,0.6)";
      ctx.font = "600 11px sans-serif";
      ctx.fillText(rm.sub, rm.x, rm.y + 16);
    }

    // Interactive terminals
    for (let i = 0; i < interiorTerminals.length; i++) {
      const t = interiorTerminals[i];
      ctx.fillStyle = t.color;
      ctx.fillRect(t.x, t.y, t.w, t.h);
      ctx.fillStyle = "#ffffff";
      ctx.font = "700 12px sans-serif";
      ctx.fillText(t.label, t.x - 10, t.y - 8);
    }

    // Player explorer
    ctx.fillStyle = "#38e8ff";
    ctx.beginPath();
    ctx.arc(player.x, player.y, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#a5f3fc";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(player.x, player.y, 20, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }

  function drawRadar() {
    const rw = radarCanvas.width;
    const rh = radarCanvas.height;
    const cx = rw / 2;
    const cy = rh / 2;
    rctx.clearRect(0, 0, rw, rh);

    // Rings
    rctx.strokeStyle = "rgba(56, 232, 255, 0.2)";
    rctx.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
      rctx.beginPath();
      rctx.arc(cx, cy, i * 24, 0, Math.PI * 2);
      rctx.stroke();
    }

    // Sweep line
    radarAngle = (radarAngle + 0.03) % (Math.PI * 2);
    rctx.strokeStyle = "rgba(56, 232, 255, 0.45)";
    rctx.beginPath();
    rctx.moveTo(cx, cy);
    rctx.lineTo(cx + Math.cos(radarAngle) * 74, cy + Math.sin(radarAngle) * 74);
    rctx.stroke();

    if (mode === "interior") {
      rctx.fillStyle = "#38e8ff";
      rctx.beginPath();
      rctx.arc(cx, cy, 4, 0, Math.PI * 2);
      rctx.fill();
      return;
    }

    const scale = mode === "surface" ? 0.045 : 0.024;
    const items = mode === "surface" && surfaceData ? surfaceData.props : getNearbyAsteroids();

    for (let i = 0; i < items.length; i++) {
      const a = items[i];
      const rx = (a.x - player.x) * scale;
      const ry = (a.y - player.y) * scale;
      if (Math.hypot(rx, ry) < 72) {
        rctx.fillStyle = a.kind === "artifact" ? "#38e8ff" : a.kind === "flora" ? "#34d399" : "#94a3b8";
        rctx.fillRect(cx + rx - 1, cy + ry - 1, a.kind === "artifact" ? 4 : 2, a.kind === "artifact" ? 4 : 2);
      }
    }

    if (mode === "space") {
      // Space station
      const stx = (currentSystem.station.x - player.x) * scale;
      const sty = (currentSystem.station.y - player.y) * scale;
      if (Math.hypot(stx, sty) < 72) {
        rctx.fillStyle = "#fbbf24";
        rctx.fillRect(cx + stx - 3, cy + sty - 3, 6, 6);
      }
      // Planets
      const bodies = getAllSpaceBodies();
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        const rx = (b.x - player.x) * scale;
        const ry = (b.y - player.y) * scale;
        if (Math.hypot(rx, ry) < 72) {
          rctx.fillStyle = b.color;
          rctx.beginPath();
          rctx.arc(cx + rx, cy + ry, b.isMoon ? 2.5 : 4.5, 0, Math.PI * 2);
          rctx.fill();
        }
      }
      // Black holes
      for (let i = 0; i < currentSystem.blackholes.length; i++) {
        const bh = currentSystem.blackholes[i];
        const rx = (bh.x - player.x) * scale;
        const ry = (bh.y - player.y) * scale;
        if (Math.hypot(rx, ry) < 72) {
          rctx.fillStyle = "#c084fc";
          rctx.beginPath();
          rctx.arc(cx + rx, cy + ry, 4, 0, Math.PI * 2);
          rctx.fill();
        }
      }
    } else {
      // Parked ship marker on surface radar
      const sx = (0 - player.x) * scale;
      const sy = (0 - player.y) * scale;
      if (Math.hypot(sx, sy) < 72) {
        rctx.fillStyle = "#fbbf24";
        rctx.fillRect(cx + sx - 3, cy + sy - 3, 6, 6);
      }
    }

    // Player dot
    rctx.fillStyle = "#ffffff";
    rctx.beginPath();
    rctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
    rctx.fill();
  }

  // =========================
  // MAIN LOOP
  // =========================
  let lastTime = performance.now();
  let hudTick = 0;

  function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    timeSec += dt;

    if (scanCooldown > 0) scanCooldown = Math.max(0, scanCooldown - dt);
    if (screenShake > 0) screenShake = Math.max(0, screenShake - dt * 18);
    if (transitionFlash > 0) transitionFlash = Math.max(0, transitionFlash - dt * 1.9);
    if (warpAnim > 0) warpAnim = Math.max(0, warpAnim - dt * 1.1);

    // Passive shield regen
    const maxSh = getMaxShield();
    if (player.shield < maxSh) {
      player.shield = Math.min(maxSh, player.shield + 4 * dt);
    }

    // Update orbiting moons
    if (currentSystem) {
      for (let i = 0; i < currentSystem.planets.length; i++) {
        const p = currentSystem.planets[i];
        for (let m = 0; m < p.moons.length; m++) {
          const mn = p.moons[m];
          mn.orbitAngle += mn.orbitSpeed * (dt * 60);
          mn.x = p.x + Math.cos(mn.orbitAngle) * mn.orbitDist;
          mn.y = p.y + Math.sin(mn.orbitAngle) * mn.orbitDist;
        }
      }
    }

    // Movement input
    if (started && !activeModal) {
      let mx = moveJoy.x;
      let my = moveJoy.y;
      if (keys["w"] || keys["arrowup"]) my -= 1;
      if (keys["s"] || keys["arrowdown"]) my += 1;
      if (keys["a"] || keys["arrowleft"]) mx -= 1;
      if (keys["d"] || keys["arrowright"]) mx += 1;

      const mag = Math.hypot(mx, my);
      if (mag > 1) {
        mx /= mag;
        my /= mag;
      }

      const speedMult = 1 + (state.upgrades.thrusters - 1) * 0.22;

      if (mode === "interior") {
        const spd = 3.4 * (dt * 60);
        const nx = player.x + mx * spd;
        const ny = player.y + my * spd;
        if (canMoveInterior(nx, player.y)) player.x = nx;
        if (canMoveInterior(player.x, ny)) player.y = ny;
      } else {
        const baseSpd = mode === "surface" ? 3.8 : 4.2;
        const topSpd = baseSpd * speedMult * (boost ? 2.05 : 1);
        player.vx += (mx * topSpd - player.vx) * 0.16;
        player.vy += (my * topSpd - player.vy) * 0.16;
        player.x += player.vx * (dt * 60);
        player.y += player.vy * (dt * 60);

        if (Math.hypot(mx, my) > 0.08 && !aimJoy.holding && !mouse.down) {
          player.angle = Math.atan2(my, mx);
        }

        // Thruster exhaust particles in space
        if (mode === "space" && (Math.hypot(player.vx, player.vy) > 1.2 || boost) && Math.random() < (boost ? 0.85 : 0.4)) {
          const backX = player.x - Math.cos(player.angle) * 28;
          const backY = player.y - Math.sin(player.angle) * 28;
          particles.push({
            x: backX + (Math.random() - 0.5) * 8,
            y: backY + (Math.random() - 0.5) * 8,
            vx: -Math.cos(player.angle) * (boost ? 3.5 : 1.5),
            vy: -Math.sin(player.angle) * (boost ? 3.5 : 1.5),
            life: 0.3,
            maxLife: 0.3,
            r: boost ? 4 : 2.5,
            color: boost ? "#38e8ff" : "#fb923c"
          });
        }

        // Black hole gravity & singularity warp
        if (mode === "space") {
          const resist = 1 - (state.upgrades.shields - 1) * 0.12;
          for (let i = 0; i < currentSystem.blackholes.length; i++) {
            const b = currentSystem.blackholes[i];
            const dx = b.x - player.x;
            const dy = b.y - player.y;
            const dist = Math.hypot(dx, dy);
            if (dist < b.r * 4.5 && dist > 1) {
              player.x += dx * 0.0014 * resist * (dt * 60);
              player.y += dy * 0.0014 * resist * (dt * 60);
            }
            if (dist < b.r * 0.58) {
              // Singularity warp to a different random star system!
              const others = galaxySystems.filter(function (s) { return s.id !== currentSystem.meta.id; });
              const pick = others[Math.floor(Math.random() * others.length)];
              player.shield = Math.max(20, player.shield - 25 * resist);
              showToast("Singularity Jump! Warped to " + pick.name + "!", "violet");
              warpToSystem(pick.id);
              break;
            }
          }
        }
      }
    }

    // Passive extractor income
    const exts = getCurrentExtractors();
    for (let i = 0; i < exts.length; i++) {
      addResource(exts[i].resType || "ferrite", 0.35 * dt);
    }

    // Render scene
    const w = window.innerWidth;
    const h = window.innerHeight;
    ctx.save();
    if (screenShake > 0.2) {
      ctx.translate((Math.random() - 0.5) * screenShake, (Math.random() - 0.5) * screenShake);
    }

    if (mode === "interior") {
      drawInterior(w, h);
    } else if (mode === "surface" && surfaceData) {
      drawSurface(w, h, dt);
    } else {
      drawSpaceBackground(w, h);
      drawBlackHoles(w, h);
      const bodies = getAllSpaceBodies();
      for (let i = 0; i < bodies.length; i++) drawPlanetBody(bodies[i], w, h);
      drawSpaceStation(w, h);

      // Asteroids
      const asts = getNearbyAsteroids();
      for (let i = 0; i < asts.length; i++) {
        const a = asts[i];
        a.x += a.vx * (dt * 60);
        a.y += a.vy * (dt * 60);
        a.rot += a.vrot * (dt * 60);
        const sx = a.x - player.x + w / 2;
        const sy = a.y - player.y + h / 2;
        if (sx < -80 || sx > w + 80 || sy < -80 || sy > h + 80) continue;

        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(a.rot);
        ctx.fillStyle = "#475569";
        ctx.strokeStyle = getResColor(a.resource);
        ctx.lineWidth = a.resource === "ferrite" ? 1.2 : 2;
        ctx.beginPath();
        for (let v = 0; v < a.verts.length; v++) {
          if (v === 0) ctx.moveTo(a.verts[v].x, a.verts[v].y);
          else ctx.lineTo(a.verts[v].x, a.verts[v].y);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        if (a.hp < a.maxHp) {
          ctx.fillStyle = "rgba(0,0,0,0.6)";
          ctx.fillRect(sx - a.r, sy - a.r - 10, a.r * 2, 4);
          ctx.fillStyle = "#34d399";
          ctx.fillRect(sx - a.r, sy - a.r - 10, a.r * 2 * Math.max(0, a.hp / a.maxHp), 4);
        }
      }
    }

    // Extractors & Drones (space & surface)
    if (mode !== "interior") {
      for (let i = 0; i < exts.length; i++) {
        const ex = exts[i];
        const sx = ex.x - player.x + w / 2;
        const sy = ex.y - player.y + h / 2;
        ctx.fillStyle = "#10b981";
        ctx.fillRect(sx - 8, sy - 8, 16, 16);
        ctx.strokeStyle = "#a7f3d0";
        ctx.lineWidth = 2;
        ctx.strokeRect(sx - 8, sy - 8, 16, 16);
      }

      updateDrones(dt);
      for (let i = 0; i < drones.length; i++) {
        const d = drones[i];
        const sx = d.x - player.x + w / 2;
        const sy = d.y - player.y + h / 2;
        ctx.fillStyle = "#fb923c";
        ctx.beginPath();
        ctx.arc(sx, sy, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#fef3c7";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      // Laser
      updateAndDrawLaser(dt);

      // Player ship or explorer
      ctx.save();
      ctx.translate(w / 2, h / 2);
      if (mode === "space") {
        ctx.rotate(player.angle + Math.PI / 2);
        if (shipImg.complete && shipImg.naturalWidth > 0) {
          ctx.drawImage(shipImg, -34, -34, 68, 68);
        } else {
          ctx.fillStyle = "#38e8ff";
          ctx.beginPath();
          ctx.moveTo(0, -18);
          ctx.lineTo(13, 15);
          ctx.lineTo(-13, 15);
          ctx.closePath();
          ctx.fill();
        }
        if (boost) {
          ctx.fillStyle = "#38e8ff";
          ctx.beginPath();
          ctx.moveTo(-7, 26);
          ctx.lineTo(0, 48 + Math.random() * 12);
          ctx.lineTo(7, 26);
          ctx.closePath();
          ctx.fill();
        }
      } else {
        // Explorer suit on planet surface
        ctx.fillStyle = "#38e8ff";
        ctx.beginPath();
        ctx.arc(0, 0, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2.5;
        ctx.stroke();
        // Helmet visor direction
        ctx.fillStyle = "#02101d";
        ctx.beginPath();
        ctx.arc(Math.cos(player.angle) * 5, Math.sin(player.angle) * 5, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Scan sonar waves
      for (let i = scanWaves.length - 1; i >= 0; i--) {
        const sw = scanWaves[i];
        sw.r += sw.maxR * 1.45 * dt;
        sw.life = Math.max(0, 1 - sw.r / sw.maxR);
        const sx = sw.x - player.x + w / 2;
        const sy = sw.y - player.y + h / 2;
        ctx.strokeStyle = "rgba(56, 232, 255, " + (sw.life * 0.8).toFixed(2) + ")";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(sx, sy, sw.r, 0, Math.PI * 2);
        ctx.stroke();
        if (sw.life <= 0) scanWaves.splice(i, 1);
      }

      // Particles
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx * (dt * 60);
        p.y += p.vy * (dt * 60);
        p.life -= dt;
        if (p.life <= 0) {
          particles.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x - player.x + w / 2, p.y - player.y + h / 2, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Floating pickup / discovery texts
      for (let i = floatTexts.length - 1; i >= 0; i--) {
        const ft = floatTexts[i];
        ft.y -= 28 * dt;
        ft.life -= dt;
        if (ft.life <= 0) {
          floatTexts.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = Math.max(0, ft.life / ft.maxLife);
        ctx.fillStyle = ft.color;
        ctx.font = "800 13px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(ft.text, ft.x - player.x + w / 2, ft.y - player.y + h / 2);
      }
      ctx.globalAlpha = 1;
      ctx.textAlign = "left";

      drawWaypoints(w, h);
    }

    ctx.restore();

    // Transition / warp flash overlay
    if (transitionFlash > 0) {
      ctx.fillStyle = "rgba(180, 240, 255, " + (transitionFlash * 0.55).toFixed(2) + ")";
      ctx.fillRect(0, 0, w, h);
    }

    drawRadar();

    hudTick += dt;
    if (hudTick > 0.14) {
      hudTick = 0;
      updateHUD();
    }

    saveTimer += dt;
    if (saveTimer > 8) {
      saveTimer = 0;
      saveState();
    }
  }

  requestAnimationFrame(loop);

  // Expose minimal debug/test handle for clean inspection
  window.__SPACE_GAME__ = {
    getState: function () { return state; },
    getMode: function () { return mode; },
    getPlayer: function () { return player; },
    getSystem: function () { return currentSystem; },
    triggerScan: triggerScan,
    toggleLanding: toggleLanding,
    toggleInterior: toggleInterior,
    openModal: openModal,
    closeModal: closeModal
  };
})();
