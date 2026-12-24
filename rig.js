import * as THREE from 'three';

const kalidoUrl = ['https:', '', 'cdn.jsdelivr.net', 'npm', 'kalidokit@1.1.5', 'dist', 'kalidokit.es.js'].join('/');
const Kalidokit = await import(kalidoUrl);

// Smoothly rotate a normalized VRM bone with VRM 1.0 axis alignment
const rigRotation = (vrm, boneName, rotation = { x: 0, y: 0, z: 0 }, dampener = 1, speed = 14, delta = 0.016) => {
  if (!vrm || !rotation) return;
  const bone = vrm.humanoid.getNormalizedBoneNode(boneName);
  if (!bone) return;

  // VRM 1.0 normalized bones invert X and Z compared to Kalidokit's VRM 0.0 solver output
  const isVRM1 = vrm.meta?.metaVersion === '1';
  const rx = (isVRM1 ? -rotation.x : rotation.x) * dampener;
  const ry = rotation.y * dampener;
  const rz = (isVRM1 ? -rotation.z : rotation.z) * dampener;

  const euler = new THREE.Euler(rx, ry, rz, 'XYZ');
  const quat = new THREE.Quaternion().setFromEuler(euler);
  bone.quaternion.slerp(quat, 1 - Math.exp(-speed * delta));
};

// Safely set expression across both VRM 1.0 and VRM 0.0 naming conventions
const setExp = (exp, names, value) => {
  if (!exp) return;
  for (const name of names) {
    if (exp.getExpression(name)) {
      exp.setValue(name, value);
    }
  }
};

function rigHand(vrm, landmarks, side, delta) {
  const h = Kalidokit.Hand.solve(landmarks, side);
  if (!h) return;

  const prefix = side.toLowerCase();
  const cap = side;
  rigRotation(vrm, `${prefix}Hand`, h[`${cap}Wrist`], 1, 18, delta);

  const fingers = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'];
  const joints = ['Proximal', 'Intermediate', 'Distal'];
  for (const finger of fingers) {
    for (const joint of joints) {
      rigRotation(vrm, `${prefix}${finger}${joint}`, h[`${cap}${finger}${joint}`], 1, 22, delta);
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

  // 1. Universal Blinks, Single-Eye Winks & Mouth Shapes (VRM 1.0 + VRM 0.0)
  if (faceBlendshapes && exp) {
    const shapes = Object.fromEntries(faceBlendshapes.map((c) => [c.categoryName, c.score]));
    const smoothExp = 1 - Math.exp(-26 * delta);

    // MediaPipe webcam is un-mirrored, so eyeBlinkLeft is user's right eye on screen
    const rawBlinkL = THREE.MathUtils.clamp(((shapes.eyeBlinkRight || 0) - 0.12) * 1.45, 0, 1);
    const rawBlinkR = THREE.MathUtils.clamp(((shapes.eyeBlinkLeft || 0) - 0.12) * 1.45, 0, 1);

    const prevL = exp.getValue('blinkLeft') ?? exp.getValue('blink_l') ?? 0;
    const prevR = exp.getValue('blinkRight') ?? exp.getValue('blink_r') ?? 0;

    const nextL = THREE.MathUtils.lerp(prevL, rawBlinkL, smoothExp);
    const nextR = THREE.MathUtils.lerp(prevR, rawBlinkR, smoothExp);

    setExp(exp, ['blinkLeft', 'blink_l'], nextL);
    setExp(exp, ['blinkRight', 'blink_r'], nextR);

    // Mouth shapes
    const jawOpen = THREE.MathUtils.clamp(((shapes.jawOpen || 0) - 0.08) * 1.4, 0, 1);
    const pucker = THREE.MathUtils.clamp((shapes.mouthPucker || 0) * 1.2, 0, 1);
    const smile = THREE.MathUtils.clamp((((shapes.mouthSmileLeft || 0) + (shapes.mouthSmileRight || 0)) * 0.5) * 1.2, 0, 1);
    const wide = THREE.MathUtils.clamp((((shapes.mouthStretchLeft || 0) + (shapes.mouthStretchRight || 0)) * 0.5) * 1.2, 0, 1);

    setExp(exp, ['aa', 'a'], jawOpen * (1 - pucker * 0.5));
    setExp(exp, ['ou', 'u'], pucker);
    setExp(exp, ['ee', 'e'], wide);
    setExp(exp, ['oh', 'o'], jawOpen * pucker * 1.3);
    setExp(exp, ['happy', 'joy'], smile);
  }

  // 2. Smooth Head Rotation & Eye Look
  if (faceLandmarks) {
    const riggedFace = Kalidokit.Face.solve(faceLandmarks, { runtime: 'mediapipe', video, smoothBlink: false });
    if (riggedFace) {
      rigRotation(vrm, 'neck', riggedFace.head, 0.7, 16, delta);
      if (vrm.lookAt) {
        vrm.lookAt.yaw = THREE.MathUtils.radToDeg(riggedFace.pupil.x) * 0.5;
        vrm.lookAt.pitch = THREE.MathUtils.radToDeg(riggedFace.pupil.y) * 0.5;
      }
    }
  }

  // 3. Anti-Tweak Upper Body & Arm Tracking
  if (poseLandmarks && poseWorldLandmarks) {
    // Only animate upper body if shoulders are clearly visible
    const shouldersVisible = (poseLandmarks[11]?.visibility || 0) > 0.6 && (poseLandmarks[12]?.visibility || 0) > 0.6;

    if (shouldersVisible) {
      const riggedPose = Kalidokit.Pose.solve(poseWorldLandmarks, poseLandmarks, {
        runtime: 'mediapipe',
        video,
        enableLegs: false // Prevents lower-body/hip twisting when sitting at a desk
      });

      if (riggedPose) {
        rigRotation(vrm, 'hips', riggedPose.Hips.rotation, 0.25, 10, delta);
        rigRotation(vrm, 'chest', riggedPose.Spine, 0.25, 12, delta);
        rigRotation(vrm, 'spine', riggedPose.Spine, 0.35, 12, delta);

        // Smooth arm tracking without wild snapping
        rigRotation(vrm, 'rightUpperArm', riggedPose.RightUpperArm, 0.9, 14, delta);
        rigRotation(vrm, 'rightLowerArm', riggedPose.RightLowerArm, 0.9, 16, delta);
        rigRotation(vrm, 'leftUpperArm', riggedPose.LeftUpperArm, 0.9, 14, delta);
        rigRotation(vrm, 'leftLowerArm', riggedPose.LeftLowerArm, 0.9, 16, delta);
      }
    }
  }

  // 4. Both Hands & Fingers
  let detectedHands = [];
  for (let i = 0; i < handLandmarksList.length; i++) {
    const rawLabel = handednessList[i]?.[0]?.categoryName;
    if (rawLabel === 'Left' || rawLabel === 'Right') {
      rigHand(vrm, handLandmarksList[i], rawLabel, delta);
      detectedHands.push(rawLabel);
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
