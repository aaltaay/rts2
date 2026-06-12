// Units, buildings, projectiles: spawning, orders, movement, gathering,
// construction, training, and combat.
import * as THREE from 'three';
import {
  G, TILE, MAP, gi, inMap, isBlocked, w2g, g2w, dist2D, distToRect,
  nearestFreeTile, popUsed, popCap, canAfford, pay,
} from './globals.js';
import { UNITS, BUILDINGS, AGES } from './config.js';
import {
  makeUnitMesh, makeBuildingMesh, makeArrow,
  makeSelectionRing, makeHealthBar, setHealthBar, mat,
} from './meshes.js';
import { findPath, tileNextToBuilding, tileNextToNode } from './pathing.js';
import { terrainH, removeResource, clearGrassAt } from './terrain.js';

let nextId = 1;
export const msg = (text) => { (G.msgQueue ||= []).push(text); };
export const attackAlert = (x, z) => {
  if (G.time - G.alerts.lastAttack > 12) {
    G.alerts.lastAttack = G.time;
    msg('⚔️ You are under attack!');
    G.alerts.ping = { x, z, t: G.time };
  }
};

// ---------------------------------------------------------------- Unit

export class Unit {
  constructor(type, owner, x, z) {
    const cfg = UNITS[type];
    const p = G.players[owner];
    const ageDelta = Math.max(0, p.age - cfg.age);
    this.kind = 'unit';
    this.id = nextId++;
    this.type = type; this.cfg = cfg; this.owner = owner;
    this.x = x; this.z = z;
    this.maxHp = cfg.hp + (cfg.perAge?.hp || 0) * ageDelta;
    this.hp = this.maxHp;
    this.atk = cfg.atk + (cfg.perAge?.atk || 0) * ageDelta;
    this.alive = true;
    this.state = 'idle';
    this.path = null; this.wpt = 0;
    this.target = null;        // entity being attacked / built
    this.node = null;          // resource node (or farm building) being gathered
    this.carry = null;         // {res, amt}
    this.dest = null;          // attackmove destination
    this.home = [x, z];
    this.swing = 0;            // attack cooldown timer
    this.scanT = Math.random() * 0.4;
    this.anim = Math.random() * 10;

    this.mesh = makeUnitMesh(type, p.color);
    this.mesh.position.set(x, terrainH(x, z), z);
    this.ring = makeSelectionRing(cfg.radius + 0.25);
    this.ring.visible = false;
    this.mesh.add(this.ring);
    this.bar = makeHealthBar(1.0);
    this.bar.position.y = type === 'knight' ? 2.6 : 2.0;
    this.mesh.add(this.bar);
    this.mesh.traverse(o => { o.userData.entity = this; });
    G.scene.add(this.mesh);
    G.pick.push(this.mesh);
    G.units.push(this);
  }

  get military() { return this.type !== 'villager'; }

  order(o) {
    this.releaseFarm();
    this.target = null; this.node = null; this.path = null;
    if (o.kind === 'move') {
      this.state = 'move';
      this.setPath(o.x, o.z);
    } else if (o.kind === 'attackmove') {
      this.state = 'attackmove';
      this.dest = [o.x, o.z];
      this.setPath(o.x, o.z);
    } else if (o.kind === 'attack') {
      this.state = 'attack';
      this.target = o.target;
    } else if (o.kind === 'gather' && this.type === 'villager') {
      this.state = 'gather';
      this.gatherPhase = 'toNode';
      this.assignNode(o.node);
    } else if (o.kind === 'build' && this.type === 'villager') {
      this.state = 'build';
      this.target = o.target;
    } else {
      this.state = 'idle';
      this.home = [this.x, this.z];
    }
  }

  assignNode(node) {
    this.node = node;
    if (node?.kind === 'building' && node.cfg.farm) node.worker = this;
  }
  releaseFarm() {
    if (this.node?.kind === 'building' && this.node.worker === this) this.node.worker = null;
  }

  setPath(x, z) {
    this.path = findPath(this.x, this.z, x, z);
    this.wpt = 0;
    if (!this.path) this.state = 'idle';
  }

