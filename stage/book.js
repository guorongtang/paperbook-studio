import * as T from 'three';
import {
  cardstock,
  bendLeaf,
  makeBinding,
  leafAngles,
  printedLeaf,
  hingeY,
  leafWidth
} from './binding.js';
import {
  smooth as ease,
  turnPose,
  atlasTurn,
  atlasStack,
  atlasSceneryRise
} from './turn.js';
import { shotOffset } from './shot.js';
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
{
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
const atlas = timeline.binding === 'atlas';
const spine = atlas ? -leafWidth : 0;
function stockGroup(parent) {
  const g = group(parent);
  if (atlas) g.scale.set(2, 1, 1.5);
  return g;
}
const covers = stockGroup(scene);
covers.position.x = spine;
const updateStacks = makeBinding(covers, material, box);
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
// Measure the support line once on the master pose. All registered mouth and
// action cels use this same offset, even when the silhouette of one cel changes.
function supportLine(image) {
  const canvas = document.createElement('canvas');
  const height = 256,
    width = Math.max(1, Math.round((height * image.width) / image.height));
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0, width, height);
  const { data } = ctx.getImageData(0, 0, width, height);
  for (let y = height - 1; y >= 0; y--) {
    let ink = 0;
    for (let x = 0; x < width; x++)
      if (data[4 * (y * width + x) + 3] >= 110 && ++ink >= Math.min(3, width))
        return (y + 1) / height;
  }
  return 1;
}
const castPrints = new Map();
async function mountedPrint(file, height) {
  const key = JSON.stringify([file, height]);
  if (!castPrints.has(key))
    castPrints.set(
      key,
      imageCard(await art(file), {
        paper,
        height,
        thickness: 0.035,
        rim: 0.016,
        contact: 0.1,
        maxPx: 850
      })
    );
  return castPrints.get(key).clone();
}
async function buildStage(page) {
  const g = group(scene);
  g.visible = false;
  const p = palettes[page.palette] || palettes.lagoon;
  const left = group(g, spine, hingeY, 0),
    right = group(g, spine, hingeY, 0);
  const leftStock = stockGroup(left),
    rightStock = stockGroup(right);
  cardstock(leftStock, -1, material('#efe0bd'));
  const stock = [cardstock(rightStock, 1, material('#efe0bd'))];
  const mounts = [],
    scenicPanels = [],
    archHinges = [];
  function mount(x, z) {
    const leaf = atlas || x >= 0 ? right : left;
    const base = group(
      leaf,
      x - spine,
      atlas ? 0.055 + 0.016 * (z + 3) : 0.009 + mounts.length * 0.0004,
      z
    );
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
    // The physical tabletop already supplies the lower part of a workshop
    // photograph. Frame the room above it when viewing the whole atlas.
    if (atlas) {
      texture.repeat.y = 0.58;
      texture.offset.y = 0.42;
    }
    const wall = new T.Mesh(
      atlas ? new T.PlaneGeometry(86, 25) : new T.PlaneGeometry(88, 42),
      new T.MeshBasicMaterial({ map: texture, color: '#c8bcab', fog: false })
    );
    wall.position.set(spine, atlas ? 9.8 : 10, atlas ? -12 : -19);
    g.add(wall);
  }
  const next = page.nextPrint;
  const underneath = group(g, spine, hingeY - 0.011, 0);
  if (next) {
    if (!next.arrival)
      await printedLeaf(
        stockGroup(underneath),
        1,
        next.floor,
        atlas,
        false,
        art,
        palettes[next.palette]?.[0]
      );
    stock.push(
      await printedLeaf(
        rightStock,
        -1,
        next.verso || next.floor,
        Boolean(next.verso) || atlas,
        true,
        art,
        palettes[next.palette]?.[0],
        atlas && !next.verso ? next.arrival?.title : undefined
      )
    );
  }
  for (const side of [-1, 1]) {
    const verso = side < 0 && page.set?.verso;
    const face = await printedLeaf(
      side < 0 ? leftStock : rightStock,
      side,
      verso || page.set?.floor,
      Boolean(verso) || atlas,
      false,
      art,
      p[0],
      atlas && side < 0 && !verso ? page.title : undefined
    );
    if (side > 0) stock.push(face);
    if (page.set?.backdrop) {
      const height = page.set.backdropHeight ?? 2.7;
      const panel = await printHalf(page.set.backdrop, side, leafWidth, height);
      mount((side * leafWidth) / 2, -2.78).add(panel);
      panel.position.y = height / 2;
      if (!atlas) scenicPanels.push({ panel, height });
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
                  0.35 * Math.sin(j * 1.43 + page.spreadIndex * 0.81 + side) +
                  0.27 * Math.cos(j * 0.79 - page.spreadIndex))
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
    const baseline = layer.baseline ?? supportLine(await art(layer.file));
    for (const file of new Set([
      layer.file,
      ...(layer.mouths || []),
      ...(layer.poses || []).map((k) => k.file)
    ])) {
      const card = await mountedPrint(file, layer.height);
      card.position.y -= (1 - baseline) * layer.height;
      card.visible = false;
      base.add(card);
      variants.set(file, card);
    }
    base.userData.actor = layer.role !== 'scenery';
    actors.push({ layer, base, variants });
  }
  return {
    page,
    g,
    left,
    right,
    underneath,
    bend: atlas ? null : bendLeaf(stock),
    mounts,
    scenicPanels,
    actors,
    archHinges
  };
}
function poseMounts(s, p, j, cast, fold) {
  for (const m of s.mounts) {
    const scenery = atlas ? atlasSceneryRise(fold, m.position.z) : fold;
    const rise = m.userData.actor ? cast : scenery;
    m.rotation.x = (m.position.z < 0 ? 1 : -1) * (1 - rise) * Math.PI * 0.495;
    m.visible = atlas || rise > 0.012;
  }
  // A scenic print emerges from a pocket at its hinge. Clipping both the
  // geometry and its print to the exposed strip avoids flashing a full,
  // almost-horizontal rectangle on the first visible frame of a new spread.
  const exposed = ease(fold / 0.55);
  for (const { panel, height } of s.scenicPanels) {
    panel.scale.y = exposed;
    panel.position.y = (height * exposed) / 2;
    panel.material.map.repeat.y = exposed;
    panel.material.map.offset.y = 1 - exposed;
  }
  for (const { base, event } of s.archHinges) {
    const dt = j - p.events[event];
    // The hinge meets its stop on the Foley frame, holds, then lifts clear.
    const excursion = ease((dt + 9) / 9) * (1 - ease((dt - 12) / 24));
    base.rotation.x = 0.39 * excursion * fold;
  }
  for (const { layer, base, variants } of s.actors) {
    base.visible =
      (atlas || (layer.role === 'scenery' ? fold : cast) > 0.012) &&
      (layer.show === undefined || j >= p.events[layer.show]) &&
      (layer.hide === undefined || j < p.events[layer.hide]);
    const pos = layer.x ?? 0;
    base.position.x =
      -spine +
      T.MathUtils.lerp(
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
}
const stages = [];
for (const page of timeline.pages) {
  const stage = await buildStage(page);
  if (page.nextPrint?.arrival) {
    const model = await buildStage(page.nextPrint.arrival);
    poseMounts(model, model.page, 0, 0, 0);
    // The next recto, with all its scenery folded and registered. It stays
    // below the lifting leaf until it becomes the active page on landing.
    stage.underneath.clear();
    stage.underneath.add(model.right);
    model.right.position.set(0, 0, 0);
    scene.remove(model.g);
  }
  stages.push(stage);
}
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
  const {
    cast,
    set: fold,
    sweep,
    pull,
    follow,
    landing
  } = atlas ? atlasTurn(p, j) : turnPose(p, j);
  const angles = leafAngles(p.spreadIndex, p.spreadCount, sweep);
  if (atlas) {
    const old = atlasStack(p.spreadIndex, p.spreadCount);
    const next = atlasStack(
      Math.min(p.spreadIndex + 1, p.spreadCount - 1),
      p.spreadCount
    );
    const blend = T.MathUtils.lerp;
    const leftTop = blend(old.left, next.left, sweep);
    const rightTop = blend(old.right, next.right, sweep);
    updateStacks(0, leftTop, rightTop);
    s.left.position.y = leftTop;
    s.right.position.y = blend(old.right, next.left, sweep);
    s.right.rotation.z = Math.PI * sweep;
    s.underneath.position.y = rightTop - 0.027;
  } else {
    updateStacks(angles.stack);
    s.bend(sweep);
    s.left.rotation.z = angles.left;
    s.right.rotation.z = angles.right;
    s.underneath.rotation.z = angles.uncovered;
  }
  s.underneath.visible = sweep > 0;
  poseMounts(s, p, j, cast, fold);
  const macro = p.camera === 'close',
    aspect = camera.aspect;
  const target = new T.Vector3(0, hingeY + 1.16, -0.12);
  const shot = p.shots?.filter((k) => j >= p.events[k.event]).at(-1);
  let distance, direction;
  const tanHalf = Math.tan(T.MathUtils.degToRad(camera.fov / 2));
  if (shot) {
    const actor = s.actors.find((a) => a.layer.id === shot.subject);
    actor.base.getWorldPosition(target);
    target.x += shot.x ?? 0;
    target.y += actor.layer.height * (shot.focusY ?? 0.55);
    distance = Math.max(shot.span, shot.subjectWidth / aspect) / (2 * tanHalf);
    direction = new T.Vector3(0.055, 0.16, 1);
  } else {
    distance =
      (macro ? 6.5 : 10.3) * Math.max(1, (macro ? 1.12 : 1.55) / aspect);
    direction = new T.Vector3(
      (1.0 - ease(j / p.body) * 0.75) / distance,
      0.19,
      1
    );
  }
  direction.normalize();
  const close = target.clone().addScaledVector(direction, distance);
  if (shot?.move) {
    const next = p.shots.find((k) => p.events[k.event] > p.events[shot.event]);
    const begin = p.events[shot.event],
      end = next ? p.events[next.event] : p.body;
    const m = shotOffset(shot.move, (j - begin) / Math.max(1, end - begin - 1));
    const height = s.actors.find((a) => a.layer.id === shot.subject).layer
      .height;
    target.x += m.x * height;
    target.y += m.y * height;
    close.x += m.eyeX * height;
    close.y += m.eyeY * height;
    close.addScaledVector(direction, distance * (m.scale - 1));
  }
  // In portrait follow the lifted leaf at the gutter. Forcing the entire spread
  // inside a narrow frame would make the paper mechanism disappear into the room.
  const arc = Math.sin(Math.PI * sweep);
  const narrow = Math.max(0, Math.min(1, (1.5 - aspect) / 0.8));
  const bindingTarget = new T.Vector3(
    0.12 +
      Math.cos(Math.PI * sweep) * arc * 0.85 +
      narrow * (target.x * follow * 0.78 - 1.35 * landing),
    hingeY + 0.65 + arc * 1.6,
    -0.1
  );
  const span = Math.max(7.0 + arc * 0.9, Math.min(14.55 / aspect, 8.25));
  const bindingCamera = bindingTarget
    .clone()
    .addScaledVector(
      new T.Vector3(0.12 - arc * 0.09, 0.83 - arc * 0.28, 1).normalize(),
      span / (2 * tanHalf)
    );
  if (atlas) {
    const width = narrow > 0.5 ? 10.2 : 27.0;
    const wideSpan = Math.max(9.6, width / aspect) + arc * 1.8;
    bindingTarget.set(
      spine * (1 - narrow * 0.48) - arc * 0.7,
      0.85 + arc * 3.6,
      0
    );
    bindingCamera
      .copy(bindingTarget)
      .addScaledVector(
        new T.Vector3(0.3 - 0.09 * arc, 0.9 - 0.38 * arc, 1).normalize(),
        wideSpan / (2 * tanHalf)
      );
  }
  camera.position.copy(close.lerp(bindingCamera, pull));
  camera.lookAt(target.lerp(bindingTarget, pull));
  if (inspect) {
    scene.updateMatrixWorld(true);
    const failures = [];
    if (sweep > 0 && (cast > 0 || fold > 0))
      failures.push('turn before collapse');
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
          Math.abs(foot.z) > (atlas ? 4.65 : 3.1)
        )
          failures.push(layer.id + ' outside book support');
      }
    return failures;
  }
  renderer.render(scene, camera);
};
window.frameAt(0);
window.isBuilt = true;
