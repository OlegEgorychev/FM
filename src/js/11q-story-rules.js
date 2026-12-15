/* =========================================================
   v3.32 "Chronicle" — the story rules runtime (spec claude/spec-v3.32-hronika.md §2.5–2.6, design §5–7).
   A rule (STORY_RULES, data written by tools/story-editor.html):
     { id, name, tags, trigger: { type, date?, from?, to?, scale?, rule? }, if: { all | any | not | f… }, repeat: { kind, days? },
       prio, insert: { kind: 'cutscene', frames: [{ img, pan, text: [keys] }], epilogue? } | { kind: 'note', channel, text, kid? },
       effects: [{ type, … }] }
   Flow: GameState.signal → StoryRules.onSignal → rules with this trigger (index by type) → repeat → conditions → state.story.queue.
   Notes are applied at once (STORY_RT.MAX_NOTES_DAY a day). Cutscenes (MAX_SCENES_DAY) are played by StoryPlayer from
   EventEngine.roll() — the same slot as an event, so the day loop stops and no random event comes that day.
   A queued rule waits STORY_RT.QUEUE_DAYS days; its conditions are checked again when it is played. No RNG anywhere.
   ========================================================= */
/* the rules' lines become I18N keys (sr.<id>.*) */
for (const lang of Object.keys(STORY_TEXT)) if (I18N[lang]) Object.assign(I18N[lang], STORY_TEXT[lang]);