  // Move along current path. Returns true when finished.
  followPath(dt) {
    if (!this.path || this.wpt >= this.path.length) return true;
    const [tx, tz] = this.path[this.wpt];
    const dx = tx - this.x, dz = tz - this.z;
    const d = Math.hypot(dx, dz);
    const step = this.cfg.speed * dt;
    if (d <= step + 0.05) {
      this.x = tx; this.z = tz;
      this.wpt++;
      return this.wpt >= this.path.length;
    }
    this.x += (dx / d) * step;
    this.z += (dz / d) * step;
    this.face(tx, tz);
    return false;
  }

  face(tx, tz) {
    this.mesh.rotation.y = Math.atan2(tx - this.x, tz - this.z);
  }

  inRange(target) {
    const r = Math.max(this.cfg.range, 0.4);
    if (target.kind === 'building') return distToRect(this.x, this.z, target) <= r + 0.3;
    return dist2D(this.x, this.z, target.x, target.z) <= r + this.cfg.radius + target.cfg.radius;
  }

  approach(target, dt) {
    // Re-path toward (possibly moving) target if needed.
    const want = target.kind === 'building'
      ? tileNextToBuilding(target, this.x, this.z)
      : [target.x, target.z];
    if (!want) { this.state = 'idle'; return; }
    const stale = !this.path || this.wpt >= this.path.length ||
      (target.kind === 'unit' &&
        dist2D(this.path[this.path.length - 1][0], this.path[this.path.length - 1][1], want[0], want[1]) > 2.5);
    if (stale) { this.path = findPath(this.x, this.z, want[0], want[1]); this.wpt = 0; }
    if (this.path) this.followPath(dt);
  }

  tryHit(target, dt) {
    this.swing -= dt;
    if (this.swing > 0) return;
    this.swing = this.cfg.cooldown;
    this.face(target.x ?? this.x, target.z ?? this.z);
    this.animHit = G.time;
    if (this.cfg.projectile) {
      spawnProjectile(this.x, terrainH(this.x, this.z) + 1.4, this.z, target, this.atk, this.owner);
    } else {
      target.damage(this.atk, this);
    }
  }

  update(dt) {
    if (!this.alive) return;
    const cfg = this.cfg;

    if (this.state === 'move') {
      if (this.followPath(dt)) { this.state = 'idle'; this.home = [this.x, this.z]; }

    } else if (this.state === 'attackmove') {
      this.scanT -= dt;
      if (this.scanT <= 0) {
        this.scanT = 0.4;
        const t = findEnemy(this, cfg.los);
        if (t) { this.state = 'attack'; this.target = t; this.fromAttackMove = true; }
      }
      if (this.state === 'attackmove' && this.followPath(dt)) {
        this.state = 'idle'; this.home = [this.x, this.z];
      }

    } else if (this.state === 'attack') {
      const t = this.target;
      if (!t || !t.alive) {
        this.target = null;
        if (this.fromAttackMove && this.dest) {
          this.state = 'attackmove'; this.setPath(this.dest[0], this.dest[1]);
        } else this.state = 'idle';
        return;
      }
      if (this.inRange(t)) this.tryHit(t, dt);
      else this.approach(t, dt);
      // Leash: idle defenders don't chase across the map.
      if (this.leashed && dist2D(this.x, this.z, this.home[0], this.home[1]) > 18) {
        this.leashed = false; this.target = null;
        this.state = 'move'; this.setPath(this.home[0], this.home[1]);
      }

    } else if (this.state === 'gather') {
      this.updateGather(dt);

    } else if (this.state === 'build') {
      const b = this.target;
      if (!b || !b.alive || b.complete) {
        // Done building: work the farm we just raised, or go back to gathering.
        if (b?.alive && b.cfg.farm && !b.worker) this.order({ kind: 'gather', node: b });
        else if (this.lastRes) {
          const node = findNearestNode(this.lastRes, this.x, this.z, this.owner);
          if (node) this.order({ kind: 'gather', node });
          else this.state = 'idle';
        }
        else this.state = 'idle';
        return;
      }
      if (distToRect(this.x, this.z, b) < 0.9) {
        b.builders = Math.min(3, (b.builders || 0) + 1); // counted per-frame in building update
        this.animHit = G.time;
        this.face(b.x, b.z);
      } else this.approach(b, dt);

    } else { // idle
      if (this.military || this.retaliate) {
        this.scanT -= dt;
        if (this.scanT <= 0) {
          this.scanT = 0.45;
          const t = findEnemy(this, this.military ? cfg.los : 4);
          if (t) { this.state = 'attack'; this.target = t; this.leashed = true; }
        }
      }
    }

    this.applyVisuals(dt);
  }

