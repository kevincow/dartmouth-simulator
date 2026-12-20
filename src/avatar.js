// Blocky low-poly character used for you and for other players.
import * as THREE from 'three';

export const SHIRTS = ['#00693e', '#ffffff', '#1f2a44', '#c8102e', '#3b3b3b', '#f2a900', '#6c3d91', '#2f80c8', '#e86a92'];
export const SKINS = ['#f3d2b3', '#e0ac85', '#c68863', '#8d5a3b', '#5b3a29'];
export const HAIRS = ['#2b1d14', '#5a3a22', '#a8743c', '#e3c27a', '#1a1a1a', '#8a8a8a'];

export function makeAvatar(look = {}) {
  const shirt = new THREE.MeshLambertMaterial({ color: look.shirt || SHIRTS[0] });
  const skin = new THREE.MeshLambertMaterial({ color: look.skin || SKINS[0] });
  const hair = new THREE.MeshLambertMaterial({ color: look.hair || HAIRS[0] });
  const pants = new THREE.MeshLambertMaterial({ color: '#2b3140' });
  const shoes = new THREE.MeshLambertMaterial({ color: '#222222' });

  const root = new THREE.Group();
  const body = new THREE.Group(); // everything that bobs while walking
  root.add(body);

  const box = (w, h, d, mat) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.castShadow = true;
    return m;
  };
  const limb = (x, y, w, h, mat, footMat) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0);
    const m = box(w, h, w + 0.04, mat);
    m.position.y = -h / 2;
    pivot.add(m);
    if (footMat) {
      const f = box(w + 0.02, 0.1, w + 0.14, footMat);
      f.position.set(0, -h + 0.05, 0.05);
      pivot.add(f);
    }
    body.add(pivot);
    return pivot;
  };

  const legL = limb(-0.13, 0.86, 0.2, 0.86, pants, shoes);
  const legR = limb(0.13, 0.86, 0.2, 0.86, pants, shoes);
  const torso = box(0.52, 0.66, 0.3, shirt);
  torso.position.y = 1.19;
  body.add(torso);
  const armL = limb(-0.35, 1.48, 0.15, 0.62, shirt);
  const armR = limb(0.35, 1.48, 0.15, 0.62, shirt);
  for (const arm of [armL, armR]) {
    const hand = box(0.13, 0.12, 0.13, skin);
    hand.position.y = -0.66;
    arm.add(hand);
  }
  const head = box(0.36, 0.36, 0.36, skin);
  head.position.y = 1.72;
  body.add(head);
  const hairTop = box(0.4, 0.12, 0.4, hair);
  hairTop.position.y = 1.93;
  body.add(hairTop);
  const hairBack = box(0.4, 0.24, 0.1, hair);
  hairBack.position.set(0, 1.8, -0.16);
  body.add(hairBack);
  // eyes so you can tell which way someone faces
  const eyeMat = new THREE.MeshBasicMaterial({ color: '#1b1b1b' });
  for (const x of [-0.08, 0.08]) {
    const e = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 0.02), eyeMat);
    e.position.set(x, 1.75, 0.185);
    body.add(e);
  }

  let phase = 0;
  return {
    root,
    setLook(l) {
      if (l.shirt) shirt.color.set(l.shirt);
      if (l.skin) skin.color.set(l.skin);
      if (l.hair) hair.color.set(l.hair);
    },
    // speed in m/s; airborne freezes the walk cycle into a jump pose.
    animate(dt, speed, airborne = false) {
      const amt = Math.min(1, speed / 4.5);
      phase += dt * (4 + speed * 1.6);
      const swing = airborne ? 0.5 : Math.sin(phase) * 0.75 * amt;
      legL.rotation.x = swing;
      legR.rotation.x = airborne ? -0.3 : -swing;
      armL.rotation.x = airborne ? -2.4 : -swing * 0.9;
      armR.rotation.x = airborne ? -2.4 : swing * 0.9;
      body.position.y = airborne ? 0 : Math.abs(Math.sin(phase)) * 0.06 * amt;
    },
    dispose() {
      root.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
      for (const m of [shirt, skin, hair, pants, shoes, eyeMat]) m.dispose();
    },
  };
}
