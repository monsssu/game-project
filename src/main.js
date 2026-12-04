import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { STAGES } from './stages.js';
import * as TEX from './textures.js';
import { Sfx } from './audio.js';
import { getScores, addScore } from './leaderboard.js';

// ───────────────────────── constants ─────────────────────────
const CS = 3;                // size of one map cell in world units
const EYE = 1.6;             // player eye height
const PR = 0.35;             // player radius
const ER = 0.4;              // enemy radius
const PILLAR_R = 0.95;
const MAX_LIVES = 3;
const ASSET = './KayKit-Character-Pack-Skeletons-1.0-main/addons/kaykit_character_pack_skeletons/';
const CHAR_FILES = { minion: 'Skeleton_Minion', warrior: 'Skeleton_Warrior', rogue: 'Skeleton_Rogue', mage: 'Skeleton_Mage' };
const WEAPON_FILES = { axe: 'Skeleton_Axe', blade: 'Skeleton_Blade', staff: 'Skeleton_Staff', shield: 'Skeleton_Shield_Small_A' };
const TYPES = {
  minion:  { model: 'minion',  weapon: 'axe',   height: 1.85, chase: 2.9, wander: 1.2, sight: 10 },
  rogue:   { model: 'rogue',   weapon: 'blade', height: 1.9,  chase: 3.5, wander: 1.5, sight: 11 },
  warrior: { model: 'warrior', weapon: 'blade', shield: true, height: 2.1, chase: 2.6, wander: 1.1, sight: 12 },
  witch:   { model: 'mage',    weapon: 'staff', height: 2.0,  chase: 2.2, wander: 1.0, sight: 16, caster: true },
};
const DIRS4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const SOLID = new Set(['#', 'P', 'B']);

// ───────────────────────── renderer / scene ─────────────────────────
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);
const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.05, 90);
camera.rotation.order = 'YXZ';
scene.add(camera);

const hemi = new THREE.HemisphereLight(0x8899bb, 0x221811, 0.35);
scene.add(hemi);
const flashlight = new THREE.SpotLight(0xfff1d6, 45, 30, Math.PI / 6.5, 0.5, 1.2);
flashlight.position.set(0.15, -0.12, 0.1);
flashlight.target.position.set(0, -0.08, -1);
camera.add(flashlight, flashlight.target);
const fillLight = new THREE.PointLight(0xffd9a0, 1.5, 6, 2);
camera.add(fillLight);

const GLOW_TEX = TEX.glow();
const sfx = new Sfx();
const clock = new THREE.Clock();

// shared key + orb assets
const KEY_MAT = new THREE.MeshStandardMaterial({ color: 0xffc23a, metalness: 0.9, roughness: 0.3, emissive: 0x6a4000, emissiveIntensity: 0.8 });
const KEY_GEO = {
  ring: new THREE.TorusGeometry(0.15, 0.045, 8, 20),
  shaft: new THREE.CylinderGeometry(0.035, 0.035, 0.5, 8),
  tooth: new THREE.BoxGeometry(0.05, 0.12, 0.05),
};
const EYE_MAT = new THREE.MeshStandardMaterial({ color: 0xff2200, emissive: 0xff1100, emissiveIntensity: 4 });
const ORB_GEO = new THREE.SphereGeometry(0.18, 12, 10);
const ORB_MAT = new THREE.MeshBasicMaterial({ color: 0xd28cff });

// ───────────────────────── UI refs ─────────────────────────
const $ = (id) => document.getElementById(id);
const ui = {
  hud: $('hud'), stage: $('hud-stage'), keys: $('hud-keys'), lives: $('hud-lives'), time: $('hud-time'), score: $('hud-score'),
  minimap: $('minimap'), stamina: $('stamina-fill'), toast: $('toast'), warn: $('warn'),
  danger: $('danger'), hitflash: $('hitflash'),
};
const SCREENS = ['scr-title', 'scr-intro', 'scr-clear', 'scr-end', 'scr-board', 'scr-pause'];
function showScreen(id) {
  for (const s of SCREENS) $(s).classList.toggle('hidden', s !== id);
  if (id && document.pointerLockElement) document.exitPointerLock();
}

// ───────────────────────── asset loading ─────────────────────────
const MODELS = {};
const loader = new GLTFLoader();

function prepModel(key, gltf) {
  const root = gltf.scene;
  root.updateMatrixWorld(true);
  root.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
  const box = new THREE.Box3().setFromObject(root);
  const h = box.max.y - box.min.y;
  MODELS[key] = { scene: root, animations: gltf.animations, height: h > 0.5 ? h : 2.4 };
}

async function loadAssets() {
  const list = [
    ...Object.entries(CHAR_FILES).map(([k, f]) => [k, `${ASSET}Characters/gltf/${f}.glb`]),
    ...Object.entries(WEAPON_FILES).map(([k, f]) => [k, `${ASSET}Assets/gltf/${f}.gltf`]),
  ];
  let done = 0;
  await Promise.all(list.map(([k, url]) => loader.loadAsync(url).then((g) => {
    prepModel(k, g);
    done++;
    $('load-pct').textContent = Math.round((done / list.length) * 100) + '%';
  })));
}

function findNode(root, clean) {
  let found = null;
  root.traverse((o) => { if (!found && o.name.replace(/[^a-z0-9]/gi, '').toLowerCase() === clean) found = o; });
  return found;
}

// ───────────────────────── game state ─────────────────────────
const G = { state: 'loading', stage: 0, score: 0, lives: MAX_LIVES, hbT: 0, dripT: 4, rattleCd: 0, toastT: 0, showMap: true };
const player = { x: 0, z: 0, yaw: 0, pitch: 0, invuln: 0, stamina: 1, kx: 0, kz: 0, bob: 0, stepPhase: 0, shake: 0, flash: 0 };
let L = null; // current level
const keysDown = {};

