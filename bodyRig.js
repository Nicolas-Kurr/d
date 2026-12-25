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

// Compute 3D curl angle (0 = straight, ~1.5 = curled 90 deg) between 3 landmarks
function jointCurlAngle(a, b, c) {
  const v1 = new THREE.Vector3(a.x - b.x, a.y - b.y, (a.z - b.z) * 0.5).normalize();
  const v2 = new THREE.Vector3(c.x - b.x, c.y - b.y, (c.z - b.z) * 0.5).normalize();
  const dot = THREE.MathUtils.clamp(v1.dot(v2), -1, 1);
  // Straight finger has dot ~ -1 (angle = PI), curled has dot -> +1 (angle -> 0)
  return THREE.MathUtils.clamp(Math.PI - Math.acos(dot), 0, 1.65);
}

// Direct 3D vector-aligned arm & torso tracking + spring jiggle impulse
let prevShoulderY = null;
let bounceVel = 0;
let bounceOffset = 0;

export function solveMirroredArms(vrm, lm, delta, isMeowing = false) {
  const lSh = lm[11], rSh = lm[12];
  const lEl = lm[13], rEl = lm[14];
  const lWr = lm[15], rWr = lm[16];

  if (!lSh || !rSh || (lSh.visibility || 0) < 0.5 || (rSh.visibility || 0) < 0.5) return;

  // Natural upper-body lean, twist & vertical bounce impulse for SpringBone jiggle physics
  const midY = (lSh.y + rSh.y) * 0.5;
  const midX = (lSh.x + rSh.x) * 0.5;
  if (prevShoulderY !== null) {
    const dy = (prevShoulderY - midY) / Math.max(delta, 0.008);
    bounceVel += THREE.MathUtils.clamp(dy * 0.12, -1.5, 1.5) * delta * 60;
  }
  prevShoulderY = midY;

  if (isMeowing) bounceVel += 0.35 * delta * 60;

  // Damped harmonic spring for lively chest/hair bounce
  bounceVel += -140 * bounceOffset * delta;
  bounceVel *= Math.exp(-9 * delta);
  bounceOffset = THREE.MathUtils.clamp(bounceOffset + bounceVel * delta, -0.04, 0.04);

  const hips = vrm.humanoid.getNormalizedBoneNode('hips');
  if (hips) {
    hips.position.y = THREE.MathUtils.lerp(hips.position.y, 1.0 + bounceOffset, 1 - Math.exp(-25 * delta));
  }

  const shoulderTilt = Math.atan2(lSh.y - rSh.y, lSh.x - rSh.x);
  const bodyTwist = (0.5 - midX) * 0.85;
  slerpEuler(vrm.humanoid.getNormalizedBoneNode('spine'), bounceOffset * 1.5, bodyTwist * 0.45, -shoulderTilt * 0.4, 12, delta);
  slerpEuler(vrm.humanoid.getNormalizedBoneNode('chest'), bounceOffset * 2.0, bodyTwist * 0.45, -shoulderTilt * 0.4, 12, delta);

  // True 3D directional arm solver (Mirrored: camera-left drives avatar-left, camera-right drives avatar-right)
  const solveSingleArm = (sh, el, wr, upperName, lowerName, restAxis, isLeft) => {
    const upperBone = vrm.humanoid.getNormalizedBoneNode(upperName);
    const lowerBone = vrm.humanoid.getNormalizedBoneNode(lowerName);
    if (!upperBone) return;

    if ((el?.visibility || 0) < 0.45) {
      // Rest comfortably at side
      const restDir = new THREE.Vector3(isLeft ? 0.25 : -0.25, -0.96, 0.05).normalize();
      slerpQuat(upperBone, new THREE.Quaternion().setFromUnitVectors(restAxis, restDir), 8, delta);
      if (lowerBone) slerpEuler(lowerBone, 0, isLeft ? -0.15 : 0.15, 0, 8, delta);
      return;
    }

    // Mirrored 3D direction vector from shoulder to elbow in VRM world space (+X = avatar left, +Y = up, +Z = forward toward viewer)
    const dirUpper = new THREE.Vector3(
      sh.x - el.x,              // Camera left (+dx) -> Avatar left (+X)
      sh.y - el.y,              // Camera up (+dy) -> Avatar up (+Y)
      THREE.MathUtils.clamp((sh.z - el.z) * 0.65, -0.35, 0.75) // Reaching toward camera -> Avatar forward (+Z)
    ).normalize();

    const qUpper = new THREE.Quaternion().setFromUnitVectors(restAxis, dirUpper);
    slerpQuat(upperBone, qUpper, 15, delta);

    if (lowerBone && (wr?.visibility || 0) > 0.4) {
      const dirLower = new THREE.Vector3(
        el.x - wr.x,
        el.y - wr.y,
        THREE.MathUtils.clamp((el.z - wr.z) * 0.65, -0.25, 0.85)
      ).normalize();

      // Convert desired world forearm direction into upperArm's local space
      const localForearmDir = dirLower.clone().applyQuaternion(qUpper.clone().invert()).normalize();
      const qLower = new THREE.Quaternion().setFromUnitVectors(restAxis, localForearmDir);
      slerpQuat(lowerBone, qLower, 16, delta);
    } else if (lowerBone) {
      slerpEuler(lowerBone, 0, isLeft ? -0.2 : 0.2, 0, 10, delta);
    }
  };

  // VRM normalized T-pose: Left arm extends along +X, Right arm extends along -X
  solveSingleArm(rSh, rEl, rWr, 'leftUpperArm', 'leftLowerArm', new THREE.Vector3(1, 0, 0), true);
  solveSingleArm(lSh, lEl, lWr, 'rightUpperArm', 'rightLowerArm', new THREE.Vector3(-1, 0, 0), false);
}

