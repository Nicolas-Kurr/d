import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';

const statusEl = document.getElementById('status');
const setStatus = (msg) => { statusEl.textContent = msg; console.log(msg); };

const cdnBase = ['https:', '', 'cdn.jsdelivr.net', 'npm', '@mediapipe', 'tasks-vision@0.10.14'].join('/');
const modelTaskUrl = atob('aHR0cHM6Ly9zdG9yYWdlLmdvb2dsZWFwaXMuY29tL21lZGlhcGlwZS1tb2RlbHMvZmFjZV9sYW5kbWFya2VyL2ZhY2VfbGFuZG1hcmtlci9mbG9hdDE2LzEvZmFjZV9sYW5kbWFya2VyLnRhc2s=');

const { FaceLandmarker, FilesetResolver } = await import(cdnBase + '/vision_bundle.mjs');

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.05, 50);
camera.position.set(0, 1.35, 1.4);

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
let faceLandmarker = null;
let lastVideoTime = -1;
const video = document.getElementById('webcam');

function animate() {
  requestAnimationFrame(animate);
  const delta = clock.getDelta();

  if (faceLandmarker && currentVrm && video.readyState >= 2 && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const results = faceLandmarker.detectForVideo(video, performance.now());

    if (results.faceBlendshapes?.length > 0) {
      const shapes = Object.fromEntries(
        results.faceBlendshapes[0].categories.map((c) => [c.categoryName, c.score])
      );
      currentVrm.expressionManager.setValue('blinkLeft', shapes.eyeBlinkLeft || 0);
      currentVrm.expressionManager.setValue('blinkRight', shapes.eyeBlinkRight || 0);
      currentVrm.expressionManager.setValue('aa', shapes.jawOpen || 0);
      currentVrm.expressionManager.setValue('happy', ((shapes.mouthSmileLeft || 0) + (shapes.mouthSmileRight || 0)) / 2);
    }

    if (results.facialTransformationMatrixes?.length > 0) {
      const matrix = new THREE.Matrix4().fromArray(results.facialTransformationMatrixes[0].data);
      const euler = new THREE.Euler().setFromRotationMatrix(matrix);
      const neck = currentVrm.humanoid.getNormalizedBoneNode('neck');
      if (neck) {
        neck.rotation.x = THREE.MathUtils.lerp(neck.rotation.x, -euler.x * 0.7, 0.3);
        neck.rotation.y = THREE.MathUtils.lerp(neck.rotation.y, -euler.y * 0.7, 0.3);
        neck.rotation.z = THREE.MathUtils.lerp(neck.rotation.z, euler.z * 0.7, 0.3);
      }
    }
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

    // Relax arms down from default T-pose
    const leftArm = vrm.humanoid.getNormalizedBoneNode('leftUpperArm');
    const rightArm = vrm.humanoid.getNormalizedBoneNode('rightUpperArm');
    if (leftArm) leftArm.rotation.z = 1.2;
    if (rightArm) rightArm.rotation.z = -1.2;

    scene.add(vrm.scene);
    currentVrm = vrm;

    const box = new THREE.Box3().setFromObject(vrm.scene);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    camera.position.set(center.x, box.max.y - size.y * 0.18, size.y * 0.95);
    camera.lookAt(center.x, box.max.y - size.y * 0.18, center.z);
    setStatus('Avatar loaded! Starting camera...');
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
    faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: modelTaskUrl,
        delegate: 'GPU'
      },
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
      runningMode: 'VIDEO'
    });

    const stream = await navigator.mediaDevices.getUserMedia({ video: true });
    video.srcObject = stream;
    setStatus('Tracking active!');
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
