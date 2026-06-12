// Low-poly mesh factories. Everything flat-shaded, palette-driven, team-colored.
import * as THREE from 'three';

const mats = new Map();
export function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!mats.has(key)) {
    mats.set(key, new THREE.MeshStandardMaterial({
      color, flatShading: true, roughness: 0.85, metalness: 0.02, ...opts,
    }));
  }
  return mats.get(key);
}

const P = {
  skin: 0xd9a06b, skinD: 0xc08a55,
  wood: 0x8a5a2b, woodD: 0x6e4520, woodL: 0xa97b45,
  straw: 0xcaa64f, stone: 0x9b958a, stoneD: 0x7d776c,
  leaf: 0x4e8a3a, leafD: 0x3c6e2c, leafL: 0x66a04b,
  trunk: 0x6b4a2a, goldOre: 0xe8b23a, berryR: 0xc23b4a,
  iron: 0xb9c0c7, dirt: 0x7a6748, cloth: 0xe8e2d4,
};

function box(w, h, d, color, x = 0, y = 0, z = 0, opts) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, opts));
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function cone(r, h, seg, color, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, seg), mat(color));
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function cyl(rt, rb, h, seg, color, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat(color));
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function sphere(r, color, x = 0, y = 0, z = 0, seg = 6) {
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), mat(color));
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
// Low-poly pitched roof (triangular prism).
function roof(w, h, d, color, x = 0, y = 0, z = 0) {
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2, 0); shape.lineTo(w / 2, 0); shape.lineTo(0, h); shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false });
  geo.translate(0, 0, -d / 2);
  const m = new THREE.Mesh(geo, mat(color));
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

// ---------- Units ----------

export function makeUnitMesh(type, teamColor) {
  const g = new THREE.Group();
  const body = new THREE.Group();   // animated part (bobbing)
  body.name = 'body';
  g.add(body);

  if (type === 'villager') {
    body.add(box(0.55, 0.7, 0.4, teamColor, 0, 0.75));           // tunic
    body.add(box(0.5, 0.35, 0.36, 0x8a7a5a, 0, 0.28));           // legs
    body.add(sphere(0.26, P.skin, 0, 1.32));                     // head
    body.add(cone(0.3, 0.22, 6, P.straw, 0, 1.56));              // straw hat
    const tool = box(0.08, 0.6, 0.08, P.wood, 0.4, 0.9);          // axe handle
    tool.add(box(0.2, 0.14, 0.05, P.iron, 0, 0.28, 0));
    tool.rotation.z = -0.5; tool.name = 'tool';
    body.add(tool);
  } else if (type === 'swordsman') {
    body.add(box(0.62, 0.75, 0.46, teamColor, 0, 0.78));
    body.add(box(0.56, 0.36, 0.4, 0x55504a, 0, 0.28));
    body.add(sphere(0.27, P.skin, 0, 1.38));
    body.add(cyl(0.3, 0.32, 0.22, 6, P.iron, 0, 1.5));            // helmet
    const sword = box(0.07, 0.85, 0.07, P.iron, 0.44, 1.0);
    sword.add(box(0.22, 0.07, 0.1, P.woodD, 0, -0.32, 0));
    sword.rotation.z = -0.35; sword.name = 'tool';
    body.add(sword);
    const shield = box(0.1, 0.55, 0.42, teamColor, -0.42, 0.85);
    shield.add(box(0.04, 0.4, 0.3, P.iron, -0.06, 0, 0));
    body.add(shield);
  } else if (type === 'archer') {
    body.add(box(0.55, 0.72, 0.4, teamColor, 0, 0.76));
    body.add(box(0.5, 0.34, 0.36, 0x4a5a3a, 0, 0.27));
    body.add(sphere(0.25, P.skin, 0, 1.32));
    body.add(cone(0.26, 0.3, 5, 0x3f5a35, 0, 1.6));               // hood-cap
    const bow = new THREE.Mesh(
      new THREE.TorusGeometry(0.42, 0.04, 5, 10, Math.PI),
      mat(P.woodD)
    );
    bow.position.set(0.42, 0.95, 0); bow.rotation.z = Math.PI / 2; bow.name = 'tool';
    bow.castShadow = true;
    body.add(bow);
    body.add(box(0.14, 0.5, 0.14, P.wood, -0.18, 1.0, -0.28));    // quiver
  } else if (type === 'knight') {
    // horse
    body.add(box(0.5, 0.55, 1.35, 0x6e4a2e, 0, 0.78));            // torso
    body.add(box(0.3, 0.42, 0.42, 0x6e4a2e, 0, 1.1, 0.75));       // neck
    body.add(box(0.24, 0.26, 0.5, 0x5d3d24, 0, 1.32, 1.0));       // head
    for (const [lx, lz] of [[-0.17, 0.45], [0.17, 0.45], [-0.17, -0.45], [0.17, -0.45]])
      body.add(box(0.14, 0.55, 0.16, 0x5d3d24, lx, 0.28, lz));
    body.add(box(0.5, 0.1, 0.9, teamColor, 0, 1.08, -0.05));      // caparison
    // rider
    body.add(box(0.42, 0.55, 0.34, teamColor, 0, 1.5, -0.1));
    body.add(sphere(0.22, P.skin, 0, 1.95, -0.1));
    body.add(cyl(0.24, 0.26, 0.2, 6, P.iron, 0, 2.07, -0.1));
    const lance = box(0.06, 1.5, 0.06, P.woodL, 0.34, 1.6, 0.15);
    lance.rotation.x = 1.15; lance.name = 'tool';
    body.add(lance);
  }
  g.traverse(o => { o.castShadow = true; });
  return g;
}

