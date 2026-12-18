/* Space Colonizer V8.0 — Procedural Web Audio Engine (user-gesture gated) */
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
      ctx.resume().catch(() => {});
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

  function playTone(freq, endFreq, duration, type = "sine", vol = 0.12, delay = 0) {
    const c = ensure();
    if (!c) return;
    const now = c.currentTime + delay;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function playNoise(duration, vol = 0.1, filterFreq = 900) {
    const c = ensure();
    if (!c) return;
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
    filt.frequency.value = filterFreq;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, c.currentTime);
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
    laserGain.gain.value = 0.035;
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
    unlock,
    setMuted,
    isMuted,
    startLaser,
    stopLaser,
    click() {
      playTone(620, 460, 0.05, "triangle", 0.06);
    },
    scan() {
      playTone(320, 1280, 0.42, "sine", 0.11);
      playTone(640, 1760, 0.35, "triangle", 0.06, 0.08);
    },
    discover() {
      playTone(523.25, 523.25, 0.14, "triangle", 0.1, 0);
      playTone(659.25, 659.25, 0.14, "triangle", 0.1, 0.1);
      playTone(783.99, 1046.5, 0.28, "sine", 0.11, 0.2);
    },
    upgrade() {
      playTone(392, 587.33, 0.12, "triangle", 0.1, 0);
      playTone(587.33, 783.99, 0.18, "sine", 0.12, 0.11);
      playTone(783.99, 1174.66, 0.28, "sine", 0.11, 0.22);
    },
    shatter() {
      playNoise(0.24, 0.14, 720);
      playTone(150, 48, 0.2, "sawtooth", 0.09);
    },
    land() {
      playNoise(0.45, 0.09, 550);
      playTone(280, 85, 0.45, "sine", 0.1);
    },
    takeoff() {
      playNoise(0.4, 0.09, 1200);
      playTone(95, 360, 0.42, "sawtooth", 0.08);
    },
    warp() {
      playTone(110, 880, 0.75, "sawtooth", 0.09);
      playTone(220, 1320, 0.65, "sine", 0.09, 0.12);
      playNoise(0.7, 0.08, 1600);
    },
    boost() {
      playTone(160, 310, 0.16, "triangle", 0.08);
    },
    trade() {
      playTone(880, 1320, 0.12, "sine", 0.09);
      playTone(1174, 1568, 0.16, "sine", 0.09, 0.09);
    }
  };
})();
