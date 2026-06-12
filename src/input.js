// Camera control, selection (click + drag box), right-click context orders,
// and building placement with a validity ghost.
import * as THREE from 'three';
import { G, TILE, WORLD, w2g, g2w, gi, dist2D } from './globals.js';
import { BUILDINGS } from './config.js';
import { canPlace, placeBuilding, msg } from './entities.js';
import { makeBuildingMesh } from './meshes.js';
import { terrainH } from './terrain.js';

const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const keys = {};
let dragStart = null;          // [sx, sy] screen px
let dragging = false;
const PITCH = 0.93;            // fixed camera pitch (radians from horizontal)
const YAW = Math.PI * 0.0;     // fixed yaw: looking "north"
let edgePan = { x: 0, y: 0 };
let mouse = { x: 0, y: 0 };

export const placing = { type: null, ghost: null, valid: false, gx: 0, gz: 0 };

export function initInput(dom, onSelectionChange) {
  G.onSelectionChange = onSelectionChange;

  window.addEventListener('keydown', e => {
    keys[e.code] = true;
    if (e.code === 'Escape') {
      if (placing.type) cancelPlacing();
      else { G.sel.forEach(s => s.ring.visible = false); G.sel.length = 0; G.onSelectionChange(); }
    }
  });
  window.addEventListener('keyup', e => keys[e.code] = false);

  dom.addEventListener('contextmenu', e => e.preventDefault());

  dom.addEventListener('pointerdown', e => {
    if (e.button === 0) {
      if (placing.type) { tryPlace(); return; }
      dragStart = [e.clientX, e.clientY];
      dragging = false;
    } else if (e.button === 2) {
      if (placing.type) { cancelPlacing(); return; }
      issueContextOrder(e);
    } else if (e.button === 1) {
      mmb = [e.clientX, e.clientY];
    }
  });

  let mmb = null;
  dom.addEventListener('pointermove', e => {
    mouse.x = e.clientX; mouse.y = e.clientY;
    if (mmb) {
      const scale = G.camDist * 0.0016;
      panCamera(-(e.clientX - mmb[0]) * scale, -(e.clientY - mmb[1]) * scale);
      mmb = [e.clientX, e.clientY];
    }
    if (dragStart && !placing.type) {
      const dx = e.clientX - dragStart[0], dy = e.clientY - dragStart[1];
      if (Math.abs(dx) + Math.abs(dy) > 8) dragging = true;
      updateDragRect(e);
    }
    if (placing.type) updateGhost(e);
    // Edge scroll.
    const m = 14;
    edgePan.x = e.clientX < m ? -1 : e.clientX > innerWidth - m ? 1 : 0;
    edgePan.y = e.clientY < m ? -1 : e.clientY > innerHeight - m ? 1 : 0;
  });

  window.addEventListener('pointerup', e => {
    if (e.button === 1) mmb = null;
    if (e.button !== 0 || !dragStart) return;
    hideDragRect();
    if (dragging) boxSelect(dragStart, [e.clientX, e.clientY], e.shiftKey);
    else clickSelect(e);
    dragStart = null; dragging = false;
  });

  dom.addEventListener('wheel', e => {
    e.preventDefault();
    G.camDist = Math.max(G.camMin, Math.min(G.camMax, G.camDist * (e.deltaY > 0 ? 1.12 : 0.89)));
  }, { passive: false });

  window.addEventListener('blur', () => { edgePan.x = edgePan.y = 0; });
}

// ---------------------------------------------------------------- camera

export function panCamera(dx, dz) {
  G.camTarget.x = Math.max(-WORLD / 2, Math.min(WORLD / 2, G.camTarget.x + dx));
  G.camTarget.z = Math.max(-WORLD / 2, Math.min(WORLD / 2, G.camTarget.z + dz));
}

export function jumpCamera(x, z) {
  G.camTarget.x = Math.max(-WORLD / 2, Math.min(WORLD / 2, x));
  G.camTarget.z = Math.max(-WORLD / 2, Math.min(WORLD / 2, z));
}

export function updateCamera(dt) {
  const pan = 30 * dt * (G.camDist / 42);
  let mx = 0, mz = 0;
  if (keys.KeyW || keys.ArrowUp) mz -= 1;
  if (keys.KeyS || keys.ArrowDown) mz += 1;
  if (keys.KeyA || keys.ArrowLeft) mx -= 1;
  if (keys.KeyD || keys.ArrowRight) mx += 1;
  mx += edgePan.x; mz += edgePan.y;
  if (mx || mz) panCamera(mx * pan, mz * pan);

  const d = G.camDist;
  const cam = G.camera;
  cam.position.set(
    G.camTarget.x + Math.sin(YAW) * Math.cos(PITCH) * d,
    G.camTarget.y + Math.sin(PITCH) * d,
    G.camTarget.z + Math.cos(YAW) * Math.cos(PITCH) * d,
  );
  cam.lookAt(G.camTarget.x, G.camTarget.y, G.camTarget.z);

  // Sun shadow volume follows the camera for crisp shadows everywhere.
  if (G.sun) {
    G.sun.position.set(G.camTarget.x + 50, 75, G.camTarget.z + 25);
    G.sun.target.position.copy(G.camTarget);
    G.sun.target.updateMatrixWorld();
  }
}

