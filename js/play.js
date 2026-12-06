/* =========================================================
 *  플레이 전용 부트스트랩 (SMILEMO_MAP 기반)
 * ========================================================= */
(function () {
  const App = window.App = window.App || {};
  const $ = id => document.getElementById(id);

  App.TILE = 40;
  const map = window.SMILEMO_MAP;

  App.state = {
    name: map.name || '스마일모',
    spawn: map.spawn ? { x: map.spawn.x | 0, y: map.spawn.y | 0 } : { x: 2, y: -1 },
    blocks: map.blocks || [],
    blockMap: new Map((map.blocks || []).map(b => [b.id, b])),
    settings: Object.assign({}, map.settings || {}),
    character: Object.assign({ image: null, hurtImage: null }, map.character || {}),
    background: Object.assign({ image: null }, map.background || {}),
    tiles: new Map(),
    tileMeta: new Map(),
    mode: 'play',
  };

  for (const t of map.tiles || []) {
    if (Array.isArray(t) && App.state.blockMap.has(String(t[2]))) {
      App.state.tiles.set((t[0] | 0) + ',' + (t[1] | 0), String(t[2]));
    }
  }
  if (map.tileMeta) {
    for (const k in map.tileMeta) {
      if (App.state.tiles.has(k)) App.state.tileMeta.set(k, { ...map.tileMeta[k] });
    }
  }

  let started = false;
  let paused = false;
  let hudCache = {};
  function fmtTime(t) {
    const m = Math.floor(t / 60), s = t - m * 60;
    return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`;
  }
  function setText(id, v) { if (hudCache[id] !== v) { hudCache[id] = v; $(id).textContent = v; } }

  App.ui = {
    updateHud(G) {
      setText('hudTime', fmtTime(G.stats.time));
      setText('hudHits', String(G.stats.hits));
      setText('hudCrits', String(G.stats.crits));
      setText('hudFalls', String(G.stats.falls));
      const p = G.player;
      const total = Math.max(1, Math.round((G.goalX - G.spawnPt.x) / App.TILE));
      const cur = p ? Math.max(0, Math.round((p.x + p.w / 2 - G.spawnPt.x) / App.TILE)) : 0;
      const pct = Math.min(100, Math.round((cur / total) * 100));
      setText('hudDist', `${cur} / ${total}칸 (${pct}%)`);
    },
    showResult(isClear, msg, s) {
      const S = App.state.settings;
      const ov = $('clearOverlay');
      const box = ov.querySelector('.result-box');
      box.classList.toggle('gameover', !isClear);
      $('resultTitle').textContent = isClear ? (S.clearTitle || '🎉 STAGE CLEAR! 🎉') : (S.gameoverTitle || '💀 GAME OVER 💀');
      $('resultSub').textContent = msg || '';
      $('clearStats').innerHTML =
        `<span>⏱️ 시간</span><b>${fmtTime(s.time)}</b>` +
        `<span>💥 가시·몹 피격</span><b>${s.hits}</b>` +
        `<span>⚡ 크리티컬</span><b>${s.crits}</b>` +
        `<span>🏃 최고 도달 거리</span><b>${s.bestDist}칸</b>` +
        `<span>🕳️ 낙사</span><b>${s.falls}</b>`;
      ov.classList.remove('hidden');
    },
    hideOverlay() {
      $('clearOverlay').classList.add('hidden');
    },
    flash(color) {
      const f = $('flash');
      f.style.background = color || '#ffffff';
      f.style.transition = 'none'; f.style.opacity = '0.5';
      void f.offsetWidth;
      f.style.transition = 'opacity .35s ease-out'; f.style.opacity = '0';
    },
    togglePause() {
      if (!started || App.game.finished || App.game.gameOver) return;
      paused = !paused;
      App.game.clearKeys();
      $('pauseOverlay').classList.toggle('hidden', !paused);
      if (!paused) App.canvas.focus();
    },
  };

  function beginPlay() {
    if (started) return;
    started = true;
    App.sfx.unlock();
    $('titleOverlay').classList.add('hidden');
    App.canvas.focus();
  }

  function restartGame() {
    paused = false;
    $('pauseOverlay').classList.add('hidden');
    App.ui.hideOverlay();
    App.sfx.unlock();
    App.game.start();
    App.canvas.focus();
  }

  function updateSoundBtn() {
    const on = !!App.state.settings.sound;
    $('btnSound').textContent = on ? '🔊 소리 ON' : '🔇 소리 OFF';
  }

  function resize() {
    const c = App.canvas;
    App.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(c.clientWidth * App.dpr));
    const h = Math.max(1, Math.floor(c.clientHeight * App.dpr));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  }

  window.addEventListener('keydown', e => {
    if (!started) {
      if (['Space', 'Enter'].includes(e.code)) {
        beginPlay();
        e.preventDefault();
        return;
      }
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'KeyA', 'KeyD', 'KeyW'].includes(e.code)) {
        beginPlay();
      } else {
        return;
      }
    }
    if (paused) {
      if (e.code === 'Escape') { App.ui.togglePause(); e.preventDefault(); }
      else if (e.code === 'KeyR') { restartGame(); e.preventDefault(); }
      return;
    }
    if (App.game.keyDown(e)) e.preventDefault();
  });
  window.addEventListener('keyup', e => {
    if (started && !paused) App.game.keyUp(e);
  });
  window.addEventListener('blur', () => App.game.clearKeys());
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('button');
    if (b) b.blur();
  });

  const STEP = 1 / 120;
  let last = performance.now(), acc = 0;
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    resize();
    if (started && !paused && App.game.active) {
      acc += dt;
      let n = 0;
      while (acc >= STEP && n < 30) { App.game.step(STEP); acc -= STEP; n++; }
      if (n >= 30) acc = 0;
      App.game.updateVisual(dt);
    } else {
      acc = 0;
    }
    App.game.render(App.ctx);
    requestAnimationFrame(frame);
  }

  function init() {
    App.canvas = $('canvas');
    App.ctx = App.canvas.getContext('2d');
    $('gameTitle').textContent = App.state.name;
    document.title = App.state.name + ' - 플레이';
    updateSoundBtn();

    $('btnStartGame').addEventListener('click', beginPlay);
    $('btnRestart').addEventListener('click', restartGame);
    $('btnClearRetry').addEventListener('click', restartGame);
    $('btnResume').addEventListener('click', () => App.ui.togglePause());
    $('btnPauseRetry').addEventListener('click', restartGame);
    $('btnSound').addEventListener('click', () => {
      App.state.settings.sound = !App.state.settings.sound;
      if (App.state.settings.sound) App.sfx.unlock();
      updateSoundBtn();
    });

    App.game.start();
    resize();
    requestAnimationFrame(frame);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
