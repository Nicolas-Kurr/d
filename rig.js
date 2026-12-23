import * as THREE from 'three';

const kalidoUrl = ['https:', '', 'cdn.jsdelivr.net', 'npm', 'kalidokit@1.1.5', 'dist', 'kalidokit.es.js'].join('/');
const Kalidokit = await import(kalidoUrl);

// Frame-rate independent smooth rotation helper
const rigRotation = (vrm, boneName, rotation = { x: 0, y: 0, z: 0 }, dampener = 1, speed = 18, delta = 0.016) => {
  if (!vrm || !rotation) return;
  const bone = vrm.humanoid.getNormalizedBoneNode(boneName);
  if (!bone) return;
  const euler = new THREE.Euler(rotation.x * dampener, rotation.y * dampener, rotation.z * dampener, 'XYZ');
  const quat = new THREE.Quaternion().setFromEuler(euler);
  const alpha = 1 - Math.exp(-speed * delta);
  bone.quaternion.slerp(quat, alpha);
};

// Animates wrist + all 15 finger joints cleanly
function rigHand(vrm, landmarks, side, delta) {
  const h = Kalidokit.Hand.solve(landmarks, side);
  if (!h) return;

  const prefix = side.toLowerCase(); // 'left' or 'right'
  const cap = side;                  // 'Left' or 'Right'

  rigRotation(vrm, `${prefix}Hand`, h[`${cap}Wrist`], 1, 22, delta);

  const fingers = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'];
  const joints = ['Proximal', 'Intermediate', 'Distal'];

  for (const finger of fingers) {
    for (const joint of joints) {
      rigRotation(vrm, `${prefix}${finger}${joint}`, h[`${cap}${finger}${joint}`], 1, 26, delta);
    }
  }
}

export function animateVRM(vrm, results, video, delta = 0.016) {
  const faceLandmarks = results.faceLandmarks?.[0];
  const faceBlendshapes = results.faceBlendshapes?.[0]?.categories;
  const poseLandmarks = results.poseLandmarks?.[0];
  const poseWorldLandmarks = results.poseWorldLandmarks?.[0];
  const leftHandLandmarks = results.leftHandLandmarks?.[0];
  const rightHandLandmarks = results.rightHandLandmarks?.[0];

  const exp = vrm.expressionManager;

  // 1. Native Neural Blendshapes for Crisp Winks, Blinks & Mouth Expressions
  if (faceBlendshapes && exp) {
    const shapes = Object.fromEntries(faceBlendshapes.map((c) => [c.categoryName, c.score]));

    // Boost sensitivity slightly so natural winks close the eyelid completely
    const targetBlinkL = THREE.MathUtils.clamp((shapes.eyeBlinkLeft || 0) * 1.35, 0, 1);
    const targetBlinkR = THREE.MathUtils.clamp((shapes.eyeBlinkRight || 0) * 1.35, 0, 1);

    const smoothExp = 1 - Math.exp(-28 * delta);
    exp.setValue('blinkLeft', THREE.MathUtils.lerp(exp.getValue('blinkLeft') || 0, targetBlinkL, smoothExp));
    exp.setValue('blinkRight', THREE.MathUtils.lerp(exp.getValue('blinkRight') || 0, targetBlinkR, smoothExp));

    // Mouth vowels & expressions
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

  // 2. Head Rotation & Pupil Gaze via Kalidokit Face Solver
  if (faceLandmarks) {
    const riggedFace = Kalidokit.Face.solve(faceLandmarks, {
      runtime: 'mediapipe',
      video: video,
      smoothBlink: false
    });

    if (riggedFace) {
      rigRotation(vrm, 'neck', riggedFace.head, 0.75, 20, delta);

      if (vrm.lookAt) {
        vrm.lookAt.yaw = THREE.MathUtils.radToDeg(riggedFace.pupil.x) * 0.6;
        vrm.lookAt.pitch = THREE.MathUtils.radToDeg(riggedFace.pupil.y) * 0.6;
      }
    }
  }

  // 3. Pristine Upper-Body & Arm Tracking
  if (poseLandmarks && poseWorldLandmarks) {
    // Only solve legs if ankles/knees are actually visible in the lower frame
    const leftKneeVisible = (poseLandmarks[25]?.visibility || 0) > 0.65;
    const rightKneeVisible = (poseLandmarks[26]?.visibility || 0) > 0.65;

    const riggedPose = Kalidokit.Pose.solve(poseWorldLandmarks, poseLandmarks, {
      runtime: 'mediapipe',
      video: video,
      enableLegs: leftKneeVisible && rightKneeVisible
    });

    if (riggedPose) {
      rigRotation(vrm, 'hips', riggedPose.Hips.rotation, 0.45, 14, delta);
      rigRotation(vrm, 'chest', riggedPose.Spine, 0.35, 16, delta);
      rigRotation(vrm, 'spine', riggedPose.Spine, 0.5, 16, delta);

      // Shoulders & Arms
      rigRotation(vrm, 'rightUpperArm', riggedPose.RightUpperArm, 1, 20, delta);
      rigRotation(vrm, 'rightLowerArm', riggedPose.RightLowerArm, 1, 22, delta);
      rigRotation(vrm, 'leftUpperArm', riggedPose.LeftUpperArm, 1, 20, delta);
      rigRotation(vrm, 'leftLowerArm', riggedPose.LeftLowerArm, 1, 22, delta);

      if (leftKneeVisible && rightKneeVisible) {
        rigRotation(vrm, 'leftUpperLeg', riggedPose.LeftUpperLeg, 1, 16, delta);
        rigRotation(vrm, 'leftLowerLeg', riggedPose.LeftLowerLeg, 1, 16, delta);
        rigRotation(vrm, 'rightUpperLeg', riggedPose.RightUpperLeg, 1, 16, delta);
        rigRotation(vrm, 'rightLowerLeg', riggedPose.RightLowerLeg, 1, 16, delta);
      }
    }
  }

  // 4. High-Precision Hand & Finger Tracking
  if (leftHandLandmarks) rigHand(vrm, leftHandLandmarks, 'Left', delta);
  if (rightHandLandmarks) rigHand(vrm, rightHandLandmarks, 'Right', delta);

  // Live status indicator
  const statusEl = document.getElementById('status');
  if (statusEl) {
    const active = [
      faceLandmarks ? 'Face & Winks' : null,
      poseLandmarks ? 'Body' : null,
      leftHandLandmarks ? 'Left Hand' : null,
      rightHandLandmarks ? 'Right Hand' : null
    ].filter(Boolean);
    statusEl.textContent = active.length ? `Tracking: ${active.join(' + ')}` : 'Step back slightly so camera sees you...';
  }
}
