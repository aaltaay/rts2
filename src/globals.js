// Shared mutable game state + grid/world helpers.
import * as THREE from 'three';

export const TILE = 2;            // world units per tile
export const MAP = 64;            // tiles per side
export const WORLD = TILE * MAP;  // world units per side (128)
export const MAX_POP = 60;

export const G = {
  scene: null, camera: null, renderer: null, sun: null, ground: null,
  grid: new Uint8Array(MAP * MAP),   // 1 = blocked for pathing
  vis: new Uint8Array(MAP * MAP),    // 0 unexplored, 1 explored, 2 visible (player 0's view)
  units: [], buildings: [], resources: [], projectiles: [],
  players: [],
  sel: [],                            // current selection (player entities)
  time: 0, over: false, started: false,
  camTarget: new THREE.Vector3(0, 0, 0),
  camDist: 42,
  camMin: 18, camMax: 75,
  pick: [],                           // raycastable meshes (entities + resources)
  alerts: { lastAttack: -99 },
};

export function makePlayer(id) {
  return {
    id,
    wood: 250, food: 200, gold: 100,
    age: 1,
    advancing: null,        // {to, t, time} while researching next age
    color: id === 0 ? 0x3a6fd6 : 0xc0392b,
    colorCss: id === 0 ? '#4a7fe8' : '#d6452f',
  };
}

export const gi = (gx, gz) => gz * MAP + gx;
export const inMap = (gx, gz) => gx >= 0 && gz >= 0 && gx < MAP && gz < MAP;
export const isBlocked = (gx, gz) => !inMap(gx, gz) || G.grid[gi(gx, gz)] === 1;

export function w2g(wx, wz) {
  return [
    Math.max(0, Math.min(MAP - 1, Math.floor((wx + WORLD / 2) / TILE))),
    Math.max(0, Math.min(MAP - 1, Math.floor((wz + WORLD / 2) / TILE))),
  ];
}
export function g2w(gx, gz) {
  return [(gx + 0.5) * TILE - WORLD / 2, (gz + 0.5) * TILE - WORLD / 2];
}

export function dist2D(ax, az, bx, bz) { return Math.hypot(ax - bx, az - bz); }

// Distance from a point to a building footprint (AABB in world space).
export function distToRect(x, z, b) {
  const [minx, minz, maxx, maxz] = b.worldRect();
  const dx = Math.max(minx - x, 0, x - maxx);
  const dz = Math.max(minz - z, 0, z - maxz);
  return Math.hypot(dx, dz);
}

// Spiral-search the nearest free tile to (gx,gz).
export function nearestFreeTile(gx, gz, maxR = 10) {
  if (!isBlocked(gx, gz)) return [gx, gz];
  for (let r = 1; r <= maxR; r++) {
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
      if (!isBlocked(gx + dx, gz + dz)) return [gx + dx, gz + dz];
    }
  }
  return null;
}

export function popUsed(pid) {
  let n = 0;
  for (const u of G.units) if (u.owner === pid && u.alive) n++;
  for (const b of G.buildings) if (b.owner === pid && b.alive) n += b.queue.length;
  return n;
}
export function popCap(pid) {
  let n = 0;
  for (const b of G.buildings) if (b.owner === pid && b.alive && b.complete) n += (b.cfg.pop || 0);
  return Math.min(n, MAX_POP);
}

export function canAfford(p, cost) {
  return (p.wood >= (cost.wood || 0)) && (p.food >= (cost.food || 0)) && (p.gold >= (cost.gold || 0));
}
export function pay(p, cost) {
  p.wood -= (cost.wood || 0); p.food -= (cost.food || 0); p.gold -= (cost.gold || 0);
}
export function refund(p, cost) {
  p.wood += (cost.wood || 0); p.food += (cost.food || 0); p.gold += (cost.gold || 0);
}
