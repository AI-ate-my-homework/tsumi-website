/* Website: draws the Tsumi peas and runs the demo with the same engine, product list and look as the app. */
(function () {
  'use strict';
  const U = window.TsumiUI;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---- peas and faces: <span data-pea="Joy" data-size="340" data-wave> ----
  function draw(root) {
    root.querySelectorAll('[data-pea]').forEach((el) => {
      el.innerHTML = U.pea(el.dataset.pea, { size: +el.dataset.size || 64, wave: el.hasAttribute('data-wave'), label: false });
    });
  }
  draw(document);

  // ---- the peas' eyes follow the pointer ----
  let raf = 0;
  addEventListener('pointermove', (e) => {
    if (still() || raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      for (const svg of document.querySelectorAll('.pea svg')) {
        const r = svg.getBoundingClientRect();
        if (!r.width || r.bottom < 0 || r.top > innerHeight) continue;
        const eyes = svg.querySelector('.ts-eyes'); if (!eyes) continue;
        const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height * 0.56);
        const d = Math.hypot(dx, dy) || 1, k = Math.min(1, d / 400);
        eyes.style.translate = `${(dx / d) * 6 * k}px ${(dy / d) * 4 * k}px`;
      }
    });
  }, { passive: true });

  // ---- tap a pea and it hops ----
  document.addEventListener('click', (e) => {
    const p = e.target.closest('.pea, .wordmark .pea-slot');
    if (!p || still()) return;
    p.classList.remove('hop'); void p.offsetWidth; p.classList.add('hop');
  });
  document.addEventListener('animationend', (e) => { if (e.animationName === 'hop') e.target.closest('.hop')?.classList.remove('hop'); });

  // ---- tabs: the dark pill slides to the selected one ----
  const tabs = [$('tab-search'), $('tab-paste')];
  const ind = document.querySelector('.seg__ind');
  function place() {
    const t = tabs.find((x) => x.getAttribute('aria-selected') === 'true');
    ind.style.width = t.offsetWidth + 'px';
    ind.style.transform = `translateX(${t.offsetLeft}px)`;
  }
  function select(tab) {
    tabs.forEach((t) => {
      const on = t === tab;
      t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1;
      $(t.getAttribute('aria-controls')).hidden = !on;
    });
    place();
  }
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => select(t));
    t.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
      select(next); next.focus();
    });
  });
  place();
  addEventListener('resize', place);
  if (document.fonts) document.fonts.ready.then(place);

  // ---- data ----
  let engine = null; let products = null;
  const text = (f) => fetch('data/' + f).then((r) => { if (!r.ok) throw new Error(f); return r.text(); });
  const ready = Promise.all([text('rules.json'), text('ingredients.json')]).then(([r, d]) => { engine = TsumiEngine.create(r, d); });
  const productsReady = text('products.json').then((j) => {
    const data = JSON.parse(j); const c = Object.fromEntries(data.cols.map((k, i) => [k, i]));
    const seen = new Set(); products = [];
    for (const db of data.dbs) for (const r of db.rows) {
      const title = [r[c.brand], r[c.name]].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
      const key = title.toLowerCase();
      if (!title || seen.has(key)) continue;
      seen.add(key);
      products.push({
        title, words: ((r[c.name_norm] || '') + ' ' + (r[c.brand_norm] || '')).split(' ').filter(Boolean), source: r[c.source], ingredients: r[c.ingredients],
        n: TsumiMatch.nutrients({ clean: !r[c.quality], source: r[c.source], sugarG: r[c.sugar_g], satFatG: r[c.sat_fat_g], sodiumMg: r[c.sodium_mg],
          transFatG: r[c.trans_fat_g], energyKcal: r[c.energy_kcal], fibreG: r[c.fibre_g], proteinG: r[c.protein_g], fatG: r[c.fat_g],
          carbsG: r[c.carbs_g], servingG: r[c.serving_g] }),
      });
    }
    $('q-hint').textContent = `${products.length.toLocaleString('en-IN')} products. Type two letters or more.`;
  }).catch(() => { $('q-hint').textContent = 'The product list could not load. Paste a label instead.'; });

  // ---- search ----
  function search(q) {
    const qs = TsumiMatch.norm(q).split(' ').filter(Boolean);
    if (!qs.length) return [];
    const hits = [];
    for (const p of products) {
      if (qs.every((w) => p.words.some((x) => x.startsWith(w)))) {
        const exact = qs.filter((w) => p.words.includes(w)).length;
        const facts = (p.ingredients ? 2 : 0) + (p.n ? 1 : 0);
        hits.push([exact * 10 + facts * 3 - p.words.length * 0.2, p]);
      }
    }
    return hits.sort((a, b) => b[0] - a[0]).slice(0, 8).map((h) => h[1]);
  }
  const grade = (p) => engine.assess({ ingredients: p.ingredients, nutrients: p.n, title: p.title });
  const sourceName = (p) => p.source === 'off' ? 'Open Food Facts' : 'the Tsumi list';

  let t = null;
  $('q').addEventListener('input', (e) => {
    clearTimeout(t);
    t = setTimeout(async () => {
      await Promise.all([ready, productsReady]);
      const q = e.target.value.trim(); const ul = $('results');
      if (q.length < 2 || !products) { ul.innerHTML = ''; return; }
      const found = search(q);
      if (!found.length) { ul.innerHTML = '<li class="hint">No product with those words. Try fewer words, or paste the label.</li>'; return; }
      ul.innerHTML = found.map((p, i) => {
        const a = grade(p); const tr = U.tier(a.grade, a.score && a.score.score);
        return `<li style="--i:${i}"><button type="button" data-i="${i}">${U.face(tr.mood, 36)}
          <span class="nm"><strong>${esc(p.title)}</strong><span>${esc(tr.word)}, from ${sourceName(p)}</span></span></button></li>`;
      }).join('');
      ul.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
        const p = found[+b.dataset.i];
        show(p.title, grade(p), p.source === 'off' ? 'Data from Open Food Facts (ODbL 1.0).' : 'Data from the Tsumi product list.');
      }));
    }, 150);
  });

  // ---- paste a label ----
  const num = (id) => { const v = $(id).value.trim(); return v === '' ? null : Number(v); };
  $('p-go').addEventListener('click', async () => {
    await ready;
    const n = { sugarG: num('p-sugar'), satFatG: num('p-sat'), sodiumMg: num('p-sodium'), transFatG: num('p-trans'), energyKcal: num('p-energy'),
      fibreG: num('p-fibre'), proteinG: num('p-protein'), fatG: null, carbsG: null, servingG: null, source: 'you' };
    const hasN = Object.entries(n).some(([k, v]) => k !== 'source' && v !== null);
    const title = $('p-name').value.trim();
    const a = engine.assess({ ingredients: $('p-ing').value.trim() || null, nutrients: hasN ? n : null, title });
    show(title || 'Your label', a, 'Checked from the label you entered.');
  });
  $('p-example').addEventListener('click', () => {
    $('p-name').value = 'Chocolate cream sandwich biscuits';
    $('p-ing').value = 'Refined wheat flour (maida), sugar, edible vegetable oil (palm), cocoa solids (4%), invert sugar syrup, liquid glucose, iodised salt, raising agents (INS 503(ii), INS 500(ii)), emulsifier (INS 322), artificial flavouring substances (vanilla)';
    [['p-sugar', 32], ['p-sat', 9.6], ['p-sodium', 280], ['p-trans', 0.1], ['p-energy', 486], ['p-fibre', 1.8], ['p-protein', 5.6]].forEach(([id, v]) => { $(id).value = v; });
    $('p-go').click();
  });

  // ---- the verdict sheet (the app's ProductVerdictContent) ----
  const CAPS = {
    trans_fat: 'Trans fat on the label always means “take a closer look”.',
    sugary_drink: 'A sugary drink always means “take a closer look”.',
    'high_2+': 'High in two of sugar, saturated fat and salt: always “take a closer look”.',
    high_1: 'High in one of sugar, saturated fat or salt: “worth a check” at best.',
  };
  const icon = (level) => level >= 2 ? 'ic--high' : level === 1 ? 'ic--note' : 'ic--info';
  function show(title, a, source) {
    const score = a.score ? a.score.score : null;
    const tr = U.tier(a.grade, score);
    const cap = a.score && a.score.cap && CAPS[a.score.cap] && a.grade !== 'GREY' ? `<p class="cap">${esc(CAPS[a.score.cap])}</p>` : '';
    const rows = a.alerts.length
      ? a.alerts.map((x, i) => `<button style="--i:${i}" class="concern" type="button" aria-expanded="false"><span class="ic ${icon(x.level)}" aria-hidden="true">!</span>
          <span><strong>${esc(U.reason(x.id))}</strong><span>${esc(x.headline)}</span>
          <span class="more">${esc(x.detail)}${x.source ? ` Source: ${esc(x.source)}.` : ''}</span></span></button>`).join('')
      : a.grade === 'GREY' ? '<p class="cap">Not enough on the label to rate it. Add the ingredients or the numbers.</p>'
      : `<p class="ok">${U.face('Happy', 28)}Nothing on the label crossed a limit.</p>`;
    const el = $('verdict');
    el.innerHTML = `<div class="grab"></div><div class="v v--${tr.key}">
      <div class="vhead"><span class="pea-slot">${U.pea(tr.mood, { size: 64 })}</span>
        <div class="who"><strong>${esc(title)}</strong><span class="verdict-word">${esc(tr.word)}</span></div>
        ${score != null ? `<div class="vscore"><strong>${score}</strong>out of 100</div>` : ''}</div>
      ${cap}<div>${rows}</div><p class="src">${esc(source)}${a.kind === 'NUTRITION_ONLY' ? ' Rated from the numbers alone: no ingredient list.' : ''}</p></div>`;
    el.querySelectorAll('.concern').forEach((b) => b.addEventListener('click', () => b.setAttribute('aria-expanded', b.getAttribute('aria-expanded') !== 'true')));
    const sc = el.querySelector('.vscore strong');
    if (sc && !still()) {
      const t0 = performance.now(), end = score;
      const step = (now) => { const k = Math.min(1, (now - t0) / 700); sc.textContent = Math.round(end * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); };
      sc.textContent = '0'; requestAnimationFrame(step);
    }
    if (innerWidth < 960) el.scrollIntoView({ behavior: still() ? 'auto' : 'smooth', block: 'nearest' });
  }
})();
