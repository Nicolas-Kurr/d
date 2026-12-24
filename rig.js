import * as THREE from 'three';

const kalidoUrl = ['https:', '', 'cdn.jsdelivr.net', 'npm', 'kalidokit@1.1.5', 'dist', 'kalidokit.es.js'].join('/');
const Kalidokit = await import(kalidoUrl);

const rigRotation = (vrm, boneName, rotation = { x: 0, y: 0, z: 0 }, dampener = 1, speed = 20, delta = 0.016) => {
  if (!vrm || !rotation) return;
  const bone = vrm.humanoid.getNormalizedBoneNode(boneName);
  if (!bone) return;
  const euler = new THREE.Euler(rotation.x * dampener, rotation.y * dampener, rotation.z * dampener, 'XYZ');
  const quat = new THREE.Quaternion().setFromEuler(euler);
  bone.quaternion.slerp(quat, 1 - Math.exp(-speed * delta));
};

function rigHand(vrm, landmarks, side, delta) {
  const h = Kalidokit.Hand.solve(landmarks, side);
  if (!h) return;

  const prefix = side.toLowerCase();
  const cap = side;
  rigRotation(vrm, `${prefix}Hand`, h[`${cap}Wrist`], 1, 24, delta);

  const fingers = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'];
  const joints = ['Proximal', 'Intermediate', 'Distal'];
  for (const finger of fingers) {
    for (const joint of joints) {
      rigRotation(vrm, `${prefix}${finger}${joint}`, h[`${cap}${finger}${joint}`], 1, 28, delta);
    }
  }
}

export function animateVRM(vrm, results, video, delta = 0.016) {
  const faceLandmarks = results.face?.faceLandmarks?.[0];
  const faceBlendshapes = results.face?.faceBlendshapes?.[0]?.categories;
  const poseLandmarks = results.pose?.landmarks?.[0];
  const poseWorldLandmarks = results.pose?.worldLandmarks?.[0];
  const handLandmarksList = results.hands?.landmarks || [];
  const handednessList = results.hands?.handednesses || [];

  const exp = vrm.expressionManager;

  // 1. Native ARKit Blendshapes for True Winks, Blinks & Mouth Shapes
  if (faceBlendshapes && exp) {
    const shapes = Object.fromEntries(faceBlendshapes.map((c) => [c.categoryName, c.score]));
    const smoothExp = 1 - Math.exp(-30 * delta);

    const blinkL = THREE.MathUtils.clamp((shapes.eyeBlinkLeft || 0) * 1.35, 0, 1);
    const blinkR = THREE.MathUtils.clamp((shapes.eyeBlinkRight || 0) * 1.35, 0, 1);
    exp.setValue('blinkLeft', THREE.MathUtils.lerp(exp.getValue('blinkLeft') || 0, blinkL, smoothExp));
    exp.setValue('blinkRight', THREE.MathUtils.lerp(exp.getValue('blinkRight') || 0, blinkR, smoothExp));

    const jawOpen = THREE.MathUtils.clamp((shapes.jawOpen || 0) * 1.3, 0, 1);
    const pucker = shapes.mouthPucker || 0;
    const smile = ((shapes.mouthSmileLeft || 0) + (shapes.mouthSmileRight || 0)) * 0.5;
    const wide = ((shapes.mouthStretchLeft || 0) + (shapes.mouthStretchRight || 0)) * 0.5;

    exp.setValue('aa', THREE.MathUtils.lerp(exp.getValue('aa') || 0, jawOpen * (1 - pucker * 0.6), smoothExp));
    exp.setValue('ou', THREE.MathUtils.lerp(exp.getValue('ou') || 0, pucker * 1.2, smoothExp));
    exp.setValue('ee', THREE.MathUtils.lerp(exp.getValue('ee') || 0, wide * 1.1, smoothExp));
    exp.setValue('oh', THREE.MathUtils.lerp(exp.getValue('oh') || 0, jawOpen * pucker * 1.4, smoothExp));
    exp.setValue('happy', THREE.MathUtils.lerp(exp.getValue('happy') || 0, smile * 1.1, smoothExp));
  }

  // 2. Head & Pupil Look
  if (faceLandmarks) {
    const riggedFace = Kalidokit.Face.solve(faceLandmarks, { runtime: 'mediapipe', video, smoothBlink: false });
    if (riggedFace) {
      rigRotation(vrm, 'neck', riggedFace.head, 0.75, 22, delta);
      if (vrm.lookAt) {
        vrm.lookAt.yaw = THREE.MathUtils.radToDeg(riggedFace.pupil.x) * 0.6;
        vrm.lookAt.pitch = THREE.MathUtils.radToDeg(riggedFace.pupil.y) * 0.6;
      }
    }
  }

  // 3. Body & Arm Tracking
  if (poseLandmarks && poseWorldLandmarks) {
    const legsVisible = (poseLandmarks[25]?.visibility || 0) > 0.65 && (poseLandmarks[26]?.visibility || 0) > 0.65;
    const riggedPose = Kalidokit.Pose.solve(poseWorldLandmarks, poseLandmarks, {
      runtime: 'mediapipe',
      video,
      enableLegs: legsVisible
    });

    if (riggedPose) {
      rigRotation(vrm, 'hips', riggedPose.Hips.rotation, 0.45, 15, delta);
      rigRotation(vrm, 'chest', riggedPose.Spine, 0.35, 18, delta);
      rigRotation(vrm, 'spine', riggedPose.Spine, 0.5, 18, delta);

      rigRotation(vrm, 'rightUpperArm', riggedPose.RightUpperArm, 1, 22, delta);
      rigRotation(vrm, 'rightLowerArm', riggedPose.RightLowerArm, 1, 24, delta);
      rigRotation(vrm, 'leftUpperArm', riggedPose.LeftUpperArm, 1, 22, delta);
      rigRotation(vrm, 'leftLowerArm', riggedPose.LeftLowerArm, 1, 24, delta);

      if (legsVisible) {
        rigRotation(vrm, 'leftUpperLeg', riggedPose.LeftUpperLeg, 1, 16, delta);
        rigRotation(vrm, 'leftLowerLeg', riggedPose.LeftLowerLeg, 1, 16, delta);
        rigRotation(vrm, 'rightUpperLeg', riggedPose.RightUpperLeg, 1, 16, delta);
        rigRotation(vrm, 'rightLowerLeg', riggedPose.RightLowerLeg, 1, 16, delta);
      }
    }
  }

  // 4. Both Hands & All 30 Finger Joints
  let detectedHands = [];
  for (let i = 0; i < handLandmarksList.length; i++) {
    const label = handednessList[i]?.[0]?.categoryName; // 'Left' or 'Right'
    if (label === 'Left' || label === 'Right') {
      rigHand(vrm, handLandmarksList[i], label, delta);
      detectedHands.push(label);
    }
  }

  const statusEl = document.getElementById('status');
  if (statusEl) {
    const active = [
      faceLandmarks ? 'Face & Winks' : null,
      poseLandmarks ? 'Body' : null,
      detectedHands.length ? `Hands (${detectedHands.join(', ')})` : null
    ].filter(Boolean);
    statusEl.textContent = active.length ? `Tracking: ${active.join(' + ')}` : 'Show face, body & hands to camera...';
  }
}
