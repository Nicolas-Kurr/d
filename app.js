import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { animateVRM } from './rig.js?v=6';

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
  const delta = Math.min(clock.getDelta(), 0.05);

  if (holisticLandmarker && currentVrm && video.readyState >= 2 && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const results = holisticLandmarker.detectForVideo(video, performance.now());
    animateVRM(currentVrm, results, video, delta);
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
    setStatus('Avatar loaded! Starting HD tracking...');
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
      runningMode: 'VIDEO',
      outputFaceBlendshapes: true,
      minFaceDetectionConfidence: 0.4,
      minFacePresenceConfidence: 0.4,
      minPoseDetectionConfidence: 0.4,
      minPosePresenceConfidence: 0.4,
      minHandLandmarksConfidence: 0.35
    });

    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } }
    });
    video.srcObject = stream;
    setStatus('Pristine face, hand & body tracking active!');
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