// ───────────────────────── grid helpers ─────────────────────────
const toCell = (v) => Math.floor(v / CS + 0.5);
function cellAt(cx, cz) {
  if (!L || cz < 0 || cz >= L.H || cx < 0 || cx >= L.W) return '#';
  return L.grid[cz][cx];
}
function blocked(cx, cz, enemy) {
  const c = cellAt(cx, cz);
  return SOLID.has(c) || (enemy && c === 'D');
}
function circleHits(x, z, r, enemy) {
  const h = CS / 2;
  const x0 = toCell(x - r), x1 = toCell(x + r), z0 = toCell(z - r), z1 = toCell(z + r);
  for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) {
    if (!blocked(cx, cz, enemy)) continue;
    const ccx = cx * CS, ccz = cz * CS;
    if (cellAt(cx, cz) === 'P') {
      if (Math.hypot(x - ccx, z - ccz) < r + PILLAR_R) return true;
      continue;
    }
    const qx = Math.max(ccx - h, Math.min(x, ccx + h));
    const qz = Math.max(ccz - h, Math.min(z, ccz + h));
    if ((x - qx) ** 2 + (z - qz) ** 2 < r * r) return true;
  }
  return false;
}
function moveCircle(ent, dx, dz, r, enemy) {
  if (!circleHits(ent.x + dx, ent.z, r, enemy)) ent.x += dx;
  if (!circleHits(ent.x, ent.z + dz, r, enemy)) ent.z += dz;
}
function los(x0, z0, x1, z1) {
  const dx = x1 - x0, dz = z1 - z0, d = Math.hypot(dx, dz);
  const n = Math.ceil(d / (CS * 0.2));
  for (let i = 1; i < n; i++) {
    const t = i / n, px = x0 + dx * t, pz = z0 + dz * t;
    const cx = toCell(px), cz = toCell(pz), c = cellAt(cx, cz);
    if (c === '#' || c === 'D') return false;
    if (c === 'P' && Math.hypot(px - cx * CS, pz - cz * CS) < PILLAR_R) return false;
  }
  return true;
}
function losWide(x0, z0, x1, z1) {
  const dx = x1 - x0, dz = z1 - z0, d = Math.hypot(dx, dz) || 1;
  const ox = (-dz / d) * 0.38, oz = (dx / d) * 0.38;
  return los(x0 + ox, z0 + oz, x1 + ox, z1 + oz) && los(x0 - ox, z0 - oz, x1 - ox, z1 - oz);
}
function bfs(sx, sz, enemy) {
  const { W, H } = L;
  const dist = new Int16Array(W * H).fill(-1);
  const q = [sx + sz * W];
  dist[q[0]] = 0;
  for (let h = 0; h < q.length; h++) {
    const i = q[h], x = i % W, z = (i / W) | 0;
    for (const [ax, az] of DIRS4) {
      const nx = x + ax, nz = z + az;
      if (nx < 0 || nz < 0 || nx >= W || nz >= H) continue;
      const j = nx + nz * W;
      if (dist[j] !== -1 || blocked(nx, nz, enemy)) continue;
      dist[j] = dist[i] + 1;
      q.push(j);
    }
  }
  return dist;
}
function lerpAngle(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
const rnd = (a, b) => a + Math.random() * (b - a);

// farthest-point sampling: choose n spread-out items
function spreadPick(items, n, posFn) {
  if (!items.length) return [];
  const pool = items.slice();
  const out = [pool.splice((Math.random() * pool.length) | 0, 1)[0]];
  while (out.length < n && pool.length) {
    let best = -1, bestD = -1;
    for (let i = 0; i < pool.length; i++) {
      const p = posFn(pool[i]);
      let md = Infinity;
      for (const o of out) { const q = posFn(o); md = Math.min(md, Math.hypot(p.x - q.x, p.z - q.z)); }
      md *= rnd(0.8, 1.2);
      if (md > bestD) { bestD = md; best = i; }
    }
    out.push(pool.splice(best, 1)[0]);
  }
  return out;
}

// ───────────────────────── level building ─────────────────────────
function track(x) { L.disposables.push(x); return x; }

function disposeLevel() {
  if (!L) return;
  scene.remove(L.group);
  for (const e of [...L.enemies, ...L.decor]) e.mixer.stopAllAction();
  for (const d of L.disposables) d.dispose();
  L = null;
}

function buildLevel(idx) {
  disposeLevel();
  const S = STAGES[idx];
  const W = Math.max(...S.map.map((r) => r.length)), H = S.map.length;
  const grid = S.map.map((r) => r.padEnd(W, '#').split(''));
  L = {
    S, W, H, grid, group: new THREE.Group(), disposables: [], enemies: [], decor: [], keys: [], orbs: [],
    lights: [], floaters: [], flow: null, flowCell: -1, flowT: 0, explored: new Uint8Array(W * H),
    keysGot: 0, time: 0, door: null, start: null, spawns: [],
  };
  scene.add(L.group);
  for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) {
    const c = grid[z][x];
    if (c === 'S') { L.start = { x, z }; grid[z][x] = '.'; }
    else if (c === 'D') L.doorCell = { x, z };
    else if ('mrwWzC'.includes(c)) { L.spawns.push({ c, x, z }); grid[z][x] = '.'; }
  }
  scene.fog = new THREE.FogExp2(S.fog, S.fogDensity);
  scene.background = new THREE.Color(S.fog);

  L.reach = bfs(L.start.x, L.start.z, false);
  if (S.theme === 'cave') buildCave(S);
  else if (S.theme === 'castle') buildCastle(S);
  else buildBallroom(S);
  buildDoor(S);
  spawnEnemies(S, idx);
  placeKeys(S);

  // player start, facing the most open direction
  player.x = L.start.x * CS; player.z = L.start.z * CS;
  let bestDir = DIRS4[0], bestRun = -1;
  for (const d of DIRS4) {
    let run = 0;
    while (!blocked(L.start.x + d[0] * (run + 1), L.start.z + d[1] * (run + 1), false) && run < 20) run++;
    if (run > bestRun) { bestRun = run; bestDir = d; }
  }
  player.yaw = Math.atan2(-bestDir[0], -bestDir[1]);
  player.pitch = 0; player.invuln = 0; player.stamina = 1; player.kx = player.kz = 0; player.shake = 0; player.flash = 0;
  initMinimap();
}

function isOpen(c) { return c !== '#'; }
function hasOpenNeighbor8(x, z) {
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dz) continue;
    const nx = x + dx, nz = z + dz;
    if (nx < 0 || nz < 0 || nx >= L.W || nz >= L.H) continue;
    if (isOpen(L.grid[nz][nx])) return true;
  }
  return false;
}
// wall faces that look onto walkable floor: [{x,z (wall cell), nx,nz (direction to floor)}]
function wallFaces() {
  const out = [];
  for (let z = 0; z < L.H; z++) for (let x = 0; x < L.W; x++) {
    if (L.grid[z][x] !== '#') continue;
    for (const [dx, dz] of DIRS4) {
      const c = cellAt(x + dx, z + dz);
      if (c === '.' && L.reach[(x + dx) + (z + dz) * L.W] >= 0) out.push({ x, z, nx: dx, nz: dz });
    }
  }
  return out;
}
function walkableCells(filter) {
  const out = [];
  for (let z = 0; z < L.H; z++) for (let x = 0; x < L.W; x++)
    if (L.grid[z][x] === '.' && L.reach[x + z * L.W] >= 0 && (!filter || filter(x, z))) out.push({ x, z });
  return out;
}

function buildShell(S, { floorMap, floorRepeat, ceilMap, ceilRepeat, wallMat, ceilColor = 0xffffff, jitter = 0 }) {
  const { W, H } = L, WH = S.wallH;
  floorMap.repeat.set((W * CS) / floorRepeat, (H * CS) / floorRepeat);
  const floor = new THREE.Mesh(track(new THREE.PlaneGeometry(W * CS, H * CS)),
    track(new THREE.MeshStandardMaterial({ map: track(floorMap), roughness: 0.9 })));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(((W - 1) * CS) / 2, 0, ((H - 1) * CS) / 2);
  L.group.add(floor);
  ceilMap.repeat.set((W * CS) / ceilRepeat, (H * CS) / ceilRepeat);
  const ceil = new THREE.Mesh(track(new THREE.PlaneGeometry(W * CS, H * CS)),
    track(new THREE.MeshStandardMaterial({ map: track(ceilMap), color: ceilColor, roughness: 1 })));
  ceil.rotation.x = Math.PI / 2;
  ceil.position.set(((W - 1) * CS) / 2, WH, ((H - 1) * CS) / 2);
  L.group.add(ceil);

  const cells = [];
  for (let z = 0; z < H; z++) for (let x = 0; x < W; x++)
    if (L.grid[z][x] === '#' && hasOpenNeighbor8(x, z)) cells.push({ x, z });
  const geo = track(new THREE.BoxGeometry(CS, WH, CS));
  geo.translate(0, WH / 2, 0);
  const im = new THREE.InstancedMesh(geo, track(wallMat), cells.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  cells.forEach((c, i) => {
    p.set(c.x * CS, 0, c.z * CS);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), jitter ? rnd(-0.12, 0.12) : 0);
    s.set(1 + rnd(0, jitter), 1, 1 + rnd(0, jitter));
    m.compose(p, q, s);
    im.setMatrixAt(i, m);
  });
  L.group.add(im);
}

function addFlame(pos, color, scale = 0.7) {
  const sp = new THREE.Sprite(track(new THREE.SpriteMaterial({
    map: GLOW_TEX, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  })));
  sp.position.copy(pos);
  sp.scale.setScalar(scale);
  L.group.add(sp);
  return sp;
}

function addLight(pos, color, intensity, distance, sprite) {
  const light = new THREE.PointLight(color, intensity, distance, 1.5);
  light.position.copy(pos);
  L.group.add(light);
  L.lights.push({ light, base: intensity, sprite, spriteBase: sprite ? sprite.scale.x : 0, phase: Math.random() * 10 });
  return light;
}