const StoryRules = {
  rules: STORY_RULES,
  _index: null,
  /** Tests / DEBUG: run with another rule list (null = the shipped STORY_RULES). */
  use(rules) { this.rules = rules || STORY_RULES; this._index = null; },
  rule(id) { return this.rules.find(r => r.id === id) || null; },
  /** Rules by trigger type (time.window rules are checked on time.date). */
  byType(type) {
    if (!this._index) {
      this._index = {};
      for (const r of this.rules) { const t = r.trigger?.type === 'time.window' ? 'time.date' : r.trigger?.type; if (t) (this._index[t] ||= []).push(r); }
    }
    return this._index[type] || [];
  },
  st(s) {
    const st = s.story || (s.story = GameState.freshStory());
    const d = s.calendar?.date || '';
    if (!st.today || st.today.d !== d) st.today = { d, scenes: 0, notes: 0 };
    return st;
  },
  kindOf(r) { return ['cutscene', 'dialogue'].includes(r?.insert?.kind) ? 'scene' : 'note'; },   // v3.33: a dialogue takes the scene slot

  /* ---------- signal → queue ---------- */
  onSignal(s, type, ctx = {}) {
    if (!this.rules.length) return;
    const date = s.calendar?.date;
    if (!date) return;
    const st = this.st(s), cands = this.byType(type);
    if (!cands.length && type !== 'time.date' && !st.queue.length) return;
    s.facts(true);   // fresh facts once per signal (money, morale … change without a chronicle entry)
    if (type === 'time.date') this.morning(s, ctx.date || date);
    for (const r of cands) this.consider(s, r, type, ctx, date);
    this.flushNotes(s);
  },
  /** A new date: stale queue entries drop, scheduled rules come due (rule.scheduled, only the targeted rule). */
  morning(s, date) {
    const st = this.st(s);
    st.queue = st.queue.filter(q => isoDays(q.due, date) <= STORY_RT.QUEUE_DAYS);
    const due = st.sched.filter(e => e.at <= date);
    if (!due.length) return;
    st.sched = st.sched.filter(e => e.at > date);
    for (const e of due) { const r = this.rule(e.id); if (r) this.consider(s, r, 'rule.scheduled', { ...(e.ctx || {}), from: e.from }, date, true); }
  },
  /** Does the trigger fit (dates, windows, scale, rule)? Returns { ok, fallback }. */
  triggerFits(r, type, ctx, date, targeted) {
    const t = r.trigger || {};
    if (t.type === 'rule.scheduled') return { ok: targeted };
    if (targeted) return { ok: false };
    const md = d => d.length > 5 ? d.slice(5) : d;   // 'MM-DD' = every year, 'YYYY-MM-DD' = that day only
    const on = (d, x) => !!x && (x.length > 5 ? d === x : md(d) === x);
    if (t.type === 'time.date') return { ok: on(ctx.date || date, t.date) };
    if (t.type === 'time.window') {
      const d = ctx.date || date, from = t.from, to = t.to;
      if (!from || !to) return { ok: false };
      const full = from.length > 5;
      const k = full ? d : md(d), a = full ? from : md(from), b = full ? to : md(to);
      const inside = a <= b ? k >= a && k <= b : k >= a || k <= b;   // a window over New Year
      return { ok: inside, fallback: inside && k === b };
    }
    if (t.type === 'rep.change' && t.scale && t.scale !== ctx.scale) return { ok: false };
    if (t.type === 'event.choice' && t.event && t.event !== ctx.event) return { ok: false };   // v3.33
    if (t.type === 'story.found' && t.story && t.story !== ctx.story) return { ok: false };   // v3.34
    if (t.type === 'rule.done' && (ctx.rule === r.id || (t.rule && t.rule !== ctx.rule))) return { ok: false };
    return { ok: t.type === type };
  },
  /** Repeat: once per game / per season / not more often than every N days / always. */
  repeatOk(s, r, date) {
    const fired = s.story.fired[r.id] || [], last = fired[fired.length - 1], k = r.repeat?.kind || 'once';
    if (k === 'always') return true;
    if (k === 'season') { const from = s.seasonStartDate?.() || `${s.season}-07-01`; return !fired.some(d => d >= from); }
    if (k === 'days') return !last || isoDays(last, date) >= Math.max(1, r.repeat.days || 1);
    return !fired.length;
  },
  consider(s, r, type, ctx, date, targeted = false) {
    const st = s.story;
    const fit = this.triggerFits(r, type, ctx, date, targeted);
    if (!fit.ok || st.queue.some(q => q.id === r.id) || !this.repeatOk(s, r, date)) return false;
    if (type === 'rule.done' && (st.fired[r.id] || []).includes(date)) return false;   // a chain never loops back the same day
    const c = { ...ctx };
    if (fit.fallback) c.fallback = true;
    if (!c.daypart) c.daypart = StoryRules.daypartOf(type);   // v3.34: match.end → evening, time.* → morning, else day
    const cast = this.castFor(s, r, c, date);   // v3.33: who plays it — chosen once, stored with the queue entry
    if (!cast) return false;
    Object.assign(c, cast);
    if (!fit.fallback && !this.test(s, r.if, c)) return false;   // (a window keeps trying every morning; its last day is the fallback)
    st.queue.push({ id: r.id, ctx: c, cast, due: date, prio: r.prio ?? 50, kind: this.kindOf(r), fb: !!fit.fallback });
    return true;
  },

  /* ---------- v3.33 cast: slots filled by selectors ---------- */
  /** { slot: kidId | 'npc:<id>' | 'parent:<kidId>' } for r.insert.cast, {} without a cast, null = a slot stayed empty (the rule is skipped). */
  castFor(s, r, ctx, date = s.calendar?.date) {
    const slots = r.insert?.cast;
    if (!slots || !Object.keys(slots).length) return {};
    const out = {}, used = new Set();
    for (const [name, def] of Object.entries(slots)) {
      let v = this.pick(s, r, name, def, ctx, out, used, date);
      if (v == null && def.onEmpty?.startsWith('fallback:')) v = out[def.onEmpty.slice(9)] ?? null;
      if (v == null) return null;   // 'drop' (the default): no rule today
      out[name] = v;
      if (s.player(v)) used.add(v);
    }
    return out;
  },
  /** One slot: the candidates by the selector, then the filters; different slots never get the same kid. */
  pick(s, r, name, def, ctx, cast, used, date) {
    const sel = storySel(def.sel);
    if (!sel) return null;
    const kidOf = slot => cast[slot] ?? ctx[slot];
    let ids = [];
    if (sel.id[0] === '$') { const k = sel.id.slice(1).replace('[0]', ''); const v = ctx[k]; ids = [Array.isArray(v) ? v[0] : v]; }
    else if (sel.id === 'captain') ids = [s.duties?.captain];
    else if (sel.id === 'role') ids = [s.story?.roles?.[sel.arg]];   // v3.34: an orphaned / unassigned role = an empty slot
    else if (sel.id === 'npc') return STORY_SCHEMA.npcs.some(n => n.id === sel.arg) ? 'npc:' + sel.arg : null;
    else if (sel.id === 'parent') { const k = kidOf(sel.arg); return s.player(k) ? 'parent:' + k : null; }
    else if (sel.id === 'query:bestFriend' || sel.id === 'query:enemy') {
      const k = kidOf(sel.arg); if (!s.player(k) || !s.bonds) return null;
      const ok = sel.id === 'query:bestFriend' ? ['best', 'mates'] : ['cold', 'war'], sign = sel.id === 'query:bestFriend' ? -1 : 1;
      ids = s.squad.filter(p => p.id !== k).map(p => ({ id: p.id, v: s.bondV(k, p.id) })).filter(x => ok.includes(bondBand(x.v)))
        .sort((a, b) => sign * (a.v - b.v) || (a.id < b.id ? -1 : 1)).map(x => x.id);
    }
    else if (sel.id === 'query:top' || sel.id === 'query:bottom') {
      const sign = sel.id === 'query:top' ? -1 : 1;
      ids = s.squad.map(p => ({ id: p.id, v: s.factOf(p.id, sel.arg) })).filter(x => typeof x.v === 'number')
        .sort((a, b) => sign * (a.v - b.v) || (a.id < b.id ? -1 : 1)).map(x => x.id);
    }
    else if (sel.id === 'query:witness') {
      const rnd = seeded(date + '#sr#' + r.id + '#' + name);
      ids = s.squad.filter(p => p.available && !p.absentToday).map(p => ({ id: p.id, k: rnd() })).sort((a, b) => a.k - b.k).map(x => x.id);
    }
    const f = def.filter || [];
    return ids.find(id => {
      const p = s.player(id);
      return p && !used.has(id) && (!f.includes('present') || (p.available && !p.absentToday)) && (!f.includes('fit') || !(p.injuryDays > 0));
    }) ?? null;
  },
  /** The stored cast is still playable (kids still in the squad). */
  castOk(s, q) { return Object.values(q.cast || {}).every(v => typeof v !== 'string' || v.startsWith('npc:') || !!s.player(v.startsWith('parent:') ? v.slice(7) : v)); },

  /* ---------- conditions (data): { all: [] } · { any: [] } · { not: node } · { f, op, v, of } ---------- */
  test(s, node, ctx) {
    if (!node) return true;
    if (Array.isArray(node)) return node.every(n => this.test(s, n, ctx));
    if (node.all) return node.all.every(n => this.test(s, n, ctx));
    if (node.any) return !node.any.length || node.any.some(n => this.test(s, n, ctx));
    if (node.not) return !this.test(s, node.not, ctx);
    if (node.f) return this.leaf(s, node, ctx);
    return true;
  },
  /** '$kid' → the trigger's kid id; ['$a', '$b'] → a pair. */
  slot(x, ctx) { return Array.isArray(x) ? x.map(y => this.slot(y, ctx)) : typeof x === 'string' && x[0] === '$' ? ctx[x.slice(1)] : x; },
  /** v3.34: the part of the day a trigger happens in (a cutscene frame may override it). */
  daypartOf(type) { return type === 'match.end' ? 'evening' : /^time\./.test(type || '') || type === 'rule.scheduled' ? 'morning' : 'day'; },
  value(s, f, of, ctx) {
    if (f[0] === '$') return ctx[f.slice(1)];
    if (f === 'time.daypart' && ctx?.daypart) return ctx.daypart;   // v3.34
    return s.fact(f, of == null ? null : this.slot(of, ctx));
  },
  leaf(s, n, ctx) {
    const a = this.value(s, n.f, n.of, ctx), v = this.slot(n.v, ctx), op = n.op || 'exists';
    switch (op) {
      case '=': case '==': return a === v || (a != null && v != null && String(a) === String(v));
      case '!=': case '≠': return !(a === v || (a != null && v != null && String(a) === String(v)));
      case '<': return a != null && a < v;
      case '<=': case '≤': return a != null && a <= v;
      case '>': return a != null && a > v;
      case '>=': case '≥': return a != null && a >= v;
      case 'exists': case 'is': return !!a;
      case 'not-exists': case 'not': return !a;
      case 'in': return [].concat(v ?? []).some(x => x === a || String(x) === String(a));
      default: return false;
    }
  },

  /* ---------- playing ---------- */
  sorted(st, kind) { return st.queue.filter(q => q.kind === kind).sort((a, b) => b.prio - a.prio || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)); },
  /** Still valid when its turn comes? (a fallback / a deleted rule …) */
  stillOk(s, q) { const r = this.rule(q.id); return !!r && this.castOk(s, q) && (q.fb || this.test(s, r.if, q.ctx)); },
  flushNotes(s) {
    const st = this.st(s);
    for (const q of this.sorted(st, 'note')) {
      if (st.today.notes >= STORY_RT.MAX_NOTES_DAY) break;
      if (!this.stillOk(s, q)) { this.drop(st, q); continue; }
      this.mark(s, q);
      this.note(s, this.rule(q.id), q.ctx, q.cast);
      this.finish(s, q, { scene: false });
    }
  },
  /** The first due cutscene today (null = none / today's limit reached). Entries whose conditions broke are dropped. */
  nextScene(s) {
    const st = this.st(s);
    if (st.today.scenes >= STORY_RT.MAX_SCENES_DAY || !st.queue.some(q => q.kind === 'scene')) return null;
    s.facts(true);
    for (const q of this.sorted(st, 'scene')) { if (this.stillOk(s, q)) return q; this.drop(st, q); }
    return null;
  },
  sceneToday(s, date = s.calendar?.date) { const t = s.story?.today; return !!t && t.d === date && t.scenes > 0; },
  drop(st, q) { st.queue = st.queue.filter(x => x !== q); },
  /** Bookkeeping before the insert is shown: out of the queue, fired today, the day's counter. */
  mark(s, q) {
    const st = this.st(s), date = s.calendar.date;
    this.drop(st, q);
    if (q.dbg) return;   // DEBUG "Fire now": not a repeat, not the day's limit
    (st.fired[q.id] ||= []).push(date);
    if (st.fired[q.id].length > 50) st.fired[q.id].splice(0, st.fired[q.id].length - 50);
    if (q.kind === 'scene') st.today.scenes++; else st.today.notes++;
  },
  /** After the insert: effects, then rule.done. Returns the gameOver ending id (cutscenes only) or null. */
  finish(s, q, { scene }) {
    const r = this.rule(q.id);
    const ending = r ? this.effects(s, r, q.ctx, { scene }) : null;
    s.signal('rule.done', { rule: q.id, choice: null });
    return ending;
  },

  /* ---------- v3.33 dialogues (spec §2.1, §3.1) ---------- */
  /** Condition leaves in a node (the "precision" of a variant). */
  leaves(n) { return !n ? 0 : Array.isArray(n) ? n.reduce((a, x) => a + this.leaves(x), 0) : n.all || n.any ? this.leaves(n.all || n.any) : n.not ? this.leaves(n.not) : n.f ? 1 : 0; },
  /** The line of a node: every condition holds → most leaves → longest unsaid (story.said) → seeded(date+rule+node). Returns { i, v, why }. */
  variant(s, r, node, ctx, date = s.calendar?.date) {
    const said = s.story?.said || {}, vs = node.variants || [];
    const ok = vs.map((v, i) => ({ i, v, n: this.leaves(v.if) })).filter(x => !x.v.if || this.test(s, x.v.if, ctx));
    if (!ok.length) return null;
    const top = Math.max(...ok.map(x => x.n));
    let c = ok.filter(x => x.n === top);
    if (c.length > 1) { const old = Math.min(...c.map(x => said[x.v.text] ? Date.parse(said[x.v.text]) : -Infinity)); c = c.filter(x => (said[x.v.text] ? Date.parse(said[x.v.text]) : -Infinity) === old); }
    const w = c.length > 1 ? c[Math.floor(seeded(date + '#sr#' + r.id + '#' + node.id)() * c.length)] : c[0];
    return { i: w.i, v: w.v, why: `${ok.length}/${vs.length} fit · ${top} cond.` + (c.length > 1 ? ' · seeded' : '') };
  },
  /** The id a choice reports as $choice. */
  choiceId(node, c, i) { return c.id || `${node.id}.c${i + 1}`; },
  /** Who is on screen: a kid (portrait), an NPC or a parent (silhouette). */
  face(s, x) {
    if (typeof x === 'string' && x.startsWith('npc:')) { const n = STORY_SCHEMA.npcs.find(y => y.id === x.slice(4)); return { face: PortraitGenerator.silhouette('#1f4f8a'), name: n ? n.name[L.code] || n.name.en : x, role: L.t('talk.roleVisitor') }; }
    if (typeof x === 'string' && x.startsWith('parent:')) { const p = s.player(x.slice(7)); return { face: PortraitGenerator.silhouette(), name: L.t('talk.parentName', { s: L.name(p?.surname || '') }), role: L.t('talk.roleParent') }; }
    const p = s.player(x);
    return p ? { face: p.portraitSvg, name: L.name(p.name), role: L.t('talk.roleKid', { n: p.number, p: L.pos(p.position) }) } : null;
  },
  /** EventEngine.open() for a pending 'sr:<id>': the current node in the shared dialogue box. false = the dialogue can't go on (dropped). */
  showDialogue(eng, pe) {
    const s = eng.state, ui = eng.ui, r = this.rule(pe.id.slice(3)), d = pe.sr;
    const nodes = r?.insert?.kind === 'dialogue' ? r.insert.nodes || [] : [];
    const node = nodes.find(n => n.id === d?.node);
    if (!node || !this.castOk(s, d)) return false;
    d.v ||= {};
    if (d.v[node.id] == null || !node.variants[d.v[node.id]]) {   // chosen once per node: a reload / a language switch shows the same line
      const w = this.variant(s, r, node, d.ctx, pe.date);
      if (!w) return false;
      d.v[node.id] = w.i;
      (s.story.said ||= {})[w.v.text] = pe.date;
      s.save();
    }
    const v = node.variants[d.v[node.id]], who = d.cast[v.speaker || node.speaker] ?? d.ctx?.[v.speaker || node.speaker], f = this.face(s, who);
    if (!f) return false;
    const raw = { ...this.vars(s, d.ctx, d.cast), speaker: f.name };
    const vars = Object.fromEntries(Object.entries(raw).map(([k, x]) => [k, x && typeof x === 'object' ? ui.v(x) : x]));
    const kid = s.player(d.ctx?.kid) ? d.ctx.kid : null;
    eng.view.show({ ...f, bg: d.bg || null, text: L.t(v.text, vars), choices: (node.choices || []).map((c, i) => {
      const cid = this.choiceId(node, c, i), nx = c.next && nodes.some(n => n.id === c.next) ? c.next : null;
      return { key: c.text, vars, tone: c.tone || 'gray', ap: c.ap || 0, cost: c.cost || 0, who: kid, cid,
        run: () => { this.effects(s, { id: r.id, effects: c.effects || [] }, d.ctx, { scene: false }); (d.path ||= []).push(cid); return {}; },
        ...(nx ? { next: () => { d.node = nx; return 'n:' + nx; } } : {}) };
    }) });
    return true;
  },
  /** After the last choice: the rule's own effects, then rule.done ($choice = the last button). */
  endDialogue(s, pe, cid) {
    const r = this.rule(pe.id.slice(3));
    if (r) this.effects(s, r, pe.sr.ctx, { scene: false });
    s.signal('rule.done', { rule: pe.id.slice(3), choice: cid || null });
  },

  /* ---------- v3.34 part 2: the art of a cutscene ---------- */
  /** One pick per frame ('@place' → ArtPick, a file stays fixed); kept on the queue entry (q.art) so the scene shows the same art. */
  sceneArt(s, r, q) {
    if (Array.isArray(q.art) && q.art.length === (r.insert.frames || []).length) return q.art;
    const date = s.calendar?.date || '';
    return (q.art = (r.insert.frames || []).map((f, i) => ArtPick.pick(s, f.img, { ctx: q.ctx || {}, date, key: r.id + '#' + i, daypart: f.daypart || null })));
  },

  /* ---------- DEBUG.EXE → STORY ---------- */
  /** "Why not": the trigger today, repeat, queue, the day's limit and every condition (✓ / ✗ + the actual value). ctx = a test context. */
  explain(s, r, ctx0 = {}) {
    s.facts(true);
    // v3.33: the cast, slot by slot (who, or the first empty slot)
    const cast = [], got = {}, used = new Set();
    for (const [name, def] of Object.entries(r.insert?.cast || {})) {
      let v = this.pick(s, r, name, def, ctx0, got, used, s.calendar?.date);
      if (v == null && def.onEmpty?.startsWith('fallback:')) v = got[def.onEmpty.slice(9)] ?? null;
      cast.push({ slot: name, sel: def.sel, who: v });
      if (v == null) break;
      got[name] = v; if (s.player(v)) used.add(v);
    }
    const castOk = cast.every(c => c.who != null), ctx = { ...ctx0, ...got };
    const date = s.calendar?.date || '', st = this.st(s), t = r.trigger || {}, fired = st.fired[r.id] || [], last = fired[fired.length - 1];
    const timed = t.type === 'time.date' || t.type === 'time.window';
    const fit = timed ? this.triggerFits(r, 'time.date', { date }, date, false) : null;
    const trigger = { type: t.type, today: timed ? fit.ok : null, fallback: !!fit?.fallback,
      text: t.type + (t.date ? ' ' + t.date : '') + (t.from ? ` ${t.from}…${t.to}` : '') + (t.scale ? ' ' + t.scale : '') + (t.rule ? ' ← ' + t.rule : '') };
    const k = r.repeat?.kind || 'once', rep = { kind: k + (k === 'days' ? ' ' + (r.repeat.days || 1) : ''), ok: this.repeatOk(s, r, date),
      why: last ? (k === 'days' ? `last ${last} (${isoDays(last, date)} d ago)` : `fired ${last}`) : '' };
    const kind = this.kindOf(r), limit = kind === 'scene' ? st.today.scenes < STORY_RT.MAX_SCENES_DAY : st.today.notes < STORY_RT.MAX_NOTES_DAY;
    const conds = [];
    const walk = (n, depth) => {
      if (!n) return true;
      if (Array.isArray(n)) n = { all: n };
      if (n.all || n.any) {
        const row = { depth, text: n.all ? 'ALL' : 'ANY', ok: null }; conds.push(row);
        const res = (n.all || n.any).map(x => walk(x, depth + 1));
        row.ok = n.all ? res.every(Boolean) : !res.length || res.some(Boolean);
        return row.ok;
      }
      if (n.not) { const row = { depth, text: 'NOT', ok: null }; conds.push(row); row.ok = !walk(n.not, depth + 1); return row.ok; }
      if (n.f) {
        const a = this.value(s, n.f, n.of, ctx), ok = this.leaf(s, n, ctx), v = n.v === undefined ? '' : ' ' + JSON.stringify(n.v);
        conds.push({ depth, text: `${n.f}${n.of ? ' of ' + [].concat(n.of).join(',') : ''} ${n.op || 'exists'}${v}`, ok, actual: a === undefined ? 'undefined' : JSON.stringify(a) });
        return ok;
      }
      return true;
    };
    const condOk = walk(r.if, 0);
    const queued = st.queue.some(q => q.id === r.id);
    const n0 = r.insert?.kind === 'dialogue' && castOk ? r.insert.nodes?.[0] : null, w0 = n0 ? this.variant(s, r, n0, ctx) : null;   // v3.33
    const line = n0 ? { node: n0.id, text: w0?.v.text || null, why: w0?.why || 'no variant fits' } : null;
    return { id: r.id, kind, trigger, repeat: rep, limit, queued, condOk, conds, fired: fired.slice(-5), count: fired.length,
      cast, castOk, line, would: (trigger.today !== false) && rep.ok && limit && castOk && (condOk || trigger.fallback) && !queued };
  },
  /** DEBUG "Fire now": a queue item that ignores conditions and does not count as a repeat. */
  debugItem(s, id, ctx = {}) {
    const r = this.rule(id); if (!r) return null;
    const cast = this.castFor(s, r, ctx) || {};   // (an empty slot stays empty here: DEBUG shows the scene anyway)
    return { id, ctx: { ...ctx, ...cast }, cast, due: s.calendar.date, prio: r.prio ?? 50, kind: this.kindOf(r), fb: true, dbg: true };
  },

  /* ---------- notes ---------- */
  /** Text substitutions for a rule's lines (the diary resolves { pid } / { team } itself). */
  vars(s, ctx, cast = null) {
    const v = {};
    for (const [k, x] of Object.entries(ctx || {})) if (x == null || typeof x !== 'object') v[k] = x;
    for (const k of ['kid', 'a', 'b', 'motm', 'prev']) if (ctx?.[k] && s.player(ctx[k])) v[k] = { pid: ctx[k] };
    for (const [k, x] of Object.entries(cast || {})) {   // v3.33: cast slots — a kid's name (nominative), an NPC, "Mr. <surname>"
      if (typeof x !== 'string') continue;
      if (x.startsWith('npc:')) { const n = STORY_SCHEMA.npcs.find(y => y.id === x.slice(4)); v[k] = n ? n.name[L.code] || n.name.en : x; }
      else if (x.startsWith('parent:')) { const p = s.player(x.slice(7)); v[k] = p ? L.t('talk.parentName', { s: L.name(p.surname) }) : ''; }
      else if (s.player(x)) v[k] = { pid: x };
    }
    if (ctx?.opp != null) { const t = s.league?.team?.(ctx.opp); v.opp = { team: t?.name || String(ctx.opp) }; }
    if (ctx?.gf != null) v.score = `${ctx.gf}:${ctx.ga}`;
    v.coach = s.coach?.last || '';
    return v;
  },
  note(s, r, ctx, cast = null) {
    const n = r.insert || {}, date = s.calendar.date, key = n.text || `sr.${r.id}.note`, vars = this.vars(s, ctx, cast);
    const kid = n.kid ? s.player(this.slot(n.kid, ctx)) : null;
    if (n.channel === 'notebook' && kid) { s.addClue(kid, { date, source: 'story', ref: r.id, signal: null, textKey: key }); return; }
    s.addDiary({ date, key, vars, cls: 'ev', ...(n.channel === 'brief' ? { imp: true } : {}) });
  },

  /* ---------- effects v1 (limits from STORY_SCHEMA.effects) ---------- */
  limit(id) { return STORY_SCHEMA.effects.find(e => e.id === id)?.limit || {}; },
  effects(s, r, ctx, { scene }) {
    const st = s.story, date = s.calendar.date;
    let ending = null;
    const cap = (x, m) => clamp(Math.round(Number(x) || 0), -m, m);
    for (const e of r.effects || []) {
      try {
        if (e.type === 'flag') { if (e.on === false) delete st.flags[e.name]; else st.flags[e.name] = true; }
        else if (e.type === 'count') st.counts[e.name] = (Number(st.counts[e.name]) || 0) + (Math.round(Number(e.by)) || 0);
        else if (e.type === 'morale') {
          const L = this.limit('morale');
          if (e.who === 'all') { const d = cap(e.by, L.all); for (const p of s.squad) p.dyn.morale = clamp(p.dyn.morale + d, 0, 100); }
          else { const p = s.player(this.slot(e.who || '$kid', ctx)); if (p) p.dyn.morale = clamp(p.dyn.morale + cap(e.by, L.kid), 0, 100); }
        }
        else if (e.type === 'bond') { const a = this.slot(e.a, ctx), b = this.slot(e.b, ctx); if (s.player(a) && s.player(b)) s.addBond(a, b, cap(e.by, this.limit('bond').abs)); }
        else if (e.type === 'rep') s.addRep(e.scale, cap(e.by, this.limit('rep').abs));
        else if (e.type === 'money') { const d = cap(e.by, this.limit('money').abs); if (d) s.addMoney(d, 'story', false, date); }   // never into debt (a loss stops at $0)
        else if (e.type === 'schedule') { if (e.rule) st.sched.push({ id: e.rule, at: isoAdd(date, Math.max(this.limit('schedule').min || 1, Math.round(e.days) || 1)), ctx: { ...ctx }, from: r.id }); }
        else if (e.type === 'gameOver') { if (scene) ending = e.ending || 'end'; }
      } catch (err) { console.warn('story effect', r.id, e, err); }
    }
    return ending;
  },
};
/* ?nostory (policy.js --no-story) / window.YAM_NO_STORY (smoke's main page): the game without the author's rules (signals + chronicle stay) */
if ((typeof location !== 'undefined' && /[?&]nostory\b/.test(location.search)) || (typeof window !== 'undefined' && window.YAM_NO_STORY)) StoryRules.use([]);
GameState.onSignal = (s, type, ctx) => { try { StoryRules.onSignal(s, type, ctx); } catch (e) { console.warn('story rules', type, e); } };

