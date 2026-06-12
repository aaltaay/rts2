// Procedural map: gently rolling vertex-colored terrain, forests, gold, berries, decoration.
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

export function buildTerrain() {
  // Ground mesh with vertex colors.
  const seg = 96;
  const geo = new THREE.PlaneGeometry(WORLD, WORLD, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cGrass = new THREE.Color(0x5d9444), cGrassD = new THREE.Color(0x4c7c36);
  const cGrassL = new THREE.Color(0x74a854), cDirt = new THREE.Color(0x8a7448);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, terrainH(x, z));
    const n = fbm(x * 0.06 + 13, z * 0.06 + 13);
    const d = fbm(x * 0.15 + 53, z * 0.15 + 53);
    tmp.copy(cGrass);
    if (n > 0.62) tmp.lerp(cGrassL, (n - 0.62) * 4);
    else if (n < 0.42) tmp.lerp(cGrassD, (0.42 - n) * 4);
    if (d > 0.72) tmp.lerp(cDirt, (d - 0.72) * 2.6);
    colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.95, metalness: 0,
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
}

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