// ---------------------------------------------------------------- picking

function setNdc(e) {
  ndc.x = (e.clientX / innerWidth) * 2 - 1;
  ndc.y = -(e.clientY / innerHeight) * 2 + 1;
}

function pickEntity(e) {
  setNdc(e);
  ray.setFromCamera(ndc, G.camera);
  const hits = ray.intersectObjects(G.pick, true);
  for (const h of hits) {
    let o = h.object;
    while (o && !o.userData.entity) o = o.parent;
    const ent = o?.userData.entity;
    if (!ent) continue;
    if (ent.kind === 'unit' && !ent.mesh.visible) continue;        // fogged enemy
    if (ent.kind === 'building' && !ent.revealed) continue;
    if (ent.kind === 'resource' && !ent.revealed) continue;
    return ent;
  }
  return null;
}

export function pickGround(e) {
  setNdc(e);
  ray.setFromCamera(ndc, G.camera);
  const hit = ray.intersectObject(G.ground, false)[0];
  return hit ? [hit.point.x, hit.point.z] : null;
}

// ---------------------------------------------------------------- selection

function setSelection(list) {
  for (const s of G.sel) s.ring.visible = false;
  G.sel.length = 0;
  for (const s of list) { G.sel.push(s); s.ring.visible = true; }
  G.onSelectionChange();
}

function clickSelect(e) {
  const ent = pickEntity(e);
  if (ent && ent.kind !== 'resource' && ent.owner === 0) setSelection([ent]);
  else if (ent && (ent.kind === 'resource' || ent.owner === 1)) setSelection([]); // can't own-select enemies; clear
  else setSelection([]);
}

function boxSelect(a, b, additive) {
  const minX = Math.min(a[0], b[0]), maxX = Math.max(a[0], b[0]);
  const minY = Math.min(a[1], b[1]), maxY = Math.max(a[1], b[1]);
  const v = new THREE.Vector3();
  const picked = [];
  for (const u of G.units) {
    if (u.owner !== 0 || !u.alive) continue;
    v.set(u.x, terrainH(u.x, u.z) + 1, u.z).project(G.camera);
    const sx = (v.x + 1) / 2 * innerWidth, sy = (-v.y + 1) / 2 * innerHeight;
    if (sx >= minX && sx <= maxX && sy >= minY && sy <= maxY) picked.push(u);
  }
  // Prefer military when both types are in the box (classic RTS nicety).
  const mil = picked.filter(u => u.military);
  const final = mil.length && mil.length !== picked.length && mil.length >= picked.length / 2 ? mil : picked;
  if (additive) setSelection([...new Set([...G.sel, ...final])]);
  else if (final.length) setSelection(final);
  else setSelection([]);
}

export function selectAllOfTypeOnScreen(type) {
  const v = new THREE.Vector3();
  const picked = [];
  for (const u of G.units) {
    if (u.owner !== 0 || !u.alive || u.type !== type) continue;
    v.set(u.x, terrainH(u.x, u.z) + 1, u.z).project(G.camera);
    if (v.x > -1 && v.x < 1 && v.y > -1 && v.y < 1) picked.push(u);
  }
  if (picked.length) setSelection(picked);
}

// ---------------------------------------------------------------- orders

