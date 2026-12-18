/* Space Colonizer V9.0 — Procedural Web Audio Engine (user-gesture gated) */
window.SpaceAudio = (function () {
  let ctx = null;
  let muted = false;
  let laserOsc = null;
  let laserGain = null;

  function ensure() {
    if (muted) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(function () {});
    }
    return ctx;
  }

  function unlock() {
    ensure();
  }

  function setMuted(m) {
    muted = !!m;
    if (muted) stopLaser();
    return muted;
  }

  function isMuted() {
    return muted;
  }

  function playTone(freq, endFreq, duration, type, vol, delay) {
    const c = ensure();
    if (!c) return;
    const tType = type || "sine";
    const tVol = vol !== undefined ? vol : 0.12;
    const tDelay = delay || 0;
    const now = c.currentTime + tDelay;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = tType;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(tVol, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function playNoise(duration, vol, filterFreq) {
    const c = ensure();
    if (!c) return;
    const tVol = vol !== undefined ? vol : 0.1;
    const fFreq = filterFreq || 900;
    const bufSize = Math.floor(c.sampleRate * duration);
    const buf = c.createBuffer(1, bufSize, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufSize);
    }
    const src = c.createBufferSource();
    src.buffer = buf;
    const filt = c.createBiquadFilter();
    filt.type = "lowpass";
    filt.frequency.value = fFreq;
    const g = c.createGain();
    g.gain.setValueAtTime(tVol, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + duration);
    src.connect(filt);
    filt.connect(g);
    g.connect(c.destination);
    src.start();
  }

  function startLaser(onFoot) {
    const c = ensure();
    if (!c) return;
    if (laserOsc) return;
    laserOsc = c.createOscillator();
    laserGain = c.createGain();
    laserOsc.type = "sawtooth";
    laserOsc.frequency.value = onFoot ? 175 : 130;
    const filt = c.createBiquadFilter();
    filt.type = "bandpass";
    filt.frequency.value = onFoot ? 620 : 480;
    laserGain.gain.value = 0.032;
    laserOsc.connect(filt);
    filt.connect(laserGain);
    laserGain.connect(c.destination);
    laserOsc.start();
  }

  function stopLaser() {
    if (laserOsc) {
      try { laserOsc.stop(); } catch (e) {}
      try { laserOsc.disconnect(); } catch (e) {}
      laserOsc = null;
    }
    if (laserGain) {
      try { laserGain.disconnect(); } catch (e) {}
      laserGain = null;
    }
  }

  return {
    unlock: unlock,
    setMuted: setMuted,
    isMuted: isMuted,
    startLaser: startLaser,
    stopLaser: stopLaser,
    click: function () {
      playTone(620, 460, 0.05, "triangle", 0.06);
    },
    scan: function () {
      playTone(320, 1280, 0.42, "sine", 0.11);
      playTone(640, 1760, 0.35, "triangle", 0.06, 0.08);
    },
    discover: function () {
      playTone(523.25, 523.25, 0.14, "triangle", 0.1, 0);
      playTone(659.25, 659.25, 0.14, "triangle", 0.1, 0.1);
      playTone(783.99, 1046.5, 0.28, "sine", 0.11, 0.2);
    },
    upgrade: function () {
      playTone(392, 587.33, 0.12, "triangle", 0.1, 0);
      playTone(587.33, 783.99, 0.18, "sine", 0.12, 0.11);
      playTone(783.99, 1174.66, 0.28, "sine", 0.11, 0.22);
    },
    shatter: function () {
      playNoise(0.24, 0.14, 720);
      playTone(150, 48, 0.2, "sawtooth", 0.09);
    },
    land: function () {
      playNoise(0.45, 0.09, 550);
      playTone(280, 85, 0.45, "sine", 0.1);
    },
    takeoff: function () {
      playNoise(0.4, 0.09, 1200);
      playTone(95, 360, 0.42, "sawtooth", 0.08);
    },
    warp: function () {
      playTone(110, 880, 0.75, "sawtooth", 0.09);
      playTone(220, 1320, 0.65, "sine", 0.09, 0.12);
      playNoise(0.7, 0.08, 1600);
    },
    boost: function () {
      playTone(160, 310, 0.16, "triangle", 0.08);
    },
    trade: function () {
      playTone(880, 1320, 0.12, "sine", 0.09);
      playTone(1174, 1568, 0.16, "sine", 0.09, 0.09);
    },
    pulseShot: function () {
      playTone(780, 210, 0.11, "sawtooth", 0.075);
    },
    enemyShot: function () {
      playTone(440, 140, 0.13, "square", 0.055);
    },
    hit: function () {
      playNoise(0.14, 0.12, 480);
      playTone(130, 55, 0.14, "sawtooth", 0.09);
    },
    explode: function () {
      playNoise(0.42, 0.18, 540);
      playTone(180, 36, 0.36, "sawtooth", 0.12);
    },
    alert: function () {
      playTone(680, 920, 0.11, "square", 0.06, 0);
      playTone(680, 920, 0.11, "square", 0.06, 0.14);
    },
    loot: function () {
      playTone(660, 990, 0.12, "triangle", 0.09, 0);
      playTone(990, 1320, 0.16, "sine", 0.09, 0.08);
    },
    missionDone: function () {
      playTone(523.25, 659.25, 0.14, "triangle", 0.11, 0);
      playTone(659.25, 783.99, 0.14, "triangle", 0.11, 0.12);
      playTone(783.99, 1046.5, 0.22, "sine", 0.12, 0.24);
      playTone(1046.5, 1318.5, 0.32, "sine", 0.11, 0.38);
    }
  };
})();
