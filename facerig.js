import * as THREE from 'three';
import { solveMirroredArms, rigHand } from './bodyRig.js?v=14';

const kalidoUrl = ['https:', '', 'cdn.jsdelivr.net', 'npm', 'kalidokit@1.1.5', 'dist', 'kalidokit.es.js'].join('/');
const Kalidokit = await import(kalidoUrl);

let meowTimer = 0;
export function triggerMeow() {
  meowTimer = 0.65;
}

const setExp = (exp, names, value) => {
  if (!exp) return;
  for (const name of names) {
    if (exp.getExpression(name)) {
      exp.setValue(name, value);
    }
  }
};

const getExp = (exp, names) => {
  if (!exp) return 0;
  for (const name of names) {
    if (exp.getExpression(name)) {
      return exp.getValue(name) || 0;
    }
  }
  return 0;
};

const slerpEuler = (bone, x, y, z, speed, delta) => {
  if (!bone) return;
  const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'XYZ'));
  bone.quaternion.slerp(quat, 1 - Math.exp(-speed * delta));
};

export function animateVRM(vrm, results, video, delta = 0.016) {
  const faceLandmarks = results.face?.faceLandmarks?.[0];
  const faceBlendshapes = results.face?.faceBlendshapes?.[0]?.categories;
  const poseLandmarks = results.pose?.landmarks?.[0];
  const handLandmarksList = results.hands?.landmarks || [];
  const handednessList = results.hands?.handednesses || [];

  const exp = vrm.expressionManager;
  let currentMood = '';

  // Meow animation override when 'M' is pressed
  if (meowTimer > 0) {
    meowTimer = Math.max(0, meowTimer - delta);
    const progress = 1 - meowTimer / 0.65;
    const meowMouth = Math.sin(progress * Math.PI);

    setExp(exp, ['aa', 'a'], meowMouth * 0.85);
    setExp(exp, ['ou', 'u'], progress > 0.45 ? meowMouth * 0.7 : 0);
    setExp(exp, ['happy', 'joy'], meowMouth * 0.9);
    setExp(exp, ['angry', 'sad', 'sorrow', 'surprised', 'relaxed', 'fun'], 0);
    setExp(exp, ['blinkLeft', 'blink_l'], meowMouth * 0.6);
    setExp(exp, ['blinkRight', 'blink_r'], meowMouth * 0.6);

    const neck = vrm.humanoid.getNormalizedBoneNode('neck');
    slerpEuler(neck, -0.12 * meowMouth, 0, 0.22 * meowMouth, 18, delta);
  }

  // 1. Blinks, Single-Eye Winks, Mouth Shapes & Full Facial Emotions
  if (faceBlendshapes && exp && meowTimer <= 0) {
    const shapes = Object.fromEntries(faceBlendshapes.map((c) => [c.categoryName, c.score]));
    const smoothExp = 1 - Math.exp(-26 * delta);
    const smoothMood = 1 - Math.exp(-14 * delta);

    const rawBlinkL = THREE.MathUtils.clamp(((shapes.eyeBlinkRight || 0) - 0.1) * 1.5, 0, 1);
    const rawBlinkR = THREE.MathUtils.clamp(((shapes.eyeBlinkLeft || 0) - 0.1) * 1.5, 0, 1);

    setExp(exp, ['blinkLeft', 'blink_l'], THREE.MathUtils.lerp(getExp(exp, ['blinkLeft', 'blink_l']), rawBlinkL, smoothExp));
    setExp(exp, ['blinkRight', 'blink_r'], THREE.MathUtils.lerp(getExp(exp, ['blinkRight', 'blink_r']), rawBlinkR, smoothExp));

    const jawOpen = THREE.MathUtils.clamp(((shapes.jawOpen || 0) - 0.06) * 1.45, 0, 1);
    const pucker = THREE.MathUtils.clamp((shapes.mouthPucker || 0) * 1.25, 0, 1);
    const wide = THREE.MathUtils.clamp((((shapes.mouthStretchLeft || 0) + (shapes.mouthStretchRight || 0)) * 0.5) * 1.25, 0, 1);

    setExp(exp, ['aa', 'a'], jawOpen * (1 - pucker * 0.5));
    setExp(exp, ['ou', 'u'], pucker);
    setExp(exp, ['ee', 'e'], wide);
    setExp(exp, ['oh', 'o'], jawOpen * pucker * 1.3);

    const browDown = ((shapes.browDownLeft || 0) + (shapes.browDownRight || 0)) * 0.5;
    const browInnerUp = shapes.browInnerUp || 0;
    const browOuterUp = ((shapes.browOuterUpLeft || 0) + (shapes.browOuterUpRight || 0)) * 0.5;
    const eyeWide = ((shapes.eyeWideLeft || 0) + (shapes.eyeWideRight || 0)) * 0.5;
    const smile = ((shapes.mouthSmileLeft || 0) + (shapes.mouthSmileRight || 0)) * 0.5;
    const frown = ((shapes.mouthFrownLeft || 0) + (shapes.mouthFrownRight || 0)) * 0.5;
    const cheekSquint = ((shapes.cheekSquintLeft || 0) + (shapes.cheekSquintRight || 0)) * 0.5;

    const targetHappy = THREE.MathUtils.clamp((smile - 0.12) * 1.4, 0, 1);
    const targetAngry = THREE.MathUtils.clamp((browDown - 0.15) * 1.8, 0, 1);
    const targetSad = THREE.MathUtils.clamp(((frown * 1.3 + browInnerUp * 0.8) - 0.18) * 1.5, 0, 1);
    const targetSurprised = THREE.MathUtils.clamp(((eyeWide * 1.2 + browOuterUp * 0.9) - 0.18) * 1.6, 0, 1);
    const targetRelaxed = THREE.MathUtils.clamp((cheekSquint - 0.25) * 1.3 * (1 - targetAngry), 0, 0.8);

    const nextHappy = THREE.MathUtils.lerp(getExp(exp, ['happy', 'joy']), targetHappy, smoothMood);
    const nextAngry = THREE.MathUtils.lerp(getExp(exp, ['angry']), targetAngry, smoothMood);
    const nextSad = THREE.MathUtils.lerp(getExp(exp, ['sad', 'sorrow']), targetSad, smoothMood);
    const nextSurprised = THREE.MathUtils.lerp(getExp(exp, ['surprised']), targetSurprised, smoothMood);
    const nextRelaxed = THREE.MathUtils.lerp(getExp(exp, ['relaxed', 'fun']), targetRelaxed, smoothMood);

    setExp(exp, ['happy', 'joy'], nextHappy);
    setExp(exp, ['angry'], nextAngry);
    setExp(exp, ['sad', 'sorrow'], nextSad);
    setExp(exp, ['surprised'], nextSurprised);
    setExp(exp, ['relaxed', 'fun'], nextRelaxed);

    const moods = [
      ['Happy', nextHappy],
      ['Angry', nextAngry],
      ['Sad', nextSad],
      ['Surprised', nextSurprised],
      ['Relaxed', nextRelaxed]
    ].sort((a, b) => b[1] - a[1]);
    if (moods[0][1] > 0.35) currentMood = moods[0][0];
  }

  // 2. Smooth Head Rotation & Eye Look
  if (faceLandmarks && meowTimer <= 0) {
    const riggedFace = Kalidokit.Face.solve(faceLandmarks, { runtime: 'mediapipe', video, smoothBlink: false });
    if (riggedFace) {
      const isVRM1 = vrm.meta?.metaVersion === '1';
      const neck = vrm.humanoid.getNormalizedBoneNode('neck');
      const hx = (isVRM1 ? -riggedFace.head.x : riggedFace.head.x) * 0.7;
      const hy = riggedFace.head.y * 0.7;
      const hz = (isVRM1 ? -riggedFace.head.z : riggedFace.head.z) * 0.7;
      slerpEuler(neck, hx, hy, hz, 16, delta);

      if (vrm.lookAt) {
        vrm.lookAt.yaw = THREE.MathUtils.radToDeg(riggedFace.pupil.x) * 0.5;
        vrm.lookAt.pitch = THREE.MathUtils.radToDeg(riggedFace.pupil.y) * 0.5;
      }
    }
  }

  // 3. Mirrored Upper Body & Arm Tracking
  if (poseLandmarks) {
    solveMirroredArms(vrm, poseLandmarks, delta);
  }

  // 4. Both Hands & All 30 Finger Joints
  let detectedHands = [];
  for (let i = 0; i < handLandmarksList.length; i++) {
    const rawLabel = handednessList[i]?.[0]?.categoryName;
    if (rawLabel === 'Left' || rawLabel === 'Right') {
      const mirroredTarget = rawLabel === 'Left' ? 'Right' : 'Left';
      rigHand(vrm, handLandmarksList[i], rawLabel, mirroredTarget, delta);
      detectedHands.push(mirroredTarget);
    }
  }

  const statusEl = document.getElementById('status');
  if (statusEl && statusEl.style.display !== 'none') {
    if (meowTimer > 0) {
      statusEl.textContent = 'Meow~! (^._.^)ﾉ';
    } else {
      const active = [
        faceLandmarks ? (currentMood ? `Face (${currentMood})` : 'Face') : null,
        poseLandmarks ? 'Body' : null,
        detectedHands.length ? `Hands (${detectedHands.join(', ')})` : null
      ].filter(Boolean);
      statusEl.textContent = active.length
        ? `Tracking: ${active.join(' + ')} | M = Meow | H = Hide UI`
        : 'Show face, arms & hands to camera... (M = Meow | H = Hide UI)';
    }
  }
}
