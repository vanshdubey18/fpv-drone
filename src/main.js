import * as THREE from 'three';
import { QuadPhysics } from './physics.js';
import { World } from './world.js';
import { Drone } from './drone.js';
import { Controls } from './controls.js';
import { HUD } from './hud.js';

const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const world = new World(scene);
const drone = new Drone(scene);
const physics = new QuadPhysics();
const controls = new Controls(document.body);
const hud = new HUD(document.body);

let viewName = 'fpv';
drone.setActiveCamera(viewName);

physics.reset(world.spawn.position, world.spawn.heading);

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  drone.resize(w / h);
}
window.addEventListener('resize', resize);
resize();

// View toggle button + key
function toggleView() {
  viewName = viewName === 'fpv' ? 'chase' : 'fpv';
  drone.setActiveCamera(viewName);
}
document.getElementById('btn-view').addEventListener('click', toggleView);
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyV') toggleView();
  if (e.code === 'KeyR') physics.reset(world.spawn.position, world.spawn.heading);
});
document.getElementById('btn-reset').addEventListener('click', () =>
  physics.reset(world.spawn.position, world.spawn.heading)
);

// Hide the start overlay on first interaction.
const overlay = document.getElementById('overlay');
function start() { overlay.classList.add('hidden'); }
document.getElementById('btn-start').addEventListener('click', start);

// --- Fixed-timestep simulation loop ---
const FIXED = 1 / 120;
let acc = 0;
let last = performance.now();

function frame(now) {
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.1) dt = 0.1; // avoid spiral after tab switch

  const input = controls.update();

  acc += dt;
  let steps = 0;
  while (acc >= FIXED && steps < 8) {
    physics.step(input, FIXED, world);
    acc -= FIXED;
    steps++;
  }

  drone.update(physics, input.throttle, dt);
  hud.update(physics, input, viewName);

  renderer.render(scene, drone.activeCamera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
