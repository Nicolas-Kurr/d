import * as THREE from 'three';

class OneEuroFilter {
  constructor(minCutoff = 1.4, beta = 0.04, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.xPrev = null;
    this.dxPrev = 0;
  }
  alpha(cutoff, dt) {
    const tau = 1.0 / (2 * Math.PI * cutoff);
    return 1.0 / (1.0 + tau / Math.max(dt, 1e-4));
  }
  filter(x, dt) {
    if (this.xPrev === null) {
      this.xPrev = x;
      return x;
    }
    const dx = (x - this.xPrev) / Math.max(dt, 1e-4);
    const edx = this.dxPrev + this.alpha(this.dCutoff, dt) * (dx - this.dxPrev);
    this.dxPrev = edx;
    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    const filtered = this.xPrev + this.alpha(cutoff, dt) * (x - this.xPrev);
    this.xPrev = filtered;
    return filtered;
  }
}

const landmarkFilters = new Map();
function smoothLandmarks(keyPrefix, landmarks, dt, minCutoff = 1.6, beta = 0.05) {
  if (!landmarks) return null;
  return landmarks.map((pt, idx) => {
    const k = `${keyPrefix}_${idx}`;
    let f = landmarkFilters.get(k);
    if (!f) {
      f = {
        x: new OneEuroFilter(minCutoff, beta),
        y: new OneEuroFilter(minCutoff, beta),
        z: new OneEuroFilter(minCutoff * 0.8, beta * 0.7)
      };
      landmarkFilters.set(k, f);
    }
    return {
      x: f.x.filter(pt.x, dt),
      y: f.y.filter(pt.y, dt),
      z: f.z.filter(pt.z || 0, dt),
      visibility: pt.visibility
    };
  });
}

const slerpEuler = (bone, x, y, z, speed, delta) => {
  if (!bone) return;
  const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'XYZ'));
  bone.quaternion.slerp(quat, 1 - Math.exp(-speed * delta));
};

function visible(pt, min = 0.45) {
  return pt && (pt.visibility == null || pt.visibility > min);
}