function addTorches(n, colors, height = 2.4) {
  const faces = spreadPick(wallFaces(), n, (f) => ({ x: f.x * CS, z: f.z * CS }));
  const stickMat = track(new THREE.MeshStandardMaterial({ color: 0x2a1c12, roughness: 1 }));
  const stickGeo = track(new THREE.CylinderGeometry(0.04, 0.06, 0.6, 6));
  faces.forEach((f, i) => {
    const color = colors[i % colors.length];
    const fx = f.x * CS + f.nx * (CS / 2), fz = f.z * CS + f.nz * (CS / 2);
    const stick = new THREE.Mesh(stickGeo, stickMat);
    stick.position.set(fx + f.nx * 0.15, height, fz + f.nz * 0.15);
    stick.rotation.set(f.nz * 0.5, 0, -f.nx * 0.5);
    L.group.add(stick);
    const flame = addFlame(new THREE.Vector3(fx + f.nx * 0.3, height + 0.42, fz + f.nz * 0.3), color, 0.8);
    addLight(new THREE.Vector3(fx + f.nx * 0.7, height + 0.4, fz + f.nz * 0.7), color, 9, 13, flame);
  });
}

function buildCave(S) {
  const wallTex = TEX.rock(); wallTex.repeat.set(1, S.wallH / CS);
  buildShell(S, {
    floorMap: TEX.dirt(), floorRepeat: 4, ceilMap: TEX.rock('#2a241f'), ceilRepeat: 5, ceilColor: 0x777777,
    wallMat: new THREE.MeshStandardMaterial({ map: track(wallTex), color: 0x9a8a78, roughness: 1 }), jitter: 0.12,
  });
  // rocks along the walls
  const rockTex = track(TEX.rock('#5a4e44'));
  const rockMat = track(new THREE.MeshStandardMaterial({ map: rockTex, color: 0x8a7a6a, roughness: 1, flatShading: true }));
  const faces = wallFaces();
  const rocks = new THREE.InstancedMesh(track(new THREE.DodecahedronGeometry(1, 0)), rockMat, faces.length * 2);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
  let i = 0;
  for (const f of faces) for (let k = 0; k < 2; k++) {
    const t = rnd(-1.2, 1.2);
    p.set(f.x * CS + f.nx * (CS / 2) + (f.nz ? t : 0), rnd(0, S.wallH), f.z * CS + f.nz * (CS / 2) + (f.nx ? t : 0));
    e.set(rnd(0, 6), rnd(0, 6), rnd(0, 6)); q.setFromEuler(e);
    const r = rnd(0.35, 0.8); s.set(r, r * rnd(0.6, 1.2), r);
    m.compose(p, q, s); rocks.setMatrixAt(i++, m);
  }
  L.group.add(rocks);
  // stalactites
  const floorCells = walkableCells();
  const coneGeo = track(new THREE.ConeGeometry(0.22, 1, 6));
  coneGeo.rotateX(Math.PI); coneGeo.translate(0, -0.5, 0);
  const cones = new THREE.InstancedMesh(coneGeo, rockMat, floorCells.length * 2);
  i = 0;
  for (const c of floorCells) for (let k = 0; k < 2; k++) {
    if (Math.random() < 0.45) continue;
    p.set(c.x * CS + rnd(-1.3, 1.3), S.wallH, c.z * CS + rnd(-1.3, 1.3));
    q.identity(); const len = rnd(0.4, 1.5); s.set(rnd(0.7, 1.4), len, rnd(0.7, 1.4));
    m.compose(p, q, s); cones.setMatrixAt(i++, m);
  }
  cones.count = i;
  L.group.add(cones);
  // rubble on the floor
  const rubble = new THREE.InstancedMesh(track(new THREE.DodecahedronGeometry(1, 0)), rockMat, floorCells.length);
  i = 0;
  for (const c of floorCells) {
    if (Math.random() < 0.6) continue;
    p.set(c.x * CS + rnd(-1.2, 1.2), 0, c.z * CS + rnd(-1.2, 1.2));
    e.set(rnd(0, 6), rnd(0, 6), rnd(0, 6)); q.setFromEuler(e);
    const r = rnd(0.08, 0.22); s.set(r, r, r);
    m.compose(p, q, s); rubble.setMatrixAt(i++, m);
  }
  rubble.count = i;
  L.group.add(rubble);
  addTorches(7, [0xff8a3a]);
  hemi.intensity = 0.3;
}

function buildCastle(S) {
  const wallTex = TEX.brick(); wallTex.repeat.set(1, S.wallH / CS);
  buildShell(S, {
    floorMap: TEX.stoneTiles(), floorRepeat: 3, ceilMap: TEX.brick('#121014', ['#2a2630', '#302a34']), ceilRepeat: 4,
    wallMat: new THREE.MeshStandardMaterial({ map: track(wallTex), roughness: 0.95 }),
  });
  const stoneMat = track(new THREE.MeshStandardMaterial({ color: 0x6a6470, roughness: 0.8 }));
  const pillarGeo = track(new THREE.CylinderGeometry(0.8, 0.85, S.wallH, 16));
  const baseGeo = track(new THREE.BoxGeometry(2, 0.5, 2));
  const pillars = [];
  for (let z = 0; z < L.H; z++) for (let x = 0; x < L.W; x++) {
    if (L.grid[z][x] !== 'P') continue;
    pillars.push({ x, z });
    const p = new THREE.Mesh(pillarGeo, stoneMat); p.position.set(x * CS, S.wallH / 2, z * CS); L.group.add(p);
    const b = new THREE.Mesh(baseGeo, stoneMat); b.position.set(x * CS, 0.25, z * CS); L.group.add(b);
    const t = new THREE.Mesh(baseGeo, stoneMat); t.position.set(x * CS, S.wallH - 0.25, z * CS); L.group.add(t);
    // candles on two sides of the pillar
    for (const sd of [-1, 1]) addFlame(new THREE.Vector3(x * CS + sd * 0.95, 2.6, z * CS), 0xb47cff, 0.45);
  }
  // magic lights on a few pillars
  for (const p of spreadPick(pillars, 4, (c) => ({ x: c.x * CS, z: c.z * CS })))
    addLight(new THREE.Vector3(p.x * CS, 3, p.z * CS + 1.2), 0xa060ff, 10, 14, null);
  // red carpet from the start to the exit
  const carpetTex = track(TEX.carpet());
  const carpetMat = track(new THREE.MeshStandardMaterial({ map: carpetTex, roughness: 1 }));
  const carpetGeo = track(new THREE.PlaneGeometry(CS * 0.7, CS));
  for (let z = 1; z < L.H - 1; z++) {
    if (L.grid[z][L.doorCell.x] !== '.') continue;
    const c = new THREE.Mesh(carpetGeo, carpetMat);
    c.rotation.x = -Math.PI / 2; c.position.set(L.doorCell.x * CS, 0.015, z * CS);
    L.group.add(c);
  }
  // banners
  const bannerMat = track(new THREE.MeshStandardMaterial({ map: track(TEX.banner()), roughness: 1, side: THREE.DoubleSide }));
  const bannerGeo = track(new THREE.PlaneGeometry(1.4, 2.6));
  for (const f of spreadPick(wallFaces(), 8, (f) => ({ x: f.x * CS, z: f.z * CS }))) {
    const b = new THREE.Mesh(bannerGeo, bannerMat);
    b.position.set(f.x * CS + f.nx * (CS / 2 + 0.03), 3.3, f.z * CS + f.nz * (CS / 2 + 0.03));
    b.rotation.y = Math.atan2(f.nx, f.nz);
    L.group.add(b);
  }
  // floating magic orbs
  const orbMat = track(new THREE.MeshBasicMaterial({ color: 0x9fe8ff }));
  for (const c of spreadPick(walkableCells(), 10, (c) => ({ x: c.x * CS, z: c.z * CS }))) {
    const mesh = new THREE.Mesh(ORB_GEO, orbMat);
    mesh.position.set(c.x * CS + rnd(-1, 1), 3, c.z * CS + rnd(-1, 1));
    const glow = new THREE.Sprite(track(new THREE.SpriteMaterial({ map: GLOW_TEX, color: 0x66ccff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })));
    glow.scale.setScalar(1.4); mesh.add(glow);
    L.group.add(mesh);
    L.floaters.push({ mesh, baseY: rnd(2.6, 4.2), phase: rnd(0, 6) });
  }
  addTorches(4, [0xff8a3a, 0xb47cff]);
  hemi.intensity = 0.35;
}

