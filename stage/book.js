import * as T from 'three';
import {
  paperLights,
  paperTextures,
  paperMaterial,
  imageCard
} from './papercraft/paperkit-3d.js';
const timeline = await fetch('/timeline.json').then((r) => r.json()),
  params = new URLSearchParams(location.search);
const w = Number(params.get('w') || 1280),
  h = Number(params.get('h') || Math.round((w * 9) / 16));
const renderer = new T.WebGLRenderer({
  antialias: true,
  preserveDrawingBuffer: true,
  alpha: false
});
renderer.setSize(w, h);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);
const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(31, w / h, 0.05, 100);
scene.background = new T.Color('#50524e');
scene.fog = new T.FogExp2('#767267', 0.028);
paperLights(scene, {
  key: '#fff1ce',
  keyIntensity: 2.25,
  keyDir: [-0.7, 1.1, 0.7],
  fillIntensity: 0.8,
  skyIntensity: 0.65,
  shadowExtent: 9,
  mapSize: 1024,
  distance: 18
});
const paper = paperTextures(renderer, { size: 256, seed: 44 }),
  mats = new Map();
function material(color) {
  if (!mats.has(color))
    mats.set(
      color,
      paperMaterial({ color, normalMap: paper.normalMap, normalScale: 0.32 })
    );
  return mats.get(color);
}
function shape(parent, geometry, color, x, y, z) {
  const mesh = new T.Mesh(geometry, material(color));
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
function box(parent, x, y, z, w, h, d, color) {
  return shape(parent, new T.BoxGeometry(w, h, d), color, x, y, z);
}
function group(parent, x = 0, y = 0, z = 0) {
  const g = new T.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}
function cut(parent, points, color, x, y, z) {
  const outline = new T.Shape(points.map(([a, b]) => new T.Vector2(a, b)));
  return shape(
    parent,
    new T.ExtrudeGeometry(outline, { depth: 0.034, bevelEnabled: false }),
    color,
    x,
    y,
    z
  );
}
function label(text) {
  const c = document.createElement('canvas');
  c.width = 800;
  c.height = 100;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#edcf9a';
  ctx.fillRect(0, 0, 800, 100);
  ctx.strokeStyle = '#9c734b';
  ctx.lineWidth = 3;
  ctx.strokeRect(9, 9, 782, 82);
  ctx.fillStyle = '#463b36';
  ctx.font = 'bold 52px Georgia, "Songti SC", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 400, 52, 735);
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  return new T.MeshBasicMaterial({ map });
}
const tabletop = box(scene, 0, -0.73, 0, 90, 0.7, 70, '#755446');
if (timeline.pages.some((page) => page.set?.studio)) {
  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = 300;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#96785c';
  ctx.fillRect(0, 0, 720, 300);
  for (let i = 0; i < 850; i++) {
    const y = (i * 127.31) % 300;
    ctx.strokeStyle = i % 3 ? 'rgba(83,51,35,.13)' : 'rgba(225,201,163,.2)';
    ctx.lineWidth = 0.4 + (i % 4) * 0.2;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(
      200,
      y + Math.sin(i) * 9,
      460,
      y + Math.cos(i * 0.7) * 8,
      720,
      y
    );
    ctx.stroke();
  }
  const tex = new T.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.repeat.set(7, 6);
  tex.colorSpace = T.SRGBColorSpace;
  const tableMat = new T.MeshLambertMaterial({ map: tex });
  tabletop.material = tableMat;
}
box(scene, 0, -0.27, 0, 11.35, 0.22, 6.55, '#234f52');
for (let n = 0; n < 5; n++)
  for (const s of [-1, 1])
    box(
      scene,
      s * 2.75,
      -0.125 + n * 0.032,
      0,
      5.45,
      0.031,
      6.3 - n * 0.012,
      n % 2 ? '#d3b882' : '#efe0b3'
    );
box(scene, 0, -0.08, 0, 0.095, 0.34, 6.32, '#a47a4c');
const palettes = {
  lagoon: ['#c8d8c3', '#85a99b', '#468078', '#a7c3b4'],
  orchard: ['#e6d8b4', '#a8b892', '#658b72', '#c6bd8b'],
  dusk: ['#dac2aa', '#bb9a86', '#827c79', '#cfab91'],
  ivory: ['#e5d8b7', '#b4bb99', '#829c89', '#cfbd96']
};
const images = new Map();
function art(file) {
  if (!images.has(file))
    images.set(
      file,
      new Promise((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = () => reject(Error('Image ' + file));
        im.src = '/file/' + file.split('/').map(encodeURIComponent).join('/');
      })
    );
  return images.get(file);
}
const stages = [];
for (const [index, page] of timeline.pages.entries()) {
  const g = group(scene);
  g.visible = false;
  const p = palettes[page.palette] || palettes.lagoon;
  const left = group(g, -0.025, 0.042, 0),
    right = group(g, 0.025, 0.042, 0);
  box(left, -2.715, -0.013, 0, 5.43, 0.026, 6.18, '#e9dab4');
  box(right, 2.715, -0.013, 0, 5.43, 0.026, 6.18, '#ede0bd');
  const mounts = [],
    archHinges = [];
  function mount(x, z) {
    const leaf = x < 0 ? left : right,
      base = group(leaf, x, 0.015 + mounts.length * 0.003, z);
    mounts.push(base);
    return base;
  }
  // Each skyline is split at the spine. Every cutout hinges into its own leaf.
  // Each printed half belongs to its leaf, including during the sweep.
  async function printHalf(file, side, width, height) {
    const texture = new T.Texture(await art(file));
    texture.colorSpace = T.SRGBColorSpace;
    texture.repeat.x = 0.5;
    texture.offset.x = side < 0 ? 0 : 0.5;
    texture.needsUpdate = true;
    const panel = new T.Mesh(
      new T.PlaneGeometry(width, height),
      new T.MeshLambertMaterial({
        map: texture,
        side: T.DoubleSide,
        alphaTest: 0.35
      })
    );
    panel.receiveShadow = true;
    return panel;
  }
  if (page.set?.studio) {
    const texture = new T.Texture(await art(page.set.studio));
    texture.colorSpace = T.SRGBColorSpace;
    texture.needsUpdate = true;
    const wall = new T.Mesh(
      new T.PlaneGeometry(88, 42),
      new T.MeshBasicMaterial({ map: texture, color: '#c8bcab', fog: false })
    );
    wall.position.set(0, 10, -19);
    g.add(wall);
  }
  const nextFloor = timeline.pages[index + 1]?.set?.floor ?? page.nextFloor;
  if (nextFloor) {
    const exposed = await printHalf(nextFloor, 1, 5.4, 6.14);
    exposed.rotation.x = -Math.PI / 2;
    exposed.position.set(2.74, 0.018, 0);
    g.add(exposed);
    const reverse = await printHalf(nextFloor, -1, 5.4, 6.14);
    reverse.rotation.x = -Math.PI / 2;
    reverse.scale.x = -1;
    reverse.position.set(2.715, -0.029, 0);
    right.add(reverse);
  }
  for (const side of [-1, 1]) {
    if (page.set?.floor) {
      const panel = await printHalf(page.set.floor, side, 5.4, 6.14);
      (side < 0 ? left : right).add(panel);
      panel.rotation.x = -Math.PI / 2;
      panel.position.set(side * 2.715, 0.008, 0);
    }
    if (page.set?.backdrop) {
      const height = page.set.backdropHeight ?? 2.7;
      const panel = await printHalf(page.set.backdrop, side, 5.34, height);
      mount(side * 2.69, -2.78).add(panel);
      panel.position.y = height / 2;
      panel.castShadow = true;
    }
    for (const arch of page.set?.arches ?? []) {
      const base = group(mount(side * 0.025, arch.z));
      if (arch.event) archHinges.push({ base, event: arch.event });
      const a = arch.width / 2,
        h = arch.height;
      const edge = [
        [0, h],
        [a * 0.55, h * 0.9],
        [a, h * 0.64],
        [a, 0],
        [a - 0.22, 0],
        [a - 0.22, h * 0.59],
        [a * 0.5, h * 0.79],
        [0, h * 0.89]
      ];
      cut(
        base,
        edge.map(([x, y]) => [side * x, y]),
        arch.color ?? '#485468',
        0,
        0,
        0
      );
      cut(
        base,
        [
          [0, h * 0.99],
          [a * 0.55, h * 0.89],
          [a, h * 0.635],
          [a, h * 0.612],
          [a * 0.55, h * 0.864],
          [0, h * 0.964]
        ].map(([x, y]) => [side * x, y]),
        '#c5a55b',
        0,
        0,
        0.04
      );
      for (let j = 0; j < 4; j++)
        box(
          base,
          side * (a - 0.11),
          0.23 + j * h * 0.12,
          0.035,
          0.27,
          0.055,
          0.09,
          '#c2b99d'
        );
    }
  }
  if (!page.set?.backdrop)
    for (const side of [-1, 1])
      for (let band = 0; band < 2; band++) {
        const base = mount(side * 2.65, -2.55 + band * 0.68),
          points = [[-2.58, 0]];
        for (let j = 0; j <= 12; j++)
          points.push([
            -2.58 + (5.16 * j) / 12,
            0.43 +
              (band ? 0.72 : 1.35) *
                (0.55 +
                  0.35 * Math.sin(j * 1.43 + index * 0.81 + side) +
                  0.27 * Math.cos(j * 0.79 - index))
          ]);
        points.push([2.58, 0]);
        cut(base, points, p[band + 1], 0, 0, 0);
      }
  if (page.set?.label !== false) {
    const plaque = new T.Mesh(
      new T.PlaneGeometry(3.55, 0.45),
      label(page.title)
    );
    plaque.rotation.x = -Math.PI / 2;
    left.add(plaque);
    plaque.position.set(-2.65, 0.028, 2.53);
  }
  const actors = [];
  for (const layer of page.layers) {
    const base = mount(layer.x || 0, layer.z || 0),
      variants = new Map();
    for (const file of new Set([
      layer.file,
      ...(layer.mouths || []),
      ...(layer.poses || []).map((k) => k.file)
    ])) {
      const card = imageCard(await art(file), {
        paper,
        height: layer.height,
        thickness: 0.035,
        rim: 0.016,
        contact: 0.1,
        maxPx: 850
      });
      card.visible = false;
      base.add(card);
      variants.set(file, card);
    }
    actors.push({ layer, base, variants });
  }
  stages.push({ page, g, left, right, mounts, actors, archHinges });
}
const clamp = (v) => Math.min(1, Math.max(0, v)),
  ease = (v) => {
    v = clamp(v);
    return v * v * (3 - 2 * v);
  };
window.frameAt = function (seconds, inspect = false) {
  const f = Math.min(
    timeline.frames - 1,
    Math.max(0, Math.round(seconds * 30))
  );
  const idx = timeline.pages.findIndex((p) => f < p.start + p.frames),
    s = stages[idx],
    p = s.page,
    j = f - p.start;
  for (const t of stages) t.g.visible = t === s;
  scene.fog.density = p.set?.studio ? 0.006 : 0.028;
  const opening = ease(j / 16),
    turn = clamp((j - p.body) / p.turn);
  const fold = opening * (1 - ease(turn / 0.4)),
    sweep = ease((turn - 0.4) / 0.6);
  s.right.rotation.z = sweep * Math.PI * 0.997;
  for (const m of s.mounts) {
    m.rotation.x = (m.position.z < 0 ? 1 : -1) * (1 - fold) * Math.PI * 0.493;
    m.visible = fold > 0.016;
  }
  for (const { base, event } of s.archHinges) {
    const dt = j - p.events[event];
    // The hinge meets its stop on the Foley frame, holds, then lifts clear.
    const excursion = ease((dt + 9) / 9) * (1 - ease((dt - 12) / 24));
    base.rotation.x = 0.39 * excursion * fold;
  }
  for (const { layer, base, variants } of s.actors) {
    base.visible =
      fold > 0.016 &&
      (layer.show === undefined || j >= p.events[layer.show]) &&
      (layer.hide === undefined || j < p.events[layer.hide]);
    const pos = layer.x ?? 0;
    base.position.x = T.MathUtils.lerp(
      pos,
      layer.toX ?? pos,
      ease((j - 16) / Math.max(1, p.body - 32))
    );
    let selected = layer.file;
    for (const pose of layer.poses || [])
      if (j >= (pose.event ? p.events[pose.event] : pose.frame))
        selected = pose.file;
    const line = p.cues.find(
      (c) => c.actor === layer.id && j >= c.at && j < c.at + c.length
    );
    if (line && layer.mouths?.length)
      selected =
        layer.mouths[
          Math.min(layer.mouths.length - 1, line.mouth[j - line.at] || 0)
        ];
    for (const [name, card] of variants) card.visible = name === selected;
    let dip = 0;
    for (const action of p.actions || []) {
      if (action.layer !== layer.id) continue;
      const dt = j - p.events[action.event];
      if (dt >= -5 && dt <= 9)
        dip = Math.max(dip, dt <= 0 ? ease((dt + 5) / 5) : 1 - ease(dt / 9));
    }
    base.rotation.z = (layer.tilt || 0) + 0.055 * dip * fold;
    if (layer.drop || layer.lift)
      base.position.y =
        0.035 + fold * ((layer.lift ?? 0) + (1 - dip) * (layer.drop ?? 0));
  }
  const macro = p.camera === 'close',
    travel = ease(j / p.body),
    pull = Math.max(1 - opening, ease(turn / 0.38));
  const distance = T.MathUtils.lerp(macro ? 6.3 : 10.1, 12.4, pull);
  camera.position.set(
    (macro ? 0.65 : 1.25) - travel * 0.75,
    2.6 + pull * 3.15 + (macro ? 0 : 0.48),
    distance
  );
  camera.lookAt(0, 1.02 + fold * 0.22, -0.12);
  // Frame the printed subject in both dimensions. During a turn, ease out to the entire binding.
  const shot = p.shots?.filter((k) => j >= p.events[k.event]).at(-1);
  if (shot) {
    const actor = s.actors.find((a) => a.layer.id === shot.subject);
    const base = actor.base.position,
      height = actor.layer.height;
    const target = new T.Vector3(
      base.x + (shot.x ?? 0),
      base.y + height * (shot.focusY ?? 0.55),
      base.z
    );
    const span = Math.max(shot.span, shot.subjectWidth / camera.aspect);
    const dist = span / (2 * Math.tan(T.MathUtils.degToRad(camera.fov / 2)));
    const close = target
      .clone()
      .add(new T.Vector3(0.055, 0.16, 1).normalize().multiplyScalar(dist));
    const neutral = new T.Vector3(0, 1.05, 0);
    const far = neutral
      .clone()
      .add(
        new T.Vector3(0.075, 0.56, 1)
          .normalize()
          .multiplyScalar(
            Math.max(7.4, 12.5 / camera.aspect) /
              (2 * Math.tan(T.MathUtils.degToRad(camera.fov / 2)))
          )
      );
    camera.position.copy(close.lerp(far, pull));
    camera.lookAt(target.lerp(neutral, pull));
  } else if (camera.aspect < 16 / 9) {
    const center = new T.Vector3(0, 1.02 + fold * 0.22, -0.12);
    const fit = macro ? 1.12 : 1.55;
    camera.position
      .sub(center)
      .multiplyScalar(Math.max(1, fit / camera.aspect))
      .add(center);
    camera.lookAt(center);
  }
  if (inspect) {
    scene.updateMatrixWorld(true);
    const failures = [];
    if (sweep > 0 && fold > 0.018) failures.push('turn before collapse');
    if (fold > 0.99)
      for (const { layer, base } of s.actors) {
        if (!base.visible) continue;
        const foot = new T.Vector3().applyMatrix4(base.matrixWorld);
        const head = new T.Vector3(0, layer.height, 0).applyMatrix4(
          base.matrixWorld
        );
        if (
          foot.y < -0.025 ||
          head.y < foot.y ||
          Math.abs(foot.x) > 5.45 ||
          Math.abs(foot.z) > 3.1
        )
          failures.push(layer.id + ' outside book support');
      }
    return failures;
  }
  renderer.render(scene, camera);
};
window.frameAt(0);
window.isBuilt = true;