// ---------- Buildings ----------

export function makeBuildingMesh(type, teamColor, size, TILE) {
  const g = new THREE.Group();
  const s = size * TILE;          // footprint in world units

  if (type === 'towncenter') {
    g.add(box(s * 0.92, 2.4, s * 0.92, P.stone, 0, 1.2));
    g.add(box(s * 0.7, 1.8, s * 0.7, 0xcfc6b4, 0, 3.2));
    g.add(roof(s * 0.86, 2.4, s * 0.86, P.wood, 0, 4.1));
    for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]])
      g.add(box(0.7, 3.4, 0.7, P.woodD, cx * s * 0.38, 1.7, cz * s * 0.38));
    const pole = cyl(0.07, 0.07, 3.4, 5, P.woodD, 0, 7.6);
    pole.add(box(1.3, 0.8, 0.06, teamColor, 0.68, 1.25, 0));
    g.add(pole);
  } else if (type === 'house') {
    g.add(box(s * 0.85, 1.7, s * 0.8, 0xcfc6b4, 0, 0.85));
    g.add(roof(s * 0.98, 1.4, s * 0.92, P.wood, 0, 1.7));
    g.add(box(0.5, 0.9, 0.08, P.woodD, 0, 0.45, s * 0.4));        // door
    g.add(box(0.34, 0.9, 0.34, P.stone, s * 0.28, 2.6, -s * 0.2)); // chimney
  } else if (type === 'farm') {
    g.add(box(s * 0.96, 0.12, s * 0.96, P.dirt, 0, 0.06));
    for (let i = 0; i < 4; i++)
      g.add(box(s * 0.85, 0.18, 0.45, 0xb5953f, 0, 0.18, (i - 1.5) * s * 0.22)); // crop rows
    for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]])
      g.add(box(0.16, 0.7, 0.16, P.woodD, cx * s * 0.46, 0.35, cz * s * 0.46));
  } else if (type === 'barracks') {
    g.add(box(s * 0.9, 2.2, s * 0.82, P.woodD, 0, 1.1));
    g.add(roof(s * 0.98, 1.5, s * 0.92, 0x8c2f25, 0, 2.2));
    g.add(box(1.1, 1.4, 0.1, 0x4a3520, 0, 0.7, s * 0.41));
    const banner = cyl(0.06, 0.06, 2.2, 5, P.woodD, s * 0.34, 3.6, s * 0.3);
    banner.add(box(0.8, 0.55, 0.05, teamColor, 0.4, 0.8, 0));
    g.add(banner);
    g.add(box(0.1, 1.1, 0.1, P.iron, -s * 0.3, 0.55, s * 0.46));  // spear by door
  } else if (type === 'archery') {
    g.add(box(s * 0.88, 2.0, s * 0.7, 0xb8a888, 0, 1.0, -s * 0.1));
    g.add(roof(s * 0.96, 1.3, s * 0.8, P.wood, 0, 2.0, -s * 0.1));
    const target = cyl(0.55, 0.55, 0.12, 10, P.cloth, s * 0.28, 1.0, s * 0.4);
    target.rotation.x = Math.PI / 2;
    target.add(cyl(0.3, 0.3, 0.14, 10, P.berryR));
    g.add(target);
    g.add(box(0.12, 1.5, 0.12, P.woodD, s * 0.28, 0.5, s * 0.4));
  } else if (type === 'stable') {
    g.add(box(s * 0.9, 2.0, s * 0.75, 0x9b7a4a, 0, 1.0, -s * 0.08));
    g.add(roof(s * 0.98, 1.4, s * 0.85, P.woodD, 0, 2.0, -s * 0.08));
    for (let i = 0; i < 4; i++)                                    // fence
      g.add(box(0.12, 0.8, 0.12, P.woodL, (i - 1.5) * s * 0.22, 0.4, s * 0.42));
    g.add(box(s * 0.7, 0.1, 0.12, P.woodL, 0, 0.7, s * 0.42));
  } else if (type === 'tower') {
    g.add(cyl(s * 0.32, s * 0.42, 6.4, 8, P.stone, 0, 3.2));
    g.add(cyl(s * 0.46, s * 0.46, 0.9, 8, P.stoneD, 0, 7.0));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      g.add(box(0.34, 0.5, 0.34, P.stoneD, Math.cos(a) * s * 0.4, 7.7, Math.sin(a) * s * 0.4));
    }
    const pole = cyl(0.05, 0.05, 1.6, 5, P.woodD, 0, 8.6);
    pole.add(box(0.7, 0.45, 0.05, teamColor, 0.35, 0.6, 0));
    g.add(pole);
  } else if (type === 'wall') {
    for (let i = 0; i < 3; i++)
      g.add(cyl(0.22, 0.26, 2.4 + (i % 2) * 0.35, 6, P.woodD, (i - 1) * 0.6, 1.2 + (i % 2) * 0.17));
    g.add(box(1.9, 0.16, 0.16, P.wood, 0, 1.5));
    g.add(box(1.9, 0.16, 0.16, P.wood, 0, 0.7));
  }
  g.traverse(o => { o.castShadow = true; o.receiveShadow = true; });
  return g;
}

