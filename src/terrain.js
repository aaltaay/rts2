// Procedural map: rolling vertex-tinted terrain with a detailed seamless grass
// texture, ~25k wind-animated instanced grass blades, forests, gold, berries.
import * as THREE from 'three';
import { G, TILE, MAP, WORLD, gi, g2w, inMap } from './globals.js';
import { RESOURCES } from './config.js';
import { makeTree, makeGoldMine, makeBerryBush, makeRock } from './meshes.js';

// Deterministic-ish value noise (seeded per page load).
const SEED = Math.floor(Math.random() * 1e6);
function hash(x, z) {
  let h = (x * 374761393 + z * 668265263 + SEED * 144269) | 0;
  h = (h ^ (h >> 13)) | 0; h = Math.imul(h, 1274126177);
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}
function smooth(t) { return t * t * (3 - 2 * t); }
function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = smooth(x - xi), zf = smooth(z - zi);
  const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
  return a + (b - a) * xf + (c - a) * zf + (a - b - c + d) * xf * zf;
}
function fbm(x, z) {
  return vnoise(x, z) * 0.6 + vnoise(x * 2.3 + 7, z * 2.3 + 7) * 0.28 + vnoise(x * 5.1 + 31, z * 5.1 + 31) * 0.12;
}

export function terrainH(wx, wz) {
  return (fbm(wx * 0.035, wz * 0.035) - 0.5) * 1.4;
}

export const BASES = { player: [13, 49], enemy: [49, 13] }; // TC top-left grid coords

// ---------------------------------------------------------------- ground texture

// Seamless hand-speckled grass tile: tonal blotches + thousands of blade strokes.
function makeGroundTexture() {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');

  // Wrap-aware drawing keeps the tile seamless.
  const wrapped = (x, y, r, draw) => {
    for (const ox of [0, -S, S]) for (const oy of [0, -S, S]) {
      const px = x + ox, py = y + oy;
      if (px > -r && px < S + r && py > -r && py < S + r) draw(px, py);
    }
  };

  ctx.fillStyle = '#6aa050';
  ctx.fillRect(0, 0, S, S);

  // Soft tonal blotches.
  for (let i = 0; i < 500; i++) {
    const x = Math.random() * S, y = Math.random() * S, r = 6 + Math.random() * 26;
    const tone = Math.random();
    const col = tone > 0.66 ? '122,176,92' : tone > 0.33 ? '92,146,70' : '78,128,60';
    ctx.fillStyle = `rgba(${col},0.22)`;
    wrapped(x, y, r, (px, py) => { ctx.beginPath(); ctx.arc(px, py, r, 0, 7); ctx.fill(); });
  }
  // Blade strokes.
  for (let i = 0; i < 5200; i++) {
    const x = Math.random() * S, y = Math.random() * S;
    const h = 2.5 + Math.random() * 4.5, lean = (Math.random() - 0.5) * 2.4;
    const hue = 92 + Math.random() * 26, light = 30 + Math.random() * 22;
    ctx.strokeStyle = `hsla(${hue},42%,${light}%,0.5)`;
    ctx.lineWidth = 0.8 + Math.random() * 0.7;
    wrapped(x, y, h + 3, (px, py) => {
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + lean, py - h); ctx.stroke();
    });
  }
  // Tiny specks (pebbles / soil flecks).
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * S, y = Math.random() * S;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(60,95,45,0.5)' : 'rgba(150,175,110,0.4)';
    wrapped(x, y, 2, (px, py) => ctx.fillRect(px, py, 1.4, 1.4));
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(11, 11);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = G.renderer?.capabilities.getMaxAnisotropy() || 4;
  return tex;
}

// ---------------------------------------------------------------- ground mesh

export function buildTerrain() {
  const seg = 96;
  const geo = new THREE.PlaneGeometry(WORLD, WORLD, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  // Bright tints: these multiply the texture map.
  const cBase = new THREE.Color(0xf2f5ea), cDark = new THREE.Color(0xb9c8a6);
  const cLight = new THREE.Color(0xfffff2), cDirt = new THREE.Color(0xd9b87e);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, terrainH(x, z));
    const n = fbm(x * 0.06 + 13, z * 0.06 + 13);
    const d = fbm(x * 0.15 + 53, z * 0.15 + 53);
    tmp.copy(cBase);
    if (n > 0.62) tmp.lerp(cLight, (n - 0.62) * 4);
    else if (n < 0.42) tmp.lerp(cDark, (0.42 - n) * 4);
    if (d > 0.72) tmp.lerp(cDirt, Math.min(1, (d - 0.72) * 3.2));
    colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    map: makeGroundTexture(), vertexColors: true, roughness: 0.95, metalness: 0,
  }));
  ground.receiveShadow = true;
  ground.name = 'ground';
  G.ground = ground;
  G.scene.add(ground);

  // Dark skirt so the void beyond the map edge reads as distant land, not sky.
  const skirt = new THREE.Mesh(
    new THREE.PlaneGeometry(WORLD * 5, WORLD * 5),
    new THREE.MeshStandardMaterial({ color: 0x2c4423, roughness: 1 })
  );
  skirt.rotation.x = -Math.PI / 2;
  skirt.position.y = -0.9;
  G.scene.add(skirt);

  buildGrass();
}