  updateGather(dt) {
    let n = this.node;
    if (!n || (n.kind === 'resource' && n.amount <= 0) || (n.kind === 'building' && !n.alive)) {
      const next = findNearestNode(this.carryRes() || this.lastRes || 'wood', this.x, this.z, this.owner);
      if (next) { this.assignNode(next); this.gatherPhase = 'toNode'; this.path = null; n = next; }
      else if (this.carry) { this.gatherPhase = 'toDrop'; }
      else { this.state = 'idle'; return; }
    }
    const res = n.kind === 'building' ? 'food' : n.res;
    this.lastRes = res;

    if (this.gatherPhase === 'toNode') {
      const spot = n.kind === 'building'
        ? [n.x, n.z]
        : tileNextToNode(n, this.x, this.z);
      if (!spot) { this.state = 'idle'; return; }
      if (dist2D(this.x, this.z, spot[0], spot[1]) < 0.4) {
        this.gatherPhase = 'work';
        this.face(n.x, n.z);
        this.path = null;
      } else {
        if (!this.path || this.wpt >= this.path.length) { this.path = findPath(this.x, this.z, spot[0], spot[1]); this.wpt = 0; }
        if (this.path) { if (this.followPath(dt)) this.path = null; }
        else { this.state = 'idle'; }
      }

    } else if (this.gatherPhase === 'work') {
      this.animHit = G.time; // chopping/farming motion
      const take = this.cfg.gatherRate * dt;
      this.carry ||= { res, amt: 0 };
      if (n.kind === 'resource') {
        const got = Math.min(take, n.amount);
        n.amount -= got;
        this.carry.amt += got;
        if (n.amount <= 0) removeResource(n);
      } else {
        this.carry.amt += take * 0.85; // farms are steady but a bit slower
      }
      if (this.carry.amt >= this.cfg.carry) {
        this.carry.amt = this.cfg.carry;
        this.gatherPhase = 'toDrop';
        this.path = null;
      }

    } else if (this.gatherPhase === 'toDrop') {
      const drop = nearestDropoff(this.owner, this.x, this.z);
      if (!drop) { this.state = 'idle'; return; }
      if (distToRect(this.x, this.z, drop) < 0.9) {
        if (this.carry) {
          const p = G.players[this.owner];
          p[this.carry.res] += Math.round(this.carry.amt);
          this.carry = null;
        }
        this.gatherPhase = 'toNode';
        this.path = null;
      } else {
        if (!this.path || this.wpt >= this.path.length) {
          const spot = tileNextToBuilding(drop, this.x, this.z);
          if (!spot) { this.state = 'idle'; return; }
          this.path = findPath(this.x, this.z, spot[0], spot[1]); this.wpt = 0;
        }
        if (this.path) { if (this.followPath(dt)) this.path = null; }
        else this.state = 'idle';
      }
    }
  }

  carryRes() { return this.carry?.res; }

  applyVisuals(dt) {
    this.anim += dt;
    const moving = this.path && this.wpt < this.path.length &&
      ['move', 'attackmove', 'attack', 'gather', 'build'].includes(this.state);
    const body = this.mesh.getObjectByName('body');
    const y = terrainH(this.x, this.z);
    this.mesh.position.set(this.x, y, this.z);
    if (body) {
      body.position.y = moving ? Math.abs(Math.sin(this.anim * 9)) * 0.12 : 0;
      body.rotation.x = moving ? Math.sin(this.anim * 9) * 0.06 : 0;
      // Work/attack pulse on the tool arm.
      const tool = body.getObjectByName('tool');
      if (tool && this.animHit && G.time - this.animHit < 0.35) {
        const t = (G.time - this.animHit) / 0.35;
        tool.rotation.x = -Math.sin(t * Math.PI) * 1.2;
      } else if (tool) tool.rotation.x = 0;
    }
    this.bar.visible = this.hp < this.maxHp || this.ring.visible;
    if (this.bar.visible) {
      setHealthBar(this.bar, this.hp / this.maxHp, 1.0);
      this.bar.quaternion.copy(G.camera.quaternion);
    }
  }

