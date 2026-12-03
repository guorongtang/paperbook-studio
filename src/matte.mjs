// A generated cutout may arrive as opaque JPEG on the requested magenta
// backing. Only an identifiable, uniform key at its perimeter is removable.
export function cutoutMatte(sample, width, height, skyline = false) {
  let clear = 0,
    printed = 0;
  let border = 0;
  const magenta = [],
    green = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = 4 * (y * width + x);
      const [r, g, b, a] = sample.subarray(i, i + 4);
      if (a < 20) clear++;
      if (a > 220) printed++;
      if (x !== 0 && y !== 0 && x !== width - 1 && y !== height - 1) continue;
      border++;
      if (r - g > 55 && b - g > 42 && r > 105 && b > 85) magenta.push(i);
      else if (g > 155 && g - r > 85 && g - b > 85) green.push(i);
    }
  }
  const enough = Math.max(3, Math.round(width * height * 0.001));
  if (clear >= enough && printed >= enough) return { mode: 'alpha' };
  const keyed = magenta.length >= green.length ? magenta : green;
  // A panorama is deliberately full bleed on the bottom and sides.
  const keyedSky =
    skyline && keyed.filter((i) => i < 4 * width).length >= width * 0.9;
  if (keyed.length < border * 0.52 && !keyedSky) return null;
  const key = [0, 1, 2].map((channel) => {
    const values = keyed.map((i) => sample[i + channel]).sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)];
  });
  const distance = (i) =>
    Math.hypot(
      sample[i] - key[0],
      sample[i + 1] - key[1],
      sample[i + 2] - key[2]
    );
  const deviations = keyed.map(distance).sort((a, b) => a - b);
  const spread = deviations[Math.floor(deviations.length * 0.85)];
  if (spread > 46) return null;
  const inner = Math.max(32, spread * 1.45 + 10),
    outer = inner + 48;
  let subject = 0;
  for (let i = 0; i < sample.length; i += 4)
    if (distance(i) >= outer) subject++;
  return subject >= enough
    ? { mode: keyed === magenta ? 'magenta' : 'green', key, inner, outer }
    : null;
}

export function removeBacking(pixels, matte, width) {
  const { key, inner, outer } = matte;
  const inner2 = inner * inner,
    outer2 = outer * outer;
  // Seed clear field pixels before unmixing antialiasing, so the shadow mask
  // still sees the colours actually delivered by the image model.
  for (let i = 0; i < pixels.length; i += 4) {
    const d2 =
      (pixels[i] - key[0]) ** 2 +
      (pixels[i + 1] - key[1]) ** 2 +
      (pixels[i + 2] - key[2]) ** 2;
    if (d2 <= inner2) pixels.fill(0, i, i + 4);
  }
  removeKeyShadows(pixels, key, width);
  for (let i = 0; i < pixels.length; i += 4) {
    if (!pixels[i + 3]) continue;
    const dr = pixels[i] - key[0],
      dg = pixels[i + 1] - key[1],
      db = pixels[i + 2] - key[2];
    const d2 = dr * dr + dg * dg + db * db;
    if (d2 >= outer2) continue;
    const a = (Math.sqrt(d2) - inner) / (outer - inner);
    // Remove the backing colour from antialiased edge pixels as well.
    for (let c = 0; c < 3; c++)
      pixels[i + c] = Math.max(
        0,
        Math.min(255, Math.round((pixels[i + c] - (1 - a) * key[c]) / a))
      );
    pixels[i + 3] = Math.round(pixels[i + 3] * a);
  }
  // JPEG subsampling and drawn shadows can carry the key hue well past
  // the soft alpha transition. Despill only a narrow band along cut edges,
  // including internal openings; colours in the printed interior stay intact.
  const count = pixels.length / 4;
  const radius = Math.min(
    18,
    Math.max(3, Math.round(Math.min(width, count / width) / 150))
  );
  const dist = new Uint8Array(count);
  for (let n = 0; n < count; n++) {
    if (pixels[n * 4 + 3] < 16) continue;
    dist[n] = Math.min(
      radius + 1,
      n % width ? dist[n - 1] + 1 : radius + 1,
      n >= width ? dist[n - width] + 1 : radius + 1
    );
  }
  for (let n = count - 1; n >= 0; n--) {
    const i = 4 * n;
    if (!dist[n]) continue;
    dist[n] = Math.min(
      dist[n],
      n % width < width - 1 ? dist[n + 1] + 1 : radius + 1,
      n + width < count ? dist[n + width] + 1 : radius + 1
    );
    if (dist[n] > radius) continue;
    const r = pixels[i],
      g = pixels[i + 1],
      b = pixels[i + 2];
    const magenta = matte.mode === 'magenta';
    const excess = magenta ? Math.min(r, b) - g : g - Math.max(r, b);
    if (excess <= 4) continue;
    if (magenta) {
      pixels[i] -= excess;
      pixels[i + 2] -= excess;
    } else pixels[i + 1] -= excess;
    const saturation = excess / Math.max(1, r, g, b);
    pixels[i + 3] = Math.round(
      pixels[i + 3] * (1 - Math.max(0, Math.min(1, (saturation - 0.32) / 0.5)))
    );
  }
  return pixels;
}

// A model can paint a contact shadow onto the requested backing. Its RGB value
// may be far from the key while its hue still follows the same line to black.
// Remove only matching shadow regions that actually border the cleared field.
function removeKeyShadows(pixels, key, width) {
  const count = pixels.length / 4,
    mask = new Uint8Array(count);
  const norm = key[0] ** 2 + key[1] ** 2 + key[2] ** 2;
  let candidates = 0;
  for (let n = 0; n < count; n++) {
    const i = n * 4;
    if (!pixels[i + 3]) continue;
    const r = pixels[i],
      g = pixels[i + 1],
      b = pixels[i + 2];
    const scale = (r * key[0] + g * key[1] + b * key[2]) / norm;
    if (scale < 0.1 || scale > 1.12) continue;
    const residual =
      (r - scale * key[0]) ** 2 +
      (g - scale * key[1]) ** 2 +
      (b - scale * key[2]) ** 2;
    if (residual > (8 + 42 * scale) ** 2) continue;
    mask[n] = 1;
    candidates++;
  }
  if (!candidates) return;
  const queue = new Uint32Array(candidates);
  let tail = 0;
  const mark = (n) => {
    if (!mask[n]) return;
    mask[n] = 0;
    pixels.fill(0, n * 4, n * 4 + 4);
    queue[tail++] = n;
  };
  for (let n = 0; n < count; n++) {
    if (!mask[n]) continue;
    if (
      (n % width && !pixels[(n - 1) * 4 + 3]) ||
      (n % width < width - 1 && !pixels[(n + 1) * 4 + 3]) ||
      (n >= width && !pixels[(n - width) * 4 + 3]) ||
      (n + width < count && !pixels[(n + width) * 4 + 3])
    )
      mark(n);
  }
  for (let head = 0; head < tail; head++) {
    const n = queue[head];
    if (n % width) mark(n - 1);
    if (n % width < width - 1) mark(n + 1);
    if (n >= width) mark(n - width);
    if (n + width < count) mark(n + width);
  }
}
