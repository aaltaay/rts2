// HUD: resource bar, age + advance, selection panel with actions,
// minimap (terrain + fog + camera frustum + click-to-jump), message feed, endgame.
import * as THREE from 'three';
import { G, MAP, TILE, WORLD, gi, popUsed, popCap, canAfford, w2g } from './globals.js';
import { UNITS, BUILDINGS, AGES, BUILD_MENU, costStr } from './config.js';
import { startPlacing } from './input.js';
import { jumpCamera } from './input.js';
import { startAdvance } from './entities.js';
import { fogLoCanvas } from './fog.js';
import { terrainH } from './terrain.js';

const $ = (id) => document.getElementById(id);
let mini, miniCtx, miniBase;
const MINI = 188;

export function initUI() {
  mini = $('minimap');
  miniCtx = mini.getContext('2d');
  bakeMinimapBase();

  mini.addEventListener('pointerdown', e => miniJump(e));
  mini.addEventListener('pointermove', e => { if (e.buttons & 1) miniJump(e); });

  $('btn-help').onclick = () => $('help').classList.toggle('hidden');
  $('help').onclick = () => $('help').classList.add('hidden');

  renderSelectionPanel();
}

function miniJump(e) {
  const r = mini.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width * WORLD - WORLD / 2;
  const z = (e.clientY - r.top) / r.height * WORLD - WORLD / 2;
  jumpCamera(x, z);
}

function bakeMinimapBase() {
  miniBase = document.createElement('canvas');
  miniBase.width = MINI; miniBase.height = MINI;
  const c = miniBase.getContext('2d');
  c.fillStyle = '#3f6e30';
  c.fillRect(0, 0, MINI, MINI);
  // Subtle terrain mottling.
  for (let i = 0; i < 700; i++) {
    const x = Math.random() * MINI, y = Math.random() * MINI;
    c.fillStyle = Math.random() > 0.5 ? 'rgba(90,140,60,0.35)' : 'rgba(50,90,40,0.35)';
    c.fillRect(x, y, 3, 3);
  }
}

const w2m = (wx) => (wx + WORLD / 2) / WORLD * MINI;

export function drawMinimap() {
  const c = miniCtx;
  c.drawImage(miniBase, 0, 0);

  // Resources (explored only).
  for (const n of G.resources) {
    if (!n.revealed) continue;
    c.fillStyle = n.type === 'tree' ? '#1e4d1a' : n.type === 'gold' ? '#e0b03a' : '#b03a4a';
    c.fillRect(w2m(n.x) - 1, w2m(n.z) - 1, 2.4, 2.4);
  }
  // Buildings.
  for (const b of G.buildings) {
    if (!b.alive || (b.owner === 1 && !b.revealed)) continue;
    c.fillStyle = G.players[b.owner].colorCss;
    const s = Math.max(3, b.cfg.size * 1.6);
    c.fillRect(w2m(b.x) - s / 2, w2m(b.z) - s / 2, s, s);
  }
  // Units (enemy only when visible).
  for (const u of G.units) {
    if (!u.alive || (u.owner === 1 && !u.mesh.visible)) continue;
    c.fillStyle = G.players[u.owner].colorCss;
    c.fillRect(w2m(u.x) - 1, w2m(u.z) - 1, 2.2, 2.2);
  }
  // Fog overlay.
  const fog = fogLoCanvas();
  if (fog) {
    c.save();
    c.globalAlpha = 0.78;
    c.imageSmoothingEnabled = false;
    c.drawImage(fog, 0, 0, MINI, MINI);
    c.restore();
  }
  // Attack ping.
  if (G.alerts.ping && G.time - G.alerts.ping.t < 5) {
    const p = G.alerts.ping;
    const phase = (G.time - p.t) % 1;
    c.strokeStyle = `rgba(255,60,40,${1 - phase})`;
    c.lineWidth = 2;
    c.beginPath();
    c.arc(w2m(p.x), w2m(p.z), 4 + phase * 9, 0, Math.PI * 2);
    c.stroke();
  }
  // Camera frustum footprint (project screen corners onto ground plane).
  c.strokeStyle = 'rgba(255,255,255,0.85)';
  c.lineWidth = 1.2;
  c.beginPath();
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const rc = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const pt = new THREE.Vector3();
  corners.forEach(([nx, ny], i) => {
    rc.setFromCamera(new THREE.Vector2(nx, ny), G.camera);
    if (rc.ray.intersectPlane(plane, pt)) {
      const mx = w2m(pt.x), my = w2m(pt.z);
      i === 0 ? c.moveTo(mx, my) : c.lineTo(mx, my);
    }
  });
  c.closePath();
  c.stroke();
}

// ---------------------------------------------------------------- top bar

export function updateTopBar() {
  const p = G.players[0];
  setText('r-wood', Math.floor(p.wood));
  setText('r-food', Math.floor(p.food));
  setText('r-gold', Math.floor(p.gold));
  setText('r-pop', `${popUsed(0)}/${popCap(0)}`);
  const ageEl = $('r-age');
  if (p.advancing) {
    const pct = Math.floor(p.advancing.t / p.advancing.time * 100);
    ageEl.textContent = `→ ${AGES[p.advancing.to].name} ${pct}%`;
  } else {
    ageEl.textContent = AGES[p.age].name;
  }
}

