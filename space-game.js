/* Space Colonizer V9.0 — Beyond the Rim (Combat, Missions, Wrap-Around Worlds & Weather) */
(function () {
  "use strict";

  const World = window.SpaceWorld;
  const AudioFX = window.SpaceAudio;
  const SURF_SIZE = World.SURF_SIZE;

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");
  const radarCanvas = document.getElementById("radarCanvas");
  const rctx = radarCanvas.getContext("2d");
  const damageVignette = document.getElementById("damageVignette");

  const SAVE_KEY = "space_colonizer_v8_save";

  const shipImg = new Image();
  shipImg.src = "./Polish_20260516_231834569.png";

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
      id: "cannon",
      name: "Pulse Cannon",
      maxLv: 5,
      desc: "Boosts plasma bolt fire rate and combat damage against Pirates & Sentinels.",
      baseCost: { units: 210, ferrite: 25, cobalt: 12 }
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
      upgrades: { thrusters: 1, cannon: 1, hyperdrive: 1, scanner: 1, laser: 1, shields: 1 },
      systemId: "sys-0",
      discoveredSystems: { "sys-0": true },
      discoveredBodies: {},
      discoveredSpecies: {},
      claimedArtifacts: {},
      extractorsByLoc: {},
      dronesCount: 0,
      totalScans: 0,
      totalMined: 0,
      piratesDestroyed: 0,
      sentinelsDestroyed: 0,
      activeMission: null,
      completedMissions: {}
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
        state.upgrades = Object.assign({ thrusters: 1, cannon: 1, hyperdrive: 1, scanner: 1, laser: 1, shields: 1 }, parsed.upgrades);
        if (!state.completedMissions) state.completedMissions = {};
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

  // Derived stats
  function getMaxCargo() { return 180 + (state.upgrades.shields - 1) * 110; }
  function getTotalCargo() { return Math.floor(state.res.ferrite + state.res.carbon + state.res.cobalt + state.res.gold); }
  function getMaxShield() { return 100 + (state.upgrades.shields - 1) * 35; }
  function getWarpRange() { return 1.6 + (state.upgrades.hyperdrive - 1) * 1.15; }
  function getScanRadius() { return 520 + (state.upgrades.scanner - 1) * 210; }
  function getScanPayoutMult() { return 1 + (state.upgrades.scanner - 1) * 0.45; }
  function getLaserDamage() { return 2.4 + (state.upgrades.laser - 1) * 1.35; }
  function getLaserRange() { return 440 + (state.upgrades.laser - 1) * 90; }
  function getYieldMult() { return 1 + (state.upgrades.laser - 1) * 0.35; }
  function getCannonDamage() { return 18 + (state.upgrades.cannon - 1) * 8; }
  function getCannonCooldown() { return Math.max(0.11, 0.26 - (state.upgrades.cannon - 1) * 0.032); }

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
  let weaponMode = "laser"; // "laser" | "pulse"
  let cannonCd = 0;
  let combatTimer = 0;
  let damageFlash = 0;
  let started = false;
  let activeModal = null;
  let upgradeTab = "upgrades";

  const particles = [];
  const floatTexts = [];
  const scanWaves = [];
  const projectiles = []; // { x, y, vx, vy, fromPlayer, dmg, life, color, r }
  const lootCrates = [];  // { x, y, units, resType, resAmt, warp, life, surface }

  let screenShake = 0;
  let transitionFlash = 0;
  let warpAnim = 0;
  let radarAngle = 0;
  let timeSec = 0;
  let pirateRespawnTimer = 0;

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

  // Dynamic biome weather particles
  const weatherDrops = [];
  for (let i = 0; i < 72; i++) {
    weatherDrops.push({
      x: Math.random() * 1400,
      y: Math.random() * 900,
      phase: Math.random() * Math.PI * 2,
      size: 1.4 + Math.random() * 2.6,
      speed: 0.65 + Math.random() * 0.9
    });
  }

  // Wrap-aware coordinate deltas
  function relX(tx) {
    return mode === "surface" ? World.wrapDelta(tx, player.x, SURF_SIZE) : tx - player.x;
  }
  function relY(ty) {
    return mode === "surface" ? World.wrapDelta(ty, player.y, SURF_SIZE) : ty - player.y;
  }
  function relDist(tx, ty) {
    return Math.hypot(relX(tx), relY(ty));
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
        y: player.y + Math.sin(a) * 90
      });
    }
  }

  function enterSystem(sysId, resetPos) {
    const meta = galaxySystems.find(function (s) { return s.id === sysId; }) || galaxySystems[0];
    state.systemId = meta.id;
    currentSystem = World.generateSystem(meta);
    chunks = new Map();
    projectiles.length = 0;
    lootCrates.length = 0;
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

  // =========================
  // MISSIONS SYSTEM
  // =========================
  function acceptMission(m) {
    state.activeMission = {
      id: m.id,
      systemId: m.systemId,
      type: m.type,
      resType: m.resType || null,
      title: m.title,
      desc: m.desc,
      goal: m.goal,
      progress: 0,
      rewardUnits: m.rewardUnits,
      rewardWarp: m.rewardWarp || 0,
      rewardRes: m.rewardRes || null
    };
    AudioFX.click();
    showToast("Mission Accepted: " + m.title, "green");
    saveState();
    updateHUD();
  }

  function advanceMission(type, amount, resType) {
    const m = state.activeMission;
    if (!m) return;
    if (m.type !== type) return;
    if (type === "mine" && m.resType && m.resType !== resType) return;
    m.progress = Math.min(m.goal, m.progress + amount);
    if (m.progress >= m.goal) {
      state.units += m.rewardUnits;
      if (m.rewardWarp) state.warpCells += m.rewardWarp;
      if (m.rewardRes) {
        for (const k in m.rewardRes) {
          addResource(k, m.rewardRes[k]);
        }
      }
      state.completedMissions[m.id] = true;
      AudioFX.missionDone();
      showToast("Mission Complete: " + m.title + " (+" + m.rewardUnits + " \u20B5!)", "gold");
      state.activeMission = null;
      saveState();
    }
    updateHUD();
  }

  // =========================
  // ASTEROIDS & FRAGMENTATION
  // =========================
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

    // Mining near Planetary Sentinels alerts them!
    if (mode === "surface" && surfaceData) {
      alertNearbySentinels(a.x, a.y, 380);
    }

    const splitLevel = a.splitLevel || 0;
    const canSplit = a.r >= 15 && splitLevel < 2 && a.kind !== "flora" && a.kind !== "artifact" && a.kind !== "freighter";

    if (collection) {
      if (canSplit) {
        const pieces = 2 + Math.floor(Math.random() * 2);
        for (let i = 0; i < pieces; i++) {
          collection.push({
            id: a.id + "-s" + i + "-" + Math.random(),
            kind: a.kind || "mineral",
            speciesKey: a.speciesKey,
            name: a.name + " Shard",
            x: World.wrapCoord(a.x + (Math.random() - 0.5) * 32),
            y: World.wrapCoord(a.y + (Math.random() - 0.5) * 32),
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
        advanceMission("mine", Math.round(actual), type);
      }
    } else if (wx !== undefined && Math.random() < 0.25) {
      addFloatText(wx, wy, "Cargo Full!", "#fb7185");
    }
  }

  function spawnBurst(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 1.2 + Math.random() * 4.5;
      particles.push({
        x: x,
        y: y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 0.45 + Math.random() * 0.45,
        maxLife: 0.9,
        r: 1.5 + Math.random() * 3.2,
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
  // COMBAT: DAMAGE, LOOT, PIRATES & SENTINELS
  // =========================
  function damagePlayer(amt) {
    const resist = 1 - (state.upgrades.shields - 1) * 0.08;
    player.shield = Math.max(0, player.shield - amt * resist);
    combatTimer = 3.8;
    damageFlash = 0.9;
    screenShake = Math.min(12, screenShake + 6);
    AudioFX.hit();

    if (player.shield <= 0) {
      // Safe emergency warp to system Space Station
      const lostFe = Math.floor(state.res.ferrite * 0.15);
      const lostC = Math.floor(state.res.carbon * 0.15);
      const lostCo = Math.floor(state.res.cobalt * 0.15);
      const lostAu = Math.floor(state.res.gold * 0.15);
      state.res.ferrite -= lostFe;
      state.res.carbon -= lostC;
      state.res.cobalt -= lostCo;
      state.res.gold -= lostAu;

      mode = "space";
      landedBody = null;
      surfaceData = null;
      projectiles.length = 0;
      player.x = currentSystem.station.x + 110;
      player.y = currentSystem.station.y + 80;
      player.vx = 0;
      player.vy = 0;
      player.shield = getMaxShield();
      transitionFlash = 1.0;
      AudioFX.warp();
      showToast("Shields Depleted! Emergency warp to " + currentSystem.station.name + " (-15% loose cargo)", "danger");
      saveState();
    }
    updateHUD();
  }

  function alertNearbySentinels(wx, wy, radius) {
    if (!surfaceData || !surfaceData.sentinels) return;
    for (let i = 0; i < surfaceData.sentinels.length; i++) {
      const s = surfaceData.sentinels[i];
      const dx = World.wrapDelta(s.x, wx, SURF_SIZE);
      const dy = World.wrapDelta(s.y, wy, SURF_SIZE);
      if (Math.hypot(dx, dy) < radius && !s.alert) {
        s.alert = true;
        AudioFX.alert();
        showToast("Sentinel Alert! Hostile drone engaging!", "danger");
      }
    }
  }

  function killPirate(pir) {
    spawnBurst(pir.x, pir.y, "#fb7185", 26);
    spawnBurst(pir.x, pir.y, "#fbbf24", 16);
    AudioFX.explode();
    screenShake = Math.min(12, screenShake + 8);

    const idx = currentSystem.pirates.indexOf(pir);
    if (idx !== -1) currentSystem.pirates.splice(idx, 1);

    state.piratesDestroyed = (state.piratesDestroyed || 0) + 1;
    const bounty = 140 + pir.tier * 65;
    lootCrates.push({
      x: pir.x,
      y: pir.y,
      units: bounty,
      resType: Math.random() > 0.45 ? "gold" : "cobalt",
      resAmt: 6 + pir.tier * 3,
      warp: Math.random() > 0.72 ? 1 : 0,
      life: 28,
      surface: false
    });
    addFloatText(pir.x, pir.y - 16, "PIRATE DESTROYED!", "#fbbf24");
    advanceMission("pirates", 1);
    saveState();
  }

  function killSentinel(sent) {
    spawnBurst(sent.x, sent.y, "#fb7185", 20);
    spawnBurst(sent.x, sent.y, "#38e8ff", 14);
    AudioFX.explode();
    screenShake = Math.min(10, screenShake + 6);

    const idx = surfaceData.sentinels.indexOf(sent);
    if (idx !== -1) surfaceData.sentinels.splice(idx, 1);

    state.sentinelsDestroyed = (state.sentinelsDestroyed || 0) + 1;
    lootCrates.push({
      x: sent.x,
      y: sent.y,
      units: 180,
      resType: Math.random() > 0.5 ? "gold" : "cobalt",
      resAmt: 8,
      warp: 0,
      life: 28,
      surface: true
    });
    addFloatText(sent.x, sent.y - 14, "SENTINEL DOWN!", "#38e8ff");
    saveState();
  }

  function updatePirates(dt, w, h) {
    if (mode !== "space") return;

    // Gradually respawn a pirate if system is empty
    if (currentSystem.pirates.length < 2) {
      pirateRespawnTimer += dt;
      if (pirateRespawnTimer > 22) {
        pirateRespawnTimer = 0;
        const a = Math.random() * Math.PI * 2;
        const d = 1100 + Math.random() * 500;
        const tier = currentSystem.meta.tier || 1;
        const hp = 55 + tier * 24;
        currentSystem.pirates.push({
          id: "pir-" + Date.now(),
          name: tier >= 3 ? "Crimson Corsair" : "Pirate Raider",
          x: player.x + Math.cos(a) * d,
          y: player.y + Math.sin(a) * d,
          homeX: player.x + Math.cos(a) * d,
          homeY: player.y + Math.sin(a) * d,
          vx: 0,
          vy: 0,
          angle: a + Math.PI,
          r: 20,
          hp: hp,
          maxHp: hp,
          tier: tier,
          fireCd: 1.5,
          telegraph: 0,
          alert: false
        });
      }
    }

    for (let i = 0; i < currentSystem.pirates.length; i++) {
      const p = currentSystem.pirates[i];
      const dx = player.x - p.x;
      const dy = player.y - p.y;
      const dist = Math.hypot(dx, dy) || 1;

      // Safe zone around Space Station
      const stDist = Math.hypot(player.x - currentSystem.station.x, player.y - currentSystem.station.y);
      const playerSafe = stDist < 240;

      if (!p.alert && dist < 560 && !playerSafe && started && !activeModal) {
        p.alert = true;
        AudioFX.alert();
        showToast("Warning: " + p.name + " closing in!", "danger");
      } else if (p.alert && (dist > 950 || playerSafe)) {
        p.alert = false;
      }

      if (p.alert && started && !activeModal) {
        const desiredAngle = Math.atan2(dy, dx);
        p.angle = desiredAngle;
        const spd = 2.6 + p.tier * 0.35;
        if (dist > 260) {
          p.x += (dx / dist) * spd * (dt * 60);
          p.y += (dy / dist) * spd * (dt * 60);
        } else {
          // Strafe orbit
          p.x += (-dy / dist) * spd * 0.65 * (dt * 60);
          p.y += (dx / dist) * spd * 0.65 * (dt * 60);
        }

        if (p.telegraph > 0) {
          p.telegraph -= dt;
          if (p.telegraph <= 0) {
            const bSpd = 7.8 + p.tier * 0.5;
            projectiles.push({
              x: p.x + Math.cos(p.angle) * 20,
              y: p.y + Math.sin(p.angle) * 20,
              vx: Math.cos(p.angle) * bSpd,
              vy: Math.sin(p.angle) * bSpd,
              fromPlayer: false,
              dmg: 10 + p.tier * 3,
              life: 1.6,
              color: "#fb7185",
              r: 4.5
            });
            AudioFX.enemyShot();
            p.fireCd = Math.max(0.85, 1.8 - p.tier * 0.16);
          }
        } else {
          p.fireCd -= dt;
          if (p.fireCd <= 0 && dist < 520) {
            p.telegraph = 0.36;
          }
        }
      } else {
        // Patrol circle around home point
        const pa = timeSec * 0.45 + i * 1.7;
        const tx = p.homeX + Math.cos(pa) * 160;
        const ty = p.homeY + Math.sin(pa) * 160;
        const pdx = tx - p.x;
        const pdy = ty - p.y;
        const plen = Math.hypot(pdx, pdy) || 1;
        p.x += (pdx / plen) * 1.4 * (dt * 60);
        p.y += (pdy / plen) * 1.4 * (dt * 60);
        p.angle = Math.atan2(pdy, pdx);
      }

      // Draw pirate ship
      const sx = p.x - player.x + w / 2;
      const sy = p.y - player.y + h / 2;
      if (sx < -60 || sx > w + 60 || sy < -60 || sy > h + 60) continue;

      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(p.angle + Math.PI / 2);

      // Telegraph flash ring
      if (p.telegraph > 0) {
        ctx.strokeStyle = "#fb7185";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, p.r + 8, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Angular crimson raider hull
      ctx.fillStyle = p.tier >= 3 ? "#be123c" : "#e11d48";
      ctx.strokeStyle = "#fda4af";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, -20);
      ctx.lineTo(16, 12);
      ctx.lineTo(5, 7);
      ctx.lineTo(0, 16);
      ctx.lineTo(-5, 7);
      ctx.lineTo(-16, 12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Cockpit glow
      ctx.fillStyle = "#fde047";
      ctx.beginPath();
      ctx.arc(0, -4, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Health bar & label
      ctx.fillStyle = "rgba(0,0,0,0.65)";
      ctx.fillRect(sx - 20, sy - 30, 40, 4);
      ctx.fillStyle = "#fb7185";
      ctx.fillRect(sx - 20, sy - 30, 40 * Math.max(0, p.hp / p.maxHp), 4);
      if (p.alert) {
        ctx.fillStyle = "#fda4af";
        ctx.font = "700 10px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(p.name, sx, sy - 35);
        ctx.textAlign = "left";
      }
    }
  }

  function updateSentinels(dt, w, h) {
    if (mode !== "surface" || !surfaceData || !surfaceData.sentinels) return;

    for (let i = 0; i < surfaceData.sentinels.length; i++) {
      const s = surfaceData.sentinels[i];
      const dx = World.wrapDelta(player.x, s.x, SURF_SIZE);
      const dy = World.wrapDelta(player.y, s.y, SURF_SIZE);
      const dist = Math.hypot(dx, dy) || 1;

      if (!s.alert && dist < 210 && started && !activeModal) {
        s.alert = true;
        AudioFX.alert();
        showToast("Planetary Sentinel alerted!", "danger");
      } else if (s.alert && dist > 560) {
        s.alert = false;
      }

      if (s.alert && started && !activeModal) {
        s.angle = Math.atan2(dy, dx);
        if (dist > 175) {
          s.x = World.wrapCoord(s.x + (dx / dist) * 2.1 * (dt * 60));
          s.y = World.wrapCoord(s.y + (dy / dist) * 2.1 * (dt * 60));
        }
        if (s.telegraph > 0) {
          s.telegraph -= dt;
          if (s.telegraph <= 0) {
            projectiles.push({
              x: s.x,
              y: s.y,
              vx: Math.cos(s.angle) * 6.8,
              vy: Math.sin(s.angle) * 6.8,
              fromPlayer: false,
              dmg: 11,
              life: 1.4,
              color: "#fb923c",
              r: 4
            });
            AudioFX.enemyShot();
            s.fireCd = 1.6;
          }
        } else {
          s.fireCd -= dt;
          if (s.fireCd <= 0 && dist < 410) {
            s.telegraph = 0.38;
          }
        }
      } else {
        const pa = timeSec * 0.7 + i * 2.3;
        const tx = World.wrapCoord(s.homeX + Math.cos(pa) * 95);
        const ty = World.wrapCoord(s.homeY + Math.sin(pa) * 95);
        const pdx = World.wrapDelta(tx, s.x, SURF_SIZE);
        const pdy = World.wrapDelta(ty, s.y, SURF_SIZE);
        s.x = World.wrapCoord(s.x + pdx * 0.04);
        s.y = World.wrapCoord(s.y + pdy * 0.04);
        s.angle = Math.atan2(pdy, pdx);
      }

      const sx = relX(s.x) + w / 2;
      const sy = relY(s.y) + h / 2;
      if (sx < -60 || sx > w + 60 || sy < -60 || sy > h + 60) continue;

      ctx.save();
      ctx.translate(sx, sy);
      if (s.telegraph > 0 || s.alert) {
        ctx.strokeStyle = s.telegraph > 0 ? "#fb7185" : "rgba(251, 146, 60, 0.65)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, s.r + 7, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = s.alert ? "#e11d48" : "#f59e0b";
      ctx.strokeStyle = "#fef3c7";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let v = 0; v < 6; v++) {
        const a = (v / 6) * Math.PI * 2 + timeSec;
        const vx = Math.cos(a) * s.r;
        const vy = Math.sin(a) * s.r;
        if (v === 0) ctx.moveTo(vx, vy);
        else ctx.lineTo(vx, vy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Eye core
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (s.hp < s.maxHp || s.alert) {
        ctx.fillStyle = "rgba(0,0,0,0.65)";
        ctx.fillRect(sx - 18, sy - 26, 36, 4);
        ctx.fillStyle = "#fb923c";
        ctx.fillRect(sx - 18, sy - 26, 36 * Math.max(0, s.hp / s.maxHp), 4);
      }
    }
  }

  function updateProjectilesAndLoot(dt, w, h) {
    if (mode === "interior") return;

    // Projectiles
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const b = projectiles[i];
      b.x += b.vx * (dt * 60);
      b.y += b.vy * (dt * 60);
      if (mode === "surface") {
        b.x = World.wrapCoord(b.x);
        b.y = World.wrapCoord(b.y);
      }
      b.life -= dt;
      if (b.life <= 0) {
        projectiles.splice(i, 1);
        continue;
      }

      if (b.fromPlayer) {
        let hit = false;
        if (mode === "space") {
          // Check pirates
          for (let j = currentSystem.pirates.length - 1; j >= 0; j--) {
            const p = currentSystem.pirates[j];
            if (Math.hypot(p.x - b.x, p.y - b.y) < p.r + b.r + 4) {
              p.hp -= b.dmg;
              p.alert = true;
              spawnBurst(b.x, b.y, "#fde047", 5);
              if (p.hp <= 0) killPirate(p);
              hit = true;
              break;
            }
          }
          // Also crack asteroids
          if (!hit) {
            const asts = getNearbyAsteroids();
            for (let j = 0; j < asts.length; j++) {
              const a = asts[j];
              if (Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r) {
                a.hp -= b.dmg * 0.7;
                spawnBurst(b.x, b.y, getResColor(a.resource), 3);
                if (a.hp <= 0) {
                  addResource(a.resource, Math.round(a.yieldAmt * getYieldMult()), a.x, a.y);
                  fragmentTarget(a, null);
                }
                hit = true;
                break;
              }
            }
          }
        } else if (mode === "surface" && surfaceData) {
          // Check sentinels
          for (let j = surfaceData.sentinels.length - 1; j >= 0; j--) {
            const s = surfaceData.sentinels[j];
            if (Math.hypot(World.wrapDelta(s.x, b.x, SURF_SIZE), World.wrapDelta(s.y, b.y, SURF_SIZE)) < s.r + b.r + 4) {
              s.hp -= b.dmg;
              s.alert = true;
              spawnBurst(b.x, b.y, "#38e8ff", 5);
              if (s.hp <= 0) killSentinel(s);
              hit = true;
              break;
            }
          }
        }
        if (hit) {
          projectiles.splice(i, 1);
          continue;
        }
      } else {
        // Enemy bolt vs player
        if (relDist(b.x, b.y) < 22) {
          damagePlayer(b.dmg);
          spawnBurst(player.x, player.y, "#fb7185", 8);
          projectiles.splice(i, 1);
          continue;
        }
      }

      const sx = relX(b.x) + w / 2;
      const sy = relY(b.y) + h / 2;
      if (sx > -20 && sx < w + 20 && sy > -20 && sy < h + 20) {
        ctx.fillStyle = b.color;
        ctx.beginPath();
        ctx.arc(sx, sy, b.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(sx, sy, b.r * 0.45, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Loot crates (magnet pickup)
    for (let i = lootCrates.length - 1; i >= 0; i--) {
      const c = lootCrates[i];
      if ((mode === "surface") !== c.surface) continue;
      c.life -= dt;
      if (c.life <= 0) {
        lootCrates.splice(i, 1);
        continue;
      }
      const dx = -relX(c.x);
      const dy = -relY(c.y);
      const dist = Math.hypot(dx, dy) || 1;
      if (dist < 185) {
        c.x += (dx / dist) * 5.2 * (dt * 60);
        c.y += (dy / dist) * 5.2 * (dt * 60);
        if (mode === "surface") {
          c.x = World.wrapCoord(c.x);
          c.y = World.wrapCoord(c.y);
        }
      }
      if (dist < 30) {
        state.units += c.units;
        addResource(c.resType, c.resAmt, c.x, c.y);
        if (c.warp) {
          state.warpCells += c.warp;
          addFloatText(c.x, c.y - 26, "+1 Warp Cell", "#a78bfa");
        }
        addFloatText(c.x, c.y - 12, "+" + c.units + " \u20B5", "#fbbf24");
        AudioFX.loot();
        lootCrates.splice(i, 1);
        updateHUD();
        continue;
      }

      const sx = relX(c.x) + w / 2;
      const sy = relY(c.y) + h / 2;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(timeSec * 2.2);
      ctx.fillStyle = "#fbbf24";
      ctx.fillRect(-7, -7, 14, 14);
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-7, -7, 14, 14);
      ctx.restore();
    }
  }

  // =========================
  // SHIP INTERIOR MAP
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
      if (d < best) { best = d; found = t; }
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
    return Math.hypot(st.x - player.x, st.y - player.y) < st.r + 135;
  }

  function getNearbyLandmark() {
    if (mode !== "surface" || !surfaceData) return null;
    for (let i = 0; i < surfaceData.props.length; i++) {
      const p = surfaceData.props[i];
      if ((p.kind === "artifact" || p.kind === "freighter") && !state.claimedArtifacts[p.id]) {
        if (relDist(p.x, p.y) < 92) return p;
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
      const lm = getNearbyLandmark();
      if (lm) {
        const verb = lm.kind === "freighter" ? "Salvage " : "Activate ";
        return { label: verb + lm.name + " [E]", run: function () { claimLandmark(lm); } };
      }
      const distShip = relDist(0, 0);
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
    showToast("Docked at " + currentSystem.station.name + " — Shields Recharged, Missions & +30% Trade!", "green");
    upgradeTab = "missions";
    openModal("upgrades");
  }

  function claimLandmark(lm) {
    state.claimedArtifacts[lm.id] = true;
    const uBonus = Math.round(lm.scanUnits * getScanPayoutMult());
    state.units += uBonus;
    addResource(lm.resource || "gold", lm.yieldAmt, lm.x, lm.y);
    if (lm.warpBonus) {
      state.warpCells += lm.warpBonus;
      addFloatText(lm.x, lm.y - 28, "+" + lm.warpBonus + " Warp Cell", "#a78bfa");
    }
    spawnBurst(lm.x, lm.y, lm.color || "#38e8ff", 24);
    AudioFX.discover();
    alertNearbySentinels(lm.x, lm.y, 420);
    if (lm.kind === "freighter") {
      showToast("Salvaged " + lm.name + ": +" + uBonus + " \u20B5, +" + lm.yieldAmt + " " + getResShort(lm.resource) + (lm.warpBonus ? " & +1 Warp Cell!" : "!"), "gold");
    } else {
      showToast(lm.name + ": +" + uBonus + " \u20B5 & +" + lm.yieldAmt + " Au — " + lm.lore, "gold");
    }
    saveState();
    updateHUD();
  }

  function toggleLanding() {
    AudioFX.unlock();
    if (mode === "interior") { toggleInterior(); return; }
    if (mode === "space") {
      const b = getNearbyBody();
      if (!b) {
        showToast("Fly closer to a planet or moon to land!", "");
        return;
      }
      savedSpacePos = { x: player.x, y: player.y };
      landedBody = b;
      surfaceData = World.generatePlanetSurface(b);
      projectiles.length = 0;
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
        advanceMission("scan", 1);
        showToast("First Footfall on " + b.name + " (" + b.biome.label + ") +" + bonus + " \u20B5", "gold");
        AudioFX.discover();
      } else {
        showToast("Landed on " + b.name + " (" + b.biome.label + " · " + b.biome.weatherName + ")", "green");
      }
      saveState();
      updateHUD();
    } else if (mode === "surface") {
      mode = "space";
      projectiles.length = 0;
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
      if (mode === "space") { player.x = savedSpacePos.x; player.y = savedSpacePos.y; }
      else { player.x = savedSurfacePos.x; player.y = savedSurfacePos.y; }
      player.vx = 0;
      player.vy = 0;
      showToast("Returned to cockpit", "");
    }
    updateHUD();
  }

  function toggleWeaponMode() {
    AudioFX.unlock();
    AudioFX.click();
    weaponMode = weaponMode === "laser" ? "pulse" : "laser";
    if (weaponMode === "pulse") AudioFX.stopLaser();
    showToast(weaponMode === "pulse" ? "Weapon: Pulse Cannon (High Combat DPS)" : "Weapon: Mining Laser (Fast Harvesting)", "");
    updateHUD();
  }

  // =========================
  // PULSE SCANNER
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
        advanceMission("scan", discoveries);
        AudioFX.discover();
        showToast("Orbital Scan: " + discoveries + " world(s) cataloged (+" + unitsEarned + " \u20B5)", "gold");
        saveState();
      } else {
        showToast("Orbital Pulse complete — fly toward uncharted planets!", "");
      }
    } else if (mode === "surface" && surfaceData) {
      for (let i = 0; i < surfaceData.props.length; i++) {
        const p = surfaceData.props[i];
        const d = relDist(p.x, p.y);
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
        advanceMission("scan", discoveries);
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
  // INPUT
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
    else if (k === "r") toggleWeaponMode();
    else if (k === "e") {
      const act = getContextAction();
      if (act) act.run();
    } else if (k === "u") { upgradeTab = "upgrades"; openModal("upgrades"); }
    else if (k === "b") { upgradeTab = "missions"; openModal("upgrades"); }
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
    if (k === "shift") { boost = false; updateHUD(); }
  });

  canvas.addEventListener("pointermove", function (e) {
    if (e.pointerType === "mouse") { mouse.x = e.clientX; mouse.y = e.clientY; }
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
    if (dist > maxR) { dx = (dx / dist) * maxR; dy = (dy / dist) * maxR; }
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
    if (moveJoy.active && e.pointerId === moveJoy.pointerId) updateJoy(moveJoy, joyMoveBase, moveStick, e);
    if (aimJoy.active && e.pointerId === aimJoy.pointerId) updateJoy(aimJoy, joyAimBase, aimStick, e);
  });

  // =========================
  // MODALS: UPGRADES / CRAFT / MISSIONS / TRADE, GALAXY MAP, DISCOVERY LOG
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
    for (const k in def.baseCost) out[k] = Math.round(def.baseCost[k] * mult);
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
      modalTitle.textContent = "Ship, Missions & Craft Bay";
      const tabs = [
        { id: "upgrades", label: "Upgrades" },
        { id: "missions", label: "Station Missions" },
        { id: "craft", label: "Deploy & Craft" },
        { id: "trade", label: isNearStation() ? "Station Trade (+30%)" : "Quick Trade" }
      ];
      tabs.forEach(function (t) {
        const b = document.createElement("button");
        b.className = "tab-btn" + (upgradeTab === t.id ? " active" : "");
        b.textContent = t.label;
        b.onclick = function () { AudioFX.click(); upgradeTab = t.id; renderModal(); };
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
      } else if (upgradeTab === "missions") {
        const note = document.createElement("div");
        note.className = "upgrade-desc";
        note.textContent =
          "Mission Board for " + currentSystem.station.name +
          " (Tier " + (currentSystem.meta.tier || 1) + "). Accept a contract to track it on your HUD and earn bonus Units & rare gear.";
        modalBody.appendChild(note);

        const grid = document.createElement("div");
        grid.className = "item-grid";
        currentSystem.missions.forEach(function (m) {
          const isActive = state.activeMission && state.activeMission.id === m.id;
          const isDone = !!state.completedMissions[m.id];
          const card = document.createElement("div");
          card.className = "upgrade-item" + (isActive ? " active-mission" : "");
          const rewardParts = [m.rewardUnits + " \u20B5"];
          if (m.rewardWarp) rewardParts.push("+" + m.rewardWarp + " Warp Cell");
          if (m.rewardRes) {
            for (const rk in m.rewardRes) rewardParts.push("+" + m.rewardRes[rk] + " " + getResShort(rk));
          }
          const badgeText = isDone ? "Completed" : isActive ? (state.activeMission.progress + "/" + m.goal) : "Available";
          card.innerHTML =
            '<div class="upgrade-head"><span class="upgrade-name">' + m.title +
            '</span><span class="upgrade-lv' + (isDone || isActive ? " done" : "") + '">' + badgeText + "</span></div>" +
            '<div class="upgrade-desc">' + m.desc + "</div>";
          const foot = document.createElement("div");
          foot.className = "upgrade-foot";
          const rw = document.createElement("span");
          rw.className = "cost-text";
          rw.textContent = "Reward: " + rewardParts.join(" · ");
          const btn = document.createElement("button");
          btn.className = "buy-btn accept";
          btn.textContent = isDone ? "Done" : isActive ? "Active" : "Accept";
          btn.disabled = isDone || isActive;
          btn.onclick = function () {
            acceptMission(m);
            renderModal();
          };
          foot.appendChild(rw);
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
        ") · Warp Cells: " + state.warpCells + " · Higher-tier systems hold tougher pirates & bigger bounties.";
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
          ' <span class="badge">Tier ' + (sys.tier || 1) + "</span>" +
          (state.discoveredSystems[sys.id] ? ' <span class="badge">Explored</span>' : ' <span class="badge">Uncharted</span>') +
          '</div><div class="upgrade-desc">' + star.name + " · Distance: " + dist.toFixed(2) + " LY</div></div>";
        const btn = document.createElement("button");
        btn.className = "buy-btn warp";
        if (isCurrent) { btn.textContent = "Current System"; btn.disabled = true; }
        else if (!inRange) { btn.textContent = "Need Hyperdrive Lv " + Math.min(5, Math.ceil((dist - 1.6) / 1.15) + 1); btn.disabled = true; }
        else if (state.warpCells < 1) { btn.textContent = "Need 1 Warp Cell"; btn.disabled = true; }
        else {
          btn.textContent = "Warp (1 Cell)";
          btn.onclick = function () { state.warpCells -= 1; closeModal(); warpToSystem(sys.id); };
        }
        card.appendChild(btn);
        modalBody.appendChild(card);
      });
    } else if (activeModal === "log") {
      modalTitle.textContent = "Discovery & Combat Log";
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
        '<div class="upgrade-item"><div class="upgrade-name">Relics & Wrecks</div><div class="upgrade-lv">' + artCount + "</div></div>" +
        '<div class="upgrade-item"><div class="upgrade-name">Pirates Destroyed</div><div class="upgrade-lv">' + (state.piratesDestroyed || 0) + "</div></div>" +
        '<div class="upgrade-item"><div class="upgrade-name">Sentinels Downed</div><div class="upgrade-lv">' + (state.sentinelsDestroyed || 0) + "</div></div>";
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

    g.strokeStyle = "rgba(167, 139, 250, 0.35)";
    g.setLineDash([5, 5]);
    g.beginPath();
    g.arc(w / 2, h / 2, getWarpRange() * scale, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);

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
        ? landedBody.name + " · " + landedBody.biome.label + " · " + landedBody.biome.weatherName
        : currentSystem.star.name + " · Tier " + (currentSystem.meta.tier || 1);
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

    // Mission Tracker HUD
    const mt = document.getElementById("missionTracker");
    if (state.activeMission && started) {
      const m = state.activeMission;
      mt.classList.add("show");
      document.getElementById("mtTitle").textContent = m.title;
      document.getElementById("mtDesc").textContent = m.desc;
      document.getElementById("mtProg").textContent = m.progress + "/" + m.goal;
      document.getElementById("mtFill").style.width = Math.min(100, (m.progress / m.goal) * 100) + "%";
    } else {
      mt.classList.remove("show");
    }

    const boostBtn = document.getElementById("btnBoost");
    boostBtn.classList.toggle("active", boost);

    const wBtn = document.getElementById("btnWeapon");
    wBtn.classList.toggle("pulse", weaponMode === "pulse");
    wBtn.innerHTML = (weaponMode === "pulse" ? "Pulse" : "Laser") + ' <span class="kbd-hint">R</span>';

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
    document.getElementById("btnWeapon").style.display = mode === "interior" ? "none" : "inline-flex";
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
    showToast("Welcome aboard Aethelred-01! Press Q to Scan, R for Pulse Cannon, or B for Station Missions.", "green");
    updateHUD();
  });

  document.getElementById("btnUpgrades").addEventListener("click", function () { upgradeTab = "upgrades"; openModal("upgrades"); });
  document.getElementById("btnMissions").addEventListener("click", function () { upgradeTab = "missions"; openModal("upgrades"); });
  document.getElementById("missionTracker").addEventListener("click", function () { upgradeTab = "missions"; openModal("upgrades"); });
  document.getElementById("btnGalaxy").addEventListener("click", function () { openModal("galaxy"); });
  document.getElementById("btnLog").addEventListener("click", function () { openModal("log"); });
  document.getElementById("btnInterior").addEventListener("click", toggleInterior);
  document.getElementById("btnMute").addEventListener("click", function () {
    const m = AudioFX.setMuted(!AudioFX.isMuted());
    document.getElementById("btnMute").textContent = m ? "Muted" : "Audio";
  });
  document.getElementById("btnFS").addEventListener("click", toggleFullscreen);

  document.getElementById("btnScan").addEventListener("click", triggerScan);
  document.getElementById("btnWeapon").addEventListener("click", toggleWeaponMode);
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
  // WEAPONS (MINING LASER & PULSE CANNON) + DRONES
  // =========================
  function distToSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    let t = lenSq === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / lenSq;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  function updateAndDrawWeapons(dt) {
    if (mode === "interior" || activeModal || !started) {
      AudioFX.stopLaser();
      return;
    }

    const firing = aimJoy.holding || mouse.down;
    if (!firing) {
      AudioFX.stopLaser();
      return;
    }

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

    // Pulse Cannon Mode
    if (weaponMode === "pulse") {
      AudioFX.stopLaser();
      if (cannonCd <= 0) {
        cannonCd = getCannonCooldown();
        const bSpd = 12.5;
        projectiles.push({
          x: player.x + dx * 24,
          y: player.y + dy * 24,
          vx: dx * bSpd,
          vy: dy * bSpd,
          fromPlayer: true,
          dmg: getCannonDamage(),
          life: 1.0,
          color: "#38e8ff",
          r: 4.5
        });
        AudioFX.pulseShot();
      }
      return;
    }

    // Mining Laser Mode (mines resources AND damages pirates/sentinels!)
    AudioFX.startLaser(mode === "surface");

    const maxLen = getLaserRange();
    let hitDist = maxLen;
    let hitObj = null;
    let hitKind = "prop"; // "prop" | "pirate" | "sentinel"

    // Check enemies first
    if (mode === "space") {
      for (let i = 0; i < currentSystem.pirates.length; i++) {
        const p = currentSystem.pirates[i];
        const tx = p.x - player.x + sx;
        const ty = p.y - player.y + sy;
        const d = distToSegment(tx, ty, sx, sy, sx + dx * maxLen, sy + dy * maxLen);
        if (d < p.r + 6) {
          const dd = Math.hypot(tx - sx, ty - sy);
          if (dd < hitDist) { hitDist = dd; hitObj = p; hitKind = "pirate"; }
        }
      }
    } else if (mode === "surface" && surfaceData) {
      for (let i = 0; i < surfaceData.sentinels.length; i++) {
        const s = surfaceData.sentinels[i];
        const tx = relX(s.x) + sx;
        const ty = relY(s.y) + sy;
        const d = distToSegment(tx, ty, sx, sy, sx + dx * maxLen, sy + dy * maxLen);
        if (d < s.r + 6) {
          const dd = Math.hypot(tx - sx, ty - sy);
          if (dd < hitDist) { hitDist = dd; hitObj = s; hitKind = "sentinel"; }
        }
      }
    }

    const targets = mode === "surface" && surfaceData ? surfaceData.props : getNearbyAsteroids();
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      if (t.kind === "artifact" || t.kind === "freighter") continue;
      const tx = relX(t.x) + sx;
      const ty = relY(t.y) + sy;
      const d = distToSegment(tx, ty, sx, sy, sx + dx * maxLen, sy + dy * maxLen);
      if (d < t.r + 4) {
        const dd = Math.hypot(tx - sx, ty - sy);
        if (dd < hitDist) { hitDist = dd; hitObj = t; hitKind = "prop"; }
      }
    }

    const ex = sx + dx * hitDist;
    const ey = sy + dy * hitDist;

    if (hitObj) {
      if (hitKind === "pirate") {
        hitObj.hp -= getLaserDamage() * 0.72 * (dt * 60);
        hitObj.alert = true;
        if (Math.random() < 0.4) spawnBurst(hitObj.x, hitObj.y, "#fb7185", 1);
        if (hitObj.hp <= 0) killPirate(hitObj);
      } else if (hitKind === "sentinel") {
        hitObj.hp -= getLaserDamage() * 0.72 * (dt * 60);
        hitObj.alert = true;
        if (Math.random() < 0.4) spawnBurst(hitObj.x, hitObj.y, "#38e8ff", 1);
        if (hitObj.hp <= 0) killSentinel(hitObj);
      } else {
        hitObj.hp -= getLaserDamage() * (dt * 60);
        if (Math.random() < 0.45) {
          spawnBurst(
            mode === "surface" ? World.wrapCoord(player.x + dx * hitDist) : player.x + dx * hitDist,
            mode === "surface" ? World.wrapCoord(player.y + dy * hitDist) : player.y + dy * hitDist,
            getResColor(hitObj.resource),
            1
          );
        }
        if (hitObj.hp <= 0) {
          const yieldAmt = Math.round((hitObj.yieldAmt || 6) * getYieldMult());
          addResource(hitObj.resource || "ferrite", yieldAmt, hitObj.x, hitObj.y);
          if (mode === "surface") fragmentTarget(hitObj, surfaceData.props);
          else fragmentTarget(hitObj, null);
          updateHUD();
        }
      }
    }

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
        if (t.kind === "artifact" || t.kind === "freighter") continue;
        const ddx = mode === "surface" ? World.wrapDelta(t.x, d.x, SURF_SIZE) : t.x - d.x;
        const ddy = mode === "surface" ? World.wrapDelta(t.y, d.y, SURF_SIZE) : t.y - d.y;
        const dist = Math.hypot(ddx, ddy);
        if (dist < best) { best = dist; target = t; }
      }

      if (!target) {
        const oa = timeSec * 1.4 + i * 2.1;
        const gx = player.x + Math.cos(oa) * 95;
        const gy = player.y + Math.sin(oa) * 95;
        d.x += (mode === "surface" ? World.wrapDelta(gx, d.x, SURF_SIZE) : gx - d.x) * 0.05;
        d.y += (mode === "surface" ? World.wrapDelta(gy, d.y, SURF_SIZE) : gy - d.y) * 0.05;
        if (mode === "surface") { d.x = World.wrapCoord(d.x); d.y = World.wrapCoord(d.y); }
        continue;
      }

      const dx = mode === "surface" ? World.wrapDelta(target.x, d.x, SURF_SIZE) : target.x - d.x;
      const dy = mode === "surface" ? World.wrapDelta(target.y, d.y, SURF_SIZE) : target.y - d.y;
      const len = Math.hypot(dx, dy) || 1;
      if (len > 190) {
        d.x += (dx / len) * 3.1 * (dt * 60);
        d.y += (dy / len) * 3.1 * (dt * 60);
        if (mode === "surface") { d.x = World.wrapCoord(d.x); d.y = World.wrapCoord(d.y); }
      } else {
        target.hp -= 0.45 * (dt * 60);
        ctx.strokeStyle = "#fb923c";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(relX(d.x) + sx0, relY(d.y) + sy0);
        ctx.lineTo(relX(target.x) + sx0, relY(target.y) + sy0);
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

    for (let i = 0; i < bgStars.length; i++) {
      const s = bgStars[i];
      const sx = ((s.x - player.x * s.depth) % w + w) % w;
      const sy = ((s.y - player.y * s.depth) % h + h) % h;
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

    const atmo = ctx.createRadialGradient(sx, sy, b.r * 0.85, sx, sy, b.r * 1.32);
    atmo.addColorStop(0, b.biome.atmo);
    atmo.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = atmo;
    ctx.beginPath();
    ctx.arc(sx, sy, b.r * 1.32, 0, Math.PI * 2);
    ctx.fill();

    const grad = ctx.createRadialGradient(sx - b.r * 0.35, sy - b.r * 0.35, b.r * 0.12, sx, sy, b.r);
    grad.addColorStop(0, b.color2);
    grad.addColorStop(0.65, b.color);
    grad.addColorStop(1, "#060a14");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(sx, sy, b.r, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.arc(sx, sy, b.r, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.fillRect(sx - b.r, sy - b.r * 0.45, b.r * 2, b.r * 0.16);
    ctx.fillRect(sx - b.r, sy + b.r * 0.18, b.r * 2, b.r * 0.12);
    ctx.restore();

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
    ctx.fillText(st.name + " (Missions & Trade)", sx, sy - st.r - 8);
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
      for (let i = 0; i < currentSystem.pirates.length; i++) {
        const pir = currentSystem.pirates[i];
        if (Math.hypot(pir.x - player.x, pir.y - player.y) < 1500) {
          markers.push({ x: pir.x, y: pir.y, label: "Pirate", color: "#fb7185" });
        }
      }
    } else if (mode === "surface" && surfaceData) {
      markers.push({ x: 0, y: 0, label: "Aethelred-01", color: "#fbbf24" });
      for (let i = 0; i < surfaceData.props.length; i++) {
        const p = surfaceData.props[i];
        if ((p.kind === "artifact" || p.kind === "freighter") && !state.claimedArtifacts[p.id]) {
          markers.push({ x: p.x, y: p.y, label: p.name, color: p.kind === "freighter" ? "#fb923c" : "#38e8ff" });
        }
      }
    }

    const pad = 42;
    for (let i = 0; i < markers.length; i++) {
      const m = markers[i];
      const dx = relX(m.x);
      const dy = relY(m.y);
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

  function drawBiomeWeather(w, h, dt, biome) {
    const kind = biome.weatherKind || "fireflies";
    const swell = 0.75 + 0.35 * Math.sin(timeSec * 0.35);

    for (let i = 0; i < weatherDrops.length; i++) {
      const d = weatherDrops[i];
      if (kind === "snow") {
        d.x = ((d.x - 28 * d.speed * swell * dt) % w + w) % w;
        d.y = ((d.y + 42 * d.speed * swell * dt) % h + h) % h;
        ctx.fillStyle = biome.particleColor;
        ctx.beginPath();
        ctx.arc(d.x + Math.sin(timeSec * 2 + d.phase) * 4, d.y, d.size, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === "sand") {
        d.x = ((d.x - 135 * d.speed * swell * dt) % w + w) % w;
        d.y = ((d.y + 32 * d.speed * dt) % h + h) % h;
        ctx.strokeStyle = biome.particleColor;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x + 18 * d.speed, d.y - 4);
        ctx.stroke();
      } else if (kind === "ash") {
        d.x = ((d.x + Math.sin(timeSec + d.phase) * 18 * dt) % w + w) % w;
        d.y = ((d.y - 38 * d.speed * swell * dt) % h + h) % h;
        ctx.fillStyle = i % 3 === 0 ? "rgba(253, 224, 71, 0.85)" : biome.particleColor;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.size * 0.9, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === "spores") {
        d.x = ((d.x + Math.cos(timeSec * 0.8 + d.phase) * 14 * dt) % w + w) % w;
        d.y = ((d.y - 16 * d.speed * dt) % h + h) % h;
        ctx.fillStyle = biome.particleColor;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.size * 1.15, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === "glitch") {
        d.x = ((d.x + (i % 2 === 0 ? 22 : -22) * d.speed * dt) % w + w) % w;
        d.y = ((d.y + 18 * d.speed * dt) % h + h) % h;
        ctx.strokeStyle = i % 2 === 0 ? "rgba(56, 232, 255, 0.55)" : biome.particleColor;
        ctx.lineWidth = 1.2;
        ctx.strokeRect(d.x, d.y, d.size * 2.2, d.size * 2.2);
      } else {
        // Paradise luminous fireflies & gentle rain
        d.x = ((d.x - 18 * d.speed * dt) % w + w) % w;
        d.y = ((d.y + 26 * d.speed * dt) % h + h) % h;
        if (i % 3 === 0) {
          ctx.strokeStyle = "rgba(147, 225, 255, 0.28)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(d.x, d.y);
          ctx.lineTo(d.x + 4, d.y - 11);
          ctx.stroke();
        } else {
          const glow = 0.4 + 0.5 * Math.sin(timeSec * 3 + d.phase);
          ctx.fillStyle = "rgba(134, 255, 198, " + glow.toFixed(2) + ")";
          ctx.beginPath();
          ctx.arc(d.x, d.y, d.size * 0.9, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  function drawSurface(w, h, dt) {
    const biome = landedBody.biome;
    ctx.fillStyle = biome.ground;
    ctx.fillRect(0, 0, w, h);

    // Terrain patches (wrap-around!)
    ctx.fillStyle = biome.groundPatch;
    for (let i = 0; i < surfaceData.patches.length; i++) {
      const p = surfaceData.patches[i];
      const sx = relX(p.x) + w / 2;
      const sy = relY(p.y) + h / 2;
      if (sx < -240 || sx > w + 240 || sy < -240 || sy > h + 240) continue;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(p.rot);
      ctx.beginPath();
      ctx.ellipse(0, 0, p.rx, p.ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Pools / lakes
    ctx.fillStyle = biome.poolColor;
    ctx.globalAlpha = 0.45;
    for (let i = 0; i < surfaceData.pools.length; i++) {
      const p = surfaceData.pools[i];
      const sx = relX(p.x) + w / 2;
      const sy = relY(p.y) + h / 2;
      if (sx < -200 || sx > w + 200 || sy < -200 || sy > h + 200) continue;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(p.rot);
      ctx.beginPath();
      ctx.ellipse(0, 0, p.rx, p.ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;

    // Parked Aethelred-01 ship at (0, 0) wrapped
    const shipSx = relX(0) + w / 2;
    const shipSy = relY(0) + h / 2;
    if (shipSx > -120 && shipSx < w + 120 && shipSy > -120 && shipSy < h + 120) {
      ctx.strokeStyle = "rgba(56, 232, 255, 0.35)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(shipSx, shipSy, 54, 0, Math.PI * 2);
      ctx.stroke();

      ctx.save();
      ctx.translate(shipSx, shipSy);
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
    }

    // Surface props (Flora, Minerals, Artifacts, Crashed Freighters)
    for (let i = 0; i < surfaceData.props.length; i++) {
      const p = surfaceData.props[i];
      const sx = relX(p.x) + w / 2;
      const sy = relY(p.y) + h / 2;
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
      } else if (p.kind === "freighter") {
        const claimed = !!state.claimedArtifacts[p.id];
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(-0.35);
        ctx.fillStyle = claimed ? "#334155" : "#475569";
        ctx.strokeStyle = claimed ? "#64748b" : "#fb923c";
        ctx.lineWidth = 2.5;
        ctx.fillRect(-p.r, -p.r * 0.55, p.r * 2, p.r * 1.1);
        ctx.strokeRect(-p.r, -p.r * 0.55, p.r * 2, p.r * 1.1);
        // Distress beacon pulse
        if (!claimed) {
          ctx.strokeStyle = "rgba(251, 146, 60, " + (0.4 + 0.5 * Math.sin(timeSec * 5)).toFixed(2) + ")";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(0, 0, p.r + 8 + Math.sin(timeSec * 4) * 4, 0, Math.PI * 2);
          ctx.stroke();
        }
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

      if (p.scanUnits > 0 && !state.discoveredSpecies[p.speciesKey]) {
        ctx.strokeStyle = "rgba(56, 232, 255, 0.7)";
        ctx.lineWidth = 1.5;
        ctx.strokeRect(sx - 5, sy - p.r - 14, 10, 10);
      }

      if (p.hp < p.maxHp && p.kind !== "artifact" && p.kind !== "freighter") {
        ctx.fillStyle = "rgba(0,0,0,0.6)";
        ctx.fillRect(sx - p.r, sy - p.r - 10, p.r * 2, 4);
        ctx.fillStyle = "#34d399";
        ctx.fillRect(sx - p.r, sy - p.r - 10, p.r * 2 * Math.max(0, p.hp / p.maxHp), 4);
      }
    }

    updateSentinels(dt, w, h);
    drawBiomeWeather(w, h, dt, biome);
  }

  function drawInterior(w, h) {
    ctx.fillStyle = "#060b16";
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w / 2 - player.x, h / 2 - player.y);

    ctx.fillStyle = "#111b2e";
    ctx.fillRect(-450, -300, 900, 600);

    ctx.strokeStyle = "rgba(56, 232, 255, 0.06)";
    ctx.lineWidth = 1;
    for (let x = -450; x <= 450; x += 50) {
      ctx.beginPath(); ctx.moveTo(x, -300); ctx.lineTo(x, 300); ctx.stroke();
    }
    for (let y = -300; y <= 300; y += 50) {
      ctx.beginPath(); ctx.moveTo(-450, y); ctx.lineTo(450, y); ctx.stroke();
    }

    ctx.fillStyle = "#334155";
    for (let i = 0; i < interiorWalls.length; i++) {
      const wl = interiorWalls[i];
      ctx.fillRect(wl.x, wl.y, wl.w, wl.h);
    }

    for (let i = 0; i < interiorRooms.length; i++) {
      const rm = interiorRooms[i];
      ctx.fillStyle = "rgba(255,255,255,0.65)";
      ctx.font = "800 16px sans-serif";
      ctx.fillText(rm.label, rm.x, rm.y);
      ctx.fillStyle = "rgba(147,173,201,0.6)";
      ctx.font = "600 11px sans-serif";
      ctx.fillText(rm.sub, rm.x, rm.y + 16);
    }

    for (let i = 0; i < interiorTerminals.length; i++) {
      const t = interiorTerminals[i];
      ctx.fillStyle = t.color;
      ctx.fillRect(t.x, t.y, t.w, t.h);
      ctx.fillStyle = "#ffffff";
      ctx.font = "700 12px sans-serif";
      ctx.fillText(t.label, t.x - 10, t.y - 8);
    }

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

    rctx.strokeStyle = "rgba(56, 232, 255, 0.2)";
    rctx.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
      rctx.beginPath();
      rctx.arc(cx, cy, i * 24, 0, Math.PI * 2);
      rctx.stroke();
    }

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

    const scale = mode === "surface" ? 0.048 : 0.024;
    const items = mode === "surface" && surfaceData ? surfaceData.props : getNearbyAsteroids();

    for (let i = 0; i < items.length; i++) {
      const a = items[i];
      const rx = relX(a.x) * scale;
      const ry = relY(a.y) * scale;
      if (Math.hypot(rx, ry) < 72) {
        rctx.fillStyle =
          a.kind === "freighter" ? "#fb923c" :
          a.kind === "artifact" ? "#38e8ff" :
          a.kind === "flora" ? "#34d399" : "#94a3b8";
        const sz = a.kind === "artifact" || a.kind === "freighter" ? 4 : 2;
        rctx.fillRect(cx + rx - sz / 2, cy + ry - sz / 2, sz, sz);
      }
    }

    if (mode === "space") {
      const stx = (currentSystem.station.x - player.x) * scale;
      const sty = (currentSystem.station.y - player.y) * scale;
      if (Math.hypot(stx, sty) < 72) {
        rctx.fillStyle = "#fbbf24";
        rctx.fillRect(cx + stx - 3, cy + sty - 3, 6, 6);
      }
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
      // Pirates on radar (red blips)
      for (let i = 0; i < currentSystem.pirates.length; i++) {
        const pir = currentSystem.pirates[i];
        const rx = (pir.x - player.x) * scale;
        const ry = (pir.y - player.y) * scale;
        if (Math.hypot(rx, ry) < 72) {
          rctx.fillStyle = "#fb7185";
          rctx.beginPath();
          rctx.arc(cx + rx, cy + ry, 3, 0, Math.PI * 2);
          rctx.fill();
        }
      }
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
    } else if (surfaceData) {
      // Parked ship marker
      const sx = relX(0) * scale;
      const sy = relY(0) * scale;
      if (Math.hypot(sx, sy) < 72) {
        rctx.fillStyle = "#fbbf24";
        rctx.fillRect(cx + sx - 3, cy + sy - 3, 6, 6);
      }
      // Sentinels on surface radar
      for (let i = 0; i < surfaceData.sentinels.length; i++) {
        const s = surfaceData.sentinels[i];
        const rx = relX(s.x) * scale;
        const ry = relY(s.y) * scale;
        if (Math.hypot(rx, ry) < 72) {
          rctx.fillStyle = "#fb7185";
          rctx.beginPath();
          rctx.arc(cx + rx, cy + ry, 3, 0, Math.PI * 2);
          rctx.fill();
        }
      }
    }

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
    if (cannonCd > 0) cannonCd = Math.max(0, cannonCd - dt);
    if (combatTimer > 0) combatTimer = Math.max(0, combatTimer - dt);
    if (damageFlash > 0) {
      damageFlash = Math.max(0, damageFlash - dt * 2.8);
      damageVignette.style.opacity = damageFlash.toFixed(2);
    }
    if (screenShake > 0) screenShake = Math.max(0, screenShake - dt * 18);
    if (transitionFlash > 0) transitionFlash = Math.max(0, transitionFlash - dt * 1.9);
    if (warpAnim > 0) warpAnim = Math.max(0, warpAnim - dt * 1.1);

    // Out-of-combat shield regen
    const maxSh = getMaxShield();
    if (combatTimer <= 0 && player.shield < maxSh) {
      player.shield = Math.min(maxSh, player.shield + 7 * dt);
    }

    // Orbiting moons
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

    // Movement
    if (started && !activeModal) {
      let mx = moveJoy.x;
      let my = moveJoy.y;
      if (keys["w"] || keys["arrowup"]) my -= 1;
      if (keys["s"] || keys["arrowdown"]) my += 1;
      if (keys["a"] || keys["arrowleft"]) mx -= 1;
      if (keys["d"] || keys["arrowright"]) mx += 1;

      const mag = Math.hypot(mx, my);
      if (mag > 1) { mx /= mag; my /= mag; }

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

        // Seamless wrap-around on planet surfaces!
        if (mode === "surface") {
          player.x = World.wrapCoord(player.x);
          player.y = World.wrapCoord(player.y);
        }

        if (Math.hypot(mx, my) > 0.08 && !aimJoy.holding && !mouse.down) {
          player.angle = Math.atan2(my, mx);
        }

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

    // Render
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

      updatePirates(dt, w, h);
    }

    if (mode !== "interior") {
      for (let i = 0; i < exts.length; i++) {
        const ex = exts[i];
        const sx = relX(ex.x) + w / 2;
        const sy = relY(ex.y) + h / 2;
        ctx.fillStyle = "#10b981";
        ctx.fillRect(sx - 8, sy - 8, 16, 16);
        ctx.strokeStyle = "#a7f3d0";
        ctx.lineWidth = 2;
        ctx.strokeRect(sx - 8, sy - 8, 16, 16);
      }

      updateDrones(dt);
      for (let i = 0; i < drones.length; i++) {
        const d = drones[i];
        const sx = relX(d.x) + w / 2;
        const sy = relY(d.y) + h / 2;
        ctx.fillStyle = "#fb923c";
        ctx.beginPath();
        ctx.arc(sx, sy, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#fef3c7";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      updateProjectilesAndLoot(dt, w, h);
      updateAndDrawWeapons(dt);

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
        ctx.fillStyle = "#38e8ff";
        ctx.beginPath();
        ctx.arc(0, 0, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2.5;
        ctx.stroke();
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
        const sx = relX(sw.x) + w / 2;
        const sy = relY(sw.y) + h / 2;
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
        if (mode === "surface") { p.x = World.wrapCoord(p.x); p.y = World.wrapCoord(p.y); }
        p.life -= dt;
        if (p.life <= 0) { particles.splice(i, 1); continue; }
        ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(relX(p.x) + w / 2, relY(p.y) + h / 2, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Floating texts
      for (let i = floatTexts.length - 1; i >= 0; i--) {
        const ft = floatTexts[i];
        ft.y -= 28 * dt;
        ft.life -= dt;
        if (ft.life <= 0) { floatTexts.splice(i, 1); continue; }
        ctx.globalAlpha = Math.max(0, ft.life / ft.maxLife);
        ctx.fillStyle = ft.color;
        ctx.font = "800 13px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(ft.text, relX(ft.x) + w / 2, relY(ft.y) + h / 2);
      }
      ctx.globalAlpha = 1;
      ctx.textAlign = "left";

      drawWaypoints(w, h);
    }

    ctx.restore();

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

  window.__SPACE_GAME__ = {
    getState: function () { return state; },
    getMode: function () { return mode; },
    getPlayer: function () { return player; },
    getSystem: function () { return currentSystem; },
    getSurface: function () { return surfaceData; },
    getWeaponMode: function () { return weaponMode; },
    triggerScan: triggerScan,
    toggleLanding: toggleLanding,
    toggleInterior: toggleInterior,
    toggleWeaponMode: toggleWeaponMode,
    openModal: openModal,
    closeModal: closeModal,
    acceptMission: acceptMission
  };
})();
