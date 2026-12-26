import * as THREE from 'three';

export const still = matchMedia('(prefers-reduced-motion:reduce)').matches;
export function renderer(canvas) {
  const r = new THREE.WebGLRenderer({canvas, antialias: true, powerPreference: 'high-performance'});
  r.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  r.toneMapping = THREE.ACESFilmicToneMapping;
  return r;
}
/* reflections come from a dim hangar with bright strip lights overhead */
export function environment(r, scene, k) {
  const room = new THREE.Scene();
  const panel = (w, h, d, c, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({color: c})); m.position.set(x, y, z); room.add(m); };
  const shell = new THREE.Mesh(new THREE.BoxGeometry(40, 20, 40), new THREE.MeshBasicMaterial({color: new THREE.Color(.16, .18, .22), side: THREE.BackSide})); shell.position.y = 8; room.add(shell);
  for (let x = -14; x <= 14; x += 7) for (let z = -12; z <= 12; z += 8) panel(3.6, .2, 1.1, new THREE.Color(7, 6.8, 6.4), x, 16, z);
  panel(.2, 3, 26, new THREE.Color(1.6, 2, 2.7), -19.5, 9, 0); panel(26, 3, .2, new THREE.Color(1.8, 1.8, 1.9), 0, 9, -19.5);
  panel(40, .2, 40, new THREE.Color(.22, .23, .25), 0, -1.8, 0);
  const p = new THREE.PMREMGenerator(r);
  scene.environment = p.fromScene(room, .02).texture;
  scene.environmentIntensity = k;
}
/* run `frame` only while the element is on screen */
export function loop(el, frame) {
  let seen = false, raf = 0, last = 0, t = 0;
  const step = now => {
    raf = 0;
    const dt = Math.max(0, Math.min(.05, (now - last) / 1000));
    last = now; t += dt; frame(t, dt);
    if (seen && !still) raf = requestAnimationFrame(step);
  };
  const kick = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); } };
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) kick(); }).observe(el);
  return kick;
}
