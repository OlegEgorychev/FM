/* =========================================================
   v3.32 "Chronicle" — rule validation (design §9). Pure: STORY_SCHEMA + data in, { errors, warnings } out.
   Shared by the game (smoke), tools/story-editor.html (it loads this file) and Node (vm). An error blocks saving in the editor;
   a warning does not. Each entry: { id: ruleId | null, msg }.
   ========================================================= */
/** v3.33: a cast selector string → { id, arg } ('query:top(kid.goalsSeason)' → { id: 'query:top', arg: 'kid.goalsSeason' };
    'npc:bailey' → { id: 'npc', arg: 'bailey' }; 'parent:kid' → { id: 'parent', arg: 'kid' }; '$kid' → { id: '$kid' }). null = malformed. */
const storySel = sel => {
  if (typeof sel !== 'string' || !sel) return null;
  let m = /^(query:\w+)\(([\w.]+)\)$/.exec(sel); if (m) return { id: m[1], arg: m[2] };
  m = /^(npc|parent|role):([\w]+)$/.exec(sel); if (m) return { id: m[1], arg: m[2] };
  return /^(\$\w+(\[0\])?|captain|query:witness)$/.test(sel) ? { id: sel, arg: null } : null;
};
const StoryValidate = (rules, text, { schema = STORY_SCHEMA, assets = null } = {}) => {
  const errors = [], warnings = [], err = (id, msg) => errors.push({ id, msg }), warn = (id, msg) => warnings.push({ id, msg });
  const T = Object.fromEntries(schema.triggers.map(t => [t.id, t])), F = Object.fromEntries(schema.facts.map(f => [f.id, f]));
  const E = Object.fromEntries(schema.effects.map(e => [e.id, e]));
  const ids = new Set(), list = Array.isArray(rules) ? rules : [];
  const lang = ['en', 'ru'], tx = text || {};
  const isDate = d => typeof d === 'string' && (/^\d\d-\d\d$/.test(d) || /^\d{4}-\d\d-\d\d$/.test(d));
  const factType = f => {
    if (F[f]) return F[f].type;
    const fam = schema.families.find(x => f.startsWith(x.prefix) && f.endsWith(x.suffix) && f.length > x.prefix.length + x.suffix.length);
    return fam ? fam.type : null;
  };
  const OP_ALIAS = { '==': '=', '≠': '!=', '≤': '<=', '≥': '>=', exists: 'is', 'not-exists': 'not' };
  const SUBS_BASE = ['kid', 'a', 'b', 'opp', 'score', 'coach', 'motm', 'prev'];
  for (const r of list) {
    const id = r?.id || null;
    if (!id || !/^[a-z][a-z0-9_]*$/.test(id)) { err(id, 'bad id (a-z, 0-9, _; starts with a letter)'); continue; }
    if (ids.has(id)) err(id, 'duplicate id'); ids.add(id);
    const t = r.trigger || {}, trig = T[t.type];
    if (!trig) { err(id, `unknown trigger "${t.type}"`); continue; }
    if (t.type === 'time.date' && !isDate(t.date)) err(id, 'time.date needs a date (MM-DD or YYYY-MM-DD)');
    if (t.type === 'time.window' && (!isDate(t.from) || !isDate(t.to) || t.from.length !== t.to.length)) err(id, 'time.window needs from / to in the same format');
    if (t.type === 'rep.change' && t.scale && !['board', 'parents', 'squad'].includes(t.scale)) err(id, `unknown scale "${t.scale}"`);
    if (t.type === 'story.found' && t.story && !(schema.sift || []).some(p => p.id === t.story)) err(id, `unknown story "${t.story}"`);   // v3.34
    const ctxVars = new Set(trig.ctx.filter(c => c.startsWith('$')).map(c => c.slice(1)));
    // v3.33: the cast — slots become context vars ($friend) and substitutions ({friend})
    const slots = r.insert?.cast || {}, slotNames = Object.keys(slots), seen = [];
    const maxSlots = typeof STORY_RT !== 'undefined' ? STORY_RT.MAX_SLOTS : 4;
    if (slotNames.length > maxSlots) err(id, `more than ${maxSlots} cast slots`);
    if (t.type === 'rule.scheduled') list.forEach(x => (x.effects || []).forEach(e => { if (e.type === 'schedule' && e.rule === id) { const src = T[x.trigger?.type]; (src?.ctx || []).forEach(c => c.startsWith('$') && ctxVars.add(c.slice(1))); } }));
    for (const name of slotNames) {
      const def = slots[name] || {}, sel = storySel(def.sel), sd = sel && (schema.selectors || []).find(x => x.id === sel.id);
      if (!/^[a-z][a-z0-9_]*$/.test(name)) err(id, `bad slot name "${name}"`);
      if (!sel || !sd) err(id, `slot ${name}: unknown selector "${def.sel}"`);
      else {
        if (sd.ctx && !ctxVars.has(sd.ctx.slice(1))) err(id, `slot ${name}: trigger ${t.type} brings no ${sd.ctx}`);
        if (sd.arg === 'slot' && !seen.includes(sel.arg) && !ctxVars.has(sel.arg)) err(id, `slot ${name}: "${sel.arg}" is not an earlier slot`);
        if (sd.arg === 'fact' && (F[sel.arg]?.scope !== 'kid' || F[sel.arg]?.type !== 'number')) err(id, `slot ${name}: "${sel.arg}" is not a number kid fact`);
        if (sd.arg === 'npc' && !schema.npcs.some(n => n.id === sel.arg)) err(id, `slot ${name}: no NPC "${sel.arg}"`);
        if (sd.arg === 'role' && !(schema.roles || []).some(x => x.id === sel.arg)) err(id, `slot ${name}: no story role "${sel.arg}"`);   // v3.34
      }
      for (const f of def.filter || []) if (!(schema.slotFilters || []).some(x => x.id === f)) err(id, `slot ${name}: unknown filter "${f}"`);
      const oe = def.onEmpty || 'drop';
      if (oe !== 'drop' && !(oe.startsWith('fallback:') && seen.includes(oe.slice(9)))) err(id, `slot ${name}: "if empty" must be drop or fallback:<an earlier slot>`);
      seen.push(name);
    }
    for (const n of slotNames) ctxVars.add(n);
    // conditions
    const walk = n => {
      if (!n) return;
      if (Array.isArray(n)) { n.forEach(walk); return; }
      if (n.all || n.any) { (n.all || n.any).forEach(walk); return; }
      if (n.not) { walk(n.not); return; }
      if (!n.f) { err(id, 'empty condition'); return; }
      const op = OP_ALIAS[n.op] || n.op || 'is';
      if (n.f[0] === '$') { if (!ctxVars.has(n.f.slice(1))) err(id, `trigger ${t.type} brings no ${n.f}`); return; }
      const ty = factType(n.f);
      if (!ty) { err(id, `unknown fact "${n.f}"`); return; }
      if (!schema.ops[ty].includes(op)) err(id, `operator "${n.op}" does not fit ${n.f} (${ty})`);
      const sc = F[n.f]?.scope;
      if (sc === 'kid' && !n.of) err(id, `${n.f} needs "of" (a kid: $kid …)`);
      if (sc === 'pair' && (!Array.isArray(n.of) || n.of.length !== 2)) err(id, `${n.f} needs "of" = a pair ($a, $b)`);
      for (const o of [].concat(n.of || [])) if (typeof o === 'string' && o[0] === '$' && !ctxVars.has(o.slice(1))) err(id, `trigger ${t.type} brings no ${o}`);
      if (ty === 'enum' && n.v !== undefined && F[n.f]) for (const v of [].concat(n.v)) if (!F[n.f].options.includes(v)) err(id, `${n.f}: "${v}" is not one of ${F[n.f].options.join(' / ')}`);
      if (ty === 'number' && n.v !== undefined && typeof n.v !== 'number') err(id, `${n.f}: the value must be a number`);
    };
    walk(r.if);
    const rk = r.repeat?.kind || 'once';
    if (!['once', 'season', 'days', 'always'].includes(rk)) err(id, `unknown repeat "${rk}"`);
    if (rk === 'days' && !(r.repeat.days >= 1)) err(id, 'repeat every N days needs N ≥ 1');
    // insert + texts
    const ins = r.insert || {}, keys = [];
    if (ins.kind === 'cutscene') {
      if (!Array.isArray(ins.frames) || !ins.frames.length) err(id, 'a cutscene needs at least one frame');
      for (const f of ins.frames || []) {
        if (!f.img) err(id, 'a frame needs art');
        else if (f.img[0] === '@') { if (typeof ART_POOLS !== 'undefined' && !ART_POOLS[f.img.slice(1)]) err(id, `unknown place: ${f.img}`); }   // v3.34
        else if (assets && !assets.includes(f.img)) err(id, `art not found: ${f.img}`);
        if (f.daypart && !['morning', 'day', 'evening', 'night'].includes(f.daypart)) err(id, `unknown part of the day "${f.daypart}"`);
        if (!(f.text || []).length) warn(id, 'a frame without text');
        keys.push(...(f.text || []));
      }
      if (ins.epilogue) keys.push(ins.epilogue);
    } else if (ins.kind === 'dialogue') {   // v3.33 (spec §2.1, §2.5)
      if (ins.bg && (ins.bg[0] !== '@' || (typeof ART_POOLS !== 'undefined' && !ART_POOLS[ins.bg.slice(1)]))) err(id, `dialogue background must be a known place: ${ins.bg}`);   // v3.34
      const RT = typeof STORY_RT !== 'undefined' ? STORY_RT : { MAX_NODES: 4, MAX_CHOICES: 4 };
      const nodes = Array.isArray(ins.nodes) ? ins.nodes : [], nid = nodes.map(n => n?.id);
      if (!nodes.length) err(id, 'a dialogue needs at least one node');
      if (nodes.length > RT.MAX_NODES) err(id, `more than ${RT.MAX_NODES} nodes`);
      if (new Set(nid).size !== nid.length) err(id, 'duplicate node id');
      const who = x => slotNames.includes(x) || ctxVars.has(x);
      for (const n of nodes) {
        const nm = `node ${n?.id}`;
        if (!/^[a-z][a-z0-9_]*$/.test(n?.id || '')) err(id, `bad node id "${n?.id}"`);
        if (!who(n.speaker)) err(id, `${nm}: speaker "${n.speaker}" is not a cast slot`);
        const vs = Array.isArray(n.variants) ? n.variants : [];
        if (!vs.some(v => !v.if)) err(id, `${nm}: needs a variant without conditions`);
        for (const v of vs) {
          if (v.speaker && !who(v.speaker)) err(id, `${nm}: speaker "${v.speaker}" is not a cast slot`);
          walk(v.if);
          if (!v.text) err(id, `${nm}: a variant without text`); else keys.push(v.text);
        }
        const cs = Array.isArray(n.choices) ? n.choices : [];
        if (!cs.length) err(id, `${nm}: needs at least one button`);
        if (cs.length > RT.MAX_CHOICES) err(id, `${nm}: more than ${RT.MAX_CHOICES} buttons`);
        for (const c of cs) {
          if (!c.text) err(id, `${nm}: a button without text`); else keys.push(c.text);
          if (c.tone && !['red', 'gray', 'green'].includes(c.tone)) err(id, `${nm}: unknown tone "${c.tone}"`);
          if (c.ap != null && !(Number.isInteger(c.ap) && c.ap >= 0 && c.ap <= 2)) err(id, `${nm}: AP must be 0–2`);
          if (c.cost != null && !(c.cost >= 0 && c.cost <= 300)) err(id, `${nm}: price must be $0–300`);
          if (c.next != null && !nid.includes(c.next)) err(id, `${nm}: next "${c.next}" is not a node`);
          for (const e of c.effects || []) checkEffect(e, `${nm}: `);
        }
      }
      const seenN = new Set(), stack = nodes.length ? [nodes[0].id] : [];
      while (stack.length) { const x = stack.pop(); if (seenN.has(x)) continue; seenN.add(x); for (const c of nodes.find(n => n.id === x)?.choices || []) if (c.next) stack.push(c.next); }
      for (const x of nid) if (!seenN.has(x)) err(id, `node ${x} is never reached`);
    } else if (ins.kind === 'note') {
      if (!['diary', 'brief', 'notebook'].includes(ins.channel)) err(id, `unknown note channel "${ins.channel}"`);
      if (ins.channel === 'notebook' && !ins.kid) err(id, 'a Notebook note needs a kid ($kid)');
      keys.push(ins.text || `sr.${id}.note`);
    } else err(id, `unknown insert "${ins.kind}"`);
    const subs = new Set([...SUBS_BASE, ...ctxVars, ...(ins.kind === 'dialogue' ? ['speaker'] : [])]);
    for (const k of keys) for (const l of lang) {
      const s = tx[l]?.[k];
      if (typeof s !== 'string' || !s.trim()) { err(id, `no ${l.toUpperCase()} text for ${k}`); continue; }
      for (const m of s.matchAll(/\{(\w+)\}/g)) if (!subs.has(m[1])) err(id, `${l.toUpperCase()} ${k}: unknown substitution {${m[1]}}`);
    }
    // effects (and every dialogue button's effects — checkEffect is hoisted for them)
    for (const e of r.effects || []) checkEffect(e, '');
    function checkEffect(e, at) {
      const d = E[e.type], L = d?.limit || {}, err = (i, m) => errors.push({ id: i, msg: at + m });
      if (!d) { err(id, `unknown effect "${e.type}"`); return; }
      const by = Math.abs(Number(e.by) || 0);
      if (e.type === 'morale' && by > (e.who === 'all' ? L.all : L.kid)) err(id, `morale ${e.by} is over the limit ±${e.who === 'all' ? L.all : L.kid}`);
      if (['bond', 'rep', 'money'].includes(e.type) && by > L.abs) err(id, `${e.type} ${e.by} is over the limit ±${L.abs}`);
      if (e.type === 'rep' && !['board', 'parents', 'squad'].includes(e.scale)) err(id, `unknown scale "${e.scale}"`);
      if ((e.type === 'flag' || e.type === 'count') && !/^[a-z][a-z0-9_]*$/.test(e.name || '')) err(id, `${e.type}: bad name "${e.name}"`);
      if (e.type === 'schedule') {
        if (!list.some(x => x.id === e.rule)) err(id, `schedule: no rule "${e.rule}"`);
        else if (list.find(x => x.id === e.rule).trigger?.type !== 'rule.scheduled') warn(id, `schedule: "${e.rule}" is not a rule.scheduled rule — it will never run from here`);
        if (!(Math.round(e.days) >= (L.min || 1))) err(id, 'schedule needs N ≥ 1 days');
      }
      if (e.type === 'gameOver' && (ins.kind !== 'cutscene' || at)) err(id, 'gameOver works only after a cutscene');
    }
  }
  // a chain of rule.done without a delay must not loop (A → B → A the same day)
  const next = id => list.filter(x => x.trigger?.type === 'rule.done' && (!x.trigger.rule || x.trigger.rule === id)).map(x => x.id);
  for (const r of list) {
    const seen = new Set(), stack = [...next(r.id)];
    while (stack.length) { const x = stack.pop(); if (x === r.id) { err(r.id, 'a rule.done chain loops back without a delay (use "schedule")'); break; } if (!seen.has(x)) { seen.add(x); stack.push(...next(x)); } }
  }
  for (const l of lang) for (const k of Object.keys(tx[l] || {})) if (!k.startsWith('sr.')) warn(null, `${l}: text key ${k} is not sr.*`);
  return { errors, warnings };
};

