// Enemy AI: runs the same economy/military rules as the player.
// Economy script -> age up -> mass army -> attack in escalating waves.
import { G, dist2D, canAfford, popUsed, popCap, w2g, isBlocked, inMap } from './globals.js';
import { UNITS, BUILDINGS, AGES } from './config.js';
import { placeBuilding, startAdvance, findNearestNode, canPlace } from './entities.js';
import { BASES } from './terrain.js';

const AI = {
  thinkT: 0, assignT: 0,
  mode: 'massing',            // 'massing' | 'attacking'
  wave: 6,                    // army size that triggers the next attack
  villTarget: [0, 11, 15, 19, 22],
  armyTarget: [0, 8, 14, 20, 28],
  ratios: [null,
    { wood: 0.40, food: 0.45, gold: 0.15 },
    { wood: 0.35, food: 0.40, gold: 0.25 },
    { wood: 0.30, food: 0.38, gold: 0.32 },
    { wood: 0.28, food: 0.38, gold: 0.34 }],
};

const mine = (arr) => arr.filter(e => e.owner === 1 && e.alive);
const myUnits = () => mine(G.units);
const myBuildings = () => mine(G.buildings);
const villagers = () => myUnits().filter(u => u.type === 'villager');
const army = () => myUnits().filter(u => u.military);
const has = (type) => myBuildings().some(b => b.type === type && b.complete);
const building = (type) => myBuildings().find(b => b.type === type && b.complete);
const constructing = (type) => myBuildings().some(b => b.type === type && !b.complete);

function aiTC() { return myBuildings().find(b => b.type === 'towncenter'); }

function homeXZ() {
  const tc = aiTC();
  if (tc) return [tc.x, tc.z];
  const b = myBuildings()[0];
  return b ? [b.x, b.z] : [0, 0];
}

// Find a buildable spot in rings around home.
function findSpot(type) {
  const cfg = BUILDINGS[type];
  const [hx, hz] = homeXZ();
  const [hgx, hgz] = w2g(hx, hz);
  for (let r = 3; r <= 16; r++) {
    for (let attempt = 0; attempt < 14; attempt++) {
      const a = Math.random() * Math.PI * 2;
      const gx = Math.round(hgx + Math.cos(a) * r) - Math.floor(cfg.size / 2);
      const gz = Math.round(hgz + Math.sin(a) * r) - Math.floor(cfg.size / 2);
      if (!inMap(gx, gz) || !inMap(gx + cfg.size, gz + cfg.size)) continue;
      // Leave a 1-tile walking margin around the footprint.
      let ok = canPlace(type, gx, gz, 1);
      if (ok) {
        outer: for (let dz = -1; dz <= cfg.size; dz++) for (let dx = -1; dx <= cfg.size; dx++) {
          const inside = dx >= 0 && dx < cfg.size && dz >= 0 && dz < cfg.size;
          if (!inside && isBlocked(gx + dx, gz + dz)) { ok = false; break outer; }
        }
      }
      if (ok) return [gx, gz];
    }
  }
  return null;
}

function tryBuild(type) {
  const p = G.players[1];
  if (!canAfford(p, BUILDINGS[type].cost)) return false;
  const spot = findSpot(type);
  if (!spot) return false;
  const b = placeBuilding(type, 1, spot[0], spot[1]);
  if (!b) return false;
  // Send 2 nearest villagers to build it.
  const vs = villagers()
    .sort((a, c) => dist2D(a.x, a.z, b.x, b.z) - dist2D(c.x, c.z, b.x, b.z))
    .slice(0, 2);
  for (const v of vs) v.order({ kind: 'build', target: b });
  return true;
}

function assignEconomy() {
  const p = G.players[1];
  const ratio = AI.ratios[p.age];
  const vs = villagers().filter(v => v.state !== 'build');
  if (!vs.length) return;

  const want = {
    wood: Math.round(vs.length * ratio.wood),
    food: Math.round(vs.length * ratio.food),
    gold: 0,
  };
  want.gold = Math.max(0, vs.length - want.wood - want.food);

  const counts = { wood: 0, food: 0, gold: 0 };
  const idle = [];
  for (const v of vs) {
    if (v.state === 'gather' && v.lastRes) counts[v.lastRes]++;
    else idle.push(v);
  }
  // Pull workers off over-staffed resources.
  for (const res of ['wood', 'food', 'gold']) {
    while (counts[res] > want[res] + 1) {
      const v = vs.find(u => u.state === 'gather' && u.lastRes === res);
      if (!v) break;
      v.order({ kind: 'idle' });
      idle.push(v);
      counts[res]--;
    }
  }
  // Assign idle villagers to the most-needed resource.
  for (const v of idle) {
    let need = 'wood', deficit = -Infinity;
    for (const res of ['wood', 'food', 'gold']) {
      const d = want[res] - counts[res];
      if (d > deficit) { deficit = d; need = res; }
    }
    const node = findNearestNode(need, v.x, v.z, 1, 60);
    if (node) { v.order({ kind: 'gather', node }); counts[need]++; }
  }
}

