import * as THREE from 'three';

const slerpEuler = (bone, x, y, z, speed, delta) => {
  if (!bone) return;
  const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'XYZ'));
  bone.quaternion.slerp(quat, 1 - Math.exp(-speed * delta));
};

// Compute 3D curl angle (0 = straight finger, ~1.55 = closed fist)
function jointCurlAngle(a, b, c) {
  const v1 = new THREE.Vector3(a.x - b.x, a.y - b.y, (a.z - b.z) * 0.35).normalize();
  const v2 = new THREE.Vector3(c.x - b.x, c.y - b.y, (c.z - b.z) * 0.35).normalize();
  const dot = THREE.MathUtils.clamp(v1.dot(v2), -1, 1);
  return THREE.MathUtils.clamp(Math.PI - Math.acos(dot), 0, 1.6);
}

let prevShoulderY = null;
let bounceVel = 0;
let bounceOffset = 0;

export function solveMirroredArms(vrm, lm, handList, handednessList, delta, isMeowing = false) {
  const lSh = lm?.[11], rSh = lm?.[12];
  const lEl = lm?.[13], rEl = lm?.[14];
  const lWr = lm?.[15], rWr = lm?.[16];

  // Check if HandLandmarker detected Left/Right hands (fallback wrist position when elbows are below camera!)
  let handLeftWrist = null;  // For avatar's Left arm (screen left, camera right-hand)
  let handRightWrist = null; // For avatar's Right arm (screen right, camera left-hand)
  if (handList && handednessList) {
    for (let i = 0; i < handList.length; i++) {
      const label = handednessList[i]?.[0]?.categoryName;
      if (label === 'Right') handLeftWrist = handList[i][0];
      if (label === 'Left') handRightWrist = handList[i][0];
    }
  }

  // Subtle torso & chest jiggle impulse
  if (lSh && rSh && (lSh.visibility || 0) > 0.45 && (rSh.visibility || 0) > 0.45) {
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
  }

  // Normalized VRM bone sign: VRM 1.0 inverts X/Z compared to VRM 0.0
  const isVRM1 = vrm.meta?.metaVersion === '1';
  const s = isVRM1 ? -1 : 1;

  // --- AVATAR LEFT ARM (Screen Left, driven by camera-left side: rSh -> rEl -> rWr / handLeftWrist) ---
  const lUpper = vrm.humanoid.getNormalizedBoneNode('leftUpperArm');
  const lLower = vrm.humanoid.getNormalizedBoneNode('leftLowerArm');
  const activeLeftWrist = handLeftWrist || ((rWr && (rWr.visibility || 0) > 0.35 && rWr.y < 0.98) ? rWr : null);
  const activeLeftElbow = (rEl && (rEl.visibility || 0) > 0.35 && rEl.y < 1.05) ? rEl : null;

  if (lUpper && rSh && (activeLeftElbow || activeLeftWrist)) {
    const target = activeLeftElbow || activeLeftWrist;
    const dx = Math.max(0.06, rSh.x - target.x); // outward to screen left
    const dy = target.y - rSh.y;                 // positive = below shoulder, negative = above shoulder
    const rawZ = Math.atan2(dy, dx);             // ~1.35 rad down at side, 0 horizontal, -1.2 raised up
    const clampedZ = THREE.MathUtils.clamp(rawZ, -1.2, 1.35);

    // Bring arm slightly forward when hand is raised in front of camera
    const forwardY = activeLeftWrist ? THREE.MathUtils.clamp((0.85 - activeLeftWrist.y) * 0.9, 0, 0.85) : 0.1;
    slerpEuler(lUpper, 0, -forwardY, clampedZ * s, 14, delta);

    if (lLower && activeLeftWrist) {
      // Elbow bend proportional to how high the wrist is relative to shoulder/elbow
      const wristLift = THREE.MathUtils.clamp((rSh.y + 0.25 - activeLeftWrist.y) * 2.4, 0.15, 2.0);
      slerpEuler(lLower, 0, -wristLift, 0.1 * s, 15, delta);
    } else if (lLower) {
      slerpEuler(lLower, 0, -0.2, 0.05 * s, 10, delta);
    }
  } else if (lUpper) {
    slerpEuler(lUpper, 0, -0.08, 1.3 * s, 9, delta);
    if (lLower) slerpEuler(lLower, 0, -0.15, 0.05 * s, 9, delta);
  }

  // --- AVATAR RIGHT ARM (Screen Right, driven by camera-right side: lSh -> lEl -> lWr / handRightWrist) ---
  const rUpper = vrm.humanoid.getNormalizedBoneNode('rightUpperArm');
  const rLower = vrm.humanoid.getNormalizedBoneNode('rightLowerArm');
  const activeRightWrist = handRightWrist || ((lWr && (lWr.visibility || 0) > 0.35 && lWr.y < 0.98) ? lWr : null);
  const activeRightElbow = (lEl && (lEl.visibility || 0) > 0.35 && lEl.y < 1.05) ? lEl : null;

  if (rUpper && lSh && (activeRightElbow || activeRightWrist)) {
    const target = activeRightElbow || activeRightWrist;
    const dx = Math.max(0.06, target.x - lSh.x); // outward to screen right
    const dy = target.y - lSh.y;
    const rawZ = Math.atan2(dy, dx);
    const clampedZ = THREE.MathUtils.clamp(rawZ, -1.2, 1.35);

    const forwardY = activeRightWrist ? THREE.MathUtils.clamp((0.85 - activeRightWrist.y) * 0.9, 0, 0.85) : 0.1;
    slerpEuler(rUpper, 0, forwardY, -clampedZ * s, 14, delta);

    if (rLower && activeRightWrist) {
      const wristLift = THREE.MathUtils.clamp((lSh.y + 0.25 - activeRightWrist.y) * 2.4, 0.15, 2.0);
      slerpEuler(rLower, 0, wristLift, -0.1 * s, 15, delta);
    } else if (rLower) {
      slerpEuler(rLower, 0, 0.2, -0.05 * s, 10, delta);
    }
  } else if (rUpper) {
    slerpEuler(rUpper, 0, 0.08, -1.3 * s, 9, delta);
    if (rLower) slerpEuler(rLower, 0, 0.15, -0.05 * s, 9, delta);
  }
}