// Anatomical inward-only finger & wrist solver (never bends backward!)
export function rigHand(vrm, lm, targetSide, delta) {
  const isLeft = targetSide === 'Left';
  const prefix = isLeft ? 'left' : 'right';
  // In VRM normalized bones, curling fingers inward toward the palm is +Z for Left hand and -Z for Right hand
  const curlSign = isLeft ? 1 : -1;

  // Wrist gentle tilt from wrist (0) -> middle MCP (9)
  const wristBone = vrm.humanoid.getNormalizedBoneNode(`${prefix}Hand`);
  if (wristBone) {
    const handTiltZ = THREE.MathUtils.clamp((lm[0].y - lm[9].y - 0.12) * 1.2, -0.5, 0.5) * curlSign;
    const handYawY = THREE.MathUtils.clamp((lm[5].x - lm[17].x) * 1.5, -0.6, 0.6);
    slerpEuler(wristBone, 0, handYawY, handTiltZ, 16, delta);
  }

  // 4 main fingers: [Name, MCP, PIP, DIP, TIP]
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

  // Thumb: [1=CMC, 2=MCP, 3=IP, 4=TIP]
  const thumbProx = jointCurlAngle(lm[0], lm[1], lm[2]) * 0.7;
  const thumbInter = jointCurlAngle(lm[1], lm[2], lm[3]);
  const thumbDist = jointCurlAngle(lm[2], lm[3], lm[4]);

  slerpEuler(vrm.humanoid.getNormalizedBoneNode(`${prefix}ThumbProximal`), 0.35 * thumbProx, -0.4 * thumbProx * curlSign, 0.5 * thumbProx * curlSign, 24, delta);
  slerpEuler(vrm.humanoid.getNormalizedBoneNode(`${prefix}ThumbIntermediate`), 0, 0, thumbInter * 0.85 * curlSign, 24, delta);
  slerpEuler(vrm.humanoid.getNormalizedBoneNode(`${prefix}ThumbDistal`), 0, 0, thumbDist * 0.85 * curlSign, 24, delta);
}