function buildBallroom(S) {
  const wallTex = TEX.damask(); wallTex.repeat.set(1, 1);
  buildShell(S, {
    floorMap: TEX.marble(), floorRepeat: 3, ceilMap: TEX.brick('#140a0c', ['#2a1418', '#24101a']), ceilRepeat: 4,
    wallMat: new THREE.MeshStandardMaterial({ map: track(wallTex), roughness: 0.9 }),
  });
  const goldMat = track(new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 0.8, roughness: 0.35 }));
  const pillarMat = track(new THREE.MeshStandardMaterial({ color: 0xe0d8cc, roughness: 0.5 }));
  const pillarGeo = track(new THREE.CylinderGeometry(0.75, 0.75, S.wallH, 20));
  const ringGeo = track(new THREE.CylinderGeometry(0.95, 0.95, 0.35, 20));
  const bCells = [];
  const woodMat = track(new THREE.MeshStandardMaterial({ map: track(TEX.wood()), roughness: 0.8 }));
  const stageGeo = track(new THREE.BoxGeometry(CS, 0.9, CS));
  for (let z = 0; z < L.H; z++) for (let x = 0; x < L.W; x++) {
    const c = L.grid[z][x];
    if (c === 'P') {
      const p = new THREE.Mesh(pillarGeo, pillarMat); p.position.set(x * CS, S.wallH / 2, z * CS); L.group.add(p);
      for (const y of [0.18, S.wallH - 0.18]) {
        const r = new THREE.Mesh(ringGeo, goldMat); r.position.set(x * CS, y, z * CS); L.group.add(r);
      }
    } else if (c === 'B') {
      bCells.push({ x, z });
      const b = new THREE.Mesh(stageGeo, woodMat); b.position.set(x * CS, 0.45, z * CS); L.group.add(b);
    }
  }
  // chandeliers
  const chainGeo = track(new THREE.CylinderGeometry(0.03, 0.03, 1.2, 4));
  const torusGeo = track(new THREE.TorusGeometry(1.0, 0.06, 6, 24));
  const candleGeo = track(new THREE.CylinderGeometry(0.04, 0.04, 0.25, 6));
  const candleMat = track(new THREE.MeshStandardMaterial({ color: 0xf2ead8 }));
  const hall = walkableCells((x, z) => x > 5 && x < L.W - 6);
  for (const c of spreadPick(hall, 6, (c) => ({ x: c.x * CS, z: c.z * CS }))) {
    const cx = c.x * CS, cz = c.z * CS, y = S.wallH - 1.5;
    const chain = new THREE.Mesh(chainGeo, goldMat); chain.position.set(cx, S.wallH - 0.6, cz); L.group.add(chain);
    const ring = new THREE.Mesh(torusGeo, goldMat); ring.rotation.x = Math.PI / 2; ring.position.set(cx, y, cz); L.group.add(ring);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2, px = cx + Math.cos(a), pz = cz + Math.sin(a);
      const cd = new THREE.Mesh(candleGeo, candleMat); cd.position.set(px, y + 0.15, pz); L.group.add(cd);
      addFlame(new THREE.Vector3(px, y + 0.38, pz), 0xffb060, 0.35);
    }
    addLight(new THREE.Vector3(cx, y - 0.3, cz), 0xffc080, 24, 20, null);
  }
  // skeleton musicians on the bandstand (scenery)
  if (bCells.length) {
    const minX = Math.min(...bCells.map((c) => c.x)), maxX = Math.max(...bCells.map((c) => c.x));
    const minZ = Math.min(...bCells.map((c) => c.z)), maxZ = Math.max(...bCells.map((c) => c.z));
    const cx = ((minX + maxX) / 2) * CS, cz = ((minZ + maxZ) / 2) * CS;
    [['warrior', -2.5, 'Cheer'], ['mage', 0, 'Spellcasting'], ['rogue', 2.5, 'Taunt_Longer']].forEach(([type, ox, anim]) => {
      const e = makeCharacter(type === 'mage' ? 'witch' : type);
      e.obj.position.set(cx + ox, 0.9, cz + 1.6);
      e.obj.rotation.y = 0;
      play(e, anim);
      L.decor.push(e);
    });
  }
  addTorches(6, [0xffa050]);
  hemi.intensity = 0.55;
}

function buildDoor(S) {
  const { x: cx, z: cz } = L.doorCell;
  let n = [0, 1];
  for (const d of DIRS4) if (isOpen(cellAt(cx + d[0], cz + d[1])) && cellAt(cx + d[0], cz + d[1]) !== 'D') n = d;
  const g = new THREE.Group();
  g.position.set(cx * CS, 0, cz * CS);
  g.rotation.y = Math.atan2(n[0], n[1]);
  L.group.add(g);
  const WH = S.wallH, DW = 1.8, DH = 3.0, zf = CS / 2 - 0.3;
  const wallMat = track(new THREE.MeshStandardMaterial({ color: 0x3a3438, roughness: 1 }));
  for (const sd of [-1, 1]) {
    const side = new THREE.Mesh(track(new THREE.BoxGeometry((CS - DW) / 2, WH, CS)), wallMat);
    side.position.set(sd * (DW / 2 + (CS - DW) / 4), WH / 2, 0); g.add(side);
  }
  const top = new THREE.Mesh(track(new THREE.BoxGeometry(DW, WH - DH, CS)), wallMat);
  top.position.set(0, DH + (WH - DH) / 2, 0); g.add(top);
  const frameMat = track(new THREE.MeshStandardMaterial({ color: 0x5a4a3a, metalness: 0.5, roughness: 0.5 }));
  for (const sd of [-1, 1]) {
    const post = new THREE.Mesh(track(new THREE.BoxGeometry(0.22, DH + 0.2, 0.35)), frameMat);
    post.position.set(sd * (DW / 2 + 0.05), (DH + 0.2) / 2, zf + 0.1); g.add(post);
  }
  const lintel = new THREE.Mesh(track(new THREE.BoxGeometry(DW + 0.4, 0.25, 0.35)), frameMat);
  lintel.position.set(0, DH + 0.1, zf + 0.1); g.add(lintel);
  // light behind the door (seen through the gap)
  const glowMat = track(new THREE.MeshBasicMaterial({ color: 0xff2020, fog: false }));
  const glow = new THREE.Mesh(track(new THREE.PlaneGeometry(DW, DH)), glowMat);
  glow.position.set(0, DH / 2, zf - 0.8); g.add(glow);
  // the door panel on a hinge
  const pivot = new THREE.Group(); pivot.position.set(-DW / 2, 0, zf); g.add(pivot);
  const panelMat = track(new THREE.MeshStandardMaterial({ map: track(TEX.wood()), roughness: 0.8 }));
  const panel = new THREE.Mesh(track(new THREE.BoxGeometry(DW, DH - 0.05, 0.12)), panelMat);
  panel.position.set(DW / 2, DH / 2, 0); pivot.add(panel);
  const knob = new THREE.Mesh(track(new THREE.SphereGeometry(0.07, 8, 6)), KEY_MAT);
  knob.position.set(DW - 0.2, 1.4, 0.1); pivot.add(knob);
  const light = new THREE.PointLight(0xff2020, 8, 10, 1.5);
  light.position.set(0, 2.4, CS / 2 + 0.6); g.add(light);
  L.door = { cx, cz, x: cx * CS, z: cz * CS, pivot, light, glowMat, open: 0, target: 0.22, unlocked: false };
}

