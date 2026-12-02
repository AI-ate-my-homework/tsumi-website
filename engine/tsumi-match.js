/*
 * Finds a product by the name a shop shows, a port of the app's ProductDb.match + FreshProduce.
 * The app's SQLite full-text search is replaced by an in-memory word index; the scoring rules are the same.
 *
 *   const db = TsumiMatch.load(productsJson);   // web/extension/data/products.json (tools/export_web_db.py)
 *   db.match("Britannia Good Day Cashew Cookies | Trans Fat-free")  ->  product or null
 *   db.isFresh("Tomato Hybrid")                                      ->  true
 */
(function (root) {
  'use strict';

  const set = (s) => new Set(s.split(' '));
  const STOP = set('with and the of in for a an pack pouch box jar bottle combo new special edition flavour flavoured flavor imported classic original');
  const GENERIC = set('biscuit biscuits cookie cookies chips crisps chocolate chocolates bar bars snack snacks namkeen juice drink noodles instant cake cakes ice cream wafer wafers sweets mix sauce spread family value saver super rich premium delicious crunchy tasty real made goodness rs mrp free india s');
  const FLAVOUR = set('caramel cheese masala tomato mint pudina orange mango strawberry vanilla butter chilli chili lemon pineapple elaichi kesar rose coffee honey peri garlic onion pepper sweet spicy tangy paan jeera ginger coconut almond cashew pista hazelnut peanut banana apple litchi guava cola berry blueberry raspberry multigrain oats ragi atta sugarfree diet zero lite light salted unsalted plain dark milk white fruit nut nuts choco cocoa creme jalapeno barbeque bbq sour achari schezwan cream_onion');
  const DESCRIPTIVE = set('soft sparkling carbonated pet can tin drinks beverage fizzy cold pack packs pouch tetra box jar bottle combo sachet tub');
  const STRICT = set('zero diet sugarfree lite light');
  const CORPORATE = set('company co pvt ltd limited inc services beverages foods industries pepsico sa nv llp corp corporation group hindustan india');
  const CATEGORY_FLAVOUR = set('cola');
  const QTY = /\b\d+(\.\d+)?\s*(g|gm|gms|grams?|kg|ml|l|ltr|litre|pcs?|pieces?|n|x)\b/g;
  const TAIL = /\s*\|\s*|\s+[-–]\s+|-\s+|\s*,\s+|\s+\(/;
  const SPELLINGS = [[/\b7 up\b/g, '7up'], [/\bchoc(o)? ?chips?\b/g, 'chocochip']];
  const MIN_COVER = 0.75, MIN_PRECISION = 0.4, MIN_LEAD = 0.08, MAX_DOC_FREQ = 400, ZERO_BY_NUMBERS = 0.88;
  const TOL_ABS = [1, 1, 30, 20], TOL_REL = [0.15, 0.15, 0.25, 0.15];

  const PRODUCE = set('potato potatoes aloo tomato tomatoes onion onions pyaz garlic lehsun ginger adrak carrot carrots beetroot beet radish mooli cabbage cauliflower gobi broccoli capsicum brinjal baingan eggplant okra bhindi ladyfinger lady finger cucumber kheera pumpkin bottle gourd lauki ridge bitter karela tinda parwal drumstick drumsticks beans french cluster peas matar corn sweet spinach palak methi fenugreek lettuce mushroom mushrooms zucchini celery leek spring turnip yam colocasia arbi chilli chillies chili mirchi lemon lemons lime nimbu coriander dhania mint pudina curry leaves leaf basil dill amaranth sprouts raw mango banana bananas apple apples orange oranges mosambi grapes papaya pineapple watermelon muskmelon melon pomegranate anar guava kiwi pear pears plum plums peach strawberry strawberries blueberry blueberries chikoo sapota custard sitaphal jackfruit coconut tender avocado dragon fruit litchi lychee jamun fig figs amla');
  const DESCRIPTORS = set('hybrid local desi organic fresh farm robusta yelakki elaichi nendran shimla kashmiri nagpur royal gala fuji red green yellow white baby small medium large big premium regular loose bunch pack combo of and with from imported indian nashik ooty english button seedless black kesar alphonso totapuri safeda new old cherry pc pcs piece pieces kg g gm approx per');

  const words = (s) => s.split(' ').filter((w) => w.trim() !== '');
  const minus = (a, ...bs) => new Set([...a].filter((x) => !bs.some((b) => b.has(x))));

  function norm(s) {
    const ascii = s.normalize('NFKD').replace(/[^\x00-\x7F]/g, '').toLowerCase().replace(/'/g, '').replace(/`/g, '');
    return words(ascii.replace(QTY, ' ').replace(/[^a-z0-9 ]+/g, ' ')).filter((w) => !STOP.has(w)).join(' ');
  }
  const canon = (s) => SPELLINGS.reduce((acc, [re, to]) => acc.replace(re, to), s);
  const titleTokens = (title) => new Set(words(canon(norm(title))));
  const zeroish = (t) => [...t].some((w) => STRICT.has(w)) || (t.has('sugar') && t.has('free'));

  function head(title) {
    const m = TAIL.exec(title); if (!m) return null;
    const h = title.slice(0, m.index).trim();
    return titleTokens(h).size >= 2 ? h : null;
  }

  function isFresh(title) {
    const ws = words(norm(title)).filter((w) => /[a-z]/.test(w));
    if (!ws.length || ws.length > 6) return false;
    return ws.some((w) => PRODUCE.has(w)) && ws.every((w) => PRODUCE.has(w) || DESCRIPTORS.has(w));
  }

  /** How well a database name explains an on-screen title, or null when it must not match (the app's score()). */
  function score(screen, nameNorm, brandNorm, dbSugarG) {
    let tokens = screen;
    let nameTok = new Set(words(canon(nameNorm)));
    const brandTok = new Set(words(brandNorm || ''));
    if (minus(tokens, GENERIC, DESCRIPTIVE).size === 0 || nameTok.size === 0) return null;
    const brandOnScreen = brandTok.size > 0 && [...brandTok].every((w) => tokens.has(w));
    if (brandTok.size && !brandOnScreen && ![...brandTok].some((w) => tokens.has(w)) && ![...brandTok].some((w) => CORPORATE.has(w))) return null;
    const titleZero = zeroish(tokens), nameZero = zeroish(nameTok);
    if (titleZero && !nameZero && dbSugarG !== 0) return null;
    if (!titleZero && nameZero) return null;
    const SF = set('sugar free');
    if (titleZero) { tokens = minus(tokens, SF); nameTok = minus(nameTok, SF); }
    const nameFl = new Set([...nameTok].filter((w) => FLAVOUR.has(w) && !STRICT.has(w)));
    const titleFl = new Set([...tokens].filter((w) => FLAVOUR.has(w) && !STRICT.has(w)));
    if (![...nameFl].every((w) => titleFl.has(w))) return null;
    const ignore = nameFl.size === 0 ? new Set([...minus(titleFl, nameFl)].filter((w) => CATEGORY_FLAVOUR.has(w))) : new Set();
    if (minus(titleFl, nameFl, ignore).size) return null;

    const all = minus(new Set([...nameTok, ...(brandOnScreen ? brandTok : [])]), GENERIC, DESCRIPTIVE);
    let onScreen = minus(tokens, GENERIC, DESCRIPTIVE, ignore);
    if (titleZero && !nameZero) onScreen = minus(onScreen, STRICT);
    if (!all.size || !onScreen.size) return null;
    const hit = [...all].filter((w) => tokens.has(w)).length;
    const cover = hit / all.size;
    const precision = Math.min(1, hit / onScreen.size);
    const extras = minus(onScreen, all).size;
    if (cover < MIN_COVER || precision < MIN_PRECISION || extras > Math.max(0, Math.trunc((onScreen.size - 4) / 3))) return null;
    const own = minus(nameTok, brandTok, GENERIC, DESCRIPTIVE);
    if (own.size >= 2 && [...own].filter((w) => tokens.has(w)).length < 0.6 * own.size) return null;
    const s = 0.7 * cover + 0.3 * precision;
    return titleZero && !nameZero ? s * ZERO_BY_NUMBERS : s;
  }

  function agree(a, b) {
    let shared = 0;
    for (let i = 0; i < a.length; i++) {
      if (Number.isNaN(a[i]) || Number.isNaN(b[i])) continue;
      shared++;
      const tol = Math.max(TOL_ABS[i], TOL_REL[i] * Math.max(Math.abs(a[i]), Math.abs(b[i])));
      if (Math.abs(a[i] - b[i]) > tol) return false;
    }
    return shared > 0;
  }

  function load(json) {
    const data = typeof json === 'string' ? JSON.parse(json) : json;
    const col = Object.fromEntries(data.cols.map((c, i) => [c, i]));
    // One word index per database: word -> row numbers (the app's FTS4 index over name_norm and brand_norm).
    const dbs = data.dbs.map((d) => {
      const index = new Map();
      d.rows.forEach((r, i) => {
        for (const w of new Set([...words(r[col.name_norm] || ''), ...words(r[col.brand_norm] || '')])) {
          let l = index.get(w); if (!l) index.set(w, (l = [])); l.push(i);
        }
      });
      return { rows: d.rows, index };
    });
    const df = (db, w) => (db.index.get(w) || []).length;
    const d = (v) => (v === null || v === undefined) ? null : v;

    function product(r, s) {
      return {
        source: r[col.source], name: r[col.name], brand: r[col.brand], ingredients: r[col.ingredients],
        sugarG: d(r[col.sugar_g]), satFatG: d(r[col.sat_fat_g]), sodiumMg: d(r[col.sodium_mg]), transFatG: d(r[col.trans_fat_g]),
        energyKcal: d(r[col.energy_kcal]), fibreG: d(r[col.fibre_g]), proteinG: d(r[col.protein_g]),
        clean: !r[col.quality], score: s, fatG: d(r[col.fat_g]), carbsG: d(r[col.carbs_g]), servingG: d(r[col.serving_g]),
      };
    }

    function matchTokens(tokens) {
      if (!tokens.size) return null;
      for (const db of dbs) {
        const ws = [...tokens].filter((w) => (w.length > 1 || /\d/.test(w[0])) && !GENERIC.has(w) && !DESCRIPTIVE.has(w))
          .sort((a, b) => df(db, a) - df(db, b));
        let rare = ws.filter((w) => df(db, w) <= MAX_DOC_FREQ).slice(0, 4);
        if (!rare.length) rare = ws.slice(0, 1);
        if (!rare.length) continue;
        const ids = [...new Set(rare.flatMap((w) => db.index.get(w) || []))].sort((a, b) => a - b);
        // Entries with ingredients first, at most 300 (the app's ORDER BY ingredients IS NULL LIMIT 300).
        const ordered = ids.filter((i) => db.rows[i][col.ingredients] !== null)
          .concat(ids.filter((i) => db.rows[i][col.ingredients] === null)).slice(0, 300);
        const cands = [];
        for (const i of ordered) {
          const r = db.rows[i];
          const s = score(tokens, r[col.name_norm] || '', r[col.brand_norm] || '', d(r[col.sugar_g]));
          if (s === null) continue;
          const p = product(r, s);
          cands.push([p, [p.sugarG ?? NaN, p.satFatG ?? NaN, p.sodiumMg ?? NaN, p.energyKcal ?? NaN]]);
        }
        if (!cands.length) continue; // team data wins; Open Food Facts only when the team list has nothing
        const top = Math.max(...cands.map((c) => c[0].score));
        const near = cands.filter((c) => c[0].score >= top - MIN_LEAD);
        const withFacts = near.filter((c) => c[1].some((x) => !Number.isNaN(x)));
        if (!withFacts.length) return near.find((c) => c[0].score === top)[0];
        const support = (x) => withFacts.filter((o) => o !== x && agree(x[1], o[1])).length;
        const key = (c) => [support(c), c[0].score, c[0].ingredients !== null ? 1 : 0, c[1].filter((x) => !Number.isNaN(x)).length];
        let pick = withFacts[0];
        for (const c of withFacts.slice(1)) {
          const a = key(c), b = key(pick);
          for (let k = 0; k < a.length; k++) { if (a[k] !== b[k]) { if (a[k] > b[k]) pick = c; break; } }
        }
        return (withFacts.length === 1 || (support(pick) + 1) * 2 > withFacts.length) ? pick[0] : null;
      }
      return null;
    }

    const cache = new Map();
    function match(title) {
      if (isFresh(title)) return null;
      const tokens = titleTokens(title);
      const k = [...tokens].sort().join(' ');
      if (!k) return null;
      if (cache.has(k)) return cache.get(k);
      const full = matchTokens(tokens);
      const numbers = (p) => !!p && (p.sugarG !== null || p.satFatG !== null || p.sodiumMg !== null);
      let short = null;
      if (!numbers(full)) { const h = head(title); if (h) short = matchTokens(titleTokens(h)); }
      const result = full === null ? short : numbers(short) ? short : full;
      cache.set(k, result);
      return result;
    }

    return { match, isFresh, size: dbs.reduce((n, x) => n + x.rows.length, 0) };
  }

  /** Numbers usable for rating: only when the row passed the build-time quality checks (the app's nutrients()). */
  function nutrients(p) {
    if (!p || !p.clean) return null;
    const n = { sugarG: p.sugarG, satFatG: p.satFatG, sodiumMg: p.sodiumMg, transFatG: p.transFatG, energyKcal: p.energyKcal,
      fibreG: p.fibreG, proteinG: p.proteinG, fatG: p.fatG, carbsG: p.carbsG, servingG: p.servingG, source: p.source === 'off' ? 'off' : 'team' };
    const empty = ['sugarG', 'satFatG', 'sodiumMg', 'transFatG', 'energyKcal', 'fibreG', 'proteinG', 'fatG', 'carbsG'].every((k) => n[k] === null);
    return empty ? null : n;
  }

  /** score() on raw strings, as the app's ProductDb.score(title, norm(name), norm(brand), sugar). */
  const scoreTitle = (title, name, brand = '', sugar = null) => score(titleTokens(title), norm(name), norm(brand), sugar);

  const api = { load, norm, isFresh, nutrients, head, scoreTitle };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.TsumiMatch = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