  damage(amount, attacker) {
    if (!this.alive) return;
    this.hp -= amount;
    if (this.owner === 0 && attacker) attackAlert(this.x, this.z);
    // Retaliate / call for help.
    if (attacker?.alive) {
      if (this.state === 'idle' || (this.state === 'gather' && this.type === 'villager' && !this.cfg.projectile && attacker.kind === 'unit' && dist2D(this.x, this.z, attacker.x, attacker.z) < 3)) {
        if (this.military) { this.state = 'attack'; this.target = attacker; this.leashed = true; }
      }
      if (this.owner === 1) (G.aiEvents ||= []).push({ type: 'damaged', x: this.x, z: this.z, attacker });
    }
    if (this.hp <= 0) this.die();
  }

  die() {
    this.alive = false;
    this.releaseFarm();
    G.units.splice(G.units.indexOf(this), 1);
    const pi = G.pick.indexOf(this.mesh);
    if (pi >= 0) G.pick.splice(pi, 1);
    const si = G.sel.indexOf(this);
    if (si >= 0) { G.sel.splice(si, 1); G.selDirty = true; }
    // Sink-away corpse.
    this.ring.visible = false; this.bar.visible = false;
    (G.corpses ||= []).push({ mesh: this.mesh, t: 0 });
  }
}

// ---------------------------------------------------------------- Building

export class Building {
  constructor(type, owner, gx, gz, opts = {}) {
    const cfg = BUILDINGS[type];
    this.kind = 'building';
    this.id = nextId++;
    this.type = type; this.cfg = cfg; this.owner = owner;
    this.gx = gx; this.gz = gz;
    const [x0, z0] = g2w(gx, gz);
    this.x = x0 + (cfg.size - 1) * TILE / 2;
    this.z = z0 + (cfg.size - 1) * TILE / 2;
    this.maxHp = cfg.hp;
    this.complete = !!opts.complete;
    this.progress = this.complete ? 1 : 0;
    this.hp = this.complete ? cfg.hp : Math.max(1, cfg.hp * 0.05);
    this.alive = true;
    this.queue = [];          // [{type, t}]
    this.builders = 0;
    this.swing = 0;
    this.worker = null;       // farm slot
    this.rally = [this.x, this.z + cfg.size * TILE * 0.7 * (owner === 0 ? 1 : -1)];
    this.revealed = owner === 0;

    if (!cfg.walkable) {
      for (let dz = 0; dz < cfg.size; dz++) for (let dx = 0; dx < cfg.size; dx++)
        if (inMap(gx + dx, gz + dz)) G.grid[gi(gx + dx, gz + dz)] = 1;
      evictUnitsFrom(this);
    }
    clearGrassAt(gx, gz, cfg.size);

    this.mesh = makeBuildingMesh(type, G.players[owner].color, cfg.size, TILE);
    this.mesh.position.set(this.x, terrainH(this.x, this.z), this.z);
    if (!this.complete) this.mesh.scale.y = 0.18;
    this.mesh.visible = this.revealed;
    this.bar = makeHealthBar(cfg.size * TILE * 0.7);
    this.bar.position.y = cfg.height + 0.8;
    this.mesh.add(this.bar);
    this.ring = makeSelectionRing(cfg.size * TILE * 0.62);
    this.ring.visible = false;
    this.mesh.add(this.ring);
    this.mesh.traverse(o => { o.userData.entity = this; });
    G.scene.add(this.mesh);
    G.pick.push(this.mesh);
    G.buildings.push(this);
  }

