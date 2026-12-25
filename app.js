import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { animateVRM, triggerMeow } from './faceRig.js?v=15';

const statusEl = document.getElementById('status');
const setStatus = (msg) => { statusEl.textContent = msg; console.log(msg); };

const cdnBase = ['https:', '', 'cdn.jsdelivr.net', 'npm', '@mediapipe', 'tasks-vision@0.10.14'].join('/');
const modelsBase = atob('aHR0cHM6Ly9zdG9yYWdlLmdvb2dsZWFwaXMuY29tL21lZGlhcGlwZS1tb2RlbHM=');

const faceModelUrl = modelsBase + '/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const handModelUrl = modelsBase + '/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const poseModelUrl = modelsBase + '/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

const { FaceLandmarker, HandLandmarker, PoseLandmarker, FilesetResolver } = await import(cdnBase + '/vision_bundle.mjs');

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

// Load meow.mp3 from repository root
const meowAudio = new Audio('./meow.mp3');
meowAudio.preload = 'auto';

window.addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  if (key === 'm' && !e.repeat) {
    meowAudio.currentTime = 0;
    meowAudio.play().catch((err) => console.warn('Click page first to enable meow.mp3:', err.message));
    triggerMeow();
  } else if (key === 'h' && !e.repeat) {
    statusEl.style.display = statusEl.style.display === 'none' ? 'block' : 'none';
  }
});

const clock = new THREE.Clock();
let currentVrm = null;
let faceLandmarker = null;
let handLandmarker = null;
let poseLandmarker = null;
let lastVideoTime = -1;
const video = document.getElementById('webcam');

function animate() {
  requestAnimationFrame(animate);
  const delta = Math.min(clock.getDelta(), 0.05);

  if (currentVrm) {
    let results = { face: null, hands: null, pose: null };
    if (video.readyState >= 2 && video.currentTime !== lastVideoTime) {
      lastVideoTime = video.currentTime;
      const now = performance.now();
      try {
        results = {
          face: faceLandmarker ? faceLandmarker.detectForVideo(video, now) : null,
          hands: handLandmarker ? handLandmarker.detectForVideo(video, now) : null,
          pose: poseLandmarker ? poseLandmarker.detectForVideo(video, now) : null
        };
      } catch (err) {
        console.warn('Frame skipped:', err.message);
      }
    }
    animateVRM(currentVrm, results, video, delta);
    currentVrm.update(delta);
  }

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

    // Tune VRM SpringBones for livelier hair, outfit & chest jiggle physics
    if (vrm.springBoneManager) {
      for (const joint of vrm.springBoneManager.joints) {
        joint.settings.stiffness *= 0.65;
        joint.settings.dragForce *= 0.75;
      }
    }

    const leftArm = vrm.humanoid.getNormalizedBoneNode('leftUpperArm');
    const rightArm = vrm.humanoid.getNormalizedBoneNode('rightUpperArm');
    if (leftArm) leftArm.rotation.z = 1.25;
    if (rightArm) rightArm.rotation.z = -1.25;

    scene.add(vrm.scene);
    currentVrm = vrm;

    const box = new THREE.Box3().setFromObject(vrm.scene);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    camera.position.set(center.x, center.y + size.y * 0.14, size.y * 1.4);
    camera.lookAt(center.x, center.y + size.y * 0.12, center.z);
    setStatus('Avatar loaded! Starting AI tracking...');
  },
  (progress) => {
    if (progress.total > 0) {
      setStatus(`Loading egirl.vrm: ${Math.round((progress.loaded / progress.total) * 100)}%`);
    }
  },
  (error) => setStatus('Error loading egirl.vrm: ' + error.message)
);

async function initTracking() {
  try {
    const vision = await FilesetResolver.forVisionTasks(cdnBase + '/wasm');

    [faceLandmarker, handLandmarker, poseLandmarker] = await Promise.all([
      FaceLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: faceModelUrl, delegate: 'GPU' },
        runningMode: 'VIDEO',
        outputFaceBlendshapes: true,
        numFaces: 1
      }),
      HandLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: handModelUrl, delegate: 'GPU' },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.4,
        minHandPresenceConfidence: 0.4,
        minTrackingConfidence: 0.4
      }),
      PoseLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: poseModelUrl, delegate: 'GPU' },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5
      })
    ]);

    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 } }
    });
    video.srcObject = stream;
    setStatus('Tracking Active! (M = Meow | H = Hide UI)');
  } catch (err) {
    setStatus('Tracking setup error: ' + err.message);
    console.error(err);
  }
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

initTracking();
