/**
 * Desktop Dog — behaviour + rendering.
 *
 * The art is a handful of poses cut out of a character sheet (assets/sprites).
 * Motion is procedural: hop-bob when walking, bounding leaps when running,
 * breathing when sitting/sleeping, squash & stretch on landings, etc. Drop your
 * own PNGs into the sprites folder (see README) and they replace the poses 1:1;
 * numbered frames (walk_1.png, walk_2.png, ...) become real flip-book animation.
 */
(() => {
  'use strict';

  const api = window.dogApi || null;
  const canvas = document.getElementById('c');
  const ctx = canvas.getContext('2d');
  const SPRITE_BASE = window.DOG_SPRITE_BASE || '../assets/sprites/';

  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const rnd = (a, b) => a + Math.random() * (b - a);

  const errors = [];
  let errLogs = 0;
  function reportError(msg) {
    errors.push(msg);
    if (api && api.log && errLogs++ < 20) api.log(msg);   // lands in the app's log file
  }
  window.addEventListener('error', (e) => reportError(String(e.message)));
  window.addEventListener('unhandledrejection', (e) => reportError(String(e.reason)));

  let cfg = { name: 'Alex', size: 0.7, activity: 1, sleepAfterSec: 120, sounds: false, floorOffset: 2 };

  // ------------------------------------------------------------------ canvas
  let W = 0, H = 0, DPR = 1;
  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    // Never draw outside the real work area, even if Windows made the window bigger than the screen
    // (happens on some 125%/150% scaled displays): the dog must stay where you can see him.
    canvas.style.width = ''; canvas.style.height = '';
    const scr = window.screen || {};
    W = Math.min(canvas.clientWidth, scr.availWidth || Infinity);
    H = Math.min(canvas.clientHeight, scr.availHeight || Infinity);
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (dog && grounded()) dog.y = floorY();
  }
  window.addEventListener('resize', resize);
  const floorY = () => H - 2 + (cfg.floorOffset || 0);
  const u = () => cfg.size / 0.7; // size unit: speeds & hops scale with the dog

  // ------------------------------------------------------------------ sprites
  const sprites = {};
  function loadImg(url) {
    return new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('failed to load ' + url));
      i.src = url;
    });
  }
  async function loadSprites() {
    let defs = {};
    if (api) {
      defs = await api.getSprites();
    } else {
      const m = await (await fetch(SPRITE_BASE + 'sprites.json')).json();
      for (const k in m) defs[k] = { ...m[k], urls: m[k].files.map((f) => SPRITE_BASE + f) };
    }
    for (const [k, d] of Object.entries(defs)) {
      try {
        const imgs = await Promise.all(d.urls.map(loadImg));
        sprites[k] = { imgs, faces: d.faces || 'right', scale: d.scale || 1, fps: d.fps || 8 };
      } catch (e) { errors.push(e.message); }
    }
  }
  const spr = (k) => sprites[k] || sprites.sit_front || Object.values(sprites)[0];

  // ------------------------------------------------------------------ the dog
  const dog = {
    x: 300, y: 0, vx: 0, vy: 0, face: 1, flip: 1,
    state: 'idle', t: 0, dur: 4, key: 'sit_front',
    phase: 0, popT: 1, speed: 0, look: 3,
    rot: 0, yoff: 0, sx: 1, sy: 1, pivotY: 0,
    wantSleep: false, timed: false, targetX: 0, impact: 0, zT: 0, heartT: 0,
  };
  const grounded = () => dog.state !== 'fall' && dog.state !== 'grab';
  let hit = { x0: 0, y0: 0, x1: 0, y1: 0 };
  let frames = 0;
  let idleSec = 0;
  let lastMouse = { x: 400, y: 0 };

  function setKey(k) { if (dog.key !== k) { dog.key = k; dog.popT = 0; } }

  function spriteSize(key) {
    const s = spr(key);
    if (!s) return { w: 80, h: 100 };
    const img = s.imgs[0], k = cfg.size * 0.5 * s.scale;
    return { w: img.naturalWidth * k, h: img.naturalHeight * k };
  }

  function moveX(dt, speed) {
    dog.x += dog.face * speed * dt;
    const m = spriteSize(dog.key).w * 0.42;
    if (dog.x < m) { dog.x = m; dog.face = 1; }
    if (dog.x > W - m) { dog.x = W - m; dog.face = -1; }
  }

  function breathe(rate, amt) {
    const b = Math.sin(dog.t * rate);
    dog.sy *= 1 + amt * b; dog.sx *= 1 - amt * 0.5 * b;
  }

  // ------------------------------------------------------------------ states
  const STATES = {
    idle: {
      enter() {
        setKey(Math.random() < 0.55 ? 'sit_front' : 'sit_side');
        dog.speed = 0; dog.look = rnd(2, 5);
        dog.dur = rnd(3, 8) / (0.55 + 0.45 * cfg.activity);
        dog.flip = Math.random() < 0.5 ? 1 : -1;
      },
      update(dt) {
        dog.look -= dt;
        if (dog.look <= 0) {
          setKey(dog.key === 'sit_front' ? 'sit_side' : 'sit_front');
          dog.flip *= -1; dog.look = rnd(2.5, 6);
        }
        breathe(2.0, 0.012);
        dog.rot = Math.sin(dog.t * 1.1) * 0.012;
        if (dog.t > dog.dur) chooseNext();
      },
    },
    walk: {
      enter(o) {
        setKey('walk');
        dog.face = (o && o.dir) || (dog.x < W * 0.2 ? 1 : dog.x > W * 0.8 ? -1 : (Math.random() < 0.5 ? 1 : -1));
        dog.speed = rnd(55, 80) * u() * (0.6 + 0.4 * cfg.activity);
        dog.dur = rnd(3, 9); dog.phase = 0;
      },
      update(dt) {
        moveX(dt, dog.speed);
        dog.phase += dt * dog.speed / (30 * u());
        const p = dog.phase % 1, s = Math.sin(p * Math.PI);
        dog.yoff = -Math.abs(s) * 4 * u();
        dog.rot = Math.sin(p * TAU) * 0.028;
        dog.sy = 1 + 0.018 * Math.sin(p * TAU * 2);
        dog.sx = 1 - 0.012 * Math.sin(p * TAU * 2);
        if (dog.t > dog.dur) chooseNext();
      },
    },
    run: {
      enter(o) {
        setKey('run');
        dog.face = (o && o.dir) || (dog.x < W * 0.25 ? 1 : dog.x > W * 0.75 ? -1 : (Math.random() < 0.5 ? 1 : -1));
        dog.speed = rnd(190, 240) * u() * (0.7 + 0.3 * cfg.activity);
        dog.dur = rnd(1.5, 3.5); dog.phase = 0;
      },
      update(dt) {
        moveX(dt, dog.speed);
        bound(dt);
        if (dog.t > dog.dur) chooseNext();
      },
    },
    come: { // sprint to where the mouse was, then celebrate
      enter(o) {
        setKey('run'); dog.targetX = o.x; dog.speed = 240 * u(); dog.phase = 0; dog.dur = 10;
      },
      update(dt) {
        const dx = dog.targetX - dog.x;
        dog.face = dx >= 0 ? 1 : -1;
        const step = Math.min(dog.speed * dt, Math.abs(dx));
        dog.x += dog.face * step;
        bound(dt);
        if (Math.abs(dx) < 4 || dog.t > dog.dur) setState('happy');
      },
    },
    sleep: {
      enter(o) {
        setKey('sleep'); dog.speed = 0; dog.zT = 0.4;
        dog.timed = !!(o && o.timed);
        dog.dur = dog.timed ? rnd(25, 55) : Infinity;
      },
      update(dt) {
        breathe(1.3, 0.035);
        dog.zT -= dt;
        if (dog.zT <= 0) {
          dog.zT = 1.3;
          const sz = spriteSize('sleep'), dir = headDir('sleep');
          addFx({ type: 'z', x: dog.x + dir * sz.w * 0.28, y: dog.y - sz.h * 0.75, vx: dir * 9, vy: -16, life: 2.6, size: 15 * (0.8 + 0.4 * u()) });
        }
        if (dog.t > dog.dur) setState('wake');
      },
    },
    wake: {
      enter() { setKey('sit_front'); dog.speed = 0; dog.dur = 1.2; },
      update() {
        const a = clamp(dog.t / 0.5, 0, 1);
        dog.sx = 1 + 0.1 * Math.sin(a * Math.PI);
        dog.sy = 1 - 0.07 * Math.sin(a * Math.PI);
        if (dog.t > 0.5) dog.rot = Math.sin(dog.t * 40) * 0.07 * Math.max(0, 1 - (dog.t - 0.5) / 0.65);
        if (dog.t > dog.dur) setState('idle');
      },
    },
    happy: {
      enter() { setKey('sit_cap'); dog.speed = 0; dog.dur = 2.0; dog.heartT = 0; },
      update(dt) {
        dog.yoff = -Math.abs(Math.sin(dog.t * 9)) * 9 * u();
        dog.rot = Math.sin(dog.t * 9) * 0.045;
        dog.heartT -= dt;
        if (dog.heartT <= 0) {
          dog.heartT = 0.22;
          const sz = spriteSize('sit_cap');
          addFx({ type: 'heart', x: dog.x + rnd(-sz.w * 0.3, sz.w * 0.3), y: dog.y - sz.h * 0.85, vx: rnd(-8, 8), vy: rnd(-40, -28), life: 1.5, size: rnd(0.8, 1.3) * (0.7 + 0.3 * u()), ph: rnd(0, 6) });
        }
        if (dog.t > dog.dur) setState('idle');
      },
    },
    bark: {
      enter() { setKey('sit_front'); dog.speed = 0; dog.dur = 1.1; say('Woof!'); playBark(); },
      update() {
        const hop = dog.t < 0.35 ? Math.sin((dog.t / 0.35) * Math.PI) : 0;
        dog.yoff = -hop * 10 * u();
        dog.sy = 1 + 0.05 * hop; dog.sx = 1 - 0.03 * hop;
        if (dog.t > dog.dur) setState('idle');
      },
    },
    grab: {
      enter() { setKey('run'); dog.speed = 0; },
      update() {
        dog.pivotY = 0.62;
        dog.rot = clamp(-pv.x * 0.0008, -0.55, 0.55) + Math.sin(dog.t * 11) * 0.07;
        dog.sy = 1 + Math.sin(dog.t * 11) * 0.02;
      },
    },
    fall: {
      enter(o) { setKey('run'); dog.vx = (o && o.vx) || 0; dog.vy = (o && o.vy) || 0; dog.speed = 0; dog.fallRot = 0; },
      update(dt) {
        dog.vy += 2600 * dt;
        dog.y += dog.vy * dt; dog.x += dog.vx * dt; dog.vx *= (1 - 0.9 * dt);
        const m = spriteSize('run').w * 0.4;
        dog.x = clamp(dog.x, m, W - m);
        dog.face = dog.vx >= 0 ? 1 : -1;
        dog.rot = Math.sin(dog.t * 14) * 0.08;
        if (dog.y >= floorY()) { dog.y = floorY(); setState('land', { impact: dog.vy }); }
      },
    },
    land: {
      enter(o) { setKey('sit_front'); dog.speed = 0; dog.dur = 1.0; dog.impact = clamp(((o && o.impact) || 600) / 1500, 0.25, 1); },
      update() {
        const s = Math.exp(-dog.t * 7) * Math.cos(dog.t * 20) * dog.impact;
        dog.sy = 1 - 0.28 * s; dog.sx = 1 + 0.16 * s;
        if (dog.t > 0.35) dog.rot = Math.sin(dog.t * 38) * 0.07 * Math.max(0, 1 - (dog.t - 0.35) / 0.55);
        if (dog.t > dog.dur) setState('idle');
      },
    },
  };

  /** bounding-leap gait used by run/come */
  function bound(dt) {
    dog.phase += dt / 0.46;
    const p = dog.phase % 1, arc = 4 * p * (1 - p);
    dog.yoff = -arc * 20 * u();
    dog.rot = lerp(-0.12, 0.16, p) * dog.face;
    const land = p < 0.14 ? 1 - p / 0.14 : 0;
    dog.sy = 1 - 0.1 * land; dog.sx = 1 + 0.06 * land;
  }

  function setState(name, opts) {
    dog.state = name; dog.t = 0; dog.dur = 3;
    dog.rot = 0; dog.yoff = 0; dog.sx = 1; dog.sy = 1; dog.pivotY = 0;
    STATES[name].enter(opts || {});
  }

  function pick(table) {
    const tot = table.reduce((a, b) => a + b[1], 0);
    let r = Math.random() * tot;
    for (const [n, w] of table) { if ((r -= w) <= 0) return n; }
    return table[0][0];
  }
  function chooseNext() {
    if (dog.wantSleep) return setState('sleep');
    const a = cfg.activity;
    let n = 'idle';
    if (dog.state === 'idle') n = pick([['walk', 5 * a], ['run', 1.2 * a], ['bark', 0.7], ['sleep', 1.0 / a], ['idle', 2.5 / a]]);
    else if (dog.state === 'walk') n = pick([['idle', 5], ['walk', 3 * a], ['run', 0.8 * a]]);
    setState(n, n === 'sleep' ? { timed: true } : undefined);
  }

  // which way is the dog's head pointing right now (-1 left / +1 right / 0 front)
  function mirrored(s) {
    return s.faces === 'right' ? dog.face < 0 : s.faces === 'left' ? dog.face > 0 : dog.flip < 0;
  }
  function headDir(key) {
    const s = spr(key);
    if (!s || s.faces === 'front') return 0;
    const natural = s.faces === 'left' ? -1 : 1;
    return mirrored(s) ? -natural : natural;
  }

  // ------------------------------------------------------------------ effects
  const fx = [];
  function addFx(o) { fx.push(Object.assign({ t: 0, vx: 0, vy: 0 }, o)); }
  function say(text, life) { addFx({ type: 'bubble', text, life: life || 1.8 }); }
  function updateFx(dt) {
    for (const f of fx) { f.t += dt; f.x += f.vx * dt; f.y += f.vy * dt; }
    for (let i = fx.length - 1; i >= 0; i--) if (fx[i].t > fx[i].life) fx.splice(i, 1);
  }
  function drawHeart(x, y, s) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    ctx.beginPath();
    ctx.moveTo(0, 5); ctx.bezierCurveTo(-11, -3, -6, -12, 0, -6); ctx.bezierCurveTo(6, -12, 11, -3, 0, 5);
    ctx.closePath();
    ctx.fillStyle = '#ff5c8a'; ctx.fill();
    ctx.lineWidth = 1.6; ctx.strokeStyle = '#fff'; ctx.stroke();
    ctx.restore();
  }
  function drawFx() {
    for (const f of fx) {
      const k = f.t / f.life;
      ctx.globalAlpha = Math.min(1, (1 - k) * 2.2);
      if (f.type === 'heart') {
        drawHeart(f.x + Math.sin(f.t * 4 + f.ph) * 5, f.y, f.size * (0.5 + 0.5 * Math.min(1, f.t * 5)));
      } else if (f.type === 'z') {
        const s = f.size * (0.7 + 0.6 * k);
        ctx.font = `800 ${s}px "Segoe UI", system-ui, sans-serif`;
        ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.fillStyle = '#4f74b8';
        const zx = f.x + Math.sin(f.t * 2.2) * 4;
        ctx.strokeText('z', zx, f.y); ctx.fillText('z', zx, f.y);
      } else if (f.type === 'bubble') {
        const sz = spriteSize(dog.key);
        drawBubble(dog.x, dog.y + dog.yoff - sz.h - 12, f.text);
      }
    }
    ctx.globalAlpha = 1;
  }
  function drawBubble(cx, by, text) {
    ctx.font = '700 14px "Segoe UI", system-ui, sans-serif';
    const tw = ctx.measureText(text).width, w = tw + 22, h = 28;
    let x = clamp(cx - w / 2, 4, W - w - 4);
    const y = by - h - 6;
    ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(40,40,60,.55)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 12); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - 6, y + h - 0.5); ctx.lineTo(cx, y + h + 7); ctx.lineTo(cx + 6, y + h - 0.5); ctx.closePath();
    ctx.fillStyle = '#fff'; ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.fillRect(cx - 5, y + h - 2, 10, 3);
    ctx.fillStyle = '#2b2f3a'; ctx.textBaseline = 'middle'; ctx.fillText(text, x + 11, y + h / 2 + 0.5);
    ctx.textBaseline = 'alphabetic';
  }

  // ------------------------------------------------------------------ sound
  let audio = null;
  function playBark() {
    if (!cfg.sounds) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      const t = audio.currentTime;
      const o = audio.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(300, t); o.frequency.exponentialRampToValueAtTime(120, t + 0.14);
      const f = audio.createBiquadFilter(); f.type = 'lowpass';
      f.frequency.setValueAtTime(1600, t); f.frequency.exponentialRampToValueAtTime(380, t + 0.16);
      const g = audio.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      o.connect(f); f.connect(g); g.connect(audio.destination);
      o.start(t); o.stop(t + 0.22);
    } catch (e) { /* audio is optional */ }
  }

  // ------------------------------------------------------------------ input
  let over = false, drag = null, lastClick = 0;
  const pv = { x: 0, y: 0 };

  function inside(px, py) { return px >= hit.x0 && px <= hit.x1 && py >= hit.y0 && py <= hit.y1; }
  function setOver(v) {
    if (v === over) return;
    over = v;
    if (api) api.setInteractive(v || !!drag);
    canvas.style.cursor = v ? 'grab' : 'default';
  }

  window.addEventListener('mousemove', (e) => {
    const px = e.clientX, py = e.clientY;
    lastMouse = { x: px, y: py };
    if (drag) {
      const now = performance.now(), dtm = Math.max(1, now - drag.t);
      pv.x = lerp(pv.x, (px - drag.px) / dtm * 1000, 0.35);
      pv.y = lerp(pv.y, (py - drag.py) / dtm * 1000, 0.35);
      drag.px = px; drag.py = py; drag.t = now;
      if (!drag.moved && Math.hypot(px - drag.sx, py - drag.sy) > 5) {
        drag.moved = true;
        setState('grab');
        canvas.style.cursor = 'grabbing';
      }
      if (drag.moved) {
        const sz = spriteSize('run');
        dog.x = clamp(px, sz.w * 0.4, W - sz.w * 0.4);
        dog.y = clamp(py + sz.h * 0.62, sz.h, H + sz.h);
      }
      return;
    }
    setOver(inside(px, py));
  });
  window.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || !over) return;
    drag = { sx: e.clientX, sy: e.clientY, px: e.clientX, py: e.clientY, t: performance.now(), moved: false };
    pv.x = pv.y = 0;
  });
  window.addEventListener('mouseup', (e) => {
    if (!drag) return;
    const d = drag; drag = null;
    canvas.style.cursor = 'grab';
    if (d.moved) {
      if (dog.y >= floorY() - 3) { dog.y = floorY(); setState('land', { impact: 400 }); }
      else setState('fall', { vx: clamp(pv.x * 0.7, -650, 650), vy: clamp(pv.y * 0.5, -500, 500) });
    } else if (performance.now() - lastClick < 380) {
      setState('bark');
    } else {
      setState('happy');
    }
    lastClick = performance.now();
    setOver(inside(e.clientX, e.clientY));
  });

  async function runCommand(name) {
    if (dog.state === 'grab' || dog.state === 'fall') return;
    if (name === 'come') {
      dog.wantSleep = false;
      let x = lastMouse.x;
      if (api) { try { x = (await api.getCursor()).x; } catch (e) { /* keep last */ } }
      setState('come', { x: clamp(x, 40, W - 40) });
    } else if (name === 'bark') {
      setState('bark');
    } else if (name === 'nap') {
      setState('sleep', { timed: true });
    } else if (name === 'wake') {
      dog.wantSleep = false;
      if (dog.state === 'sleep') setState('wake');
    } else if (name === 'find') {            // "where did he go?" -> middle of the screen, standing
      dog.wantSleep = false;
      resize();
      dog.x = W / 2; dog.y = floorY();
      setState('idle');
      say(`I'm here!`, 2);
    }
  }

  function onIdle(sec) {
    idleSec = sec;
    const busy = dog.state === 'grab' || dog.state === 'fall' || dog.state === 'land';
    if (sec >= cfg.sleepAfterSec && !dog.wantSleep && !busy) {
      dog.wantSleep = true;
      if (dog.state !== 'sleep' && dog.state !== 'bark') setState('sleep');
    } else if (sec < 2 && dog.wantSleep) {
      dog.wantSleep = false;
      if (dog.state === 'sleep') setState('wake');
    }
  }

  // ------------------------------------------------------------------ frame
  function draw() {
    ctx.clearRect(0, 0, W, H);
    const s = spr(dog.key);
    if (!s) return;
    const k = cfg.size * 0.5 * s.scale;
    const n = s.imgs.length;
    const img = s.imgs[n > 1 ? Math.floor(dog.t * s.fps) % n : 0];
    const w = img.naturalWidth * k, h = img.naturalHeight * k;

    // pop when the pose swaps
    let sx = dog.sx, sy = dog.sy;
    if (dog.popT < 1) { const p = Math.sin(dog.popT * Math.PI); sy *= 1 - 0.1 * p; sx *= 1 + 0.05 * p; }

    // ground shadow
    const air = clamp((floorY() - dog.y - dog.yoff) / 220, 0, 1);
    ctx.save();
    ctx.globalAlpha = 0.28 * (1 - 0.7 * air);
    ctx.fillStyle = '#000';
    ctx.beginPath(); ctx.ellipse(dog.x, floorY() - 1, w * 0.36 * (1 - 0.3 * air), 4.5 * u(), 0, 0, TAU); ctx.fill();
    ctx.restore();

    // the dog (rotates about the feet, or about the scruff while held)
    const flip = mirrored(s) ? -1 : 1;
    const pivot = dog.pivotY * h;
    ctx.save();
    ctx.translate(dog.x, dog.y + dog.yoff - pivot);
    ctx.rotate(dog.rot);
    ctx.scale(flip * sx, sy);
    ctx.drawImage(img, -w / 2, -h + pivot, w, h);
    ctx.restore();

    hit = {
      x0: dog.x - w * 0.36, x1: dog.x + w * 0.36,
      y0: dog.y + dog.yoff - h * 0.95, y1: dog.y + dog.yoff + 2,
    };
    drawFx();
  }

  let last = performance.now(), acc = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    let dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    const minStep = dog.state === 'sleep' ? 1 / 24 : dog.state === 'idle' ? 1 / 45 : 0;
    acc += dt;
    if (acc < minStep) return;
    dt = acc; acc = 0;

    try {
      dog.t += dt;
      dog.rot = 0; dog.yoff = 0; dog.sx = 1; dog.sy = 1; dog.pivotY = 0;
      STATES[dog.state].update(dt);
      if (dog.popT < 1) dog.popT = Math.min(1, dog.popT + dt / 0.22);
      updateFx(dt);
      draw();
      frames++;
    } catch (err) {
      // one bad frame must never make the dog vanish: log it, reset him to standing, carry on
      reportError('frame error: ' + (err && err.stack || err));
      try { dog.y = floorY(); dog.x = clamp(dog.x, 40, Math.max(41, W - 40)); setState('idle'); } catch (e2) { /* ignore */ }
    }
  }

  // ------------------------------------------------------------------ boot
  (async function init() {
    resize();
    if (api) {
      cfg = { ...cfg, ...(await api.getConfig()) };
      api.onConfig((c) => { cfg = { ...cfg, ...c }; });
      api.onCommand(runCommand);
      api.onIdle(onIdle);
    }
    await loadSprites();
    dog.x = W * rnd(0.3, 0.7); dog.y = floorY();
    setState('idle');
    say(`Woof! I'm ${cfg.name}!`, 2.4);
    requestAnimationFrame(frame);

    if (cfg._smoke && api) {
      setTimeout(() => {
        api.smokeResult({
          ok: errors.length === 0 && Object.keys(sprites).length >= 6 && frames > 10,
          sprites: Object.keys(sprites).length, frames, errors, canvas: [W, H], state: dog.state,
        });
      }, 4000);
    }
  })();

  // handy for the demo page + tests
  window.__dog = { dog, setState, runCommand, onIdle, sprites, cfg: () => cfg, setCfg: (c) => { cfg = { ...cfg, ...c }; } };
})();