  worldRect() {
    const [x0, z0] = g2w(this.gx, this.gz);
    return [x0 - TILE / 2, z0 - TILE / 2,
      x0 + (this.cfg.size - 0.5) * TILE, z0 + (this.cfg.size - 0.5) * TILE];
  }

  update(dt) {
    if (!this.alive) return;

    if (!this.complete) {
      if (this.builders > 0) {
        const rate = this.builders * 0.75 + 0.25; // diminishing-ish crew bonus
        this.progress = Math.min(1, this.progress + (rate * dt) / this.cfg.time);
        this.hp = Math.min(this.maxHp, Math.max(this.hp, this.progress * this.maxHp));
        this.mesh.scale.y = 0.18 + 0.82 * this.progress;
        if (this.progress >= 1) {
          this.complete = true;
          this.mesh.scale.y = 1;
          if (this.owner === 0) msg(`${this.cfg.name} complete.`);
        }
      }
      this.builders = 0; // re-counted by villagers each frame
    } else {
      // Training queue.
      if (this.queue.length) {
        const job = this.queue[0];
        job.t += dt;
        const ucfg = UNITS[job.type];
        if (job.t >= ucfg.time) {
          this.queue.shift();
          const spot = tileNextToBuilding(this, this.rally[0], this.rally[1]);
          if (spot) {
            const u = new Unit(job.type, this.owner, spot[0], spot[1]);
            u.order({ kind: 'move', x: this.rally[0], z: this.rally[1] });
          }
        }
      }
      // Defensive fire (TC / tower).
      if (this.cfg.atk) {
        this.swing -= dt;
        if (this.swing <= 0) {
          const t = findEnemyNear(this.owner, this.x, this.z, this.cfg.range);
          if (t) {
            this.swing = this.cfg.cooldown;
            const p = G.players[this.owner];
            spawnProjectile(this.x, terrainH(this.x, this.z) + this.cfg.height * 0.85, this.z,
              t, this.cfg.atk + p.age, this.owner);
          }
        }
      }
    }

    this.bar.visible = (this.hp < this.maxHp && this.revealed) || this.ring.visible;
    if (this.bar.visible) {
      setHealthBar(this.bar, this.hp / this.maxHp, this.cfg.size * TILE * 0.7);
      this.bar.quaternion.copy(G.camera.quaternion);
    }
  }

  train(type) {
    const p = G.players[this.owner];
    const ucfg = UNITS[type];
    if (!this.complete || !ucfg) return false;
    if (p.age < ucfg.age) { if (this.owner === 0) msg(`Requires ${AGES[ucfg.age].name}.`); return false; }
    if (this.queue.length >= 8) return false;
    if (popUsed(this.owner) + 1 > popCap(this.owner)) {
      if (this.owner === 0) msg('Build more houses!');
      return false;
    }
    if (!canAfford(p, ucfg.cost)) {
      if (this.owner === 0) msg('Not enough resources.');
      return false;
    }
    pay(p, ucfg.cost);
    this.queue.push({ type, t: 0 });
    return true;
  }

  damage(amount, attacker) {
    if (!this.alive) return;
    this.hp -= amount;
    if (this.owner === 0) attackAlert(this.x, this.z);
    if (this.owner === 1) (G.aiEvents ||= []).push({ type: 'damaged', x: this.x, z: this.z, attacker });
    if (this.hp <= 0) this.die();
  }

  die() {
    this.alive = false;
    if (!this.cfg.walkable) {
      for (let dz = 0; dz < this.cfg.size; dz++) for (let dx = 0; dx < this.cfg.size; dx++)
        if (inMap(this.gx + dx, this.gz + dz)) G.grid[gi(this.gx + dx, this.gz + dz)] = 0;
    }
    G.buildings.splice(G.buildings.indexOf(this), 1);
    const pi = G.pick.indexOf(this.mesh);
    if (pi >= 0) G.pick.splice(pi, 1);
    const si = G.sel.indexOf(this);
    if (si >= 0) { G.sel.splice(si, 1); G.selDirty = true; }
    G.scene.remove(this.mesh);
    spawnRubble(this);
    if (this.owner === 0) msg(`${this.cfg.name} destroyed!`);
  }
}

