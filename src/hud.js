/** Lightweight HUD: speed, altitude, throttle bar, mode, view, crash flash. */
export class HUD {
  constructor(root) {
    this.speedEl = root.querySelector('#hud-speed');
    this.altEl = root.querySelector('#hud-alt');
    this.thrEl = root.querySelector('#hud-throttle-fill');
    this.thrTxt = root.querySelector('#hud-throttle-txt');
    this.viewEl = root.querySelector('#hud-view');
    this.flash = root.querySelector('#crash-flash');
    this._lastCrash = false;
  }

  update(physics, input, viewName) {
    const kmh = physics.speed * 3.6;
    this.speedEl.textContent = `${kmh.toFixed(0)} km/h`;
    this.altEl.textContent = `${physics.position.y.toFixed(1)} m`;
    const t = Math.round(input.throttle * 100);
    this.thrEl.style.height = `${t}%`;
    this.thrTxt.textContent = `${t}%`;
    this.viewEl.textContent = viewName === 'chase' ? 'LOS' : 'FPV';

    if (physics.crashed && physics.crashCooldown > 0.2 && !this._lastCrash) {
      this.flash.classList.add('show');
      setTimeout(() => this.flash.classList.remove('show'), 180);
    }
    this._lastCrash = physics.crashCooldown > 0;
    if (physics.crashCooldown <= 0) physics.crashed = false;
  }
}
