// A* over the tile grid with diagonal movement, corner-cut prevention,
// nearest-free-target fallback, and line-of-sight path smoothing.
import { G, MAP, gi, inMap, isBlocked, nearestFreeTile, g2w, w2g } from './globals.js';

class Heap {
  constructor() { this.a = []; }
  push(n) {
    const a = this.a; a.push(n);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].f <= a[i].f) break;
      [a[p], a[i]] = [a[i], a[p]]; i = p;
    }
  }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1; let m = i;
        if (l < a.length && a[l].f < a[m].f) m = l;
        if (r < a.length && a[r].f < a[m].f) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]]; i = m;
      }
    }
    return top;
  }
  get size() { return this.a.length; }
}

const DIRS = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414],
];

// Returns array of world-space waypoints [[x,z],...] or null.
export function findPath(wx0, wz0, wx1, wz1) {
  const [sx, sz] = w2g(wx0, wz0);
  let [tx, tz] = w2g(wx1, wz1);
  if (isBlocked(tx, tz)) {
    const free = nearestFreeTile(tx, tz, 12);
    if (!free) return null;
    [tx, tz] = free;
  }
  let [ssx, ssz] = [sx, sz];
  if (isBlocked(ssx, ssz)) {
    const free = nearestFreeTile(ssx, ssz, 6);
    if (!free) return null;
    [ssx, ssz] = free;
  }
  if (ssx === tx && ssz === tz) return [[wx1, wz1]];

  const gScore = new Float32Array(MAP * MAP).fill(Infinity);
  const came = new Int32Array(MAP * MAP).fill(-1);
  const closed = new Uint8Array(MAP * MAP);
  const open = new Heap();
  const h = (x, z) => Math.hypot(x - tx, z - tz);
  gScore[gi(ssx, ssz)] = 0;
  open.push({ x: ssx, z: ssz, f: h(ssx, ssz) });

  let found = false, expanded = 0;
  while (open.size && expanded < 6000) {
    const cur = open.pop();
    const ci = gi(cur.x, cur.z);
    if (closed[ci]) continue;
    closed[ci] = 1;
    expanded++;
    if (cur.x === tx && cur.z === tz) { found = true; break; }
    for (const [dx, dz, cost] of DIRS) {
      const nx = cur.x + dx, nz = cur.z + dz;
      if (!inMap(nx, nz) || isBlocked(nx, nz)) continue;
      // No cutting corners diagonally past blocked tiles.
      if (dx && dz && (isBlocked(cur.x + dx, cur.z) || isBlocked(cur.x, cur.z + dz))) continue;
      const ni = gi(nx, nz);
      if (closed[ni]) continue;
      const ng = gScore[ci] + cost;
      if (ng < gScore[ni]) {
        gScore[ni] = ng;
        came[ni] = ci;
        open.push({ x: nx, z: nz, f: ng + h(nx, nz) });
      }
    }
  }
  if (!found) return null;

  // Reconstruct tile path.
  const tiles = [];
  let i = gi(tx, tz);
  while (i !== -1) {
    tiles.push([i % MAP, Math.floor(i / MAP)]);
    i = came[i];
  }
  tiles.reverse();

  // Smooth: skip waypoints reachable in a straight grid line.
  const smoothed = [tiles[0]];
  let anchor = 0;
  for (let j = 2; j < tiles.length; j++) {
    if (!gridLineFree(tiles[anchor][0], tiles[anchor][1], tiles[j][0], tiles[j][1])) {
      smoothed.push(tiles[j - 1]);
      anchor = j - 1;
    }
  }
  smoothed.push(tiles[tiles.length - 1]);

  const path = smoothed.slice(1).map(([gx, gz]) => g2w(gx, gz));
  // End exactly at the requested point if its tile is the target tile.
  const [fx, fz] = w2g(wx1, wz1);
  if (fx === tx && fz === tz) path[path.length - 1] = [wx1, wz1];
  return path;
}

// Supercover line walk across the grid; true if every touched tile is free.
function gridLineFree(x0, z0, x1, z1) {
  let dx = Math.abs(x1 - x0), dz = Math.abs(z1 - z0);
  let x = x0, z = z0;
  const sx = x1 > x0 ? 1 : -1, sz = z1 > z0 ? 1 : -1;
  let err = dx - dz;
  for (let n = dx + dz; n > 0; n--) {
    const e2 = err * 2;
    if (e2 > -dz && e2 < dx) { // diagonal step: both adjacent tiles must be free
      if (isBlocked(x + sx, z) || isBlocked(x, z + sz)) return false;
      x += sx; z += sz; err += dx - dz;
    } else if (e2 > -dz) { x += sx; err -= dz; }
    else { z += sz; err += dx; }
    if (isBlocked(x, z)) return false;
  }
  return true;
}

// A free tile adjacent to a building footprint, nearest to (fromX, fromZ).
export function tileNextToBuilding(b, fromX, fromZ) {
  let best = null, bestD = Infinity;
  for (let gz = b.gz - 1; gz <= b.gz + b.cfg.size; gz++) {
    for (let gx = b.gx - 1; gx <= b.gx + b.cfg.size; gx++) {
      const inside = gx >= b.gx && gx < b.gx + b.cfg.size && gz >= b.gz && gz < b.gz + b.cfg.size;
      if (inside || isBlocked(gx, gz)) continue;
      const [wx, wz] = g2w(gx, gz);
      const d = Math.hypot(wx - fromX, wz - fromZ);
      if (d < bestD) { bestD = d; best = [wx, wz]; }
    }
  }
  return best;
}

// A free tile adjacent to a resource node, nearest to (fromX, fromZ).
export function tileNextToNode(node, fromX, fromZ) {
  let best = null, bestD = Infinity;
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dz) continue;
    const gx = node.gx + dx, gz = node.gz + dz;
    if (isBlocked(gx, gz)) continue;
    const [wx, wz] = g2w(gx, gz);
    const d = Math.hypot(wx - fromX, wz - fromZ);
    if (d < bestD) { bestD = d; best = [wx, wz]; }
  }
  return best;
}
