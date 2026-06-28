import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { QuadPhysics } from './physics.js';
import { World } from './world.js';
import { Drone } from './drone.js';
import { Controls } from './controls.js';
import { HUD } from './hud.js';
import { Settings } from './settings.js';
import { VapiAgent } from './vapi-agent.js';

const canvas = document.getElementById('view');
const isTouch = matchMedia('(pointer: coarse)').matches;

const renderer = new THREE.WebGLRenderer({ canvas, antialias: !isTouch, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, isTouch ? 1.5 : 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();

// --- Sun direction -----------------------------------------------------
// Sun high and slightly behind the start so flying the course you have good
// light and aren't staring into glare.
const sunDir = new THREE.Vector3();
const elevation = 48, azimuth = 25;
sunDir.setFromSphericalCoords(
  1,
  THREE.MathUtils.degToRad(90 - elevation),
  THREE.MathUtils.degToRad(azimuth)
);

// --- Gradient skydome + soft sun glow (predictable, cheap, no blow-out) --
const HORIZON = new THREE.Color(0xbfdcf2);
const ZENITH = new THREE.Color(0x2f76c9);
const GROUNDH = new THREE.Color(0x8fa9b8);
const skyUniforms = {
  topColor: { value: ZENITH },
  horizonColor: { value: HORIZON },
  groundColor: { value: GROUNDH },
  sunDir: { value: sunDir.clone() },
  sunColor: { value: new THREE.Color(0xfff4e0) },
};
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: skyUniforms,
  vertexShader: `
    varying vec3 vDir;
    void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }
  `,
  fragmentShader: `
    varying vec3 vDir;
    uniform vec3 topColor, horizonColor, groundColor, sunColor, sunDir;
    void main(){
      vec3 d = normalize(vDir);
      float t = d.y;
      vec3 col;
      if (t > 0.0) {
        col = mix(horizonColor, topColor, pow(clamp(t,0.0,1.0), 0.55));
      } else {
        col = mix(horizonColor, groundColor, clamp(-t*3.0,0.0,1.0));
      }
      float s = max(dot(d, normalize(sunDir)), 0.0);
      col += sunColor * pow(s, 900.0) * 1.2;          // sun disc
      col += sunColor * pow(s, 14.0) * 0.25;          // circumsolar glow
      col += sunColor * pow(s, 4.0) * 0.05;           // wide haze
      gl_FragColor = vec4(col, 1.0);
    }
  `,
});
const skyDome = new THREE.Mesh(new THREE.SphereGeometry(4000, 32, 16), skyMat);
scene.add(skyDome);

// Environment map from the gradient dome for soft PBR reflections.
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene();
const envDome = new THREE.Mesh(
  new THREE.SphereGeometry(100, 32, 16),
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: skyUniforms,
    vertexShader: skyMat.vertexShader,
    fragmentShader: skyMat.fragmentShader,
  })
);
envScene.add(envDome);
scene.environment = pmrem.fromScene(envScene, 0.04).texture;
scene.fog = new THREE.Fog(HORIZON.clone(), 500, 1800);

const world = new World(scene, sunDir);
const drone = new Drone(scene);
const physics = new QuadPhysics();
const controls = new Controls(document.body);
const hud = new HUD(document.body);
const settings = new Settings(physics);
const vapiAgent = new VapiAgent();

let viewName = 'fpv';
drone.setActiveCamera(viewName);
physics.reset(world.spawn.position, world.spawn.heading);

// --- Post-processing (bloom makes the neon gates glow) ------------------
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, drone.activeCamera));
// High threshold => only the HDR neon (emissiveIntensity > 1) blooms, not the sky.
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.7, 0.45, 1.05);
composer.addPass(bloom);
composer.addPass(new OutputPass());

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  drone.resize(w / h);
}
window.addEventListener('resize', resize);
resize();

function toggleView() {
  viewName = viewName === 'fpv' ? 'chase' : 'fpv';
  drone.setActiveCamera(viewName);
  composer.passes[0].camera = drone.activeCamera;
}
document.getElementById('btn-view').addEventListener('click', toggleView);
document.getElementById('btn-reset').addEventListener('click', () =>
  physics.reset(world.spawn.position, world.spawn.heading)
);
document.getElementById('btn-settings').addEventListener('click', () => settings.toggle());
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyT') settings.toggle();
  if (e.code === 'KeyV') toggleView();
  if (e.code === 'KeyR') physics.reset(world.spawn.position, world.spawn.heading);
});

const overlay = document.getElementById('overlay');
document.getElementById('btn-start').addEventListener('click', () => overlay.classList.add('hidden'));

// --- Fixed-timestep loop ----------------------------------------------
const FIXED = 1 / 120;
let acc = 0, last = performance.now();

function frame(now) {
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.1) dt = 0.1;

  const input = controls.update();

  acc += dt;
  let steps = 0;
  while (acc >= FIXED && steps < 8) {
    physics.step(input, FIXED, world);
    acc -= FIXED;
    steps++;
  }

  drone.update(physics, input.throttle, dt);
  world.update(dt);
  hud.update(physics, input, viewName);
  composer.passes[0].camera = drone.activeCamera;
  composer.render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
