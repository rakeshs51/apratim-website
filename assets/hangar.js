import * as THREE from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {renderer, environment, loop, still} from './common.js';
import {EffectComposer} from 'three/examples/jsm/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/examples/jsm/postprocessing/RenderPass.js';
import {GTAOPass} from 'three/examples/jsm/postprocessing/GTAOPass.js';
import {OutputPass} from 'three/examples/jsm/postprocessing/OutputPass.js';
import {Reflector} from 'three/examples/jsm/objects/Reflector.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const PI = Math.PI, TAU = PI * 2;

export function factory(stage) {
  const canvas = stage.querySelector('canvas'), r = renderer(canvas);
  const small = matchMedia('(max-width:900px)').matches;
  r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.shadowMap.autoUpdate = false;
  const scene = new THREE.Scene();
  const bgFeed = new THREE.Color('#2b313b'), bgVision = new THREE.Color('#050c26');
  scene.fog = new THREE.Fog(bgFeed, 70, 150);
  environment(r, scene, .85);
  r.toneMappingExposure = 1.05;
  const cam = new THREE.PerspectiveCamera(30, 1, .5, 300);

  const sun = new THREE.DirectionalLight('#fff1dc', 2.0);
  sun.position.set(14, 30, 18); sun.castShadow = true;
  sun.shadow.mapSize.setScalar(small ? 1024 : 4096); sun.shadow.bias = -.0004; sun.shadow.normalBias = .03;
  Object.assign(sun.shadow.camera, {left: -28, right: 28, top: 22, bottom: -22, far: 80});
  const fill = new THREE.DirectionalLight('#a9bfe6', .7); fill.position.set(-20, 12, -6);
  scene.add(sun, fill, new THREE.HemisphereLight('#dfe6f2', '#3a3b3e', .45));

  /* ---------- materials ---------- */
  const std = (color, roughness = .45, metalness = .1, o = {}) => new THREE.MeshStandardMaterial({color, roughness, metalness, ...o});
  const M = {
    white: std('#cfd2d6', .34, .45), primer: std('#7d8760', .58, .25), skin: std('#98a0a9', .36, .9),
    alu: std('#aeb3ba', .3, 1), ti: std('#70757e', .42, .95), dark: std('#1f2329', .55, .65), black: std('#0c0d10', .9, .05),
    glass: std('#0b1119', .05, .9), navy: std('#14264f', .28, .55), blue: std('#2c4a7c', .45, .5), yellow: std('#b58a24', .52, .4),
    red: std('#742a26', .48, .4), copper: std('#94674a', .38, .95), machine: std('#b9bec4', .42, .4), steelBlue: std('#4a5564', .55, .6),
    wall: std('#7d848e', .8, .25), vest: std('#a9bd2f', .8, 0), orange: std('#b4561d', .46, .35), cloth: std('#232c3d', .95, 0), face: std('#8d634a', .75, 0),
    lamp: std('#fff6e0', 1, 0, {emissive: '#fff0cf', emissiveIntensity: 3}), screen: std('#0b1b3a', .3, .2, {emissive: '#2f62c9', emissiveIntensity: .7}),
    green: std('#2aa866', .4, 0, {emissive: '#2bd576', emissiveIntensity: 1.1}),
  };

  /* ---------- kit: primitives are collected per group and material, then merged ---------- */
  const groups = [];
  const group = (parent = scene, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); g.userData.parts = new Map(); groups.push(g); return g; };
  const dummy = new THREE.Object3D();
  function add(g, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
    dummy.position.set(x, y, z); dummy.rotation.set(rx, ry, rz); dummy.scale.set(sx, sy, sz); dummy.updateMatrix();
    const n = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal') n.deleteAttribute(k);
    n.applyMatrix4(dummy.matrix);
    if (!g.userData.parts.has(mat)) g.userData.parts.set(mat, []);
    g.userData.parts.get(mat).push(n);
  }
  const memo = new Map();
  const cached = (key, make) => { if (!memo.has(key)) memo.set(key, make()); return memo.get(key); };
  const box = (g, w, h, d, mat, x, y, z, rx, ry, rz) => add(g, cached(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d)), mat, x, y, z, rx, ry, rz);
  const soft = (g, w, h, d, mat, x, y, z, rad = .08, ry = 0) => add(g, cached(`r${w},${h},${d},${rad}`, () => new RoundedBoxGeometry(w, h, d, 2, Math.min(rad, w / 2.2, h / 2.2, d / 2.2))), mat, x, y, z, 0, ry, 0);
  const cyl = (g, rt, rb, h, mat, x, y, z, rx, ry, rz, s = 20) => add(g, cached(`c${rt},${rb},${h},${s}`, () => new THREE.CylinderGeometry(rt, rb, h, s)), mat, x, y, z, rx, ry, rz);
  const torus = (g, R, t, mat, x, y, z, rx, ry, rz, arc = TAU) => add(g, cached(`t${R},${t},${arc}`, () => new THREE.TorusGeometry(R, t, 6, 56, arc)), mat, x, y, z, rx, ry, rz);
  const ball = (g, rad, mat, x, y, z, sx, sy, sz) => add(g, cached(`s${rad}`, () => new THREE.SphereGeometry(rad, 18, 12)), mat, x, y, z, 0, 0, 0, sx, sy, sz);
  function beam(g, a, b, t, mat) { /* square strut between two points */
    const d = b.clone().sub(a), len = d.length(), q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize());
    const e = new THREE.Euler().setFromQuaternion(q), m = a.clone().add(b).multiplyScalar(.5);
    add(g, new THREE.BoxGeometry(t, len, t), mat, m.x, m.y, m.z, e.x, e.y, e.z);
  }
  const tube = (g, pts, rad, mat, seg = 24) => add(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), seg, rad, 8), mat);
  /* skin a surface through closed cross-sections */
  function loft(sections, caps = true) {
    const n = sections[0].length, pos = [];
    const quad = (a, b, c, d) => pos.push(...a.toArray(), ...b.toArray(), ...c.toArray(), ...a.toArray(), ...c.toArray(), ...d.toArray());
    for (let i = 0; i < sections.length - 1; i++) for (let j = 0; j < n; j++) quad(sections[i][j], sections[i + 1][j], sections[i + 1][(j + 1) % n], sections[i][(j + 1) % n]);
    if (caps) for (const [s, flip] of [[sections[0], false], [sections[sections.length - 1], true]]) {
      const c = s.reduce((a, p) => a.add(p), V()).divideScalar(n);
      for (let j = 0; j < n; j++) { const a = s[j], b = s[(j + 1) % n]; pos.push(...c.toArray(), ...(flip ? b : a).toArray(), ...(flip ? a : b).toArray()); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals(); return geo;
  }
  /* aerofoil outline: chord runs 0..1, returns [along, up] */
  const foil = (() => {
    const pts = [], half = 16, th = x => .6 * (.2969 * Math.sqrt(x) - .126 * x - .3516 * x * x + .2843 * x ** 3 - .1036 * x ** 4);
    const camber = x => .08 * x * (1 - x);
    for (let i = 0; i <= half; i++) { const x = (1 - Math.cos(i / half * PI)) / 2; pts.push([x, camber(x) + th(x)]); }
    for (let i = half - 1; i > 0; i--) { const x = (1 - Math.cos(i / half * PI)) / 2; pts.push([x, camber(x) - th(x)]); }
    return pts;
  })();
  const section = (lead, chord, thick = 1) => foil.map(([a, u]) => V(lead.x + a * chord, lead.y + u * chord * thick, lead.z));
  const lathe = (pts, seg = 48) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg);

  /* ---------- floor, markings, signs ---------- */
  function texture(w, h, paint) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; paint(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  }
  const concrete = texture(1024, 1024, (c, w, h) => {
    c.fillStyle = '#b4b7bc'; c.fillRect(0, 0, w, h);
    let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 2600; i++) { c.fillStyle = `rgba(${rnd() > .5 ? '255,255,255' : '20,26,40'},${rnd() * .022})`; c.beginPath(); c.arc(rnd() * w, rnd() * h, rnd() * 34, 0, TAU); c.fill(); }
    c.strokeStyle = 'rgba(20,26,40,.35)'; c.lineWidth = 2; for (let i = 0; i <= 4; i++) { c.beginPath(); c.moveTo(i * w / 4, 0); c.lineTo(i * w / 4, h); c.moveTo(0, i * h / 4); c.lineTo(w, i * h / 4); c.stroke(); }
  });
  concrete.wrapS = concrete.wrapT = THREE.RepeatWrapping; concrete.repeat.set(6, 6);
  const floorMat = std('#8f949b', .3, .2, {map: concrete, roughnessMap: concrete});
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), floorMat); floor.rotation.x = -PI / 2; floor.receiveShadow = true; scene.add(floor);
  let mirror = null;
  if (!small) {
    mirror = new Reflector(new THREE.PlaneGeometry(140, 140), {textureWidth: 1024, textureHeight: 640, color: '#8a8f98', clipBias: .003});
    mirror.rotation.x = -PI / 2; mirror.position.y = -.004; scene.add(mirror);
    floorMat.transparent = true; floorMat.opacity = .8;
  }
  const fixed = group();
  const line = (x0, z0, x1, z1, mat = M.yellow, wdt = .12) => box(fixed, Math.abs(x1 - x0) || wdt, .012, Math.abs(z1 - z0) || wdt, mat, (x0 + x1) / 2, .012, (z0 + z1) / 2);
  const bay = (x0, z0, x1, z1, mat) => { line(x0, z0, x1, z0, mat); line(x0, z1, x1, z1, mat); line(x0, z0, x0, z1, mat); line(x1, z0, x1, z1, mat); };
  bay(-13, -10, 11.5, 1.2); bay(-15, 3.4, -1, 11); bay(1, 2.6, 11.5, 9.4); bay(12.8, -8.5, 20, 6.5); bay(-21, -7, -15, 3, M.red);
  for (let x = -20; x < 20; x += 1.6) box(fixed, .8, .012, .1, M.white, x, .012, 2.3);
  const signs = [];
  function sign(text, x, y, z, w = 6, ry = 0) {
    const t = texture(1024, 160, (c, cw, ch) => { c.fillStyle = '#0a1f5c'; c.fillRect(0, 0, cw, ch); c.fillStyle = '#fff'; c.font = '700 74px Archivo, Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, cw / 2, ch / 2 + 4); });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 160 / 1024), new THREE.MeshBasicMaterial({map: t, toneMapped: false}));
    m.position.set(x, y, z); m.rotation.y = ry; scene.add(m); signs.push(m);
  }

  /* ---------- hangar shell: columns, roof trusses, wall, lights ---------- */
  for (let x = -24; x <= 24; x += 8) {
    box(fixed, .5, 11, .5, M.steelBlue, x, 5.5, -15.5); box(fixed, .9, .3, .9, M.dark, x, .15, -15.5);
    for (let y = 1; y < 10.4; y += 1.3) { beam(fixed, V(x - .25, y, -15.2), V(x + .25, y + .65, -15.2), .07, M.dark); beam(fixed, V(x + .25, y + .65, -15.2), V(x - .25, y + 1.3, -15.2), .07, M.dark); }
  }
  box(fixed, 49, 11, .3, M.wall, 0, 5.5, -16.1);
  for (let x = -20; x <= 20; x += 8) {
    box(fixed, 6.4, 1.7, .08, M.glass, x, 8.2, -15.9); for (let i = -3; i <= 3; i++) box(fixed, .07, 1.7, .1, M.steelBlue, x + i * .92, 8.2, -15.88);
    for (let i = 0; i < 9; i++) box(fixed, 6.4, .05, .1, M.steelBlue, x, .9 + i * .55, -15.92);
    box(fixed, 2.4, .12, .2, M.lamp, x, 6.6, -15.82);
  }
  for (const y of [10.3, 11.5]) box(fixed, 49, .18, .18, M.steelBlue, 0, y, -15.4);
  for (let x = -24; x < 24; x += 2) { beam(fixed, V(x, 10.3, -15.4), V(x + 1, 11.5, -15.4), .09, M.steelBlue); beam(fixed, V(x + 1, 11.5, -15.4), V(x + 2, 10.3, -15.4), .09, M.steelBlue); }
  sign('BAY 1   FINAL ASSEMBLY', -8, 5.4, -15.7, 8); sign('BAY 2   MACHINING', 12, 5.4, -15.7, 7);

  /* ---------- airliner on jigs ---------- */
  const AZ = -4.4, AY = 3.25, R = 1.55;
  const profile = x => { /* radius and centre height along the body */
    if (x < -7.4) { const k = Math.max(0, (x + 11) / 3.6); return [R * Math.pow(1 - (1 - k) ** 2, .62), AY - .42 * (1 - k) ** 2]; }
    if (x > 4.6) { const k = Math.min(1, (x - 4.6) / 6.4); return [R * (1 - .9 * k ** 1.5), AY + 1.0 * k ** 1.6]; }
    return [R, AY];
  };
  const ringAt = (x, scale = 1) => { const [rad, cy] = profile(x); return Array.from({length: 40}, (_, j) => V(x, cy + Math.cos(j / 40 * TAU) * rad * scale, AZ + Math.sin(j / 40 * TAU) * rad * scale)); };
  const hull = (x0, x1, mat, n = 14) => add(fixed, loft(Array.from({length: n + 1}, (_, i) => ringAt(x0 + (x1 - x0) * i / n))), mat);
  hull(-11, -7.4, M.white, 18); hull(-7.4, -2.6, M.white, 2); hull(-2.6, 2.6, M.primer, 2); hull(2.6, 4.6, M.alu, 2);
  hull(8, 11, M.white, 10);
  /* open section: frames and stringers still showing */
  for (let x = 4.6; x <= 8.01; x += .42) { const [rad, cy] = profile(x); torus(fixed, +rad.toFixed(3), .045, M.primer, x, cy, AZ, 0, PI / 2, 0); }
  for (let j = 0; j < 18; j++) tube(fixed, [4.6, 5.7, 6.8, 8].map(x => ringAt(x, .985)[Math.round(j / 18 * 40) % 40]), .025, M.alu, 12);
  box(fixed, 3.3, .08, 2.3, M.ti, 6.3, 3.05, AZ);
  for (let x = -10; x <= 11; x += 1.45) { if (x > 4.4 && x < 8.2) continue; const [rad, cy] = profile(x); torus(fixed, +(rad + .004).toFixed(3), .012, M.ti, x, cy, AZ, 0, PI / 2, 0); }
  for (const side of [-1, 1]) {
    for (let x = -6.8; x < 4.3; x += .52) { if (Math.abs(x - 2.9) < .45 || Math.abs(x + 6.1) < .45) continue; add(fixed, cached('win', () => new RoundedBoxGeometry(.24, .34, .08, 2, .04)), M.glass, x, AY + .32, AZ + side * (R - .05) * .985); }
    for (const x of [-6.1, 2.9]) { const z = AZ + side * (R - .03); box(fixed, .05, 1.5, .09, M.dark, x - .36, AY + .05, z); box(fixed, .05, 1.5, .09, M.dark, x + .36, AY + .05, z); box(fixed, .77, .05, .09, M.dark, x, AY + .8, z); box(fixed, .77, .05, .09, M.dark, x, AY - .7, z); box(fixed, .22, .26, .1, M.glass, x, AY + .42, z); }
  }
  for (let i = 0; i < 6; i++) { const a = -.95 + i * .38; box(fixed, .5, .34, .42, M.glass, -9.72 + Math.abs(a) * .25, AY + .5 - Math.abs(a) * .1, AZ + Math.sin(a) * .98, 0, -a * .9, .72); }
  /* tail */
  const fin = [[6.4, 4.4, 3.4], [8.3, 6.6, 2.2], [9.9, 8.4, 1.25]].map(([x, y, c]) => foil.map(([a, u]) => V(x + a * c, y, AZ + u * c * .7)));
  add(fixed, loft(fin), M.navy);
  add(fixed, loft([[8.85, 7.0, 1.35], [10.1, 8.42, .9]].map(([x, y, c]) => foil.map(([a, u]) => V(x + a * c, y, AZ + u * c * .9)))), M.blue);
  for (const s of [-1, 1]) add(fixed, loft([[7.9, 4.0, .5, 2.4], [9.4, 4.25, 2.4, 1.3], [10.7, 4.45, 4.4, .65]].map(([x, y, z, c]) => section(V(x, y, AZ + s * z), c, .8))), M.white);
  /* far wing is fitted, with its engine; near side shows the root waiting for its wing */
  const wingFar = [[-2.6, 2.55, -1.3, 4.6], [-.4, 2.8, -5.2, 3], [2.4, 3.15, -10.4, 1.35]].map(([x, y, z, c]) => section(V(x, y, AZ + z), c));
  add(fixed, loft(wingFar), M.skin);
  for (const [x, y, z] of [[.9, 2.55, -3.4], [1.6, 2.75, -6.4], [2.6, 2.95, -8.8]]) add(fixed, lathe([[0, -1.2], [.14, -.6], [.17, .3], [.05, 1.2], [0, 1.25]], 14), M.white, x, y, AZ + z, 0, 0, -PI / 2);
  add(fixed, loft([section(V(-2.6, 2.55, AZ + 1.35), 4.6), section(V(-2.3, 2.6, AZ + 2.0), 4.3)]), M.primer);
  for (let i = 0; i < 9; i++) cyl(fixed, .05, .05, .14, M.ti, -2.1 + i * .46, 2.72, AZ + 2.06, PI / 2, 0, 0, 8);

  /* rivet lines and skin seams */
  const rivet = new THREE.OctahedronGeometry(.016);
  for (let x = -9.9; x <= 10.4; x += 1.45) { if (x > 4.3 && x < 8.3) continue; const [rad, cy] = profile(x); for (let j = 0; j < 90; j++) { const a = j / 90 * TAU; for (const o of [-.06, .06]) add(fixed, rivet, M.ti, x + o, cy + Math.cos(a) * (rad + .006), AZ + Math.sin(a) * (rad + .006)); } }
  for (const a of [-2.3, -1.05, .5, 1.05, 2.3, PI]) for (const [x0, x1] of [[-7.4, 4.5], [8.1, 10.2]]) tube(fixed, Array.from({length: 7}, (_, i) => { const x = x0 + (x1 - x0) * i / 6, [rad, cy] = profile(x); return V(x, cy + Math.cos(a) * (rad + .003), AZ + Math.sin(a) * (rad + .003)); }), .007, M.dark, 20);

  /* high-bay lamps, floor cables, drip trays and crates */
  for (let x = -16; x <= 16; x += 8) for (const z of [-11.5, -.5]) { cyl(fixed, .012, .012, 2.2, M.dark, x, 10.2, z); cyl(fixed, .1, .36, .34, M.ti, x, 9, z); cyl(fixed, .3, .3, .03, M.lamp, x, 8.82, z); }
  for (const pts of [[[-7, -1.8], [-6, -.3], [-7.4, 1.4], [-11, 1.9]], [[5.4, -2], [6.5, -.4], [9.4, .2], [11.4, 4.3]], [[-2, -2.6], [-1, -.6], [-.2, 2.9]], [[2.4, 3.6], [1.4, 5], [1.8, 8.8], [-.4, 9.4]]]) tube(fixed, pts.map(([x, z]) => V(x, .03, z)), .028, M.black, 40);
  for (const [x, z, s] of [[-3, -1.2, 1], [1.8, -2.3, .8], [10.4, -3.4, 1.1], [11, -2.2, .7], [-15.8, -8.6, 1.2], [20.6, 8.4, 1]]) { box(fixed, s, s * .7, s * .8, M.wall, x, s * .35, z); for (const y of [.02, s * .68]) box(fixed, s * 1.02, .05, s * .82, M.ti, x, y, z); }

  /* ---------- turbofan ---------- */
  const fanBlade = (() => {
    const rows = [];
    for (let i = 0; i <= 8; i++) { const u = i / 8, rad = .26 + .66 * u, st = .45 + .75 * u, c = .24 + .1 * Math.sin(u * 2.6);
      rows.push([-.5, 0, .5, 0].map((v, k) => { const s = v * c + .09 * u * u, t = k === 1 ? .03 : k === 3 ? -.012 : 0, a = (s * Math.cos(st) - t * Math.sin(st)) / rad; return V(Math.cos(a) * rad, Math.sin(a) * rad, s * Math.sin(st) + t * Math.cos(st)); })); }
    return loft(rows);
  })();
  function engine(g, x, y, z, k = 1, open = false) {
    const e = new THREE.Matrix4(); /* axis along x, intake towards -x */
    const at = (geo, mat, lx = 0, rx = 0, sc = 1) => add(g, geo, mat, x + lx * k, y, z, rx, -PI / 2, 0, k * sc);
    const axial = geo => { const n = geo.clone(); n.rotateX(PI / 2); return n; };
    at(cached('cowl', () => axial(lathe([[.96, -1.25], [1.04, -1.33], [1.14, -1.28], [1.2, -1.0], [1.22, -.3], [1.19, .25], [.98, .25], [.96, -.4], [.95, -1.0], [.96, -1.25]], 56))), M.white);
    at(cached('lip', () => new THREE.TorusGeometry(1.05, .085, 10, 56)), M.alu, -1.29);
    for (let i = 0; i < 24; i++) add(g, fanBlade, M.ti, x - .98 * k, y, z, i / 24 * TAU, -PI / 2, 0, k);
    at(cached('spin', () => axial(lathe([[.001, -.5], [.08, -.46], [.19, -.3], [.27, -.05], [.28, .06]], 30))), M.dark, -1.03);
    at(cached('back', () => new THREE.CircleGeometry(.97, 40)), M.black, -.82, 0);
    if (!open) {
      at(cached('core', () => axial(lathe([[.82, .25], [.8, .6], [.66, 1.2], [.5, 1.55], [.42, 1.55], [.42, 1.2]], 40))), M.skin);
      at(cached('plug', () => axial(lathe([[.38, 1.45], [.3, 1.75], [.04, 2.25], [.001, 2.26]], 30))), M.ti);
    } else {
      [[.62, .35], [.66, .55], [.6, .73], [.55, .9], [.5, 1.05], [.47, 1.19]].forEach(([rad, lx], i) => { cyl(g, rad * k, rad * k, .07 * k, i % 2 ? M.ti : M.alu, x + lx * k, y, z, 0, 0, PI / 2, 40); torus(g, +(rad * k + .02).toFixed(3), .02 * k, M.dark, x + lx * k, y, z, 0, PI / 2, 0); });
      for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; cyl(g, .11 * k, .11 * k, .42 * k, M.copper, x + 1.45 * k, y + Math.cos(a) * .42 * k, z + Math.sin(a) * .42 * k, 0, 0, PI / 2, 14); }
      [[.66, 1.76], [.7, 1.9], [.76, 2.04]].forEach(([rad, lx]) => cyl(g, rad * k, rad * k, .06 * k, M.ti, x + lx * k, y, z, 0, 0, PI / 2, 44));
      cyl(g, .16 * k, .16 * k, 2.3 * k, M.dark, x + 1.2 * k, y, z, 0, 0, PI / 2);
      for (let i = 0; i < 9; i++) { const a = i / 9 * TAU + .3, p = (lx, rad, da = 0) => V(x + lx * k, y + Math.cos(a + da) * rad * k, z + Math.sin(a + da) * rad * k); tube(g, [p(.28, .8), p(.7, .74, .14), p(1.2, .62, -.1), p(1.75, .74)], .022 * k, i % 3 ? M.alu : M.copper, 16); }
    }
  }
  engine(fixed, .1, 1.55, AZ - 4.6, .95);
  beam(fixed, V(.4, 2.55, AZ - 4.6), V(1.2, 2.9, AZ - 4.6), .22, M.white);
  function stand(g, x, z) {
    for (const dz of [-1.15, 1.15]) { box(g, 3.4, .18, .18, M.yellow, x + .4, .22, z + dz); for (const dx of [-1.1, 1.9]) { cyl(g, .14, .14, .12, M.black, x + dx, .14, z + dz, PI / 2); beam(g, V(x + dx * .7, .3, z + dz), V(x + dx * .55, 1.5, z + dz * .98), .14, M.yellow); } box(g, 2.6, .14, .14, M.yellow, x + .3, 1.5, z + dz); }
    for (const dx of [-1.1, 1.9]) box(g, .18, .18, 2.3, M.yellow, x + dx, .22, z);
  }
  stand(fixed, 3.6, 4.6); engine(fixed, 3.6, 1.55, 4.6, 1);
  stand(fixed, 7.6, 7.3); engine(fixed, 7.6, 1.55, 7.3, .95, true);

  /* ---------- access platforms round the airframe ---------- */
  function railing(g, x0, x1, y, z, mat = M.yellow) { for (let x = x0; x <= x1 + .01; x += (x1 - x0) / Math.max(1, Math.round((x1 - x0) / 1.1))) box(g, .05, 1.05, .05, mat, x, y + .52, z); box(g, x1 - x0, .05, .05, mat, (x0 + x1) / 2, y + 1.05, z); box(g, x1 - x0, .04, .04, mat, (x0 + x1) / 2, y + .55, z); }
  function platform(x0, x1, y, z, depth = 1.1) {
    box(fixed, x1 - x0, .1, depth, M.ti, (x0 + x1) / 2, y, z);
    for (let x = x0; x <= x1 + .01; x += (x1 - x0) / 2) for (const dz of [-depth / 2 + .08, depth / 2 - .08]) box(fixed, .1, y, .1, M.steelBlue, x, y / 2, z + dz);
    beam(fixed, V(x0, .1, z + depth / 2), V((x0 + x1) / 2, y - .1, z + depth / 2), .06, M.steelBlue); beam(fixed, V(x1, .1, z + depth / 2), V((x0 + x1) / 2, y - .1, z + depth / 2), .06, M.steelBlue);
    railing(fixed, x0, x1, y, z + depth / 2 - .05);
  }
  function stairs(x, y, z, dir) { const n = Math.round(y / .22); for (let i = 0; i < n; i++) box(fixed, .3, .05, .9, M.ti, x + dir * (n - i) * .28, (i + 1) * y / n, z); for (const dz of [-.47, .47]) { beam(fixed, V(x + dir * n * .28, .1, z + dz), V(x, y, z + dz), .08, M.yellow); beam(fixed, V(x + dir * n * .28, 1.1, z + dz), V(x, y + 1, z + dz), .05, M.yellow); for (let i = 1; i < n; i += 3) box(fixed, .04, 1, .04, M.yellow, x + dir * (n - i) * .28, (i + 1) * y / n + .5, z + dz); } }
  platform(-7.6, -3.6, 2.05, AZ + 2.45); stairs(-7.6, 2.05, AZ + 2.45, -1);
  platform(3.3, 7.9, 2.15, AZ + 2.4); stairs(7.9, 2.15, AZ + 2.4, 1);
  /* cradles and tripod jacks */
  for (const x of [-7.8, -3.4, 3.6, 7]) { const [rad, cy] = profile(x); torus(fixed, +(rad + .09).toFixed(3), .09, M.blue, x, cy, AZ, 0, PI / 2, 0); for (const s of [-1, 1]) { beam(fixed, V(x, cy - rad * .6, AZ + s * rad * .82), V(x, .15, AZ + s * 1.7), .18, M.blue); box(fixed, .7, .15, .5, M.dark, x, .08, AZ + s * 1.7); } box(fixed, .16, .16, 3.4, M.blue, x, .25, AZ); }
  /* nose gear and main gear */
  for (const [x, z, wr] of [[-7.9, 0, .34], [.2, -1.5, .55], [.2, 1.5, .55]]) { cyl(fixed, .11, .11, 1.3, M.alu, x, wr + .62, AZ + z); cyl(fixed, .07, .07, .75, M.ti, x, wr, AZ + z, PI / 2); for (const s of [-.3, .3]) { torus(fixed, +(wr * .72).toFixed(3), wr * .3, M.black, x, wr, AZ + z + s); cyl(fixed, wr * .5, wr * .5, .16, M.alu, x, wr, AZ + z + s, PI / 2); } beam(fixed, V(x, wr + 1, AZ + z), V(x + .7, wr + .4, AZ + z), .08, M.ti); }

  /* ---------- wing line: open wing box in its jig ---------- */
  const wingAt = u => ({x: -13.6 + 11.2 * u, chord: 3.9 - 2.4 * u, lead: 5.1 + 1.0 * u});
  const rib = (() => {
    const s = new THREE.Shape(); foil.forEach(([a, u], i) => i ? s.lineTo(a, u) : s.moveTo(a, u));
    for (const [cx, rx, ry] of [[.3, .085, .034], [.52, .08, .03], [.72, .055, .018]]) s.holes.push(new THREE.Path().absellipse(cx, .016, rx, ry, 0, TAU, true));
    return new THREE.ExtrudeGeometry(s, {depth: .06, bevelEnabled: false, curveSegments: 14});
  })();
  for (let i = 0; i <= 18; i++) { const u = i / 18, w = wingAt(u); add(fixed, rib, i % 6 === 0 ? M.primer : M.alu, w.x - .03, 1.55, w.lead + w.chord, 0, PI / 2, 0, w.chord, w.chord, 1); }
  for (const f of [.16, .62]) tube(fixed, [0, .5, 1].map(u => { const w = wingAt(u); return V(w.x, 1.55 + .03 * w.chord, w.lead + w.chord * (1 - f)); }), .055, M.primer, 8);
  for (const f of [.3, .42, .52, .76, .88]) tube(fixed, [0, .5, 1].map(u => { const w = wingAt(u); return V(w.x, 1.55 + (f < .7 ? .1 : .052) * w.chord, w.lead + w.chord * (1 - f)); }), .022, M.ti, 8);
  add(fixed, loft([0, .2, .4].map(u => { const w = wingAt(u); return foil.slice(2, 16).map(([a, up]) => V(w.x, 1.56 + up * w.chord, w.lead + w.chord * (1 - a))).concat(foil.slice(2, 16).reverse().map(([a, up]) => V(w.x, 1.54 + up * w.chord, w.lead + w.chord * (1 - a)))); })), M.skin);
  for (const u of [0, .34, .67, 1]) { const w = wingAt(u); for (const z of [w.lead - .35, w.lead + w.chord + .35]) { box(fixed, .2, 2.5, .2, M.blue, w.x, 1.25, z); box(fixed, .7, .12, .6, M.dark, w.x, .06, z); box(fixed, .14, .14, .42, M.yellow, w.x, 1.55, z + (z < w.lead ? .2 : -.2)); } box(fixed, .16, .16, w.chord + .9, M.blue, w.x, .75, w.lead + w.chord / 2); }
  for (const z of [4.75]) box(fixed, 11.6, .14, .14, M.blue, -8, 2.45, z);
  sign('WING ASSEMBLY', -8, 3.15, 4.75, 3.6);

  /* ---------- robots ---------- */
  function robot(x, z) {
    const root = group(scene, x, 0, z), yaw = group(root, 0, .55, 0), sh = group(yaw, 0, .62, 0), L1 = 1.5, L2 = 1.45;
    soft(root, 1.1, .3, 1.1, M.dark, 0, .2, 0); cyl(root, .44, .5, .24, M.machine, 0, .46, 0);
    cyl(yaw, .36, .4, .26, M.orange, 0, .1, 0); soft(yaw, .5, .56, .52, M.orange, 0, .42, 0, .16); soft(yaw, .42, .34, .34, M.dark, -.34, .55, 0, .08);
    const hub = (g, rad, len) => { cyl(g, rad, rad, len, M.dark, 0, 0, 0, PI / 2); cyl(g, rad * .5, rad * .5, len + .06, M.alu, 0, 0, 0, PI / 2); for (let i = 0; i < 6; i++) cyl(g, .022, .022, len + .09, M.ti, Math.cos(i * PI / 3) * rad * .72, Math.sin(i * PI / 3) * rad * .72, 0, PI / 2, 0, 0, 8); };
    hub(sh, .28, .72); soft(sh, .32, L1, .28, M.orange, 0, L1 / 2, .06, .13); tube(sh, [V(-.22, .1, .25), V(-.34, .8, .28), V(-.2, L1 - .1, .25)], .035, M.black);
    const el = group(sh, 0, L1, 0); hub(el, .22, .58); soft(el, L2 * .62, .3, .3, M.orange, L2 * .28, 0, 0, .14); cyl(el, .11, .13, L2 * .5, M.orange, L2 * .72, 0, 0, 0, 0, PI / 2);
    const wr = group(el, L2, 0, 0); hub(wr, .12, .32); cyl(wr, .08, .08, .28, M.dark, 0, -.14, 0); cyl(wr, .14, .14, .24, M.alu, 0, -.34, 0); cyl(wr, .03, .012, .3, M.ti, 0, -.56, 0, 0, 0, 0, 10);
    const reach = t => {
      const dx = t.x - root.position.x, dz = t.z - root.position.z, rad = Math.hypot(dx, dz), h = t.y + .7 - 1.17;
      yaw.rotation.y = Math.atan2(-dz, dx);
      const d = THREE.MathUtils.clamp(Math.hypot(rad, h), .5, L1 + L2 - .02), bend = Math.acos(THREE.MathUtils.clamp((d * d - L1 * L1 - L2 * L2) / (2 * L1 * L2), -1, 1));
      sh.rotation.z = Math.atan2(h, rad) + Math.atan2(L2 * Math.sin(bend), L1 + L2 * Math.cos(bend)) - PI / 2;
      el.rotation.z = PI / 2 - bend; wr.rotation.z = -(sh.rotation.z + el.rotation.z);
    };
    return {root, reach};
  }
  for (const z of [9.55, 9.95]) box(fixed, 12.4, .1, .1, M.ti, -8, .06, z);
  for (let x = -14; x <= -2; x += .7) box(fixed, .2, .05, .7, M.dark, x, .03, 9.75);
  const drill = robot(-10.5, 9.75), drill2 = robot(-5.2, 9.75);
  const spark = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(60 * 3), 3)), new THREE.PointsMaterial({color: '#ffd27a', size: .09, blending: THREE.AdditiveBlending, depthWrite: false}));
  spark.frustumCulled = false; scene.add(spark);

  /* ---------- 5-axis gantry mill ---------- */
  box(fixed, 3.4, .55, 12.6, M.dark, 16.4, .28, -1); box(fixed, 2.6, .12, 11.6, M.ti, 16.4, .6, -1);
  for (let z = -6.4; z <= 4.4; z += .9) box(fixed, 2.6, .03, .08, M.dark, 16.4, .67, z);
  add(fixed, loft([-6, -1, 4].map((z, i) => { const c = 2.3 - i * .35; return foil.map(([a, u]) => V(15.3 + a * c, .82 + u * c * .5, z)); })), M.alu);
  for (let z = -5.5; z < 3.5; z += 1.1) for (const x of [15.15, 17.7]) box(fixed, .25, .24, .3, M.yellow, x, .76, z);
  for (const x of [14.35, 18.45]) { box(fixed, .35, .35, 12.8, M.machine, x, .5, -1); box(fixed, .1, .06, 12.8, M.alu, x, .71, -1); }
  const gantry = group(scene, 16.4, 0, -1);
  for (const x of [-2.05, 2.05]) { soft(gantry, .7, 3, 1.1, M.machine, x, 2.2, 0, .14); box(gantry, .72, .2, 1.12, M.blue, x, 1.1, 0); soft(gantry, .8, .4, 1.5, M.dark, x, .9, 0, .1); }
  soft(gantry, 4.9, .7, .9, M.machine, 0, 3.75, 0, .14); box(gantry, 4.2, .08, .06, M.ti, 0, 3.95, .47); box(gantry, 4.2, .08, .06, M.ti, 0, 3.55, .47);
  tube(gantry, [V(-1.9, 4.15, 0), V(-.8, 4.55, .1), V(.4, 4.15, .2)], .08, M.black); box(gantry, .5, .32, .04, M.screen, 2.05, 2.5, .57); cyl(gantry, .09, .09, .2, M.green, 2.05, 3.85, .2);
  const head = group(gantry, 0, 0, .6);
  soft(head, .75, 1.5, .5, M.blue, 0, 3.3, .05, .12); cyl(head, .24, .24, .7, M.machine, 0, 2.3, .05); cyl(head, .3, .3, .16, M.dark, 0, 1.92, .05); cyl(head, .1, .14, .3, M.alu, 0, 1.7, .05); cyl(head, .035, .035, .42, M.ti, 0, 1.36, .05, 0, 0, 0, 10);

  /* CNC cells along the back wall */
  function cnc(x, z) {
    soft(fixed, 3.2, 2.5, 2, M.machine, x, 1.3, z, .18); box(fixed, 3.22, .25, 2.02, M.blue, x, .18, z);
    box(fixed, 1.7, 1.25, .08, M.glass, x - .45, 1.5, z + 1.0); box(fixed, .05, 1.25, .1, M.alu, x - .45, 1.5, z + 1.03); box(fixed, .5, .06, .1, M.alu, x - .2, 1.35, z + 1.06);
    box(fixed, .65, 1.1, .12, M.dark, x + 1.05, 1.5, z + 1.02); box(fixed, .5, .36, .03, M.screen, x + 1.05, 1.75, z + 1.1); for (let i = 0; i < 6; i++) box(fixed, .07, .07, .03, i ? M.alu : M.red, x + .86 + (i % 3) * .18, 1.3 - Math.floor(i / 3) * .15, z + 1.1);
    cyl(fixed, .05, .05, .4, M.dark, x + 1.3, 2.75, z); cyl(fixed, .1, .1, .18, M.green, x + 1.3, 3.0, z);
  }
  for (const x of [8.4, 12.2, 16, 19.8]) cnc(x, -13.4);

  /* ---------- racks, benches, gear shop, parts ---------- */
  function rack(x, z) {
    for (const dx of [-1.6, 0, 1.6]) for (const dz of [-.45, .45]) box(fixed, .1, 3.2, .1, M.blue, x + dx, 1.6, z + dz);
    [.45, 1.35, 2.25, 3.15].forEach((y, lvl) => { box(fixed, 3.4, .07, 1.05, M.yellow, x, y, z); if (lvl === 3) return; if (lvl === 0) for (let i = 0; i < 4; i++) soft(fixed, .62, .5, .8, i % 2 ? M.steelBlue : M.dark, x - 1.2 + i * .8, y + .3, z, .05); else if (lvl === 1) for (let i = 0; i < 7; i++) box(fixed, 3.2, .05, .06, i % 2 ? M.alu : M.primer, x, y + .08 + (i % 3) * .07, z - .4 + i * .13); else for (let i = 0; i < 6; i++) torus(fixed, .3, .035, i % 2 ? M.alu : M.primer, x - 1.35 + i * .54, y + .34, z, 0, PI / 2, 0); });
  }
  for (const x of [-20, -16, -12]) rack(x, -13.4);
  function bench(x, z, ry = 0) { soft(fixed, 1.8, .1, .8, M.ti, x, .9, z, .03, ry); soft(fixed, 1.6, .7, .65, M.red, x, .48, z, .05, ry); for (let i = 0; i < 4; i++) box(fixed, 1.3, .02, .02, M.alu, x + Math.sin(ry) * .34, .25 + i * .15, z + Math.cos(ry) * .34, 0, ry); box(fixed, .5, .34, .05, M.screen, x, 1.2, z - .2, -.2, ry); cyl(fixed, .09, .11, .2, M.blue, x + .6, 1.05, z); box(fixed, .35, .12, .25, M.yellow, x - .55, 1.01, z); }
  bench(-11.5, 1.9); bench(-.2, 3.1); bench(11.2, 4.5, -PI / 2); bench(-16.5, 6.5, PI / 2); bench(9.5, -9.4);
  /* landing gear shop */
  for (const z of [-4.8, -2, .8]) { box(fixed, 1.6, .16, 1.2, M.yellow, -18, .1, z); cyl(fixed, .15, .15, 1.7, M.alu, -18, 1.45, z); cyl(fixed, .2, .2, .55, M.white, -18, 2.05, z); cyl(fixed, .09, .09, 1.3, M.ti, -18, .75, z, PI / 2); for (const s of [-.5, .5]) { torus(fixed, .42, .17, M.black, -18, .75, z + s); cyl(fixed, .28, .28, .24, M.alu, -18, .75, z + s, PI / 2); } beam(fixed, V(-18, 2.3, z), V(-17, 1.1, z), .1, M.alu); box(fixed, .1, 2.4, .1, M.blue, -19, 1.2, z); box(fixed, 1, .1, .1, M.blue, -18.5, 2.4, z); }
  sign('LANDING GEAR', -18, 3.4, -5.6, 3.4);
  /* fuselage skin panels on trolleys */
  for (const [x, z, mat] of [[14.5, 10, M.primer], [-.6, 9.6, M.skin]]) { for (const dx of [-1.2, 1.2]) { box(fixed, .12, 1.7, 1.2, M.blue, x + dx, .9, z); for (const dz of [-.5, .5]) cyl(fixed, .12, .12, .1, M.black, x + dx, .1, z + dz, PI / 2); } const arc = a => Array.from({length: 16}, (_, i) => V(0, Math.cos(-.8 + i / 15 * 1.6) * a, Math.sin(-.8 + i / 15 * 1.6) * a)); add(fixed, loft([-1.6, 1.6].map(px => arc(1.5).concat(arc(1.44).reverse()).map(p => V(x + px, p.y + .25, z + p.z)))), mat); }
  for (let i = 0; i < 22; i++) { const x = -22 + (i % 2) * .7, z = 5 + Math.floor(i / 2) * .7; if (z < 11) soft(fixed, .6, .5, .6, i % 3 ? M.steelBlue : M.wall, x, .26, z, .06); }

  /* ---------- overhead crane carrying a tailplane ---------- */
  for (const z of [-9.8, 1.6]) { box(fixed, 36, .35, .28, M.steelBlue, 0, 10.1, z); for (const x of [-18, 18]) box(fixed, .3, 10, .3, M.steelBlue, x, 5, z); }
  const crane = group(scene, -6, 0, 0);
  for (const dx of [-.4, .4]) box(crane, .28, .5, 11.8, M.yellow, dx, 10.45, -4.1);
  for (let z = -9.6; z < 1.4; z += 1) beam(crane, V(-.4, 10.45, z), V(.4, 10.45, z + .9), .06, M.yellow);
  soft(crane, 1.2, .5, 1, M.dark, 0, 10.9, -1.2, .1);
  const hook = group(crane, 0, 0, -1.2);
  for (const s of [-.25, .25]) box(hook, .03, 2.4, .03, M.ti, s, 9.2, 0);
  soft(hook, .7, .4, .35, M.yellow, 0, 7.95, 0, .1); torus(hook, .2, .05, M.dark, 0, 7.6, 0, 0, 0, PI, PI * 1.5);
  for (const s of [-1, 1]) beam(hook, V(0, 7.45, 0), V(s * 1.6, 6.45, 0), .035, M.ti);
  add(hook, loft([[-2.6, 1.0], [0, 1.5], [2.6, 1.0]].map(([x, c]) => foil.map(([a, u]) => V(x, 6.35 + u * c, -c / 2 + a * c)))), M.primer);

  /* ---------- people ---------- */
  const limb = (g, a, b, r0, r1, mat) => {
    const d = b.clone().sub(a), q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.clone().normalize()), e = new THREE.Euler().setFromQuaternion(q), m = a.clone().add(b).multiplyScalar(.5);
    add(g, new THREE.CylinderGeometry(r1, r0, d.length(), 10), mat, m.x, m.y, m.z, e.x, e.y, e.z); ball(g, r1, mat, b.x, b.y, b.z);
  };
  function person(x, z, face = 0, y = 0, vest = M.vest) {
    const g = group(scene, x, y, z); g.rotation.y = face;
    for (const s of [-1, 1]) {
      limb(g, V(s * .09, .92, 0), V(s * .105, .5, .015), .082, .058, M.cloth); limb(g, V(s * .105, .5, .015), V(s * .115, .09, -.005), .058, .042, M.cloth);
      soft(g, .11, .09, .27, M.black, s * .115, .045, .045, .035);
      limb(g, V(s * .2, 1.43, 0), V(s * .265, 1.14, .01), .056, .042, M.cloth); limb(g, V(s * .265, 1.14, .01), V(s * .27, .9, .1), .042, .03, M.cloth); ball(g, .036, M.face, s * .272, .86, .115);
    }
    add(g, cached('hips', () => new THREE.CylinderGeometry(.155, .15, .18, 16)), M.cloth, 0, .97, 0, 0, 0, 0, 1, 1, .68);
    add(g, cached('chest', () => lathe([[.001, 1.04], [.15, 1.05], [.155, 1.18], [.19, 1.33], [.2, 1.42], [.15, 1.49], [.06, 1.52], [.001, 1.52]], 20)), vest, 0, 0, 0, 0, 0, 0, 1, 1, .66);
    torus(g, .158, .012, M.alu, 0, 1.14, 0, PI / 2); 
    cyl(g, .048, .055, .09, M.face, 0, 1.55, 0); ball(g, .095, M.face, 0, 1.66, 0, .92, 1.12, .98);
    add(g, cached('hat', () => new THREE.SphereGeometry(.118, 20, 10, 0, TAU, 0, PI / 2)), M.white, 0, 1.69, 0); cyl(g, .13, .13, .014, M.white, 0, 1.69, .012);
    return g;
  }
  const lead = person(-6.3, 3.3, .2); person(-12.6, 2.8, 2.6); person(-5, AZ + 2.45, PI, 2.1); person(5.2, AZ + 2.4, PI, 2.2, M.orange);
  person(9.3, 6.5, -1.9); person(2.1, 6.4, 2.4, 0, M.orange); person(13.4, 2.2, 1.7); person(-16.6, -1.8, -1.6); person(-1.3, -.4, 2.7); person(10.8, -10.8, PI);
  const walker = person(0, 2.3, PI / 2, 0, M.orange);

  /* ---------- transfer cart with a fan assembly ---------- */
  const agv = group(scene, 0, 0, 12.2);
  soft(agv, 2.4, .42, 1.5, M.blue, 0, .42, 0, .16); box(agv, 2.1, .08, 1.3, M.dark, 0, .66, 0);
  for (const x of [-.8, .8]) for (const z of [-.72, .72]) cyl(agv, .2, .2, .16, M.black, x, .2, z, PI / 2);
  cyl(agv, .1, .1, .16, M.yellow, 1.05, .76, .55); cyl(agv, .72, .72, .18, M.ti, 0, .8, 0, 0, 0, 0, 36);
  for (let i = 0; i < 20; i++) { const a = i / 20 * TAU; box(agv, .46, .26, .025, M.alu, Math.cos(a) * .44, 1.0, Math.sin(a) * .44, .5, -a, 0); }
  cyl(agv, .12, .22, .42, M.dark, 0, 1.08, 0);

  /* ---------- merge, then draw the Vision version from the same geometry ---------- */
  const meshes = [], lines = [];
  const lineMat = new THREE.LineBasicMaterial({color: '#4f7ff5', transparent: true, opacity: .75});
  const ghost = new THREE.MeshBasicMaterial({color: '#0a1540', polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1});
  for (const g of groups) for (const [mat, list] of g.userData.parts) {
    const geo = mergeGeometries(list, false); list.forEach(n => n.dispose());
    const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = mesh.receiveShadow = true; mesh.userData.solid = mat; g.add(mesh); meshes.push(mesh);
    const l = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 34), lineMat); l.visible = false; mesh.add(l); lines.push(l);
  }
  const grid = new THREE.GridHelper(120, 80, '#1c3891', '#122768'); grid.position.y = .006; grid.visible = false; scene.add(grid);
  function mode(vision) {
    for (const m of meshes) m.material = vision ? ghost : m.userData.solid;
    for (const l of lines) l.visible = vision;
    floor.material = vision ? ghost : floorMat;
    signs.forEach(s => s.material.color.set(vision ? '#5d7fd0' : '#ffffff'));
    grid.visible = vision; spark.visible = !vision; if (mirror) mirror.visible = !vision;
    scene.background = vision ? bgVision : bgFeed; scene.fog.color.copy(scene.background);
  }

  /* ---------- detections ---------- */
  const host = stage.querySelector('.dets'), event = stage.querySelector('.event');
  const area = (a, b) => { const bb = new THREE.Box3(V(...a), V(...b)); return () => bb; };
  const of = obj => { const bb = new THREE.Box3(); return () => bb.setFromObject(obj); };
  const still_ = obj => { const bb = new THREE.Box3().setFromObject(obj); return () => bb; };
  let walking = true;
  const tracked = [
    [still_(lead), 'PPE check: helmet and vest', ['all', 'wing']],
    [area([-11, 1.6, AZ - 1.6], [11, 8.4, AZ + 1.6]), 'Airframe at station 1', ['all', 'air']],
    [area([-13.6, .6, 5.1], [-2.4, 2.4, 9]), 'Wing box: drilling', ['all', 'wing']],
    [area([2.2, .3, 3.3], [5.4, 2.8, 5.9]), 'Engine on stand', ['all', 'engine']],
    [area([6.3, .3, 6], [9.9, 2.8, 8.6]), 'Engine core open', ['engine']],
    [of(gantry), 'Gantry mill: running', ['all', 'mill']],
    [of(hook.children[0]), 'Crane load: keep clear', ['all', 'air']],
    [of(agv), 'Transfer cart: moving', ['all', 'engine', 'wing']],
    [of(walker), 'Person on walkway', ['all', 'engine', 'wing']],
    [area([-19, 0, -5.6], [-17, 2.5, 1.5]), 'Landing gear: 3 units', ['all']],
  ].map(([bounds, label, views]) => { const el = document.createElement('div'); el.className = 'box'; el.innerHTML = `<span>${label}</span>`; host.appendChild(el); return {bounds, label, views, el}; });
  const c = V();
  let shown = [];
  function detect(w, h) {
    shown = [];
    for (const d of tracked) {
      const bb = d.bounds(); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, behind = false;
      for (let i = 0; i < 8; i++) {
        c.set(i & 1 ? bb.max.x : bb.min.x, i & 2 ? bb.max.y : bb.min.y, i & 4 ? bb.max.z : bb.min.z).project(cam);
        if (c.z > 1) behind = true;
        const x = (c.x + 1) / 2 * w, y = (1 - c.y) / 2 * h; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      const on = !behind && d.views.includes(view) && x1 > 0 && x0 < w && y1 > 0 && y0 < h;
      d.el.hidden = !on; if (!on) continue;
      shown.push(d); d.el.style.transform = `translate(${x0 | 0}px,${y0 | 0}px)`; d.el.style.width = (x1 - x0 | 0) + 'px'; d.el.style.height = (y1 - y0 | 0) + 'px';
    }
  }

  /* ---------- camera: named views, drag to look around ---------- */
  const VIEWS = {
    all: [V(1.2, 1.6, -.2), 50, .32, .44], air: [V(-.6, 2.8, -4), 30, .12, .4], wing: [V(-8, 1.4, 7), 19, .2, .5],
    engine: [V(5.6, 1.5, 6), 16, -.45, .3], mill: [V(16, 1.8, -1.5), 23, -.7, .42],
  };
  const tabs = [...stage.querySelectorAll('[data-view]')], order = tabs.map(t => t.dataset.view);
  let view = 'all', touring = !still && location.hash !== '#shot', since = 0, oy = 0, op = 0, shift = 0;
  const target = VIEWS.all[0].clone(); let dist = 64, az = .7, elv = .56;
  function go(v) { view = v; since = 0; oy = op = 0; tabs.forEach(t => t.setAttribute('aria-pressed', t.dataset.view === v)); kick(); }
  tabs.forEach(t => t.addEventListener('click', () => { touring = false; go(t.dataset.view); }));

  const wide = () => stage.clientWidth > 900;
  let pos = wide() ? 46 : 50, held = false, drag = null;
  const range = stage.querySelector('input'), handle = stage.querySelector('.cut'), port = stage.querySelector('.port');
  const setPos = v => { pos = THREE.MathUtils.clamp(v, 0, 100); stage.style.setProperty('--pos', pos + '%'); range.value = pos; };
  range.addEventListener('input', () => { held = true; setPos(+range.value); kick(); });
  setPos(pos);
  port.addEventListener('pointerdown', e => {
    if (e.target.closest('.views')) return;
    const b = port.getBoundingClientRect(), onCut = Math.abs(e.clientX - b.left - b.width * pos / 100) < 30;
    drag = {cut: onCut, x: e.clientX, y: e.clientY}; if (onCut) held = true; else touring = false;
    port.setPointerCapture(e.pointerId);
  });
  port.addEventListener('pointermove', e => {
    const b = port.getBoundingClientRect();
    port.style.cursor = drag?.cut || Math.abs(e.clientX - b.left - b.width * pos / 100) < 30 ? 'ew-resize' : 'grab';
    if (!drag) return;
    if (drag.cut) setPos((e.clientX - b.left) / b.width * 100);
    else { oy = THREE.MathUtils.clamp(oy - (e.clientX - drag.x) * .004, -1.1, 1.1); op = THREE.MathUtils.clamp(op + (e.clientY - drag.y) * .002, -.22, .4); drag.x = e.clientX; drag.y = e.clientY; }
    kick();
  });
  for (const t of ['pointerup', 'pointercancel']) port.addEventListener(t, () => drag = null);

  let W = 0, H = 0, frames = 0;
  const composer = new EffectComposer(r, new THREE.WebGLRenderTarget(1, 1, {type: THREE.HalfFloatType, samples: 4}));
  composer.setPixelRatio(r.getPixelRatio());
  composer.addPass(new RenderPass(scene, cam));
  if (!small) { const ao = new GTAOPass(scene, cam, 2, 2); ao.updateGtaoMaterial({radius: .9, distanceExponent: 1.4, thickness: 1.2, scale: 1.2, samples: 12}); ao.blendIntensity = .95; composer.addPass(ao); }
  composer.addPass(new OutputPass());
  function size() { W = port.clientWidth; H = port.clientHeight; r.setSize(W, H, false); composer.setSize(W, H); cam.aspect = W / H; cam.updateProjectionMatrix(); }

  const at = V(), tmp = V(), sp = spark.geometry.attributes.position;
  const CUT_X = [-13, -11.4, -9.8, -8.2];
  function work(t) {
    /* drilling: each arm steps along the wing box */
    [drill, drill2].forEach((d, n) => {
      const step = t / 2.4 + n * .5, k = step % 1, i = Math.floor(step) % 4;
      const u = (n ? .52 : .12) + i * .1, w = wingAt(u), dip = k > .25 && k < .75 ? 0 : .35;
      at.set(w.x, 1.55 + .1 * w.chord + dip, w.lead + w.chord * .72);
      d.root.position.x += (w.x + .5 - d.root.position.x) * .08;
      d.reach(at);
      if (!n) for (let p = 0; p < 60; p++) { const a = p * 2.4, l = ((t * 2.2 + p * .137) % 1); sp.setXYZ(p, at.x + Math.cos(a) * l * .55, dip ? -5 : at.y + .02 + l * .5 - l * l * .8, at.z + Math.sin(a) * l * .55); }
    });
    sp.needsUpdate = true;
    gantry.position.z = -1 + Math.sin(t * .23) * 4.2;
    head.position.x = Math.sin(t * .9) * .9;
    head.position.y = Math.sin(t * 3) * .03 - .1;
    crane.position.x = -5 + Math.sin(t * .11) * 5;
    hook.position.y = Math.sin(t * .35) * .2;
    const p = (t * .75) % 44; agv.position.x = -22 + p;
    const q = (t * .5) % 24, fwd = q < 12; walker.position.x = -8 + (fwd ? q : 24 - q); walker.rotation.y = fwd ? PI / 2 : -PI / 2; walker.position.y = Math.abs(Math.sin(t * 5.5)) * .04;
  }

  function frame(t, dt) {
    if (!W) return;
    const T = t + 3;
    if (!still) work(T); else if (!frames) work(T);
    if (!held) { /* the full hangar is split in half; close-ups give most of the frame to the camera */
      const want = view === 'all' ? (wide() ? 44 : 50) : 26;
      if (still) setPos(want); else if (t < 2.2) setPos(want * THREE.MathUtils.smoothstep(t, .2, 2.2)); else setPos(pos + (want - pos) * Math.min(1, dt * 3));
    }
    shift += ((view === 'all' || !wide() ? 0 : .11) - shift) * (still || location.hash === '#shot' ? 1 : Math.min(1, dt * 2.2));
    cam.setViewOffset(W, H, -W * shift, 0, W, H);
    since += dt;
    if (touring && since > 7) go(order[(order.indexOf(view) + 1) % order.length]);
    const [tg, d0, a0, e0] = VIEWS[view], fit = Math.max(1, (view === 'all' ? (W > 700 ? 1.9 : 1.15) : 1.3) / cam.aspect);
    const k = still || location.hash === '#shot' ? 1 : 1 - Math.exp(-dt * 2.2);
    target.lerp(tg, k); dist += (d0 * fit - dist) * k; az += (a0 + oy + (still ? 0 : Math.sin(t * .13) * .05) - az) * (drag ? Math.max(k, .3) : k); elv += (e0 + op - elv) * (drag ? Math.max(k, .3) : k);
    cam.position.set(Math.sin(az) * Math.cos(elv) * dist, Math.sin(elv) * dist, Math.cos(az) * Math.cos(elv) * dist).add(target);
    cam.lookAt(target); scene.fog.near = dist + 18; scene.fog.far = dist + 95; cam.updateMatrixWorld(); scene.updateMatrixWorld();
    const cut = Math.round(W * pos / 100);
    r.setScissorTest(false);
    mode(false); if (frames % 3 === 0) r.shadowMap.needsUpdate = true; composer.render(dt);
    if (cut > 0) { mode(true); r.setScissorTest(true); r.setScissor(0, 0, cut, H); r.render(scene, cam); r.setScissorTest(false); }
    mode(false);
    detect(W, H);
    if (shown.length) { const hot = shown[Math.floor(t / 1.6) % shown.length]; tracked.forEach(x => x.el.classList.toggle('hot', x === hot)); if (event.textContent !== hot.label) event.textContent = hot.label; }
    frames++;
  }
  const kick = loop(stage, frame);
  new ResizeObserver(() => { size(); kick(); }).observe(port);
  size(); go('all');
  if (still) { setInterval(kick, 400); }
  const clock = stage.querySelector('.clock'), tick = () => clock.textContent = new Date().toLocaleTimeString('en-GB');
  tick(); setInterval(tick, 1000);
  stage.classList.add('live');
}
