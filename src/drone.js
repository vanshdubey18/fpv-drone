import * as THREE from 'three';

/**
 * Visual quad model + the two cameras a real FPV pilot cares about:
 *  - FPV camera: mounted on the quad, tilted up ~30deg, wide FOV. What you see
 *    in the goggles.
 *  - Chase camera: smooth 3rd-person follow for line-of-sight orientation.
 */
export class Drone {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);

    const body = new THREE.Group();
    this.group.add(body);
    this.body = body;

    // Center stack / frame
    const frameMat = new THREE.MeshLambertMaterial({ color: 0x202227 });
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.22), frameMat);
    body.add(plate);

    // Camera bump at the front (also the FPV cam mount), tilted up.
    const camMat = new THREE.MeshLambertMaterial({ color: 0x111111 });
    const cam = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.05), camMat);
    cam.position.set(0, 0.06, -0.12);
    cam.rotation.x = -0.5;
    body.add(cam);

    // Arms + motors + props
    this.props = [];
    const armMat = new THREE.MeshLambertMaterial({ color: 0x2b2e35 });
    const motorMat = new THREE.MeshLambertMaterial({ color: 0x44474f });
    const armLen = 0.16;
    const positions = [
      [armLen, -armLen, 0x35e0ff], [-armLen, -armLen, 0xff4d6d],
      [armLen, armLen, 0xffffff], [-armLen, armLen, 0xffffff],
    ];
    for (const [px, pz, col] of positions) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.02, 0.03), armMat);
      arm.position.set(px * 0.6, 0, pz * 0.6);
      arm.scale.set(Math.abs(px) > 0 ? 6 : 1, 1, Math.abs(pz) > 0 ? 6 : 1);
      body.add(arm);

      const motor = new THREE.Mesh(
        new THREE.CylinderGeometry(0.025, 0.025, 0.04, 10), motorMat
      );
      motor.position.set(px, 0.02, pz);
      body.add(motor);

      const prop = new THREE.Mesh(
        new THREE.BoxGeometry(0.26, 0.006, 0.025),
        new THREE.MeshLambertMaterial({ color: col, transparent: true, opacity: 0.55 })
      );
      prop.position.set(px, 0.05, pz);
      body.add(prop);
      this.props.push(prop);
    }

    body.traverse((o) => { o.castShadow = true; });

    // Cameras
    this.fpvCamera = new THREE.PerspectiveCamera(120, 1, 0.05, 1500);
    this.fpvCamUptilt = THREE.MathUtils.degToRad(30);

    this.chaseCamera = new THREE.PerspectiveCamera(70, 1, 0.05, 1500);
    this._chasePos = new THREE.Vector3();
    this._chaseLook = new THREE.Vector3();

    // Small shadow blob under the quad helps judge altitude near ground.
    this._tmp = new THREE.Vector3();
  }

  setActiveCamera(name) { this.activeName = name; }
  get activeCamera() {
    return this.activeName === 'chase' ? this.chaseCamera : this.fpvCamera;
  }

  /** Sync visuals + cameras to physics state. */
  update(physics, throttle, dt) {
    this.group.position.copy(physics.position);
    this.group.quaternion.copy(physics.orientation);

    // Spin props faster with throttle (visual only).
    const spin = (4 + throttle * 60) * dt;
    for (let i = 0; i < this.props.length; i++) {
      this.props[i].rotation.y += spin * (i % 2 === 0 ? 1 : -1);
    }

    // --- FPV camera: rides the quad, looks forward with uptilt ---
    this.fpvCamera.position.copy(physics.position);
    const fpvQuat = physics.orientation.clone();
    const tilt = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(1, 0, 0), this.fpvCamUptilt
    );
    fpvQuat.multiply(tilt);
    this.fpvCamera.quaternion.copy(fpvQuat);

    // --- Chase camera: smooth spring follow behind the quad's heading ---
    // Use heading from velocity if moving, else from quad forward.
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(physics.orientation);
    const flatFwd = new THREE.Vector3(forward.x, 0, forward.z);
    if (flatFwd.lengthSq() < 1e-4) flatFwd.set(0, 0, -1);
    flatFwd.normalize();

    const desired = this._tmp
      .copy(physics.position)
      .addScaledVector(flatFwd, -5.5)
      .add(new THREE.Vector3(0, 2.2, 0));

    const lerp = 1 - Math.pow(0.0001, dt); // frame-rate independent smoothing
    this._chasePos.lerp(desired, Math.min(1, lerp * 3));
    if (this._chasePos.y < 0.6) this._chasePos.y = 0.6;
    this.chaseCamera.position.copy(this._chasePos);

    this._chaseLook.lerp(physics.position, Math.min(1, lerp * 4));
    this.chaseCamera.lookAt(this._chaseLook);
  }

  resize(aspect) {
    this.fpvCamera.aspect = aspect;
    this.fpvCamera.updateProjectionMatrix();
    this.chaseCamera.aspect = aspect;
    this.chaseCamera.updateProjectionMatrix();
  }
}