const textCache = {};
function setText(id, v) {
  if (textCache[id] !== v) { textCache[id] = v; $(id).textContent = v; }
}

// ---------------------------------------------------------------- messages

let lastMsgFlush = 0;
export function pumpMessages() {
  if (!G.msgQueue?.length || G.time - lastMsgFlush < 0.15) return;
  lastMsgFlush = G.time;
  const feed = $('messages');
  while (G.msgQueue.length) {
    const div = document.createElement('div');
    div.className = 'msg';
    div.textContent = G.msgQueue.shift();
    feed.appendChild(div);
    setTimeout(() => div.classList.add('fade'), 5200);
    setTimeout(() => div.remove(), 6000);
    while (feed.children.length > 5) feed.firstChild.remove();
  }
}

// ---------------------------------------------------------------- selection panel

export function renderSelectionPanel() {
  const panel = $('selpanel');
  const actions = $('actions');
  panel.innerHTML = '';
  actions.innerHTML = '';
  const sel = G.sel;

  if (!sel.length) {
    panel.innerHTML = `<div class="hint">Left-click / drag: select &nbsp;·&nbsp; Right-click: move / gather / attack</div>`;
    return;
  }

  const first = sel[0];
  if (sel.length === 1) {
    const cfg = first.cfg;
    const hp = `${Math.ceil(first.hp)}/${first.maxHp}`;
    let extra = '';
    if (first.kind === 'unit' && first.carry) extra = `Carrying ${Math.floor(first.carry.amt)} ${first.carry.res}`;
    if (first.kind === 'building' && !first.complete) extra = `Building… ${Math.floor(first.progress * 100)}%`;
    if (first.kind === 'building' && first.queue.length) {
      const job = first.queue[0];
      extra = `Training ${UNITS[job.type].name} ${Math.floor(job.t / UNITS[job.type].time * 100)}% (queue ${first.queue.length})`;
    }
    panel.innerHTML = `
      <div class="sel-name">${cfg.name}</div>
      <div class="sel-hp">♥ ${hp}</div>
      <div class="sel-extra">${extra || cfg.desc || ''}</div>`;
  } else {
    const counts = {};
    for (const s of sel) counts[s.cfg.name] = (counts[s.cfg.name] || 0) + 1;
    panel.innerHTML = `<div class="sel-name">${sel.length} selected</div>
      <div class="sel-extra">${Object.entries(counts).map(([n, c]) => `${c}× ${n}`).join(' · ')}</div>`;
  }

  const p = G.players[0];

  // Villager build menu.
  if (sel.some(s => s.kind === 'unit' && s.type === 'villager')) {
    for (const bt of BUILD_MENU) {
      const cfg = BUILDINGS[bt];
      const locked = p.age < (cfg.age || 1);
      const btn = actionBtn(`${cfg.name}`, costStr(cfg.cost), locked ? `Requires ${AGES[cfg.age].name}` : cfg.desc);
      btn.disabled = locked || !canAfford(p, cfg.cost);
      btn.onclick = () => startPlacing(bt);
      actions.appendChild(btn);
    }
  }

  // Building actions: train + advance.
  if (sel.length === 1 && first.kind === 'building' && first.complete) {
    for (const ut of (first.cfg.trains || [])) {
      const u = UNITS[ut];
      const locked = p.age < u.age;
      const btn = actionBtn(`Train ${u.name}`, costStr(u.cost), locked ? `Requires ${AGES[u.age].name}` : u.desc);
      btn.disabled = locked || !canAfford(p, u.cost);
      btn.onclick = () => { first.train(ut); renderSelectionPanel(); };
      actions.appendChild(btn);
    }
    if (first.type === 'towncenter' && p.age < 4 && !p.advancing) {
      const next = AGES[p.age + 1];
      const btn = actionBtn(`⬆ ${next.name}`, costStr(next.cost), `Unlocks new buildings & stronger units.`);
      btn.disabled = !canAfford(p, next.cost);
      btn.classList.add('age-btn');
      btn.onclick = () => { startAdvance(0); renderSelectionPanel(); };
      actions.appendChild(btn);
    }
  }
}

function actionBtn(label, cost, tip) {
  const b = document.createElement('button');
  b.className = 'action';
  b.innerHTML = `<span>${label}</span><span class="cost">${cost}</span>`;
  b.title = tip || '';
  return b;
}

// Refresh affordability states a few times a second without rebuilding DOM.
let refreshT = 0;
export function refreshPanel(dt) {
  refreshT -= dt;
  if (refreshT > 0) return;
  refreshT = 0.5;
  renderSelectionPanel();
}

// ---------------------------------------------------------------- endgame

export function showEnd(victory) {
  const el = $('endscreen');
  el.classList.remove('hidden');
  $('end-title').textContent = victory ? '⚔️ VICTORY!' : '💀 DEFEAT';
  $('end-sub').textContent = victory
    ? 'The enemy Town Center has fallen. Your empire reigns supreme.'
    : 'Your Town Center lies in ruins.';
  $('btn-restart').onclick = () => location.reload();
}
