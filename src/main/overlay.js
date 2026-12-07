// The captions and the "Get answer" button over the call: two small windows, each only as big as what it shows.
// Nothing covers the whole screen, so clicks outside them always reach Zoom or Teams, and there is no click-through
// switching or mouse watching. Both windows never take focus from the call (focusable: false, showInactive).
//
// Saved positions (settings.overlay):
//   x, y           = top-left of the caption text box, in screen points (DIP). Before 0.8.5 this was relative to the
//                    main display's top-left, which on Windows is always 0,0, so old values mean the same place.
//   width, lines   = caption box width and visible lines (unchanged)
//   buttonX/Y      = top-left of the button, in screen points (same as before on the main display)
// Every position is clamped into the work area of the display it is nearest to, so a removed monitor or a
// new scaling setting can never leave the captions off screen.
const path = require('path');

const CAP_MARGIN = 14;   // room around the caption box inside its window, for the X, the drag strip and the resize corner
const BTN_MARGIN = 10;   // room around the button for its shadow
const MIN_WIDTH = 220;

// ---------- pure placement helpers (tested in test/overlay.test.js) ----------
// Keep a rectangle inside an area. If it is bigger than the area, line it up with the area's top-left.
function clampRect(r, area) {
  const w = Math.round(r.width); const h = Math.round(r.height);
  const x = Math.round(Math.max(area.x, Math.min(r.x, area.x + area.width - w)));
  const y = Math.round(Math.max(area.y, Math.min(r.y, area.y + area.height - h)));
  return { x, y, width: w, height: h };
}

// The captions window for the saved settings. pickArea(point) returns the work area of the display nearest that point.
function captionsBounds(o, height, pickArea, primaryArea) {
  const width = Math.max(MIN_WIDTH, Number(o.width) || 620) + CAP_MARGIN * 2;
  let x; let y;
  if (o.x == null || o.y == null || !Number.isFinite(Number(o.x)) || !Number.isFinite(Number(o.y))) {
    const a = primaryArea; // first time: centered, a bit below the middle (where eyes rest during a call)
    x = a.x + Math.round((a.width - width) / 2); y = a.y + Math.round(a.height * 0.62) - CAP_MARGIN;
  } else { x = Number(o.x) - CAP_MARGIN; y = Number(o.y) - CAP_MARGIN; }
  const area = pickArea({ x: x + width / 2, y: y + Math.min(height, 60) / 2 });
  return clampRect({ x, y, width, height }, area);
}

function buttonBounds(o, size, pickArea, primaryArea) {
  const width = Math.round(size.width) + BTN_MARGIN * 2; const height = Math.round(size.height) + BTN_MARGIN * 2;
  let x; let y;
  if (o.buttonX == null || o.buttonY == null || !Number.isFinite(Number(o.buttonX)) || !Number.isFinite(Number(o.buttonY))) {
    const a = primaryArea; x = a.x + a.width - width - 16; y = a.y + 80; // top right, under most call apps' own toolbars
  } else { x = Number(o.buttonX) - BTN_MARGIN; y = Number(o.buttonY) - BTN_MARGIN; }
  const area = pickArea({ x: x + width / 2, y: y + height / 2 });
  return clampRect({ x, y, width, height }, area);
}

// Window bounds back to the saved meaning (top-left of the box or button).
const captionsSave = (b) => ({ x: b.x + CAP_MARGIN, y: b.y + CAP_MARGIN });
const buttonSave = (b) => ({ buttonX: b.x + BTN_MARGIN, buttonY: b.y + BTN_MARGIN });

// Resize by dragging the corner: new width and number of lines.
function resized(start, dx, dy) {
  const lh = Math.max(8, start.lineHeight);
  return { width: Math.max(MIN_WIDTH, Math.round(start.width + dx)), lines: Math.max(1, Math.min(10, start.lines + Math.round(dy / lh))) };
}

// ---------- the windows ----------
class Overlay {
  // getSettings(): current settings. onClick(): the button was clicked (not dragged). onSave(patch): save overlay settings.
  constructor({ getSettings, onClick, onSave, perf }) {
    Object.assign(this, { getSettings, onClick, onSave, perf });
    this.captions = null; this.button = null; this.capHeight = 160; this.btnSize = { width: 120, height: 36 };
    this.drag = null; this.active = false; this.hiddenByUser = false; this.panicHidden = false;
  }

