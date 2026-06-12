// All gameplay data: ages, units, buildings, resources.

export const AGES = [
  null,
  { name: 'Dark Age' },
  { name: 'Feudal Age',   cost: { food: 500 },            time: 25 },
  { name: 'Castle Age',   cost: { food: 800, gold: 200 }, time: 35 },
  { name: 'Imperial Age', cost: { food: 1000, gold: 800 }, time: 45 },
];

export const UNITS = {
  villager: {
    name: 'Villager', cost: { food: 50 }, time: 8,
    hp: 40, atk: 3, range: 0.5, cooldown: 1.4, speed: 3.4, los: 9, radius: 0.42,
    age: 1, gatherRate: 0.55, carry: 10,
    desc: 'Gathers resources and constructs buildings.',
  },
  swordsman: {
    name: 'Swordsman', cost: { food: 60, gold: 20 }, time: 9,
    hp: 55, atk: 7, range: 0.55, cooldown: 1.3, speed: 3.0, los: 8, radius: 0.46,
    age: 1, perAge: { hp: 20, atk: 3 },
    desc: 'Sturdy melee infantry.',
  },
  archer: {
    name: 'Archer', cost: { wood: 30, gold: 45 }, time: 9,
    hp: 32, atk: 5, range: 9, cooldown: 1.6, speed: 3.2, los: 11, radius: 0.42,
    age: 2, perAge: { hp: 8, atk: 2 }, projectile: true,
    desc: 'Ranged attacker. Fragile up close.',
  },
  knight: {
    name: 'Knight', cost: { food: 70, gold: 75 }, time: 12,
    hp: 115, atk: 11, range: 0.7, cooldown: 1.5, speed: 4.6, los: 9, radius: 0.55,
    age: 3, perAge: { hp: 25, atk: 3 },
    desc: 'Fast, heavy cavalry.',
  },
};

export const BUILDINGS = {
  towncenter: {
    name: 'Town Center', size: 4, hp: 2400, cost: { wood: 400 }, time: 60,
    trains: ['villager'], pop: 10, dropoff: true,
    atk: 6, range: 10, cooldown: 1.6, los: 13, age: 1, height: 7,
    desc: 'Trains villagers, advances ages. Lose it and you lose the game.',
  },
  house: {
    name: 'House', size: 2, hp: 550, cost: { wood: 50 }, time: 14, pop: 5, age: 1, height: 3.4,
    desc: 'Supports 5 population.',
  },
  farm: {
    name: 'Farm', size: 3, hp: 480, cost: { wood: 60 }, time: 10, age: 1, height: 0.5,
    farm: true, walkable: true,
    desc: 'Renewable food for one villager.',
  },
  barracks: {
    name: 'Barracks', size: 3, hp: 1200, cost: { wood: 150 }, time: 22,
    trains: ['swordsman'], age: 1, height: 4.6,
    desc: 'Trains Swordsmen.',
  },
  archery: {
    name: 'Archery Range', size: 3, hp: 1100, cost: { wood: 150 }, time: 22,
    trains: ['archer'], age: 2, height: 4.4,
    desc: 'Trains Archers. (Feudal Age)',
  },
  stable: {
    name: 'Stable', size: 3, hp: 1150, cost: { wood: 150 }, time: 22,
    trains: ['knight'], age: 3, height: 4.6,
    desc: 'Trains Knights. (Castle Age)',
  },
  tower: {
    name: 'Watch Tower', size: 2, hp: 850, cost: { wood: 80, gold: 60 }, time: 20,
    atk: 7, range: 11, cooldown: 1.8, los: 13, age: 2, height: 8,
    desc: 'Defensive tower. (Feudal Age)',
  },
  wall: {
    name: 'Palisade Wall', size: 1, hp: 700, cost: { wood: 12 }, time: 5, age: 1, height: 2.6,
    desc: 'Cheap defensive barrier.',
  },
};

export const RESOURCES = {
  tree:  { name: 'Tree',       res: 'wood', amount: 150 },
  gold:  { name: 'Gold Mine',  res: 'gold', amount: 800 },
  berry: { name: 'Berry Bush', res: 'food', amount: 250 },
};

export const BUILD_MENU = ['house', 'farm', 'barracks', 'archery', 'stable', 'tower', 'wall'];

export function costStr(cost) {
  const parts = [];
  if (cost.wood) parts.push(`${cost.wood}W`);
  if (cost.food) parts.push(`${cost.food}F`);
  if (cost.gold) parts.push(`${cost.gold}G`);
  return parts.join(' ');
}