function manageProduction() {
  const p = G.players[1];
  const tc = aiTC();
  const vCount = villagers().length;
  const aCount = army().length;
  const space = popCap(1) - popUsed(1);

  // Houses ahead of demand.
  if (space <= 2 && !constructing('house') && popCap(1) < 60) tryBuild('house');

  // Villagers first — economy is king.
  if (tc && vCount < AI.villTarget[p.age] && tc.queue.length < 2) tc.train('villager');

  // Core military buildings per age.
  if (vCount >= 6 && !has('barracks') && !constructing('barracks')) tryBuild('barracks');
  if (p.age >= 2 && !has('archery') && !constructing('archery')) tryBuild('archery');
  if (p.age >= 3 && !has('stable') && !constructing('stable')) tryBuild('stable');

  // A few farms once berries thin out.
  const farms = myBuildings().filter(b => b.cfg.farm).length;
  const wantFarms = p.age >= 2 ? 4 + p.age : 2;
  if (vCount >= 8 && farms < wantFarms && !constructing('farm') && p.wood > 150) tryBuild('farm');

  // Age up when economy supports it (keep a buffer over the cost).
  if (!p.advancing && p.age < 4) {
    const next = AGES[p.age + 1];
    const ready = vCount >= AI.villTarget[p.age] - 2 && has('barracks');
    const buffer = { food: (next.cost.food || 0) + 60, gold: (next.cost.gold || 0) + 40, wood: 0 };
    if (ready && canAfford(p, buffer)) startAdvance(1);
  }

  // Military production (don't starve an in-progress age-up).
  const saving = !p.advancing && p.age < 4 && villagers().length >= AI.villTarget[p.age];
  if (aCount < AI.armyTarget[p.age]) {
    for (const [bType, uType] of [['barracks', 'swordsman'], ['archery', 'archer'], ['stable', 'knight']]) {
      const b = building(bType);
      if (b && b.queue.length < 2 && p.age >= UNITS[uType].age) {
        if (!saving || (p.food > 700 && p.gold > 300)) b.train(uType);
      }
    }
  }
}

function manageMilitary() {
  const units = army();
  const playerTC = G.buildings.find(b => b.owner === 0 && b.type === 'towncenter' && b.alive);
  const fallback = G.buildings.find(b => b.owner === 0 && b.alive) || G.units.find(u => u.owner === 0 && u.alive);
  const targetPos = playerTC ? [playerTC.x, playerTC.z] : (fallback ? [fallback.x, fallback.z] : null);
  const [hx, hz] = homeXZ();

  // React to raids near home.
  const ev = (G.aiEvents || []).pop();
  G.aiEvents = [];
  if (ev && dist2D(ev.x, ev.z, hx, hz) < 34 && AI.mode !== 'attacking') {
    for (const u of units) if (u.state === 'idle' || u.state === 'move')
      u.order({ kind: 'attackmove', x: ev.x, z: ev.z });
    return;
  }

  if (AI.mode === 'massing') {
    if (units.length >= AI.wave && targetPos) {
      AI.mode = 'attacking';
      AI.waveSize = units.length;
      for (const u of units) u.order({ kind: 'attackmove', x: targetPos[0], z: targetPos[1] });
    } else {
      // Loose rally in front of base.
      const rallyX = hx + (0 - hx) * 0.18, rallyZ = hz + (0 - hz) * 0.18;
      for (const u of units)
        if (u.state === 'idle' && dist2D(u.x, u.z, rallyX, rallyZ) > 7)
          u.order({ kind: 'move', x: rallyX + (Math.random() - 0.5) * 5, z: rallyZ + (Math.random() - 0.5) * 5 });
    }
  } else { // attacking
    if (units.length <= Math.max(2, AI.waveSize * 0.25)) {
      AI.mode = 'massing';
      AI.wave = Math.min(26, AI.wave + 4); // next wave is bigger
      for (const u of units) u.order({ kind: 'move', x: hx, z: hz });
    } else {
      for (const u of units)
        if (u.state === 'idle' && targetPos)
          u.order({ kind: 'attackmove', x: targetPos[0], z: targetPos[1] });
    }
  }
}

export function updateAI(dt) {
  if (G.over) return;
  AI.thinkT -= dt; AI.assignT -= dt;
  if (AI.assignT <= 0) { AI.assignT = 3; assignEconomy(); }
  if (AI.thinkT <= 0) {
    AI.thinkT = 1;
    if (!aiTC() && myBuildings().length === 0 && myUnits().length === 0) return;
    manageProduction();
    manageMilitary();
  }
}