/* v3.34 part 2: ART_POOLS — every place has exactly one `base`; tiers base | mood | rare; a file missing from assets/ is an error,
   unless the entry is `todo` (drawn later — a warning); conditions only use known facts / families / $ctx. → { errors, warnings } */
const ArtValidate = (pools, assets, { schema = STORY_SCHEMA } = {}) => {
  const errors = [], warnings = [], ids = new Set(schema.facts.map(f => f.id));
  const known = f => f[0] === '$' || ids.has(f) || schema.families.some(x => f.startsWith(x.prefix) && f.endsWith(x.suffix) && f.length > x.prefix.length + x.suffix.length);
  const walk = (place, n) => { if (!n) return; if (Array.isArray(n)) return n.forEach(x => walk(place, x)); if (n.all || n.any) return walk(place, n.all || n.any); if (n.not) return walk(place, n.not); if (n.f && !known(n.f)) errors.push({ id: place, msg: `unknown fact ${n.f}` }); };
  for (const [place, pool] of Object.entries(pools || {})) {
    const bases = pool.filter(e => e.tier === 'base');
    if (bases.length !== 1) errors.push({ id: place, msg: `needs exactly one base (has ${bases.length})` });
    if (pool.filter(e => e.stand).length > 1) errors.push({ id: place, msg: 'more than one stand-in base' });
    for (const e of pool) {
      if (!['base', 'mood', 'rare'].includes(e.tier)) errors.push({ id: place, msg: `unknown tier "${e.tier}" (${e.img})` });
      if (e.tier === 'mood' && !e.if) errors.push({ id: place, msg: `a mood picture needs conditions (${e.img})` });
      if (assets && !assets.includes(e.img)) (e.todo ? warnings : errors).push({ id: place, msg: `art not in assets/: ${e.img}` + (e.todo ? ' (todo)' : '') });
      walk(place, e.if);
    }
  }
  return { errors, warnings };
};