// ---------------------------------------------------------------- real grass

const GRASS = { mesh: null, tileIndex: new Map(), time: { value: 0 } };

function bladeGeometry() {
  // Two crossed tapered triangles, unit height (scaled per instance).
  // Each triangle is doubled with reversed winding (instead of DoubleSide)
  // so every face keeps an up-pointing normal and shades like the lawn.
  const w = 0.09;
  const verts = [], norms = [];
  const tri = (a) => {
    const ca = Math.cos(a), sa = Math.sin(a);
    const p1 = [-w * ca, 0, -w * sa], p2 = [w * ca, 0, w * sa], p3 = [0, 1, 0];
    verts.push(...p1, ...p2, ...p3, ...p1, ...p3, ...p2);
    for (let i = 0; i < 6; i++) norms.push(sa * 0.25, 1, ca * 0.25);
  };
  tri(0); tri(Math.PI / 2);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norms, 3));
  return geo;
}

function buildGrass() {
  const spots = [];
  for (let gz = 0; gz < MAP; gz++) for (let gx = 0; gx < MAP; gx++) {
    const [wx, wz] = g2w(gx, gz);
    const d = fbm(wx * 0.15 + 53, wz * 0.15 + 53);
    if (d > 0.70) continue;                       // bare dirt patches stay bare
    const n = Math.floor(4 + hash(gx * 3 + 1, gz * 3 + 1) * 5);
    for (let i = 0; i < n; i++) {
      spots.push({
        gx, gz,
        x: wx + (hash(gx * 7 + i, gz) - 0.5) * TILE,
        z: wz + (hash(gx, gz * 7 + i) - 0.5) * TILE,
        r: hash(gx + i, gz + i),
      });
    }
  }

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.9,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = GRASS.time;
    shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      {
        vec4 iorigin = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float phase = iorigin.x * 0.8 + iorigin.z * 0.6;
        float sway = sin(uTime * 1.9 + phase) + 0.4 * sin(uTime * 3.7 + phase * 1.7);
        transformed.x += sway * 0.18 * transformed.y;
        transformed.z += cos(uTime * 1.4 + phase) * 0.08 * transformed.y;
      }`
    );
  };

  const mesh = new THREE.InstancedMesh(bladeGeometry(), material, spots.length);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const cDark = new THREE.Color(0x69aa48), cMid = new THREE.Color(0x7fc257), cLight = new THREE.Color(0x9cd96e);
  spots.forEach((s, i) => {
    dummy.position.set(s.x, terrainH(s.x, s.z) - 0.02, s.z);
    dummy.rotation.y = s.r * Math.PI * 2;
    const h = 0.30 + s.r * 0.34;
    dummy.scale.set(1, h, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    // Match blade tone to the macro terrain tint beneath it.
    const n = fbm(s.x * 0.06 + 13, s.z * 0.06 + 13);
    col.copy(cMid);
    if (n > 0.55) col.lerp(cLight, (n - 0.55) * 2.2);
    else if (n < 0.45) col.lerp(cDark, (0.45 - n) * 2.2);
    mesh.setColorAt(i, col);
    // Spatial index so buildings can clear their footprint.
    const key = gi(s.gx, s.gz);
    if (!GRASS.tileIndex.has(key)) GRASS.tileIndex.set(key, []);
    GRASS.tileIndex.get(key).push(i);
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  GRASS.mesh = mesh;
  G.scene.add(mesh);
}

const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
export function clearGrassAt(gx, gz, size) {
  if (!GRASS.mesh) return;
  let touched = false;
  for (let dz = 0; dz < size; dz++) for (let dx = 0; dx < size; dx++) {
    const list = GRASS.tileIndex.get(gi(gx + dx, gz + dz));
    if (!list) continue;
    for (const i of list) GRASS.mesh.setMatrixAt(i, ZERO);
    touched = true;
  }
  if (touched) GRASS.mesh.instanceMatrix.needsUpdate = true;
}

export function updateGrass(t) { GRASS.time.value = t; }

// ---------------------------------------------------------------- resources

function addResource(type, gx, gz) {
  if (!inMap(gx, gz) || G.grid[gi(gx, gz)]) return null;
  const [wx, wz] = g2w(gx, gz);
  let mesh;
  if (type === 'tree') mesh = makeTree(hash(gx, gz) > 0.5 ? 0 : 1);
  else if (type === 'gold') mesh = makeGoldMine();
  else mesh = makeBerryBush();
  mesh.position.set(wx, terrainH(wx, wz), wz);
  mesh.visible = false; // revealed by fog system once explored
  G.scene.add(mesh);
  G.grid[gi(gx, gz)] = 1;
  const node = {
    kind: 'resource', type, res: RESOURCES[type].res,
    amount: RESOURCES[type].amount, gx, gz, x: wx, z: wz, mesh, revealed: false,
  };
  mesh.traverse(o => { o.userData.entity = node; });
  G.resources.push(node);
  G.pick.push(mesh);
  return node;
}

export function removeResource(node) {
  G.grid[gi(node.gx, node.gz)] = 0;
  G.scene.remove(node.mesh);
  G.resources.splice(G.resources.indexOf(node), 1);
  const pi = G.pick.indexOf(node.mesh);
  if (pi >= 0) G.pick.splice(pi, 1);
}

export function populateMap() {
  const [pgx, pgz] = BASES.player, [egx, egz] = BASES.enemy;
  const bases = [[pgx + 2, pgz + 2], [egx + 2, egz + 2]]; // TC centers

  const nearBase = (gx, gz, r) => bases.some(([bx, bz]) => Math.hypot(gx - bx, gz - bz) < r);
  // Corridor between bases stays clear so armies can always march.
  const onCorridor = (gx, gz) => {
    const [ax, az] = bases[0], [bx, bz] = bases[1];
    const t = Math.max(0, Math.min(1, ((gx - ax) * (bx - ax) + (gz - az) * (bz - az)) /
      ((bx - ax) ** 2 + (bz - az) ** 2)));
    return Math.hypot(gx - (ax + t * (bx - ax)), gz - (az + t * (bz - az))) < 3.2;
  };

  // Forests from noise + map border ring.
  for (let gz = 0; gz < MAP; gz++) for (let gx = 0; gx < MAP; gx++) {
    if (nearBase(gx, gz, 9) || onCorridor(gx, gz)) continue;
    const edge = Math.min(gx, gz, MAP - 1 - gx, MAP - 1 - gz);
    const n = fbm(gx * 0.13 + 91, gz * 0.13 + 91);
    if (edge < 2 ? hash(gx + 7, gz + 7) > 0.25 : n > 0.66) addResource('tree', gx, gz);
  }

  // Per-base starting resources: berries one side, gold the other, small woodline.
  for (const [bi, [bx, bz]] of bases.entries()) {
    const dir = bi === 0 ? 1 : -1;
    for (let i = 0; i < 6; i++)
      addResource('berry', bx + dir * (6 + (i % 3)), bz - dir * (2 - Math.floor(i / 3)));
    for (let i = 0; i < 5; i++)
      addResource('gold', bx - dir * (7 + (i % 2)), bz + dir * (5 + Math.floor(i / 2)));
    for (let i = 0; i < 10; i++) // guaranteed nearby woodline
      addResource('tree', bx - dir * (3 + (i % 5)), bz - dir * (8 + Math.floor(i / 5)));
  }

  // Contested middle: two gold clusters + berries.
  for (let i = 0; i < 6; i++) addResource('gold', 29 + (i % 3), 24 + Math.floor(i / 3));
  for (let i = 0; i < 6; i++) addResource('gold', 33 + (i % 3), 38 + Math.floor(i / 3));
  for (let i = 0; i < 4; i++) addResource('berry', 24 + (i % 2), 33 + Math.floor(i / 2));
  for (let i = 0; i < 4; i++) addResource('berry', 38 + (i % 2), 29 + Math.floor(i / 2));

  // Non-blocking decoration: rocks.
  for (let i = 0; i < 40; i++) {
    const gx = Math.floor(hash(i, 999) * MAP), gz = Math.floor(hash(999, i) * MAP);
    if (G.grid[gi(gx, gz)] || nearBase(gx, gz, 7)) continue;
    const [wx, wz] = g2w(gx, gz);
    const rock = makeRock();
    rock.position.set(wx + (hash(i, 5) - 0.5) * TILE, terrainH(wx, wz), wz + (hash(5, i) - 0.5) * TILE);
    G.scene.add(rock);
  }
}
