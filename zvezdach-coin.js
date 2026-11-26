import * as THREE from 'three';
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

export const LOOP_SECONDS = 3.3;
const REST_SECONDS = 2.35;
const TAU = 2 * Math.PI;

// Timestamp, angle, and angular velocity. Hold the front pose before each turn.
const turn = [
  [0, 0, 0],
  [.10, 90, 1840],
  [.20, 180, 1570],
  [.30, 270, 1710],
  [.43, 372, 0],
  [.65, 338, 0],
  [.79, 363, 0],
  [.95, 360, 0],
];

function turnAngle(time) {
  const elapsed = THREE.MathUtils.euclideanModulo(time, LOOP_SECONDS) - REST_SECONDS;
  if (elapsed <= 0 || elapsed >= turn.at(-1)[0]) return 0;

  const end = turn.findIndex(([at]) => at > elapsed);
  const [startTime, startAngle, startSpeed] = turn[end - 1];
  const [endTime, endAngle, endSpeed] = turn[end];
  const duration = endTime - startTime;
  const u = (elapsed - startTime) / duration;
  const v = 1 - u;
  return startAngle * v * v * (1 + 2 * u)
    + endAngle * u * u * (1 + 2 * v)
    + duration * u * v * (startSpeed * v - endSpeed * u);
}

function applyPose(pivot, time) {
  const angle = THREE.MathUtils.degToRad(turnAngle(time));
  pivot.rotation.set(.07 * Math.sin(angle), -angle, .035 * Math.sin(angle));
}

function normalizeLogo(svgText) {
  const parsed = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  if (parsed.querySelector('parsererror')) throw new Error('Не удалось прочитать SVG знака.');

  const viewBox = (parsed.documentElement.getAttribute('viewBox') || '').trim().split(/[ ,]+/).map(Number);
  if (viewBox.length !== 4 || viewBox.some(n => !Number.isFinite(n)) || viewBox[2] <= 0 || viewBox[3] <= 0) {
    throw new Error('В SVG требуется корректный viewBox.');
  }
  const paths = [...parsed.querySelectorAll('path')].map(path => path.getAttribute('d'));
  if (!paths.length || paths.some(path => !path || !/^[MmZzLlHhVvCcSsQqTtAa0-9eE+.,\s-]+$/.test(path))) {
    throw new Error('Некорректный контур знака.');
  }

  const [x, y, width, height] = viewBox;
  const scale = 60 / Math.max(width, height);
  const dx = -(x + width / 2) * scale;
  const dy = -(y + height / 2) * scale;
  return `<svg xmlns="http://www.w3.org/2000/svg"><g transform="translate(${dx} ${dy}) scale(${scale})">${paths.map(path => `<path d="${path}"/>`).join('')}</g></svg>`;
}

function createStar(svgText) {
  const shapes = new SVGLoader().parse(normalizeLogo(svgText)).paths
    .flatMap(path => SVGLoader.createShapes(path));
  const geometry = new THREE.ExtrudeGeometry(shapes, {
    depth: 5,
    bevelEnabled: true,
    bevelThickness: 2.5,
    bevelSize: 1.7,
    bevelSegments: 6,
    curveSegments: 20,
  });
  geometry.translate(0, 0, -2.5);
  toCreasedNormals(geometry, Math.PI / 4);

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    metalness: 0,
    roughness: .86,
  });
  const star = new THREE.Mesh(geometry, material);
  star.name = 'Zvezdach_White_Star';
  star.scale.set(.046, -.046, .046);

  const pivot = new THREE.Group();
  pivot.name = 'Zvezdach_Turntable';
  pivot.add(star);
  return pivot;
}

function addStudioLights(scene) {
  scene.add(new THREE.AmbientLight(0xffffff, 1.7));
  for (const [intensity, x, y, z] of [
    [1.65, -3, 4, 7],
    [1.4, 3, 3, -7],
    [.35, 5, -1, 2],
  ]) {
    const light = new THREE.DirectionalLight(0xffffff, intensity);
    light.position.set(x, y, z);
    scene.add(light);
  }
}

