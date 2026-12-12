/* =========================================================
   v2.1 — BOOT / LOADING SCREEN (atmospheric startup)
   Static markup (#loading-overlay) is the FIRST thing in <body>, so it is visible before any script runs.
   v3.33.2: a PC start-up in two scenes. A: BIOS POST — copyright + clickable LinkedIn link are static markup
   (visible at once), then the POST lines are typed in (`boot.bios`, memory counter). B (t > BIOS_PART): a Win98-style
   splash — pixel logo on a sky, moving stripe, bevelled bar. The whole boot takes 5–8 s (random), a fake loading
   phase changes every second, then the overlay fades out. Click / any key skips it (a click on the link does not);
   `?noboot` in the URL disables it (tests).
   ========================================================= */
const PixelFont = (() => {
  // 5x7 bitmap glyphs, one string per row ('#' = pixel)
  const G = {
    A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'], B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
    C: ['.####', '#....', '#....', '#....', '#....', '#....', '.####'], D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
    E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'], F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
    G: ['.####', '#....', '#....', '#.###', '#...#', '#...#', '.###.'], H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
    I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'], J: ['..###', '...#.', '...#.', '...#.', '#..#.', '#..#.', '.##..'],
    K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'], L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
    M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'], N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
    O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'], P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
    Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'], R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
    S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'], T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
    U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'], V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
    W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'], X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
    Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'], Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
    0: ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'], 1: ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
    2: ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'], 3: ['####.', '....#', '....#', '.###.', '....#', '....#', '####.'],
    4: ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'], 5: ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
    6: ['.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.'], 7: ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
    8: ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'], 9: ['.###.', '#...#', '#...#', '.####', '....#', '....#', '.###.'],
    '.': ['.....', '.....', '.....', '.....', '.....', '.##..', '.##..'], '-': ['.....', '.....', '.....', '.###.', '.....', '.....', '.....'],
    ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
  };
  let uid = 0;
  const PAL = {   // gradient stops + two extrude shades
    chrome: { stops: [['0', '#f4f6fa'], ['.42', '#9aa3b0'], ['.5', '#e9edf2'], ['.56', '#b8242a'], ['1', '#4e0b10']], ex: ['#08090c', '#2a1a20'] },
    w98: { stops: [['0', '#ffffff'], ['.45', '#e4ecf7'], ['.55', '#ffd84a'], ['1', '#e07a10']], ex: ['#0a1a4a', '#1c3f8f'] },   // v3.33.2 splash
  };
  /** Pixel text with a vertical gradient and a dark 3D extrude, as one SVG (palette: chrome | w98). */
  return {
    svg(text, { cls = '', palette = 'chrome' } = {}) {
      const P = PAL[palette] || PAL.chrome;
      const chars = [...text.toUpperCase()].map(c => G[c] || G[' ']);
      const w = chars.length * 6 - 1, id = 'pf' + (++uid);
      let d = '';
      chars.forEach((g, i) => g.forEach((row, y) => [...row].forEach((c, x) => { if (c === '#') d += `M${i * 6 + x} ${y}h1v1h-1z`; })));
      return `<svg class="pixel-text ${cls}" viewBox="-0.5 -0.5 ${w + 1.6} 8.6" shape-rendering="crispEdges" xmlns="http://www.w3.org/2000/svg" aria-label="${esc(text)}" role="img">`
        + `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${P.stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient></defs>`
        + `<path d="${d}" fill="${P.ex[0]}" transform="translate(.9 .9)"/><path d="${d}" fill="${P.ex[1]}" transform="translate(.45 .45)"/>`
        + `<path d="${d}" fill="url(#${id})"/></svg>`;
    },
  };
})();

