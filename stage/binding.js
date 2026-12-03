import * as T from 'three';
import { spreadAngle } from './turn.js';

export const leafWidth = 5.43,
  leafDepth = 6.18,
  hingeY = 0.19;
const boardTop = -0.19;
const ink = ['#907355', '#c3a578', '#e6d5ae', '#eadbb9', '#d1ba90', '#ebe0c4'];

// Rounded outlines in the plane of the tabletop, extruded down from their printed face.
export function board(parent, x, y, z, width, depth, thickness, radius, mat) {
  const path = new T.Shape();
  const a = width / 2,
    b = depth / 2,
    r = radius;
  path.moveTo(-a + r, -b);
  path.lineTo(a - r, -b);
  path.quadraticCurveTo(a, -b, a, -b + r);
  path.lineTo(a, b - r);
  path.quadraticCurveTo(a, b, a - r, b);
  path.lineTo(-a + r, b);
  path.quadraticCurveTo(-a, b, -a, b - r);
  path.lineTo(-a, -b + r);
  path.quadraticCurveTo(-a, -b, -a + r, -b);
  const geo = new T.ExtrudeGeometry(path, {
    depth: thickness,
    bevelEnabled: false,
    curveSegments: 5
  });
  geo.rotateX(-Math.PI / 2);
  const mesh = new T.Mesh(geo, mat);
  mesh.position.set(x, y - thickness, z);
  mesh.receiveShadow = mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}
export function makeBinding(scene, material, box) {
  const stacks = [];
  for (const side of [-1, 1]) {
    board(
      scene,
      side * 2.87,
      -0.25,
      0,
      5.73,
      6.66,
      0.115,
      0.12,
      material('#25474a')
    );
    board(
      scene,
      side * 2.84,
      -0.224,
      0,
      5.68,
      6.6,
      0.026,
      0.1,
      material('#a08048')
    );
    board(
      scene,
      side * 2.83,
      boardTop,
      0,
      5.63,
      6.55,
      0.036,
      0.09,
      material('#385655')
    );
    for (const z of [-3.19, 3.19])
      box(
        scene,
        side * 2.85,
        boardTop + 0.003,
        z,
        5.38,
        0.009,
        0.016,
        '#c5a865'
      );
    box(scene, side * 5.53, boardTop + 0.003, 0, 0.014, 0.009, 6.38, '#c5a865');
    // A stack is a wedge. Its inner edge holds the shared hinge, its outer edge
    // gains or loses leaves. Share vertices between the top and striped fore-edge.
    const geo = new T.BufferGeometry(),
      coords = [],
      colors = [],
      weights = [];
    const inner = side * 0.026,
      outer = side * 5.47,
      depth = 3.115;
    function vertex(x, z, t, color) {
      coords.push(x, 0, z);
      colors.push(color.r, color.g, color.b);
      weights.push(t);
    }
    function quad(a, b, c, d, tint) {
      const color = new T.Color(tint);
      for (const pt of [a, b, c, a, c, d]) vertex(...pt, color);
    }
    for (let j = 0; j < 32; j++) {
      const low = j / 32,
        top = (j + 1) / 32;
      const tint = ink[(j * 7 + Math.floor(j / 5)) % ink.length];
      for (const z of [-depth, depth])
        quad(
          [inner, z, low],
          [outer, z, low],
          [outer, z, top],
          [inner, z, top],
          tint
        );
      quad(
        [outer, -depth, low],
        [outer, depth, low],
        [outer, depth, top],
        [outer, -depth, top],
        tint
      );
    }
    quad(
      [inner, -depth, 1],
      [outer, -depth, 1],
      [outer, depth, 1],
      [inner, depth, 1],
      '#e3cda4'
    );
    geo.setAttribute('position', new T.Float32BufferAttribute(coords, 3));
    geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    const block = new T.Mesh(
      geo,
      new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })
    );
    block.receiveShadow = true;
    scene.add(block);
    stacks.push({ geo, weights });
  }
  board(scene, 0, -0.195, 0, 0.36, 6.7, 0.17, 0.095, material('#253f43'));
  for (const z of [-3.24, -2.91, 2.91, 3.24])
    box(scene, 0, -0.255, z, 0.4, 0.1, 0.032, '#a98148');
  const ribbon = box(scene, -0.16, -0.345, 3.44, 0.19, 0.018, 0.7, '#a24738');
  ribbon.rotation.y = -0.22;
  let lastAngle, lastLeft, lastRight;
  return function update(angle, left, right) {
    if (lastAngle === angle && lastLeft === left && lastRight === right) return;
    lastAngle = angle;
    lastLeft = left;
    lastRight = right;
    for (const { geo, weights } of stacks) {
      const pos = geo.attributes.position;
      for (let i = 0; i < weights.length; i++) {
        const top =
          left === undefined
            ? hingeY - 0.055 + Math.tan(angle) * pos.getX(i)
            : (pos.getX(i) < 0 ? left : right) - 0.032;
        pos.setY(i, boardTop + 0.006 + weights[i] * (top - boardTop - 0.006));
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
    }
  };
}
export function leafAngles(index, count, sweep) {
  const current = spreadAngle(index, count),
    next = spreadAngle(Math.min(index + 1, count - 1), count);
  const stack = current + (next - current) * sweep;
  return {
    stack,
    left: stack,
    right: current + (Math.PI + next - current) * sweep,
    uncovered: stack
  };
}