// ───────────────────────── characters ─────────────────────────
function makeCharacter(typeKey) {
  const T = TYPES[typeKey], M = MODELS[T.model];
  const obj = SkeletonUtils.clone(M.scene);
  obj.scale.setScalar(T.height / M.height);
  obj.traverse((o) => {
    if (o.isMesh) { o.frustumCulled = false; if (/eye/i.test(o.name)) o.material = EYE_MAT; }
  });
  const hand = findNode(obj, 'handslotr');
  if (hand && T.weapon) hand.add(MODELS[T.weapon].scene.clone());
  if (T.shield) { const lh = findNode(obj, 'handslotl'); if (lh) lh.add(MODELS.shield.scene.clone()); }
  if (T.caster && hand) {
    const g = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW_TEX, color: 0xc070ff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    g.scale.setScalar(0.6); g.position.set(0, 0.9, 0); hand.add(g);
  }
  L.group.add(obj);
  return { type: typeKey, T, obj, mixer: new THREE.AnimationMixer(obj), clips: M.animations, actions: {}, cur: null, curName: '' };
}

function play(e, name, { once = false, fade = 0.25, timeScale = 1 } = {}) {
  if (e.curName === name && !once) { if (e.cur) e.cur.timeScale = timeScale; return 0; }
  let a = e.actions[name];
  if (!a) {
    const clip = THREE.AnimationClip.findByName(e.clips, name);
    if (!clip) return 0;
    a = e.actions[name] = e.mixer.clipAction(clip);
  }
  a.reset();
  a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
  a.clampWhenFinished = once;
  a.timeScale = timeScale;
  a.setEffectiveWeight(1).fadeIn(fade).play();
  if (e.cur && e.cur !== a) e.cur.fadeOut(fade);
  e.cur = a; e.curName = name;
  return a.getClip().duration / timeScale;
}

function spawnEnemies(S, idx) {
  const mul = S.speedMul;
  const add = (type, x, z, state, extra = {}) => {
    const e = makeCharacter(type);
    Object.assign(e, {
      x, z, yaw: Math.random() * 6, state, timer: 0, attackT: 0, castT: 0, castCd: rnd(0.8, 1.8), lostT: 0,
      target: null, prev: null, idleT: 0, chaseSpeed: e.T.chase * mul, wanderSpeed: e.T.wander * mul, ...extra,
    });
    L.enemies.push(e);
    return e;
  };
  for (const sp of L.spawns) {
    const x = sp.x * CS, z = sp.z * CS;
    if (sp.c === 'm') add('minion', x, z, 'wander');
    else if (sp.c === 'r') add('rogue', x, z, 'wander');
    else if (sp.c === 'w') add('warrior', x, z, 'wander');
    else if (sp.c === 'W') add('witch', x, z, 'wander');
    else if (sp.c === 'z') {
      const e = add('minion', x, z, 'dormant');
      play(e, 'Skeletons_Inactive_Floor_Pose');
    } else if (sp.c === 'C') {
      const types = ['minion', 'rogue', 'warrior'];
      const a0 = Math.random() * 6;
      for (let k = 0; k < 2; k++) {
        const e = add(types[(Math.random() * 3) | 0], x, z, 'dance', { cx: x, cz: z, ang: a0 + k * Math.PI, danceSpeed: rnd(0.6, 0.9) });
        play(e, 'Walking_C', { timeScale: 0.8 });
      }
    }
  }
  for (const e of L.enemies) if (e.state === 'wander') play(e, e.T.caster ? 'Walking_A' : 'Walking_D_Skeletons');
}

function placeKeys(S) {
  const taken = new Set(L.spawns.map((s) => s.x + ',' + s.z));
  const cand = walkableCells((x, z) => L.reach[x + z * L.W] >= 4 && !taken.has(x + ',' + z));
  const picks = spreadPick(cand, S.keys, (c) => ({ x: c.x * CS, z: c.z * CS }));
  for (const c of picks) {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(KEY_GEO.ring, KEY_MAT); ring.position.x = -0.3; g.add(ring);
    const shaft = new THREE.Mesh(KEY_GEO.shaft, KEY_MAT); shaft.rotation.z = Math.PI / 2; shaft.position.x = 0.05; g.add(shaft);
    for (const tx of [0.2, 0.29]) { const t = new THREE.Mesh(KEY_GEO.tooth, KEY_MAT); t.position.set(tx, -0.07, 0); g.add(t); }
    const glow = new THREE.Sprite(track(new THREE.SpriteMaterial({ map: GLOW_TEX, color: 0xffb030, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.8 })));
    glow.scale.setScalar(1.3); g.add(glow);
    const x = c.x * CS + rnd(-0.6, 0.6), z = c.z * CS + rnd(-0.6, 0.6);
    g.position.set(x, 1.0, z);
    L.group.add(g);
    L.keys.push({ g, x, z, phase: Math.random() * 6, taken: false });
  }
}

// ───────────────────────── minimap ─────────────────────────
function initMinimap() {
  const s = Math.max(4, Math.floor(Math.min(190 / L.W, 170 / L.H)));
  ui.minimap.width = L.W * s; ui.minimap.height = L.H * s;
  L.mmS = s;
  L.mmStatic = document.createElement('canvas');
  L.mmStatic.width = L.W * s; L.mmStatic.height = L.H * s;
}
function revealAround() {
  const pcx = toCell(player.x), pcz = toCell(player.z), s = L.mmS;
  const g = L.mmStatic.getContext('2d');
  for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
    const x = pcx + dx, z = pcz + dz;
    if (x < 0 || z < 0 || x >= L.W || z >= L.H) continue;
    const i = x + z * L.W;
    if (L.explored[i]) continue;
    L.explored[i] = 1;
    const c = L.grid[z][x];
    g.fillStyle = c === '#' ? '#6a5a4c' : c === 'P' ? '#8a7a6a' : c === 'B' ? '#6b4a2a' : c === 'D' ? '#000' : '#241f1c';
    g.fillRect(x * s, z * s, s, s);
  }
}
function drawMinimap() {
  ui.minimap.classList.toggle('hidden', !G.showMap);
  if (!G.showMap) return;
  const g = ui.minimap.getContext('2d'), s = L.mmS;
  g.clearRect(0, 0, ui.minimap.width, ui.minimap.height);
  g.drawImage(L.mmStatic, 0, 0);
  if (L.explored[L.door.cx + L.door.cz * L.W]) {
    g.fillStyle = L.door.unlocked ? '#3f3' : '#f33';
    g.fillRect(L.door.cx * s, L.door.cz * s, s, s);
  }
  const px = (player.x / CS + 0.5) * s, pz = (player.z / CS + 0.5) * s;
  g.save(); g.translate(px, pz); g.rotate(-player.yaw);
  g.fillStyle = '#7cf'; g.beginPath(); g.moveTo(0, -s * 0.9); g.lineTo(s * 0.55, s * 0.6); g.lineTo(-s * 0.55, s * 0.6); g.closePath(); g.fill();
  g.restore();
}

// ───────────────────────── HUD ─────────────────────────
function toast(text, dur = 2) {
  ui.toast.textContent = text;
  ui.toast.style.opacity = 1;
  G.toastT = dur;
}
const hudCache = {};
function setText(el, key, v) { if (hudCache[key] !== v) { hudCache[key] = v; el.innerHTML = v; } }
function updateHud() {
  setText(ui.stage, 'stage', `${L.S.name} · ${L.S.title}`);
  setText(ui.keys, 'keys', `🔑 열쇠 ${L.keysGot} / ${L.S.keys}`);
  let hearts = '';
  for (let i = 0; i < MAX_LIVES; i++) hearts += i < G.lives ? '❤' : '<span class="lost">❤</span>';
  setText(ui.lives, 'lives', hearts);
  const t = Math.floor(L.time);
  setText(ui.time, 'time', `⏱ ${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`);
  setText(ui.score, 'score', `점수 ${G.score}`);
  ui.stamina.style.width = (player.stamina * 100).toFixed(1) + '%';
}

