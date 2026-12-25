import * as THREE from 'three';

const kalidoUrl = ['https:', '', 'cdn.jsdelivr.net', 'npm', 'kalidokit@1.1.5', 'dist', 'kalidokit.es.js'].join('/');
const Kalidokit = await import(kalidoUrl);

const slerpEuler = (bone, x, y, z, speed, delta) => {
  if (!bone) return;
  const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'XYZ'));
  bone.quaternion.slerp(quat, 1 - Math.exp(-speed * delta));
};

export function solveMirroredArms(vrm, lm, delta) {
  const lSh = lm[11], rSh = lm[12];
  const lEl = lm[13], rEl = lm[14];
  const lWr = lm[15], rWr = lm[16];

  if (!lSh || !rSh || (lSh.visibility || 0) < 0.5 || (rSh.visibility || 0) < 0.5) return;

  const shoulderTilt = Math.atan2(lSh.y - rSh.y, lSh.x - rSh.x);
  const midShoulderX = (lSh.x + rSh.x) * 0.5;
  const bodyTwist = (0.5 - midShoulderX) * 0.8;

  slerpEuler(vrm.humanoid.getNormalizedBoneNode('spine'), 0, bodyTwist * 0.5, -shoulderTilt * 0.45, 10, delta);
  slerpEuler(vrm.humanoid.getNormalizedBoneNode('chest'), 0, bodyTwist * 0.5, -shoulderTilt * 0.45, 10, delta);

  const avatarLeftUpper = vrm.humanoid.getNormalizedBoneNode('leftUpperArm');
  const avatarLeftLower = vrm.humanoid.getNormalizedBoneNode('leftLowerArm');
  const avatarRightUpper = vrm.humanoid.getNormalizedBoneNode('rightUpperArm');
  const avatarRightLower = vrm.humanoid.getNormalizedBoneNode('rightLowerArm');

  // Avatar LEFT arm (screen left)
  if ((rEl?.visibility || 0) > 0.45) {
    const dx = rSh.x - rEl.x;
    const dy = rEl.y - rSh.y;
    const dz = THREE.MathUtils.clamp((rSh.z - rEl.z) * 1.2, -0.8, 1.1);

    const angleFromHorizontal = Math.atan2(dy, Math.max(0.05, dx));
    const zRot = THREE.MathUtils.clamp(angleFromHorizontal, -1.1, 1.38);
    const yRot = THREE.MathUtils.clamp(-dz, -1.0, 1.0);
    slerpEuler(avatarLeftUpper, 0, yRot, zRot, 14, delta);

    if ((rWr?.visibility || 0) > 0.4) {
      const fdx = rEl.x - rWr.x;
      const fdy = rWr.y - rEl.y;
      const forearmAngle = Math.atan2(fdy, Math.max(0.05, fdx));
      const bend = THREE.MathUtils.clamp(angleFromHorizontal - forearmAngle, 0, 2.1);
      slerpEuler(avatarLeftLower, 0, -bend * 0.85, bend * 0.25, 16, delta);
    } else {
      slerpEuler(avatarLeftLower, 0, -0.15, 0.05, 10, delta);
    }
  } else {
    slerpEuler(avatarLeftUpper, 0, 0, 1.25, 8, delta);
    slerpEuler(avatarLeftLower, 0, -0.1, 0, 8, delta);
  }

  // Avatar RIGHT arm (screen right)
  if ((lEl?.visibility || 0) > 0.45) {
    const dx = lEl.x - lSh.x;
    const dy = lEl.y - lSh.y;
    const dz = THREE.MathUtils.clamp((lSh.z - lEl.z) * 1.2, -0.8, 1.1);

    const angleFromHorizontal = Math.atan2(dy, Math.max(0.05, dx));
    const zRot = THREE.MathUtils.clamp(-angleFromHorizontal, -1.38, 1.1);
    const yRot = THREE.MathUtils.clamp(dz, -1.0, 1.0);
    slerpEuler(avatarRightUpper, 0, yRot, zRot, 14, delta);

    if ((lWr?.visibility || 0) > 0.4) {
      const fdx = lWr.x - lEl.x;
      const fdy = lWr.y - lEl.y;
      const forearmAngle = Math.atan2(fdy, Math.max(0.05, fdx));
      const bend = THREE.MathUtils.clamp(angleFromHorizontal - forearmAngle, 0, 2.1);
      slerpEuler(avatarRightLower, 0, bend * 0.85, -bend * 0.25, 16, delta);
    } else {
      slerpEuler(avatarRightLower, 0, 0.15, -0.05, 10, delta);
    }
  } else {
    slerpEuler(avatarRightUpper, 0, 0, -1.25, 8, delta);
    slerpEuler(avatarRightLower, 0, 0.1, 0, 8, delta);
  }
}

export function rigHand(vrm, landmarks, rawSide, targetSide, delta) {
  const h = Kalidokit.Hand.solve(landmarks, rawSide);
  if (!h) return;

  const isVRM1 = vrm.meta?.metaVersion === '1';
  const targetPrefix = targetSide.toLowerCase();
  const rawCap = rawSide;

  const fingers = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'];
  const joints = ['Proximal', 'Intermediate', 'Distal'];

  for (const finger of fingers) {
    for (const joint of joints) {
      const rot = h[`${rawCap}${finger}${joint}`];
      if (!rot) continue;
      const bone = vrm.humanoid.getNormalizedBoneNode(`${targetPrefix}${finger}${joint}`);
      const rx = isVRM1 ? -rot.x : rot.x;
      const rz = isVRM1 ? -rot.z : rot.z;
      slerpEuler(bone, rx, rot.y, rz, 24, delta);
    }
  }
}
