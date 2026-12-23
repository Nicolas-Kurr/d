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

const rigPosition = (vrm, boneName, position = { x: 0, y: 0, z: 0 }, dampener = 1, lerpAmount = 0.3) => {
  if (!vrm || !position) return;
  const bone = vrm.humanoid.getNormalizedBoneNode(boneName);
  if (!bone) return;
  const vector = new THREE.Vector3(position.x * dampener, position.y * dampener, -position.z * dampener);
  bone.position.lerp(vector, lerpAmount);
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
      video: video
    });

    if (riggedPose) {
      rigRotation(vrm, 'hips', riggedPose.Hips.rotation, 0.7);
      rigPosition(vrm, 'hips', {
        x: riggedPose.Hips.position.x,
        y: riggedPose.Hips.position.y + 1,
        z: -riggedPose.Hips.position.z
      }, 1, 0.07);

      rigRotation(vrm, 'chest', riggedPose.Spine, 0.25, 0.3);
      rigRotation(vrm, 'spine', riggedPose.Spine, 0.45, 0.3);

      rigRotation(vrm, 'rightUpperArm', riggedPose.RightUpperArm, 1, 0.35);
      rigRotation(vrm, 'rightLowerArm', riggedPose.RightLowerArm, 1, 0.35);
      rigRotation(vrm, 'leftUpperArm', riggedPose.LeftUpperArm, 1, 0.35);
      rigRotation(vrm, 'leftLowerArm', riggedPose.LeftLowerArm, 1, 0.35);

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
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { animateVRM } from './rig.js';

const statusEl = document.getElementById('status');
const setStatus = (msg) => { statusEl.textContent = msg; console.log(msg); };

const cdnBase = ['https:', '', 'cdn.jsdelivr.net', 'npm', '@mediapipe', 'tasks-vision@0.10.14'].join('/');
const holisticModelUrl = atob('aHR0cHM6Ly9zdG9yYWdlLmdvb2dsZWFwaXMuY29tL21lZGlhcGlwZS1tb2RlbHMvaG9saXN0aWNfbGFuZG1hcmtlci9ob2xpc3RpY19sYW5kbWFya2VyL2Zsb2F0MTYvMS9ob2xpc3RpY19sYW5kbWFya2VyLnRhc2s=');

const { HolisticLandmarker, FilesetResolver } = await import(cdnBase + '/vision_bundle.mjs');

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.05, 50);
camera.position.set(0, 1.15, 2.2);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(window.devicePixelRatio);
document.body.appendChild(renderer.domElement);

const light = new THREE.DirectionalLight(0xffffff, 2.5);
light.position.set(1, 2, 2);
scene.add(light);
scene.add(new THREE.AmbientLight(0xffffff, 1.2));

const clock = new THREE.Clock();
let currentVrm = null;
let holisticLandmarker = null;
let lastVideoTime = -1;
const video = document.getElementById('webcam');

function animate() {
  requestAnimationFrame(animate);
  const delta = clock.getDelta();

  if (holisticLandmarker && currentVrm && video.readyState >= 2 && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const results = holisticLandmarker.detectForVideo(video, performance.now());
    animateVRM(currentVrm, results, video);
  }

  if (currentVrm) currentVrm.update(delta);
  renderer.render(scene, camera);
}
animate();

setStatus('Loading egirl.vrm...');
const loader = new GLTFLoader();
loader.register((parser) => new VRMLoaderPlugin(parser));

loader.load(
  './egirl.vrm',
  (gltf) => {
    const vrm = gltf.userData.vrm;
    VRMUtils.removeUnnecessaryVertices(gltf.scene);
    VRMUtils.removeUnnecessaryJoints(gltf.scene);
    VRMUtils.rotateVRM0(vrm);

    const leftArm = vrm.humanoid.getNormalizedBoneNode('leftUpperArm');
    const rightArm = vrm.humanoid.getNormalizedBoneNode('rightUpperArm');
    if (leftArm) leftArm.rotation.z = 1.2;
    if (rightArm) rightArm.rotation.z = -1.2;

    scene.add(vrm.scene);
    currentVrm = vrm;

    const box = new THREE.Box3().setFromObject(vrm.scene);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    camera.position.set(center.x, center.y + size.y * 0.12, size.y * 1.45);
    camera.lookAt(center.x, center.y + size.y * 0.1, center.z);
    setStatus('Avatar loaded! Starting full-body & hand tracking...');
  },
  (progress) => {
    if (progress.total > 0) {
      setStatus(`Loading egirl.vrm: ${Math.round((progress.loaded / progress.total) * 100)}%`);
    }
  },
  (error) => {
    setStatus('Error loading egirl.vrm: ' + error.message);
  }
);

async function initTracking() {
  try {
    const vision = await FilesetResolver.forVisionTasks(cdnBase + '/wasm');
    holisticLandmarker = await HolisticLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: holisticModelUrl,
        delegate: 'GPU'
      },
      runningMode: 'VIDEO'
    });

    const stream = await navigator.mediaDevices.getUserMedia({ video: true });
    video.srcObject = stream;
    setStatus('Full-body, hand & face tracking active!');
  } catch (err) {
    setStatus('Camera/Tracking error: ' + err.message);
  }
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

initTracking();