function evictUnitsFrom(b) {
  const [minx, minz, maxx, maxz] = b.worldRect();
  for (const u of G.units) {
    if (u.x >= minx && u.x <= maxx && u.z >= minz && u.z <= maxz) {
      const [gx, gz] = w2g(u.x, u.z);
      const free = nearestFreeTile(gx, gz, 6);
      if (free) { const [wx, wz] = g2w(free[0], free[1]); u.x = wx; u.z = wz; }
    }
  }
}

function spawnRubble(b) {
  const g = new THREE.Group();
  const s = b.cfg.size * TILE;
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(0.5 + Math.random() * 0.8, 0.3 + Math.random() * 0.4, 0.5 + Math.random() * 0.8),
      mat(0x6e655a),
    );
    m.position.set((Math.random() - 0.5) * s * 0.7, 0.2, (Math.random() - 0.5) * s * 0.7);
    m.rotation.y = Math.random() * 3;
    m.castShadow = true;
    g.add(m);
  }
  g.position.copy(b.mesh.position);
  G.scene.add(g);
  (G.corpses ||= []).push({ mesh: g, t: -16 }); // lingers, then sinks
}

// ---------------------------------------------------------------- Helpers

export function findEnemy(unit, range) {
  let best = null, bestD = range;
  for (const u of G.units) {
    if (u.owner === unit.owner || !u.alive) continue;
    const d = dist2D(unit.x, unit.z, u.x, u.z);
    if (d < bestD) { bestD = d; best = u; }
  }
  if (!best) {
    for (const b of G.buildings) {
      if (b.owner === unit.owner || !b.alive) continue;
      const d = distToRect(unit.x, unit.z, b);
      if (d < bestD) { bestD = d; best = b; }
    }
  }
  return best;
}

export function findEnemyNear(owner, x, z, range) {
  let best = null, bestD = range;
  for (const u of G.units) {
    if (u.owner === owner || !u.alive) continue;
    const d = dist2D(x, z, u.x, u.z);
    if (d < bestD) { bestD = d; best = u; }
  }
  return best;
}

export function nearestDropoff(owner, x, z) {
  let best = null, bestD = Infinity;
  for (const b of G.buildings) {
    if (b.owner !== owner || !b.alive || !b.complete || !b.cfg.dropoff) continue;
    const d = distToRect(x, z, b);
    if (d < bestD) { bestD = d; best = b; }
  }
  return best;
}

export function findNearestNode(res, x, z, owner, maxR = 26) {
  let best = null, bestD = maxR;
  for (const n of G.resources) {
    if (n.res !== res || n.amount <= 0) continue;
    if (owner === 0 && !n.revealed) continue; // player villagers only know explored nodes
    const d = dist2D(x, z, n.x, n.z);
    if (d < bestD) { bestD = d; best = n; }
  }
  if (res === 'food') {
    for (const b of G.buildings) {
      if (b.owner !== owner || !b.alive || !b.complete || !b.cfg.farm || b.worker) continue;
      const d = dist2D(x, z, b.x, b.z);
      if (d < bestD) { bestD = d; best = b; }
    }
  }
  return best;
}

// Placement validity. Player placements additionally require explored ground.
export function canPlace(type, gx, gz, owner, ignoreVis = false) {
  const cfg = BUILDINGS[type];
  for (let dz = 0; dz < cfg.size; dz++) for (let dx = 0; dx < cfg.size; dx++) {
    const x = gx + dx, z = gz + dz;
    if (!inMap(x, z) || G.grid[gi(x, z)]) return false;
    if (owner === 0 && !ignoreVis && G.vis[gi(x, z)] === 0) return false;
    // Farms can't stack on farms.
    if (cfg.walkable) {
      for (const b of G.buildings) {
        if (!b.alive || !b.cfg.walkable) continue;
        if (x >= b.gx && x < b.gx + b.cfg.size && z >= b.gz && z < b.gz + b.cfg.size) return false;
      }
    }
  }
  return true;
}

