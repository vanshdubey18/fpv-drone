import * as THREE from 'three';

/**
 * Visual quad (PBR) + the two cameras a real FPV pilot uses:
 *  - FPV camera: on the quad, ~30deg uptilt, wide FOV (goggle view).
 *  - Chase camera: smooth 3rd-person follow (line-of-sight view).
 */
export class Drone {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);

    const body = new THREE.Group();
    body.scale.setScalar(1.5); // visual scale-up for readability (collider unchanged)
    this.group.add(body);
    this.body = body;

    const carbon = new THREE.MeshStandardMaterial({ color: 0x16181d, roughness: 0.45, metalness: 0.7 });
    const alu = new THREE.MeshStandardMaterial({ color: 0x4a4e57, roughness: 0.35, metalness: 0.85 });

    // Stacked frame plates
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.012, 0.2), carbon);
    top.position.y = 0.03; body.add(top);
    const bottom = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.012, 0.2), carbon);
    bottom.position.y = -0.01; body.add(bottom);
    const stack = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, 0.07), alu);
    stack.position.y = 0.01; body.add(stack);

    // FPV camera pod at the front, tilted up
    const camPod = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.05),
      new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.3, metalness: 0.3 }));
    camPod.position.set(0, 0.055, -0.1); camPod.rotation.x = -0.5; body.add(camPod);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.02, 12),
      new THREE.MeshStandardMaterial({ color: 0x1133ff, emissive: 0x1133ff, emissiveIntensity: 0.6, roughness: 0.1, metalness: 0.5 }));
    lens.rotation.x = Math.PI / 2 - 0.5; lens.position.set(0, 0.065, -0.125); body.add(lens);

    // Arms, motors, props, LEDs
    this.props = [];
    const arms = 0.16;
    const corners = [
      [arms, -arms, 0x18e0ff, 1],   // front-right
      [-arms, -arms, 0xff2a6d, -1],  // front-left
      [arms, arms, 0xffffff, -1],    // rear-right
      [-arms, arms, 0xffffff, 1],    // rear-left
    ];
    const armMat = new THREE.MeshStandardMaterial({ color: 0x1a1c21, roughness: 0.5, metalness: 0.6 });
    const motorMat = new THREE.MeshStandardMaterial({ color: 0x6a6e77, roughness: 0.3, metalness: 0.9 });

    for (const [px, pz, col, dir] of corners) {
      // arm
      const len = Math.hypot(px, pz);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.014, len * 2), armMat);
      arm.position.set(px / 2, 0, pz / 2);
      arm.lookAt(new THREE.Vector3(0, 0, 0));
      body.add(arm);
      // motor bell (emissive LED ring underneath)
      const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.035, 14), motorMat);
      motor.position.set(px, 0.02, pz); body.add(motor);
      const led = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.006, 8, 16),
        new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 3 }));
      led.rotation.x = Math.PI / 2; led.position.set(px, -0.005, pz); body.add(led);
      // prop — two blades; we fake spin blur with low opacity + a disc at speed
      const prop = new THREE.Group();
      for (let b = 0; b < 2; b++) {
        const blade = new THREE.Mesh(
          new THREE.BoxGeometry(0.13, 0.004, 0.022),
          new THREE.MeshStandardMaterial({ color: col, transparent: true, opacity: 0.85, roughness: 0.4 })
        );
        blade.rotation.y = b * Math.PI / 2;
        prop.add(blade);
      }
      const disc = new THREE.Mesh(new THREE.CircleGeometry(0.13, 24),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.0, side: THREE.DoubleSide }));
      disc.rotation.x = -Math.PI / 2; prop.add(disc);
      prop.userData.disc = disc;
      prop.userData.dir = dir;
      prop.position.set(px, 0.045, pz);
      body.add(prop);
      this.props.push(prop);
    }

    // Put the airframe on layer 1 so the FPV (onboard) camera doesn't render
    // the model from the inside, while the chase camera still shows it.
    body.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.layers.set(1); } });

    // Fake soft ground shadow blob (helps altitude judgement)
    this.blob = new THREE.Mesh(
      new THREE.CircleGeometry(0.35, 24),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 })
    );
    this.blob.rotation.x = -Math.PI / 2;
    this.blob.layers.set(1); // only chase view shows the shadow blob
    scene.add(this.blob);

    // Cameras. FPV sees layer 0 only (the world). Chase also sees layer 1
    // (the airframe + shadow blob).
    this.fpvCamera = new THREE.PerspectiveCamera(120, 1, 0.03, 4000);
    this.fpvCamUptilt = THREE.MathUtils.degToRad(30);
    this.chaseCamera = new THREE.PerspectiveCamera(68, 1, 0.03, 4000);
    this.chaseCamera.layers.enable(1);
    this._chasePos = new THREE.Vector3();
    this._chaseLook = new THREE.Vector3();
    this._tmp = new THREE.Vector3();
  }

  setActiveCamera(name) { this.activeName = name; }
  get activeCamera() { return this.activeName === 'chase' ? this.chaseCamera : this.fpvCamera; }

  update(physics, throttle, dt) {
    this.group.position.copy(physics.position);
    this.group.quaternion.copy(physics.orientation);

    // prop spin + blur disc fade-in with throttle
    const spin = (8 + throttle * 140) * dt;
    for (const prop of this.props) {
      prop.rotation.y += spin * prop.userData.dir;
      prop.userData.disc.material.opacity = Math.min(0.28, throttle * 0.35);
    }

    // ground shadow blob
    this.blob.position.set(physics.position.x, 0.03, physics.position.z);
    const alt = Math.max(0, physics.position.y);
    const s = THREE.MathUtils.clamp(1.4 - alt * 0.03, 0.4, 1.4);
    this.blob.scale.setScalar(s);
    this.blob.material.opacity = THREE.MathUtils.clamp(0.4 - alt * 0.012, 0.04, 0.4);

    // FPV cam: rides quad, looks forward with uptilt
    this.fpvCamera.position.copy(physics.position);
    const fpvQuat = physics.orientation.clone();
    fpvQuat.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), this.fpvCamUptilt));
    this.fpvCamera.quaternion.copy(fpvQuat);

    // Chase cam: spring follow behind heading
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(physics.orientation);
    const flatFwd = new THREE.Vector3(forward.x, 0, forward.z);
    if (flatFwd.lengthSq() < 1e-4) flatFwd.set(0, 0, -1);
    flatFwd.normalize();
    const desired = this._tmp.copy(physics.position)
      .addScaledVector(flatFwd, -4.0).add(new THREE.Vector3(0, 1.5, 0));
    const lerp = 1 - Math.pow(0.0001, dt);
    this._chasePos.lerp(desired, Math.min(1, lerp * 3));
    if (this._chasePos.y < 0.7) this._chasePos.y = 0.7;
    this.chaseCamera.position.copy(this._chasePos);
    this._chaseLook.lerp(physics.position, Math.min(1, lerp * 4));
    this.chaseCamera.lookAt(this._chaseLook);
  }

  resize(aspect) {
    this.fpvCamera.aspect = aspect; this.fpvCamera.updateProjectionMatrix();
    this.chaseCamera.aspect = aspect; this.chaseCamera.updateProjectionMatrix();
  }
}