/* ---------- UI: rule cutscenes + the end of the game ---------- */
class StoryPlayer {
  constructor(ui) { this.ui = ui; this.playing = false; setTimeout(() => this.checkOver(), 0); }
  get s() { return this.ui.state; }
  static slotKey() { return GameState.KEY + ':' + STORY_RT.SAVE_SLOT; }
  /** From EventEngine.roll(): the first due rule cutscene. true = it plays (the day loop stops; it goes on by itself afterwards). */
  playDue(date, { resume = true, cont = false } = {}) {
    if (this.playing || this.s.over) return false;
    const q = StoryRules.nextScene(this.s);
    if (!q) return false;
    if (StoryRules.rule(q.id)?.insert?.kind === 'dialogue') return this.ui.events.fireRule(q, { resume, cont });   // v3.33: a scripted coach answers it like an event
    if (this.scripted) { this.playScripted(q); return false; }   // a scripted coach (policy.js): no cutscene UI, the day goes on (random events stay silent)
    this.play(q, () => {
      if (resume && this.s.phase === 'calendar') this.ui.runCalendar();
      else this.ui.morning({ cont });
    });
    return true;
  }
  /** A new day that began outside the day loop (a closed match day): its due scene now, then back to the dashboard. */
  playNow() {
    if (this.playing || this.s.over || this.ui.events.active || this.s.pendingEvent) return false;
    const q = StoryRules.nextScene(this.s);
    if (q && StoryRules.rule(q.id)?.insert?.kind === 'dialogue') return this.ui.events.fireRule(q, { after: 'stay' });   // v3.33
    if (q && this.scripted) { this.playScripted(q); return false; }
    return q ? this.play(q, () => this.ui.renderAll()) : false;
  }
  /** A scripted coach drives the game (policy.js / smoke autoSim) — but DEBUG "Go to date" stops at a scene instead. */
  get scripted() { return !!this.ui.autoPolicy && !this.ui.debug?.goto && !window.YAM_STORY_UI; }   // (YAM_STORY_UI: smoke drives autoSim but wants the real cutscenes)
  /** policy.js: the scene "plays" at once — bookkeeping + effects; a gameOver ends the run (state.over, no modal; the slot is kept). */
  playScripted(q) {
    const s = this.s, r = StoryRules.rule(q.id);
    if (!r) return;
    if (r.insert?.kind === 'cutscene') for (const a of StoryRules.sceneArt(s, r, q)) ArtPick.seen(s, a);   // v3.34: policy.js --story counts the art too
    StoryRules.mark(s, q);
    if ((r.effects || []).some(e => e.type === 'gameOver')) { s.save(); try { localStorage.setItem(StoryPlayer.slotKey(), localStorage.getItem(GameState.KEY)); } catch (e) {} }
    const ending = StoryRules.finish(s, q, { scene: true });
    if (ending) s.over = { ending, rule: r.id, date: s.calendar.date, epilogue: r.insert.epilogue || null };
    s.save();
  }
  /** Plays one queued cutscene now (also DEBUG "Fire now"). */
  play(q, after = () => this.ui.renderAll()) {
    const s = this.s, r = StoryRules.rule(q.id);
    if (!r) return false;
    if (r.insert.kind === 'dialogue') return this.ui.events.fireRule(q, { after: 'stay' });   // v3.33 (DEBUG "Fire now")
    const ends = (r.effects || []).some(e => e.type === 'gameOver');
    StoryRules.mark(s, q);   // in memory only: closing the game mid-scene → the saved queue still has it, it plays again (effects are never lost)
    if (ends) { s.save(); try { localStorage.setItem(StoryPlayer.slotKey(), localStorage.getItem(GameState.KEY)); } catch (e) {} }   // the save before the end (this rule already played)
    const vars = Object.fromEntries(Object.entries(StoryRules.vars(s, q.ctx, q.cast)).map(([k, v]) => [k, v && typeof v === 'object' ? this.ui.v(v) : v]));
    const art = StoryRules.sceneArt(s, r, q);   // v3.34: '@place' → a picture (mark() does not touch the art journal)
    const scene = { frames: (r.insert.frames || []).map((f, i) => ({ img: art[i].img, alt: art[i].alt, pan: f.pan || 'in', text: (f.text || []).map(t => L.t(t, vars)) })),
      onFrame: (i, img) => ArtPick.seen(s, img === art[i].img ? art[i] : { ...art[i], img, tier: 'base', why: 'file failed → base' }) };
    this.playing = true;
    this.ui.story.cutscene.play(scene, () => {
      this.playing = false;
      const ending = StoryRules.finish(s, q, { scene: true });
      if (ending) { s.over = { ending, rule: r.id, date: s.calendar.date, epilogue: r.insert.epilogue || null }; s.save(); this.checkOver(); return; }
      s.save();
      after();
    });
    return true;
  }
  /** "Season over": shown while state.over is set (also after a reload) — no ✕, no Esc. */
  checkOver() {
    const s = this.s, o = s?.over;
    if (!o) return;
    const f = s.leagueForm(), w = f.res.filter(r => r === 'W').length, d = f.res.filter(r => r === 'D').length, l = f.res.length - w - d;
    let has = false; try { has = !!localStorage.getItem(StoryPlayer.slotKey()); } catch (e) {}
    const epi = o.epilogue ? L.t(o.epilogue) : L.t('so.end.' + o.ending) !== 'so.end.' + o.ending ? L.t('so.end.' + o.ending) : L.t('so.end');
    const html = `<p class="so-epi">${esc(epi)}</p><p class="so-sum">${esc(L.t('so.summary', { pos: s.league.position(0), md: f.md, w, d, l, n: s.squad.length }))}</p>`;
    this.ui.modal.show({ title: L.t('so.title'), html, icon: 'warn', locked: true, buttons: [
      { label: L.t('so.load'), primary: has, disabled: !has, title: L.t('so.noSave'), onClick: () => this.loadSlot() },
      { label: L.t('so.new'), primary: !has, onClick: () => this.newGame() },
    ] });
  }
  loadSlot() {
    try { const v = localStorage.getItem(StoryPlayer.slotKey()); if (!v) return; localStorage.setItem(GameState.KEY, v); } catch (e) { return; }
    this.s.over = null;
    location.reload();
  }
  newGame() {
    try { localStorage.removeItem(StoryPlayer.slotKey()); } catch (e) {}
    this.s.over = null;
    this.ui.resetGame();
  }
}
