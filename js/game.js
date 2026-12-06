/* =========================================================
 *  플레이 모드 - 왼쪽 넉백 / 벽 튕김 ON·OFF / 컷씬 보스 등장 + 추격 도주
 * ========================================================= */
(function () {
  const App = window.App;

  const G = App.game = {
    active: false,
    keys: { left: false, right: false, jump: false, down: false },
    particles: [], popups: [], afterimages: [],
    mobs: [], bosses: [],
    exitGate: null,
    cutscene: null,
    shake: 0, hitstop: 0, time: 0,
    cam: { x: 0, y: 0, zoom: 1 },
    player: null, stats: null,
    finished: false, gameOver: false,
    spawnPt: null, worldBottom: 0, goalX: 0,
    combo: 0,
  };

  const approach = (v, t, d) => (v < t ? Math.min(v + d, t) : Math.max(v - d, t));
  function blockAt(x, y) {
    const id = App.state.tiles.get(x + ',' + y);
    return id ? App.state.blockMap.get(id) : null;
  }
  function isSolid(b) {
    if (!b) return false;
    return b.behavior === 'floor' || (b.behavior === 'spike' && b.params.solid !== false);
  }
  function range(x, y, w, h) {
    const T = App.TILE;
    return [Math.floor(x / T), Math.floor((x + w - 0.001) / T), Math.floor(y / T), Math.floor((y + h - 0.001) / T)];
  }

  /* ---------- 몹 범위 계산 (에디터 / 게임 공용) ---------- */
  App.getMobSpan = function (tx, ty, b) {
    const meta = App.state.tileMeta.get(tx + ',' + ty);
    const patrol = meta && meta.patrol != null ? meta.patrol : (b.params.patrolDist != null ? b.params.patrolDist : 4);
    const dir = meta && meta.dir != null ? meta.dir : (+b.params.startDir || 1);
    const minT = meta && meta.spanMin != null ? meta.spanMin : tx;
    const maxT = meta && meta.spanMax != null ? meta.spanMax : (tx + patrol);
    return { minT, maxT, patrol: Math.max(0, maxT - minT), dir };
  };

  /* ---------- 시작 / 리스폰 ---------- */
  G.start = function (fromPt) {
    const T = App.TILE, sp = App.state.spawn;
    G.spawnPt = fromPt || { x: (sp.x + 0.5) * T, y: (sp.y + 1) * T };
    let maxY = -Infinity;
    G.mobs = []; G.bosses = [];

    for (const [k, id] of App.state.tiles) {
      const i = k.indexOf(',');
      const tx = +k.slice(0, i), ty = +k.slice(i + 1);
      if (ty > maxY) maxY = ty;
      const b = App.state.blockMap.get(id);
      if (!b) continue;

      if (b.behavior === 'mob') {
        const span = App.getMobSpan(tx, ty, b);
        const mw = T * 0.84, mh = T * 0.95;
        const minX = (span.minT + 0.5) * T - mw / 2;
        const maxXPatrol = (span.maxT + 0.5) * T - mw / 2;
        const startX = span.dir < 0 ? maxXPatrol : minX;
        G.mobs.push({
          block: b,
          x: startX, y: (ty + 1) * T - mh, w: mw, h: mh,
          minX, maxX: maxXPatrol,
          dir: span.dir || 1,
          phase: Math.random() * 6,
        });
      } else if (b.behavior === 'boss') {
        const sc = b.params.bossScale || 4.5;
        const sz = T * sc;
        const hx = (tx + 0.5) * T;
        const hy = (ty + 1) * T - sz / 2;
        const off = b.params.triggerOffset != null ? b.params.triggerOffset : 7;
        const useCs = b.params.useCutscene !== false;
        G.bosses.push({
          block: b,
          tx, ty,
          homeX: hx, homeY: hy,
          x: hx, y: hy, sz,
          dir: off >= 0 ? 1 : -1,
          useCutscene: useCs,
          trigTx: tx + off,
          triggerX: (tx + off + 0.5) * T,
          state: useCs ? 'hidden' : 'chase',
          appearScale: useCs ? 0 : 1,
          timer: 1.0,
          vx: 0, vy: 0,
          traveled: 0,
          jaw: 0.3,
          chompPhase: 0,
          lastChompTick: -1,
        });
      }
    }

    G.worldBottom = isFinite(maxY) ? Math.max((maxY + 1) * T, G.spawnPt.y) : G.spawnPt.y;
    const allowExit = !G.bosses.length || G.bosses.some(bs => bs.block.params.clearAtExit !== false);
    G.exitGate = allowExit ? App.findExitGate() : null;
    G.goalX = G.exitGate ? G.exitGate.x : G.spawnPt.x + T * 40;

    G.stats = { hits: 0, crits: 0, falls: 0, time: 0, bestDist: 0, maxCombo: 0 };
    G.combo = 0;
    G.finished = false; G.gameOver = false; G.cutscene = null;
    G.particles.length = 0; G.popups.length = 0; G.afterimages.length = 0;
    G.shake = 0; G.hitstop = 0; G.time = 0;
    for (const k in G.keys) G.keys[k] = false;
    G.resetPlayer(G.spawnPt);
    const p = G.player;
    G.cam.x = p.x + p.w / 2; G.cam.y = p.y + p.h / 2;
    G.active = true;
  };

  G.resetPlayer = function (pt) {
    const S = App.state.settings;
    G.player = {
      x: pt.x - S.playerWidth / 2, y: pt.y - S.playerHeight - 0.01,
      w: S.playerWidth, h: S.playerHeight,
      vx: 0, vy: 0, grounded: false, facing: 1,
      stun: 0, knocked: false, invuln: 0,
      coyote: 0, jumpBuf: 0, jumpsUsed: 0, jumping: false,
      angle: 0, spinDir: -1, crit: false, friction: 1,
      walkPhase: 0, trailTimer: 0,
      paralyzed: false, paralyzeTimer: 0, prone: false,
    };
  };

  G.respawn = function (isFall) {
    G.afterimages.length = 0;
    G.resetPlayer(G.spawnPt);
    G.combo = 0;
    if (isFall) {
      G.stats.falls++;
      App.sfx.fall();
      const p = G.player;
      const ft = App.state.settings.fallText;
      if (ft) G.popup(p.x + p.w / 2, p.y - 12, ft, '#66d9ff', 20);
    }
  };

  /* ---------- 입력 ---------- */
  G.keyDown = function (e) {
    const c = e.code;
    if (c === 'Escape') { if (App.ui && App.ui.togglePause) App.ui.togglePause(); return true; }
    if (G.finished || G.gameOver) {
      if (c === 'Enter' || c === 'KeyR' || c === 'Space') { App.ui.hideOverlay(); G.start(G.spawnPt); return true; }
      return false;
    }
    if (c === 'ArrowLeft' || c === 'KeyA') { G.keys.left = true; return true; }
    if (c === 'ArrowRight' || c === 'KeyD') { G.keys.right = true; return true; }
    if (c === 'ArrowDown' || c === 'KeyS') { G.keys.down = true; return true; }
    if (c === 'Space' || c === 'ArrowUp' || c === 'KeyW' || c === 'KeyZ') {
      if (!G.keys.jump && !e.repeat && G.player) G.player.jumpBuf = Math.max(App.state.settings.jumpBuffer, 1 / 60);
      G.keys.jump = true; return true;
    }
    if (c === 'KeyR') { G.start(G.spawnPt); return true; }
    return false;
  };
  G.keyUp = function (e) {
    const c = e.code;
    if (c === 'ArrowLeft' || c === 'KeyA') G.keys.left = false;
    else if (c === 'ArrowRight' || c === 'KeyD') G.keys.right = false;
    else if (c === 'ArrowDown' || c === 'KeyS') G.keys.down = false;
    else if (c === 'Space' || c === 'ArrowUp' || c === 'KeyW' || c === 'KeyZ') G.keys.jump = false;
  };
  G.clearKeys = function () { for (const k in G.keys) G.keys[k] = false; };

  /* ---------- 플레이어 충돌 이동 (벽 튕김 ON/OFF 지원) ---------- */
  function moveX(p, dx, S) {
    if (!dx) return;
    const oldL = p.x, oldR = p.x + p.w;
    p.x += dx;
    const T = App.TILE;
    const [x0, x1, y0, y1] = range(p.x, p.y, p.w, p.h);
    let hit = false, nx = p.x;
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (!isSolid(blockAt(tx, ty))) continue;
        if (dx > 0) {
          const L = tx * T;
          if (L >= oldR - 0.5 && L - p.w < nx) { nx = L - p.w; hit = true; }
        } else {
          const R = (tx + 1) * T;
          if (R <= oldL + 0.5 && R > nx) { nx = R; hit = true; }
        }
      }
    }
    if (!hit) return;
    p.x = nx;
    const sp = Math.abs(p.vx);
    if (S.bounceOnWall && p.knocked && sp > S.minBounceSpeed && S.wallBounce > 0) {
      p.vx = -p.vx * S.wallBounce;
      p.spinDir = Math.sign(p.vx) || p.spinDir;
      if (sp > 300) {
        App.sfx.bonk();
        G.shake = Math.max(G.shake, Math.min(10, sp / 180));
        G.burst(dx > 0 ? p.x + p.w : p.x, p.y + p.h / 2, 6, '#ffffff', 200);
      }
    } else {
      // 벽에 닿으면 튕기지 않고 거기서 그대로 떨어짐!
      p.vx = 0;
    }
  }

  function moveY(p, dy, S) {
    if (!dy) return;
    const oldT = p.y, oldB = p.y + p.h;
    p.y += dy;
    const T = App.TILE;
    const [x0, x1, y0, y1] = range(p.x, p.y, p.w, p.h);
    let hit = false, ny = p.y, hb = null;
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const b = blockAt(tx, ty);
        if (!isSolid(b)) continue;
        if (dy > 0) {
          const top = ty * T;
          if (top >= oldB - 0.5 && top - p.h < ny) { ny = top - p.h; hit = true; hb = b; }
        } else {
          const bot = (ty + 1) * T;
          if (bot <= oldT + 0.5 && bot > ny) { ny = bot; hit = true; hb = b; }
        }
      }
    }
    if (!hit) return;
    p.y = ny;
    if (dy > 0) {
      if (p.knocked && p.vy > S.minBounceSpeed && S.groundBounce > 0) {
        const sp = p.vy;
        p.vy = -p.vy * S.groundBounce;
        if (sp > 400) { App.sfx.bonk(); G.burst(p.x + p.w / 2, p.y + p.h, 6, '#ffffff', 180); }
      } else {
        p.vy = 0; p.grounded = true;
        p.friction = hb.params.friction != null ? hb.params.friction : 1;
      }
    } else {
      if (S.bounceOnWall && p.knocked && Math.abs(p.vy) > S.minBounceSpeed && S.wallBounce > 0) {
        p.vy = Math.abs(p.vy) * S.wallBounce;
      } else {
        p.vy = 0;
      }
      p.jumping = false;
    }
  }

  /* ---------- 가시 피격 판정 ---------- */
  function checkSpikes(p, S) {
    if (p.invuln > 0) return false;
    if ((p.paralyzed || p.prone) && !S.paralyzeAllowKnockback) return false;
    const T = App.TILE, e = 1.5, m = 0.5;
    const [x0, x1, y0, y1] = range(p.x - e, p.y - e, p.w + e * 2, p.h + e * 2);
    let best = null, bestD = Infinity;
    const pcx = p.x + p.w / 2, pcy = p.y + p.h / 2;
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const b = blockAt(tx, ty);
        if (!b || b.behavior !== 'spike') continue;
        const L = tx * T, R = L + T, Tp = ty * T, B = Tp + T;
        let touch;
        if (b.params.solid !== false) {
          const ovX = p.x < R - m && p.x + p.w > L + m;
          const ovY = p.y < B - m && p.y + p.h > Tp + m;
          const nearX = p.x < R + e && p.x + p.w > L - e;
          const nearY = p.y < B + e && p.y + p.h > Tp - e;
          touch = (ovX && nearY) || (ovY && nearX);
        } else {
          touch = p.x < R && p.x + p.w > L && p.y < B && p.y + p.h > Tp;
        }
        if (!touch) continue;
        const d = Math.hypot(pcx - (L + T / 2), pcy - (Tp + T / 2));
        if (d < bestD) { bestD = d; best = { ocx: L + T / 2, ocy: Tp + T / 2, ow: T, oh: T, b }; }
      }
    }
    if (best) { G.hit(p, best.ocx, best.ocy, best.ow, best.oh, best.b, S); return true; }
    return false;
  }

  /* ---------- 넉백 처리 (기본: 무조건 왼쪽!) ---------- */
  G.hit = function (p, ocx, ocy, ow, oh, b, S) {
    const chance = S.critChance + (b.params.critChanceAdd || 0);
    const crit = Math.random() * 100 < chance;
    const mul = b.params.knockbackMul != null ? b.params.knockbackMul : 1;
    const mx = mul * (crit ? S.critMultiplierX : 1);
    const my = mul * (crit ? S.critMultiplierY : 1);

    const pcx = p.x + p.w / 2, pcy = p.y + p.h / 2;
    const dx = (pcx - ocx) / (p.w / 2 + ow / 2);
    const dy = (pcy - ocy) / (p.h / 2 + oh / 2);
    const horizontal = Math.abs(dx) > Math.abs(dy);
    const fallbackDir = Math.abs(p.vx) > 20 ? -Math.sign(p.vx) : -p.facing;

    let dirX;
    if (S.knockbackDir === 'alwaysLeft') dirX = -1;
    else if (S.knockbackDir === 'random') dirX = Math.random() < 0.5 ? -1 : 1;
    else if (horizontal) dirX = Math.sign(dx) || fallbackDir;
    else if (S.knockbackDir === 'away') dirX = Math.abs(dx) > 0.05 ? Math.sign(dx) : fallbackDir;
    else dirX = fallbackDir;

    p.vx = dirX * S.knockbackX * mx;
    if (!horizontal && dy > 0) p.vy = S.knockbackY * my * 0.45;
    else p.vy = -S.knockbackY * my;

    p.knocked = true;
    p.prone = false;
    p.stun = crit ? S.critStunTime : S.stunTime;
    p.invuln = S.invulnTime;
    p.grounded = false; p.jumping = false;
    p.crit = crit;
    p.spinDir = dirX;

    if (crit && S.critParalyze && S.critParalyzeTime > 0) {
      p.paralyzed = true;
      p.paralyzeTimer = S.critParalyzeTime;
    } else if (p.paralyzed && S.paralyzeRefresh && S.critParalyze && S.critParalyzeTime > 0) {
      p.paralyzeTimer = S.critParalyzeTime;
    }

    G.stats.hits++;
    G.combo++;
    if (G.combo > G.stats.maxCombo) G.stats.maxCombo = G.combo;
    const hx = (pcx + ocx) / 2, hy = (pcy + ocy) / 2;
    if (crit) {
      G.stats.crits++;
      G.hitstop = S.critHitstop;
      G.shake = Math.max(G.shake, S.critShake);
      if (S.critText) G.popup(pcx, p.y - 16, S.critText, '#ffe033', 34, true);
      App.sfx.crit();
      G.burst(hx, hy, 40, '#ffe033', 620);
      G.burst(hx, hy, 22, b.color, 460);
      App.ui.flash('#ffffff');
    } else {
      G.shake = Math.max(G.shake, S.hitShake);
      App.sfx.hit();
      G.burst(hx, hy, 14, b.color, 320);
    }
    if (G.combo >= 2 && S.comboText) G.popup(pcx, p.y - (crit ? 48 : 16), G.combo + ' ' + S.comboText, '#ff6b81', 16);
  };

  /* ---------- 몹 업데이트 ---------- */
  function updateMobs(dt, p, S) {
    const T = App.TILE;
    for (const m of G.mobs) {
      const sp = m.block.params.mobSpeed != null ? m.block.params.mobSpeed : 110;
      if (m.maxX > m.minX + 1) {
        const stepX = m.dir * sp * dt;
        let nx = m.x + stepX;
        let hitWall = false;
        if (m.block.params.turnAtWall !== false) {
          const checkX = m.dir > 0 ? nx + m.w : nx;
          const tx = Math.floor(checkX / T);
          const y0 = Math.floor((m.y + 2) / T), y1 = Math.floor((m.y + m.h - 2) / T);
          for (let ty = y0; ty <= y1; ty++) {
            if (isSolid(blockAt(tx, ty))) { hitWall = true; break; }
          }
        }
        if (hitWall) m.dir = -m.dir;
        else if (nx >= m.maxX) { m.x = m.maxX; m.dir = -1; }
        else if (nx <= m.minX) { m.x = m.minX; m.dir = 1; }
        else m.x = nx;
        m.phase += dt * (sp / 16);
      }

      const pad = 4;
      if (p.x < m.x + m.w - pad && p.x + p.w > m.x + pad && p.y < m.y + m.h - pad && p.y + p.h > m.y + pad) {
        if (m.block.params.gameoverOnTouch) { triggerGameOver(S.mobGameoverText != null ? S.mobGameoverText : '순찰 몹에게 잡혔습니다!'); return; }
        if (p.invuln <= 0 && !((p.paralyzed || p.prone) && !S.paralyzeAllowKnockback)) {
          G.hit(p, m.x + m.w / 2, m.y + m.h / 2, m.w, m.h, m.block, S);
        }
      }
    }
  }

  /* ---------- 보스 컷씬 & 추격 / 아그작 돌진 ---------- */
  function startCutscene(bs) {
    bs.state = 'cutscene';
    bs.appearScale = 0;
    bs.y = bs.homeY - App.TILE * 5;
    G.cutscene = { boss: bs, t: 0, dur: 1.65, popped: false, chomp1: false, chomp2: false, chomp3: false };
    App.sfx.roar();
    App.ui.flash('#ff1133');
    G.shake = Math.max(G.shake, 9);
    const p = G.player;
    if (p) { p.vx = 0; p.vy = Math.max(0, p.vy); p.stun = 0; p.knocked = false; }
  }

  function stepCutscene(dt) {
    const cs = G.cutscene, bs = cs.boss, S = App.state.settings;
    cs.t += dt;
    // 0.42초에 보스가 하늘에서 똭! 내려찍히며 등장!
    if (!cs.popped && cs.t >= 0.42) {
      cs.popped = true;
      bs.appearScale = 1.35;
      bs.y = bs.homeY;
      bs.jaw = 0.95;
      App.sfx.roar();
      App.sfx.chomp();
      App.ui.flash('#ffffff');
      G.shake = 22;
      G.burst(bs.x, bs.y + bs.sz * 0.3, 45, '#ff2244', 520);
      G.burst(bs.x, bs.y + bs.sz * 0.3, 25, '#ffe033', 380);
      if (S.bossAppearPopup) G.popup(bs.x, bs.y - bs.sz * 0.65, S.bossAppearPopup, '#ff2244', 30, true);
    }
    if (cs.popped) {
      bs.appearScale = approach(bs.appearScale, 1, dt * 3);
      if (!cs.chomp1 && cs.t >= 0.72) {
        cs.chomp1 = true; bs.jaw = 0.08; App.sfx.chomp();
        G.burst(bs.x + bs.dir * bs.sz * 0.4, bs.y, 12, '#ffffff', 220);
        if (S.bossChompText1) G.popup(bs.x + bs.dir * bs.sz * 0.4, bs.y - bs.sz * 0.4, S.bossChompText1, '#ffe033', 22);
      } else if (!cs.chomp2 && cs.t >= 0.96) {
        cs.chomp2 = true; bs.jaw = 0.9;
      } else if (!cs.chomp3 && cs.t >= 1.15) {
        cs.chomp3 = true;
        bs.jaw = 0.15;
        App.sfx.chomp();
      }
    }
    if (cs.t >= cs.dur) {
      G.cutscene = null;
      bs.appearScale = 1;
      bs.state = 'chase';
      bs.timer = 1.0;
      const p = G.player;
      if (p && S.bossChaseStartText) G.popup(p.x + p.w / 2, p.y - 24, S.bossChaseStartText, '#00f0ff', 24, true);
    }
  }

  function updateBosses(dt, p) {
    const T = App.TILE, S = App.state.settings;
    const pcx = p.x + p.w / 2, pcy = p.y + p.h / 2;

    for (const bs of G.bosses) {
      const pr = bs.block.params;
      const newSz = T * (pr.bossScale || 4.5);
      if (bs.sz !== newSz) {
        const oldBottom = bs.y + bs.sz / 2;
        bs.sz = newSz;
        bs.homeY = (bs.ty + 1) * T - newSz / 2;
        bs.y = bs.state === 'hidden' ? bs.homeY : oldBottom - newSz / 2;
      }
      const off = pr.triggerOffset != null ? pr.triggerOffset : 7;
      bs.trigTx = bs.tx + off;
      bs.triggerX = (bs.trigTx + 0.5) * T;

      const interval = pr.chargeInterval != null ? pr.chargeInterval : 1.4;
      const chaseSp = pr.chaseSpeed != null ? pr.chaseSpeed : 275;
      const speed = pr.chargeSpeed != null ? pr.chargeSpeed : 760;
      const dist = (pr.chargeDist != null ? pr.chargeDist : 8) * T;
      const teleDur = pr.telegraphTime != null ? pr.telegraphTime : 0.35;
      const trackY = pr.bossTrackYSpeed != null ? pr.bossTrackYSpeed : 14;
      const retHome = !!pr.returnHome;

      if (bs.state === 'hidden') {
        // 특정 트리거 블럭(triggerX)을 지나면 컷씬 발동!
        const passed = bs.trigTx >= bs.tx ? (pcx >= bs.triggerX) : (pcx <= bs.triggerX);
        if (passed && !G.cutscene) startCutscene(bs);
        continue;
      }
      if (bs.state === 'cutscene') continue;

      // 보스 Y좌표는 항상 플레이어의 Y좌표를 따라감
      if (bs.state !== 'returning') {
        const kY = trackY >= 35 ? 1 : Math.min(1, trackY * dt);
        bs.y += (pcy - bs.y) * kY;
      }

      if (bs.state === 'chase') {
        bs.dir = pcx >= bs.x ? 1 : -1;
        bs.jaw = 0.25 + 0.18 * (0.5 + 0.5 * Math.sin(G.time * 8));
        const dx = pcx - bs.x;
        if (chaseSp > 0 && Math.abs(dx) > 6) {
          bs.x += Math.sign(dx) * chaseSp * dt;
        }
        bs.timer -= dt;
        if (bs.timer <= 0) {
          bs.state = 'telegraph';
          bs.timer = teleDur;
          App.sfx.roar();
          if (S.bossDashText) G.popup(bs.x, bs.y - bs.sz * 0.65, S.bossDashText, '#ffaa33', 20);
        }
      } else if (bs.state === 'telegraph') {
        bs.dir = pcx >= bs.x ? 1 : -1;
        bs.jaw = Math.min(1, bs.jaw + dt * 4.5);
        bs.x += bs.dir * chaseSp * 0.25 * dt;
        bs.timer -= dt;
        if (bs.timer <= 0) {
          bs.vx = bs.dir * speed;
          bs.vy = 0;
          bs.traveled = 0;
          bs.chompPhase = 0;
          bs.lastChompTick = -1;
          bs.state = 'charge';
        }
      } else if (bs.state === 'charge') {
        const step = speed * dt;
        bs.x += bs.vx * dt;
        bs.traveled += step;

        // 아그작아그작 고속 씹기!
        bs.chompPhase += dt * 11;
        bs.jaw = 0.5 + 0.5 * Math.cos(bs.chompPhase * Math.PI * 2);
        const tick = Math.floor(bs.chompPhase);
        if (tick !== bs.lastChompTick) {
          bs.lastChompTick = tick;
          App.sfx.chomp();
          G.shake = Math.max(G.shake, 4.5);
          const mx = bs.x + bs.dir * bs.sz * 0.42;
          G.burst(mx, bs.y, 7, '#ffffff', 240);
          G.burst(mx, bs.y, 5, bs.block.color, 200);
          const cTxt = tick % 4 === 0 ? S.bossChompText1 : S.bossChompText2;
          if (tick % 2 === 0 && cTxt) G.popup(mx, bs.y - bs.sz * 0.45, cTxt, '#ff6b81', 18);
        }
        if (bs.traveled >= dist) {
          bs.state = 'recover';
          bs.timer = 0.28;
          bs.jaw = 0.1;
        }
      } else if (bs.state === 'recover') {
        bs.jaw = approach(bs.jaw, 0.25, dt * 3);
        bs.timer -= dt;
        if (bs.timer <= 0) {
          bs.state = retHome ? 'returning' : 'chase';
          bs.timer = interval;
        }
      } else if (bs.state === 'returning') {
        bs.jaw = 0.25 + 0.1 * Math.sin(G.time * 5);
        const dx = bs.homeX - bs.x, dy = bs.homeY - bs.y;
        const d = Math.hypot(dx, dy);
        const retSp = speed * 0.65;
        if (d <= retSp * dt + 2) {
          bs.x = bs.homeX; bs.y = bs.homeY;
          bs.state = 'chase';
          bs.timer = interval;
        } else {
          bs.x += (dx / d) * retSp * dt;
          bs.y += (dy / d) * retSp * dt;
          bs.dir = dx >= 0 ? 1 : -1;
        }
      }

      // 잡히면 즉시 게임오버!
      const half = bs.sz * 0.38;
      if (p.x < bs.x + half && p.x + p.w > bs.x - half && p.y < bs.y + half && p.y + p.h > bs.y - half) {
        triggerGameOver(S.bossGameoverText != null ? S.bossGameoverText : '보스에게 잡아먹혔습니다!');
        return;
      }
    }
  }

  function triggerGameOver(reason) {
    if (G.gameOver || G.finished) return;
    G.gameOver = true;
    App.sfx.gameover();
    G.shake = 24;
    App.ui.flash('#ff1133');
    const p = G.player, S = App.state.settings;
    G.burst(p.x + p.w / 2, p.y + p.h / 2, 40, '#ff2244', 450);
    G.burst(p.x + p.w / 2, p.y + p.h / 2, 20, '#ffe033', 320);
    if (S.bossEatText) G.popup(p.x + p.w / 2, p.y - 16, S.bossEatText, '#ff2244', 32, true);
    setTimeout(() => App.ui.showResult(false, reason, G.stats), 380);
  }

  function triggerClear() {
    if (G.finished || G.gameOver) return;
    G.finished = true;
    App.sfx.goal();
    const p = G.player, S = App.state.settings;
    for (let i = 0; i < 4; i++) {
      G.burst(p.x + p.w / 2, p.y + p.h / 2, 28, ['#ffe033', '#00d4ff', '#3ee07a', '#ff5d8f'][i], 480);
    }
    const msg = S.stageClearText != null ? S.stageClearText : '보스를 따돌리고 출구로 탈출했습니다!';
    setTimeout(() => App.ui.showResult(true, msg, G.stats), 380);
  }

  /* ---------- 물리 스텝 (고정 1/120초) ---------- */
  G.step = function (dt) {
    const S = App.state.settings, p = G.player, T = App.TILE;
    if (!p || G.gameOver || G.finished) return;
    G.time += dt;
    if (G.hitstop > 0) { G.hitstop -= dt; return; }

    if (G.cutscene) {
      stepCutscene(dt);
      return;
    }

    G.stats.time += dt;

    if (p.w !== S.playerWidth || p.h !== S.playerHeight) {
      const cx = p.x + p.w / 2, by = p.y + p.h;
      p.w = S.playerWidth; p.h = S.playerHeight;
      p.x = cx - p.w / 2; p.y = by - p.h;
    }

    p.invuln = Math.max(0, p.invuln - dt);
    p.stun = Math.max(0, p.stun - dt);
    p.jumpBuf -= dt;
    p.coyote -= dt;

    if (!S.critParalyze) { p.paralyzed = false; p.prone = false; p.paralyzeTimer = 0; }

    if (p.knocked && p.grounded) {
      if (p.paralyzed && p.vy === 0) {
        p.knocked = false; p.stun = 0; p.prone = true; p.angle = 0; G.combo = 0;
        App.sfx.dizzy();
        if (S.paralyzeText) G.popup(p.x + p.w / 2, p.y - 16, S.paralyzeText, '#ffe033', 18);
      } else if (p.stun <= 0) {
        p.knocked = false; G.combo = 0;
      }
    }
    if (p.prone) {
      if (p.grounded) p.paralyzeTimer -= dt;
      if (p.paralyzeTimer <= 0) {
        p.paralyzed = false; p.prone = false; p.paralyzeTimer = 0;
      }
    }

    const keys = G.keys;
    const dir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    const locked = p.stun > 0 || p.prone || p.paralyzed || (S.stunUntilLand && p.knocked);

    if (!p.grounded && p.coyote <= 0 && p.jumpsUsed === 0) p.jumpsUsed = 1;

    if (!locked) {
      if (dir) p.facing = dir;
      const fr = p.grounded ? p.friction : 1;
      let accel;
      if (p.grounded) accel = (dir ? S.groundAccel : S.groundDecel) * fr;
      else accel = dir ? S.airAccel : S.airDecel;
      if (dir && Math.sign(p.vx) === dir && Math.abs(p.vx) > S.moveSpeed) {
        accel = p.grounded ? S.groundDecel * fr : S.airDecel;
      }
      p.vx = approach(p.vx, dir * S.moveSpeed, accel * dt);

      if (p.jumpBuf > 0) {
        const canGround = p.grounded || p.coyote > 0;
        if (canGround || p.jumpsUsed < S.maxJumps) {
          p.jumpsUsed = canGround ? 1 : p.jumpsUsed + 1;
          p.vy = -S.jumpPower;
          p.jumpBuf = 0; p.coyote = 0;
          p.jumping = true; p.grounded = false;
          App.sfx.jump();
          if (S.particles) G.burst(p.x + p.w / 2, p.y + p.h, 5, '#00e5ff', 120);
        }
      }
      if (p.jumping && !keys.jump && p.vy < 0) { p.vy *= S.jumpCut; p.jumping = false; }
    } else {
      p.vx *= Math.max(0, 1 - S.knockbackDrag * dt);
      if (p.grounded) p.vx = approach(p.vx, 0, S.groundDecel * 0.5 * p.friction * dt);
    }
    if (p.vy >= 0) p.jumping = false;

    p.vy = Math.min(p.vy + S.gravity * dt, S.maxFallSpeed);

    p.grounded = false;
    const maxStep = Math.max(2, Math.min(p.w, p.h, T) / 3);
    const dist = Math.max(Math.abs(p.vx), Math.abs(p.vy)) * dt;
    const n = Math.min(80, Math.max(1, Math.ceil(dist / maxStep)));
    const sdt = dt / n;
    for (let i = 0; i < n; i++) {
      moveX(p, p.vx * sdt, S);
      moveY(p, p.vy * sdt, S);
      checkSpikes(p, S);
    }
    if (p.grounded) { p.coyote = S.coyoteTime; p.jumpsUsed = 0; }

    // 걷기 모션 & 넉백 잔상 생성
    if (p.grounded && !p.knocked && !p.prone && Math.abs(p.vx) > 20) {
      p.walkPhase += Math.abs(p.vx) * dt * 0.045;
    } else if (!p.knocked) {
      p.walkPhase = 0;
    }
    if (p.knocked && S.knockbackTrail) {
      p.trailTimer += dt;
      if (p.trailTimer >= 0.022 && (Math.abs(p.vx) > 50 || Math.abs(p.vy) > 50)) {
        p.trailTimer = 0;
        G.afterimages.push({
          x: p.x + p.w / 2, y: p.y + p.h / 2, w: p.w, h: p.h,
          angle: p.angle, mood: p.crit ? 'crit' : 'hurt', facing: p.facing,
          crit: p.crit, life: 0, max: p.crit ? 0.42 : 0.28,
        });
        if (G.afterimages.length > 40) G.afterimages.shift();
      }
    } else {
      p.trailTimer = 0.022;
    }

    updateMobs(dt, p, S);
    if (G.gameOver) return;
    updateBosses(dt, p);
    if (G.gameOver || G.cutscene) return;

    // 출구(EXIT) 도달 체크
    if (G.exitGate && Math.abs(p.x + p.w / 2 - G.exitGate.x) < T * 0.8 && Math.abs(p.y + p.h - G.exitGate.y) < T * 3.5) {
      triggerClear();
    }

    const d = Math.max(0, Math.round((p.x + p.w / 2 - G.spawnPt.x) / T));
    if (d > G.stats.bestDist) G.stats.bestDist = d;

    if (p.y > G.worldBottom + S.fallLimit) G.respawn(true);
  };

  /* ---------- 연출 ---------- */
  G.burst = function (x, y, count, color, speed) {
    if (!App.state.settings.particles) return;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7);
      G.particles.push({
        x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - speed * 0.2,
        life: 0, max: 0.35 + Math.random() * 0.4, color, size: 2 + Math.random() * 4,
      });
    }
    if (G.particles.length > 1500) G.particles.splice(0, G.particles.length - 1500);
  };
  G.popup = function (x, y, text, color, size, big) {
    G.popups.push({ x, y, text, color, size, big: !!big, life: 0, max: big ? 1.1 : 0.85 });
  };

  G.updateVisual = function (dt) {
    const S = App.state.settings, p = G.player;
    if (!p) return;
    for (const q of G.particles) {
      q.life += dt; q.vy += 900 * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 1 - 2 * dt;
    }
    G.particles = G.particles.filter(q => q.life < q.max);
    for (const q of G.popups) { q.life += dt; q.y -= (q.big ? 28 : 42) * dt; }
    G.popups = G.popups.filter(q => q.life < q.max);
    for (const a of G.afterimages) a.life += dt;
    G.afterimages = G.afterimages.filter(a => a.life < a.max);
    G.shake = Math.max(0, G.shake - G.shake * 7 * dt - 2 * dt);

    if (G.hitstop <= 0 && !G.gameOver && !G.cutscene) {
      if (p.knocked) p.angle += p.spinDir * S.spinSpeed * dt;
      else {
        p.angle = ((p.angle % 360) + 540) % 360 - 180;
        p.angle *= Math.max(0, 1 - 14 * dt);
      }
    }

    let tx = p.x + p.w / 2, ty = p.y + p.h / 2;
    if (G.cutscene) {
      const bs = G.cutscene.boss;
      if (G.cutscene.t < G.cutscene.dur * 0.72) {
        tx = (bs.homeX + tx) * 0.5;
        ty = bs.homeY;
      }
    }
    const k = Math.min(1, S.cameraLerp * dt);
    G.cam.x += (tx - G.cam.x) * k;
    G.cam.y += (ty - G.cam.y) * k;
    G.cam.zoom = S.cameraZoom;
    App.ui.updateHud(G);
  };

  G.render = function (ctx) {
    const S = App.state.settings, p = G.player, c = App.canvas, T = App.TILE;
    const w = c.clientWidth, h = c.clientHeight;
    const z = S.cameraZoom;
    const cam = {
      x: G.cam.x + (Math.random() * 2 - 1) * G.shake / z,
      y: G.cam.y + (Math.random() * 2 - 1) * G.shake / z,
      zoom: z,
    };
    App.drawBackground(ctx, w, h, cam);
    App.beginWorld(ctx, cam, w, h);
    App.drawTiles(ctx, cam, w, h, { time: G.time, skipEntities: true });

    // 컷씬 트리거 센서선 (아직 보스 나오기 전일 때 표시)
    for (const bs of G.bosses) {
      if (bs.state === 'hidden') App.drawBossTrigger(ctx, bs.tx, bs.ty, bs.trigTx, G.time, false);
    }

    // EXIT 포탈
    App.drawExitGate(ctx, G.exitGate, G.time);

    // 몹 그리기
    for (const m of G.mobs) {
      App.drawMob(ctx, m.block, m.x, m.y, m.w, m.h, m.dir, m.phase);
      if (S.showHitbox) {
        ctx.strokeStyle = '#ff9900'; ctx.lineWidth = 1 / z;
        ctx.strokeRect(m.x + 4, m.y + 4, m.w - 8, m.h - 8);
      }
    }

    // 보스 그리기 (hidden 상태거나 똭! 등장 전에는 안 보임)
    for (const bs of G.bosses) {
      if (bs.state === 'hidden' || bs.appearScale <= 0) continue;
      const chompFlash = (bs.state === 'charge' || bs.state === 'cutscene') && bs.jaw < 0.18;
      App.drawBoss(ctx, bs.block, bs.x, bs.y, bs.sz * bs.appearScale, {
        dir: bs.dir, jaw: bs.jaw, chompFlash, telegraph: bs.state === 'telegraph' || bs.state === 'cutscene', time: G.time,
      });
      if (bs.state === 'telegraph') {
        ctx.fillStyle = '#ff2244';
        ctx.font = '900 28px "Malgun Gothic", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('!', bs.x, bs.y - bs.sz * 0.6);
      }
      if (S.showHitbox) {
        const half = bs.sz * 0.38;
        ctx.strokeStyle = '#ff0044'; ctx.lineWidth = 2 / z;
        ctx.strokeRect(bs.x - half, bs.y - half, half * 2, half * 2);
      }
    }

    // 파티클
    for (const q of G.particles) {
      ctx.globalAlpha = Math.max(0, 1 - q.life / q.max);
      ctx.fillStyle = q.color;
      ctx.fillRect(q.x - q.size / 2, q.y - q.size / 2, q.size, q.size);
    }
    ctx.globalAlpha = 1;

    // 넉백 잔상 그리기
    for (const a of G.afterimages) {
      const k = 1 - a.life / a.max;
      ctx.save();
      ctx.globalAlpha = k * (a.crit ? 0.58 : 0.42);
      if (a.crit) {
        ctx.shadowColor = '#ff2244';
        ctx.shadowBlur = 10;
      }
      App.drawCharacter(ctx, a.x, a.y, a.w, a.h, a.angle, a.mood, a.facing, 0);
      ctx.restore();
    }

    // 플레이어
    if (p && !G.gameOver) {
      const mood = p.knocked ? (p.crit ? 'crit' : 'hurt') : (p.prone ? 'paralyzed' : 'normal');
      if (p.invuln > 0 && Math.floor(G.time * 30) % 2 === 0) ctx.globalAlpha = 0.6;
      App.drawCharacter(ctx, p.x + p.w / 2, p.y + p.h / 2, p.w, p.h, p.angle, mood, p.facing, p.walkPhase, G.time);
      ctx.globalAlpha = 1;
      if (S.showHitbox) {
        ctx.strokeStyle = '#00ff88'; ctx.lineWidth = 1 / z;
        ctx.strokeRect(p.x, p.y, p.w, p.h);
      }
    }

    // 팝업 텍스트
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const q of G.popups) {
      const t = q.life / q.max;
      let sc = 1;
      if (q.big) sc = t < 0.12 ? 0.4 + (t / 0.12) * 1.0 : 1.4 - Math.min(0.4, (t - 0.12) * 1.5);
      ctx.globalAlpha = t > 0.7 ? (1 - t) / 0.3 : 1;
      ctx.font = `900 ${q.size * sc}px "Segoe UI", "Malgun Gothic", sans-serif`;
      ctx.lineWidth = Math.max(3, q.size * sc * 0.18);
      ctx.strokeStyle = 'rgba(0,0,0,0.88)';
      ctx.strokeText(q.text, q.x, q.y);
      ctx.fillStyle = q.color;
      ctx.fillText(q.text, q.x, q.y);
    }
    ctx.globalAlpha = 1;

    // 컷씬 연출 (화면 상하 레터박스 + 경고 배너)
    if (G.cutscene) {
      const dpr = App.dpr || 1;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const cs = G.cutscene;
      const barFrac = Math.min(1, cs.t / 0.2, (cs.dur - cs.t) / 0.2);
      const barH = Math.max(0, 56 * barFrac);
      ctx.fillStyle = '#04060d';
      ctx.fillRect(0, 0, w, barH);
      ctx.fillRect(0, h - barH, w, barH);

      const pulse = 0.55 + 0.45 * Math.sin(G.time * 18);
      ctx.fillStyle = `rgba(255, 20, 50, ${0.14 * pulse})`;
      ctx.fillRect(0, barH, w, h - barH * 2);

      ctx.fillStyle = '#ffe033';
      ctx.font = '900 20px "Malgun Gothic", sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const msg = cs.popped ? S.bossAppearBanner : S.bossWarnText;
      if (msg) ctx.fillText(msg, w / 2, h - barH / 2);
    }
  };
})();
