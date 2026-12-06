/* =========================================================
 *  스마일모 스타일 비주얼 (사이버 배경 / 바닥 / 가시 / 순찰 몹 / 아그작 보스 / 캐릭터)
 * ========================================================= */
(function () {
  const App = window.App;
  const cache = new Map();
  let onImageLoaded = null;

  App.onImageLoaded = function (fn) { onImageLoaded = fn; };

  App.getImage = function (src) {
    if (!src) return null;
    let e = cache.get(src);
    if (!e) {
      const img = new Image();
      e = { img, ready: false };
      img.onload = () => { e.ready = true; if (onImageLoaded) onImageLoaded(); };
      img.src = src;
      cache.set(src, e);
    }
    return e.ready ? e.img : null;
  };

  /** 이미지 파일을 읽어 최대 크기로 축소한 dataURL 반환 */
  App.readImageFile = function (file, maxSize, asJpeg) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onerror = () => reject(new Error('파일을 읽을 수 없습니다'));
      r.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('이미지 형식이 아닙니다'));
        img.onload = () => {
          const s = Math.min(1, maxSize / Math.max(img.width, img.height));
          const c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(img.width * s));
          c.height = Math.max(1, Math.round(img.height * s));
          const cx = c.getContext('2d');
          cx.imageSmoothingEnabled = !(img.width <= 64 && img.height <= 64);
          cx.imageSmoothingQuality = 'high';
          cx.drawImage(img, 0, 0, c.width, c.height);
          resolve(asJpeg ? c.toDataURL('image/jpeg', 0.85) : c.toDataURL('image/png'));
        };
        img.src = r.result;
      };
      r.readAsDataURL(file);
    });
  };

  /* ---------- 색상 유틸 ---------- */
  function hexToRgb(hex) {
    hex = (hex || '#888888').replace('#', '');
    if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
    const n = parseInt(hex, 16) || 0;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  App.shade = function (hex, amt) {
    const [r, g, b] = hexToRgb(hex);
    const f = v => Math.max(0, Math.min(255, Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt))));
    return `rgb(${f(r)},${f(g)},${f(b)})`;
  };
  App.rgba = function (hex, a) {
    const [r, g, b] = hexToRgb(hex);
    return `rgba(${r},${g},${b},${a})`;
  };

  function drawCustomImg(ctx, img, x, y, w, h, flip) {
    const prev = ctx.imageSmoothingEnabled;
    if (img.width <= 64 && img.height <= 64) ctx.imageSmoothingEnabled = false;
    else ctx.imageSmoothingEnabled = !App.state.settings.pixelArt;
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2);
    if (flip) ctx.scale(-1, 1);
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
    ctx.restore();
    ctx.imageSmoothingEnabled = prev;
  }

  /* ---------- 가시 방향 판별 (인접 바닥에 붙음) ---------- */
  App.spikeDirAt = function (tx, ty) {
    const tiles = App.state.tiles;
    const isFloor = (x, y) => {
      const id = tiles.get(x + ',' + y);
      const b = id && App.state.blockMap.get(id);
      return b && b.behavior === 'floor';
    };
    if (isFloor(tx, ty + 1)) return 'up';
    if (isFloor(tx, ty - 1)) return 'down';
    if (isFloor(tx - 1, ty)) return 'right';
    if (isFloor(tx + 1, ty)) return 'left';
    return 'up';
  };

  /* ---------- 1. 바닥 (스마일모 사이버 디지털 블럭) ---------- */
  function drawFloorTile(ctx, b, x, y, s) {
    const c = b.color;
    ctx.fillStyle = App.shade(c, -0.45);
    ctx.fillRect(x, y, s, s);
    const pad = Math.max(1.5, s * 0.08);
    ctx.fillStyle = c;
    ctx.fillRect(x + pad, y + pad, s - pad * 2, s - pad * 2);
    // 사이버 네온 라인 & 회로 패턴
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.45)';
    ctx.lineWidth = Math.max(1, s * 0.045);
    ctx.strokeRect(x + pad * 0.7, y + pad * 0.7, s - pad * 1.4, s - pad * 1.4);
    ctx.fillStyle = 'rgba(0, 229, 255, 0.25)';
    ctx.fillRect(x + s * 0.24, y + s * 0.24, s * 0.16, s * 0.16);
    ctx.fillRect(x + s * 0.56, y + s * 0.56, s * 0.2, s * 0.14);
    ctx.fillStyle = 'rgba(0, 229, 255, 0.75)';
    ctx.fillRect(x, y, s, Math.max(2, s * 0.09));
  }

  /* ---------- 2. 가시 (스마일모 빨간 바이러스 가시) ---------- */
  function drawSpikeTile(ctx, b, x, y, s, dir) {
    const c = b.color;
    ctx.save();
    ctx.translate(x + s / 2, y + s / 2);
    const rot = dir === 'down' ? Math.PI : dir === 'right' ? Math.PI / 2 : dir === 'left' ? -Math.PI / 2 : 0;
    ctx.rotate(rot);
    const hs = s / 2;

    // 붉은 바이러스 글로우
    ctx.fillStyle = App.rgba(c, 0.2);
    ctx.fillRect(-hs, hs * 0.55, s, hs * 0.45);

    // 날카로운 2중 가시 삼각형 (왼쪽 큰 가시, 오른쪽 큰 가시 + 중앙 코어)
    const drawTri = (cx, baseW, tipY) => {
      // 바깥 붉은 가시
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.moveTo(cx - baseW / 2, hs);
      ctx.lineTo(cx, tipY);
      ctx.lineTo(cx + baseW / 2, hs);
      ctx.closePath();
      ctx.fill();
      // 안쪽 밝은 네온 코어
      ctx.fillStyle = App.shade(c, 0.48);
      ctx.beginPath();
      ctx.moveTo(cx - baseW * 0.2, hs);
      ctx.lineTo(cx, tipY + s * 0.2);
      ctx.lineTo(cx + baseW * 0.15, hs);
      ctx.closePath();
      ctx.fill();
      // 외곽선
      ctx.strokeStyle = '#ffd6dc';
      ctx.lineWidth = Math.max(1, s * 0.035);
      ctx.beginPath();
      ctx.moveTo(cx - baseW / 2, hs);
      ctx.lineTo(cx, tipY);
      ctx.lineTo(cx + baseW / 2, hs);
      ctx.stroke();
    };
    drawTri(-s * 0.23, s * 0.5, -hs * 0.85);
    drawTri(s * 0.23, s * 0.5, -hs * 0.85);
    // 바닥 고정대
    ctx.fillStyle = App.shade(c, -0.5);
    ctx.fillRect(-hs, hs - s * 0.12, s, s * 0.12);
    ctx.restore();
  }

  /* ---------- 3. 몹 (걸어다니는 바이러스 사람) ---------- */
  App.drawMob = function (ctx, b, x, y, w, h, dir, phase) {
    const img = App.getImage(b.image);
    const bob = Math.abs(Math.sin(phase || 0)) * h * 0.05;
    if (img) {
      const flip = App.state.settings.flipWithFacing && (dir || 1) < 0;
      drawCustomImg(ctx, img, x, y - bob, w, h, flip);
      return;
    }
    const c = b.color;
    const cx = x + w / 2, f = dir >= 0 ? 1 : -1;
    const sw = Math.sin(phase || 0); // 걷기 모션

    ctx.save();
    ctx.translate(cx, y + h);
    ctx.scale(f, 1);

    // 그림자
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath(); ctx.ellipse(0, 0, w * 0.34, h * 0.06, 0, 0, Math.PI * 2); ctx.fill();

    // 다리 (앞/뒤 걷기)
    ctx.strokeStyle = App.shade(c, -0.35);
    ctx.lineWidth = Math.max(2, w * 0.14);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-w * 0.1, -h * 0.34 - bob); ctx.lineTo(-w * 0.14 - sw * w * 0.2, -h * 0.04);
    ctx.moveTo(w * 0.1, -h * 0.34 - bob); ctx.lineTo(w * 0.14 + sw * w * 0.2, -h * 0.04);
    ctx.stroke();

    // 팔 (뒤쪽 팔)
    ctx.strokeStyle = App.shade(c, -0.2);
    ctx.lineWidth = Math.max(2, w * 0.12);
    ctx.beginPath();
    ctx.moveTo(w * 0.12, -h * 0.56 - bob); ctx.lineTo(w * 0.28 - sw * w * 0.16, -h * 0.38 - bob);
    ctx.stroke();

    // 몸통 (사람 실루엣)
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(-w * 0.22, -h * 0.64 - bob, w * 0.44, h * 0.34, w * 0.1)
      : ctx.fillRect(-w * 0.22, -h * 0.64 - bob, w * 0.44, h * 0.34);
    ctx.fill();
    ctx.strokeStyle = '#ff99aa'; ctx.lineWidth = Math.max(1, w * 0.04); ctx.stroke();

    // 앞쪽 팔
    ctx.strokeStyle = App.shade(c, 0.15);
    ctx.lineWidth = Math.max(2, w * 0.12);
    ctx.beginPath();
    ctx.moveTo(-w * 0.12, -h * 0.56 - bob); ctx.lineTo(-w * 0.26 + sw * w * 0.16, -h * 0.36 - bob);
    ctx.stroke();

    // 머리
    const hr = w * 0.25, hy = -h * 0.8 - bob;
    ctx.fillStyle = App.shade(c, 0.1);
    ctx.beginPath(); ctx.arc(0, hy, hr, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#ffd0d8'; ctx.lineWidth = Math.max(1, w * 0.045); ctx.stroke();

    // 화난 눈 (앞을 보고 있음)
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(hr * 0.1, hy - hr * 0.22, hr * 0.45, hr * 0.26);
    ctx.fillStyle = '#180008';
    ctx.fillRect(hr * 0.32, hy - hr * 0.18, hr * 0.18, hr * 0.18);
    // 눈썹
    ctx.strokeStyle = '#33000a'; ctx.lineWidth = Math.max(1.5, w * 0.05);
    ctx.beginPath(); ctx.moveTo(0, hy - hr * 0.42); ctx.lineTo(hr * 0.62, hy - hr * 0.22); ctx.stroke();

    ctx.restore();
  };

  /* ---------- 4. 보스 (아그작아그작 씹는 거대 바이러스 보스) ---------- */
  App.drawBoss = function (ctx, b, cx, cy, size, opts) {
    const img = App.getImage(b.image);
    const dir = (opts && opts.dir) || -1; // 기본 왼쪽을 봄
    const jaw = opts && opts.jaw != null ? opts.jaw : 0.35; // 0(다뭄) ~ 1(크게 벌림)
    const chompFlash = opts && opts.chompFlash;
    const telegraph = opts && opts.telegraph;

    if (img) {
      ctx.save();
      ctx.translate(cx, cy);
      const sx = (App.state.settings.flipWithFacing && dir > 0 ? -1 : 1) * (1 + (1 - jaw) * 0.08);
      const sy = 1 - (1 - jaw) * 0.08;
      ctx.scale(sx, sy);
      const prev = ctx.imageSmoothingEnabled;
      ctx.imageSmoothingEnabled = !(img.width <= 64 && img.height <= 64) && !App.state.settings.pixelArt;
      ctx.drawImage(img, -size / 2, -size / 2, size, size);
      ctx.imageSmoothingEnabled = prev;
      // 커스텀 이미지여도 돌진할 때 아그작 이빨 스파크 연출!
      if (chompFlash) {
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(2, size * 0.04);
        ctx.beginPath();
        ctx.moveTo(-size * 0.55, -size * 0.12); ctx.lineTo(-size * 0.38, 0); ctx.lineTo(-size * 0.55, size * 0.12);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    const c = b.color;
    const r = size * 0.46;
    ctx.save();
    ctx.translate(cx, cy);
    if (dir > 0) ctx.scale(-1, 1); // 기본 왼쪽을 향하게 그린 뒤 오른쪽이면 반전

    // 바이러스 오라 / 가시 돌기
    if (telegraph || chompFlash) {
      ctx.fillStyle = App.rgba('#ff0033', telegraph ? 0.32 : 0.22);
      ctx.beginPath(); ctx.arc(0, 0, r * 1.28, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = App.shade(c, -0.35);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + ((opts && opts.time) || 0) * 1.5;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a - 0.18) * r * 0.85, Math.sin(a - 0.18) * r * 0.85);
      ctx.lineTo(Math.cos(a) * r * 1.18, Math.sin(a) * r * 1.18);
      ctx.lineTo(Math.cos(a + 0.18) * r * 0.85, Math.sin(a + 0.18) * r * 0.85);
      ctx.fill();
    }

    // 입 벌림 각도 (아그작아그작)
    const open = jaw * 0.52;

    // 입 안쪽 어두운 공간
    ctx.fillStyle = '#190006';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.92, Math.PI - open - 0.15, Math.PI + open + 0.15);
    ctx.lineTo(0, 0); ctx.closePath(); ctx.fill();

    // 윗턱 + 아래턱 (팩맨처럼 입이 쩍 벌어지고 다물어지는 거대 이빨 괴물)
    const drawJaw = (isUpper) => {
      ctx.save();
      ctx.rotate(isUpper ? open : -open);
      // 턱 본체
      ctx.fillStyle = c;
      ctx.beginPath();
      if (isUpper) ctx.arc(0, 0, r, Math.PI, Math.PI * 2 + 0.35);
      else ctx.arc(0, 0, r, -0.35, Math.PI);
      ctx.lineTo(0, 0); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#ff8599'; ctx.lineWidth = Math.max(2, size * 0.03); ctx.stroke();

      // 뾰족한 하얀 이빨 4개 (아그작아그작!)
      ctx.fillStyle = '#ffffff';
      const ty = isUpper ? 1 : -1;
      for (let t = 0; t < 4; t++) {
        const tx = -r * 0.86 + t * (r * 0.21);
        ctx.beginPath();
        ctx.moveTo(tx, 0);
        ctx.lineTo(tx + r * 0.09, ty * r * 0.22);
        ctx.lineTo(tx + r * 0.18, 0);
        ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    };
    drawJaw(true);
    drawJaw(false);

    // 윗부분 사나운 눈 + 눈썹
    ctx.fillStyle = telegraph ? '#ffffff' : '#ffe033';
    ctx.beginPath(); ctx.ellipse(-r * 0.15, -r * 0.42, r * 0.16, r * 0.19, -0.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#180006';
    ctx.beginPath(); ctx.arc(-r * 0.2, -r * 0.4, r * 0.07, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#220008'; ctx.lineWidth = Math.max(2, size * 0.05); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-r * 0.42, -r * 0.45); ctx.lineTo(r * 0.08, -r * 0.62); ctx.stroke();

    // 입 다물었을 때 이빨 부딪히는 스파크
    if (chompFlash) {
      ctx.strokeStyle = '#fff59d'; ctx.lineWidth = Math.max(2, size * 0.035);
      ctx.beginPath();
      ctx.moveTo(-r * 1.15, -r * 0.18); ctx.lineTo(-r * 0.92, 0); ctx.lineTo(-r * 1.15, r * 0.18);
      ctx.stroke();
    }
    ctx.restore();
  };

  /* ---------- 통합 타일 그리기 (에디터 / 팔레트 / 월드 공통) ---------- */
  App.drawTile = function (ctx, b, x, y, s, opts) {
    const img = App.getImage(b.image);
    if (img && b.behavior !== 'boss') {
      drawCustomImg(ctx, img, x, y, s, s, false);
      return;
    }
    switch (b.behavior) {
      case 'floor': drawFloorTile(ctx, b, x, y, s); break;
      case 'spike': drawSpikeTile(ctx, b, x, y, s, (opts && opts.dir) || 'up'); break;
      case 'mob': App.drawMob(ctx, b, x + s * 0.08, y + s * 0.05, s * 0.84, s * 0.95, 1, 0); break;
      case 'boss': {
        const t = (opts && opts.time) || 0;
        const jaw = 0.25 + 0.2 * (0.5 + 0.5 * Math.sin(t * 5));
        App.drawBoss(ctx, b, x + s / 2, y + s / 2, s * 0.95, { dir: -1, jaw, time: t });
        break;
      }
      default: drawFloorTile(ctx, b, x, y, s);
    }
  };

  App.drawThumb = function (canvas, b) {
    const cx = canvas.getContext('2d');
    cx.clearRect(0, 0, canvas.width, canvas.height);
    const s = Math.min(canvas.width, canvas.height);
    cx.imageSmoothingEnabled = !App.state.settings.pixelArt;
    App.drawTile(cx, b, (canvas.width - s) / 2, (canvas.height - s) / 2, s, { time: 0, dir: 'up' });
  };

  function drawDizzyStars(ctx, sx, sy, rx, ry, t, speed) {
    ctx.save();
    ctx.translate(sx, sy);
    // 희미한 궤도 링
    ctx.strokeStyle = 'rgba(255, 224, 51, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();

    const sp = speed != null ? speed : 6;
    const count = 3;
    // 깊이에 따라 뒤쪽 별 먼저 그리기
    const stars = [];
    for (let i = 0; i < count; i++) {
      const a = t * sp + (i * Math.PI * 2) / count;
      stars.push({ x: Math.cos(a) * rx, y: Math.sin(a) * ry, z: Math.sin(a), rot: a * 1.3 });
    }
    stars.sort((a, b) => a.z - b.z);
    for (const st of stars) {
      const sc = 0.75 + 0.35 * ((st.z + 1) / 2);
      const R = Math.max(4.5, rx * 0.28) * sc, r = R * 0.42;
      ctx.save();
      ctx.translate(st.x, st.y);
      ctx.rotate(st.rot);
      ctx.fillStyle = '#ffe033';
      ctx.strokeStyle = '#663c00';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let j = 0; j < 10; j++) {
        const ang = -Math.PI / 2 + (j * Math.PI) / 5;
        const rad = j % 2 ? r : R;
        ctx.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(0, 0, r * 0.45, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  /* ---------- 캐릭터 그리기 (사람 형태 스마일모 + 마비 엎드림/별) ---------- */
  App.drawCharacter = function (ctx, cx, cy, w, h, angleDeg, mood, facing, walkPhase, time) {
    const S = App.state.settings;
    const ch = App.state.character;
    const prone = mood === 'paralyzed';
    let src = ch.image;
    if (mood !== 'normal' && ch.hurtImage) src = ch.hurtImage;
    const img = App.getImage(src);
    const dir = (facing || 1) < 0 ? -1 : 1;

    ctx.save();
    ctx.translate(cx, cy);

    // 몸체 그리기 (마비 엎드린 상태면 바닥 쪽으로 눕힘)
    ctx.save();
    if (prone) {
      ctx.scale(dir, 1);
      ctx.translate(0, h * 0.26);
      ctx.rotate(Math.PI * 0.48); // 앞으로 엎드린 자세
    } else {
      ctx.rotate(angleDeg * Math.PI / 180);
      if ((img && S.flipWithFacing && dir < 0) || (!img && dir < 0)) ctx.scale(-1, 1);
    }

    if (img) {
      const prev = ctx.imageSmoothingEnabled;
      ctx.imageSmoothingEnabled = !(img.width <= 64 && img.height <= 64) && !S.pixelArt;
      ctx.drawImage(img, -w / 2, -h / 2, w, h);
      ctx.imageSmoothingEnabled = prev;
      ctx.restore();
      if (prone) drawDizzyStars(ctx, dir * h * 0.24, -h * 0.14, w * 0.62, h * 0.14, time || 0, S.paralyzeStarSpeed);
      ctx.restore();
      return;
    }

    const col = S.playerColor;
    const sw = prone ? 0.15 : (mood !== 'normal' ? 0.85 : Math.sin(walkPhase || 0));
    const bob = mood === 'normal' ? Math.abs(Math.sin(walkPhase || 0)) * h * 0.035 : 0;
    const lw = Math.max(1.5, Math.min(w, h) * 0.075);

    // 다리
    ctx.strokeStyle = App.shade(col, -0.55);
    ctx.lineWidth = Math.max(2, w * 0.16);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-w * 0.1, h * 0.18 - bob); ctx.lineTo(-w * 0.14 - sw * w * 0.22, h * 0.46);
    ctx.moveTo(w * 0.1, h * 0.18 - bob); ctx.lineTo(w * 0.14 + sw * w * 0.22, h * 0.46);
    ctx.stroke();

    // 뒤쪽 팔
    ctx.strokeStyle = App.shade(col, -0.35);
    ctx.lineWidth = Math.max(2, w * 0.13);
    ctx.beginPath();
    ctx.moveTo(w * 0.12, -h * 0.02 - bob);
    ctx.lineTo(w * 0.28 - sw * w * 0.18, (prone ? -h * 0.26 : mood !== 'normal' ? -h * 0.16 : h * 0.15) - bob);
    ctx.stroke();

    // 몸통 (사이버 슈트)
    const bw = w * 0.46, bh = h * 0.3, by = -h * 0.08 - bob;
    ctx.fillStyle = '#00a8e8';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(-bw / 2, by, bw, bh, w * 0.1);
    else ctx.rect(-bw / 2, by, bw, bh);
    ctx.fill();
    ctx.strokeStyle = '#0b1e38'; ctx.lineWidth = lw * 0.7; ctx.stroke();
    ctx.fillStyle = col;
    ctx.fillRect(-bw * 0.18, by + bh * 0.24, bw * 0.36, bh * 0.22);

    // 앞쪽 팔
    ctx.strokeStyle = App.shade(col, -0.1);
    ctx.lineWidth = Math.max(2, w * 0.13);
    ctx.beginPath();
    ctx.moveTo(-w * 0.12, -h * 0.02 - bob);
    ctx.lineTo(-w * 0.28 + sw * w * 0.18, (prone ? -h * 0.28 : mood !== 'normal' ? -h * 0.18 : h * 0.15) - bob);
    ctx.stroke();

    // 머리 (스마일모 얼굴)
    const hr = Math.min(w * 0.38, h * 0.24);
    const hy = -h * 0.26 - bob;
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.arc(0, hy, hr, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = App.shade(col, 0.5);
    ctx.beginPath(); ctx.ellipse(-hr * 0.34, hy - hr * 0.38, hr * 0.25, hr * 0.15, -0.5, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = lw;
    ctx.strokeStyle = '#241800';
    ctx.beginPath(); ctx.arc(0, hy, hr - lw / 2, 0, Math.PI * 2); ctx.stroke();

    // 표정 (오른쪽을 향함)
    const fx = hr * 0.14, ex = hr * 0.34, ey = hy - hr * 0.1;
    ctx.fillStyle = '#1f1600'; ctx.strokeStyle = '#1f1600';
    if (prone) {
      // 어질어질 X_X / 빙글 눈 + 삐뚤 입
      const k = hr * 0.19;
      ctx.lineWidth = lw * 0.85;
      ctx.beginPath();
      for (const sx of [-ex, ex]) {
        ctx.moveTo(fx + sx - k, ey - k); ctx.lineTo(fx + sx + k, ey + k);
        ctx.moveTo(fx + sx + k, ey - k); ctx.lineTo(fx + sx - k, ey + k);
      }
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(fx - hr * 0.28, hy + hr * 0.34);
      ctx.quadraticCurveTo(fx - hr * 0.08, hy + hr * 0.22, fx, hy + hr * 0.34);
      ctx.quadraticCurveTo(fx + hr * 0.1, hy + hr * 0.46, fx + hr * 0.28, hy + hr * 0.32);
      ctx.stroke();
    } else if (mood === 'crit') {
      const k = hr * 0.2;
      ctx.lineWidth = lw * 0.9;
      ctx.beginPath();
      for (const sx of [-ex, ex]) {
        ctx.moveTo(fx + sx - k, ey - k); ctx.lineTo(fx + sx + k, ey + k);
        ctx.moveTo(fx + sx + k, ey - k); ctx.lineTo(fx + sx - k, ey + k);
      }
      ctx.stroke();
      ctx.beginPath(); ctx.ellipse(fx, hy + hr * 0.36, hr * 0.22, hr * 0.22, 0, 0, Math.PI * 2); ctx.fill();
    } else if (mood === 'hurt') {
      const k = hr * 0.18;
      ctx.lineWidth = lw * 0.85;
      ctx.beginPath();
      ctx.moveTo(fx - ex - k, ey - k); ctx.lineTo(fx - ex + k, ey); ctx.lineTo(fx - ex - k, ey + k);
      ctx.moveTo(fx + ex + k, ey - k); ctx.lineTo(fx + ex - k, ey); ctx.lineTo(fx + ex + k, ey + k);
      ctx.stroke();
      ctx.beginPath(); ctx.ellipse(fx, hy + hr * 0.36, hr * 0.16, hr * 0.19, 0, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.beginPath();
      ctx.ellipse(fx - ex, ey, hr * 0.1, hr * 0.18, 0, 0, Math.PI * 2);
      ctx.ellipse(fx + ex, ey, hr * 0.1, hr * 0.18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = lw * 0.85;
      ctx.beginPath(); ctx.arc(fx, hy + hr * 0.06, hr * 0.44, 0.18 * Math.PI, 0.82 * Math.PI); ctx.stroke();
    }
    ctx.lineCap = 'butt';
    ctx.restore();

    // 마비 상태일 때 엎드린 머리 위에서 별이 뱅글뱅글!
    if (prone) {
      drawDizzyStars(ctx, dir * h * 0.24, -h * 0.14, w * 0.62, h * 0.14, time || 0, S.paralyzeStarSpeed);
    }
    ctx.restore();
  };

  /* ---------- 스마일모 사이버 배경 ---------- */
  App.drawBackground = function (ctx, w, h, cam) {
    const S = App.state.settings;
    const dpr = App.dpr || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, App.shade(S.bgColor, 0.04));
    g.addColorStop(1, App.shade(S.bgColor, -0.45));
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);

    const img = App.getImage(App.state.background.image);
    if (img) {
      const sc = Math.max(w / img.width, h / img.height);
      const iw = img.width * sc, ih = img.height * sc;
      const prev = ctx.imageSmoothingEnabled;
      ctx.imageSmoothingEnabled = !(img.width <= 64 && img.height <= 64) && !S.pixelArt;
      ctx.drawImage(img, (w - iw) / 2, (h - ih) / 2, iw, ih);
      ctx.imageSmoothingEnabled = prev;
      return;
    }

    // 디지털 회로망 그리드 패럴랙스
    if (cam) {
      const sp = 120;
      const ox = -((cam.x * 0.22) % sp);
      const oy = -((cam.y * 0.22) % sp);
      ctx.strokeStyle = 'rgba(0, 212, 255, 0.055)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = ox - sp; x < w + sp; x += sp) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
      for (let y = oy - sp; y < h + sp; y += sp) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
      ctx.stroke();

      ctx.fillStyle = 'rgba(0, 212, 255, 0.14)';
      for (let x = ox - sp; x < w + sp; x += sp) {
        for (let y = oy - sp; y < h + sp; y += sp) {
          ctx.fillRect(x - 2, y - 2, 4, 4);
        }
      }
      // 먼 배경 디지털 기둥
      const p2 = 280, ox2 = -((cam.x * 0.1) % p2);
      ctx.fillStyle = 'rgba(0, 140, 255, 0.035)';
      for (let x = ox2 - p2; x < w + p2; x += p2) {
        ctx.fillRect(x, 0, 44, h);
      }
    }
  };

  App.beginWorld = function (ctx, cam, w, h) {
    const dpr = App.dpr || 1, z = cam.zoom;
    ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * (w / 2 - cam.x * z), dpr * (h / 2 - cam.y * z));
  };

  App.viewRange = function (cam, w, h) {
    const T = App.TILE, z = cam.zoom;
    return {
      x0: Math.floor((cam.x - w / 2 / z) / T) - 2,
      x1: Math.floor((cam.x + w / 2 / z) / T) + 2,
      y0: Math.floor((cam.y - h / 2 / z) / T) - 2,
      y1: Math.floor((cam.y + h / 2 / z) / T) + 2,
    };
  };

  /** 정적 타일 그리기 (플레이 중엔 몹/보스는 동적 엔티티로 따로 그림) */
  App.drawTiles = function (ctx, cam, w, h, opts) {
    const st = App.state, T = App.TILE;
    const r = App.viewRange(cam, w, h);
    const skipEntities = opts && opts.skipEntities;
    const time = (opts && opts.time) || 0;
    const bossList = [];

    for (const [k, id] of st.tiles) {
      const i = k.indexOf(',');
      const x = +k.slice(0, i), y = +k.slice(i + 1);
      const b = st.blockMap.get(id);
      if (!b) continue;
      if (skipEntities && (b.behavior === 'mob' || b.behavior === 'boss')) continue;
      if (b.behavior === 'boss') { bossList.push([x, y, b]); continue; }
      if (x < r.x0 || x > r.x1 || y < r.y0 || y > r.y1) continue;
      if (b.behavior === 'spike') {
        const img = App.getImage(b.image);
        if (img) drawCustomImg(ctx, img, x * T, y * T, T, T, false);
        else drawSpikeTile(ctx, b, x * T, y * T, T, App.spikeDirAt(x, y));
      } else {
        App.drawTile(ctx, b, x * T, y * T, T, { time });
      }
    }

    // 에디터에서 보스는 실제 크기대로 크게 그려줌 + 컷씬 트리거 선 표시
    for (const [x, y, b] of bossList) {
      const sc = b.params.bossScale || 4.5;
      const sz = T * sc;
      const cx = (x + 0.5) * T, cy = (y + 1) * T - sz / 2;
      const off = b.params.triggerOffset != null ? b.params.triggerOffset : 7;
      const dir = off >= 0 ? 1 : -1;
      App.drawBoss(ctx, b, cx, cy, sz, { dir, jaw: 0.4 + 0.25 * Math.sin(time * 4), time });
      if (b.params.useCutscene !== false) {
        App.drawBossTrigger(ctx, x, y, x + off, time, true);
      }
    }
  };

  /* ---------- 보스 컷씬 트리거 센서 그리기 ---------- */
  App.drawBossTrigger = function (ctx, bx, by, trigTx, time, inEditor) {
    const T = App.TILE;
    const x = (trigTx + 0.5) * T, fy = (by + 1) * T;
    const pulse = 0.55 + 0.45 * Math.sin(time * 6);
    ctx.save();
    // 수직 홀로그램 레이저 선
    ctx.strokeStyle = `rgba(255, 40, 80, ${inEditor ? 0.7 : 0.45 * pulse})`;
    ctx.lineWidth = inEditor ? 2.5 : 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath(); ctx.moveTo(x, fy - T * 3.5); ctx.lineTo(x, fy); ctx.stroke();
    ctx.setLineDash([]);
    // 바닥 센서 패드
    ctx.fillStyle = `rgba(255, 40, 80, ${0.4 + 0.4 * pulse})`;
    ctx.fillRect(trigTx * T + 3, fy - 4, T - 6, 4);
    if (inEditor) {
      // 보스 -> 트리거 연결선
      const bpx = (bx + 0.5) * T;
      ctx.strokeStyle = 'rgba(255, 224, 51, 0.5)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(bpx, fy - T * 1.4); ctx.lineTo(x, fy - T * 1.4); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#ff6b81';
      ctx.font = 'bold 11px "Malgun Gothic", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('⚡ 컷씬 트리거', x, fy - T * 3.7);
    }
    ctx.restore();
  };

  /* ---------- 맵 끝 출구(EXIT) 자동 탐색 및 그리기 ---------- */
  App.findExitGate = function () {
    const st = App.state, T = App.TILE;
    const isSolid = (x, y) => {
      const id = st.tiles.get(x + ',' + y);
      const b = id && st.blockMap.get(id);
      return b && (b.behavior === 'floor' || (b.behavior === 'spike' && b.params.solid !== false));
    };
    const isFloor = (x, y) => {
      const id = st.tiles.get(x + ',' + y);
      const b = id && st.blockMap.get(id);
      return b && b.behavior === 'floor';
    };
    let best = null;
    for (const [k, id] of st.tiles) {
      const b = st.blockMap.get(id);
      if (!b || b.behavior !== 'floor') continue;
      const i = k.indexOf(',');
      const x = +k.slice(0, i), y = +k.slice(i + 1);
      if (isSolid(x, y - 1) || isSolid(x, y - 2) || isSolid(x, y - 3)) continue;
      // 외곽 경계 벽 꼭대기 제외 (아래로 5칸 이상 연속 벽이고 시작점보다 많이 높을 때)
      if (y < st.spawn.y - 4) {
        let wallStack = 0;
        for (let dy = 1; dy <= 5; dy++) if (isFloor(x, y + dy)) wallStack++;
        if (wallStack >= 5) continue;
      }
      if (!best || x > best.tx || (x === best.tx && y < best.ty)) best = { tx: x, ty: y };
    }
    if (!best) best = { tx: st.spawn.x + 20, ty: st.spawn.y + 1 };
    return { tx: best.tx, ty: best.ty, x: (best.tx + 0.5) * T, y: best.ty * T };
  };

  App.drawExitGate = function (ctx, gate, time) {
    if (!gate) return;
    const T = App.TILE;
    const x = gate.x, y = gate.y;
    const pulse = 0.7 + 0.3 * Math.sin(time * 5);
    ctx.save();
    // 사이버 포탈 기둥
    const grad = ctx.createLinearGradient(x - T * 0.6, 0, x + T * 0.6, 0);
    grad.addColorStop(0, 'rgba(0, 229, 255, 0)');
    grad.addColorStop(0.5, `rgba(0, 229, 255, ${0.32 * pulse})`);
    grad.addColorStop(1, 'rgba(0, 229, 255, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(x - T * 0.6, y - T * 3.2, T * 1.2, T * 3.2);

    ctx.strokeStyle = `rgba(0, 240, 255, ${pulse})`;
    ctx.lineWidth = 3;
    ctx.strokeRect(x - T * 0.35, y - T * 2.5, T * 0.7, T * 2.5);

    ctx.fillStyle = '#00f0ff';
    ctx.font = '900 14px "Malgun Gothic", sans-serif';
    ctx.textAlign = 'center';
    const exitLbl = App.state.settings.exitText != null ? App.state.settings.exitText : 'EXIT ▸';
    if (exitLbl) ctx.fillText(exitLbl, x, y - T * 2.75);
    ctx.restore();
  };
})();
