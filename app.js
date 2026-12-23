import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { FaceLandmarker, FilesetResolver } from 'https://jsdelivr.net';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.05, 50);
camera.position.set(0, 1.35, 1.5);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(window.devicePixelRatio);
document.body.appendChild(renderer.domElement);

const light = new THREE.DirectionalLight(0xffffff, 2.5);
light.position.set(1, 2, 2);
scene.add(light);
scene.add(new THREE.AmbientLight(0xffffff, 1.2));

// Start render loop immediately so we see everything in real time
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

// Load the VRM and log exact progress
console.log('Starting to load egirl.vrm...');
const loader = new GLTFLoader();
loader.register((parser) => new VRMLoaderPlugin(parser));

loader.load(
  './egirl.vrm',
  (gltf) => {
    console.log('egirl.vrm loaded successfully!', gltf);
    const vrm = gltf.userData.vrm;
    VRMUtils.removeUnnecessaryVertices(gltf.scene);
    VRMUtils.removeUnnecessaryJoints(gltf.scene);
    vrm.scene.rotation.y = Math.PI;
    scene.add(vrm.scene);
    currentVrm = vrm;

    // Auto-frame the camera directly onto the avatar's upper body/head
    const box = new THREE.Box3().setFromObject(vrm.scene);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    camera.position.set(center.x, box.max.y - size.y * 0.18, size.y * 0.95);
    camera.lookAt(center.x, box.max.y - size.y * 0.18, center.z);
  },
  (progress) => {
    if (progress.total > 0) {
      console.log(`Loading model: ${Math.round((progress.loaded / progress.total) * 100)}%`);
    }
  },
  (error) => {
    console.error('Failed to load egirl.vrm:', error);
  }
);

async function initTracking() {
  try {
    const vision = await FilesetResolver.forVisionTasks(
      'https://jsdelivr.net'
    );
    faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: 'https://googleapis.com',
        delegate: 'GPU'
      },
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
      runningMode: 'VIDEO'
    });

    const stream = await navigator.mediaDevices.getUserMedia({ video: true });
    video.srcObject = stream;
    console.log('Webcam and face tracking active!');
  } catch (err) {
    console.error('Tracking setup error:', err);
  }
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

initTracking();