  create() {
    const { BrowserWindow } = require('electron');
    const common = {
      transparent: true, frame: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
      hasShadow: false, skipTaskbar: true, focusable: false, alwaysOnTop: true, show: false, backgroundColor: '#00000000',
      ...(process.platform === 'win32' ? { type: 'toolbar' } : {}),
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: true },
    };
    const s = this.getSettings();
    const cb = this.capBounds(s);
    this.captions = new BrowserWindow({ ...common, ...cb, title: 'RecordMee captions' });
    const bb = this.btnBounds(s);
    this.button = new BrowserWindow({ ...common, ...bb, title: 'RecordMee button' });
    for (const w of [this.captions, this.button]) {
      w.setAlwaysOnTop(true, 'screen-saver');
      w.setVisibleOnAllWorkspaces(true);
    }
    this.captions.loadFile(path.join(__dirname, '../renderer/overlay.html'));
    this.button.loadFile(path.join(__dirname, '../renderer/button.html'));
    this.applyShareHiding();
  }

  windows() { return [this.captions, this.button].filter((w) => w && !w.isDestroyed()); }
  send(ch, data) { for (const w of this.windows()) w.webContents.send(ch, data); }
  sendCaptions(ch, data) { if (this.captions && !this.captions.isDestroyed()) this.captions.webContents.send(ch, data); }
  which(sender) {
    if (this.captions && !this.captions.isDestroyed() && sender === this.captions.webContents) return 'captions';
    if (this.button && !this.button.isDestroyed() && sender === this.button.webContents) return 'button';
    return '';
  }

  areas() {
    const { screen } = require('electron');
    return { pick: (p) => screen.getDisplayNearestPoint({ x: Math.round(p.x), y: Math.round(p.y) }).workArea, primary: screen.getPrimaryDisplay().workArea };
  }
  capBounds(s = this.getSettings()) { const a = this.areas(); return captionsBounds(s.overlay, this.capHeight, a.pick, a.primary); }
  btnBounds(s = this.getSettings()) { const a = this.areas(); return buttonBounds(s.overlay, this.btnSize, a.pick, a.primary); }

  applyShareHiding() { const on = Boolean(this.getSettings().hideFromShare); for (const w of this.windows()) w.setContentProtection(on); }

  // Put both windows where the settings say (after Reset, a display change, or new look settings).
  place() {
    if (this.drag) return;
    const s = this.getSettings();
    if (this.captions && !this.captions.isDestroyed()) this.captions.setBounds(this.capBounds(s));
    if (this.button && !this.button.isDestroyed()) this.button.setBounds(this.btnBounds(s));
    this.syncButton();
  }

  // The renderer measured what it shows. Grow or shrink the window to fit, keeping its top-left still
  // (so the headline never moves while she reads).
  fit(win, size) {
    const w = win === 'captions' ? this.captions : this.button;
    if (!w || w.isDestroyed() || !size) return;
    const h = Math.max(20, Math.min(2000, Math.round(Number(size.height) || 0)));
    if (win === 'captions') {
      this.capHeight = h + CAP_MARGIN * 2;
      const b = w.getBounds(); const width = Math.max(MIN_WIDTH, Number(this.getSettings().overlay.width) || 620) + CAP_MARGIN * 2;
      if (this.drag && this.drag.win === 'captions' && this.drag.kind === 'resize') { if (b.height !== this.capHeight) w.setBounds({ ...b, height: this.capHeight }); return; }
      if (b.height !== this.capHeight || b.width !== width) w.setBounds({ x: b.x, y: b.y, width, height: this.capHeight });
    } else {
      const bw = Math.max(20, Math.min(400, Math.round(Number(size.width) || 0)));
      if (bw === this.btnSize.width && h === this.btnSize.height) return;
      this.btnSize = { width: bw, height: h };
      if (!this.drag) w.setBounds(this.btnBounds());
    }
  }

  // ---------- show and hide ----------
  startCall() {
    this.active = true; this.hiddenByUser = false; this.panicHidden = false;
    const t0 = Date.now();
    this.place();
    if (this.captions && !this.captions.isDestroyed()) this.captions.showInactive();
    this.syncButton();
    this.perf?.log('overlay.show', { ms: Date.now() - t0 });
  }
  endCall() { this.active = false; this.stopDrag(); for (const w of this.windows()) w.hide(); }
  syncButton() {
    if (!this.button || this.button.isDestroyed()) return;
    const want = this.active && !this.panicHidden && this.getSettings().showButton;
    if (want && !this.button.isVisible()) this.button.showInactive();
    else if (!want && this.button.isVisible()) this.button.hide();
  }
  // The X: hide the captions until the next answer. The button stays.
  hideCaptions() { this.hiddenByUser = true; if (this.captions && !this.captions.isDestroyed()) this.captions.hide(); }
  // A new answer: show the captions again (unless the hide key hid everything).
  showCaptions() {
    if (!this.active || this.panicHidden) return;
    this.hiddenByUser = false;
    if (this.captions && !this.captions.isDestroyed() && !this.captions.isVisible()) this.captions.showInactive();
  }
  // The hide key: everything goes away, and comes back on the second press.
  panic() {
    if (!this.active) return;
    this.panicHidden = !this.panicHidden;
    if (this.panicHidden) { for (const w of this.windows()) w.hide(); return; }
    if (!this.hiddenByUser && this.captions && !this.captions.isDestroyed()) this.captions.showInactive();
    this.syncButton();
  }
  visible() { return Boolean(this.captions && !this.captions.isDestroyed() && this.captions.isVisible()); }

  // ---------- drag and resize ----------
  // The page tells us when the mouse goes down and up. In between, this follows the cursor ~60 times a second,
  // only while dragging, and moves the window. Nothing runs when nobody is dragging.
  startDrag(win, kind) {
    const { screen } = require('electron');
    const w = win === 'captions' ? this.captions : win === 'button' ? this.button : null;
    if (!w || w.isDestroyed()) return;
    this.stopDrag();
    const s = this.getSettings();
    const p = screen.getCursorScreenPoint(); const b = w.getBounds();
    this.drag = { win, kind: kind === 'resize' && win === 'captions' ? 'resize' : 'move', w, p, b, moved: false, last: null, t0: Date.now(),
      width: Number(s.overlay.width) || 620, lines: Number(s.overlay.lines) || 3, lineHeight: (Number(s.overlay.fontSize) || 26) * 1.35 };
    this.drag.timer = setInterval(() => this.follow(), 16);
    this.drag.safety = setTimeout(() => this.endDrag(win), 30000); // a lost mouse-up never leaves it following forever
  }
  follow() {
    const d = this.drag; if (!d || d.w.isDestroyed()) { this.stopDrag(); return; }
    const { screen } = require('electron');
    const p = screen.getCursorScreenPoint();
    const dx = p.x - d.p.x; const dy = p.y - d.p.y;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    d.moved = true;
    if (d.last && d.last.x === p.x && d.last.y === p.y) return;
    d.last = p;
    if (d.kind === 'move') d.w.setPosition(d.b.x + dx, d.b.y + dy);
    else {
      const r = resized(d, dx, dy);
      if (r.width !== d.rw || r.lines !== d.rl) {
        d.rw = r.width; d.rl = r.lines;
        const b = d.w.getBounds(); d.w.setBounds({ x: b.x, y: b.y, width: r.width + CAP_MARGIN * 2, height: b.height });
        this.sendCaptions('overlay:live', r);
      }
    }
  }
  stopDrag() { if (!this.drag) return; clearInterval(this.drag.timer); clearTimeout(this.drag.safety); this.drag = null; }
  endDrag(win) {
    const d = this.drag; if (!d || d.win !== win) return;
    this.follow();
    this.stopDrag();
    if (d.w.isDestroyed()) return;
    if (!d.moved) { if (win === 'button') this.onClick(); return; }
    const { pick } = this.areas(); const b = d.w.getBounds();
    const fixed = clampRect(b, pick({ x: b.x + b.width / 2, y: b.y + Math.min(b.height, 60) / 2 }));
    if (fixed.x !== b.x || fixed.y !== b.y) d.w.setBounds(fixed);
    if (win === 'button') this.onSave(buttonSave(fixed));
    else if (d.kind === 'move') this.onSave(captionsSave(fixed));
    else this.onSave({ width: d.rw || d.width, lines: d.rl || d.lines });
    this.perf?.log('overlay.drag', { win, kind: d.kind, ms: Date.now() - d.t0 });
  }
}

module.exports = { Overlay, clampRect, captionsBounds, buttonBounds, captionsSave, buttonSave, resized, CAP_MARGIN, BTN_MARGIN };
