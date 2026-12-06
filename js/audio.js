/* =========================================================
 *  효과음 (점프 / 피격 / 크리 / 튕김 / 아그작 / 게임오버 / 클리어)
 * ========================================================= */
(function () {
  const App = window.App;
  let ac = null;
  function ensure() {
    if (!ac) {
      try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ac = null; }
    }
    if (ac && ac.state === 'suspended') ac.resume();
    return ac;
  }
  function vol() { const S = App.state.settings; return S.sound ? S.volume : 0; }

  function tone(freq, dur, type, v, slideTo, delay) {
    const V = vol(); if (!V) return;
    const c = ensure(); if (!c) return;
    const t0 = c.currentTime + (delay || 0);
    const o = c.createOscillator(), g = c.createGain();
    o.type = type || 'square';
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime((v || 0.2) * V, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(c.destination);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }
  function noise(dur, v, delay) {
    const V = vol(); if (!V) return;
    const c = ensure(); if (!c) return;
    const t0 = c.currentTime + (delay || 0);
    const len = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const s = c.createBufferSource(); s.buffer = buf;
    const g = c.createGain(); g.gain.value = (v || 0.2) * V;
    s.connect(g); g.connect(c.destination); s.start(t0);
  }

  let lastBonk = 0, lastChomp = 0;
  App.sfx = {
    unlock: ensure,
    jump() { tone(440, 0.11, 'square', 0.1, 800); },
    hit() { tone(260, 0.16, 'sawtooth', 0.18, 90); noise(0.08, 0.18); },
    crit() {
      tone(1250, 0.06, 'square', 0.22, 1850);
      tone(180, 0.45, 'sawtooth', 0.28, 40, 0.05);
      noise(0.35, 0.35, 0.02);
    },
    bonk() {
      const now = performance.now(); if (now - lastBonk < 60) return; lastBonk = now;
      tone(150, 0.06, 'triangle', 0.16, 90);
    },
    dizzy() {
      tone(520, 0.08, 'sine', 0.12, 340);
      tone(440, 0.12, 'sine', 0.1, 280, 0.08);
    },
    roar() {
      tone(140, 0.28, 'sawtooth', 0.2, 65);
      tone(190, 0.25, 'square', 0.12, 95, 0.04);
    },
    chomp() {
      const now = performance.now(); if (now - lastChomp < 70) return; lastChomp = now;
      tone(190, 0.06, 'sawtooth', 0.2, 55);
      noise(0.05, 0.22);
    },
    gameover() {
      tone(160, 0.18, 'sawtooth', 0.28, 45);
      noise(0.22, 0.32);
      tone(220, 0.25, 'square', 0.15, 70, 0.18);
    },
    fall() { tone(500, 0.42, 'triangle', 0.2, 60); },
    goal() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, 'square', 0.13, null, i * 0.11)); },
  };
})();