/* v3.32: the one way 05e-story-rules.js is written (tools/story-editor.html; smoke checks the shipped file round-trips).
   Canonical key order, rules sorted by id, texts sorted by key, 2-space JSON → readable git diffs. */
const StoryFormat = {
  RULE: ['id', 'name', 'tags', 'trigger', 'if', 'repeat', 'prio', 'insert', 'effects'],
  TRIGGER: ['type', 'date', 'from', 'to', 'scale', 'rule', 'event'],
  LEAF: ['f', 'of', 'op', 'v'],
  REPEAT: ['kind', 'days'],
  CUTSCENE: ['kind', 'cast', 'frames', 'epilogue'], FRAME: ['img', 'daypart', 'pan', 'text'],
  NOTE: ['kind', 'cast', 'channel', 'text', 'kid'],
  DIALOGUE: ['kind', 'cast', 'bg', 'nodes'], NODE: ['id', 'speaker', 'variants', 'choices'], VARIANT: ['if', 'speaker', 'text'],
  CHOICE: ['id', 'text', 'tone', 'ap', 'cost', 'effects', 'next'],
  SLOT: ['sel', 'filter', 'onEmpty'],
  EFFECT: ['type', 'name', 'on', 'who', 'a', 'b', 'scale', 'by', 'rule', 'days', 'ending'],
  pick(o, keys) { const r = {}; for (const k of keys) if (o && o[k] !== undefined && o[k] !== null && o[k] !== '') r[k] = o[k]; return r; },
  cond(n) {
    if (!n) return n;
    if (Array.isArray(n)) return n.map(x => this.cond(x));
    if (n.all) return { all: n.all.map(x => this.cond(x)) };
    if (n.any) return { any: n.any.map(x => this.cond(x)) };
    if (n.not) return { not: this.cond(n.not) };
    return this.pick(n, this.LEAF);
  },
  rule(r) {
    const o = this.pick({ ...r, tags: r.tags?.length ? r.tags : undefined }, this.RULE);
    if (o.trigger) o.trigger = this.pick(o.trigger, this.TRIGGER);
    if (o.if) o.if = this.cond(o.if);
    if (o.repeat) o.repeat = this.pick(o.repeat, this.REPEAT);
    if (o.insert) {
      o.insert = o.insert.kind === 'cutscene'
        ? { ...this.pick(o.insert, this.CUTSCENE), frames: (o.insert.frames || []).map(f => this.pick(f, this.FRAME)) }
        : o.insert.kind === 'dialogue' ? { ...this.pick(o.insert, this.DIALOGUE), nodes: (o.insert.nodes || []).map(n => ({ ...this.pick(n, this.NODE),
          variants: (n.variants || []).map(v => this.pick({ ...v, if: v.if ? this.cond(v.if) : undefined }, this.VARIANT)),
          choices: (n.choices || []).map(c => this.pick({ ...c, effects: (c.effects || []).map(e => this.pick(e, this.EFFECT)) }, this.CHOICE)) })) }
        : this.pick(o.insert, this.NOTE);
      if (o.insert.cast) o.insert.cast = Object.fromEntries(Object.entries(o.insert.cast).map(([k, d]) => [k, this.pick({ ...d, filter: d.filter?.length ? d.filter : undefined }, this.SLOT)]));
    }
    o.effects = (r.effects || []).map(e => this.pick(e, this.EFFECT));
    return o;
  },
  data(rules, text) {
    const sortObj = o => Object.fromEntries(Object.keys(o || {}).sort().map(k => [k, o[k]]));
    return { rules: [...rules].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0).map(r => this.rule(r)), text: { en: sortObj(text?.en), ru: sortObj(text?.ru) } };
  },
  HEADER: '/* generated by tools/story-editor.html — do not edit by hand (v3.32).\n'
    + '   STORY_RULES: the author\'s rules ("WHEN → IF → THEN"), STORY_TEXT: their lines, merged into I18N as sr.<id>.*.\n'
    + '   The JSON between the markers is what the editor reads and writes. */\n',
  /** The whole file text of src/js/05e-story-rules.js. */
  file(rules, text) {
    return this.HEADER + 'const STORY_DATA = /*@story-data-begin*/' + JSON.stringify(this.data(rules, text), null, 2) + '/*@story-data-end*/;\n'
      + 'const STORY_RULES = STORY_DATA.rules;\nconst STORY_TEXT = STORY_DATA.text;\n';
  },
  /** Reads the data back from the file text (null if the markers are missing or the JSON is broken). */
  parse(src) {
    const m = /\/\*@story-data-begin\*\/([\s\S]*)\/\*@story-data-end\*\//.exec(src || '');
    try { return m ? JSON.parse(m[1]) : null; } catch (e) { return null; }
  },
};