function issueContextOrder(e) {
  const sel = G.sel.filter(s => s.kind === 'unit');
  const selB = G.sel.filter(s => s.kind === 'building');
  const ent = pickEntity(e);
  const ground = pickGround(e);

  // Building selected: set rally point.
  if (!sel.length && selB.length) {
    if (ground) for (const b of selB) b.rally = [ground[0], ground[1]];
    flashMarker(ground, 0x7fd4ff);
    return;
  }
  if (!sel.length) return;

  if (ent && ent.kind !== 'resource' && ent.owner === 1) {
    for (const u of sel) u.order({ kind: 'attack', target: ent });
    flashMarker([ent.x, ent.z], 0xff5544);
  } else if (ent && ent.kind === 'resource') {
    for (const u of sel) {
      if (u.type === 'villager') u.order({ kind: 'gather', node: ent });
      else if (ground) u.order({ kind: 'move', x: ground[0], z: ground[1] });
    }
    flashMarker([ent.x, ent.z], 0xffd34d);
  } else if (ent && ent.kind === 'building' && ent.owner === 0 && !ent.complete) {
    for (const u of sel) if (u.type === 'villager') u.order({ kind: 'build', target: ent });
    flashMarker([ent.x, ent.z], 0x7fd4ff);
  } else if (ent && ent.kind === 'building' && ent.owner === 0 && ent.cfg.farm && !ent.worker) {
    for (const u of sel) if (u.type === 'villager') { u.order({ kind: 'gather', node: ent }); break; }
    flashMarker([ent.x, ent.z], 0xffd34d);
  } else if (ground) {
    // Spread move targets in a loose grid formation.
    const n = sel.length, cols = Math.ceil(Math.sqrt(n));
    sel.forEach((u, i) => {
      const ox = (i % cols - (cols - 1) / 2) * 1.4;
      const oz = (Math.floor(i / cols) - (Math.ceil(n / cols) - 1) / 2) * 1.4;
      const kind = u.military && keys.ControlLeft ? 'attackmove' : 'move';
      u.order({ kind, x: ground[0] + ox, z: ground[1] + oz });
    });
    flashMarker(ground, 0x6fdc6f);
  }
}

// Small expanding ring where an order landed.
const markers = [];
function flashMarker(pos, color) {
  if (!pos) return;
  const m = new THREE.Mesh(
    new THREE.RingGeometry(0.3, 0.45, 20),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthWrite: false })
  );
  m.rotation.x = -Math.PI / 2;
  m.position.set(pos[0], terrainH(pos[0], pos[1]) + 0.08, pos[1]);
  G.scene.add(m);
  markers.push({ m, t: 0 });
}
export function updateMarkers(dt) {
  for (let i = markers.length - 1; i >= 0; i--) {
    const k = markers[i];
    k.t += dt;
    k.m.scale.setScalar(1 + k.t * 3);
    k.m.material.opacity = Math.max(0, 0.95 - k.t * 1.6);
    if (k.t > 0.6) { G.scene.remove(k.m); markers.splice(i, 1); }
  }
}

// ---------------------------------------------------------------- placement

export function startPlacing(type) {
  cancelPlacing();
  const cfg = BUILDINGS[type];
  const p = G.players[0];
  if (p.age < (cfg.age || 1)) { msg(`Requires a later age.`); return; }
  placing.type = type;
  placing.ghost = makeBuildingMesh(type, p.color, cfg.size, TILE);
  placing.ghost.traverse(o => {
    if (o.material) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.55; }
    o.castShadow = false;
  });
  G.scene.add(placing.ghost);
  updateGhost({ clientX: mouse.x, clientY: mouse.y });
}

export function cancelPlacing() {
  if (placing.ghost) G.scene.remove(placing.ghost);
  placing.type = null; placing.ghost = null;
}

function updateGhost(e) {
  if (!placing.type || !placing.ghost) return;
  const ground = pickGround(e);
  if (!ground) return;
  const cfg = BUILDINGS[placing.type];
  const [gx0, gz0] = w2g(ground[0], ground[1]);
  const gx = gx0 - Math.floor(cfg.size / 2), gz = gz0 - Math.floor(cfg.size / 2);
  placing.gx = gx; placing.gz = gz;
  const [wx0, wz0] = g2w(gx, gz);
  const cx = wx0 + (cfg.size - 1) * TILE / 2, cz = wz0 + (cfg.size - 1) * TILE / 2;
  placing.ghost.position.set(cx, terrainH(cx, cz), cz);
  placing.valid = canPlace(placing.type, gx, gz, 0);
  const tint = placing.valid ? 0x55ff66 : 0xff4444;
  placing.ghost.traverse(o => { if (o.material) o.material.emissive?.setHex(tint); });
}

function tryPlace() {
  if (!placing.valid) { msg('Cannot build there.'); return; }
  const b = placeBuilding(placing.type, 0, placing.gx, placing.gz);
  if (b) {
    for (const u of G.sel) if (u.kind === 'unit' && u.type === 'villager') u.order({ kind: 'build', target: b });
    cancelPlacing();
    G.onSelectionChange();
  }
}

// ---------------------------------------------------------------- drag rect DOM

let rectEl = null;
function updateDragRect(e) {
  if (!dragging) return;
  if (!rectEl) {
    rectEl = document.createElement('div');
    rectEl.id = 'dragrect';
    document.body.appendChild(rectEl);
  }
  const x = Math.min(dragStart[0], e.clientX), y = Math.min(dragStart[1], e.clientY);
  const w = Math.abs(e.clientX - dragStart[0]), h = Math.abs(e.clientY - dragStart[1]);
  rectEl.style.cssText = `display:block;left:${x}px;top:${y}px;width:${w}px;height:${h}px`;
}
function hideDragRect() {
  if (rectEl) rectEl.style.display = 'none';
}
