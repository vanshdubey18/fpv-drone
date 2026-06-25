import * as THREE from 'three';

/**
 * The flying map: an open freestyle/race "bando" field with real-FPV-style
 * obstacles — race gates you fly THROUGH, flags, shipping containers, a
 * building you can dive around, trees, and air gates for line practice.
 *
 * `colliders` is an array of {min, max} world-space AABBs the physics uses.
 */
export class World {
  constructor(scene) {
    this.scene = scene;
    this.colliders = [];
    this.gates = []; // {position, radius} for future scoring/checkpoints
    this.spawn = { position: new THREE.Vector3(0, 1.2, 18), heading: Math.PI };

    this._buildSky();
    this._buildGround();
    this._buildLights();
    this._buildCourse();
  }

  _addCollider(center, size) {
    const half = size.clone().multiplyScalar(0.5);
    this.colliders.push({
      min: center.clone().sub(half),
      max: center.clone().add(half),
    });
  }

  _buildSky() {
    // Gradient sky via large inverted sphere.
    const geo = new THREE.SphereGeometry(900, 32, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {
        top: { value: new THREE.Color(0x4a90d9) },
        bottom: { value: new THREE.Color(0xcfe7ff) },
      },
      vertexShader: `
        varying vec3 vPos;
        void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }
      `,
      fragmentShader: `
        varying vec3 vPos;
        uniform vec3 top; uniform vec3 bottom;
        void main(){
          float h = clamp((normalize(vPos).y * 0.5 + 0.5), 0.0, 1.0);
          gl_FragColor = vec4(mix(bottom, top, pow(h, 0.6)), 1.0);
        }
      `,
    });
    this.scene.add(new THREE.Mesh(geo, mat));
    this.scene.fog = new THREE.Fog(0xbcd9f2, 120, 700);
  }

  _buildGround() {
    const size = 800;
    const geo = new THREE.PlaneGeometry(size, size, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshLambertMaterial({ color: 0x4f7a3a });
    const ground = new THREE.Mesh(geo, mat);
    ground.receiveShadow = true;
    this.scene.add(ground);

    // Subtle grid so motion/altitude is readable (helps depth perception).
    const grid = new THREE.GridHelper(size, 160, 0x3c5e2c, 0x3c5e2c);
    grid.position.y = 0.02;
    grid.material.opacity = 0.35;
    grid.material.transparent = true;
    this.scene.add(grid);
  }

  _buildLights() {
    const sun = new THREE.DirectionalLight(0xffffff, 2.1);
    sun.position.set(60, 120, 40);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const s = 80;
    sun.shadow.camera.left = -s; sun.shadow.camera.right = s;
    sun.shadow.camera.top = s; sun.shadow.camera.bottom = -s;
    sun.shadow.camera.near = 1; sun.shadow.camera.far = 400;
    sun.shadow.bias = -0.0004;
    this.scene.add(sun);
    this.scene.add(new THREE.HemisphereLight(0xbcd9f2, 0x4f7a3a, 0.9));
  }

  // ---- Obstacle builders -------------------------------------------------

  _box(center, size, color, opts = {}) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(size.x, size.y, size.z),
      new THREE.MeshLambertMaterial({ color })
    );
    mesh.position.copy(center);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    if (opts.solid !== false) this._addCollider(center, size);
    return mesh;
  }

  /** A square FPV race gate you fly through; only the frame is solid. */
  _squareGate(x, z, rotY = 0, opening = 4.0, color = 0xff5a3c) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.rotation.y = rotY;
    const bar = 0.35;
    const baseY = 1.6;            // bottom of opening off the ground
    const h = opening;           // opening size
    const top = baseY + h;
    const cx = 0;

    const make = (px, py, pz, sx, sy, sz) => {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(sx, sy, sz),
        new THREE.MeshLambertMaterial({ color })
      );
      m.position.set(px, py, pz);
      m.castShadow = true;
      group.add(m);
      // collider in world space
      const center = new THREE.Vector3(px, py, pz)
        .applyEuler(new THREE.Euler(0, rotY, 0))
        .add(new THREE.Vector3(x, 0, z));
      // size axis-aligned approx (gates are axis-ish); use rotated extents
      this._addRotatedCollider(center, new THREE.Vector3(sx, sy, sz), rotY);
    };

    make(cx - h / 2, baseY + h / 2, 0, bar, h + bar, bar);     // left post
    make(cx + h / 2, baseY + h / 2, 0, bar, h + bar, bar);     // right post
    make(cx, top, 0, h + bar, bar, bar);                       // top bar
    make(cx, baseY, 0, h + bar, bar, bar);                     // bottom bar
    // legs to ground
    make(cx - h / 2, baseY / 2, 0, bar, baseY, bar);
    make(cx + h / 2, baseY / 2, 0, bar, baseY, bar);

    this.scene.add(group);
    this.gates.push({
      position: new THREE.Vector3(x, baseY + h / 2, z),
      radius: h / 2,
    });
  }

  _addRotatedCollider(center, size, rotY) {
    // For modest rotations we expand the AABB to cover the rotated box.
    const c = Math.abs(Math.cos(rotY)), s = Math.abs(Math.sin(rotY));
    const ex = size.x * c + size.z * s;
    const ez = size.x * s + size.z * c;
    this._addCollider(center, new THREE.Vector3(ex, size.y, ez));
  }

  /** A round air gate (flag hoop) — large opening, thin ring, fly through. */
  _airGate(x, y, z, radius = 3, rotY = 0, color = 0xffd23f) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(radius, 0.18, 12, 36),
      new THREE.MeshLambertMaterial({ color })
    );
    ring.position.set(x, y, z);
    ring.rotation.y = rotY + Math.PI / 2;
    ring.castShadow = true;
    this.scene.add(ring);
    // approximate the ring as a thin solid torus: 8 collider boxes around it
    const seg = 10;
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const px = x + Math.cos(a) * radius * Math.cos(rotY + Math.PI / 2);
      const pz = z + Math.cos(a) * radius * Math.sin(rotY + Math.PI / 2);
      const py = y + Math.sin(a) * radius;
      this._addCollider(new THREE.Vector3(px, py, pz), new THREE.Vector3(0.4, 0.4, 0.4));
    }
    this.gates.push({ position: new THREE.Vector3(x, y, z), radius });
  }

  _flag(x, z, color) {
    const pole = this._box(
      new THREE.Vector3(x, 2.5, z), new THREE.Vector3(0.12, 5, 0.12), 0xeeeeee
    );
    const cloth = new THREE.Mesh(
      new THREE.PlaneGeometry(1.6, 1.0),
      new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide })
    );
    cloth.position.set(x + 0.85, 4.3, z);
    this.scene.add(cloth);
  }

  _tree(x, z, scale = 1) {
    const trunk = this._box(
      new THREE.Vector3(x, 1.6 * scale, z),
      new THREE.Vector3(0.5 * scale, 3.2 * scale, 0.5 * scale), 0x6b4a2b
    );
    const foliage = new THREE.Mesh(
      new THREE.IcosahedronGeometry(2.0 * scale, 0),
      new THREE.MeshLambertMaterial({ color: 0x356b2c, flatShading: true })
    );
    foliage.position.set(x, 4.2 * scale, z);
    foliage.castShadow = true;
    this.scene.add(foliage);
    this._addCollider(
      new THREE.Vector3(x, 4.2 * scale, z),
      new THREE.Vector3(3.2 * scale, 3.2 * scale, 3.2 * scale)
    );
  }

  _building(x, z, w, h, d, color = 0x9a9a9a) {
    this._box(new THREE.Vector3(x, h / 2, z), new THREE.Vector3(w, h, d), color);
  }

  _container(x, z, rotY, color) {
    const size = new THREE.Vector3(6, 2.6, 2.4);
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(size.x, size.y, size.z),
      new THREE.MeshLambertMaterial({ color })
    );
    m.position.set(x, size.y / 2, z);
    m.rotation.y = rotY;
    m.castShadow = true; m.receiveShadow = true;
    this.scene.add(m);
    this._addRotatedCollider(new THREE.Vector3(x, size.y / 2, z), size, rotY);
  }

  _buildCourse() {
    // A short race/freestyle line through the field.
    this._squareGate(0, 8, 0, 4.0, 0xff5a3c);
    this._squareGate(-14, -6, Math.PI / 5, 3.5, 0x3ca0ff);
    this._squareGate(16, -20, -Math.PI / 6, 3.5, 0x59d35e);
    this._airGate(0, 9, -36, 3.2, 0, 0xffd23f);
    this._squareGate(-22, -46, Math.PI / 8, 4.0, 0xff5a3c);

    // Power-loop / dive feature: a tall building with an air gate beside it.
    this._building(34, 6, 10, 22, 10, 0x8c8f99);
    this._airGate(34, 16, 18, 4.0, Math.PI / 2, 0xffd23f);

    // Shipping containers to fly over/around (bando vibe).
    this._container(-30, 14, 0.2, 0xcf5a3c);
    this._container(-30, 17, 0.2, 0x3c7fcf);
    this._container(-24, 14, 0.2, 0x4a9a4a);
    this._container(22, 26, Math.PI / 2.2, 0xd1a23c);

    // Flags marking the line.
    this._flag(6, 8, 0xff3344);
    this._flag(-6, 8, 0xffffff);
    this._flag(10, -20, 0x33aaff);

    // Trees scattered for proximity / juice.
    const trees = [
      [40, -10, 1.3], [46, 4, 1.0], [-40, -20, 1.2], [-46, 6, 1.4],
      [12, 30, 1.1], [-12, 34, 1.0], [28, -40, 1.3], [-30, -38, 1.1],
      [50, 30, 1.5], [-52, -10, 1.2],
    ];
    for (const [tx, tz, ts] of trees) this._tree(tx, tz, ts);

    // A low wall to skim / juice rolls over.
    this._box(new THREE.Vector3(0, 1, 40), new THREE.Vector3(24, 2, 0.6), 0xb0794a);
  }
}