export function cardstock(parent, side, material) {
  const geom = new T.BoxGeometry(leafWidth, 0.016, leafDepth, 36, 1, 6);
  const mesh = new T.Mesh(geom, material);
  mesh.position.set((side * leafWidth) / 2, -0.008, 0);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

// Bend the card stock and both printed faces together in leaf coordinates.
// The arc is inextensible across the width and straight at both resting poses.
export function bendLeaf(meshes) {
  const v = new T.Vector3();
  const surfaces = meshes.map((mesh) => {
    mesh.updateMatrix();
    const inverse = mesh.matrix.clone().invert();
    const geometry = mesh.geometry,
      pos = geometry.attributes.position;
    const rest = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++)
      v.fromBufferAttribute(pos, i)
        .applyMatrix4(mesh.matrix)
        .toArray(rest, 3 * i);
    mesh.frustumCulled = false;
    return { geometry, pos, rest, inverse };
  });
  let last = 0;
  return function bend(sweep) {
    const flex = sweep > 0 && sweep < 1 ? -0.72 * Math.sin(Math.PI * sweep) : 0;
    if (last === flex) return;
    last = flex;
    for (const { geometry, pos, rest, inverse } of surfaces) {
      for (let i = 0; i < pos.count; i++) {
        const [x, y, z] = v.fromArray(rest, i * 3);
        const angle = ((flex * x) / leafWidth) * (1 + (0.25 * z) / leafDepth);
        if (Math.abs(angle) > 1e-6)
          v.set(
            (x * Math.sin(angle)) / angle - y * Math.sin(angle),
            (x * (1 - Math.cos(angle))) / angle + y * Math.cos(angle),
            z
          );
        v.applyMatrix4(inverse);
        pos.setXYZ(i, v.x, v.y, v.z);
      }
      pos.needsUpdate = true;
      geometry.computeVertexNormals();
    }
  };
}

// Both sides of a leaf use the same print dimensions. At 180 degrees the back
// becomes the new left page, so the reverse UV is mirrored exactly once.
export async function printedLeaf(
  parent,
  side,
  image,
  whole,
  reverse,
  load,
  palette,
  chapter
) {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 868;
  const ctx = canvas.getContext('2d'),
    w = canvas.width,
    h = canvas.height;
  ctx.fillStyle = '#e9dabc';
  ctx.fillRect(0, 0, w, h);
  if (image) {
    const im = await load(image),
      sw = whole ? im.width : im.width / 2;
    ctx.drawImage(im, whole || side < 0 ? 0 : sw, 0, sw, im.height, 0, 0, w, h);
  } else {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#f1e3c3');
    grad.addColorStop(1, palette || '#d8c49c');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(107,81,54,.16)';
    ctx.lineWidth = 1.4;
    for (let y = 38; y < h; y += 27)
      for (let x = 32; x < w; x += 27) {
        ctx.beginPath();
        ctx.moveTo(x - 3, y);
        ctx.lineTo(x, y - 4);
        ctx.lineTo(x + 3, y);
        ctx.lineTo(x, y + 4);
        ctx.closePath();
        ctx.stroke();
      }
  }
  if (chapter) {
    ctx.fillStyle = '#28454b';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#bca476';
    ctx.lineWidth = 3;
    ctx.strokeRect(37, 40, w - 74, h - 80);
    ctx.fillStyle = '#eddab4';
    ctx.textAlign = 'center';
    ctx.font = '44px Georgia, Songti SC, serif';
    ctx.fillText(chapter, w / 2, h * 0.52, w * 0.8);
  }
  // Printed corner rules stay close to the trim and leave story artwork readable.
  for (const [margin, tint] of [
    [8, 'rgba(92,66,43,.49)'],
    [13, 'rgba(225,199,139,.84)']
  ]) {
    ctx.strokeStyle = tint;
    ctx.lineWidth = 2;
    ctx.strokeRect(margin, margin, w - margin * 2, h - margin * 2);
  }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  const panel = new T.Mesh(
    new T.PlaneGeometry(leafWidth - 0.025, leafDepth - 0.025, 36, 6),
    new T.MeshLambertMaterial({ map, side: T.DoubleSide })
  );
  panel.rotation.x = -Math.PI / 2;
  panel.position.set(
    ((reverse ? 1 : side) * leafWidth) / 2,
    reverse ? -0.019 : 0.004,
    0
  );
  if (reverse) panel.scale.x = -1;
  panel.receiveShadow = true;
  parent.add(panel);
  return panel;
}
