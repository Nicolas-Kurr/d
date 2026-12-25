import * as THREE from 'three';

const slerpQuat = (bone, targetQuat, speed, delta) => {
  if (!bone) return;
  bone.quaternion.slerp(targetQuat, 1 - Math.exp(-speed * delta));
};

const slerpEuler = (bone, x, y, z, speed, delta) => {
  if (!bone) return;
  const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'XYZ'));
  bone.quaternion.slerp(quat, 1 - Math.exp(-speed * delta));
};

// Compute 3D curl angle (0 = straight, ~1.5 = curled) between 3 landmarks
function jointCurlAngle(a, b, c) {
  const v1 = new THREE.Vector3(a.x - b.x, a.y - b.y, (a.z - b.z) * 0.4).normalize();
  const v2 = new THREE.Vector3(c.x - b.x, c.y - b.y, (c.z - b.z) * 0.4).normalize();
  const dot = THREE.MathUtils.clamp(v1.dot(v2), -1, 1);
  return THREE.MathUtils.clamp(Math.PI - Math.acos(dot), 0, 1.6);
}

let prevShoulderY = null;
let bounceVel = 0;
let bounceOffset = 0;

export function solveMirroredArms(vrm, lm, delta, isMeowing = false) {
  const lSh = lm[11], rSh = lm[12];
  const lEl = lm[13], rEl = lm[14];
  const lWr = lm[15], rWr = lm[16];

  if (!lSh || !rSh || (lSh.visibility || 0) < 0.6 || (rSh.visibility || 0) < 0.6) return;

  // Subtle vertical jiggle impulse on chest/spine without moving hips out of camera view
  const midY = (lSh.y + rSh.y) * 0.5;
  const midX = (lSh.x + rSh.x) * 0.5;
  if (prevShoulderY !== null) {
    const dy = (prevShoulderY - midY) / Math.max(delta, 0.008);
    bounceVel += THREE.MathUtils.clamp(dy * 0.15, -1.5, 1.5) * delta * 60;
  }
  prevShoulderY = midY;
  if (isMeowing) bounceVel += 0.4 * delta * 60;

  bounceVel += -130 * bounceOffset * delta;
  bounceVel *= Math.exp(-8 * delta);
  bounceOffset = THREE.MathUtils.clamp(bounceOffset + bounceVel * delta, -0.08, 0.08);

  const shoulderTilt = Math.atan2(lSh.y - rSh.y, lSh.x - rSh.x);
  const bodyTwist = THREE.MathUtils.clamp((0.5 - midX) * 0.8, -0.45, 0.45);
  slerpEuler(vrm.humanoid.getNormalizedBoneNode('spine'), bounceOffset, bodyTwist * 0.45, -shoulderTilt * 0.4, 12, delta);
  slerpEuler(vrm.humanoid.getNormalizedBoneNode('chest'), bounceOffset * 1.3, bodyTwist * 0.45, -shoulderTilt * 0.4, 12, delta);

  const solveSingleArm = (sh, el, wr, upperName, lowerName, restAxis, isLeft) => {
    const upperBone = vrm.humanoid.getNormalizedBoneNode(upperName);
    const lowerBone = vrm.humanoid.getNormalizedBoneNode(lowerName);
    if (!upperBone) return;

    // Only track arm if elbow is actually inside the webcam frame (y < 0.92) and clearly visible
    const elbowInFrame = el && (el.visibility || 0) > 0.65 && el.y > 0.05 && el.y < 0.92;

    if (!elbowInFrame) {
      // Relaxed natural pose with arms down at sides
      slerpEuler(upperBone, 0.05, 0, isLeft ? 1.28 : -1.28, 10, delta);
      if (lowerBone) slerpEuler(lowerBone, 0, isLeft ? -0.18 : 0.18, isLeft ? 0.08 : -0.08, 10, delta);
      return;
    }

    // Mirrored 3D direction from shoulder to elbow (+X = avatar left, +Y = up, +Z = forward)
    const dirUpper = new THREE.Vector3(
      sh.x - el.x,
      sh.y - el.y,
      THREE.MathUtils.clamp((sh.z - el.z) * 0.5, -0.25, 0.65)
    ).normalize();

    const qUpper = new THREE.Quaternion().setFromUnitVectors(restAxis, dirUpper);
    slerpQuat(upperBone, qUpper, 14, delta);

    const wristInFrame = wr && (wr.visibility || 0) > 0.6 && wr.y > 0.02 && wr.y < 0.95;
    if (lowerBone && wristInFrame) {
      const dirLower = new THREE.Vector3(
        el.x - wr.x,
        el.y - wr.y,
        THREE.MathUtils.clamp((el.z - wr.z) * 0.5, -0.2, 0.75)
      ).normalize();

      const localForearmDir = dirLower.clone().applyQuaternion(qUpper.clone().invert()).normalize();
      const qLower = new THREE.Quaternion().setFromUnitVectors(restAxis, localForearmDir);
      slerpQuat(lowerBone, qLower, 15, delta);
    } else if (lowerBone) {
      slerpEuler(lowerBone, 0, isLeft ? -0.25 : 0.25, 0, 10, delta);
    }
  };

  solveSingleArm(rSh, rEl, rWr, 'leftUpperArm', 'leftLowerArm', new THREE.Vector3(1, 0, 0), true);
  solveSingleArm(lSh, lEl, lWr, 'rightUpperArm', 'rightLowerArm', new THREE.Vector3(-1, 0, 0), false);
}

