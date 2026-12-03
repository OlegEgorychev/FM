/* =========================================================
   MODAL — retro in-game dialog (no native alert/confirm anywhere)
   ========================================================= */
class Modal {
  static ICONS = { info: 'i', warn: '!', error: '\u00d7', ok: '\u2713', match: '\u26bd' };
  constructor() {
    this.layer = document.getElementById('modal-layer');
    this.titleEl = document.getElementById('modal-title');
    this.textEl = document.getElementById('modal-text');
    this.iconEl = document.getElementById('modal-ico');
    this.btnsEl = document.getElementById('modal-btns');
    this.xBtn = document.getElementById('modal-x');
    this.xBtn.addEventListener('click', () => this.close());
    this.layer.addEventListener('mousedown', e => { if (e.target === this.layer) this.close(); });
    document.addEventListener('keydown', e => {
      if (!this.isOpen) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); this.close(); }
      if (e.key === 'Tab') {   // keep focus inside the dialog
        const f = [...this.layer.querySelectorAll('button')];
        const i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
      }
    }, true);
  }
  get isOpen() { return !this.layer.hidden; }
  /** buttons: [{ label, primary, onClick }]; locked (v3.32) = only a button closes it (no ✕, Esc, click outside). */
  show({ title, html, icon = 'info', buttons, locked = false }) {
    if (this.locked && this.isOpen && !locked) return;   // v3.32: a locked window ("Season over") is never replaced by another one
    this.locked = locked; this.xBtn.hidden = locked;
    buttons = buttons?.length ? buttons : [{ label: L.t('ui.ok'), primary: true }];
    this.titleEl.textContent = title;
    this.textEl.innerHTML = html;
    this.iconEl.className = 'dlg-ico ' + icon;
    this.iconEl.textContent = Modal.ICONS[icon] || 'i';
    this.btnsEl.innerHTML = '';
    let primary = null;
    for (const b of buttons) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'btn' + (b.primary ? ' go' : '');
      el.innerHTML = b.label;
      if (b.disabled) { el.disabled = true; if (b.title) el.title = b.title; }   // v3.31: a greyed option with its reason
      el.addEventListener('click', () => { this.close(true); b.onClick?.(); });
      this.btnsEl.appendChild(el);
      if (b.primary) primary = el;
    }
    this.lastFocus = document.activeElement;
    this.layer.hidden = false;
    (primary && !primary.disabled ? primary : this.btnsEl.querySelector('button:not([disabled])') || this.btnsEl.firstChild).focus();
  }
  close(force = false) {
    if (!this.isOpen || (this.locked && !force)) return;
    this.layer.hidden = true; this.locked = false; this.xBtn.hidden = false;
    if (this.lastFocus && document.contains(this.lastFocus)) this.lastFocus.focus();
  }
}


/* =========================================================
   v3.30 TYPER — the typewriter of the event dialogue (v3.17), shared with the cutscene player.
   2 characters / 16 ms; instant with prefers-reduced-motion. onState(true) when typing starts, onState(false) when the line is complete.
   ========================================================= */
class Typer {
  constructor(el, { onState } = {}) { this.el = el; this.t = null; this.full = ''; this.onState = onState; }
  get busy() { return !!this.t; }
  type(text, el = this.el) {
    this.el = el;
    clearInterval(this.t); this.t = null;
    this.full = text || '';
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || !text) { this.el.textContent = this.full; this.onState?.(false); return; }
    let n = 0;
    this.el.textContent = '';
    this.t = setInterval(() => { n += 2; this.el.textContent = text.slice(0, n); if (n >= text.length) this.finish(); }, 16);
    this.onState?.(true);
  }
  /** Completes the line at once. true = it was still typing. */
  finish() {
    const was = !!this.t;
    clearInterval(this.t); this.t = null;
    if (this.el) this.el.textContent = this.full;
    if (was) this.onState?.(false);
    return was;
  }
}
