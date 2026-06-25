import * as THREE from 'three';

const DEG2RAD = Math.PI / 180;

/**
 * Realistic FPV quad flight model (Acro / Rate mode).
 *
 * Core ideas that make it feel like a real freestyle quad:
 *  - Sticks command BODY ROTATION RATES (deg/s), not tilt angle. Release sticks
 *    and the quad holds its attitude. No self-leveling. (Acro mode.)
 *  - Betaflight "Actual Rates" curve so the numbers match a real quad config.
 *  - Throttle is raw collective thrust along the quad's local up axis. You must
 *    tilt the quad and then add throttle to move. No altitude hold.
 *  - Air mode: full rotational authority even at zero throttle.
 *  - Gravity + quadratic aerodynamic drag for a realistic top speed.
 */
export class QuadPhysics {
  constructor() {
    // --- Tunable flight characteristics (real 5" freestyle ballpark) ---
    this.thrustToWeight = 2.9;          // max thrust / weight
    this.gravity = 9.81;                // m/s^2
    this.maxThrustAccel = this.thrustToWeight * this.gravity; // m/s^2 at 100% throttle

    // Betaflight Actual Rates (deg/s). These transfer directly to a real quad.
    // `baseRates` are the reference values; live `rates` are derived from them
    // via the user's sensitivity/expo tuning (see setTuning).
    this.baseRates = {
      roll:  { center: 200, max: 850 },
      pitch: { center: 200, max: 850 },
      yaw:   { center: 180, max: 600 },
    };
    this.rates = {
      roll:  { center: 200, max: 850, expo: 0.40 },
      pitch: { center: 200, max: 850, expo: 0.40 },
      yaw:   { center: 180, max: 600, expo: 0.40 },
    };
    this.tuning = { sensitivity: 1.0, expo: 0.40 };
    this.setTuning(this.tuning.sensitivity, this.tuning.expo);

    // How fast the quad's actual rotation tracks the commanded rate.
    // Small time constant = snappy, well-tuned PID feel.
    this.rateTau = 0.035;               // seconds

    // Aerodynamic drag. Tuned so terminal-ish horizontal speed ~30 m/s.
    this.linearDrag = 0.011;            // quadratic drag coefficient
    this.bodyDragAniso = 0.55;          // extra drag on the quad's vertical axis

    this.mass = 0.65;                   // kg (just for readouts)
    this.radius = 0.22;                 // collision sphere radius (m)

    this.reset();
  }

  /**
   * Apply pilot tuning.
   *  - sensitivity: scales the max rotation rate (how reactive the quad is).
   *  - expo: 0..0.9, softer/finer control around stick center.
   * Center sensitivity also scales (a touch less) so the whole curve stays
   * consistent. Updates the live `rates` from `baseRates`.
   */
  setTuning(sensitivity, expo) {
    this.tuning.sensitivity = sensitivity;
    this.tuning.expo = expo;
    for (const axis of ['roll', 'pitch', 'yaw']) {
      const b = this.baseRates[axis];
      this.rates[axis].max = b.max * sensitivity;
      this.rates[axis].center = b.center * (0.6 + 0.4 * sensitivity);
      this.rates[axis].expo = expo;
    }
  }

  /** Max commanded roll/pitch rate in deg/s (for HUD readout). */
  get maxRateDeg() { return Math.round(this.rates.roll.max); }

