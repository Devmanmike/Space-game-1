/* Space Colonizer V9.0 — Procedural Galaxy, Star Systems, Biomes, Enemies & Missions */
window.SpaceWorld = (function () {
  const SURF_SIZE = 2800; // Planetary wrap-around circumference [-1400, 1400)

  function wrapCoord(v, size) {
    const s = size || SURF_SIZE;
    const half = s / 2;
    let r = (v + half) % s;
    if (r < 0) r += s;
    return r - half;
  }

  function wrapDelta(target, origin, size) {
    const s = size || SURF_SIZE;
    const half = s / 2;
    let d = target - origin;
    if (d > half) d -= s;
    if (d < -half) d += s;
    return d;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hashStr(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  const BIOMES = {
    lush: {
      id: "lush",
      label: "Paradise",
      weatherKind: "fireflies",
      weatherName: "Luminous Rain",
      planetColors: ["#2563eb", "#10b981", "#22c55e"],
      atmo: "rgba(56, 232, 255, 0.36)",
      ground: "#112b20",
      groundPatch: "#183d2c",
      poolColor: "#1d6fa5",
      particleColor: "rgba(134, 255, 198, 0.65)",
      floraColors: ["#34d399", "#2dd4bf", "#a3e635"],
      mineralColors: ["#64748b", "#38bdf8", "#fbbf24"],
      primaryRes: "carbon",
      secondaryRes: "ferrite",
      floraNames: ["Lumina Fern", "Azure Canopy", "Pulse Willow", "Verdant Spire", "Glowcap Moss"],
      mineralNames: ["River Basalt", "Cobalt Geode", "Mossy Ferrite", "Sunlit Quartz"]
    },
    frozen: {
      id: "frozen",
      label: "Glacial",
      weatherKind: "snow",
      weatherName: "Snow Flurries",
      planetColors: ["#7dd3fc", "#bae6fd", "#38bdf8"],
      atmo: "rgba(186, 230, 253, 0.42)",
      ground: "#112233",
      groundPatch: "#19324a",
      poolColor: "#38bdf8",
      particleColor: "rgba(224, 242, 254, 0.78)",
      floraColors: ["#67e8f9", "#a5f3fc", "#818cf8"],
      mineralColors: ["#93c5fd", "#38e8ff", "#e0f2fe"],
      primaryRes: "cobalt",
      secondaryRes: "ferrite",
      floraNames: ["Frost Pine", "Cryo Frond", "Glacier Bloom", "Rime Stalk", "Icicle Reed"],
      mineralNames: ["Glacial Cobalt", "Cryo Shard", "Permafrost Ore", "Starlight Ice"]
    },
    desert: {
      id: "desert",
      label: "Arid",
      weatherKind: "sand",
      weatherName: "Sand Gusts",
      planetColors: ["#d97706", "#f59e0b", "#b45309"],
      atmo: "rgba(251, 191, 36, 0.34)",
      ground: "#2b1d10",
      groundPatch: "#3b2715",
      poolColor: "#92400e",
      particleColor: "rgba(253, 214, 110, 0.55)",
      floraColors: ["#84cc16", "#eab308", "#fb923c"],
      mineralColors: ["#d97706", "#a8a29e", "#fde047"],
      primaryRes: "ferrite",
      secondaryRes: "gold",
      floraNames: ["Dune Cactus", "Amber Spine", "Sunburst Agave", "Mirage Pod", "Ochre Bush"],
      mineralNames: ["Sandstone Ferrite", "Pyrite Seam", "Desert Gold", "Red Mesa Ore"]
    },
    volcanic: {
      id: "volcanic",
      label: "Scorched",
      weatherKind: "ash",
      weatherName: "Ember Ash",
      planetColors: ["#dc2626", "#ea580c", "#7f1d1d"],
      atmo: "rgba(251, 113, 133, 0.4)",
      ground: "#1d1012",
      groundPatch: "#2d1619",
      poolColor: "#f97316",
      particleColor: "rgba(251, 146, 60, 0.78)",
      floraColors: ["#fb923c", "#f43f5e", "#facc15"],
      mineralColors: ["#57534e", "#fbbf24", "#f97316"],
      primaryRes: "gold",
      secondaryRes: "ferrite",
      floraNames: ["Cinder Bulb", "Ember Root", "Magma Lotus", "Ash Thistle", "Sulfur Vine"],
      mineralNames: ["Obsidian Core", "Volcanic Gold", "Basalt Cluster", "Thermal Vein"]
    },
    toxic: {
      id: "toxic",
      label: "Fungal",
      weatherKind: "spores",
      weatherName: "Glowing Spores",
      planetColors: ["#65a30d", "#84cc16", "#4d7c0f"],
      atmo: "rgba(163, 230, 53, 0.36)",
      ground: "#162111",
      groundPatch: "#203018",
      poolColor: "#84cc16",
      particleColor: "rgba(190, 242, 100, 0.68)",
      floraColors: ["#a3e635", "#4ade80", "#c084fc"],
      mineralColors: ["#84cc16", "#38bdf8", "#a8a29e"],
      primaryRes: "carbon",
      secondaryRes: "cobalt",
      floraNames: ["Spore Umbrella", "Acid Mycelia", "Neon Toadstool", "Blight Pod", "Mire Tendril"],
      mineralNames: ["Venom Crystal", "Cobalt Sporestone", "Caustic Ferrite", "Emerald Crust"]
    },
    exotic: {
      id: "exotic",
      label: "Anomalous",
      weatherKind: "glitch",
      weatherName: "Phase Static",
      planetColors: ["#7c3aed", "#a855f7", "#3b82f6"],
      atmo: "rgba(167, 139, 250, 0.45)",
      ground: "#161029",
      groundPatch: "#22183f",
      poolColor: "#8b5cf6",
      particleColor: "rgba(196, 181, 253, 0.72)",
      floraColors: ["#c084fc", "#38e8ff", "#f472b6"],
      mineralColors: ["#fde047", "#a78bfa", "#38e8ff"],
      primaryRes: "gold",
      secondaryRes: "cobalt",
      floraNames: ["Hexa Crystal", "Void Prism", "Aether Spire", "Chrono Bloom", "Singularity Reed"],
      mineralNames: ["Astral Gold", "Phase Cobalt", "Monolith Shard", "Quantum Ore"]
    }
  };

  const BIOME_KEYS = Object.keys(BIOMES);

  const STAR_CLASSES = [
    { name: "Yellow G-Class", color: "#fde047", nebula: ["rgba(56, 189, 248, 0.09)", "rgba(167, 139, 250, 0.07)"] },
    { name: "Blue O-Class", color: "#60a5fa", nebula: ["rgba(59, 130, 246, 0.11)", "rgba(45, 212, 191, 0.08)"] },
    { name: "Red M-Class", color: "#fb7185", nebula: ["rgba(244, 63, 94, 0.10)", "rgba(251, 146, 60, 0.07)"] },
    { name: "Emerald E-Class", color: "#34d399", nebula: ["rgba(16, 185, 129, 0.10)", "rgba(56, 232, 255, 0.08)"] },
    { name: "Violet X-Class", color: "#c084fc", nebula: ["rgba(139, 92, 246, 0.12)", "rgba(236, 72, 153, 0.08)"] }
  ];

  const ARTIFACT_LORE = [
    "An ancient star chart hums inside the monolith — coordinates to deeper sectors decoded.",
    "Fossilized hull plating from an older Aethelred expedition. Reserve Units recovered.",
    "A resonant crystal obelisk pulses in harmony with your ship's hyperdrive.",
    "Encrypted beacon log: 'Beyond the third rim, the anomalous worlds sing in gold.'",
    "Dormant sentinel relay bypassed. Rare mineral cache unlocked."
  ];

  const PRESET_SYSTEMS = [
    { id: "sys-0", name: "Solis Reach", gx: 0, gy: 0, seed: 104729, starClass: 0, tier: 1 },
    { id: "sys-1", name: "Vespera Drift", gx: 1.1, gy: -0.7, seed: 229183, starClass: 1, tier: 2 },
    { id: "sys-2", name: "Kaelen Rift", gx: -1.3, gy: 0.9, seed: 391847, starClass: 2, tier: 2 },
    { id: "sys-3", name: "Onyx Halo", gx: 2.2, gy: 1.2, seed: 512903, starClass: 3, tier: 3 },
    { id: "sys-4", name: "Aurelia Core", gx: -2.4, gy: -1.5, seed: 684211, starClass: 4, tier: 3 },
    { id: "sys-5", name: "Nyx Expanse", gx: 3.4, gy: -1.8, seed: 842917, starClass: 4, tier: 4 },
    { id: "sys-6", name: "Helios Verge", gx: -0.6, gy: -2.6, seed: 951273, starClass: 0, tier: 3 },
    { id: "sys-7", name: "Cygnus Veil", gx: 1.8, gy: 2.9, seed: 731829, starClass: 1, tier: 4 }
  ];

  const SYLLABLES_A = ["Sol", "Ver", "Kae", "Ony", "Aur", "Nyx", "Zeph", "Thal", "Or", "Cyg", "Vex", "Lyr", "Ery", "Dra"];
  const SYLLABLES_B = ["is", "a", "en", "on", "ia", "ar", "os", "um", "ix", "or", "el", "an"];
  const PLANET_SUFFIX = ["Prime", "IV", "Minor", "Reach", "VII", "Haven", "II", "V", "Drift", "IX", "Outpost"];

  function makeName(rng, withSuffix) {
    const a = SYLLABLES_A[Math.floor(rng() * SYLLABLES_A.length)];
    const b = SYLLABLES_B[Math.floor(rng() * SYLLABLES_B.length)];
    const c = rng() > 0.45 ? SYLLABLES_B[Math.floor(rng() * SYLLABLES_B.length)] : "";
    const base = a + b + c;
    if (withSuffix && rng() > 0.45) {
      return base + " " + PLANET_SUFFIX[Math.floor(rng() * PLANET_SUFFIX.length)];
    }
    return base;
  }

  function generateExtraSystem(index) {
    const rng = mulberry32(hashStr("extra-sys-" + index));
    const angle = index * 2.3999632;
    const dist = 3.2 + (index - PRESET_SYSTEMS.length) * 0.75 + rng() * 0.6;
    return {
      id: "sys-" + index,
      name: makeName(rng, false) + " Sector",
      gx: +(Math.cos(angle) * dist).toFixed(2),
      gy: +(Math.sin(angle) * dist).toFixed(2),
      seed: Math.floor(rng() * 1e9),
      starClass: Math.floor(rng() * STAR_CLASSES.length),
      tier: Math.min(5, 3 + Math.floor((index - PRESET_SYSTEMS.length) / 2))
    };
  }

  function getGalaxySystems(count) {
    const target = count || 10;
    const list = PRESET_SYSTEMS.slice();
    while (list.length < target) {
      list.push(generateExtraSystem(list.length));
    }
    return list;
  }

  function generateSystemMissions(sysMeta) {
    const rng = mulberry32(sysMeta.seed ^ 0x51a7b3);
    const tier = sysMeta.tier || 1;
    const scanGoal = 3 + Math.floor(rng() * 3);
    const pirateGoal = 2 + Math.min(3, tier);
    const mineRes = rng() > 0.45 ? "cobalt" : "gold";
    const mineGoal = mineRes === "gold" ? 12 + tier * 5 : 22 + tier * 8;

    return [
      {
        id: sysMeta.id + "-m-scan",
        systemId: sysMeta.id,
        type: "scan",
        title: "Xenobiology Survey",
        desc: "Pulse-scan " + scanGoal + " uncharted worlds, flora, or minerals.",
        goal: scanGoal,
        rewardUnits: 320 + tier * 110,
        rewardWarp: 1,
        rewardRes: null
      },
      {
        id: sysMeta.id + "-m-pirates",
        systemId: sysMeta.id,
        type: "pirates",
        title: "Pirate Bounty Contract",
        desc: "Destroy " + pirateGoal + " hostile Pirate Raiders in space.",
        goal: pirateGoal,
        rewardUnits: 420 + tier * 150,
        rewardWarp: 0,
        rewardRes: { gold: 8 + tier * 3 }
      },
      {
        id: sysMeta.id + "-m-mine",
        systemId: sysMeta.id,
        type: "mine",
        resType: mineRes,
        title: (mineRes === "gold" ? "Gold" : "Cobalt") + " Extraction Order",
        desc: "Mine " + mineGoal + " " + (mineRes === "gold" ? "Gold (Au)" : "Cobalt (Co)") + " from asteroids or planet surfaces.",
        goal: mineGoal,
        rewardUnits: 360 + tier * 120,
        rewardWarp: 0,
        rewardRes: { cobalt: 12 + tier * 4 }
      }
    ];
  }

  function generateSystem(sysMeta) {
    const rng = mulberry32(sysMeta.seed);
    const star = STAR_CLASSES[sysMeta.starClass % STAR_CLASSES.length];
    const tier = sysMeta.tier || 1;
    const planetCount = sysMeta.id === "sys-0" ? 5 : 4 + Math.floor(rng() * 3);
    const planets = [];

    for (let i = 0; i < planetCount; i++) {
      let biomeKey;
      if (sysMeta.id === "sys-0" && i === 0) biomeKey = "lush";
      else if (sysMeta.id === "sys-0" && i === 1) biomeKey = "frozen";
      else if (sysMeta.id === "sys-0" && i === 2) biomeKey = "desert";
      else if (sysMeta.id === "sys-0" && i === 3) biomeKey = "volcanic";
      else if (sysMeta.id === "sys-0" && i === 4) biomeKey = "exotic";
      else biomeKey = BIOME_KEYS[Math.floor(rng() * BIOME_KEYS.length)];

      const biome = BIOMES[biomeKey];
      const angle = (i / planetCount) * Math.PI * 2 + (rng() - 0.5) * 0.55;
      const dist = i === 0 && sysMeta.id === "sys-0" ? 860 : 1180 + i * 700 + rng() * 360;
      const r = 145 + Math.floor(rng() * 95);
      const hasRings = rng() > 0.55 || (sysMeta.id === "sys-0" && i === 4);
      const name =
        sysMeta.id === "sys-0" && i === 0
          ? "Terra Nova"
          : sysMeta.id === "sys-0" && i === 1
          ? "Cryos IV"
          : sysMeta.id === "sys-0" && i === 2
          ? "Dune Prime"
          : makeName(rng, true);

      const planet = {
        id: sysMeta.id + "-p" + i,
        systemId: sysMeta.id,
        name: name,
        biomeKey: biomeKey,
        biome: biome,
        x: Math.round(Math.cos(angle) * dist),
        y: Math.round(Math.sin(angle) * dist),
        r: r,
        color: biome.planetColors[0],
        color2: biome.planetColors[1],
        hasRings: hasRings,
        ringColor: biome.atmo,
        ringTilt: (rng() - 0.5) * 0.7,
        seed: Math.floor(rng() * 1e9),
        moons: []
      };

      if (rng() > 0.42 || (sysMeta.id === "sys-0" && i === 0)) {
        const moonBiomeKey = BIOME_KEYS[Math.floor(rng() * BIOME_KEYS.length)];
        const mAngle = rng() * Math.PI * 2;
        const mOrbit = r + 135 + rng() * 55;
        planet.moons.push({
          id: planet.id + "-m0",
          systemId: sysMeta.id,
          parentId: planet.id,
          name: planet.name + " Moon",
          biomeKey: moonBiomeKey,
          biome: BIOMES[moonBiomeKey],
          orbitDist: mOrbit,
          orbitAngle: mAngle,
          orbitSpeed: 0.00018 + rng() * 0.00015,
          x: planet.x + Math.cos(mAngle) * mOrbit,
          y: planet.y + Math.sin(mAngle) * mOrbit,
          r: 58 + Math.floor(rng() * 20),
          color: BIOMES[moonBiomeKey].planetColors[0],
          color2: BIOMES[moonBiomeKey].planetColors[1],
          hasRings: false,
          seed: Math.floor(rng() * 1e9),
          isMoon: true
        });
      }

      planets.push(planet);
    }

    const stAngle = sysMeta.id === "sys-0" ? -0.85 : rng() * Math.PI * 2;
    const stDist = sysMeta.id === "sys-0" ? 640 : 840 + rng() * 400;
    const station = {
      id: sysMeta.id + "-station",
      name: sysMeta.name + " Orbital",
      x: Math.round(Math.cos(stAngle) * stDist),
      y: Math.round(Math.sin(stAngle) * stDist),
      r: 72
    };

    const blackholes = [];
    const bhCount = 1 + (rng() > 0.45 ? 1 : 0);
    for (let i = 0; i < bhCount; i++) {
      const ba = rng() * Math.PI * 2;
      const bd = 2300 + rng() * 1800;
      blackholes.push({
        x: Math.round(Math.cos(ba) * bd),
        y: Math.round(Math.sin(ba) * bd),
        r: 95 + Math.floor(rng() * 40)
      });
    }

    // Space Pirate Raiders patrolling asteroid belts & outer lanes
    const pirates = [];
    const pirateCount = 3 + Math.min(4, tier);
    for (let i = 0; i < pirateCount; i++) {
      const pa = (i / pirateCount) * Math.PI * 2 + rng() * 0.6;
      const pd = 950 + rng() * 1700;
      const hp = 55 + tier * 24;
      pirates.push({
        id: sysMeta.id + "-pir-" + i,
        name: tier >= 3 ? "Crimson Corsair" : "Pirate Raider",
        x: Math.round(Math.cos(pa) * pd),
        y: Math.round(Math.sin(pa) * pd),
        homeX: Math.round(Math.cos(pa) * pd),
        homeY: Math.round(Math.sin(pa) * pd),
        vx: 0,
        vy: 0,
        angle: rng() * Math.PI * 2,
        r: 20,
        hp: hp,
        maxHp: hp,
        tier: tier,
        fireCd: 1.0 + rng() * 1.2,
        telegraph: 0,
        alert: false
      });
    }

    return {
      meta: sysMeta,
      star: star,
      planets: planets,
      station: station,
      blackholes: blackholes,
      pirates: pirates,
      missions: generateSystemMissions(sysMeta)
    };
  }

  function generatePlanetSurface(body) {
    const rng = mulberry32(body.seed);
    const biome = body.biome;
    const patches = [];
    const pools = [];
    const props = [];
    const sentinels = [];

    for (let i = 0; i < 36; i++) {
      patches.push({
        x: (rng() - 0.5) * SURF_SIZE,
        y: (rng() - 0.5) * SURF_SIZE,
        rx: 90 + rng() * 170,
        ry: 60 + rng() * 120,
        rot: rng() * Math.PI
      });
    }

    for (let i = 0; i < 11; i++) {
      const px = (rng() - 0.5) * (SURF_SIZE - 260);
      const py = (rng() - 0.5) * (SURF_SIZE - 260);
      if (Math.hypot(px, py) < 220) continue;
      pools.push({
        x: px,
        y: py,
        rx: 65 + rng() * 105,
        ry: 45 + rng() * 80,
        rot: rng() * Math.PI
      });
    }

    for (let i = 0; i < 28; i++) {
      const x = (rng() - 0.5) * (SURF_SIZE - 140);
      const y = (rng() - 0.5) * (SURF_SIZE - 140);
      if (Math.hypot(x, y) < 150) continue;
      const speciesIdx = Math.floor(rng() * biome.floraNames.length);
      props.push({
        id: body.id + "-f-" + i,
        kind: "flora",
        speciesKey: body.id + "-flora-" + speciesIdx,
        name: biome.floraNames[speciesIdx],
        x: x,
        y: y,
        r: 16 + rng() * 14,
        hp: 45,
        maxHp: 45,
        color: biome.floraColors[speciesIdx % biome.floraColors.length],
        resource: "carbon",
        yieldAmt: 6 + Math.floor(rng() * 5),
        scanUnits: 120 + Math.floor(rng() * 80),
        splitLevel: 2
      });
    }

    for (let i = 0; i < 30; i++) {
      const x = (rng() - 0.5) * (SURF_SIZE - 140);
      const y = (rng() - 0.5) * (SURF_SIZE - 140);
      if (Math.hypot(x, y) < 140) continue;
      const mIdx = Math.floor(rng() * biome.mineralNames.length);
      const rareRoll = rng();
      const resource = rareRoll > 0.78 ? "gold" : rareRoll > 0.45 ? biome.primaryRes : biome.secondaryRes;
      props.push({
        id: body.id + "-m-" + i,
        kind: "mineral",
        speciesKey: body.id + "-min-" + mIdx,
        name: biome.mineralNames[mIdx],
        x: x,
        y: y,
        r: 18 + rng() * 20,
        hp: 65,
        maxHp: 65,
        color: biome.mineralColors[mIdx % biome.mineralColors.length],
        resource: resource,
        yieldAmt: 7 + Math.floor(rng() * 6),
        scanUnits: 140 + Math.floor(rng() * 90),
        splitLevel: 0
      });
    }

    // 2–3 Ancient Monoliths / Artifacts
    const artCount = 2 + (rng() > 0.5 ? 1 : 0);
    for (let i = 0; i < artCount; i++) {
      const angle = (i / artCount) * Math.PI * 2 + rng() * 0.9;
      const dist = 420 + rng() * 560;
      const ax = wrapCoord(Math.cos(angle) * dist);
      const ay = wrapCoord(Math.sin(angle) * dist);
      props.push({
        id: body.id + "-a-" + i,
        kind: "artifact",
        speciesKey: body.id + "-art-" + i,
        name: i === 0 ? "Ancient Monolith" : "Aethelred Beacon",
        lore: ARTIFACT_LORE[Math.floor(rng() * ARTIFACT_LORE.length)],
        x: ax,
        y: ay,
        r: 28,
        hp: 9999,
        maxHp: 9999,
        color: "#38e8ff",
        resource: "gold",
        yieldAmt: 12,
        scanUnits: 320,
        claimed: false
      });

      // Spawn a Planetary Sentinel patrolling near each Monolith
      sentinels.push({
        id: body.id + "-sent-" + i,
        name: "Planetary Sentinel",
        x: wrapCoord(ax + 95),
        y: wrapCoord(ay + 50),
        homeX: ax,
        homeY: ay,
        angle: rng() * Math.PI * 2,
        r: 17,
        hp: 60,
        maxHp: 60,
        alert: false,
        fireCd: 1.2,
        telegraph: 0
      });
    }

    // 2 Crashed Freighters / Tech Drop Pods
    for (let i = 0; i < 2; i++) {
      const angle = i * Math.PI + 0.7 + rng() * 0.7;
      const dist = 540 + rng() * 520;
      const fx = wrapCoord(Math.cos(angle) * dist);
      const fy = wrapCoord(Math.sin(angle) * dist);
      props.push({
        id: body.id + "-fr-" + i,
        kind: "freighter",
        speciesKey: body.id + "-fr-" + i,
        name: i === 0 ? "Crashed Freighter" : "Tech Drop Pod",
        x: fx,
        y: fy,
        r: i === 0 ? 34 : 24,
        hp: 9999,
        maxHp: 9999,
        color: "#fb923c",
        resource: i === 0 ? "cobalt" : "gold",
        yieldAmt: i === 0 ? 18 : 10,
        warpBonus: i === 0 ? 1 : 0,
        scanUnits: 260
      });

      if (i === 0) {
        sentinels.push({
          id: body.id + "-sent-fr-" + i,
          name: "Sentinel Drone",
          x: wrapCoord(fx - 90),
          y: wrapCoord(fy + 60),
          homeX: fx,
          homeY: fy,
          angle: rng() * Math.PI * 2,
          r: 16,
          hp: 55,
          maxHp: 55,
          alert: false,
          fireCd: 1.4,
          telegraph: 0
        });
      }
    }

    return { patches: patches, pools: pools, props: props, sentinels: sentinels };
  }

  return {
    SURF_SIZE: SURF_SIZE,
    wrapCoord: wrapCoord,
    wrapDelta: wrapDelta,
    BIOMES: BIOMES,
    STAR_CLASSES: STAR_CLASSES,
    mulberry32: mulberry32,
    hashStr: hashStr,
    getGalaxySystems: getGalaxySystems,
    generateSystem: generateSystem,
    generateSystemMissions: generateSystemMissions,
    generatePlanetSurface: generatePlanetSurface
  };
})();
