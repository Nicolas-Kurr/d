const CDN = 'https://' + 'esm.sh';
const THREE = await import(CDN + '/three@0.169.0');
const { GLTFLoader } = await import(CDN + '/three@0.169.0/examples/jsm/loaders/GLTFLoader.js');
const { VRMLoaderPlugin, VRMUtils } = await import(CDN + '/@pixiv/three-vrm@3.1.5?deps=three@0.169.0');
const { FaceLandmarker, FilesetResolver } = await import(CDN + '/@mediapipe/tasks-vision@0.10.14');

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, window.innerWidth / window.innerHeight, 0.1, 20);
camera.position.set(0, 1.35, 1.3);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(window.devicePixelRatio);
document.body.appendChild(renderer.domElement);

const light = new THREE.DirectionalLight(0xffffff, Math.PI);
light.position.set(1, 1, 1).normalize();
scene.add(light);
scene.add(new THREE.AmbientLight(0xffffff, 1));

let currentVrm = null;
const loader = new GLTFLoader();
loader.register((parser) => new VRMLoaderPlugin(parser));

loader.load('./egirl.vrm', (gltf) => {
  const vrm = gltf.userData.vrm;
  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  VRMUtils.removeUnnecessaryJoints(gltf.scene);
  vrm.scene.rotation.y = Math.PI;
  scene.add(vrm.scene);
  currentVrm = vrm;
}, undefined, (error) => {
  console.error('Error loading VRM:', error);
});

const video = document.getElementById('webcam');
let faceLandmarker = null;

async function initTracking() {
  const wasmUrl = 'https://' + 'cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
  const modelUrl = 'https://' + 'https://googleapis.com';

  const vision = await FilesetResolver.forVisionTasks(wasmUrl);
  faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath: modelUrl,
      delegate: 'GPU'
    },
    outputFaceBlendshapes: true,
    outputFacialTransformationMatrixes: true,
    runningMode: 'VIDEO'
  });

  const stream = await navigator.mediaDevices.getUserMedia({ video: true });
  video.srcObject = stream;
  video.addEventListener('loadeddata', animate);
}

const clock = new THREE.Clock();
let lastVideoTime = -1;

function animate() {
  requestAnimationFrame(animate);
  const delta = clock.getDelta();

  if (faceLandmarker && currentVrm && video.currentTime !== lastVideoTime) {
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

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

initTracking();
