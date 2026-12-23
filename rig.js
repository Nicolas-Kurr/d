import * as THREE from 'three';

const kalidoUrl = ['https:', '', 'cdn.jsdelivr.net', 'npm', 'kalidokit@1.1.5', 'dist', 'kalidokit.es.js'].join('/');
const Kalidokit = await import(kalidoUrl);

const rigRotation = (vrm, boneName, rotation = { x: 0, y: 0, z: 0 }, dampener = 1, lerpAmount = 0.35) => {
  if (!vrm || !rotation) return;
  const bone = vrm.humanoid.getNormalizedBoneNode(boneName);
  if (!bone) return;
  const euler = new THREE.Euler(rotation.x * dampener, rotation.y * dampener, rotation.z * dampener, 'XYZ');
  const quat = new THREE.Quaternion().setFromEuler(euler);
  bone.quaternion.slerp(quat, lerpAmount);
};

export function animateVRM(vrm, results, video) {
  const faceLandmarks = results.faceLandmarks?.[0];
  const poseLandmarks = results.poseLandmarks?.[0];
  const poseWorldLandmarks = results.poseWorldLandmarks?.[0];
  const leftHandLandmarks = results.leftHandLandmarks?.[0];
  const rightHandLandmarks = results.rightHandLandmarks?.[0];

  // 1. Face: Head, Blinks, Eye Gaze & Vowel Mouth Shapes
  if (faceLandmarks) {
    const riggedFace = Kalidokit.Face.solve(faceLandmarks, {
      runtime: 'mediapipe',
      video: video,
      smoothBlink: true,
      blinkSettings: [0.25, 0.75]
    });

    if (riggedFace) {
      rigRotation(vrm, 'neck', riggedFace.head, 0.7, 0.35);

      const exp = vrm.expressionManager;
      exp.setValue('blinkLeft', THREE.MathUtils.lerp(exp.getValue('blinkLeft') || 0, 1 - riggedFace.eye.l, 0.5));
      exp.setValue('blinkRight', THREE.MathUtils.lerp(exp.getValue('blinkRight') || 0, 1 - riggedFace.eye.r, 0.5));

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

      // Arms (mirrored for webcam view)
      rigRotation(vrm, 'rightUpperArm', riggedPose.RightUpperArm, 1, 0.4);
      rigRotation(vrm, 'rightLowerArm', riggedPose.RightLowerArm, 1, 0.4);
      rigRotation(vrm, 'leftUpperArm', riggedPose.LeftUpperArm, 1, 0.4);
      rigRotation(vrm, 'leftLowerArm', riggedPose.LeftLowerArm, 1, 0.4);

      // Legs
      rigRotation(vrm, 'leftUpperLeg', riggedPose.LeftUpperLeg, 1, 0.3);
      rigRotation(vrm, 'leftLowerLeg', riggedPose.LeftLowerLeg, 1, 0.3);
      rigRotation(vrm, 'rightUpperLeg', riggedPose.RightUpperLeg, 1, 0.3);
      rigRotation(vrm, 'rightLowerLeg', riggedPose.RightLowerLeg, 1, 0.3);
    }
  }

  // 3. Left Hand & Fingers
  if (leftHandLandmarks) {
    const h = Kalidokit.Hand.solve(leftHandLandmarks, 'Left');
    if (h) {
      rigRotation(vrm, 'leftHand', h.LeftWrist);
      rigRotation(vrm, 'leftRingProximal', h.LeftRingProximal);
      rigRotation(vrm, 'leftRingIntermediate', h.LeftRingIntermediate);
      rigRotation(vrm, 'leftRingDistal', h.LeftRingDistal);
      rigRotation(vrm, 'leftIndexProximal', h.LeftIndexProximal);
      rigRotation(vrm, 'leftIndexIntermediate', h.LeftIndexIntermediate);
      rigRotation(vrm, 'leftIndexDistal', h.LeftIndexDistal);
      rigRotation(vrm, 'leftMiddleProximal', h.LeftMiddleProximal);
      rigRotation(vrm, 'leftMiddleIntermediate', h.LeftMiddleIntermediate);
      rigRotation(vrm, 'leftMiddleDistal', h.LeftMiddleDistal);
      rigRotation(vrm, 'leftThumbProximal', h.LeftThumbProximal);
      rigRotation(vrm, 'leftThumbIntermediate', h.LeftThumbIntermediate);
      rigRotation(vrm, 'leftThumbDistal', h.LeftThumbDistal);
      rigRotation(vrm, 'leftLittleProximal', h.LeftLittleProximal);
      rigRotation(vrm, 'leftLittleIntermediate', h.LeftLittleIntermediate);
      rigRotation(vrm, 'leftLittleDistal', h.LeftLittleDistal);
    }
  }

  // 4. Right Hand & Fingers
  if (rightHandLandmarks) {
    const h = Kalidokit.Hand.solve(rightHandLandmarks, 'Right');
    if (h) {
      rigRotation(vrm, 'rightHand', h.RightWrist);
      rigRotation(vrm, 'rightRingProximal', h.RightRingProximal);
      rigRotation(vrm, 'rightRingIntermediate', h.RightRingIntermediate);
      rigRotation(vrm, 'rightRingDistal', h.RightRingDistal);
      rigRotation(vrm, 'rightIndexProximal', h.RightIndexProximal);
      rigRotation(vrm, 'rightIndexIntermediate', h.RightIndexIntermediate);
      rigRotation(vrm, 'rightIndexDistal', h.RightIndexDistal);
      rigRotation(vrm, 'rightMiddleProximal', h.RightMiddleProximal);
      rigRotation(vrm, 'rightMiddleIntermediate', h.RightMiddleIntermediate);
      rigRotation(vrm, 'rightMiddleDistal', h.RightMiddleDistal);
      rigRotation(vrm, 'rightThumbProximal', h.RightThumbProximal);
      rigRotation(vrm, 'rightThumbIntermediate', h.RightThumbIntermediate);
      rigRotation(vrm, 'rightThumbDistal', h.RightThumbDistal);
      rigRotation(vrm, 'rightLittleProximal', h.RightLittleProximal);
      rigRotation(vrm, 'rightLittleIntermediate', h.RightLittleIntermediate);
      rigRotation(vrm, 'rightLittleDistal', h.RightLittleDistal);
    }
  }
}