// Anatomical inward-only finger & wrist solver (curls strictly into palm, never backward)
export function rigHand(vrm, lm, targetSide, delta) {
  const isLeft = targetSide === 'Left';
  const prefix = isLeft ? 'left' : 'right';
  // For VRM normalized bones: Left fingers curl with +Z, Right fingers curl with -Z
  const curlSign = isLeft ? 1 : -1;

  const wristBone = vrm.humanoid.getNormalizedBoneNode(`${prefix}Hand`);
  if (wristBone) {
    const handTiltZ = THREE.MathUtils.clamp((lm[0].y - lm[9].y - 0.12) * 1.0, -0.4, 0.4) * curlSign;
    const handYawY = THREE.MathUtils.clamp((lm[5].x - lm[17].x) * 1.2, -0.5, 0.5);
    slerpEuler(wristBone, 0, handYawY, handTiltZ, 16, delta);
  }

  const fingerChains = [
    ['Index', 5, 6, 7, 8],
    ['Middle', 9, 10, 11, 12],
    ['Ring', 13, 14, 15, 16],
    ['Little', 17, 18, 19, 20]
  ];

  for (const [name, mcp, pip, dip, tip] of fingerChains) {
    const proxCurl = jointCurlAngle(lm[0], lm[mcp], lm[pip]);
    const interCurl = jointCurlAngle(lm[mcp], lm[pip], lm[dip]);
    const distCurl = jointCurlAngle(lm[pip], lm[dip], lm[tip]);

    slerpEuler(vrm.humanoid.getNormalizedBoneNode(`${prefix}${name}Proximal`), 0, 0, proxCurl * curlSign, 24, delta);
    slerpEuler(vrm.humanoid.getNormalizedBoneNode(`${prefix}${name}Intermediate`), 0, 0, interCurl * curlSign, 24, delta);
    slerpEuler(vrm.humanoid.getNormalizedBoneNode(`${prefix}${name}Distal`), 0, 0, distCurl * curlSign, 24, delta);
  }

  const thumbProx = jointCurlAngle(lm[0], lm[1], lm[2]) * 0.65;
  const thumbInter = jointCurlAngle(lm[1], lm[2], lm[3]);
  const thumbDist = jointCurlAngle(lm[2], lm[3], lm[4]);

  slerpEuler(vrm.humanoid.getNormalizedBoneNode(`${prefix}ThumbProximal`), 0.3 * thumbProx, -0.35 * thumbProx * curlSign, 0.45 * thumbProx * curlSign, 24, delta);
  slerpEuler(vrm.humanoid.getNormalizedBoneNode(`${prefix}ThumbIntermediate`), 0, 0, thumbInter * 0.85 * curlSign, 24, delta);
  slerpEuler(vrm.humanoid.getNormalizedBoneNode(`${prefix}ThumbDistal`), 0, 0, thumbDist * 0.85 * curlSign, 24, delta);
}
