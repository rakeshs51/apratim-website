// Source of assets/scene.js. Build: npm i three@0.170.0 esbuild; esbuild scene.src.js --bundle --minify --format=esm --outfile=scene.js
import * as THREE from 'three';
import {renderer, environment, loop, still} from './common.js';
import {factory} from './hangar.js';

const V3 = THREE.Vector3;
const std = (color, o = {}) => new THREE.MeshStandardMaterial({color, roughness: .45, metalness: .1, ...o});

/* ---------- a fan rotor that goes from drawing to metal as you scroll ---------- */
function rotor(stage) {
  const canvas = stage.querySelector('canvas'), r = renderer(canvas);
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#050c26');
  environment(r, scene, .9);
  const cam = new THREE.PerspectiveCamera(30, 1, .1, 60);
  const key = new THREE.DirectionalLight('#ffffff', 2); key.position.set(4, 5, 6);
  const rim = new THREE.DirectionalLight('#3f7bff', 4); rim.position.set(-6, -1, -3);
  scene.add(key, rim);

  const ti = std('#aeb6c6', {metalness: 1, roughness: .26, side: THREE.DoubleSide, transparent: true});
  const hubMat = std('#7d8698', {metalness: 1, roughness: .34, transparent: true});
  const line = new THREE.LineBasicMaterial({color: '#6d9bff', transparent: true});

  /* one twisted, swept, cambered blade */
  const NU = 28, NV = 14, R0 = .82, R1 = 2.55;
  const blade = (() => {
    const pos = [], idx = [];
    for (const side of [1, -1]) {
      const base = pos.length / 3;
      for (let i = 0; i <= NU; i++) {
        const u = i / NU, rad = R0 + (R1 - R0) * u;
        const chord = .62 + .28 * Math.sin(u * Math.PI * .8), stagger = .55 + .55 * u;
        for (let j = 0; j <= NV; j++) {
          const v = j / NV - .5;
          const s = v * chord + .24 * u * u;
          const thick = side * .022 * (1 - u * .6) * (1 - 4 * v * v);
          const camber = .11 * (1 - 4 * v * v) * (1 - u * .5) + thick;
          const tang = s * Math.cos(stagger) - camber * Math.sin(stagger);
          const axial = s * Math.sin(stagger) + camber * Math.cos(stagger);
          const a = tang / rad;
          pos.push(Math.cos(a) * rad, Math.sin(a) * rad, axial);
        }
      }
      for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
        const p = base + i * (NV + 1) + j, q = p + NV + 1;
        side > 0 ? idx.push(p, q, p + 1, p + 1, q, q + 1) : idx.push(p, p + 1, q, p + 1, q + 1, q);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx); g.computeVertexNormals(); return g;
  })();
  const wheel = new THREE.Group(); scene.add(wheel);
  const edges = new THREE.EdgesGeometry(blade, 25);
  const N = 22;
  for (let i = 0; i < N; i++) {
    const m = new THREE.Mesh(blade, ti), l = new THREE.LineSegments(edges, line);
    m.rotation.z = l.rotation.z = i / N * Math.PI * 2; wheel.add(m, l);
  }
  const lathe = pts => { const g = new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 96); g.rotateX(Math.PI / 2); return g; };
  for (const g of [
    lathe([[.001, 1.12], [.12, 1.08], [.3, .95], [.5, .72], [.66, .46], [.76, .24], [.8, .12]]),
    lathe([[.8, .12], [.9, .1], [.9, -.42], [.78, -.5], [.34, -.5], [.34, -.62], [.001, -.62]]),
  ]) {
    wheel.add(new THREE.Mesh(g, hubMat), new THREE.LineSegments(new THREE.EdgesGeometry(g, 20), line));
  }
  for (const rad of [2.66, 2.72]) wheel.add(new THREE.Mesh(new THREE.TorusGeometry(rad, .006, 8, 160), new THREE.MeshBasicMaterial({color: '#3d68c9'})));

  const marks = [...stage.querySelectorAll('.pin')];
  const anchors = [new V3(-1.8, 1.85, 0), new V3(1.9, 1.7, .1), new V3(0, 0, 1.12), new V3(1.55, -2.0, 0)];
  const tilt = new THREE.Group(); scene.add(tilt); tilt.add(wheel);
  let W = 0, H = 0;
  const v = new V3();
  function size() {
    W = stage.clientWidth; H = stage.clientHeight; r.setSize(W, H, false);
    cam.aspect = W / H; cam.position.set(0, 0, Math.max(12.6, 13.6 / cam.aspect)); cam.lookAt(0, 0, 0); cam.updateProjectionMatrix();
  }
  function frame(t) {
    if (!W) return;
    const b = stage.getBoundingClientRect();
    const p = still ? 1 : THREE.MathUtils.clamp((innerHeight - b.top) / (innerHeight + b.height * .25), 0, 1);
    const solid = THREE.MathUtils.smoothstep(p, .38, .72);
    ti.opacity = hubMat.opacity = .04 + .96 * solid;
    ti.depthWrite = hubMat.depthWrite = solid > .5;
    line.opacity = 1 - solid * .85;
    wheel.rotation.z = -t * .12 - p * 1.4;
    tilt.rotation.set(-.12, -.55 + p * .75, 0);
    r.render(scene, cam);
    tilt.updateMatrixWorld();
    marks.forEach((m, i) => {
      v.copy(anchors[i]).applyMatrix4(tilt.matrixWorld).project(cam);
      m.style.transform = `translate(${(v.x + 1) / 2 * W}px,${(1 - v.y) / 2 * H}px)`;
    });
  }
  const kick = loop(stage, frame);
  new ResizeObserver(() => { size(); kick(); }).observe(stage);
  if (still) addEventListener('scroll', kick, {passive: true});
  size();
  stage.classList.add('live');
}

for (const [sel, build] of [['.stage', factory], ['.rotor', rotor]]) {
  const el = document.querySelector(sel);
  if (el) try { build(el); } catch (e) { console.warn(e); el.classList.add('flat'); }
}