// ───────────────────────── update ─────────────────────────
function updatePlayer(dt) {
  const k = keysDown;
  const turn = (k.ArrowLeft ? 1 : 0) - (k.ArrowRight ? 1 : 0);
  player.yaw += turn * 2.3 * dt;
  const fwd = (k.ArrowUp || k.KeyW ? 1 : 0) - (k.ArrowDown || k.KeyS ? 1 : 0);
  const str = (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0);
  const moving = fwd !== 0 || str !== 0;
  const running = (k.ShiftLeft || k.ShiftRight) && fwd > 0 && player.stamina > 0.02;
  player.stamina = Math.max(0, Math.min(1, player.stamina + (running ? -0.33 : 0.18) * dt));
  let speed = running ? 6.2 : 3.8;
  if (fwd < 0) speed *= 0.7;
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw), rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw);
  let vx = fx * fwd + rx * str, vz = fz * fwd + rz * str;
  const len = Math.hypot(vx, vz);
  if (len > 0) { vx = (vx / len) * speed; vz = (vz / len) * speed; }
  moveCircle(player, (vx + player.kx) * dt, (vz + player.kz) * dt, PR, false);
  const kd = Math.exp(-6 * dt); player.kx *= kd; player.kz *= kd;
  player.running = running && moving;
  // head bob + footsteps
  if (moving) {
    player.stepPhase += dt * (running ? 11 : 7.5);
    if (player.stepPhase > Math.PI) { player.stepPhase -= Math.PI; sfx.step(running); }
  }
  player.bob += ((moving ? Math.sin(player.stepPhase) * (running ? 0.07 : 0.045) : 0) - player.bob) * Math.min(1, dt * 10);
  player.invuln = Math.max(0, player.invuln - dt);
  player.shake = Math.max(0, player.shake - dt * 1.5);
  const sh = player.shake * 0.15;
  camera.position.set(player.x + rnd(-sh, sh), EYE + Math.abs(player.bob) + rnd(-sh, sh), player.z + rnd(-sh, sh));
  camera.rotation.set(player.pitch, player.yaw, 0);
}

function hitPlayer(srcX, srcZ, reason) {
  if (player.invuln > 0 || G.state !== 'playing') return;
  G.lives--;
  player.invuln = 1.6;
  player.shake = 0.6;
  player.flash = 1;
  sfx.hit();
  const dx = player.x - srcX, dz = player.z - srcZ, d = Math.hypot(dx, dz) || 1;
  player.kx = (dx / d) * 7; player.kz = (dz / d) * 7;
  if (G.lives <= 0) { gameOver(reason); return; }
  toast(`${reason}  남은 목숨 ${G.lives}`, 1.6);
}

function updateFlow(dt) {
  const cell = toCell(player.x) + toCell(player.z) * L.W;
  L.flowT -= dt;
  if (cell !== L.flowCell || L.flowT <= 0) {
    L.flow = bfs(toCell(player.x), toCell(player.z), true);
    L.flowCell = cell; L.flowT = 0.5;
  }
}

function stepToward(e, tx, tz, speed, dt) {
  const dx = tx - e.x, dz = tz - e.z, d = Math.hypot(dx, dz);
  if (d < 0.05) return true;
  const s = Math.min(speed * dt, d);
  moveCircle(e, (dx / d) * s, (dz / d) * s, ER, true);
  e.yaw = lerpAngle(e.yaw, Math.atan2(dx, dz), 1 - Math.exp(-10 * dt));
  return d < 0.25;
}

function pickWanderTarget(e) {
  const cx = toCell(e.x), cz = toCell(e.z);
  const opts = DIRS4.map(([dx, dz]) => [cx + dx, cz + dz]).filter(([x, z]) => !blocked(x, z, true));
  if (!opts.length) { e.target = { x: cx * CS, z: cz * CS }; return; }
  let choices = opts.filter(([x, z]) => !e.prev || x !== e.prev[0] || z !== e.prev[1]);
  if (!choices.length) choices = opts;
  const [nx, nz] = choices[(Math.random() * choices.length) | 0];
  e.prev = [cx, cz];
  e.target = { x: nx * CS, z: nz * CS };
}

function startChase(e, dist) {
  if (e.state === 'chase') return;
  e.state = 'chase'; e.lostT = 0;
  if (G.rattleCd <= 0 && dist < 14) { sfx.rattle(); G.rattleCd = 1.2; }
}

function updateEnemies(dt) {
  let danger = 0;
  for (const e of L.enemies) {
    e.mixer.update(dt);
    const dx = player.x - e.x, dz = player.z - e.z, dist = Math.hypot(dx, dz);
    const hear = player.running ? 7 : 3.2;
    const sees = dist < e.T.sight && los(e.x, e.z, player.x, player.z);
    e.attackT = Math.max(0, e.attackT - dt);

    switch (e.state) {
      case 'dormant':
        if (dist < 6.5 && sees) {
          e.state = 'waking';
          e.timer = play(e, 'Skeletons_Awaken_Floor', { once: true, timeScale: 1.4 }) || 1.5;
          if (G.rattleCd <= 0) { sfx.rattle(); G.rattleCd = 1.2; }
        }
        break;
      case 'waking':
        e.timer -= dt;
        e.yaw = lerpAngle(e.yaw, Math.atan2(dx, dz), 1 - Math.exp(-3 * dt));
        if (e.timer <= 0) startChase(e, dist);
        break;
      case 'dance':
        e.ang += e.danceSpeed * dt;
        e.x = e.cx + Math.cos(e.ang) * 0.75; e.z = e.cz + Math.sin(e.ang) * 0.75;
        e.yaw = Math.atan2(-Math.sin(e.ang), Math.cos(e.ang));
        if ((dist < 6 && sees) || dist < 2.8) startChase(e, dist);
        break;
      case 'wander': {
        if (e.idleT > 0) {
          e.idleT -= dt;
          play(e, 'Idle');
        } else {
          play(e, e.T.caster ? 'Walking_A' : 'Walking_D_Skeletons', { timeScale: 0.9 });
          if (!e.target) pickWanderTarget(e);
          if (stepToward(e, e.target.x, e.target.z, e.wanderSpeed, dt)) {
            e.target = null;
            if (Math.random() < 0.15) e.idleT = rnd(0.8, 2);
          }
        }
        if (sees || dist < hear) startChase(e, dist);
        break;
      }
      case 'chase': {
        if (e.attackT > 0) { break; }
        if (e.castT > 0) {
          e.castT -= dt;
          e.yaw = lerpAngle(e.yaw, Math.atan2(dx, dz), 1 - Math.exp(-8 * dt));
          if (e.castT <= 0) spawnOrb(e);
          break;
        }
        // witch spell
        if (e.T.caster) {
          e.castCd -= dt;
          if (e.castCd <= 0 && sees && dist > 2.5 && dist < 16) {
            play(e, 'Spellcast_Shoot', { once: true });
            e.castT = 0.55; e.castCd = rnd(3.2, 4.6);
            sfx.cast();
            break;
          }
        }
        let tx = player.x, tz = player.z;
        if (!losWide(e.x, e.z, player.x, player.z)) {
          const cx = toCell(e.x), cz = toCell(e.z), here = L.flow[cx + cz * L.W];
          let best = null, bd = here < 0 ? 1e9 : here;
          for (const [ax, az] of DIRS4) {
            const nx = cx + ax, nz = cz + az;
            if (nx < 0 || nz < 0 || nx >= L.W || nz >= L.H) continue;
            const d = L.flow[nx + nz * L.W];
            if (d >= 0 && d < bd) { bd = d; best = [nx, nz]; }
          }
          if (best) { tx = best[0] * CS; tz = best[1] * CS; }
        }
        const anim = e.T.caster ? 'Walking_A' : 'Running_A';
        play(e, anim, { timeScale: e.T.caster ? 1.1 : Math.min(1.2, e.chaseSpeed / 3.6) });
        stepToward(e, tx, tz, e.chaseSpeed, dt);
        e.lostT = sees || dist < hear ? 0 : e.lostT + dt;
        if (e.lostT > 5) { e.state = 'wander'; e.target = null; }
        if (dist < 10) danger = Math.max(danger, 1 - dist / 10);
        break;
      }
    }

    // touching the player
    if (dist < 0.95 && e.state !== 'dormant' && e.state !== 'waking' && player.invuln <= 0) {
      play(e, '1H_Melee_Attack_Chop', { once: true, fade: 0.1 });
      e.attackT = 1.1;
      if (e.state !== 'chase') startChase(e, dist);
      hitPlayer(e.x, e.z, '해골에게 붙잡혔다!');
    }
    e.obj.position.set(e.x, 0, e.z);
    e.obj.rotation.y = e.yaw;
  }
  // keep enemies from stacking on top of each other
  const en = L.enemies;
  for (let i = 0; i < en.length; i++) for (let j = i + 1; j < en.length; j++) {
    const a = en[i], b = en[j];
    if (a.state === 'dance' || b.state === 'dance' || a.state === 'dormant' || b.state === 'dormant') continue;
    const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
    if (d > 0.001 && d < 0.85) {
      const push = (0.85 - d) / 2, ux = dx / d, uz = dz / d;
      moveCircle(a, -ux * push, -uz * push, ER, true);
      moveCircle(b, ux * push, uz * push, ER, true);
    }
  }
  for (const e of L.decor) e.mixer.update(dt);
  return danger;
}

