import * as THREE from 'three';

/**
 * The flying map. Built for looks as well as flight:
 *  - PBR (MeshStandardMaterial) everything, lit by sun + sky environment map.
 *  - Procedurally textured ground (canvas noise) instead of a flat green plane.
 *  - Glowing emissive NEON race gates that bloom in post.
 *  - Instanced grass tufts, distant mountains, containers, building, trees.
 *
 * `colliders` is an array of {min,max} AABBs the physics queries.
 */
export class World {
  constructor(scene, sunDir) {
    this.scene = scene;
    this.colliders = [];
    this.gates = [];
    this.animated = []; // {mesh, fn}
    this.spawn = { position: new THREE.Vector3(0, 1.4, 22), heading: 0 };

    this._buildLights(sunDir);
    this._buildGround();
    this._buildGrass();
    this._buildMountains();
    this._buildCourse();
  }

  _addCollider(center, size) {
    const half = size.clone().multiplyScalar(0.5);
    this.colliders.push({ min: center.clone().sub(half), max: center.clone().add(half) });
  }

  _buildLights(sunDir) {
    const sun = new THREE.DirectionalLight(0xfff3e0, 3.2);
    sun.position.copy(sunDir).multiplyScalar(150);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const s = 90;
    sun.shadow.camera.left = -s; sun.shadow.camera.right = s;
    sun.shadow.camera.top = s; sun.shadow.camera.bottom = -s;
    sun.shadow.camera.near = 1; sun.shadow.camera.far = 500;
    sun.shadow.bias = -0.0003;
    this.scene.add(sun);
    this.scene.add(new THREE.HemisphereLight(0xaecbff, 0x5a6b3a, 0.45));
  }

  // ---- Procedural textures (canvas, no external files) -------------------

