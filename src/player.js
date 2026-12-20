// Local player: movement, jumping, collision and the third-person camera.
import * as THREE from 'three';
import { makeAvatar } from './avatar.js';

const WALK = 4.6, SPRINT = 9.5, GRAVITY = 24, JUMP = 8, RADIUS = 0.4;

export class Player {
  constructor(world, camera, look) {
    this.world = world;
    this.camera = camera;
    this.avatar = makeAvatar(look);
    this.pos = new THREE.Vector3(world.spawn.x, 0, world.spawn.z);
    this.vy = 0;
    this.facing = Math.PI; // avatar yaw (0 faces +z / south)
    this.camYaw = 0; // camera sits south of you, looking north toward Baker
    this.camPitch = 0.28;
    this.camDist = 7;
    this.speed = 0;
    this.onGround = true;
    this._camPos = new THREE.Vector3();
    this.avatar.root.position.copy(this.pos);
  }

  look(dx, dy) {
    this.camYaw -= dx * 0.0028;
    this.camPitch = Math.max(-0.35, Math.min(1.35, this.camPitch + dy * 0.0024));
  }

  zoom(delta) {
    this.camDist = Math.max(2.5, Math.min(40, this.camDist * (1 + Math.sign(delta) * 0.12)));
  }

  teleport(x, z) {
    this.pos.set(x, 0, z);
    this.vy = 0;
    this.world.collide(this.pos, RADIUS);
  }

  update(dt, input) {
    // Movement relative to the camera.
    let fx = 0, fz = 0;
    if (input.forward) fz -= 1;
    if (input.back) fz += 1;
    if (input.left) fx -= 1;
    if (input.right) fx += 1;
    const len = Math.hypot(fx, fz);
    const target = len ? (input.sprint ? SPRINT : WALK) : 0;
    this.speed += (target - this.speed) * Math.min(1, dt * 10);
    if (len) {
      // Camera yaw 0 looks toward -z when sitting at +z behind the player.
      const sin = Math.sin(this.camYaw), cos = Math.cos(this.camYaw);
      const wx = (fx * cos + fz * sin) / len;
      const wz = (-fx * sin + fz * cos) / len;
      this.pos.x += wx * this.speed * dt;
      this.pos.z += wz * this.speed * dt;
      const want = Math.atan2(wx, wz);
      let d = want - this.facing;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.facing += d * Math.min(1, dt * 12);
    }

    if (input.jump && this.onGround) { this.vy = JUMP; this.onGround = false; }
    this.vy -= GRAVITY * dt;
    this.pos.y += this.vy * dt;
    if (this.pos.y <= 0) { this.pos.y = 0; this.vy = 0; this.onGround = true; }

    this.world.collide(this.pos, RADIUS);

    this.avatar.root.position.copy(this.pos);
    this.avatar.root.rotation.y = this.facing;
    this.avatar.animate(dt, len ? this.speed : 0, !this.onGround);
    this.updateCamera(dt);
  }

  updateCamera(dt) {
    const target = new THREE.Vector3(this.pos.x, this.pos.y + 1.6, this.pos.z);
    const cp = Math.cos(this.camPitch);
    const want = new THREE.Vector3(
      target.x + Math.sin(this.camYaw) * cp * this.camDist,
      target.y + Math.sin(this.camPitch) * this.camDist,
      target.z + Math.cos(this.camYaw) * cp * this.camDist,
    );
    // Pull the camera in if it would end up inside a building.
    const steps = 12;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const x = target.x + (want.x - target.x) * t, z = target.z + (want.z - target.z) * t;
      const y = target.y + (want.y - target.y) * t;
      const s = this.world.solidAt(x, z, 0.3);
      if (s && !s.water && y < s.h + 0.5) {
        const tt = Math.max(0.15, (i - 1) / steps);
        want.lerpVectors(target, want, tt);
        break;
      }
    }
    want.y = Math.max(0.4, want.y);
    this._camPos.lerp(want, this._camPos.lengthSq() === 0 ? 1 : Math.min(1, dt * 14));
    this.camera.position.copy(this._camPos);
    this.camera.lookAt(target);
  }

  get state() {
    return { x: this.pos.x, y: this.pos.y, z: this.pos.z, ry: this.facing, sp: this.speed, air: !this.onGround };
  }
}
