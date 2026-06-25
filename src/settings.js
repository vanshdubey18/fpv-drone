/**
 * Sensitivity / rates settings panel.
 *
 * "Sensitivity" in FPV terms is your rates — how fast the quad rotates for a
 * given stick movement. We expose:
 *   - Sensitivity: scales max rotation rate (deg/s).
 *   - Expo: softens response around stick center for finer control.
 * Plus Beginner / Sport / Pro presets. Persists to localStorage.
 */
const KEY = 'fpv.tuning.v1';
const PRESETS = {
  beginner: { sensitivity: 0.55, expo: 0.55 },
  sport:    { sensitivity: 0.85, expo: 0.45 },
  pro:      { sensitivity: 1.20, expo: 0.30 },
};

export class Settings {
  constructor(physics) {
    this.physics = physics;
    this.tuning = this._load();
    this._build();
    this.apply();
  }

  _load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const t = JSON.parse(raw);
        if (typeof t.sensitivity === 'number' && typeof t.expo === 'number') return t;
      }
    } catch (e) { /* ignore */ }
    return { ...PRESETS.sport };
  }

  _save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.tuning)); } catch (e) { /* ignore */ }
  }

  apply() {
    this.physics.setTuning(this.tuning.sensitivity, this.tuning.expo);
    this._sync();
  }

  _build() {
    const panel = document.createElement('div');
    panel.id = 'settings-panel';
    panel.className = 'hidden';
    panel.innerHTML = `
      <div class="settings-card">
        <div class="settings-head">
          <span>FLIGHT FEEL</span>
          <button id="settings-close" class="settings-x">✕</button>
        </div>

        <div class="preset-row">
          <button class="preset" data-preset="beginner">Beginner</button>
          <button class="preset" data-preset="sport">Sport</button>
          <button class="preset" data-preset="pro">Pro</button>
        </div>

        <label class="slider-row">
          <div class="slider-top"><span>Sensitivity</span><span id="val-sens">1.0×</span></div>
          <input id="sl-sens" type="range" min="0.4" max="1.6" step="0.05" />
          <div class="slider-sub" id="sub-sens">max rotation 850°/s</div>
        </label>

        <label class="slider-row">
          <div class="slider-top"><span>Expo (smoothness)</span><span id="val-expo">0.40</span></div>
          <input id="sl-expo" type="range" min="0" max="0.85" step="0.05" />
          <div class="slider-sub">higher = gentler around center, snappy at the edges</div>
        </label>

        <p class="settings-tip">Lower sensitivity + higher expo = easier to fly. Crank both the other way for race/freestyle response.</p>
      </div>`;
    document.body.appendChild(panel);
    this.panel = panel;

    this.slSens = panel.querySelector('#sl-sens');
    this.slExpo = panel.querySelector('#sl-expo');
    this.valSens = panel.querySelector('#val-sens');
    this.valExpo = panel.querySelector('#val-expo');
    this.subSens = panel.querySelector('#sub-sens');

    this.slSens.addEventListener('input', () => {
      this.tuning.sensitivity = parseFloat(this.slSens.value);
      this.apply(); this._save();
    });
    this.slExpo.addEventListener('input', () => {
      this.tuning.expo = parseFloat(this.slExpo.value);
      this.apply(); this._save();
    });
    panel.querySelectorAll('.preset').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.tuning = { ...PRESETS[btn.dataset.preset] };
        this.apply(); this._save();
      });
    });
    panel.querySelector('#settings-close').addEventListener('click', () => this.toggle(false));
    panel.addEventListener('click', (e) => { if (e.target === panel) this.toggle(false); });
  }

  _sync() {
    if (!this.slSens) return;
    this.slSens.value = this.tuning.sensitivity;
    this.slExpo.value = this.tuning.expo;
    this.valSens.textContent = `${this.tuning.sensitivity.toFixed(2)}×`;
    this.valExpo.textContent = this.tuning.expo.toFixed(2);
    this.subSens.textContent = `max rotation ${this.physics.maxRateDeg}°/s`;
    // highlight active preset
    this.panel.querySelectorAll('.preset').forEach((b) => {
      const p = PRESETS[b.dataset.preset];
      const on = Math.abs(p.sensitivity - this.tuning.sensitivity) < 0.001 &&
                 Math.abs(p.expo - this.tuning.expo) < 0.001;
      b.classList.toggle('active', on);
    });
  }

  toggle(force) {
    const show = force !== undefined ? force : this.panel.classList.contains('hidden');
    this.panel.classList.toggle('hidden', !show);
  }
}
