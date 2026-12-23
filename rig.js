import * as THREE from 'three';

const kalidoUrl = ['https:', '', 'cdn.jsdelivr.net', 'npm', 'kalidokit@1.1.5', 'dist', 'kalidokit.es.js'].join('/');
const Kalidokit = await import(kalidoUrl);

const rigRotation = (vrm, boneName, rotation = { x: 0, y: 0, z: 0 }, dampener = 1, lerpAmount = 0.4) => {
  if (!vrm || !rotation) return;
  const bone = vrm.humanoid.getNormalizedBoneNode(boneName);
  if (!bone) return;
  const euler = new THREE.Euler(rotation.x * dampener, rotation.y * dampener, rotation.z * dampener, 'XYZ');
  const quat = new THREE.Quaternion().setFromEuler(euler);
  bone.quaternion.slerp(quat, lerpAmount);
};

// Animates all 15 finger joints + wrist on one hand
function rigHand(vrm, landmarks, side) {
  const h = Kalidokit.Hand.solve(landmarks, side);
  if (!h) return;

  const prefix = side.toLowerCase();
  const cap = side;
  const speed = 0.65;

  rigRotation(vrm, `${prefix}Hand`, h[`${cap}Wrist`], 1, 0.5);

  const fingers = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'];
  const joints = ['Proximal', 'Intermediate', 'Distal'];

  for (const finger of fingers) {
    for (const joint of joints) {
      rigRotation(vrm, `${prefix}${finger}${joint}`, h[`${cap}${finger}${joint}`], 1, speed);
    }
  }
}

export function animateVRM(vrm, results, video) {
  const faceLandmarks = results.faceLandmarks?.[0];
  const poseLandmarks = results.poseLandmarks?.[0];
  const poseWorldLandmarks = results.poseWorldLandmarks?.[0];
  const leftHandLandmarks = results.leftHandLandmarks?.[0];
  const rightHandLandmarks = results.rightHandLandmarks?.[0];

  // 1. Face: Head, Independent Winks & Blinks, Eye Gaze & Vowel Mouth Shapes
  if (faceLandmarks) {
    const riggedFace = Kalidokit.Face.solve(faceLandmarks, {
      runtime: 'mediapipe',
      video: video,
      smoothBlink: false // Must be false so left and right eyes wink independently
    });

    if (riggedFace) {
      rigRotation(vrm, 'neck', riggedFace.head, 0.7, 0.35);

      const exp = vrm.expressionManager;

      // Boost wink sensitivity so closing one eye fully closes the avatar's eye
      const rawLeftBlink = THREE.MathUtils.clamp((1 - riggedFace.eye.l) * 1.25, 0, 1);
      const rawRightBlink = THREE.MathUtils.clamp((1 - riggedFace.eye.r) * 1.25, 0, 1);

      exp.setValue('blinkLeft', THREE.MathUtils.lerp(exp.getValue('blinkLeft') || 0, rawLeftBlink, 0.6));
      exp.setValue('blinkRight', THREE.MathUtils.lerp(exp.getValue('blinkRight') || 0, rawRightBlink, 0.6));

      // Vowel Mouth Shapes
      const mouth = riggedFace.mouth.shape;
      exp.setValue('aa', THREE.MathUtils.lerp(exp.getValue('aa') || 0, mouth.A, 0.5));
      exp.setValue('ih', THREE.MathUtils.lerp(exp.getValue('ih') || 0, mouth.I, 0.5));
      exp.setValue('ou', THREE.MathUtils.lerp(exp.getValue('ou') || 0, mouth.U, 0.5));
      exp.setValue('ee', THREE.MathUtils.lerp(exp.getValue('ee') || 0, mouth.E, 0.5));
      exp.setValue('oh', THREE.MathUtils.lerp(exp.getValue('oh') || 0, mouth.O, 0.5));

      if (vrm.lookAt) {
        vrm.lookAt.yaw = THREE.MathUtils.radToDeg(riggedFace.pupil.x) * 0.5;
        vrm.lookAt.pitch = THREE.MathUtils.radToDeg(riggedFace.pupil.y) * 0.5;
      }
    }
  }

  // 2. Full Body & Arms Pose
  if (poseLandmarks && poseWorldLandmarks) {
    const riggedPose = Kalidokit.Pose.solve(poseWorldLandmarks, poseLandmarks, {
      runtime: 'mediapipe',
      video: video,
      enableLegs: true
    });

    if (riggedPose) {
      rigRotation(vrm, 'hips', riggedPose.Hips.rotation, 0.5, 0.3);
      rigRotation(vrm, 'chest', riggedPose.Spine, 0.35, 0.3);
      rigRotation(vrm, 'spine', riggedPose.Spine, 0.45, 0.3);

      rigRotation(vrm, 'rightUpperArm', riggedPose.RightUpperArm, 1, 0.4);
      rigRotation(vrm, 'rightLowerArm', riggedPose.RightLowerArm, 1, 0.4);
      rigRotation(vrm, 'leftUpperArm', riggedPose.LeftUpperArm, 1, 0.4);
      rigRotation(vrm, 'leftLowerArm', riggedPose.LeftLowerArm, 1, 0.4);

      rigRotation(vrm, 'leftUpperLeg', riggedPose.LeftUpperLeg, 1, 0.3);
      rigRotation(vrm, 'leftLowerLeg', riggedPose.LeftLowerLeg, 1, 0.3);
      rigRotation(vrm, 'rightUpperLeg', riggedPose.RightUpperLeg, 1, 0.3);
      rigRotation(vrm, 'rightLowerLeg', riggedPose.RightLowerLeg, 1, 0.3);
    }
  }

  // 3. Individual Finger & Wrist Tracking
  if (leftHandLandmarks) rigHand(vrm, leftHandLandmarks, 'Left');
  if (rightHandLandmarks) rigHand(vrm, rightHandLandmarks, 'Right');

  // Live status indicator
  const statusEl = document.getElementById('status');
  if (statusEl) {
    const active = [
      faceLandmarks ? 'Face & Winks' : null,
      poseLandmarks ? 'Body' : null,
      (leftHandLandmarks || rightHandLandmarks) ? 'Fingers' : null
    ].filter(Boolean);
    statusEl.textContent = active.length ? `Tracking: ${active.join(' + ')}` : 'Show face & hands to camera...';
  }
}