const BootScreen = {
  MIN_MS: 5000, MAX_MS: 8000, PHASE_MS: 1000,
  BIOS_PART: 0.45,   // share of the boot spent on the BIOS POST screen
  MEM_KB: 65536,
  el: null, done: false,
  start() {
    this.el = document.getElementById('loading-overlay');
    if (!this.el) return;
    if (/[?&]noboot\b/.test(location.search)) { this.el.remove(); this.done = true; return; }
    this.duration = rnd(this.MIN_MS, this.MAX_MS);
    this.t0 = performance.now();
    this.$ = s => this.el.querySelector(s);
    this.$('.boot-logo').innerHTML = PixelFont.svg('Youth Academy', { cls: 'l1', palette: 'w98' }) + PixelFont.svg('Manager', { cls: 'l2', palette: 'w98' });
    this.$('.boot-ver').innerHTML = `Academy 98<small>v${esc(APP_VERSION)}</small>`;
    this.$('.boot-skip').textContent = L.t('boot.skip');
    this.bios = I18N[L.code]['boot.bios'] || I18N.en['boot.bios'];
    this.biosShown = -1;
    this.phases = shuffle(I18N[L.code]['boot.phases'] || I18N.en['boot.phases']);
    this.phase(0);
    this.skip = e => { if (e && e.target && e.target.closest && e.target.closest('.bios-link')) return; this.finish(); };   // the LinkedIn link opens, the boot goes on
    addEventListener('keydown', this.skip, true);
    this.el.addEventListener('click', this.skip);
    this.raf = requestAnimationFrame(() => this.frame());
  },
  phase(i) {
    const list = [...this.phases.slice(0, Math.ceil(this.duration / this.PHASE_MS) - 1), L.t('boot.ready')];
    this.$('.boot-phase').textContent = list[Math.min(i, list.length - 1)];
    this.phaseIdx = i;
  },
  /** BIOS POST lines ('Label : value' → two grid columns): line i appears at bios-time i / (n + 1);
   *  `{mem}` counts up in 1 MB steps until its line is done, `{now}` = the real clock (dd/mm/yyyy, hh:mm:ss). */
  biosFrame(bt) {
    const n = this.bios.length, show = Math.min(n - 1, Math.floor(bt * (n + 1)) - 1);
    const memLine = this.bios.findIndex(l => l.includes('{mem}'));
    const memK = memLine < 0 || show > memLine ? this.MEM_KB
      : Math.min(this.MEM_KB, Math.floor(Math.max(0, bt * (n + 1) - memLine - 1) * this.MEM_KB / 1024) * 1024);
    const d = new Date(), p2 = x => String(x).padStart(2, '0');
    const now = `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}, ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
    const key = show + ':' + memK + ':' + now;
    if (key === this.biosKey) return;
    this.biosKey = key;
    this.$('.bios-lines').innerHTML = this.bios.slice(0, show + 1).map((l, i) => {
      if (!l) return '<div class="gap"></div>';
      const [k, v = ''] = l.split(' : ');
      const memDone = i === memLine && memK === this.MEM_KB;
      const val = esc(v).replace('{mem}', memK + 'K' + (memDone ? ' OK' : '')).replace('{now}', now);
      return `<div class="k">${esc(k)}</div><div class="v${memDone ? ' ok' : ''}">${val}</div>`;
    }).join('');
  },
  frame() {
    if (this.done) return;
    const t = Math.min(1, (performance.now() - this.t0) / this.duration);
    const k = t < 1 ? Math.floor(t * 40) / 40 : 1;   // the bar moves in chunky steps, like an old installer
    this.$('.boot-fill').style.width = (k * 100) + '%';
    this.biosFrame(Math.min(1, t / this.BIOS_PART));
    const p = Math.floor((performance.now() - this.t0) / this.PHASE_MS);
    if (p !== this.phaseIdx) this.phase(p);
    this.el.classList.toggle('scene-b', t > this.BIOS_PART);   // BIOS → Win98 splash
    if (t >= 1) { this.phase(99); setTimeout(() => this.finish(), 350); return; }
    this.raf = requestAnimationFrame(() => this.frame());
  },
  finish() {
    if (this.done) return;
    this.done = true;
    cancelAnimationFrame(this.raf);
    removeEventListener('keydown', this.skip, true);
    this.elapsed = performance.now() - this.t0;
    this.el.classList.add('fade');
    setTimeout(() => { this.el.remove(); document.dispatchEvent(new Event('yam:booted')); }, 800);
  },
};