function spawnOrb(e) {
  const fx = Math.sin(e.yaw), fz = Math.cos(e.yaw);
  const mesh = new THREE.Mesh(ORB_GEO, ORB_MAT);
  const glow = new THREE.Sprite(track(new THREE.SpriteMaterial({ map: GLOW_TEX, color: 0xb050ff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })));
  glow.scale.setScalar(1.6); mesh.add(glow);
  const o = { mesh, x: e.x + fx * 0.7, z: e.z + fz * 0.7, y: 1.5, life: 5 };
  const dx = player.x - o.x, dz = player.z - o.z, d = Math.hypot(dx, dz) || 1;
  o.vx = (dx / d) * 5.5; o.vz = (dz / d) * 5.5;
  mesh.position.set(o.x, o.y, o.z);
  L.group.add(mesh);
  L.orbs.push(o);
}

function updateOrbs(dt) {
  for (let i = L.orbs.length - 1; i >= 0; i--) {
    const o = L.orbs[i];
    o.life -= dt;
    // gentle homing
    const dx = player.x - o.x, dz = player.z - o.z;
    const want = Math.atan2(dx, dz), cur = Math.atan2(o.vx, o.vz);
    const ang = lerpAngle(cur, want, Math.min(1, 1.1 * dt));
    o.vx = Math.sin(ang) * 5.5; o.vz = Math.cos(ang) * 5.5;
    o.x += o.vx * dt; o.z += o.vz * dt;
    o.y += (EYE - 0.2 - o.y) * dt;
    o.mesh.position.set(o.x, o.y + Math.sin(o.life * 12) * 0.05, o.z);
    const hitWall = blocked(toCell(o.x), toCell(o.z), true) && cellAt(toCell(o.x), toCell(o.z)) !== 'B';
    let remove = o.life <= 0 || hitWall;
    if (!remove && Math.hypot(dx, dz) < 0.6) {
      hitPlayer(o.x, o.z, '마녀의 마법에 맞았다!');
      remove = true;
    }
    if (remove) { L.group.remove(o.mesh); L.orbs.splice(i, 1); }
  }
}

function updateKeysAndDoor(dt, t) {
  for (const k of L.keys) {
    if (k.taken) continue;
    k.g.rotation.y = t * 1.6 + k.phase;
    k.g.position.y = 1.0 + Math.sin(t * 2.2 + k.phase) * 0.12;
    if (Math.hypot(player.x - k.x, player.z - k.z) < 1.15) {
      k.taken = true;
      L.group.remove(k.g);
      L.keysGot++;
      G.score += 100;
      if (L.keysGot >= L.S.keys) {
        sfx.allKeys(); sfx.door();
        toast('모든 열쇠를 모았다! 문으로 탈출하라!', 3);
        L.door.unlocked = true; L.door.target = 1.45;
        L.door.light.color.set(0x30ff60); L.door.glowMat.color.set(0x40ff70);
      } else {
        sfx.key();
        toast(`열쇠 획득! (${L.keysGot} / ${L.S.keys})`, 1.6);
      }
    }
  }
  const d = L.door;
  d.open += (d.target - d.open) * Math.min(1, dt * 2);
  d.pivot.rotation.y = d.open;
  d.light.intensity = 8 + Math.sin(t * 3) * 2;
  // passing through the door
  const near = Math.hypot(player.x - d.x, player.z - d.z);
  const missing = L.S.keys - L.keysGot;
  if (missing > 0 && near < CS * 1.7) {
    ui.warn.style.display = 'block';
    ui.warn.textContent = `⚠ 열쇠 ${missing}개가 부족합니다 — 이대로 문을 통과하면 실패!`;
  } else ui.warn.style.display = 'none';
  if (toCell(player.x) === d.cx && toCell(player.z) === d.cz) {
    if (missing > 0) gameOver('열쇠를 모두 모으지 못한 채 문을 통과했다…');
    else stageClear();
  }
}

function updateAmbience(dt, t) {
  for (const l of L.lights) {
    const f = 0.82 + 0.12 * Math.sin(t * 11 + l.phase) * Math.sin(t * 6.3 + l.phase * 2) + Math.random() * 0.06;
    l.light.intensity = l.base * f;
    if (l.sprite) l.sprite.scale.setScalar(l.spriteBase * (0.9 + f * 0.15));
  }
  for (const f of L.floaters) {
    f.mesh.position.y = f.baseY + Math.sin(t * 1.3 + f.phase) * 0.35;
  }
  // flashlight occasionally flickers (horror!)
  flashlight.intensity = Math.random() < 0.004 ? 5 : 45;
  for (const e of L.decor) e.mixer.update(0); // keep decor posed even when paused
}

function update(dt) {
  const t = clock.elapsedTime;
  L.time += dt;
  G.rattleCd -= dt;
  updatePlayer(dt);
  updateFlow(dt);
  const danger = updateEnemies(dt);
  updateOrbs(dt);
  if (G.state !== 'playing') return;
  updateKeysAndDoor(dt, t);
  if (G.state !== 'playing') return;
  updateAmbience(dt, t);
  revealAround();
  drawMinimap();
  // heartbeat + red edges when a skeleton is close
  G.hbT -= dt;
  if (danger > 0.05 && G.hbT <= 0) { sfx.heartbeat(danger); G.hbT = 1.1 - 0.6 * danger; }
  ui.danger.style.opacity = (danger * (0.55 + 0.25 * Math.sin(t * 8))).toFixed(2);
  player.flash = Math.max(0, player.flash - dt * 2.2);
  ui.hitflash.style.opacity = player.flash.toFixed(2);
  if (G.toastT > 0) { G.toastT -= dt; if (G.toastT <= 0) ui.toast.style.opacity = 0; }
  if (L.S.theme === 'cave') { G.dripT -= dt; if (G.dripT <= 0) { sfx.drip(); G.dripT = rnd(2, 6); } }
  updateHud();
}

// ───────────────────────── flow ─────────────────────────
function startGame() {
  sfx.init();
  G.score = 0;
  startStage(0);
}