function jointCurl(a, b, c) {
  const v1 = new THREE.Vector3(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
  const v2 = new THREE.Vector3(c.x - b.x, c.y - b.y, (c.z || 0) - (b.z || 0));
  if (v1.lengthSq() < 1e-7 || v2.lengthSq() < 1e-7) return 0;
  v1.normalize();
  v2.normalize();
  const dot = THREE.MathUtils.clamp(v1.dot(v2), -1, 1);
  const raw = Math.PI - Math.acos(dot);
  return THREE.MathUtils.clamp((raw - 0.12) * 1.25, 0, 1.6);
}

let prevMidY = null;
let prevMidX = null;
let bounceVelY = 0;
let bouncePosY = 0;
let swayVelX = 0;
let swayPosX = 0;

export function solveMirroredArms(vrm, rawPoseLm, rawHandList, handednessList, delta, isMeowing = false) {
  const lm = smoothLandmarks('pose', rawPoseLm, delta, 1.35, 0.045);

  let leftHand2D = null;
  let rightHand2D = null;
  const smoothedHands = [];

  if (rawHandList && handednessList) {
    for (let i = 0; i < rawHandList.length; i++) {
      const label = handednessList[i]?.[0]?.categoryName;
      if (label !== 'Left' && label !== 'Right') continue;
      // Mirror: your right hand drives the avatar's left
      const targetSide = label === 'Left' ? 'Right' : 'Left';
      const sLm = smoothLandmarks(`hand_${targetSide}`, rawHandList[i], delta, 2.0, 0.09);
      smoothedHands.push({ targetSide, lm: sLm, rawIndex: i });
      if (targetSide === 'Left') leftHand2D = sLm;
      if (targetSide === 'Right') rightHand2D = sLm;
    }
  }

  const lSh = lm?.[11], rSh = lm?.[12];
  const lEl = lm?.[13], rEl = lm?.[14];
  const lWr = lm?.[15], rWr = lm?.[16];

  let shoulderTilt = 0;
  let bodyTwist = 0;

  if (visible(lSh, 0.5) && visible(rSh, 0.5)) {
    const midY = (lSh.y + rSh.y) * 0.5;
    const midX = (lSh.x + rSh.x) * 0.5;

    if (prevMidY !== null) {
      const velY = THREE.MathUtils.clamp((prevMidY - midY) / Math.max(delta, 0.008), -2.2, 2.2);
      const velX = THREE.MathUtils.clamp((prevMidX - midX) / Math.max(delta, 0.008), -2.2, 2.2);
      bounceVelY += velY * 0.32 * delta * 60;
      swayVelX += velX * 0.26 * delta * 60;
    }
    prevMidY = midY;
    prevMidX = midX;

    shoulderTilt = Math.atan2(lSh.y - rSh.y, Math.max(0.04, lSh.x - rSh.x));
    bodyTwist = THREE.MathUtils.clamp((0.5 - midX) * 1.0, -0.5, 0.5);
  }

  if (isMeowing) bounceVelY += 0.55 * delta * 60;

  bounceVelY += -125 * bouncePosY * delta;
  bounceVelY *= Math.exp(-6.0 * delta);
  bouncePosY = THREE.MathUtils.clamp(bouncePosY + bounceVelY * delta, -0.13, 0.13);

  swayVelX += -115 * swayPosX * delta;
  swayVelX *= Math.exp(-6.2 * delta);
  swayPosX = THREE.MathUtils.clamp(swayPosX + swayVelX * delta, -0.1, 0.1);

  const spine = vrm.humanoid.getNormalizedBoneNode('spine');
  const chest = vrm.humanoid.getNormalizedBoneNode('chest');
  const upperChest = vrm.humanoid.getNormalizedBoneNode('upperChest');

  // Stronger torso motion so spring bones (hair / chest / skirt) get excited
  slerpEuler(spine, bouncePosY * 1.05, bodyTwist * 0.45, -shoulderTilt * 0.4 + swayPosX * 0.55, 18, delta);
  slerpEuler(chest, bouncePosY * 1.55, bodyTwist * 0.5, -shoulderTilt * 0.4 + swayPosX * 0.95, 20, delta);
  if (upperChest) {
    slerpEuler(upperChest, bouncePosY * 1.85, bodyTwist * 0.22, swayPosX * 1.25, 22, delta);
  }

  // Avatar LEFT arm ← person's RIGHT side (mirror)
  const lUpper = vrm.humanoid.getNormalizedBoneNode('leftUpperArm');
  const lLower = vrm.humanoid.getNormalizedBoneNode('leftLowerArm');
  const lWristPos = leftHand2D?.[0] || (visible(rWr) && rWr.y < 0.97 ? rWr : null);
  const lElbowPos = visible(rEl, 0.5) && rEl.y < 0.98 ? rEl : null;

  if (lUpper && visible(rSh, 0.45) && (lElbowPos || lWristPos)) {
    const refPt = lElbowPos || lWristPos;
    const dx = Math.max(0.05, rSh.x - refPt.x);
    const dy = rSh.y - refPt.y;
    const wristLiftBonus = lWristPos ? THREE.MathUtils.clamp((rSh.y + 0.12 - lWristPos.y) * 0.7, 0, 0.9) : 0;
    const zRot = THREE.MathUtils.clamp(Math.atan2(dy, dx) + wristLiftBonus, -1.35, 1.2);
    const forwardReach = lWristPos
      ? THREE.MathUtils.clamp((0.9 - lWristPos.y) * 1.0 + Math.max(0, 0.3 - dx) * 1.25, 0.04, 1.1)
      : 0.1;
    slerpEuler(lUpper, 0.1 * forwardReach, -forwardReach, zRot, 16, delta);

    if (lLower) {
      if (lWristPos && lElbowPos) {
        const bend = jointCurl(rSh, lElbowPos, lWristPos);
        const minBend = THREE.MathUtils.clamp((rSh.y + 0.2 - lWristPos.y) * 1.85, 0.15, 1.9);
        slerpEuler(lLower, 0, -Math.max(bend, minBend), -0.05, 18, delta);
      } else if (lWristPos) {
        const bend = THREE.MathUtils.clamp((rSh.y + 0.26 - lWristPos.y) * 2.15, 0.3, 2.0);
        slerpEuler(lLower, 0, -bend, -0.05, 18, delta);
      } else {
        slerpEuler(lLower, 0, -0.2, -0.04, 12, delta);
      }
    }
  } else if (lUpper) {
    slerpEuler(lUpper, 0.04, -0.08, -1.3, 9, delta);
    if (lLower) slerpEuler(lLower, 0, -0.16, -0.04, 9, delta);
  }

  // Avatar RIGHT arm ← person's LEFT side (mirror)
  const rUpper = vrm.humanoid.getNormalizedBoneNode('rightUpperArm');
  const rLower = vrm.humanoid.getNormalizedBoneNode('rightLowerArm');
  const rWristPos = rightHand2D?.[0] || (visible(lWr) && lWr.y < 0.97 ? lWr : null);
  const rElbowPos = visible(lEl, 0.5) && lEl.y < 0.98 ? lEl : null;

  if (rUpper && visible(lSh, 0.45) && (rElbowPos || rWristPos)) {
    const refPt = rElbowPos || rWristPos;
    const dx = Math.max(0.05, refPt.x - lSh.x);
    const dy = lSh.y - refPt.y;
    const wristLiftBonus = rWristPos ? THREE.MathUtils.clamp((lSh.y + 0.12 - rWristPos.y) * 0.7, 0, 0.9) : 0;
    const zRot = THREE.MathUtils.clamp(-(Math.atan2(dy, dx) + wristLiftBonus), -1.2, 1.35);
    const forwardReach = rWristPos
      ? THREE.MathUtils.clamp((0.9 - rWristPos.y) * 1.0 + Math.max(0, 0.3 - dx) * 1.25, 0.04, 1.1)
      : 0.1;
    slerpEuler(rUpper, 0.1 * forwardReach, forwardReach, zRot, 16, delta);

    if (rLower) {
      if (rWristPos && rElbowPos) {
        const bend = jointCurl(lSh, rElbowPos, rWristPos);
        const minBend = THREE.MathUtils.clamp((lSh.y + 0.2 - rWristPos.y) * 1.85, 0.15, 1.9);
        slerpEuler(rLower, 0, Math.max(bend, minBend), 0.05, 18, delta);
      } else if (rWristPos) {
        const bend = THREE.MathUtils.clamp((lSh.y + 0.26 - rWristPos.y) * 2.15, 0.3, 2.0);
        slerpEuler(rLower, 0, bend, 0.05, 18, delta);
      } else {
        slerpEuler(rLower, 0, 0.2, 0.04, 12, delta);
      }
    }
  } else if (rUpper) {
    slerpEuler(rUpper, 0.04, 0.08, 1.3, 9, delta);
    if (rLower) slerpEuler(rLower, 0, 0.16, 0.04, 9, delta);
  }

  return smoothedHands;
}

export function rigHand(vrm, lm, targetSide, delta) {
  const isLeft = targetSide === 'Left';
  const prefix = isLeft ? 'left' : 'right';
  const curlSign = isLeft ? -1 : 1;
  const pts = lm;
  if (!pts || pts.length < 21) return;

  const wristBone = vrm.humanoid.getNormalizedBoneNode(`${prefix}Hand`);
  if (wristBone) {
    const palmVecY = pts[9].y - pts[0].y;
    const palmVecX = pts[9].x - pts[0].x;
    const acrossX = pts[5].x - pts[17].x;
    const acrossZ = (pts[5].z || 0) - (pts[17].z || 0);

    const wristBendZ = THREE.MathUtils.clamp((-palmVecY - 0.05) * 1.15, -0.6, 0.6) * curlSign;
    const wristTwistX = THREE.MathUtils.clamp(Math.atan2(acrossZ, Math.max(0.02, Math.abs(acrossX))) * 0.75, -0.75, 0.75) * (isLeft ? 1 : -1);
    const wristSideY = THREE.MathUtils.clamp(palmVecX * 1.25, -0.5, 0.5);
    slerpEuler(wristBone, wristTwistX, wristSideY, wristBendZ, 20, delta);
  }

  const fingerChains = [
    ['Index', 5, 6, 7, 8],
    ['Middle', 9, 10, 11, 12],
    ['Ring', 13, 14, 15, 16],
    ['Little', 17, 18, 19, 20]
  ];

  for (const [name, mcp, pip, dip, tip] of fingerChains) {
    const proxCurl = jointCurl(pts[0], pts[mcp], pts[pip]);
    const interCurl = jointCurl(pts[mcp], pts[pip], pts[dip]);
    const distCurl = jointCurl(pts[pip], pts[dip], pts[tip]);

    let spreadY = 0;
    if (name === 'Index') spreadY = THREE.MathUtils.clamp((pts[5].x - pts[9].x) * 1.5, -0.28, 0.28);
    if (name === 'Little') spreadY = THREE.MathUtils.clamp((pts[17].x - pts[13].x) * 1.5, -0.28, 0.28);

    slerpEuler(vrm.humanoid.getNormalizedBoneNode(`${prefix}${name}Proximal`), 0, spreadY, proxCurl * curlSign, 26, delta);
    slerpEuler(vrm.humanoid.getNormalizedBoneNode(`${prefix}${name}Intermediate`), 0, 0, interCurl * curlSign, 26, delta);
    slerpEuler(vrm.humanoid.getNormalizedBoneNode(`${prefix}${name}Distal`), 0, 0, distCurl * curlSign, 26, delta);
  }

  const thumbProx = jointCurl(pts[0], pts[1], pts[2]) * 0.8;
  const thumbInter = jointCurl(pts[1], pts[2], pts[3]);
  const thumbDist = jointCurl(pts[2], pts[3], pts[4]);

  slerpEuler(
    vrm.humanoid.getNormalizedBoneNode(`${prefix}ThumbProximal`),
    0.38 * thumbProx,
    0.48 * thumbProx * curlSign,
    0.58 * thumbProx * curlSign,
    26,
    delta
  );
  slerpEuler(vrm.humanoid.getNormalizedBoneNode(`${prefix}ThumbIntermediate`), 0, 0, thumbInter * 0.95 * curlSign, 26, delta);
  slerpEuler(vrm.humanoid.getNormalizedBoneNode(`${prefix}ThumbDistal`), 0, 0, thumbDist * 0.95 * curlSign, 26, delta);
}

export function relaxHand(vrm, targetSide, delta) {
  const isLeft = targetSide === 'Left';
  const prefix = isLeft ? 'left' : 'right';
  const curlSign = isLeft ? -1 : 1;

  slerpEuler(vrm.humanoid.getNormalizedBoneNode(`${prefix}Hand`), 0, 0, 0, 8, delta);
  const fingers = ['Index', 'Middle', 'Ring', 'Little'];
  fingers.forEach((name, idx) => {
    const restCurl = 0.14 + idx * 0.04;
    slerpEuler(vrm.humanoid.getNormalizedBoneNode(`${prefix}${name}Proximal`), 0, 0, restCurl * curlSign, 8, delta);
    slerpEuler(vrm.humanoid.getNormalizedBoneNode(`${prefix}${name}Intermediate`), 0, 0, restCurl * 1.1 * curlSign, 8, delta);
    slerpEuler(vrm.humanoid.getNormalizedBoneNode(`${prefix}${name}Distal`), 0, 0, restCurl * 0.8 * curlSign, 8, delta);
  });
  slerpEuler(vrm.humanoid.getNormalizedBoneNode(`${prefix}ThumbProximal`), 0.1, 0.15 * curlSign, 0.2 * curlSign, 8, delta);
  slerpEuler(vrm.humanoid.getNormalizedBoneNode(`${prefix}ThumbIntermediate`), 0, 0, 0.15 * curlSign, 8, delta);
  slerpEuler(vrm.humanoid.getNormalizedBoneNode(`${prefix}ThumbDistal`), 0, 0, 0.1 * curlSign, 8, delta);
}
