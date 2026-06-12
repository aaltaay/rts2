// Bootstrap + main loop.
import * as THREE from 'three';
import { G, makePlayer, g2w } from './globals.js';
import { buildTerrain, populateMap, BASES, updateGrass } from './terrain.js';
import {
  Unit, placeBuilding, updateProjectiles, applySeparation,
  updateCorpses, updateAdvance, msg,
} from './entities.js';
import { updateAI } from './ai.js';
import { initFog, updateFog } from './fog.js';
import { initInput, updateCamera, updateMarkers } from './input.js';
import {
  initUI, drawMinimap, updateTopBar, pumpMessages,
  renderSelectionPanel, refreshPanel, showEnd,
} from './ui.js';

function init() {
  // Renderer / scene / camera.
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(innerWidth, innerHeight);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  document.getElementById('game').appendChild(renderer.domElement);
  G.renderer = renderer;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x87b5d9);
  scene.fog = new THREE.Fog(0x87b5d9, 120, 260);
  G.scene = scene;

  G.camera = new THREE.PerspectiveCamera(46, innerWidth / innerHeight, 1, 400);

  // Lighting: warm sun + cool sky fill.
  const sun = new THREE.DirectionalLight(0xfff2dc, 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -70; sun.shadow.camera.right = 70;
  sun.shadow.camera.top = 70; sun.shadow.camera.bottom = -70;
  sun.shadow.camera.near = 10; sun.shadow.camera.far = 220;
  sun.shadow.bias = -0.0008;
  scene.add(sun); scene.add(sun.target);
  G.sun = sun;
  scene.add(new THREE.HemisphereLight(0xbcd8f0, 0x4a6332, 0.9));

  window.addEventListener('resize', () => {
    G.camera.aspect = innerWidth / innerHeight;
    G.camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });

  // World.
  G.players = [makePlayer(0), makePlayer(1)];
  buildTerrain();
  populateMap();
  initFog();

  // Starting bases: a Town Center + 4 villagers each.
  for (const [pid, [bgx, bgz]] of [[0, BASES.player], [1, BASES.enemy]]) {
    const tc = placeBuilding('towncenter', pid, bgx, bgz, { complete: true, free: true });
    const dir = pid === 0 ? 1 : -1;
    for (let i = 0; i < 4; i++) {
      const [wx, wz] = g2w(bgx + i, bgz + (dir === 1 ? 4 : -1));
      new Unit('villager', pid, wx, wz);
    }
    if (pid === 0) {
      G.camTarget.set(tc.x, 0, tc.z + 6);
    }
  }

  initInput(renderer.domElement, renderSelectionPanel);
  initUI();
  updateFog();
  msg('Gather resources, raise an army, and destroy the enemy Town Center!');

  G.started = true;
  window.G = G; // debug handle
}

function checkEnd() {
  if (G.over) return;
  const playerTC = G.buildings.some(b => b.owner === 0 && b.type === 'towncenter' && b.alive);
  const enemyTC = G.buildings.some(b => b.owner === 1 && b.type === 'towncenter' && b.alive);
  if (!enemyTC) { G.over = true; showEnd(true); }
  else if (!playerTC) { G.over = true; showEnd(false); }
}

let last = performance.now();
let fogT = 0;

function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!G.started) return;
  G.time += dt;

  if (!G.over) {
    for (const u of [...G.units]) u.update(dt);
    for (const b of [...G.buildings]) b.update(dt);
    applySeparation();
    updateProjectiles(dt);
    updateAdvance(G.players[0], dt);
    updateAdvance(G.players[1], dt);
    updateAI(dt);
    checkEnd();
  }
  updateCorpses(dt);
  updateMarkers(dt);
  updateCamera(dt);
  updateGrass(G.time);

  fogT -= dt;
  if (fogT <= 0) { fogT = 0.25; updateFog(); }

  updateTopBar();
  pumpMessages();
  refreshPanel(dt);
  drawMinimap();

  G.renderer.render(G.scene, G.camera);
}

init();
requestAnimationFrame(loop);