function startStage(i) {
  G.stage = i;
  G.lives = MAX_LIVES;
  buildLevel(i);
  updatePlayer(0);
  const S = STAGES[i];
  $('intro-stage').textContent = S.name;
  $('intro-title').textContent = S.title;
  $('intro-desc').innerHTML = `${S.desc}<br><br>🔑 찾아야 할 열쇠: <b>${S.keys}개</b> · ❤ 목숨: <b>${MAX_LIVES}</b>`;
  ui.hud.classList.add('hidden');
  ui.danger.style.opacity = 0; ui.hitflash.style.opacity = 0; ui.warn.style.display = 'none';
  showScreen('scr-intro');
  G.state = 'intro';
  G.introReady = performance.now() + 600;
  sfx.setAmbient(0.05);
}

function beginPlay() {
  showScreen(null);
  ui.hud.classList.remove('hidden');
  G.state = 'playing';
  clock.getDelta();
  toast(`열쇠 ${L.S.keys}개를 찾아라`, 2.2);
}

function stageClear() {
  G.state = 'stageclear';
  const S = L.S;
  const timeBonus = Math.max(0, Math.round((S.par - L.time) * 5));
  const lifeBonus = G.lives * 100;
  const clearBonus = 500;
  G.score += timeBonus + lifeBonus + clearBonus;
  sfx.win();
  $('clear-title').textContent = `${S.name} · ${S.title} 탈출!`;
  const t = Math.floor(L.time);
  $('clear-table').innerHTML = `
    <tr><td>열쇠 ${S.keys}개</td><td class="num">+${S.keys * 100}</td></tr>
    <tr><td>스테이지 클리어</td><td class="num">+${clearBonus}</td></tr>
    <tr><td>시간 보너스 (${Math.floor(t / 60)}분 ${t % 60}초)</td><td class="num">+${timeBonus}</td></tr>
    <tr><td>남은 목숨 ${G.lives}개</td><td class="num">+${lifeBonus}</td></tr>
    <tr><td>총점</td><td class="num">${G.score}</td></tr>`;
  $('btn-next').textContent = G.stage < STAGES.length - 1 ? '다음 스테이지 ▶' : '최종 탈출 ▶';
  ui.hud.classList.add('hidden');
  showScreen('scr-clear');
}

function nextStage() {
  if (G.stage < STAGES.length - 1) startStage(G.stage + 1);
  else victory();
}

function showEnd(won, reason) {
  ui.hud.classList.add('hidden');
  ui.warn.style.display = 'none';
  $('end-label').textContent = won ? 'ESCAPED' : 'GAME OVER';
  $('end-label').className = 'stage-label' + (won ? ' good' : '');
  $('end-title').textContent = won ? '감옥 탈출 성공!' : '탈출 실패';
  $('end-reason').textContent = reason;
  $('end-score').textContent = G.score;
  $('name-input').value = localStorage.getItem('skull-escape-name') || '';
  showScreen('scr-end');
  setTimeout(() => $('name-input').focus(), 50);
}

function gameOver(reason) {
  if (G.state !== 'playing') return;
  G.state = 'gameover';
  sfx.lose();
  showEnd(false, `${STAGES[G.stage].name} · ${STAGES[G.stage].title}에서 — ${reason}`);
}

function victory() {
  G.state = 'victory';
  sfx.win();
  showEnd(true, '해골과 마녀를 모두 따돌리고 무도회장의 문을 지나 자유를 되찾았다!');
}

function saveScore() {
  const name = ($('name-input').value.trim() || '익명').slice(0, 12);
  localStorage.setItem('skull-escape-name', name);
  const entry = { name, score: G.score, stage: G.stage + 1, cleared: G.state === 'victory', date: new Date().toISOString().slice(0, 10) };
  const rank = addScore(entry);
  showBoard(rank);
}

function showBoard(highlight = -1, fromTitle = false) {
  const list = getScores();
  const tbl = $('board-table');
  tbl.innerHTML = '';
  if (!list.length) {
    tbl.innerHTML = '<tr><td class="empty">아직 기록이 없습니다. 첫 기록의 주인공이 되어 보세요!</td></tr>';
  } else {
    const head = document.createElement('tr');
    head.innerHTML = '<th>순위</th><th>이름</th><th>도달</th><th class="num">점수</th><th>날짜</th>';
    tbl.appendChild(head);
    list.forEach((s, i) => {
      const tr = document.createElement('tr');
      if (i === highlight) tr.className = 'me';
      const cells = [`${i + 1}`, s.name, s.cleared ? '탈출 성공 🏆' : `STAGE ${s.stage}`, String(s.score), s.date || ''];
      cells.forEach((c, k) => { const td = document.createElement('td'); td.textContent = c; if (k === 3) td.className = 'num'; tr.appendChild(td); });
      tbl.appendChild(tr);
    });
  }
  $('btn-retry').textContent = fromTitle ? '게임 시작' : '다시 하기';
  G.state = 'board';
  showScreen('scr-board');
}

function toTitle() {
  disposeLevel();
  ui.hud.classList.add('hidden');
  G.state = 'title';
  showScreen('scr-title');
  scene.background = new THREE.Color(0x000000);
  scene.fog = null;
}

function setPaused(p) {
  if (p && G.state === 'playing') { G.state = 'paused'; showScreen('scr-pause'); }
  else if (!p && G.state === 'paused') { showScreen(null); G.state = 'playing'; clock.getDelta(); }
}

// ───────────────────────── input ─────────────────────────
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') {
    if (e.code === 'Enter') saveScore();
    return;
  }
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keysDown[e.code] = true;
  if (G.state === 'intro' && performance.now() > G.introReady) { beginPlay(); return; }
  if (e.code === 'KeyP' || e.code === 'Escape') { setPaused(G.state === 'playing'); return; }
  if (e.code === 'KeyM' && G.state === 'playing') G.showMap = !G.showMap;
  if (e.code === 'Enter' && G.state === 'stageclear') nextStage();
});
window.addEventListener('keyup', (e) => { keysDown[e.code] = false; });
window.addEventListener('blur', () => { for (const k in keysDown) keysDown[k] = false; setPaused(true); });
canvas.addEventListener('click', () => {
  if (G.state === 'intro' && performance.now() > G.introReady) { beginPlay(); return; }
  if (G.state === 'playing' && !document.pointerLockElement) canvas.requestPointerLock?.();
});
$('scr-intro').addEventListener('click', () => { if (G.state === 'intro' && performance.now() > G.introReady) beginPlay(); });
document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas || G.state !== 'playing') return;
  player.yaw -= e.movementX * 0.0022;
  player.pitch = Math.max(-1.1, Math.min(1.1, player.pitch - e.movementY * 0.0022));
});
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

$('btn-start').addEventListener('click', startGame);
$('btn-board').addEventListener('click', () => showBoard(-1, true));
$('btn-next').addEventListener('click', nextStage);
$('btn-save').addEventListener('click', saveScore);
$('btn-skip').addEventListener('click', () => showBoard(-1));
$('btn-retry').addEventListener('click', startGame);
$('btn-title').addEventListener('click', toTitle);
$('btn-resume').addEventListener('click', () => setPaused(false));
$('btn-quit').addEventListener('click', toTitle);

// ───────────────────────── main loop ─────────────────────────
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (G.state === 'playing') update(dt);
  else if (L && (G.state === 'intro' || G.state === 'paused')) {
    for (const e of L.enemies) e.mixer.update(G.state === 'intro' ? dt : 0);
    for (const e of L.decor) e.mixer.update(G.state === 'intro' ? dt : 0);
    for (const e of L.enemies) { e.obj.position.set(e.x, 0, e.z); e.obj.rotation.y = e.yaw; }
  }
  if (L) renderer.render(scene, camera);
  else renderer.clear();
});

window.__game = { G, player, get L() { return L; }, STAGES, startStage, MODELS, camera, updatePlayer, beginPlay, update };

showScreen('scr-title');
G.state = 'loading';
loadAssets().then(() => {
  G.state = 'title';
  $('loading').textContent = '준비 완료!';
  $('btn-start').disabled = false;
}).catch((err) => {
  console.error(err);
  $('loading').textContent = '에셋을 불러오지 못했습니다. start-game.bat 으로 실행했는지 확인하세요. (' + err.message + ')';
});
