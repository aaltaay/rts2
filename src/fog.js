// Fog of war: 3-state tile grid (unexplored / explored / visible),
// soft canvas-texture overlay, and entity visibility rules.
import * as THREE from 'three';
import { G, MAP, TILE, WORLD, gi, inMap, w2g } from './globals.js';

let fogMesh, loCanvas, loCtx, hiCanvas, hiCtx, tex;

export function initFog() {
  loCanvas = document.createElement('canvas');
  loCanvas.width = MAP; loCanvas.height = MAP;
  loCtx = loCanvas.getContext('2d');
  hiCanvas = document.createElement('canvas');
  hiCanvas.width = 256; hiCanvas.height = 256;
  hiCtx = hiCanvas.getContext('2d');

  tex = new THREE.CanvasTexture(hiCanvas);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;

  fogMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(WORLD, WORLD),
    new THREE.MeshBasicMaterial({
      color: 0x06080c, alphaMap: tex, transparent: true,
      depthWrite: false,
    })
  );
  fogMesh.rotation.x = -Math.PI / 2;
  // Above every object so nothing pokes through; shifted toward -z to compensate
  // the parallax of a raised plane under our fixed-pitch camera (h / tan(pitch)).
  fogMesh.position.y = 9;
  fogMesh.position.z = -9 * 0.74;
  fogMesh.renderOrder = 3;
  G.scene.add(fogMesh);
}

function revealCircle(wx, wz, losWorld) {
  const [cgx, cgz] = w2g(wx, wz);
  const r = Math.ceil(losWorld / TILE);
  for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
    if (dx * dx + dz * dz > r * r) continue;
    const gx = cgx + dx, gz = cgz + dz;
    if (inMap(gx, gz)) G.vis[gi(gx, gz)] = 2;
  }
}

export function updateFog() {
  // Downgrade visible -> explored, then re-reveal from player vision sources.
  for (let i = 0; i < G.vis.length; i++) if (G.vis[i] === 2) G.vis[i] = 1;
  for (const u of G.units) if (u.owner === 0 && u.alive) revealCircle(u.x, u.z, u.cfg.los);
  for (const b of G.buildings) if (b.owner === 0 && b.alive) revealCircle(b.x, b.z, b.cfg.los || 7);

  // Paint alpha: 0 visible, dim explored, opaque unexplored.
  const img = loCtx.createImageData(MAP, MAP);
  for (let i = 0; i < G.vis.length; i++) {
    const v = G.vis[i];
    img.data[i * 4 + 3] = v === 2 ? 0 : v === 1 ? 110 : 255;
    img.data[i * 4] = 255; img.data[i * 4 + 1] = 255; img.data[i * 4 + 2] = 255;
  }
  loCtx.putImageData(img, 0, 0);
  hiCtx.clearRect(0, 0, 256, 256);
  hiCtx.imageSmoothingEnabled = true;
  hiCtx.filter = 'blur(5px)';
  hiCtx.drawImage(loCanvas, 0, 0, 256, 256);
  hiCtx.filter = 'none';
  tex.needsUpdate = true;

  // Entity visibility rules (player perspective):
  // - resource nodes: shown once explored, forever
  // - enemy buildings: shown once explored, forever
  // - enemy units: only while their tile is currently visible
  for (const n of G.resources) {
    if (!n.revealed && G.vis[gi(n.gx, n.gz)] >= 1) { n.revealed = true; n.mesh.visible = true; }
  }
  for (const b of G.buildings) {
    if (b.owner !== 1 || !b.alive) continue;
    if (!b.revealed) {
      const [gx, gz] = w2g(b.x, b.z);
      if (G.vis[gi(gx, gz)] >= 1) { b.revealed = true; b.mesh.visible = true; }
    }
  }
  for (const u of G.units) {
    if (u.owner !== 1 || !u.alive) continue;
    const [gx, gz] = w2g(u.x, u.z);
    u.mesh.visible = G.vis[gi(gx, gz)] === 2;
  }
}

export const fogLoCanvas = () => loCanvas;
