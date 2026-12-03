/* =========================================================
   v3.32 "Chronicle" — rule validation (design §9). Pure: STORY_SCHEMA + data in, { errors, warnings } out.
   Shared by the game (smoke), tools/story-editor.html (it loads this file) and Node (vm). An error blocks saving in the editor;
   a warning does not. Each entry: { id: ruleId | null, msg }.
   ========================================================= */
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
    const ctxVars = new Set(trig.ctx.filter(c => c.startsWith('$')).map(c => c.slice(1)));
    if (t.type === 'rule.scheduled') list.forEach(x => (x.effects || []).forEach(e => { if (e.type === 'schedule' && e.rule === id) { const src = T[x.trigger?.type]; (src?.ctx || []).forEach(c => c.startsWith('$') && ctxVars.add(c.slice(1))); } }));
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
        else if (assets && !assets.includes(f.img)) err(id, `art not found: ${f.img}`);
        if (!(f.text || []).length) warn(id, 'a frame without text');
        keys.push(...(f.text || []));
      }
      if (ins.epilogue) keys.push(ins.epilogue);
    } else if (ins.kind === 'note') {
      if (!['diary', 'brief', 'notebook'].includes(ins.channel)) err(id, `unknown note channel "${ins.channel}"`);
      if (ins.channel === 'notebook' && !ins.kid) err(id, 'a Notebook note needs a kid ($kid)');
      keys.push(ins.text || `sr.${id}.note`);
    } else err(id, `unknown insert "${ins.kind}"`);
    const subs = new Set([...SUBS_BASE, ...ctxVars]);
    for (const k of keys) for (const l of lang) {
      const s = tx[l]?.[k];
      if (typeof s !== 'string' || !s.trim()) { err(id, `no ${l.toUpperCase()} text for ${k}`); continue; }
      for (const m of s.matchAll(/\{(\w+)\}/g)) if (!subs.has(m[1])) err(id, `${l.toUpperCase()} ${k}: unknown substitution {${m[1]}}`);
    }
    // effects
    for (const e of r.effects || []) {
      const d = E[e.type], L = d?.limit || {};
      if (!d) { err(id, `unknown effect "${e.type}"`); continue; }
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
      if (e.type === 'gameOver' && ins.kind !== 'cutscene') err(id, 'gameOver works only after a cutscene');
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
