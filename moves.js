// Body movements made in code, so no animation files are needed.
import * as THREE from "three";

const { sin, abs, max, PI } = Math;
const DEG = PI / 180;
const axis = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };

// Angles in degrees around the avatar's own axes. Negative x swings a limb forward.
// For arms, positive z lifts the left arm sideways and negative z lifts the right.
const wave = (t, seconds) => sin((t / seconds) * 2 * PI);
const updown = (t, seconds) => (1 - Math.cos((t / seconds) * 2 * PI)) / 2;
const gait = (t, period, leg, knee, arm, lift) => {
  const s = wave(t, period), c = sin((t / period) * 2 * PI + PI / 2);
  return { lift: lift * abs(s), bones: {
    LeftUpLeg: { x: -leg * s }, RightUpLeg: { x: leg * s },
    LeftLeg: { x: knee * max(0, c) }, RightLeg: { x: knee * max(0, -c) },
    LeftArm: { x: arm * s }, RightArm: { x: -arm * s } } };
};
export const MOVES = {
  walk: (t) => gait(t, 1.2, 28, 45, 22, 0.02),
  run: (t) => gait(t, 0.7, 45, 80, 40, 0.07),
  march: (t) => gait(t, 1.3, 55, 90, 30, 0),
  jump: (t) => {
    const p = (t % 1.3) / 1.3;
    const crouch = p < 0.3 ? sin((p / 0.3) * PI) : p > 0.75 ? sin(((p - 0.75) / 0.25) * PI) : 0;
    const air = p >= 0.3 && p <= 0.75 ? sin(((p - 0.3) / 0.45) * PI) : 0;
    const legs = { x: -35 * crouch }, knees = { x: 65 * crouch }, feet = { x: -30 * crouch };
    return { lift: 0.3 * air, bones: { LeftUpLeg: legs, RightUpLeg: legs, LeftLeg: knees, RightLeg: knees,
      LeftFoot: feet, RightFoot: feet, LeftArm: { z: 60 * air }, RightArm: { z: -60 * air } } };
  },
  squat: (t) => {
    const k = updown(t, 3);
    const legs = { x: -75 * k }, knees = { x: 105 * k }, feet = { x: -30 * k }, arms = { x: -75 * k };
    return { lift: 0, bones: { Spine: { x: 22 * k }, LeftUpLeg: legs, RightUpLeg: legs, LeftLeg: knees,
      RightLeg: knees, LeftFoot: feet, RightFoot: feet, LeftArm: arms, RightArm: arms } };
  },
  jacks: (t) => {
    const k = updown(t, 1.2);
    return { lift: 0.1 * abs(wave(t, 1.2)), bones: { LeftArm: { z: 140 * k }, RightArm: { z: -140 * k },
      LeftUpLeg: { z: 18 * k }, RightUpLeg: { z: -18 * k } } };
  },
  armraise: (t) => {
    const k = updown(t, 3);
    return { lift: 0, bones: { LeftArm: { z: 80 * k }, RightArm: { z: -80 * k } } };
  },
  dance: (t) => {
    const s = wave(t, 1.4), k = updown(t, 0.7);
    return { lift: 0.04 * k, bones: { Hips: { z: 6 * s, y: 12 * s }, Spine: { z: -10 * s },
      LeftLeg: { x: 25 * k }, RightLeg: { x: 25 * k }, LeftUpLeg: { x: -12 * k }, RightUpLeg: { x: -12 * k },
      LeftArm: { z: 45 + 40 * s, x: -25 }, RightArm: { z: -45 + 40 * s, x: -25 } } };
  }
};

// Parents first, so each child turns on top of its parent.
const ORDER = ["Hips", "Spine", "LeftUpLeg", "RightUpLeg", "LeftLeg", "RightLeg", "LeftFoot", "RightFoot", "LeftArm", "RightArm"];
const q = new THREE.Quaternion(), turn = new THREE.Quaternion(), parent = new THREE.Quaternion();
const root = new THREE.Quaternion(), dir = new THREE.Vector3(), point = new THREE.Vector3();

function lowestToe(armature) {
  armature.updateMatrixWorld(true);
  return Math.min(...["LeftToeBase", "RightToeBase"].map((n) => armature.getObjectByName(n).getWorldPosition(point).y));
}

export function applyMove(armature, pose, strength = 1) {
  const floor = lowestToe(armature);
  armature.getWorldQuaternion(root);
  for (const name of ORDER) {
    const angles = pose.bones[name], bone = angles && armature.getObjectByName(name);
    if (!bone) continue;
    turn.identity();
    for (const a of ["y", "x", "z"]) {
      if (!angles[a]) continue;
      dir.copy(axis[a]).applyQuaternion(root);
      turn.premultiply(q.setFromAxisAngle(dir, angles[a] * strength * DEG));
    }
    bone.parent.getWorldQuaternion(parent);
    bone.quaternion.premultiply(q.copy(parent).invert().multiply(turn).multiply(parent));
    bone.updateMatrixWorld(true);
  }
  // Keep the feet on the floor, then add the height of a hop.
  return floor - lowestToe(armature) + pose.lift * strength;
}

let active = null;

export function stopMove() {
  active?.end();
}

export function startMove(head, name, seconds, done) {
  stopMove();
  const move = MOVES[name];
  const armature = head.armature;
  const home = armature.position.y;
  const previous = head.opt.update;
  let t = 0;
  const end = () => {
    head.opt.update = previous;
    armature.position.y = home;
    active = null;
    done?.();
  };
  active = { end };
  head.opt.update = (dt) => {
    previous?.(dt);
    t += dt / 1000;
    if (t >= seconds) return end();
    armature.position.y = home;
    // Ease in and out so the body does not snap.
    armature.position.y = home + applyMove(armature, move(t), Math.min(1, t * 3, (seconds - t) * 3));
  };
}
