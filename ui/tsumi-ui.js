/*
 * The app's look for the web: the Tsumi pea and mood faces (a port of ui/Tsumi.kt's drawing code), the colours from
 * ui/theme/Theme.kt, and the rating words, verdict colours and concern labels the app uses. Shared by the extension
 * and the website (tools/export_web_db.py copies it to web/site/ui/).
 */
(function (root) {
  'use strict';

  const C = {
    forest: '#0F3B2A', forest2: '#17543C', ivory: '#F7F3E9', paper: '#FFFDF7', ink: '#1A231E', ink2: '#5B665F', line: '#E6E0D2',
    pea: '#B9DE84', peaDeep: '#5DAE4B', peaDark: '#2F7A3A', peaSoft: '#E3F2CC', butter: '#F6DE85', butterSoft: '#FBF0C6',
    blush: '#F5C3BA', blushSoft: '#FCE5E0', lilac: '#D8D3F4', lilacSoft: '#EEEBFC', sky: '#CFE5F4', tomato: '#E5553F',
    amber: '#E39A2D', amberSoft: '#FBE2B8', amberDeep: '#9A5B07',
  };

  // Listing dots: the exact colours the phone overlay draws (SpikeService).
  const DOT = { A: '#388E3C', B: '#F9A825', C: '#F57C00', D: '#F57C00', E: '#D32F2F', GREY: '#9E9E9E' };

  const INK = '#1A231E';
  const TONE = {
    Sleepy: ['#CFE5B0', '#A9CC85'], Happy: ['#B9DE84', '#8CC461'], Joy: ['#9FD46A', '#6DB54C'],
    Meh: ['#F6DE85', '#E9C25A'], Worried: ['#F5B3A6', '#E98C7B'],
  };
  const n = (x) => +x.toFixed(2);
  const stroke = (d, c, w) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${n(w)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const fill = (d, c, a = 1) => `<path d="${d}" fill="${c}"${a < 1 ? ` fill-opacity="${a}"` : ''}/>`;
  const oval = (cx, cy, rx, ry, c, a = 1) => `<ellipse cx="${n(cx)}" cy="${n(cy)}" rx="${n(rx)}" ry="${n(ry)}" fill="${c}"${a < 1 ? ` fill-opacity="${a}"` : ''}/>`;
  const dot = (cx, cy, r, c) => `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="${c}"/>`;

  function eyes(m, cx, cy, k) {
    const dx = 16 * k, r = 4.6 * k;
    if (m === 'Sleepy') return stroke(`M${n(cx - dx - 5 * k)} ${n(cy)} q${n(5 * k)} ${n(5 * k)} ${n(10 * k)} 0 M${n(cx + dx - 5 * k)} ${n(cy)} q${n(5 * k)} ${n(5 * k)} ${n(10 * k)} 0`, INK, 3.2 * k);
    if (m === 'Joy') return stroke(`M${n(cx - dx - 5 * k)} ${n(cy + 2 * k)} q${n(5 * k)} ${n(-7 * k)} ${n(10 * k)} 0 M${n(cx + dx - 5 * k)} ${n(cy + 2 * k)} q${n(5 * k)} ${n(-7 * k)} ${n(10 * k)} 0`, INK, 3.4 * k);
    let s = '';
    if (m === 'Worried') s += stroke(`M${n(cx - dx - 6 * k)} ${n(cy - 9 * k)} l${n(10 * k)} ${n(-4 * k)} M${n(cx + dx + 6 * k)} ${n(cy - 9 * k)} l${n(-10 * k)} ${n(-4 * k)}`, INK, 3 * k);
    return s + dot(cx - dx, cy, r, INK) + dot(cx + dx, cy, r, INK);
  }
  function mouth(m, cx, cy, s) {
    const k = s / 100;
    switch (m) {
      case 'Sleepy': return oval(cx, cy + 4 * k, 4 * k, 5 * k, INK);
      case 'Joy': return fill(`M${n(cx - 12 * k)} ${n(cy)} Q${n(cx)} ${n(cy + 20 * k)} ${n(cx + 12 * k)} ${n(cy)} Z`, INK);
      case 'Meh': return stroke(`M${n(cx - 8 * k)} ${n(cy + 4 * k)} H${n(cx + 8 * k)}`, INK, 3.4 * k);
      case 'Worried': return stroke(`M${n(cx - 9 * k)} ${n(cy + 8 * k)} Q${n(cx)} ${n(cy - 2 * k)} ${n(cx + 9 * k)} ${n(cy + 8 * k)}`, INK, 3.4 * k);
      default: return stroke(`M${n(cx - 10 * k)} ${n(cy)} Q${n(cx)} ${n(cy + 12 * k)} ${n(cx + 10 * k)} ${n(cy)}`, INK, 3.6 * k);
    }
  }

  /** The full pea mascot (the app's TsumiPea), as an SVG string. */
  function pea(mood = 'Happy', { size = 64, wave = false, label = true } = {}) {
    const [b, sh] = TONE[mood] || TONE.Happy;
    const ly = wave ? 14 : 16;
    let s = '';
    if (wave) s += stroke('M22 112 q-14 -18 -6 -38', sh, 11) + stroke('M178 116 q14 -8 12 -26', sh, 11);
    s += stroke(`M100 ${ly + 30} C100 ${ly + 14} 104 ${ly + 4} 112 ${ly}`, '#2F7A3A', 6);
    s += fill(`M110 ${ly + 2} C128 ${ly - 14} 152 ${ly - 6} 156 ${ly + 6} C140 ${ly + 20} 120 ${ly + 18} 110 ${ly + 2}Z`, '#5DAE4B');
    s += fill(`M102 ${ly + 12} C88 ${ly - 4} 66 ${ly} 62 ${ly + 10} C74 ${ly + 22} 92 ${ly + 22} 102 ${ly + 12}Z`, '#6DB54C');
    s += oval(100, 186, 52, 7, '#0F3B2A', 0.12);
    s += fill('M100 42C150 42 182 74 182 116C182 158 148 182 100 182C52 182 18 158 18 116C18 74 50 42 100 42Z', b);
    s += fill('M44 150C60 172 92 178 120 174C82 170 56 160 44 150Z', sh, 0.55);
    s += oval(58, 130, 12, 8, '#E5553F', 0.22) + oval(142, 130, 12, 8, '#E5553F', 0.22);
    // Eyes and mouth are groups so the page can animate them: eyes follow the pointer and blink (website, extension).
    s += `<g class="ts-eyes">${eyes(mood, 100, 112, 1)}</g><g class="ts-mouth">${mouth(mood, 100, 130, 100)}</g>`;
    const a11y = label ? `role="img" aria-label="Tsumi looks ${mood.toLowerCase()}"` : 'aria-hidden="true"';
    return `<svg class="ts-pea" data-mood="${mood}" viewBox="0 0 200 200" width="${size}" height="${size}" ${a11y}>${s}</svg>`;
  }

  /** The small round mood face (the app's TsumiFace). */
  function face(mood = 'Happy', size = 24) {
    const [b, sh] = TONE[mood] || TONE.Happy;
    const s = fill('M50 4C78 4 96 22 96 50C96 78 78 96 50 96C22 96 4 78 4 50C4 22 22 4 50 4Z', b)
      + oval(22, 60, 10, 8, sh, 0.7) + oval(78, 60, 10, 8, sh, 0.7)
      + `<g class="ts-eyes">${eyes(mood === 'Joy' ? 'Happy' : mood, 50, 46, 1.1)}</g>` + mouth(mood, 50, 60, 110);
    return `<svg class="ts-face" viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true">${s}</svg>`;
  }

  /**
   * How the app presents a grade: the words from onboarding ("Good choice", "Worth a check", "Take a closer look"),
   * the pea's mood and the verdict card's colours. Headers use the soft tints so the pea (same hue) stays visible.
   */
  function tier(grade, score) {
    if (grade === 'A' || grade === 'B') return { key: 'good', word: 'Good choice', mood: grade === 'A' && (score == null || score >= 80) ? 'Joy' : 'Happy',
      head: C.peaSoft, soft: C.peaSoft, chipFg: C.peaDark, num: C.peaDark };
    if (grade === 'C' || grade === 'D') return { key: 'check', word: 'Worth a check', mood: 'Meh', head: C.butterSoft, soft: C.amberSoft, chipFg: C.amberDeep, num: C.amberDeep };
    if (grade === 'E') return { key: 'closer', word: 'Take a closer look', mood: 'Worried', head: C.blushSoft, soft: C.blushSoft, chipFg: C.tomato, num: C.tomato };
    return { key: 'none', word: 'Not rated yet', mood: 'Sleepy', head: C.paper, soft: C.ivory, chipFg: C.ink2, num: C.ink2 };
  }

  /** Plain words for an alert, as the app's order history names them (Dashboard.reason). */
  function reason(id) {
    if (!id) return 'Worth a check';
    if (id.startsWith('sugar') || id === 'added_sugar') return 'High sugar';
    if (id.startsWith('sodium') || id === 'salt') return 'High salt';
    if (id.startsWith('sat')) return 'High saturated fat';
    if (id.startsWith('trans') || id === 'hydrogenated_fat') return 'Trans fat';
    if (id === 'palm_oil') return 'Palm oil';
    if (id.includes('sweetener')) return 'Sweeteners';
    if (id === 'additives') return 'Additives';
    if (id === 'maida' || id === 'refined_flour') return 'Refined flour';
    if (id === 'caffeine') return 'Caffeine';
    if (id === 'data_quality' || id === 'data_gap') return 'Label may be incomplete';
    return id.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  }

  /** Concern row colours: red for warnings and highs, amber for notes (the app's Concern.Red / amber). */
  const concern = (level) => level >= 2 ? { bg: C.blushSoft, fg: C.tomato } : level === 1 ? { bg: C.amberSoft, fg: C.amberDeep } : { bg: C.ivory, fg: C.ink2 };

  const api = { C, DOT, pea, face, tier, reason, concern };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.TsumiUI = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