/* v3.34 part 7: the rules' texts as rows of the Notion database «Тексты игры (пул фраз)» (GDD v2 §16) — CSV + a Markdown table.
   Columns = the database's own (checked 15.12): Ключ, RU, EN, Категория, Экран, Пул, Говорит, Условие, Заметки, Версия, Статус.
   Категория: Кат-сцена (frames, epilogue) · Диалог (lines, buttons) · Заметка (notes). Пул: story.<first part of the rule id> (story.r7,
   story.injured — as the rows already in Notion). Говорит: by the speaking slot's selector (kid → Ребёнок, parent → Родитель,
   NPC → Взрослый / Совет); buttons, notes and cutscenes → Тренер (мысли). Условие: only what maps onto the database's fixed options
   ($res → Победа / Ничья / Поражение, kid.morale → Высокая / Низкая мораль); the exact conditions go into Заметки as text. */
const StoryTexts = {
  COLS: ['Ключ', 'RU', 'EN', 'Категория', 'Экран', 'Пул', 'Говорит', 'Условие', 'Заметки', 'Версия', 'Статус'],
  CHANNEL: { diary: 'Дневник', brief: 'Сводка', notebook: 'Блокнот' },
  BOARD: ['bailey', 'maggie'],
  RES: { W: 'Победа', D: 'Ничья', L: 'Поражение' },
  /** A condition tree as one readable line. */
  cond(n) {
    if (!n) return '';
    if (Array.isArray(n)) n = { all: n };
    if (n.all) return n.all.map(x => this.cond(x)).filter(Boolean).join(' и ');
    if (n.any) { const p = n.any.map(x => this.cond(x)).filter(Boolean); return p.length > 1 ? '(' + p.join(' или ') + ')' : p[0] || ''; }
    if (n.not) return n.not.f && (!n.not.op || n.not.op === 'is' || n.not.op === 'exists') ? `${n.not.f} not` : 'не ' + this.cond(n.not);
    if (!n.f) return '';
    const v = n.v === undefined ? '' : ' ' + (Array.isArray(n.v) ? n.v.join('/') : String(n.v));
    return `${n.f}${n.of ? '(' + [].concat(n.of).join(',') + ')' : ''} ${n.op || 'is'}${v}`.trim();
  },
  /** The fixed «Условие» options a condition tree implies (only plain "all" leaves; an "any" / "not" is left to Заметки). */
  tags(n, out = new Set()) {
    if (!n) return out;
    if (Array.isArray(n)) { n.forEach(x => this.tags(x, out)); return out; }
    if (n.all) { n.all.forEach(x => this.tags(x, out)); return out; }
    if (n.f === '$res') for (const v of [].concat(n.op === 'in' ? n.v : n.op === '=' || n.op === '==' ? [n.v] : [])) if (this.RES[v]) out.add(this.RES[v]);
    if (n.f === 'kid.morale' && typeof n.v === 'number') out.add(n.op?.startsWith('>') ? 'Высокая мораль' : n.op?.startsWith('<') ? 'Низкая мораль' : null);
    out.delete(null);
    return out;
  },
  speaker(r, slot, schema) {
    const def = r.insert?.cast?.[slot];
    if (!def) return 'Тренер (мысли)';
    const sel = typeof storySel === 'function' ? storySel(def.sel) : null, id = sel?.id || def.sel;
    if (id === 'npc') return this.BOARD.includes(sel?.arg) ? 'Совет' : 'Взрослый';
    if (id === 'parent') return 'Родитель';
    return (schema.selectors || []).find(x => x.id === id)?.kind === 'kid' ? 'Ребёнок' : 'Взрослый';
  },
  /** → [{ Ключ, RU, EN, … }] for every text of every rule, in file order. */
  rows(rules, text, { version = '', schema = STORY_SCHEMA } = {}) {
    const out = [], T = k => ({ RU: text?.ru?.[k] || '', EN: text?.en?.[k] || '' });
    const add = (r, key, o, ifs) => {
      const c = ifs.map(x => this.cond(x)).filter(Boolean).join(' · ');
      out.push({ 'Ключ': key, ...T(key), 'Категория': o.cat, 'Экран': o.screen, 'Пул': 'story.' + String(r.id).split('_')[0], 'Говорит': o.who || 'Тренер (мысли)',
        'Условие': [...this.tags(ifs)].join(', '), 'Заметки': [r.id, o.what, c && 'условия: ' + c].filter(Boolean).join(' · '),
        'Версия': version ? 'v' + String(version).replace(/^v/, '') : '', 'Статус': 'В игре' });
    };
    for (const r of [...rules].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) {
      const ins = r.insert || {}, rif = r.if ? [r.if] : [];
      if (ins.kind === 'cutscene') {
        (ins.frames || []).forEach((f, i) => (f.text || []).forEach((k, j) => add(r, k, { cat: 'Кат-сцена', screen: `Кат-сцена · кадр ${i + 1}${f.img ? ' (' + String(f.img).replace('assets/', '') + ')' : ''}`, what: `строка ${j + 1}` }, rif)));
        if (ins.epilogue) add(r, ins.epilogue, { cat: 'Кат-сцена', screen: 'Конец сезона', what: 'эпилог' }, rif);
      } else if (ins.kind === 'dialogue') {
        for (const nd of ins.nodes || []) {
          (nd.variants || []).forEach((v, j) => add(r, v.text, { cat: 'Диалог', screen: `Диалог · узел ${nd.id}`, what: `реплика ${j + 1}`, who: this.speaker(r, v.speaker || nd.speaker, schema) }, [...rif, ...(v.if ? [v.if] : [])]));
          (nd.choices || []).forEach((c, j) => add(r, c.text, { cat: 'Диалог', screen: `Диалог · узел ${nd.id}`, what: `кнопка тренера ${j + 1}${c.next ? ' → ' + c.next : ''}` }, rif));
        }
      } else if (ins.kind === 'note') add(r, ins.text || `sr.${r.id}.note`, { cat: 'Заметка', screen: this.CHANNEL[ins.channel] || ins.channel || 'Дневник', what: 'заметка' }, rif);
    }
    return out;
  },
  csv(rows) {
    const q = v => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    return [this.COLS.join(','), ...rows.map(r => this.COLS.map(c => q(r[c])).join(','))].join('\r\n') + '\r\n';
  },
  md(rows) {
    const c = v => String(v ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
    return `| ${this.COLS.join(' | ')} |\n|${this.COLS.map(() => '---').join('|')}|\n` + rows.map(r => `| ${this.COLS.map(k => c(r[k])).join(' | ')} |`).join('\n') + '\n';
  },
};