  reset(position = new THREE.Vector3(0, 1.2, 0), heading = 0) {
    this.position = position.clone();
    this.velocity = new THREE.Vector3(0, 0, 0);
    this.orientation = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0), heading
    );
    this.angularVelocity = new THREE.Vector3(0, 0, 0); // body rates rad/s (x=pitch,y=yaw,z=roll)
    this.crashed = false;
    this.crashCooldown = 0;
    this.speed = 0;
  }

  /** Betaflight "Actual Rates" mapping: signed stick [-1,1] -> rad/s. */
  _actualRate(stick, r) {
    const a = Math.min(1, Math.abs(stick));
    const sign = Math.sign(stick);
    const expoShape = a * a * a * r.expo + a * (1 - r.expo);
    const stickMovement = Math.max(0, r.max - r.center);
    const degPerSec = stick * r.center + sign * stickMovement * expoShape;
    return degPerSec * DEG2RAD;
  }

  /**
   * Advance the simulation.
   * input: { roll, pitch, yaw } in [-1,1], { throttle } in [0,1]
   */
  step(input, dt, world) {
    if (this.crashCooldown > 0) {
      this.crashCooldown = Math.max(0, this.crashCooldown - dt);
    }

    // --- 1. Commanded body rates from sticks ---
    // FPV/RC convention: push right stick forward (pitch +) => nose DOWN => fly
    // forward; push right => roll right. Hence the sign flips below.
    const desired = new THREE.Vector3(
      this._actualRate(-input.pitch, this.rates.pitch), // pitch about body X (nose down on +stick)
      this._actualRate(input.yaw,    this.rates.yaw),   // yaw   about body Y
      this._actualRate(-input.roll,  this.rates.roll)   // roll  about body Z (right roll on +stick)
    );

    // First-order tracking toward the commanded rate (simulates tight PID).
    const k = Math.min(1, dt / this.rateTau);
    this.angularVelocity.lerp(desired, k);

    // --- 2. Integrate orientation from body rates ---
    const av = this.angularVelocity;
    const angle = av.length() * dt;
    if (angle > 1e-9) {
      const axis = av.clone().normalize();
      const dq = new THREE.Quaternion().setFromAxisAngle(axis, angle);
      // body-frame rotation: q = q * dq
      this.orientation.multiply(dq).normalize();
    }

    // --- 3. Forces ---
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.orientation);
    const thrust = up.multiplyScalar(input.throttle * this.maxThrustAccel);

    const gravity = new THREE.Vector3(0, -this.gravity, 0);

    // Quadratic drag, with anisotropy: a quad has more drag along its body-up
    // axis (the flat disc) than edge-on. Approximated in world space.
    const v = this.velocity;
    const speed = v.length();
    const drag = new THREE.Vector3();
    if (speed > 1e-4) {
      const vUpComp = up.clone().multiplyScalar(v.dot(up)); // velocity along body up
      const cd = this.linearDrag;
      drag.copy(v).multiplyScalar(-cd * speed);
      drag.addScaledVector(vUpComp, -cd * speed * this.bodyDragAniso);
    }

    const accel = new THREE.Vector3().add(thrust).add(gravity).add(drag);

    // --- 4. Integrate velocity & position (semi-implicit Euler) ---
    this.velocity.addScaledVector(accel, dt);
    this.position.addScaledVector(this.velocity, dt);

    // --- 5. Collisions ---
    if (world) this._resolveCollisions(world, dt);

    this.speed = this.velocity.length();
    return this;
  }

  _crash(normal) {
    // Kill most energy, give a little bounce, brief input cushion.
    const into = this.velocity.dot(normal);
    if (into < 0) this.velocity.addScaledVector(normal, -into * 1.3);
    this.velocity.multiplyScalar(0.25);
    this.angularVelocity.multiplyScalar(0.4);
    this.crashed = true;
    this.crashCooldown = 0.25;
  }

  _resolveCollisions(world, dt) {
    const r = this.radius;

    // Ground
    if (this.position.y < r) {
      this.position.y = r;
      const n = new THREE.Vector3(0, 1, 0);
      const impact = -this.velocity.y;
      if (impact > 2.5) this._crash(n);
      else {
        // soft landing / ground friction
        if (this.velocity.y < 0) this.velocity.y = 0;
        this.velocity.x *= 0.85;
        this.velocity.z *= 0.85;
      }
    }

    // Solid obstacle boxes (sphere vs AABB)
    for (const box of world.colliders) {
      const cx = THREE.MathUtils.clamp(this.position.x, box.min.x, box.max.x);
      const cy = THREE.MathUtils.clamp(this.position.y, box.min.y, box.max.y);
      const cz = THREE.MathUtils.clamp(this.position.z, box.min.z, box.max.z);
      const dx = this.position.x - cx;
      const dy = this.position.y - cy;
      const dz = this.position.z - cz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < r * r) {
        const d = Math.sqrt(d2) || 1e-4;
        const n = new THREE.Vector3(dx / d, dy / d, dz / d);
        // push out
        this.position.addScaledVector(n, r - d);
        const impact = -this.velocity.dot(n);
        if (impact > 2.0) this._crash(n);
        else this.velocity.addScaledVector(n, impact); // slide
      }
    }
  }
}
