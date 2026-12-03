// Count changes of the story drawings. A camera cut, mouth exposure or page
// turn alone does not introduce a new illustrated story state.
export function visualCoverage(page, first, end, identities) {
  const from = Math.max(0, first - page.start);
  const to = Math.min(page.body, end - page.start);
  if (to <= from) return null;
  const cuts = new Set([from, to]);
  const boundary = (v) => {
    if (v > from && v < to) cuts.add(v);
  };
  const poseFrame = (p, layer) => {
    if (p.event !== undefined) return page.events[p.event];
    if (p.frame !== undefined) return p.frame;
    const begin = page.events[layer.show] ?? 0;
    const end = page.events[layer.hide] ?? page.body;
    return begin + Math.floor((end - begin) * p.within);
  };
  for (const layer of page.layers) {
    boundary(page.events[layer.show]);
    boundary(page.events[layer.hide]);
    for (const pose of layer.poses ?? []) boundary(poseFrame(pose, layer));
  }
  for (const beat of page.visualBeats ?? []) boundary(page.events[beat.event]);
  const times = [...cuts].sort((a, b) => a - b),
    spans = [],
    used = new Set();
  let changes = 0;
  for (let i = 0; i + 1 < times.length; i++) {
    const at = times[i],
      files = [];
    for (const layer of page.layers) {
      if (at < page.events[layer.show] || at >= page.events[layer.hide])
        continue;
      const pose = layer.poses?.findLast((p) => poseFrame(p, layer) <= at);
      files.push(pose?.file ?? layer.file);
    }
    const ids = files.map((f) => identities?.get(f) ?? f);
    ids.forEach((id) => used.add(id));
    const key = JSON.stringify(ids.sort()),
      last = spans.at(-1);
    const hold =
      page.visualBeats?.findLast((b) => page.events[b.event] <= at)?.hold ===
      true;
    if (last && key !== last.key) changes++;
    if (last && last.key === key && last.hold === hold) last.end = times[i + 1];
    else spans.push({ at, end: times[i + 1], key, hold, files });
  }
  return {
    page: page.id,
    distinctDrawings: used.size,
    drawingChanges: changes,
    longestHoldSeconds: Math.max(...spans.map((s) => s.end - s.at)) / 30,
    longHolds: spans
      .filter((s) => s.end - s.at >= 180)
      .map((s) => ({
        fromFrame: page.start + s.at,
        endFrame: page.start + s.end,
        files: s.files,
        intentional: s.hold
      }))
  };
}
