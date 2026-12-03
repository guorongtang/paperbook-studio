// All poses depend only on the requested frame. Guides, seeks and full exports agree.
export const clamp01 = (x) => Math.max(0, Math.min(1, x));
export function smooth(x) {
  x = clamp01(x);
  return x * x * (3 - 2 * x);
}
export function spreadAngle(index, count) {
  return Math.atan(
    (0.16 - 0.32 * (count > 1 ? index / (count - 1) : 0.5)) / 5.43
  );
}
export function turnPose(page, frame) {
  const hasNext = page.spreadIndex + 1 < page.spreadCount;
  const out = hasNext ? clamp01((frame - page.body) / (page.turn - 1)) : 0;
  const sweep = smooth((out - 0.4) / 0.6);
  const openFrames = Math.min(24, page.body - 1);
  const incoming = clamp01(frame / Math.max(1, openFrames));
  const cast = smooth((incoming - 0.35) / 0.65) * (1 - smooth(out / 0.28));
  const set = smooth(incoming / 0.65) * (1 - smooth((out - 0.19) / 0.21));
  const prepare = hasNext ? smooth((frame - page.body + 15) / 24) : 0;
  const follow = prepare * (1 - smooth(out / 0.38));
  const landing = Math.max(
    smooth((sweep - 0.68) / 0.32),
    page.spreadIndex > 0 ? 1 - smooth(incoming) : 0
  );
  return {
    cast,
    set,
    sweep,
    follow,
    landing,
    pull: Math.max(1 - smooth(incoming), prepare),
    incoming
  };
}

// The printed tableau lives on the right leaf of a bound atlas. The entire
// folded scene travels with that leaf, as in the seven-spread reference film.
export function atlasTurn(page, frame) {
  const hasNext = page.spreadIndex + 1 < page.spreadCount;
  const t = hasNext
    ? clamp01((frame - page.body) / Math.max(1, page.turn - 1))
    : 0;
  const incoming = clamp01(frame / Math.min(26, Math.max(1, page.body - 1)));
  return {
    incoming,
    cast: smooth((incoming - 0.53) / 0.44) * (1 - smooth(t / 0.19)),
    set: smooth(incoming / 0.49) * (1 - smooth((t - 0.2) / 0.2)),
    sweep: smooth((t - 0.43) / 0.57),
    pull: Math.max(
      1 - smooth((frame - 23) / 15),
      hasNext ? smooth((frame - page.body + 17) / 17) : 0
    ),
    follow: 0,
    landing: 0
  };
}
export function atlasStack(index, count) {
  const progress = count > 1 ? index / (count - 1) : 0.5;
  return { left: 0.04 + 0.72 * progress, right: 0.76 - 0.72 * progress };
}

// A rear hinge clears the page before the middle and foreground tiers open.
// Playing the same curve backwards nests those tiers in reverse order.
export function atlasSceneryRise(deployment, z) {
  const delay = 0.36 * clamp01((z + 2.78) / 5.6);
  return smooth((deployment - delay) / (1 - delay));
}