// ---------- Resource nodes & decoration ----------

export function makeTree(variant) {
  const g = new THREE.Group();
  if (variant === 0) { // pine
    g.add(cyl(0.14, 0.2, 1.0, 5, P.trunk, 0, 0.5));
    g.add(cone(1.0, 1.6, 6, P.leafD, 0, 1.7));
    g.add(cone(0.78, 1.4, 6, P.leaf, 0, 2.7));
    g.add(cone(0.52, 1.2, 6, P.leafL, 0, 3.6));
  } else { // oak
    g.add(cyl(0.16, 0.24, 1.4, 5, P.trunk, 0, 0.7));
    g.add(sphere(1.0, P.leaf, 0, 2.2));
    g.add(sphere(0.7, P.leafL, 0.55, 2.7, 0.2));
    g.add(sphere(0.6, P.leafD, -0.5, 2.5, -0.3));
  }
  const s = 0.85 + Math.random() * 0.4;
  g.scale.setScalar(s);
  g.rotation.y = Math.random() * Math.PI * 2;
  g.traverse(o => { o.castShadow = true; o.receiveShadow = true; });
  return g;
}

export function makeGoldMine() {
  const g = new THREE.Group();
  for (let i = 0; i < 5; i++) {
    const r = 0.35 + Math.random() * 0.4;
    const rock = sphere(r, i < 3 ? P.goldOre : P.stoneD,
      (Math.random() - 0.5) * 1.2, r * 0.55, (Math.random() - 0.5) * 1.2);
    rock.rotation.set(Math.random(), Math.random(), Math.random());
    g.add(rock);
  }
  return g;
}

export function makeBerryBush() {
  const g = new THREE.Group();
  g.add(sphere(0.65, P.leafD, 0, 0.45));
  g.add(sphere(0.45, P.leaf, 0.35, 0.6, 0.2));
  for (let i = 0; i < 7; i++) {
    const a = Math.random() * Math.PI * 2, r = 0.45 + Math.random() * 0.25;
    g.add(sphere(0.09, P.berryR, Math.cos(a) * r, 0.5 + Math.random() * 0.4, Math.sin(a) * r));
  }
  return g;
}

export function makeRock() {
  const g = new THREE.Group();
  const r = 0.25 + Math.random() * 0.35;
  const rock = sphere(r, P.stone, 0, r * 0.5, 0);
  rock.rotation.set(Math.random(), Math.random(), Math.random());
  g.add(rock);
  return g;
}

export function makeArrow() {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.7, 4), mat(0x5a4326));
  m.rotation.x = Math.PI / 2; // align along z, we orient via lookAt on a parent
  const g = new THREE.Group();
  g.add(m);
  return g;
}

// Selection ring (green for own units).
export function makeSelectionRing(radius) {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(radius * 0.95, radius * 1.25, 24),
    new THREE.MeshBasicMaterial({ color: 0x6fdc6f, transparent: true, opacity: 0.9, depthWrite: false })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.06;
  return ring;
}

// Health bar: green over red, billboarded by main loop.
export function makeHealthBar(width = 1.1) {
  const g = new THREE.Group();
  const bg = new THREE.Mesh(new THREE.PlaneGeometry(width, 0.14),
    new THREE.MeshBasicMaterial({ color: 0x7a1f1f, depthWrite: false }));
  const fg = new THREE.Mesh(new THREE.PlaneGeometry(width, 0.14),
    new THREE.MeshBasicMaterial({ color: 0x3ddc3d, depthWrite: false }));
  fg.position.z = 0.01;
  fg.name = 'fill';
  g.add(bg, fg);
  g.visible = false;
  g.renderOrder = 5;
  return g;
}

export function setHealthBar(bar, frac, width = 1.1) {
  const fg = bar.getObjectByName('fill');
  fg.scale.x = Math.max(0.001, frac);
  fg.position.x = -width * (1 - frac) / 2;
}
