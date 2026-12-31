/*
 * The app's welcome story (ui/screens/WelcomeStory.kt) as the top of the website: Tsumi and Chip come out of the pod,
 * look at the front of a pack, turn it over, read it, and put faces on the shelf. Scrolling picks the beat; each beat
 * then plays by itself with the app's timings. With reduced motion every beat jumps straight to its last drawing.
 */
(function () {
  'use strict';
  const P = window.TsumiPaper, { C, Pen, clamp, mix } = P;
  const story = document.querySelector('.story'), cv = document.getElementById('scene');
  if (!story || !cv || !cv.getContext) return;
  const ctx = cv.getContext('2d'), pen = new Pen(ctx), steps = [...story.querySelectorAll('.beat')], dots = [...story.querySelectorAll('.dots i')];
  const { sin, cos, min, max, floor, hypot, PI } = Math;

  const POD = 0, FRONT = 1, BACK = 2, READ = 3, SHELF = 4;
  const BEATS = [
    { who: 'Tsumi', line: 'Psst. We’re in here.', tsumi: 'Happy', chip: 'Sleepy', sky: C.pea },
    { who: 'Chip', line: 'Dinner’s sorted. It says multigrain!', tsumi: 'Meh', chip: 'Joy', sky: C.butter },
    { who: 'Tsumi', line: 'Now the side nobody reads. What’s it mostly made of?', tsumi: 'Happy', chip: 'Meh', sky: C.blush },
    { who: 'Chip', line: 'Maida?! The front never said that.', tsumi: 'Happy', chip: 'Worried', sky: C.blush },
    { who: 'Tsumi', line: 'Shop as usual. I’ll put a face on what you look at.', tsumi: 'Joy', chip: 'Happy', sky: C.sky },
  ];
  const INGREDIENTS = ['Maida', 'Palm oil', 'Sugar', 'Multigrain flour', 'Salt'];

  /* ---------- moving values: Compose's tween (FastOutSlowIn) and spring ---------- */
  const ease = (x) => { // cubic-bezier(0.4, 0, 0.2, 1)
    let t = x; for (let i = 0; i < 6; i++) { const o = 1 - t, f = 3 * o * o * t * 0.4 + 3 * o * t * t * 0.2 + t * t * t - x, d = 1.2 * o * o + 6 * o * t * -0.2 + 3 * t * t * 0.8; t = clamp(t - f / (d || 1)); }
    return 3 * (1 - t) * t * t + t * t * t;
  };
  const moving = [];
  const value = (v, o) => { const a = { v, to: v, from: v, vel: 0, wait: 0, t: 0, ...o }; moving.push(a); return a; };
  const go = (a, to, wait = 0) => { if (a.to === to) return; a.to = to; a.from = a.v; a.t = 0; a.wait = wait; if (P.reduced()) { a.v = to; a.vel = 0; } };
  function advance(dt) {
    let busy = false;
    for (const a of moving) {
      if (a.v === a.to && !a.vel) continue;
      busy = true; let d = dt;
      if (a.wait > 0) { a.wait -= d; if (a.wait > 0) continue; d = -a.wait; a.wait = 0; }
      if (a.ms) { a.t += d * 1000; const k = min(1, a.t / a.ms); a.v = k >= 1 ? a.to : a.from + (a.to - a.from) * ease(k); }
      else {
        for (let i = 0; i < 8; i++) { const h = d / 8; a.vel += (-a.k * (a.v - a.to) - 2 * a.z * Math.sqrt(a.k) * a.vel) * h; a.v += a.vel * h; }
        if (Math.abs(a.v - a.to) < 0.002 * (a.span || 1) && Math.abs(a.vel) < 0.02 * (a.span || 1)) { a.v = a.to; a.vel = 0; }
      }
    }
    return busy;
  }
  const open = value(0, { ms: 900 }), iris = value(1, { ms: 750 }), turn = value(0, { k: 200, z: 0.7, span: 180 }), pack = value(0, { k: 400, z: 0.6 });
  const bars = INGREDIENTS.map(() => value(0, { ms: 500 })), pops = [0, 1, 2].map(() => value(0, { k: 400, z: 0.5 })), shelf = value(0, { k: 400, z: 0.6 }), bubble = value(1, { k: 400, z: 0.55 });
  const lift = value(0, { k: 200, z: 0.8, span: 300 });

  let beat = POD, sky = BEATS[0].sky, under = sky, now = 0, hopAtT = -9, saidAt = 0;
  function to(next) {
    if (next === beat) return;
    beat = next; const b = BEATS[beat], still = P.reduced();
    go(open, beat > POD ? 1 : 0);
    go(pack, beat >= FRONT && beat <= READ ? 1 : 0, beat >= FRONT && beat <= READ ? 0.45 : 0);
    go(turn, beat >= BACK ? 180 : 0);
    bars.forEach((a, i) => go(a, beat >= READ ? 1 - i * 0.19 : 0, beat >= READ ? i * 0.11 : 0));
    go(shelf, beat === SHELF ? 1 : 0); pops.forEach((a, i) => go(a, beat === SHELF ? 1 : 0, beat === SHELF ? 0.25 + i * 0.16 : 0));
    if (b.sky !== sky) { under = sky; sky = b.sky; iris.v = iris.from = still ? 1 : 0; iris.to = 1; iris.t = 0; }
    bubble.v = still ? 1 : 0.6; bubble.vel = 0; bubble.to = 1; hopAtT = saidAt = now; dirty = true;
    mark();
  }
  function mark() {
    steps.forEach((s, i) => { const on = i === beat; s.classList.toggle('is-on', on); s.inert = !on; });
    dots.forEach((d, i) => d.classList.toggle('is-on', i === beat));
  }

  /* ---------- the set: where things stand ---------- */
  let W = 0, H = 0, dpr = 1, set = null;
  function measure() {
    W = cv.clientWidth; H = cv.clientHeight; dpr = min(2, devicePixelRatio || 1, Math.sqrt(4.2e6 / (W * H || 1)));
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    const wide = W >= 960, w = wide ? min(560, W * 0.44) : min(W, 460), top = wide ? 0 : Math.max(...steps.map((s) => s.offsetTop + s.offsetHeight)) + 8;
    const h = H - top, floorY = top + h * (wide ? 0.84 : 0.86), ground = floorY + (H - floorY) * 0.42;
    set = { wide, w, x: wide ? W * 0.72 - w / 2 : (W - w) / 2, top, h, floor: floorY, ground, pea: min(w * 0.36, h * 0.4), podW: min(w * 0.86, h * 1.05) };
    const s = set; s.cx = s.x + s.w / 2; s.peaTop = H - s.ground + s.pea * 0.94; s.hold = s.peaTop * 0.95; s.packH = clamp(h - s.hold - (wide ? 150 : 92), 120, wide ? 380 : 290);
    const box = cv.getBoundingClientRect(), rs = steps.flatMap((e) => [...e.children].map((k) => k.getBoundingClientRect()));
    s.text = wide ? [Math.min(...rs.map((r) => r.left)) - 24, Math.min(...rs.map((r) => r.top)) - box.top - 24, Math.max(...rs.map((r) => r.right)) + 24, Math.max(...rs.map((r) => r.bottom)) - box.top + 24] : null;
    s.tile = min(wide ? 108 : 84, h * 0.2); lift.v = lift.to = clear();
  }
  /** How high the speech bubble rides: just above whatever is tallest on the counter. */
  function clear() { const s = set; return 10 + (beat === POD ? H - s.ground + s.podW * 0.5 : beat <= READ ? s.hold + s.packH : s.peaTop + s.tile + 8); }

  /* ---------- drawing ---------- */
  function draw(t) {
    const s = set, b = BEATS[beat], u = s.w / 360, o = open.v;
    pen.begin(dpr, t, 1);
    // The sky: a new colour opens like an iris over the one before.
    const p = under === sky ? 1 : iris.v, mx = s.cx, my = s.top + s.h * 0.5, r = p * hypot(max(mx, W - mx), max(my, H - my)) * 1.08;
    ctx.fillStyle = p < 1 ? under : sky; ctx.fillRect(0, 0, W, H);
    if (p < 1) { [C.forest, C.amber, C.tomato, C.paper].forEach((c, i) => pen.circle(mx, my, r + 14 * u * (4 - i), c)); pen.circle(mx, my, r, sky); }
    const pale = mix(sky, C.paper, 0.3), band = min(230 * u, max(s.w, s.h) * 0.42);
    pen.circle(mx, my, min(band, r), pale);
    if (p >= 1) for (let k = 0; k < 6; k++) { const q = band + (32 + k * 24) * u; pen.arc(mx - q, my - q, q * 2, q * 2, 190 + k * 29, 17, pale, 9 * u); }
    pen.flecks(-10, s.wide ? 20 : s.top, W + 20, (H - s.top) * 0.85, 33 * u, t, [C.tomato, C.paper, C.amber, C.forest, C.paper, C.peaDeep], s.wide ? 0.42 : 0.6, u, s.text);

    // The counter, and the jars behind it.
    ctx.fillStyle = '#E9D9B8'; ctx.fillRect(0, s.floor + 2, W, H - s.floor); pen.rect(-8, s.floor, W + 16, 5, C.forest);
    for (let i = 0, n = Math.ceil(W / (54 * u)); i < n; i++) { const y = s.floor + (H - s.floor) * (0.28 + (i % 3) * 0.25); pen.line((14 + i * 54) * u, y, (36 + i * 54) * u, y, '#C9AC72', 3); }
    kitchen(s, u);

    // The pod, shaking until it opens.
    const podY = s.ground - s.podW * 0.2, bits = [C.tomato, C.paper, C.amber, C.forest];
    if (o < 0.05) pen.ticks(s.cx, podY, s.podW * 0.52, s.podW * 0.29, t, C.tomato, C.paper, 4);
    pen.streaks(s.cx, podY, s.w * 0.95, clamp((o - 0.2) / 0.8), open.to === 1 ? bits : [], open.to === 1 ? 30 : 0);
    if (beat === READ) pen.ticks(s.cx, H - s.hold - s.packH / 2, s.packH * 0.56, s.packH * 0.62, t, C.tomato, C.paper, 4);
    pod(s.cx, s.ground, s.podW, o, o === 0 && !P.reduced() && t % 2.6 < 0.5 ? sin(t * 38) * 2.2 : 0, t);

    // Pack and shelf stand behind the peas, who hold the pack up between them.
    if (pack.v > 0.02) snack(s, pack.v, t);
    if (shelf.v > 0.02) shelfRow(s);

    // The peas leave the pod on an arc, one after the other.
    if (o > 0.05) {
      const pt = clamp((o - 0.25) / 0.6), pc = clamp((o - 0.4) / 0.6), hop = P.hopAt(P.reduced() ? 0 : P.hopPhase(now - hopAtT));
      const [lt, st] = b.who === 'Tsumi' ? hop : [0, 0], [lc, sc] = b.who === 'Chip' ? hop : [0, 0], at = (q, from, end) => s.x + s.w * (from + (end - from) * q);
      const arcT = 4 * pt * (1 - pt), arcC = 4 * pc * (1 - pc), holding = beat >= FRONT && beat <= READ, talk = P.talkAt(b.line, now - saidAt);
      P.drawPea(pen, 'Tsumi', { mood: b.tsumi, lift: lt * 0.5 + arcT * 0.9, squash: st - 0.5 * arcT, lean: -10 * arcT, gaze: [holding || b.who === 'Chip' ? 1 : 0.3, 0], blink: P.reduced() ? 0 : P.blinkAt(t),
        talk: b.who === 'Tsumi' ? talk : 0, armL: lt, armR: o < 1 ? lt : beat === SHELF ? 0.85 : 1 }, at(pt, 0.42, 0.2), s.ground, s.pea);
      P.drawPea(pen, 'Chip', { mood: b.chip, lift: lc * 0.5 + arcC * 0.9, squash: sc - 0.5 * arcC, lean: beat === READ ? 9 : 10 * arcC, gaze: [-1, beat === READ ? 0.4 : 0], blink: P.reduced() ? 0 : P.blinkAt(t, 1.7),
        talk: b.who === 'Chip' ? talk : 0, armL: holding && o >= 1 ? 1 : lc, armR: beat === READ ? 1 : lc }, at(pc, 0.58, 0.79), s.ground, s.pea);
    }
    speech(s, b);
  }

  function kitchen(s, u) {
    const y = s.wide ? max(s.floor * 0.24, 66 * u + 84) : s.top + (s.floor - s.top) * 0.27, k = s.wide ? u : u * 0.8, x0 = s.cx - 180 * k;
    pen.rect(x0 + 28 * k, y, 304 * k, 8 * k, C.forest, 3 * k);
    for (const [x, w, h, color, level] of [[44, 40, 52, '#E39A2D', 0.7], [94, 32, 38, '#5DAE4B', 0.55], [210, 44, 58, '#E5553F', 0.62], [266, 36, 44, '#E9C25A', 0.8]]) {
      pen.rect(x0 + (x + 5) * k, y - h * k, w * k, h * k, C.forest, 5 * k); pen.rect(x0 + x * k, y - h * k, w * k, h * k, C.paper, 5 * k);
      pen.rect(x0 + x * k, y - h * level * k, w * k, h * level * k, color); pen.rect(x0 + (x + 2) * k, y - (h + 7) * k, (w - 2) * k, 9 * k, C.forest, 3 * k);
    }
  }

  const POD_SHAPE = 'M2 50C24 8 74 -4 122 8C160 16 184 34 198 50C176 84 128 98 82 90C44 84 16 70 2 50Z', POD_SIDE = 'M2 50C44 78 140 82 198 50C176 84 128 98 82 90C44 84 16 70 2 50Z';
  function slit(h) { // from tip to tip, opening like an eye
    const p = []; for (let i = 0; i <= 50; i++) { const q = i / 50, o = 1 - q; p.push(o * o * 12 + 2 * o * q * 96 + q * q * 188, 50 - 4 * o * q * h); }
    for (let i = 0; i <= 50; i++) { const q = i / 50, o = 1 - q; p.push(o * o * 188 + 2 * o * q * 100 + q * q * 12, 50 + 4 * o * q * h); } return p;
  }
  function pod(x, y, width, o, wiggle, t) {
    const gone = clamp((o - 0.6) / 0.4), k = width / 200 * (1 - gone); if (gone >= 1) return;
    pen.with((c) => {
      c.translate(x, y); c.rotate(wiggle * PI / 180); c.scale(k, k); c.translate(-100, -92);
      pen.with(() => { c.translate(5, 4); pen.fill(POD_SHAPE, C.forest); });
      pen.fill(POD_SHAPE, '#5DAE4B'); pen.fill(POD_SIDE, '#2F7A3A');
      for (const [a, b] of [[46, 30], [70, 18], [120, 20], [150, 32]]) pen.line(a, b, a + 13, b - 3, '#B9DE84', 4);
      const wide = clamp(o / 0.45), h = 2 + 34 * wide;
      pen.fill(slit(h + 5), C.paper); pen.fill(slit(h), C.forest);
      if (wide > 0.3) pen.with(() => { const m = pen.trace([slit(h)], true); c.clip(); c.setTransform(m); pen.flecks(10, 10, 180, 80, 13, t, [C.tomato, C.paper, C.amber, '#9FD46A'], 0.7, 0.5); });
    });
  }

  const display = (px) => `800 ${px}px Bricolage, Jakarta, sans-serif`, body = (px, w = 600) => `${w} ${px}px Jakarta, sans-serif`;
  function words(str, x, y, font, color, align = 'left', track = '-0.025em') { ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle'; if ('letterSpacing' in ctx) ctx.letterSpacing = track; ctx.fillText(str, x, y); }

  /** The made-up snack pack. Flipping turns it over; reading it grows bars in label order. */
  function snack(s, size, t) {
    const h = s.packH, w = h * 0.74, front = turn.v < 90, face = Math.abs(cos(turn.v * PI / 180)), pop = 0.3 + 0.7 * size;
    pen.with((c) => {
      c.globalAlpha = clamp(size * 1.6); c.translate(s.cx, H - s.hold); c.scale(pop * max(0.02, face), pop); c.translate(-w / 2, -h);
      pen.rect(6, 6, w - 6, h - 6, C.forest, 8); pen.rect(0, 0, w - 6, h - 6, front ? C.tomato : C.paper, 8);
      const mid = (w - 6) / 2;
      if (front) {
        pen.rect(0, h * 0.07, w - 6, 3, C.forest);
        pen.flecks(w * 0.04, h * 0.42, w * 0.88, h * 0.54, w / 9, t, [C.butter, C.paper, C.amber], 0.7, w / 230);
        pen.circle(mid, h * 0.76, w * 0.3, C.butter); for (const [x, y] of [[-0.11, -0.04], [0.1, -0.06], [0, 0.06]]) pen.circle(mid + w * x, h * (0.76 + y), w * 0.1, C.amber);
        words('Crunchos', mid, h * 0.2, display(h * 0.115), '#FFFFFF', 'center');
        const f = max(12, h * 0.062); ctx.font = body(f, 700); const tw = ctx.measureText('Multigrain').width + 24;
        pen.rect(mid - tw / 2, h * 0.3, tw, f * 1.65, C.pea, 99); words('Multigrain', mid, h * 0.3 + f * 0.86, body(f, 700), C.forest, 'center', '0em');
      } else {
        const small = h < 220, x = 14, row = h * 0.115, gap = (h * (small ? 0.8 : 0.72) - row * 5) / 4.4;
        words('Ingredients', x, h * 0.09, display(small ? 14 : h * 0.062), C.ink);
        INGREDIENTS.forEach((name, i) => {
          const y = h * 0.155 + i * (row + gap);
          if (bars[i].v > 0.01) pen.rect(x, y, (w - 34) * bars[i].v, row, i ? C.line : C.blush, 3);
          words(name, x + 6, y + row / 2 + 1, body(small ? 11 : h * 0.045, beat === READ && !i ? 700 : 600), C.ink, 'left', '0em');
        });
        if (!small) words('Listed biggest first', x, h * 0.935, body(h * 0.04, 400), C.ink2, 'left', '0em');
      }
    });
  }

  const faces = ['Happy', 'Meh', 'Worried'].map((m) => { const i = new Image(); i.onload = () => { dirty = true; }; i.src = 'data:image/svg+xml,' + encodeURIComponent(P.face(m, 120).replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')); return i; });
  const ITEMS = [
    () => { pen.rect(24, 14, 52, 74, '#5DAE4B', 9); pen.rect(32, 34, 36, 34, C.paper, 8); for (const [x, y] of [[43, 46], [56, 45], [49, 57]]) pen.circle(x, y, 6, C.amber); },
    () => { pen.line(56, 24, 62, 6, C.tomato, 5); pen.rect(28, 24, 44, 64, C.amber, 6); pen.rect(28, 46, 44, 22, C.butter); pen.circle(50, 57, 8, C.tomato); },
    () => { pen.rect(10, 34, 80, 46, '#8A5BB0', 8); pen.circle(50, 57, 17.5, C.paper); pen.circle(50, 57, 14.5, '#6B4423'); },
  ];
  function shelfRow(s) {
    const z = s.tile, x0 = s.cx - (z * 3 + 20) / 2, y = H - s.peaTop - 8 - z, was = pen.strength;
    ITEMS.forEach((item, i) => pen.with((c) => {
      c.globalAlpha = clamp(shelf.v * 1.5); c.translate(x0 + i * (z + 10) + z / 2, y + z / 2); c.scale(0.6 + 0.4 * shelf.v, 0.6 + 0.4 * shelf.v); c.translate(-z / 2, -z / 2);
      pen.strength = 0.7; pen.rect(4, 4, z - 6, z - 6, C.forest, 14); pen.rect(0, 0, z - 6, z - 6, C.paper, 14);
      pen.with(() => { c.scale((z - 6) / 100, (z - 6) / 100); item(); });
      const f = z * 0.38, v = max(0, pops[i].v); if (faces[i].complete && v > 0.01) { c.translate(z - 4 - f / 2, z - 4 - f / 2); c.scale(v, v); c.drawImage(faces[i], -f / 2, -f / 2, f, f); }
    }));
    pen.strength = was;
  }

  /** A cut piece of paper with its dark edge showing; it pops out of its tail. */
  function speech(s, b) {
    const f = s.wide ? 21 : 17, lh = f * 1.24, left = b.who === 'Tsumi', maxW = min(s.wide ? 330 : 270, s.w - 40);
    ctx.font = display(f); if ('letterSpacing' in ctx) ctx.letterSpacing = '-0.025em';
    const rows = ['']; for (const w of b.line.split(' ')) { const next = (rows[rows.length - 1] + ' ' + w).trim(); if (ctx.measureText(next).width > maxW - 34) rows.push(w); else rows[rows.length - 1] = next; }
    const w = Math.max(...rows.map((r) => ctx.measureText(r).width)) + 34, h = rows.length * lh + 22, tail = left ? 0.18 : 0.82;
    const x = left ? s.x + (s.wide ? 0 : 20) : s.x + s.w - w - (s.wide ? 0 : 20), y = H - lift.v - h - 15, tx = w * tail, tip = tx + (left ? -8 : 8);
    const shape = [...P.box(0, 0, w, h, 12)], tri = [tx - 11, h - 3, tip, h + 13, tx + 11, h - 3];
    pen.with((c) => {
      c.globalAlpha = clamp((bubble.v - 0.6) / 0.25); c.translate(x + tx, y + h); c.scale(bubble.v, bubble.v); c.translate(-tx, -h);
      pen.with(() => { c.translate(4, 4); pen.fill(shape, C.forest); pen.fill(tri, C.forest); });
      pen.fill(tri, C.paper); pen.fill(shape, C.paper);
      rows.forEach((r, i) => words(r, 17, 11 + lh * (i + 0.5) + 1, display(f), C.forest));
    });
  }

  /* ---------- running it ---------- */
  let raf = 0, prev = 0, frame = -1, visible = true, dirty = true;
  function tick(ms) {
    raf = 0; if (!visible) return;
    const dt = prev ? min(0.05, (ms - prev) / 1000) : 0; prev = ms; now = ms / 1000;
    go(lift, clear());
    const busy = advance(dt); if (iris.v >= 1) under = sky;
    const n = floor(now * P.PER_SECOND), still = P.reduced();
    if (dirty || busy || (!still && n !== frame)) { frame = n; dirty = false; draw(still ? 1 : 1 + n / P.PER_SECOND); }
    raf = requestAnimationFrame(tick);
  }
  const wake = () => { if (!raf) { prev = 0; raf = requestAnimationFrame(tick); } };
  const track = () => story.offsetHeight - innerHeight;
  function follow() { const p = clamp(-story.getBoundingClientRect().top / (track() || 1)); to(min(BEATS.length - 1, floor(p * BEATS.length + 0.02))); }
  /** Buttons and taps on the picture move on by scrolling, so the page and the story never disagree. */
  function next() {
    if (beat >= BEATS.length - 1) { document.getElementById('soon').scrollIntoView({ behavior: P.reduced() ? 'auto' : 'smooth' }); return; }
    const top = story.getBoundingClientRect().top + scrollY; scrollTo({ top: top + track() * (beat + 1.4) / BEATS.length, behavior: P.reduced() ? 'auto' : 'smooth' });
  }

  story.classList.add('story--live'); mark(); measure();
  new ResizeObserver(() => { measure(); dirty = true; }).observe(cv);
  if (document.fonts) Promise.all([document.fonts.load('800 20px Bricolage'), document.fonts.load('600 14px Jakarta'), document.fonts.load('700 14px Jakarta')]).then(() => { measure(); dirty = true; });
  new IntersectionObserver((e) => { visible = e[e.length - 1].isIntersecting; if (visible) wake(); }).observe(cv);
  addEventListener('scroll', follow, { passive: true }); addEventListener('resize', follow);
  cv.addEventListener('click', next); story.querySelectorAll('[data-next]').forEach((b) => b.addEventListener('click', next));
  follow(); wake();
})();