  _groundTexture() {
    const size = 512;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#3f5a28';
    ctx.fillRect(0, 0, size, size);
    // mottled grass noise
    for (let i = 0; i < 26000; i++) {
      const x = Math.random() * size, y = Math.random() * size;
      const g = 60 + Math.random() * 90;
      const r = 30 + Math.random() * 40;
      ctx.fillStyle = `rgba(${r | 0},${g | 0},${(r * 0.6) | 0},${0.18 + Math.random() * 0.22})`;
      ctx.fillRect(x, y, 1 + Math.random() * 2, 1 + Math.random() * 2);
    }
    // dirt patches
    for (let i = 0; i < 40; i++) {
      const x = Math.random() * size, y = Math.random() * size;
      const rad = 8 + Math.random() * 26;
      const grd = ctx.createRadialGradient(x, y, 0, x, y, rad);
      grd.addColorStop(0, 'rgba(90,70,45,0.5)');
      grd.addColorStop(1, 'rgba(90,70,45,0)');
      ctx.fillStyle = grd;
      ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(60, 60);
    tex.anisotropy = 8;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _buildGround() {
    const geo = new THREE.PlaneGeometry(1600, 1600, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({
      map: this._groundTexture(), roughness: 1, metalness: 0,
    });
    const ground = new THREE.Mesh(geo, mat);
    ground.receiveShadow = true;
    this.scene.add(ground);
  }

  _buildGrass() {
    // Instanced grass tufts in the play area for proximity/juice + depth cues.
    const blade = new THREE.PlaneGeometry(0.12, 0.55);
    blade.translate(0, 0.27, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x5b8a36, roughness: 1, side: THREE.DoubleSide,
      alphaTest: 0.1,
    });
    const COUNT = 9000;
    const mesh = new THREE.InstancedMesh(blade, mat, COUNT);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    this._grassPhase = [];
    for (let i = 0; i < COUNT; i++) {
      const r = 10 + Math.random() * 120;
      const a = Math.random() * Math.PI * 2;
      pos.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      q.setFromAxisAngle(up, Math.random() * Math.PI);
      const h = 0.6 + Math.random() * 0.9;
      scl.set(1, h, 1);
      m.compose(pos, q, scl);
      mesh.setMatrixAt(i, m);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
  }

  _buildMountains() {
    // Low-poly ridge ring on the horizon for scale and atmosphere.
    const mat = new THREE.MeshStandardMaterial({ color: 0x6b7a8c, roughness: 1, flatShading: true });
    const ring = 12;
    for (let i = 0; i < ring; i++) {
      const a = (i / ring) * Math.PI * 2;
      const dist = 620 + Math.random() * 120;
      const h = 70 + Math.random() * 120;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(120 + Math.random() * 80, h, 5), mat);
      cone.position.set(Math.cos(a) * dist, h / 2 - 10, Math.sin(a) * dist);
      cone.rotation.y = Math.random() * Math.PI;
      this.scene.add(cone);
    }
  }

  // ---- Obstacle builders -------------------------------------------------

  _mat(color, opts = {}) {
    return new THREE.MeshStandardMaterial({
      color, roughness: opts.roughness ?? 0.85, metalness: opts.metalness ?? 0.05,
      emissive: opts.emissive ?? 0x000000, emissiveIntensity: opts.emissiveIntensity ?? 1,
    });
  }

  _box(center, size, mat, solid = true) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), mat);
    mesh.position.copy(center);
    mesh.castShadow = true; mesh.receiveShadow = true;
    this.scene.add(mesh);
    if (solid) this._addCollider(center, size);
    return mesh;
  }

  _addRotatedCollider(center, size, rotY) {
    const c = Math.abs(Math.cos(rotY)), s = Math.abs(Math.sin(rotY));
    const ex = size.x * c + size.z * s;
    const ez = size.x * s + size.z * c;
    this._addCollider(center, new THREE.Vector3(ex, size.y, ez));
  }

  /** Glowing neon square gate. Tube frame is emissive (blooms). Fly through it. */
  _neonGate(x, z, rotY, opening, color) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.rotation.y = rotY;
    const tube = 0.16;
    const baseY = 1.8;
    const h = opening;
    const frameMat = this._mat(0x101216, { roughness: 0.5, metalness: 0.6 });
    const neonMat = new THREE.MeshStandardMaterial({
      color, emissive: color, emissiveIntensity: 4.5, roughness: 0.4, metalness: 0.2,
    });

    const seg = (px, py, sx, sy) => {
      // dark frame
      const f = new THREE.Mesh(new THREE.BoxGeometry(sx + 0.12, sy + 0.12, tube + 0.12), frameMat);
      f.position.set(px, py, 0); f.castShadow = true; group.add(f);
      // neon tube on the inner face
      const n = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, tube), neonMat);
      n.position.set(px, py, tube * 0.6); group.add(n);
      const center = new THREE.Vector3(px, py, 0)
        .applyEuler(new THREE.Euler(0, rotY, 0)).add(new THREE.Vector3(x, 0, z));
      this._addRotatedCollider(center, new THREE.Vector3(sx, sy, tube), rotY);
    };
    const top = baseY + h;
    seg(-h / 2, baseY + h / 2, tube, h);     // left
    seg(h / 2, baseY + h / 2, tube, h);      // right
    seg(0, top, h + tube, tube);             // top
    seg(0, baseY, h + tube, tube);           // bottom
    // legs
    const legMat = this._mat(0x15171c, { metalness: 0.5, roughness: 0.6 });
    for (const lx of [-h / 2, h / 2]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(tube + 0.06, baseY, tube + 0.06), legMat);
      leg.position.set(lx, baseY / 2, 0); leg.castShadow = true; group.add(leg);
      const center = new THREE.Vector3(lx, baseY / 2, 0)
        .applyEuler(new THREE.Euler(0, rotY, 0)).add(new THREE.Vector3(x, 0, z));
      this._addRotatedCollider(center, new THREE.Vector3(tube, baseY, tube), rotY);
    }
    this.scene.add(group);
    this.gates.push({ position: new THREE.Vector3(x, baseY + h / 2, z), radius: h / 2 });
  }

  /** Round glowing air-gate (hoop) you dive through. */
  _airGate(x, y, z, radius, rotY, color) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(radius, 0.16, 16, 48),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 4, roughness: 0.4 })
    );
    ring.position.set(x, y, z);
    ring.rotation.y = rotY + Math.PI / 2;
    ring.castShadow = true;
    this.scene.add(ring);
    const seg = 12;
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const px = x + Math.cos(a) * radius * Math.cos(rotY + Math.PI / 2);
      const pz = z + Math.cos(a) * radius * Math.sin(rotY + Math.PI / 2);
      const py = y + Math.sin(a) * radius;
      this._addCollider(new THREE.Vector3(px, py, pz), new THREE.Vector3(0.35, 0.35, 0.35));
    }
    this.gates.push({ position: new THREE.Vector3(x, y, z), radius });
  }

  _flag(x, z, color) {
    this._box(new THREE.Vector3(x, 2.5, z), new THREE.Vector3(0.1, 5, 0.1),
      this._mat(0xdddddd, { metalness: 0.6, roughness: 0.4 }));
    const cloth = new THREE.Mesh(
      new THREE.PlaneGeometry(1.6, 1.0),
      new THREE.MeshStandardMaterial({ color, roughness: 0.9, side: THREE.DoubleSide })
    );
    cloth.position.set(x + 0.85, 4.3, z);
    cloth.castShadow = true;
    this.scene.add(cloth);
    this.animated.push({ mesh: cloth, base: 4.3, fn: (t) => { cloth.rotation.y = Math.sin(t * 2 + x) * 0.25; } });
  }

  _tree(x, z, scale = 1) {
    this._box(new THREE.Vector3(x, 1.7 * scale, z),
      new THREE.Vector3(0.5 * scale, 3.4 * scale, 0.5 * scale),
      this._mat(0x5b3f24, { roughness: 1 }));
    const foliageMat = this._mat(0x2f5d27, { roughness: 1 });
    foliageMat.flatShading = true;
    for (let i = 0; i < 3; i++) {
      const fol = new THREE.Mesh(new THREE.IcosahedronGeometry((2.2 - i * 0.4) * scale, 0), foliageMat);
      fol.position.set(x + (Math.random() - 0.5), (3.8 + i * 1.3) * scale, z + (Math.random() - 0.5));
      fol.castShadow = true;
      this.scene.add(fol);
    }
    this._addCollider(new THREE.Vector3(x, 4.5 * scale, z),
      new THREE.Vector3(3.4 * scale, 4 * scale, 3.4 * scale));
  }

  _building(x, z, w, h, d) {
    const mat = this._mat(0x8d929c, { roughness: 0.7, metalness: 0.2 });
    this._box(new THREE.Vector3(x, h / 2, z), new THREE.Vector3(w, h, d), mat);
    // window strips (emissive, subtle)
    const winMat = new THREE.MeshStandardMaterial({ color: 0x223044, emissive: 0x335577, emissiveIntensity: 0.6, roughness: 0.3, metalness: 0.4 });
    for (let yy = 3; yy < h - 1; yy += 3) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(w * 0.92, 1.1, d * 0.92), winMat);
      strip.position.set(x, yy, z);
      this.scene.add(strip);
    }
  }

  _container(x, z, rotY, color) {
    const size = new THREE.Vector3(6, 2.6, 2.4);
    const mat = this._mat(color, { roughness: 0.6, metalness: 0.35 });
    const m = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), mat);
    m.position.set(x, size.y / 2, z);
    m.rotation.y = rotY;
    m.castShadow = true; m.receiveShadow = true;
    this.scene.add(m);
    this._addRotatedCollider(new THREE.Vector3(x, size.y / 2, z), size, rotY);
  }

  _buildCourse() {
    // Neon race line
    this._neonGate(0, 8, 0, 4.2, 0xff2a6d);
    this._neonGate(-15, -7, Math.PI / 5, 3.6, 0x18e0ff);
    this._neonGate(17, -22, -Math.PI / 6, 3.6, 0x39ff7a);
    this._airGate(0, 9, -38, 3.4, 0, 0xffd23f);
    this._neonGate(-24, -48, Math.PI / 8, 4.2, 0xff2a6d);

    // Dive feature: tall building + air gate beside it
    this._building(36, 6, 11, 26, 11);
    this._airGate(36, 18, 19, 4.2, Math.PI / 2, 0xffd23f);

    // Bando containers
    this._container(-32, 15, 0.2, 0xc8472f);
    this._container(-32, 18, 0.2, 0x2f6fc8);
    this._container(-26, 15, 0.2, 0x3f8c3f);
    this._container(-29, 17.5, 0.2, 0xd1a23c); // stacked
    this._container(24, 28, Math.PI / 2.2, 0xd1a23c);

    // Flags
    this._flag(7, 8, 0xff3344);
    this._flag(-7, 8, 0xffffff);
    this._flag(11, -22, 0x33aaff);

    // Trees
    const trees = [
      [44, -12, 1.4], [50, 5, 1.1], [-44, -22, 1.3], [-50, 7, 1.5],
      [13, 33, 1.2], [-13, 37, 1.1], [30, -44, 1.4], [-33, -42, 1.2],
      [55, 33, 1.6], [-57, -11, 1.3], [-20, 28, 1.1], [22, -8, 1.0],
    ];
    for (const [tx, tz, ts] of trees) this._tree(tx, tz, ts);

    // Skim wall
    this._box(new THREE.Vector3(0, 1, 44), new THREE.Vector3(26, 2, 0.6),
      this._mat(0xb0794a, { roughness: 0.9 }));
  }

  update(dt) {
    this._t = (this._t || 0) + dt;
    for (const a of this.animated) a.fn(this._t);
  }
}