// Anatomical finger curl & wrist solver (automatically adapts to VRM 1.0 vs VRM 0.0 axes)
export function rigHand(vrm, lm, targetSide, delta) {
  const isLeft = targetSide === 'Left';
  const prefix = isLeft ? 'left' : 'right';
  const isVRM1 = vrm.meta?.metaVersion === '1';

  // VRM 0.0 curls inward with +Z (Left) / -Z (Right); VRM 1.0 inverts Z
  const curlSign = (isLeft ? 1 : -1) * (isVRM1 ? -1 : 1);

  const wristBone = vrm.humanoid.getNormalizedBoneNode(`${prefix}Hand`);
  if (wristBone) {
    const handTiltZ = THREE.MathUtils.clamp((lm[0].y - lm[9].y - 0.1) * 1.1, -0.45, 0.45) * curlSign;
    const handYawY = THREE.MathUtils.clamp((lm[5].x - lm[17].x) * 1.2, -0.5, 0.5);
    slerpEuler(wristBone, 0, handYawY, handTiltZ, 18, delta);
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

    slerpEuler(vrm.humanoid.getNormalizedBoneNode(`${prefix}${name}Proximal`), 0, 0, proxCurl * curlSign, 26, delta);
    slerpEuler(vrm.humanoid.getNormalizedBoneNode(`${prefix}${name}Intermediate`), 0, 0, interCurl * curlSign, 26, delta);
    slerpEuler(vrm.humanoid.getNormalizedBoneNode(`${prefix}${name}Distal`), 0, 0, distCurl * curlSign, 26, delta);
  }

  const thumbProx = jointCurlAngle(lm[0], lm[1], lm[2]) * 0.65;
  const thumbInter = jointCurlAngle(lm[1], lm[2], lm[3]);
  const thumbDist = jointCurlAngle(lm[2], lm[3], lm[4]);

  slerpEuler(vrm.humanoid.getNormalizedBoneNode(`${prefix}ThumbProximal`), 0.25 * thumbProx, -0.35 * thumbProx * curlSign, 0.5 * thumbProx * curlSign, 26, delta);
  slerpEuler(vrm.humanoid.getNormalizedBoneNode(`${prefix}ThumbIntermediate`), 0, 0, thumbInter * 0.85 * curlSign, 26, delta);
  slerpEuler(vrm.humanoid.getNormalizedBoneNode(`${prefix}ThumbDistal`), 0, 0, thumbDist * 0.85 * curlSign, 26, delta);
}
