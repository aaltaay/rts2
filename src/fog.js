// Fog of war: 3-state tile grid (unexplored / explored / visible),
// soft canvas-texture overlay, and entity visibility rules.
// The fog alpha is encoded in the GREEN channel (three.js alphaMap convention)
// with opaque canvas alpha — avoids premultiplied-alpha destroying the data.
import * as THREE from 'three';
import { G, MAP, TILE, WORLD, gi, inMap, w2g } from './globals.js';

let fogMesh, loCanvas, loCtx, hiCanvas, hiCtx, tex, miniCanvas, miniCtx;

const A_UNEXPLORED = 255, A_EXPLORED = 80, A_VISIBLE = 0;

export function initFog() {
  loCanvas = document.createElement('canvas');
  loCanvas.width = MAP; loCanvas.height = MAP;
  loCtx = loCanvas.getContext('2d');
  hiCanvas = document.createElement('canvas');
  hiCanvas.width = 256; hiCanvas.height = 256;
  hiCtx = hiCanvas.getContext('2d');
  miniCanvas = document.createElement('canvas');
  miniCanvas.width = MAP; miniCanvas.height = MAP;
  miniCtx = miniCanvas.getContext('2d');

  tex = new THREE.CanvasTexture(hiCanvas);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  // Plane is 3x the map; clamped edges extend border fog over the skirt.
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(3, 3);
  tex.offset.set(-1, -1);

  fogMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(WORLD * 3, WORLD * 3),
    new THREE.MeshBasicMaterial({
      color: 0x06080c, alphaMap: tex, transparent: true,
      depthWrite: false,
    })
  );
  fogMesh.rotation.x = -Math.PI / 2;
  // Just above unit height. Unexplored meshes are hidden outright, so only
  // explored-dim tree canopies ever poke through — softened by the mild dim.
  fogMesh.position.y = 2.6;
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

  // World fog texture: alpha in green channel, opaque canvas alpha.
  const img = loCtx.createImageData(MAP, MAP);
  const mimg = miniCtx.createImageData(MAP, MAP);
  for (let i = 0; i < G.vis.length; i++) {
    const v = G.vis[i];
    const a = v === 2 ? A_VISIBLE : v === 1 ? A_EXPLORED : A_UNEXPLORED;
    img.data[i * 4 + 1] = a;            // green = fog opacity
    img.data[i * 4 + 3] = 255;
    mimg.data[i * 4] = 8; mimg.data[i * 4 + 1] = 10; mimg.data[i * 4 + 2] = 14;
    mimg.data[i * 4 + 3] = a;           // minimap: dark pixels with real alpha
  }
  loCtx.putImageData(img, 0, 0);
  miniCtx.putImageData(mimg, 0, 0);
  hiCtx.imageSmoothingEnabled = true;
  hiCtx.filter = 'blur(4px)';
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

export const fogMiniCanvas = () => miniCanvas;