export function placeBuilding(type, owner, gx, gz, opts = {}) {
  const p = G.players[owner];
  const cfg = BUILDINGS[type];
  if (p.age < (cfg.age || 1)) return null;
  if (!canPlace(type, gx, gz, owner, opts.free)) return null;
  if (!opts.free) {
    if (!canAfford(p, cfg.cost)) { if (owner === 0) msg('Not enough resources.'); return null; }
    pay(p, cfg.cost);
  }
  return new Building(type, owner, gx, gz, opts);
}

export function startAdvance(player) {
  const p = G.players[player];
  if (p.age >= 4 || p.advancing) return false;
  const next = AGES[p.age + 1];
  if (!canAfford(p, next.cost)) { if (player === 0) msg('Not enough resources.'); return false; }
  pay(p, next.cost);
  p.advancing = { to: p.age + 1, t: 0, time: next.time };
  if (player === 0) msg(`Advancing to the ${next.name}…`);
  return true;
}

export function updateAdvance(p, dt) {
  if (!p.advancing) return;
  p.advancing.t += dt;
  if (p.advancing.t >= p.advancing.time) {
    p.age = p.advancing.to;
    p.advancing = null;
    msg(p.id === 0 ? `🏛️ You have advanced to the ${AGES[p.age].name}!`
      : `⚠️ The enemy has reached the ${AGES[p.age].name}!`);
  }
}

// ---------------------------------------------------------------- Projectiles

export function spawnProjectile(x, y, z, target, dmg, owner) {
  const mesh = makeArrow();
  mesh.position.set(x, y, z);
  G.scene.add(mesh);
  G.projectiles.push({ x, y, z, target, dmg, owner, mesh, speed: 24 });
}

export function updateProjectiles(dt) {
  for (let i = G.projectiles.length - 1; i >= 0; i--) {
    const pr = G.projectiles[i];
    const t = pr.target;
    if (!t || !t.alive) { G.scene.remove(pr.mesh); G.projectiles.splice(i, 1); continue; }
    const ty = terrainH(t.x, t.z) + (t.kind === 'building' ? t.cfg.height * 0.4 : 1.0);
    const dx = t.x - pr.x, dy = ty - pr.y, dz = t.z - pr.z;
    const d = Math.hypot(dx, dy, dz);
    const step = pr.speed * dt;
    if (d <= step) {
      t.damage(pr.dmg, null);
      G.scene.remove(pr.mesh);
      G.projectiles.splice(i, 1);
      continue;
    }
    pr.x += dx / d * step; pr.y += dy / d * step; pr.z += dz / d * step;
    pr.mesh.position.set(pr.x, pr.y, pr.z);
    pr.mesh.lookAt(t.x, ty, t.z);
  }
}

// Gentle unit separation so crowds don't stack.
export function applySeparation() {
  const us = G.units;
  for (let i = 0; i < us.length; i++) {
    const a = us[i];
    for (let j = i + 1; j < us.length; j++) {
      const b = us[j];
      const dx = b.x - a.x, dz = b.z - a.z;
      const min = a.cfg.radius + b.cfg.radius + 0.06;
      const d = Math.hypot(dx, dz);
      if (d > 0.0001 && d < min) {
        const push = (min - d) * 0.32;
        const nx = dx / d, nz = dz / d;
        a.x -= nx * push; a.z -= nz * push;
        b.x += nx * push; b.z += nz * push;
      } else if (d <= 0.0001) {
        a.x += (Math.random() - 0.5) * 0.1;
        b.z += (Math.random() - 0.5) * 0.1;
      }
    }
  }
}

export function updateCorpses(dt) {
  if (!G.corpses) return;
  for (let i = G.corpses.length - 1; i >= 0; i--) {
    const c = G.corpses[i];
    c.t += dt;
    if (c.t > 0) {
      c.mesh.position.y -= dt * 0.5;
      c.mesh.rotation.z = Math.min(0.6, (c.mesh.rotation.z || 0) + dt * 0.8);
      if (c.t > 2.2) { G.scene.remove(c.mesh); G.corpses.splice(i, 1); }
    }
  }
}
