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
