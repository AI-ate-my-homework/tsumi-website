/*
 * Tsumi grading engine for the browser: a line-by-line port of the Android app's Kotlin engine
 * (IngredientDictionary, RuleBook, Alerts, Scorer, Drinks, IngredientValidator, Assessment).
 * It reads the same data files (rules.json, ingredients.json), so a rule change in the app reaches the web too.
 * web/test/parity.mjs checks that every bundled product gets the same grade and flags as the app's snapshot.
 *
 * Usage:  const engine = TsumiEngine.create(rulesJson, ingredientsJson);
 *         engine.assess({ ingredients, nutrients, title })  ->  { grade, kind, alerts, score }
 * Plain script (no imports): works as a content script, on a web page and in Node.
 */
(function (root) {
  'use strict';

  const PLACEHOLDER = /\{(\w+)\}/g;
  const LABEL = /^\s*ingredients?\s*[:\-]?\s*/;
  const BRACKETS = /\([^)]*\)|\[[^\]]*]/g;
  const PERCENT = /(\d+(?:\.\d+)?)\s*%/;
  const PALM_PCT_A = /palm[^,;%]{0,25}?\(?\s*(\d+(?:\.\d+)?)\s*%/;
  const PALM_PCT_B = /(\d+(?:\.\d+)?)\s*%\s*palm/;
  const ADDITIVE_CATEGORIES = ['synthetic_colour', 'caramel_colour', 'flavour_enhancer', 'preservative',
    'antioxidant', 'artificial_flavour'];
  const GRADES = ['A', 'B', 'C', 'D', 'E', 'GREY'];

  // ---- small helpers (same output as the Kotlin ones) ----

  /** Half-up rounding on the decimal form, like Java's String.format("%.1f"). */
  function fixed1(v) {
    const neg = v < 0; let s = String(Math.abs(v));
    if (/e/i.test(s)) s = Math.abs(v).toFixed(20);
    let [i, f = ''] = s.split('.');
    f = (f + '00').slice(0, 2);
    let n = Number(i) * 10 + Number(f[0]) + (Number(f[1]) >= 5 ? 1 : 0);
    const out = (Math.floor(n / 10)) + '.' + (n % 10);
    return (neg ? '-' : '') + out;
  }
  const fmt = (v) => v >= 10 ? String(Math.round(v)) : fixed1(v).replace(/\.0$/, '');
  const ordinal = (n) => n + ((n % 100 >= 11 && n % 100 <= 13) ? 'th' : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th');
  const percent = (full) => { const m = PERCENT.exec(full); return m ? Number(m[1]) : null; };
  const has = (rx, s) => { rx.lastIndex = 0; return rx.test(s); };
  const find = (rx, s) => { rx.lastIndex = 0; return rx.exec(s); };
  function findAll(rx, s) {
    const g = new RegExp(rx.source, rx.flags.includes('g') ? rx.flags : rx.flags + 'g');
    const out = []; let m;
    while ((m = g.exec(s)) !== null) { out.push(m[0]); if (m[0] === '') g.lastIndex++; }
    return out;
  }
  const nn = (v) => v !== null && v !== undefined && !Number.isNaN(v);

  /** Top-level ingredients in label order. Commas inside brackets belong to the ingredient they describe. */
  function items(ing) {
    const s = ing.toLowerCase().split(' | ').join(', ').replace(LABEL, '');
    const out = []; let depth = 0; let cur = '';
    for (const ch of s) {
      if (ch === '(' || ch === '[' || ch === '{') depth++;
      else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
      if ((ch === ',' || ch === ';') && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
    }
    out.push(cur);
    return out.map((x) => x.trim().replace(/\.+$/, '')).filter((x) => x.trim() !== '')
      .map((full, i) => ({ pos: i + 1, head: full.replace(BRACKETS, ' ').trim(), full }));
  }

  // ---- ingredient dictionary ----

  function Dictionary(json) {
    const d = typeof json === 'string' ? JSON.parse(json) : json;
    const categories = {};
    for (const id of Object.keys(d.categories)) {
      const c = d.categories[id];
      categories[id] = {
        id, label: c.label || id, wordBoundary: !!c.word_boundary, negateBefore: c.negate_before || [],
        negateAfter: c.negate_after || null, itemExclude: c.item_exclude ? new RegExp(c.item_exclude) : null,
      };
    }
    const wrap = (c, terms) => {
      const alt = terms.slice().sort((a, b) => b.length - a.length).join('|');
      const core = c.wordBoundary ? `\\b(${alt})\\b` : `(${alt})`;
      return new RegExp(c.negateBefore.map((x) => `(?<!${x})`).join('') + core + (c.negateAfter ? `(?!${c.negateAfter})` : ''));
    };
    const entries = d.ingredients.map((o) => {
      const cat = categories[o.category];
      if (!cat) throw new Error(`ingredient ${o.id}: unknown category ${o.category}`);
      const terms = o.terms.slice();
      for (const code of o.ins || []) {
        terms.push(`ins ?${code}\\b`);
        if (o.e_number) terms.push(`\\be ?${code}\\b`);
      }
      return { id: o.id, name: o.name, category: cat.id, terms, regex: wrap(cat, terms) };
    });
    const byCat = {};
    for (const c of Object.keys(categories)) {
      const terms = entries.filter((e) => e.category === c).flatMap((e) => e.terms);
      if (terms.length) byCat[c] = wrap(categories[c], terms);
    }
    const NEVER = /(?!)/;
    this.categories = categories;
    this.entries = entries;
    this.regex = (c) => byCat[c] || NEVER;
    this.inCategory = (c) => entries.filter((e) => e.category === c);
    this.entryFor = (c, text) => this.inCategory(c).find((e) => has(e.regex, text)) || null;
    this.excluded = (c, item) => { const x = categories[c] && categories[c].itemExclude; return !!x && has(x, item); };
  }

  // ---- rule book (rules.json) ----

  function RuleBook(json, dict) {
    const r = typeof json === 'string' ? JSON.parse(json) : json;
    const thresholds = {};
    for (const k of Object.keys(r.thresholds)) thresholds[k] = r.thresholds[k].value;
    const number = (v) => typeof v === 'number' ? v : (String(v).startsWith('$') ? thresholds[v.slice(1)] : Number(v));
    const parseCond = (o) => {
      if (o.all) return { t: 'all', parts: o.all.map(parseCond) };
      if (o.any) return { t: 'any', parts: o.any.map(parseCond) };
      if (o.not) return { t: 'not', inner: parseCond(o.not) };
      if (o.ingredient_in_category) return {
        t: 'ing', category: o.ingredient_in_category, maxPosition: o.max_position ?? null,
        topLevelOnly: !!o.top_level_only, minPercent: o.min_percent ?? null, alias: o.as || 'match',
      };
      if (o.nutrient) return { t: 'nut', name: o.nutrient, perServing: o.basis === 'per_serving', op: o.op, value: number(o.value), alias: o.as || 'value' };
      if (o.has) return { t: 'has', what: o.has };
      throw new Error('unknown condition ' + Object.keys(o));
    };
    const rules = r.rules.filter((o) => o.enabled !== false).map((o) => {
      const level = o.severity ? { info: 1, warning: 2, high: 3 }[o.severity] : o.level;
      const p = o.priority || {};
      return {
        id: o.id, level, base: p.base ?? level * 100, scale: p.scale ?? 0, scaleOf: p.of || null,
        per: p.per !== undefined ? number(p.per) : 1, cond: parseCond(o.when), facts: o.facts || {},
        templates: o.templates, detail: o.detail || '', source: o.source || '',
      };
    });
    const NUT = { sugar_g: 'sugarG', added_sugar_g: 'addedSugarG', sat_fat_g: 'satFatG', fat_g: 'fatG', trans_fat_g: 'transFatG',
      sodium_mg: 'sodiumMg', energy_kcal: 'energyKcal', fibre_g: 'fibreG', protein_g: 'proteinG', carbs_g: 'carbsG' };
    const UNITS = (n) => n.endsWith('_mg') ? 'mg' : n.endsWith('_kcal') ? 'kcal' : 'g';
    const nutrient = (n, name) => (n && nn(n[NUT[name]])) ? n[NUT[name]] : null;
    const perServing = (n, v) => (v === null || !n || !nn(n.servingG)) ? null : v * n.servingG / 100;

    const holds = (c, its, all, n, cap) => {
      switch (c.t) {
        case 'all': return c.parts.every((p) => holds(p, its, all, n, cap));
        case 'any': return c.parts.some((p) => holds(p, its, all, n, cap));
        case 'not': return !holds(c.inner, its, all, n, { numbers: {}, words: {}, evidence: [] });
        case 'has':
          if (c.what === 'ingredients') return all.trim() !== '';
          if (c.what === 'serving') return !!n && nn(n.servingG);
          return nutrient(n, c.what) !== null;
        case 'nut': {
          const per100 = nutrient(n, c.name);
          const v = c.perServing ? perServing(n, per100) : per100;
          const ok = v !== null && ({ '>': v > c.value, '>=': v >= c.value, '<': v < c.value, '<=': v <= c.value, '==': v === c.value })[c.op];
          if (ok) {
            cap.numbers[c.alias] = v;
            cap.evidence.push(`${c.name.slice(0, c.name.lastIndexOf('_')).replace(/_/g, ' ')} ${fmt(v)} ${UNITS(c.name)} per ` +
              (c.perServing ? `serving (${fmt(n.servingG)} g)` : '100 g') + (n && n.source ? ` [${n.source}]` : ''));
          }
          return !!ok;
        }
        case 'ing': {
          const positional = c.maxPosition !== null || c.topLevelOnly || c.minPercent !== null;
          if (!positional) {
            const found = dict.inCategory(c.category).filter((e) => has(e.regex, all));
            if (found.length) {
              cap.words[c.alias + '_name'] = found[0].name;
              cap.words[c.alias + '_names'] = found.map((e) => e.name).join(', ');
              cap.evidence.push(found.map((e) => `"${find(e.regex, all)[0]}" (${e.name})`).join('; '));
            }
            return found.length > 0;
          }
          const rx = dict.regex(c.category);
          const item = its.find((it) => {
            const text = c.topLevelOnly ? it.head : it.full;
            return has(rx, text) && !dict.excluded(c.category, it.head) &&
              (c.maxPosition === null || it.pos <= c.maxPosition) &&
              (c.minPercent === null || (percent(it.full) ?? 0) >= c.minPercent);
          });
          if (item) {
            const text = find(rx, c.topLevelOnly ? item.head : item.full)[0];
            cap.words[c.alias + '_name'] = text; cap.words[c.alias + '_names'] = text;
            cap.words[c.alias + '_ord'] = ordinal(item.pos);
            cap.evidence.push(`"${item.full}" is ingredient ${item.pos}`);
          }
          return !!item;
        }
      }
      return false;
    };
    const EXPR = /^(\w+)\((\w+)(?:,\s*([$\w.]+))?\)$/;
    const value = (expr, cap) => {
      const m = EXPR.exec(expr);
      if (!m) return cap.words[expr] ?? (cap.numbers[expr] !== undefined ? fmt(cap.numbers[expr]) : null);
      const x = cap.numbers[m[2]]; if (x === undefined) return null;
      const arg = m[3] ? number(m[3]) : null;
      switch (m[1]) {
        case 'fmt': return fmt(x);
        case 'round': return String(Math.round(x));
        case 'pct': return String(Math.round(x / arg * 100));
        case 'salt': return fixed1(x * 2.5 / 1000);
        case 'tsp': return String(Math.round(x / 4));
      }
      return null;
    };
    this.threshold = (name) => { if (!(name in thresholds)) throw new Error('unknown threshold ' + name); return thresholds[name]; };
    this.evaluate = (its, all, n) => rules.map((rule) => {
      const cap = { numbers: {}, words: {}, evidence: [] };
      if (!holds(rule.cond, its, all, n, cap)) return null;
      const facts = {};
      for (const k of Object.keys(rule.facts)) { const v = value(rule.facts[k], cap); if (v !== null) facts[k] = v; }
      const sv = rule.scaleOf ? cap.numbers[rule.scaleOf] : undefined;
      const scaled = sv !== undefined ? sv / rule.per * rule.scale : 0;
      return { id: rule.id, level: rule.level, priority: rule.base + scaled, facts, templates: rule.templates,
        detail: rule.detail, evidence: cap.evidence, source: rule.source };
    }).filter(Boolean);
  }

  // ---- drinks and data checks ----

  const Drinks = {
    WORDS: /\b(soft drinks?|drinks?|soda|colas?|juices?|nectar|beverages?|sharbat|sherbet|squash|lemonade|iced tea|ice tea|energy drink|kombucha|fizz|tonic water|mixer|coconut water|milkshake|smoothie|lassi|buttermilk|chaas|sparkling water|flavou?red milk|milk drink)\b/,
    BRANDS: /\b(coca[ -]?cola|coke|pepsi|sprite|fanta|thums ?up|mirinda|limca|7 ?up|mountain dew|maaza|frooti|slice|appy|red bull|sting|monster|schweppes|kinley soda|bisleri soda|paper boat)\b/,
    FRUIT_BASE: /\b(pulp|juice|concentrate)\b/,
    SAUCE: /\b(vinegar|tomato|soy|soya|mayonnaise|oil)\b/,
    NOT_A_DRINK: /\b(powder|mix|premix|concentrate|candy|toffee|jelly|cake|biscuits?|chips|gummies|ice ?cream|popsicle|lolly)\b/,
    isDrink(title, ingredients) {
      const t = title.toLowerCase();
      if (this.NOT_A_DRINK.test(t)) return false;
      if (this.WORDS.test(t) || this.BRANDS.test(t)) return true;
      if (!ingredients) return false;
      const ing = ingredients.toLowerCase().trimStart();
      if (ing.startsWith('carbonated water')) return true;
      return ing.startsWith('water') && this.FRUIT_BASE.test(ing.slice(0, 120)) && !this.SAUCE.test(ing);
    },
  };

  const Validator = {
    ISSUES: {
      NUTRITION_CONTAMINATION: ['data_quality', 'Nutrition data stored in ingredient field'],
      NAME_AS_INGREDIENT: ['data_quality', 'Product name stored as ingredient'],
      TRUNCATED: ['data_quality', 'Ingredient list appears truncated'],
      TOO_SHORT: ['data_gap', 'Ingredient entry too short to be useful'],
      SINGLE_SUSPICIOUS: ['data_gap', 'Only one ingredient listed — may be incomplete'],
    },
    NUTRITION_TABLE: /^(nutrition per|calories|energy[: ]|serving size|per 100)/i,
    TRUNCATED: /\.{3}$|\betc\.?$|\band others$|\bmore\)$/i,
    VALID_SHORT: /^(ragi|rice|jowar|bajra|millet|oats?|wheat|maize|corn|milk|water|honey|ghee|salt|sugar|cocoa)$/,
    VALID_SINGLE: /^(milk|water|rice|wheat|oats?|salt|sugar|honey|pure |100%|pasteuris|homogenised|ragi|jowar|bajra|maize|barley|buckwheat|millet|ghee|oil|flour)/i,
    validate(ingredients, productName = '', category = '') {
      const s = ingredients.trim();
      if (!s) return null;
      if (this.NUTRITION_TABLE.test(s)) return 'NUTRITION_CONTAMINATION';
      if (this.TRUNCATED.test(s)) return 'TRUNCATED';
      if (productName.trim()) {
        const norm = (x) => x.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').trim();
        const ni = norm(s); const nm = norm(productName);
        if (ni === nm || (nm.length > 8 && ni.startsWith(nm.slice(0, nm.length - 3)))) return 'NAME_AS_INGREDIENT';
      }
      if (s.length < 10 && !this.VALID_SHORT.test(s.toLowerCase())) return 'TOO_SHORT';
      let depth = 0; let count = 1;
      for (const c of s) {
        if (c === '(' || c === '[' || c === '{') depth++; else if ((c === ')' || c === ']' || c === '}') && depth > 0) depth--;
        if ((c === ',' || c === ';') && depth === 0) count++;
      }
      if (count === 1 && !['DAIRY', 'GRAINS', 'JUICE', 'SPREAD'].includes(category.toUpperCase()) && !this.VALID_SINGLE.test(s.toLowerCase()))
        return 'SINGLE_SUSPICIOUS';
      return null;
    },
  };

  // ---- the engine ----

  function create(rulesJson, ingredientsJson) {
    const dict = new Dictionary(ingredientsJson);
    const rules = new RuleBook(rulesJson, dict);
    const T = (k) => rules.threshold(k);
    const sugarHigh = (n) => n && n.liquid ? T('drink_sugar_high_g') : T('sugar_high_g');
    const sugarMed = (n) => n && n.liquid ? T('drink_sugar_med_g') : T('sugar_med_g');
    const sugarLow = (n) => n && n.liquid ? T('drink_sugar_low_g') : T('sugar_low_g');
    const basis = (n) => n && n.liquid ? '100 ml' : '100 g';
    const v = (n, k) => (n && nn(n[k])) ? n[k] : null;

    const HYDROGENATED = dict.regex('hydrogenated_fat');
    const SUGARS = dict.regex('added_sugar');
    const PALM = dict.regex('palm_fat');
    const MAIDA = dict.regex('refined_flour');
    const WHOLE_GRAIN = dict.regex('whole_grain');
    const ADDITIVES = dict.entries.filter((e) => ADDITIVE_CATEGORIES.includes(e.category)).map((e) => [e.name, e.regex]);
    // Kotlin's associate(): a later entry with the same name replaces the earlier one but keeps its place.
    const additiveMap = new Map(); for (const [k, rx] of ADDITIVES) additiveMap.set(k, rx);

    const number = (name, x, unit, n) => `${name} ${fmt(x)} ${unit} per ${basis(n)}` + (n && n.source ? ` [${n.source}]` : '');
    const listed = (its, text, rx) => { const it = its.find((i) => has(rx, i.full)); return it ? `"${it.full}" is ingredient ${it.pos}` : `"${text}" listed`; };

    function transFat(its, all, n) {
      const m = find(HYDROGENATED, all);
      const tg = v(n, 'transFatG'); const g = tg !== null && tg >= T('trans_fat_high_g') ? tg : null;
      if (!m && g === null) return null;
      const facts = {};
      if (m) {
        facts.name = (dict.entryFor('hydrogenated_fat', m[0]) || { name: 'hydrogenated fat' }).name;
        const it = its.find((i) => has(HYDROGENATED, i.full)); if (it && it.pos <= 5) facts.ord = ordinal(it.pos);
      }
      if (g !== null) facts.transG = fmt(g);
      return { id: 'trans_fat', level: m ? 3 : 2, priority: m ? 300 : 250, facts,
        templates: ['{name} is listed', '{name}, {ord} ingredient', '{transG} g trans fat per 100 g', 'Label lists {name}'],
        detail: 'Partly hydrogenated fats are the main source of industrial trans fat. FSSAI limits trans fat to 2% of the oils and fats in a food.',
        evidence: [m && listed(its, m[0], HYDROGENATED), g !== null && number('trans fat', g, 'g', n)].filter(Boolean),
        source: 'FSSAI trans fat regulation' };
    }

    function sugar(its, all, n) {
      const g = v(n, 'sugarG');
      if (g !== null && g <= sugarLow(n)) return null;
      const first = its.find((i) => has(SUGARS, i.head) && !dict.excluded('added_sugar', i.head));
      const early = first && first.pos <= 3 ? first : null;
      const kinds = [...new Set(findAll(SUGARS, all).map((x) => x.replace('invert sugar syrup', 'invert syrup')))];
      const high = g !== null && g > sugarHigh(n);
      let level;
      if (high) level = 2; else if (early && g === null) level = 2; else if (early) level = 1; else if (kinds.length >= 3) level = 1; else return null;
      const facts = { per: basis(n) };
      if (high) {
        facts.g = fmt(g); facts.gHigh = fmt(g);
        const tsp = Math.round(g / 4); if (tsp >= 2) facts.tsp = String(tsp);
      }
      if (early) { facts.ord = ordinal(early.pos); facts.name = find(SUGARS, early.head)[0]; }
      if (kinds.length >= 2) facts.kinds = String(kinds.length);
      return { id: 'sugar', level, priority: level * 100 + (g ?? 0) / sugarHigh(n) * 10 + (early ? (4 - early.pos) * 5 : 0), facts,
        templates: ['{g} g sugar per {per} (~{tsp} tsp)', 'About {tsp} tsp of sugar in {per}', 'High sugar: {gHigh} g per {per}',
          '{name} is the {ord} ingredient', '{ord} ingredient by weight: {name}', '{kinds} kinds of added sugar listed'],
        detail: (kinds.length >= 2 ? `Added sugars listed: ${kinds.join(', ')}. ` : '') +
          'WHO advises keeping free sugars under 10% of daily energy, about 50 g a day on a 2,000 kcal diet. Ingredients are listed by weight, largest first.',
        evidence: [high && number('sugar', g, 'g', n), early && `"${early.full}" is ingredient ${early.pos}`,
          kinds.length >= 2 && `sugars named: ${kinds.join(', ')}`].filter(Boolean),
        source: 'WHO free sugars; ICMR-NIN 2024' };
    }

    function palm(its, n) {
      const item = its.find((i) => has(PALM, i.full)); if (!item) return null;
      const pm = PALM_PCT_A.exec(item.full) || PALM_PCT_B.exec(item.full);
      const pct = pm && !Number.isNaN(Number(pm[1])) ? Number(pm[1]) : null;
      const sat = v(n, 'satFatG');
      const strong = item.pos <= 4 || (pct ?? 0) >= 10 || (sat ?? 0) > T('satfat_high_g');
      const level = strong && (sat === null || sat > T('satfat_low_g')) ? 2 : 1;
      const facts = {};
      if (item.pos <= 4) facts.ord = ordinal(item.pos);
      if (pct !== null) facts.pct = fmt(pct);
      if (sat !== null && sat > T('satfat_high_g')) facts.satG = fmt(sat);
      return { id: 'palm_oil', level, priority: level * 100 + 5 + (pct ?? 0) / 10 + (5 - Math.min(item.pos, 5)) * 2, facts,
        templates: ['Palm oil is the {ord} ingredient', 'Contains {pct}% palm oil', 'Made with palm oil ({ord} listed)',
          'Palm oil; {satG} g sat fat per 100 g', 'Palm oil is one of the fats used', 'Palm oil is in the ingredients'],
        detail: 'Palm oil is about half saturated fat. WHO advises keeping saturated fat under 10% of daily energy.',
        evidence: [`"${item.full}" is ingredient ${item.pos}`, sat !== null && sat > T('satfat_high_g') && number('sat fat', sat, 'g', n)].filter(Boolean),
        source: 'WHO saturated fat guideline' };
    }

    function maida(its, all) {
      const item = its.find((i) => has(MAIDA, i.head) || (i.head.includes('flour') && has(MAIDA, i.full)));
      if (!item || item.pos > 2) return null;
      const facts = { ord: ordinal(item.pos) };
      if (item.pos === 1) facts.first = '';
      if (item.pos === 1 && !has(WHOLE_GRAIN, all)) facts.noWhole = '';
      return { id: 'maida', level: 1, priority: 120 - item.pos, facts,
        templates: ['Maida is the {ord} ingredient', 'Main ingredient: maida (refined flour){first}', 'Made with maida, not whole wheat{noWhole}',
          '{ord} ingredient: refined wheat flour'],
        detail: 'Refined flour has less fibre than whole wheat atta.',
        evidence: [`"${item.full}" is ingredient ${item.pos}`], source: 'ICMR-NIN 2024' };
    }

    function additives(all) {
      const found = [...additiveMap.entries()].filter(([, rx]) => has(rx, all));
      const names = found.map(([k]) => k);
      if (!names.length) return null;
      const facts = { first: names[0] };
      if (names.length >= 2) facts.count = String(names.length); else facts.one = '';
      return { id: 'additives', level: 1, priority: 100 + names.length, facts,
        templates: ['{first} is listed{one}', 'Label lists {first}{one}', '{count} additives, incl. {first}'],
        detail: 'These are permitted by FSSAI. They are listed so you can choose. Found: ' + names.join(', ') + '.',
        evidence: [found.map(([k, rx]) => `"${find(rx, all)[0]}" (${k})`).join('; ')], source: 'FSSAI food additive regulations' };
    }

    function findings(ingredients, n) {
      const its = items(ingredients); const all = ingredients.toLowerCase();
      const coded = [transFat(its, all, n), sugar(its, all, n), palm(its, n), maida(its, all), additives(all)].filter(Boolean);
      const data = rules.evaluate(its, all, n);
      return coded.concat(data).sort((a, b) => b.priority - a.priority);
    }

    const fill = (t, facts) => { const s = t.replace(PLACEHOLDER, (_, k) => facts[k]).trim(); return s.charAt(0).toUpperCase() + s.slice(1); };
    const eligible = (t, facts) => [...t.matchAll(PLACEHOLDER)].every((m) => m[1] in facts);

    /** Alerts with the first eligible wording (the app's flags()). */
    function flags(ingredients, n) {
      return findings(ingredients, n).map((f) => {
        const t = f.templates.find((x) => eligible(x, f.facts)); if (t === undefined) return null;
        return { id: f.id, level: f.level, priority: f.priority, headline: fill(t, f.facts),
          detail: f.detail.replace(PLACEHOLDER, (_, k) => f.facts[k] ?? ''), evidence: f.evidence, source: f.source };
      }).filter(Boolean);
    }

    // ---- scorer ----

    function nutritionScore(n) {
      if (!n) return null;
      if (![n.sugarG, n.satFatG, n.sodiumMg, n.transFatG, n.energyKcal].some(nn)) return null;
      let s = 100;
      const sg = v(n, 'sugarG'); if (sg !== null) { if (sg > sugarHigh(n)) s -= 22; else if (sg > sugarMed(n)) s -= 10; }
      const f = v(n, 'satFatG'); if (f !== null) { if (f > T('satfat_high_g')) s -= 18; else if (f > T('satfat_med_g')) s -= 8; }
      const na = v(n, 'sodiumMg'); if (na !== null) { if (na > T('sodium_high_mg')) s -= 14; else if (na > T('sodium_med_mg')) s -= 6; }
      const t = v(n, 'transFatG'); if (t !== null && t >= T('trans_fat_high_g')) s -= 25;
      const e = v(n, 'energyKcal'); if (e !== null) { if (e >= T('energy_high_kcal')) s -= 8; else if (e >= T('energy_med_kcal')) s -= 4; }
      const fi = v(n, 'fibreG'); if (fi !== null && fi >= T('fibre_good_g')) s += 8;
      const p = v(n, 'proteinG'); if (p !== null && p >= T('protein_good_g')) s += 5;
      return Math.max(0, Math.min(100, s));
    }
    function ingredientScore(alerts) {
      let s = 100;
      for (const a of alerts) {
        s -= ({ trans_fat: a.level >= 3 ? 35 : 20, sugar: a.level >= 2 ? 20 : 10, sat_fat: 20, sodium: a.level >= 2 ? 15 : 8,
          palm_oil: a.level >= 2 ? 20 : 10, maida: 10, sweetener: 8, additives: 5 })[a.id] ?? 3;
      }
      return Math.max(0, Math.min(100, s));
    }
    const toGrade = (s) => s >= 75 ? 'A' : s >= 55 ? 'B' : s >= 35 ? 'C' : s >= 15 ? 'D' : 'E';
    const worst = (a, b) => GRADES.indexOf(a) >= GRADES.indexOf(b) ? a : b;
    function score(alerts, n) {
      const iScore = ingredientScore(alerts); const nScore = nutritionScore(n);
      const transCap = alerts.some((a) => a.id === 'trans_fat' && a.level === 3);
      const sugaryDrink = !!(n && n.liquid) && (v(n, 'sugarG') ?? 0) > sugarHigh(n);
      const highCount = [v(n, 'sugarG') !== null && v(n, 'sugarG') > sugarHigh(n), v(n, 'satFatG') !== null && v(n, 'satFatG') > T('satfat_high_g'),
        v(n, 'sodiumMg') !== null && v(n, 'sodiumMg') > T('sodium_high_mg')].filter(Boolean).length;
      const cap = transCap ? 'trans_fat' : sugaryDrink ? 'sugary_drink' : highCount >= 2 ? 'high_2+' : highCount === 1 ? 'high_1' : null;
      const combined = nScore !== null ? Math.trunc(0.6 * nScore + 0.4 * iScore) : Math.min(iScore, 70);
      const raw = toGrade(combined);
      const grade = (cap === 'trans_fat' || cap === 'high_2+' || cap === 'sugary_drink') ? worst(raw, 'E') : cap === 'high_1' ? worst(raw, 'C') : raw;
      return { grade, score: combined, nutritionScore: nScore, ingredientScore: iScore, cap, full: nScore !== null };
    }

    /** Drops physically impossible values per 100 g or ml (the app's Nutrients.sane). */
    function sane(n) {
      const ok = (v, max) => (v === null || v === undefined || Number.isNaN(v) || v < 0 || v > max) ? null : v;
      return Object.assign({}, n, { sugarG: ok(n.sugarG, 100), satFatG: ok(n.satFatG, 100), sodiumMg: ok(n.sodiumMg, 39300),
        transFatG: ok(n.transFatG, 100), energyKcal: ok(n.energyKcal, 950), fibreG: ok(n.fibreG, 100), proteinG: ok(n.proteinG, 100),
        addedSugarG: ok(n.addedSugarG, 100), fatG: ok(n.fatG, 100), carbsG: ok(n.carbsG, 100) });
    }

    // Food for babies and toddlers is not rated: the limits are for adults (the app's BabyFood.kt, same patterns).
    const BABY_BRANDS = /\b(cerelac|nestum|lactogen|nestogen|lactodex|similac|isomil|dexolac|zerolac|farex|aptamil|enfamil|enfagrow|nusobee|gerber|amulspray|bebe burp|nestl[eé] nan\b|nan ?(pro|excella ?pro|optipro|lo ?lac|[1-4]\b)|slurrp farm.*(cereal|porridge))/;
    const BABY_WORDS = /\b(infants?|toddlers?|newborns?|weaning|follow[- ]?(up|on) (formula|milk)|growing[- ]up (formula|milk))\b|\bbab(y|ies)\b(?! (corn|potato|carrot|spinach|palak|dill|onion|tomato|kale|beet|cucumber|brinjal|aubergine|mushroom|greens|leaf|leaves|radish|cabbage|gherkin|aloo|pak|bok))/;
    const BABY_MONTHS = /\b\d{1,2} ?(\+|-|–|to) ?(\d{1,2} ?)?\+? ?months?\b|\b\d{1,2} ?months? ?\+|\b(from|after) \d{1,2} ?months?\b/;
    const AGED = /\b(matured?|aged|cheese|cheddar|ham|vinegar)\b/;
    const isBaby = (title) => { const t = String(title || '').toLowerCase(); return BABY_BRANDS.test(t) || BABY_WORDS.test(t) || (BABY_MONTHS.test(t) && !AGED.test(t)); };

    /** The single assessment of one product (the app's Assessment.assess). */
    function assess({ ingredients, nutrients, title = '' }) {
      const ing = ingredients && ingredients.trim() ? ingredients : null;
      let n = nutrients ? sane(nutrients) : null;
      if (n && Drinks.isDrink(title, ing)) n = Object.assign({}, n, { liquid: true });
      const hasNumbers = !!n && [n.sugarG, n.satFatG, n.sodiumMg, n.transFatG, n.energyKcal].some(nn);
      const grey = (kind, quality = null) => ({ grade: 'GREY', kind, alerts: [], score: null, quality });
      if (isBaby(title)) return grey('BABY_FOOD');
      if (!ing && !hasNumbers) return grey('NO_DATA');
      const quality = ing ? Validator.validate(ing, title) : null;
      if (quality === 'NUTRITION_CONTAMINATION') return grey('DATA_QUALITY', quality);
      const alerts = flags(ing || '', n);
      if (!ing && !alerts.length) return grey('NO_DATA');
      if (quality) alerts.push({ id: Validator.ISSUES[quality][0], level: 0, priority: 0, headline: Validator.ISSUES[quality][1], detail: '', evidence: [], source: '' });
      const s = score(alerts, n);
      return { grade: s.grade, kind: ing ? 'RATED' : 'NUTRITION_ONLY', alerts, score: s, quality };
    }

    return { assess, flags, items, isDrink: (t, i) => Drinks.isDrink(t, i), threshold: T, dict };
  }

  /** Colour of a grade, as in the app: A green, B yellow, C/D orange, E red, unknown grey. */
  const COLOURS = { A: '#2E7D32', B: '#F9A825', C: '#F57C00', D: '#F57C00', E: '#D32F2F', GREY: '#9E9E9E' };
  const colourName = (g) => ({ A: 'green', B: 'yellow', C: 'orange', D: 'orange', E: 'red' })[g] || 'grey';

  const api = { create, items, fmt, ordinal, COLOURS, colourName };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.TsumiEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