function createSparkles(pixelRatio) {
  const count = 86;
  const positions = new Float32Array(count * 3);
  const traits = new Float32Array(count * 4);
  let seed = 4053;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };

  for (let i = 0; i < count; i++) {
    const x = (random() - .5) * 12.1;
    const spread = 1 - .46 * Math.abs(x) / 6.05;
    positions.set([x, .15 + (random() - .5) * 3.8 * spread, -.5], i * 3);
    const size = 2.2 + 8.8 * random() ** 2.7;
    const alpha = (.46 + .54 * random()) * (1 - .40 * Math.abs(x) / 6.05);
    traits.set([size, alpha, TAU * random(), 1.9 + 2.4 * random()], i * 4);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('traits', new THREE.BufferAttribute(traits, 4));
  const material = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, pixelRatio: { value: pixelRatio } },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute vec4 traits;
      uniform float time;
      uniform float pixelRatio;
      varying float opacity;
      varying float isStar;
      void main() {
        float phase = traits.z + time * traits.w;
        float twinkle = pow(.5 + .5 * sin(phase), 2.);
        vec3 drift = vec3(.12 * sin(phase * .6), .09 * cos(phase * .5), 0.);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position + drift, 1.);
        gl_PointSize = traits.x * pixelRatio * (.7 + .3 * twinkle);
        opacity = traits.y * (.22 + .78 * twinkle);
        isStar = step(4.2, traits.x);
      }`,
    fragmentShader: `
      varying float opacity;
      varying float isStar;
      void main() {
        vec2 uv = abs(2. * gl_PointCoord - 1.);
        float diamond = min(uv.x + 3.5 * uv.y, uv.y + 3.5 * uv.x);
        float edge = mix(length(uv), diamond, isStar);
        gl_FragColor = vec4(1., 1., 1., opacity * (1. - smoothstep(.55, 1., edge)));
      }`,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return points;
}

function makeAnimationClip(pivot) {
  const times = [];
  const rotations = [];
  const frames = Math.ceil(LOOP_SECONDS * 60);
  for (let frame = 0; frame <= frames; frame++) {
    const time = frame / frames * LOOP_SECONDS;
    applyPose(pivot, time);
    times.push(time);
    rotations.push(...pivot.quaternion.toArray());
  }
  applyPose(pivot, 0);

  return new THREE.AnimationClip('Star_turn', LOOP_SECONDS, [
    new THREE.QuaternionKeyframeTrack(`${pivot.name}.quaternion`, times, rotations),
  ]);
}

/** Mount the white star. Sparkles are optional so the studio can export the mark by itself. */
export async function mountZvezdachCoin(element, {
  markUrl = new URL('./assets/Subtract.svg', import.meta.url),
  autoplay = true,
  pixelRatio = Math.min(devicePixelRatio, 2),
  initialTime = 0,
  sparkles = false,
} = {}) {
  const response = await fetch(markUrl);
  if (!response.ok) throw new Error('Не удалось загрузить знак.');
  const pivot = createStar(await response.text());
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(pixelRatio);
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  Object.assign(canvas.style, { display: 'block', width: '100%', height: '100%' });
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Вращающаяся белая звезда Звездач');
  element.appendChild(canvas);

  const scene = new THREE.Scene();
  scene.add(pivot);
  addStudioLights(scene);
  const particles = sparkles ? createSparkles(pixelRatio) : null;
  if (particles) scene.add(particles);
  const camera = new THREE.PerspectiveCamera(30, 1, .1, 100);
  camera.position.z = 8.5;

  let time = initialTime;
  let playing = autoplay;
  let visible = true;
  let recording = false;
  let capturingPNG = false;
  let last = performance.now();

  function render() {
    applyPose(pivot, time);
    if (particles) particles.material.uniforms.time.value = time;
    renderer.render(scene, camera);
  }

  function resize() {
    const width = element.clientWidth;
    const height = element.clientHeight;
    if (!width || !height || capturingPNG) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    render();
  }

  renderer.setAnimationLoop(now => {
    const delta = THREE.MathUtils.clamp((now - last) / 1000, 0, .1);
    last = now;
    if (!playing || !visible || document.hidden || recording || capturingPNG) return;
    time += delta;
    render();
  });

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(element);
  const intersectionObserver = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    last = performance.now();
  });
  intersectionObserver.observe(element);
  resize();
  element.dataset.ready = 'true';

  return {
    get time() { return time; },
    get angle() { return THREE.MathUtils.euclideanModulo(turnAngle(time), 360); },
    get playing() { return playing; },
    get canvas() { return canvas; },
    play() {
      playing = true;
      last = performance.now();
    },
    pause() { playing = false; },
    seek(seconds) {
      time = Number(seconds) || 0;
      render();
    },
    seekAngle(degrees) {
      const angle = THREE.MathUtils.clamp(Number(degrees) || 0, 0, 360);
      let lower = REST_SECONDS;
      let upper = REST_SECONDS + turn[4][0];
      for (let i = 0; i < 16; i++) {
        const middle = (lower + upper) / 2;
        if (turnAngle(middle) < angle) lower = middle;
        else upper = middle;
      }
      time = angle ? (lower + upper) / 2 : 0;
      render();
    },
    async exportGLB() {
      const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
      const model = pivot.clone(true);
      const clip = makeAnimationClip(model);
      const exportedScene = new THREE.Scene();
      exportedScene.add(model);
      return new GLTFExporter().parseAsync(exportedScene, { binary: true, animations: [clip], trs: true });
    },
    async exportPNG() {
      const savedTime = time;
      capturingPNG = true;
      if (particles) particles.visible = false;
      try {
        time = 0;
        renderer.setPixelRatio(1);
        renderer.setSize(1216, 1056, false);
        camera.aspect = 152 / 132;
        camera.updateProjectionMatrix();
        render();
        return await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      } finally {
        time = savedTime;
        if (particles) particles.visible = true;
        renderer.setPixelRatio(pixelRatio);
        capturingPNG = false;
        resize();
      }
    },
    async recordWebM(onProgress) {
      const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
        .find(type => MediaRecorder.isTypeSupported(type));
      if (!mime) throw new Error('Браузер не поддерживает запись WebM.');

      const savedTime = time;
      recording = true;
      time = 0;
      render();
      const stream = canvas.captureStream(60);
      try {
        const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6000000 });
        const chunks = [];
        const result = new Promise((resolve, reject) => {
          recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
          recorder.onerror = event => reject(event.error);
          recorder.onstop = () => resolve(new Blob(chunks, { type: mime }));
        });
        const started = performance.now();
        recorder.start();
        await new Promise(resolve => {
          function frame() {
            time = Math.min((performance.now() - started) / 1000, LOOP_SECONDS);
            render();
            onProgress?.(time / LOOP_SECONDS);
            if (time < LOOP_SECONDS) requestAnimationFrame(frame);
            else resolve();
          }
          frame();
        });
        recorder.stop();
        return await result;
      } finally {
        stream.getTracks().forEach(track => track.stop());
        time = savedTime;
        last = performance.now();
        recording = false;
        render();
      }
    },
    dispose() {
      renderer.setAnimationLoop(null);
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      scene.traverse(node => {
        node.geometry?.dispose();
        node.material?.dispose();
      });
      renderer.dispose();
      canvas.remove();
    },
  };
}
