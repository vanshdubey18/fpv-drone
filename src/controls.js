/**
 * Input for three control schemes, all producing the same output:
 *   { roll, pitch, yaw } in [-1,1], { throttle } in [0,1]
 *
 *  - Touch: Mode 2 dual virtual sticks (iPad). Left = throttle (vertical,
 *    HOLDS position like a real throttle) + yaw (horizontal, springs to center).
 *    Right = pitch (vertical) + roll (horizontal), both spring to center.
 *  - Gamepad: real RC radios show up as gamepads. Mode 2 axis mapping.
 *  - Keyboard: desktop testing. W/S throttle, A/D yaw, arrows pitch/roll.
 */
export class Controls {
  constructor(root) {
    this.input = { roll: 0, pitch: 0, yaw: 0, throttle: 0 };
    this.invertPitch = false; // false = push stick up -> nose down? we set below

    this._keys = {};
    this._setupKeyboard();

    this.left = this._makeStick(root.querySelector('#stick-left'), true);
    this.right = this._makeStick(root.querySelector('#stick-right'), false);

    this.useGamepad = false;
    window.addEventListener('gamepadconnected', () => { this.useGamepad = true; });
  }

  _setupKeyboard() {
    window.addEventListener('keydown', (e) => { this._keys[e.code] = true; });
    window.addEventListener('keyup', (e) => { this._keys[e.code] = false; });
  }

  /**
   * Virtual stick. `persistVertical` keeps the vertical value when released
   * (throttle behaviour); horizontal always springs back to center.
   */
  _makeStick(el, persistVertical) {
    const knob = el.querySelector('.knob');
    const state = { x: 0, y: 0, active: false, id: null, persistVertical };
    const radius = () => el.clientWidth / 2 - 6;

    const setFromEvent = (clientX, clientY) => {
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const r = radius();
      const len = Math.hypot(dx, dy);
      if (len > r) { dx = (dx / len) * r; dy = (dy / len) * r; }
      state.x = dx / r;          // -1..1
      state.y = -dy / r;         // up = +1
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
    };

    const release = () => {
      state.active = false;
      state.id = null;
      state.x = 0;
      if (!state.persistVertical) state.y = 0;
      const ty = state.persistVertical ? -state.y * radius() : 0;
      knob.style.transform = `translate(0px, ${ty}px)`;
    };

    el.addEventListener('touchstart', (e) => {
      e.preventDefault();
      const t = e.changedTouches[0];
      state.active = true; state.id = t.identifier;
      setFromEvent(t.clientX, t.clientY);
    }, { passive: false });

    el.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (t.identifier === state.id) setFromEvent(t.clientX, t.clientY);
      }
    }, { passive: false });

    const end = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === state.id) release();
      }
    };
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);

    // Mouse fallback (desktop)
    el.addEventListener('mousedown', (e) => {
      state.active = true; state.id = 'mouse';
      setFromEvent(e.clientX, e.clientY);
      const move = (ev) => setFromEvent(ev.clientX, ev.clientY);
      const up = () => {
        release();
        window.removeEventListener('mousemove', move);
        window.removeEventListener('mouseup', up);
      };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
    });

    return state;
  }

  /** Read all sources and merge into this.input. */
  update() {
    // Touch sticks (primary on iPad)
    let roll = this.right.x;
    let pitch = this.right.y;          // push up = pitch forward (nose down dive)
    let yaw = this.left.x;
    let throttle = (this.left.y + 1) / 2; // left stick center = 50% throttle reference
    // For persistVertical throttle, map -1..1 -> 0..1.
    throttle = THREEclamp((this.left.y + 1) / 2, 0, 1);

    let touched = this.left.active || this.right.active ||
      Math.abs(this.left.y) > 0.001;

    // Gamepad (real radios) overrides if sticks idle
    const gp = this._readGamepad();
    if (gp) {
      roll = gp.roll; pitch = gp.pitch; yaw = gp.yaw; throttle = gp.throttle;
      touched = true;
    }

    // Keyboard (desktop) — additive when nothing else active
    const k = this._keys;
    let kThrottle = null;
    if (k['KeyW'] || k['KeyS'] || k['KeyA'] || k['KeyD'] ||
        k['ArrowUp'] || k['ArrowDown'] || k['ArrowLeft'] || k['ArrowRight']) {
      roll = (k['ArrowRight'] ? 1 : 0) - (k['ArrowLeft'] ? 1 : 0);
      pitch = (k['ArrowUp'] ? 1 : 0) - (k['ArrowDown'] ? 1 : 0);
      yaw = (k['KeyD'] ? 1 : 0) - (k['KeyA'] ? 1 : 0);
      // throttle ramps with hold for keyboard
      this._kbThrottle = this._kbThrottle ?? 0;
      if (k['KeyW']) this._kbThrottle = Math.min(1, this._kbThrottle + 0.02);
      if (k['KeyS']) this._kbThrottle = Math.max(0, this._kbThrottle - 0.02);
      kThrottle = this._kbThrottle;
      if (kThrottle !== null) throttle = kThrottle;
      touched = true;
    }

    this.input.roll = clamp(roll, -1, 1);
    this.input.pitch = clamp(pitch, -1, 1);
    this.input.yaw = clamp(yaw, -1, 1);
    this.input.throttle = clamp(throttle, 0, 1);
    this.input.active = touched;
    return this.input;
  }

  _readGamepad() {
    if (!this.useGamepad) return null;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let pad = null;
    for (const p of pads) { if (p) { pad = p; break; } }
    if (!pad || pad.axes.length < 4) return null;
    // Mode 2 default: axis0 = yaw, axis1 = throttle (up=neg), axis2 = roll, axis3 = pitch
    const dz = (v) => (Math.abs(v) < 0.04 ? 0 : v);
    return {
      yaw: dz(pad.axes[0]),
      throttle: clamp((-pad.axes[1] + 1) / 2, 0, 1),
      roll: dz(pad.axes[2]),
      pitch: dz(-pad.axes[3]),
    };
  }
}

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function THREEclamp(v, a, b) { return clamp(v, a, b); }
