/*
 * The app's hand-cut look for the website, on canvas. A port of the Android code, with the same numbers:
 *   ui/CutPaper.kt  rough edges, flecks, ticks, streaks, iris     ui/Grain.kt    stippled shading
 *   ui/PeaRig.kt    Tsumi and Chip, hops, blinks, talking         ui/Tsumi.kt    the small mood faces
 *   ui/screens/WelcomeStory.kt  the pod, the pack and the shelf (story.js puts them on the page)
 * One dp in the app is one CSS pixel here.
 */
(function (root) {
  'use strict';

  const C = {
    forest: '#0F3B2A', ivory: '#F7F3E9', paper: '#FFFDF7', ink: '#1A231E', ink2: '#5B665F', line: '#E6E0D2',
    pea: '#B9DE84', peaDeep: '#5DAE4B', peaDark: '#2F7A3A', butter: '#F6DE85', blush: '#F5C3BA', lilac: '#D8D3F4',
    sky: '#CFE5F4', tomato: '#E5553F', amber: '#E39A2D',
  };
  const TONE = {
    Sleepy: ['#CFE5B0', '#A9CC85'], Happy: ['#B9DE84', '#8CC461'], Joy: ['#9FD46A', '#6DB54C'],
    Meh: ['#F6DE85', '#E9C25A'], Worried: ['#F5B3A6', '#E98C7B'],
  };
  const PER_SECOND = 12; // drawings per second: characters are held for a frame, like hand-drawn animation
  const { PI, sin, cos, floor, abs, min, max, hypot } = Math;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (v, a = 0, b = 1) => min(b, max(a, v));

  /* ---------- colour ---------- */
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join(''); };

  /* ---------- noise ---------- */
  const N = 64, TABLE = new Float32Array(N * N);
  { let s = 7; for (let i = 0; i < N * N; i++) { s = (s * 16807) % 2147483647; TABLE[i] = s / 2147483647; } }
  function noise(x, y) {
    const i = floor(x), j = floor(y); let f = x - i, g = y - j;
    f = f * f * (3 - 2 * f); g = g * g * (3 - 2 * g);
    const a = i & 63, b = (i + 1) & 63, c = (j & 63) * N, d = ((j + 1) & 63) * N;
    const top = TABLE[c + a] + (TABLE[c + b] - TABLE[c + a]) * f, low = TABLE[d + a] + (TABLE[d + b] - TABLE[d + a]) * f;
    return top + (low - top) * g;
  }
  const rand = (i, salt) => { const x = sin(i * 12.9898 + salt * 78.233) * 43758.547; return x - floor(x); };

  /* ---------- outlines, as lists of points ---------- */
  const flat = new Map();
  /** An SVG path as one list of points per subpath, sampled once. */
  function svg(d) {
    let out = flat.get(d);
    if (!out) {
      out = d.split(/(?=M)/).filter((s) => s.trim()).map((part) => {
        const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', part);
        const len = p.getTotalLength(), n = max(8, Math.ceil(len / 2.2)), pts = [];
        for (let i = 0; i < n; i++) { const q = p.getPointAtLength(len * i / n); pts.push(q.x, q.y); }
        return pts;
      });
      flat.set(d, out);
    }
    return out;
  }
  function ellipse(cx, cy, rx, ry, from = 0, sweep = 360, step = 2.4) {
    const n = max(10, Math.ceil(max(rx, ry) * 2 * PI * abs(sweep) / 360 / step)), pts = [], end = abs(sweep) >= 360 ? n - 1 : n;
    for (let i = 0; i <= end; i++) { const a = (from + sweep * i / n) * PI / 180; pts.push(cx + rx * cos(a), cy + ry * sin(a)); }
    return pts;
  }
  function box(x, y, w, h, r = 0, step = 3) {
    r = min(r, w / 2, h / 2); const pts = [];
    const side = (x0, y0, x1, y1) => { const n = max(1, Math.ceil(hypot(x1 - x0, y1 - y0) / step)); for (let i = 0; i < n; i++) pts.push(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n); };
    const corner = (cx, cy, a) => { if (r > 0) for (let i = 0; i < 5; i++) { const t = (a + 18 * i) * PI / 180; pts.push(cx + r * cos(t), cy + r * sin(t)); } };
    side(x + r, y, x + w - r, y); corner(x + w - r, y + r, -90);
    side(x + w, y + r, x + w, y + h - r); corner(x + w - r, y + h - r, 0);
    side(x + w - r, y + h, x + r, y + h); corner(x + r, y + h - r, 90);
    side(x, y + h - r, x, y + r); corner(x + r, y + r, 180);
    return pts;
  }

  /* ---------- stipple: dots crowd at the shaded edge and thin out across the shape ---------- */
  const tiles = new Map(), REACH = [16, 32, 64, 128], PX = 3, WIDE = 96;
  function tile(reach, color) {
    const key = reach + color; let t = tiles.get(key);
    if (t) return t;
    t = document.createElement('canvas'); t.width = WIDE * PX; t.height = reach * 1.5 * PX;
    const g = t.getContext('2d'); g.fillStyle = color;
    let s = reach * 977 + 1; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < WIDE * reach * 1.5; i++) {
      const x = r() * t.width, y = r() * t.height, far = clamp((y / PX - reach / 2) / reach);
      if (r() > 0.55 * Math.pow(1 - far, 2.3)) continue;
      const dot = (0.38 + 0.5 * r()) * PX;
      for (const dx of x < dot ? [0, t.width] : x > t.width - dot ? [0, -t.width] : [0]) { g.beginPath(); g.arc(x + dx, y, dot, 0, 7); g.fill(); }
    }
    tiles.set(key, t); return t;
  }

  /* ---------- the pen: draws on a 2D context, cutting every edge by hand ---------- */
  class Pen {
    constructor(ctx) { this.c = ctx; this.dpr = 1; this.boil = 0; this.strength = 1; }
    begin(dpr, t, strength = 1) { this.dpr = dpr; this.boil = floor(t * 4) % 5; this.strength = strength; this.c.setTransform(dpr, 0, 0, dpr, 0, 0); }
    with(fn) { this.c.save(); fn(this.c); this.c.restore(); }

    /** Traces points as a rough outline, in device pixels, whatever the current scale and turn. */
    trace(lists, closed) {
      const c = this.c, m = c.getTransform(), k = this.dpr * this.strength, u = this.dpr, b = this.boil * 19 + 40;
      c.setTransform(1, 0, 0, 1, 0, 0); c.beginPath();
      for (const p of lists) {
        for (let i = 0; i < p.length; i += 2) {
          const x = m.a * p[i] + m.c * p[i + 1] + m.e, y = m.b * p[i] + m.d * p[i + 1] + m.f, q = x / u + 400, r = y / u + 400;
          const dx = (noise(q / 13, r / 13) - 0.5) * 4 + (noise(q / 1.5 + 11, r / 1.5 + 11) - 0.5) * 2.2 + (noise(q / 8 + b, r / 8 + b) - 0.5) * 1.5;
          const dy = (noise(q / 13 + 57, r / 13 + 57) - 0.5) * 4 + (noise(q / 1.5 + 91, r / 1.5 + 91) - 0.5) * 2.2 + (noise(q / 8 + b + 33, r / 8 + b + 33) - 0.5) * 1.5;
          if (i) c.lineTo(x + dx * k, y + dy * k); else c.moveTo(x + dx * k, y + dy * k);
        }
        if (closed) c.closePath();
      }
      return m;
    }
    fill(pts, color) { const l = typeof pts === 'string' ? svg(pts) : [pts]; const m = this.trace(l, true); this.c.fillStyle = color; this.c.fill(); this.c.setTransform(m); }
    stroke(pts, color, w) {
      const m = this.trace([pts], false), c = this.c;
      c.strokeStyle = color; c.lineWidth = w * hypot(m.a, m.b); c.lineCap = c.lineJoin = 'round'; c.stroke(); c.setTransform(m);
    }
    oval(x, y, w, h, color) { this.fill(ellipse(x + w / 2, y + h / 2, w / 2, h / 2), color); }
    circle(x, y, r, color) { this.fill(ellipse(x, y, r, r), color); }
    rect(x, y, w, h, color, r = 0) { this.fill(box(x, y, w, h, r), color); }
    line(x0, y0, x1, y1, color, w) { const n = max(1, Math.ceil(hypot(x1 - x0, y1 - y0) / 4)), p = []; for (let i = 0; i <= n; i++) p.push(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n); this.stroke(p, color, w); }
    /** Arc in the box x, y, w, h. [solid] closes it into a half-moon. */
    arc(x, y, w, h, from, sweep, color, width, solid) { const p = ellipse(x + w / 2, y + h / 2, w / 2, h / 2, from, sweep, 1.6); if (solid) this.fill(p, color); else this.stroke(p, color, width); }
    /** Dots thickest at x0,y0 and gone by x1,y1. */
    grain(pts, color, x0, y0, x1, y1, dot = 1) {
      const d = hypot(x1 - x0, y1 - y0), reach = REACH.reduce((a, b) => abs(Math.log(d / dot / b)) < abs(Math.log(d / dot / a)) ? b : a);
      const pat = this.c.createPattern(tile(reach, color), 'repeat-x'), k = d / (reach * PX), a = Math.atan2(y1 - y0, x1 - x0) * 180 / PI - 90;
      const m = this.trace(typeof pts === 'string' ? svg(pts) : [pts], true);
      pat.setTransform(DOMMatrix.fromMatrix(m).translate(x0, y0).rotate(a).scale(k).translate(0, -reach * PX / 2));
      this.c.fillStyle = pat; this.c.fill(); this.c.setTransform(m);
    }

    /** Dashes and dots of colour in the air, one per [gap] square. A few of them jump now and then. */
    flecks(x, y, w, h, gap, t, colors, fill = 0.7, size = 1, clear = null) {
      const cols = floor(w / gap), rows = floor(h / gap), c = this.c; c.lineCap = 'round';
      for (let i = 0; i < cols * rows; i++) {
        if (rand(i, 1) > fill) continue;
        const hop = rand(i, 2) > 0.8 ? floor(t * 1.5 + rand(i, 3) * 5) : 0;
        const px = x + (i % cols + 0.15 + 0.7 * rand(i, 4 + hop)) * gap, py = y + (floor(i / cols) + 0.15 + 0.7 * rand(i, 5 + hop)) * gap;
        if (clear && px > clear[0] && px < clear[2] && py > clear[1] && py < clear[3]) continue; // keeps text readable
        const len = (rand(i, 6) < 0.4 ? 0.5 : 3 + 5 * rand(i, 7)) * size / 2, a = rand(i, 8) * PI;
        c.strokeStyle = colors[min(colors.length - 1, floor(rand(i, 9) * colors.length))]; c.lineWidth = (2.4 + 1.6 * rand(i, 10)) * size;
        c.beginPath(); c.moveTo(px - cos(a) * len, py - sin(a) * len); c.lineTo(px + cos(a) * len, py + sin(a) * len); c.stroke();
      }
    }
    /** Two broken rings around the thing to look at. */
    ticks(x, y, rx, ry, t, a, b, width = 4) {
      const turn = floor(t * 3) * 7;
      for (let ring = 0; ring < 2; ring++) { const k = 1 + ring * 0.13;
        for (let i = 0; i < 9; i++) this.arc(x - rx * k, y - ry * k, rx * 2 * k, ry * 2 * k, i * 40 + ring * 21 + turn * (ring ? -1 : 1), 11 + 12 * rand(i, ring), ring ? b : a, width); }
    }
    /** Tapered streaks thrown out; [p] runs 0 to 1 and leaves nothing behind. */
    streaks(x, y, reach, p, colors, n = 22) {
      if (p <= 0 || p >= 1) return;
      const c = this.c;
      for (let i = 0; i < n; i++) {
        const a = (i + rand(i, 1) * 0.8) / n * 2 * PI, dx = cos(a), dy = sin(a), far = reach * (0.55 + 0.45 * rand(i, 2)) * (1 - (1 - p) * (1 - p));
        const tail = far * (0.35 + 0.65 * p), w = (3 + 5 * rand(i, 3)) * (1 - p * 0.6) * reach / 260, hx = x + dx * far, hy = y + dy * far;
        c.fillStyle = colors[i % colors.length];
        c.beginPath(); c.moveTo(x + dx * tail, y + dy * tail); c.lineTo(hx - dy * w, hy + dx * w); c.lineTo(hx + dy * w, hy - dx * w); c.fill();
        c.beginPath(); c.arc(hx, hy, w, 0, 7); c.fill();
      }
    }
  }

  /* ---------- the two peas, on a 200 x 200 board ---------- */
  const LOOK = {
    Tsumi: { base: '#9FD46A', light: '#C9EBA3', shade: '#6DB54C', faceY: 112,
      body: 'M100 42C150 42 182 74 182 116C182 158 148 182 100 182C52 182 18 158 18 116C18 74 50 42 100 42Z',
      dark: 'M34 146C54 172 92 180 126 172C156 165 177 144 181 112C186 160 150 182 100 182C68 182 44 168 34 146Z' },
    Chip: { base: '#F0D77E', light: '#FBEFB8', shade: '#D9B550', faceY: 126,
      body: 'M100 70C158 70 194 96 194 130C194 164 154 183 100 183C46 183 6 164 6 130C6 96 42 70 100 70Z',
      dark: 'M22 154C46 174 92 181 130 174C166 167 190 150 193 126C198 162 156 183 100 183C62 183 34 172 22 154Z' },
  };

  /** Draws a pea with its feet at x, y. Pose: mood, lift, squash, lean, gaze [x, y], blink, talk, armL, armR. */
  function drawPea(pen, who, pose, x, y, size, tone) {
    const own = LOOK[who], look = tone ? { ...own, base: tone[0], shade: tone[1], light: mix(tone[0], '#FFFFFF', 0.5) } : own;
    const { mood = 'Happy', lift = 0, squash = 0, lean = 0, gaze = [0, 0], blink = 0, talk = 0, armL = 0, armR = 0 } = pose;
    const s = size / 200, air = clamp(lift, 0, 1.2), sw = size * 0.36 * (1 - air * 0.45) * (1 + squash * 0.2);
    pen.oval(x - sw + size * 0.05, y - size * 0.04, sw * 2, size * 0.075, C.forest); // one hard shadow, no blur
    pen.with((c) => {
      c.translate(x, y - lift * size * 0.5); c.rotate(lean * PI / 180);
      c.scale(s * (1 + squash * 0.16), s * (1 - squash * 0.16)); c.translate(-100, -188);
      const toe = air * 5;
      pen.oval(62, 174 + toe, 30, 15, look.shade); pen.oval(108, 174 + toe, 30, 15, look.shade);
      for (const [side, raise] of [[-1, armL], [1, armR]]) {
        const a = (58 - 128 * raise) * PI / 180, rx = 100 + side * 78, ry = look.faceY + 14, hx = rx + side * 38 * max(0.25, cos(a)), hy = ry + 38 * sin(a), p = [];
        for (let i = 0; i <= 10; i++) { const q = i / 10, o = 1 - q; p.push(o * o * rx + 2 * o * q * (rx + side * 22) + q * q * hx, o * o * ry + 2 * o * q * (ry + 6) + q * q * hy); }
        pen.stroke(p, look.shade, 13);
      }
      if (who === 'Tsumi') {
        pen.line(100, 46, 108, 18, C.peaDark, 7);
        pen.fill('M110 16C128 0 152 8 156 20C140 34 120 32 110 16Z', '#5DAE4B'); pen.fill('M102 26C88 10 66 14 62 24C74 36 92 36 102 26Z', '#7CC257');
      } else { pen.line(100, 74, 95, 52, C.peaDark, 7); pen.fill('M96 54C74 44 52 54 50 72C70 78 90 72 96 54Z', '#5DAE4B'); }
      pen.fill(look.body, look.base); pen.fill(look.dark, look.shade);
      const mid = look.faceY;
      pen.grain(look.body, look.shade, 176, mid + 52, 116, mid - 6, 1.7);
      pen.grain(look.dark, mix(look.shade, who === 'Tsumi' && !tone ? C.forest : '#4A1F12', 0.28), 150, 186, 112, mid + 26, 1.7);
      pen.grain(look.body, look.light, 34, mid - 58, 78, mid - 10, 1.7);
      const top = mid - 34;
      pen.line(40, top + 14, 58, top - 6, look.light, 11); pen.line(70, top - 14, 76, top - 17, look.light, 9);
      for (const [dx, dy] of [[150, -14], [162, 4], [143, -30], [126, 46], [82, 50], [158, 26]]) pen.line(dx, mid + dy, dx + 6, mid + dy + 5, look.shade, 4.5);
      face(pen, look, mood, gaze, blink, talk);
    });
  }

  function face(pen, look, mood, gaze, blink, talk) {
    // Eyes and mouth are small: a lighter cut keeps the expression readable.
    const was = pen.strength; pen.strength = was * 0.45;
    const cx = 100 + gaze[0] * 10, y = look.faceY + gaze[1] * 7, ink = C.ink, cheek = mood === 'Joy' ? C.tomato : '#E98C6B';
    pen.line(cx - 52, y + 21, cx - 40, y + 18, cheek, 11); pen.line(cx + 40, y + 18, cx + 52, y + 21, cheek, 11);
    for (const side of [-1, 1]) {
      const ex = cx + side * 24;
      if (mood === 'Joy' && talk < 0.05) pen.arc(ex - 10, y - 7, 20, 18, 200, 140, ink, 5);
      else if (mood === 'Sleepy' || blink > 0.8) pen.arc(ex - 9, y - 9, 18, 14, 20, 140, ink, 5);
      else {
        const r = mood === 'Worried' ? 10.5 : 9, h = r * (1 - blink);
        pen.oval(ex - r, y - h * 1.15, r * 2, h * 2.3, ink); pen.circle(ex + 3, y - 4, 3 * (1 - blink), '#FFFFFF');
        if (mood === 'Meh') { pen.rect(ex - r - 1, y - r * 1.3, r * 2 + 2, r * 1.05, look.base); pen.line(ex - r, y - 2.5, ex + r, y - 2.5, ink, 4); }
      }
      if (mood === 'Worried') pen.line(ex + side * 11, y - 17, ex - side * 5, y - 24, ink, 5);
    }
    const my = y + 20;
    if (talk > 0.05) { const h = 6 + 15 * talk; pen.oval(cx - 10, my - 3, 20, h, ink); pen.oval(cx - 6, my - 3 + h * 0.55, 12, h * 0.35, '#E98C7B'); }
    else if (mood === 'Joy') pen.arc(cx - 15, my - 13, 30, 30, 0, 180, ink, 0, true);
    else if (mood === 'Happy') pen.arc(cx - 13, my - 13, 26, 20, 20, 140, ink, 5);
    else if (mood === 'Meh') pen.line(cx - 9, my + 3, cx + 9, my, ink, 5);
    else if (mood === 'Worried') pen.arc(cx - 11, my, 22, 16, 200, 140, ink, 5);
    else pen.oval(cx - 5, my - 2, 10, 11, ink);
    pen.strength = was;
  }

  /* ---------- driving a pose ---------- */
  const blinkAt = (t, offset = 0) => { const c = (t + offset) % 3.9; return c < 0.16 ? sin(PI * c / 0.16) : 0; };
  /** Lift and squash over one hop: crouch, leave the ground stretched, land wide, settle. */
  function hopAt(p) {
    if (p <= 0 || p >= 1) return [0, 0];
    if (p < 0.2) return [0, p / 0.2];
    if (p < 0.7) { const q = (p - 0.2) / 0.5; return [4 * q * (1 - q) * 0.62, -0.75 * (1 - abs(2 * q - 1))]; }
    const r = (p - 0.7) / 0.3; return [0, (1 - r) * cos(r * 6)];
  }
  const HOP = 0.66; // seconds, in eight drawings
  const hopPhase = (since) => since < 0 || since >= HOP ? 0 : floor(since / HOP * 8) / 8;
  /** Mouth movement while a line is being said, then closed. */
  const talkAt = (line, dt) => !line || reduced() || dt < 0 || dt > 0.3 + line.length * 0.036 ? 0 : abs(sin(dt * 13)) * 0.75 + 0.12;

  /* ---------- the small round mood face (TsumiFace), as SVG ---------- */
  let round = '';
  for (let i = 0; i < 26; i++) { const a = i * PI / 13, r = 44.5 + [1.2, -0.9, 0.5, -1.4, 1.5, 0.1, -1.1][i % 7]; round += `${i ? 'L' : 'M'}${(48 + r * cos(a)).toFixed(1)} ${(47.5 + r * sin(a)).toFixed(1)}`; }
  round += 'Z';
  function moodFace(mood = 'Happy', size = 24) {
    const [b, sh] = TONE[mood] || TONE.Happy, st = (d, c, w) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
    const eyes = mood === 'Sleepy' ? st('M26.9 46q5.5 5.5 11 0M62.1 46q5.5 5.5 11 0', C.ink, 3.5)
      : (mood === 'Worried' ? st('M25.8 36.1l11 -4.4M74.2 36.1l-11 -4.4', C.ink, 3.3) : '') + `<circle cx="32.4" cy="46" r="5.1" fill="${C.ink}"/><circle cx="67.6" cy="46" r="5.1" fill="${C.ink}"/>`;
    const mouth = { Sleepy: `<ellipse cx="50" cy="64.4" rx="4.4" ry="5.5" fill="${C.ink}"/>`, Joy: `<path d="M36.8 60Q50 82 63.2 60Z" fill="${C.ink}"/>`,
      Meh: st('M41.2 64.4H58.8', C.ink, 3.7), Worried: st('M40.1 68.8Q50 57.8 59.9 68.8', C.ink, 3.7), Happy: st('M39 60Q50 73.2 61 60', C.ink, 4) }[mood];
    return `<svg class="ts-face" viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true"><path d="${round}" transform="translate(4 5)" fill="${C.forest}"/><path d="${round}" fill="${b}"/>${st('M15 63l11 -3M74 60l11 3', sh, 9)}${eyes}${mouth}</svg>`;
  }

  /* ---------- live peas on the page: <span data-pea="Joy" data-size="200" data-wave data-who="Chip"> ---------- */
  const live = new Set(); let pointer = null;
  const seen = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((es) => { for (const e of es) { const p = e.target.peaState; if (p) { p.visible = e.isIntersecting; p.dirty = true; } } wake(); });

  function mount(scope = document) {
    for (const p of live) if (!p.el.isConnected) { live.delete(p); seen?.unobserve(p.el); }
    scope.querySelectorAll('[data-pea]').forEach((el) => {
      if (el.peaState) return;
      const cv = document.createElement('canvas'); cv.setAttribute('aria-hidden', 'true'); el.replaceChildren(cv);
      if (el.classList.contains('pea-slot')) el.style.width = (el.dataset.size || 64) + 'px';
      const p = { el, cv, pen: new Pen(cv.getContext('2d')), visible: !seen, dirty: true, hop: -9, born: performance.now() / 1000, px: 0 };
      el.peaState = p; live.add(p); seen?.observe(el);
    });
    wake();
  }
  function drawLive(p, now) {
    const { el, cv, pen } = p, w = el.clientWidth || +el.dataset.size || 64, dpr = min(2, devicePixelRatio || 1), px = Math.round(w * dpr);
    if (cv.width !== px) { cv.width = cv.height = px; cv.style.width = cv.style.height = w + 'px'; }
    const mood = el.dataset.pea, who = el.dataset.who || 'Tsumi', still = reduced(), t = still ? 1 : 1 + floor((now - p.born) * PER_SECOND) / PER_SECOND;
    pen.begin(dpr, t, 0.7 * clamp(w / 130, 0.25, 1)); pen.c.clearRect(0, 0, w, w);
    const [lift, squash] = hopAt(hopPhase(now - p.hop));
    let gaze = [0, 0];
    if (pointer && !still && w >= 90) { const r = el.getBoundingClientRect(), dx = pointer[0] - r.left - w / 2, dy = pointer[1] - r.top - w * 0.56, d = hypot(dx, dy) || 1, k = min(1, d / 300); gaze = [dx / d * k, dy / d * k]; }
    const up = el.hasAttribute('data-wave') ? 0.8 + 0.18 * sin(t * 5) * (t % 7 < 2.5 && !still ? 1 : 0) : lift;
    drawPea(pen, who, { mood, lift: lift * 0.5, squash, blink: mood === 'Sleepy' || still ? 0 : blinkAt(t, p.born % 3), gaze, armL: lift, armR: up }, w / 2, w * 0.96, w * 0.82, who === 'Tsumi' ? TONE[mood] : null);
    p.dirty = false;
  }
  let raf = 0, last = -1;
  function loop() {
    raf = 0; const now = performance.now() / 1000, frame = floor(now * PER_SECOND), tick = frame !== last; last = frame;
    let going = false;
    for (const p of live) {
      if (!p.visible) continue;
      const lively = !reduced() && (p.el.clientWidth >= 90 || now - p.hop < HOP + 0.2);
      if (p.dirty || (tick && lively)) drawLive(p, now);
      going = going || lively;
    }
    if (going) wake();
  }
  function wake() { if (!raf) raf = requestAnimationFrame(loop); }
  const hop = (el) => { const p = el.peaState; if (p && !reduced()) { p.hop = performance.now() / 1000; p.dirty = true; wake(); } };
  const mood = (el, m) => { if (el.dataset.pea !== m) { el.dataset.pea = m; if (el.peaState) el.peaState.dirty = true; hop(el); wake(); } };
  addEventListener('pointermove', (e) => { pointer = [e.clientX, e.clientY]; }, { passive: true });
  addEventListener('resize', () => { for (const p of live) p.dirty = true; wake(); });

  root.TsumiPaper = { C, TONE, PER_SECOND, HOP, Pen, drawPea, blinkAt, hopAt, hopPhase, talkAt, face: moodFace, mount, hop, mood, mix, rand, clamp, reduced, ellipse, box, svg };
})(window);
