import { smooth } from './turn.js';

// Camera offsets are in subject heights. Framing scale multiplies the camera
// distance, so both landscape and portrait keep their own safe starting frame.
const defaults = {
  push: { scale: 0.73 },
  pull: { scale: 1.38 },
  pan: { x: 0.3 },
  track: { x: 0.3 },
  hold: {}
};

export function validMove(move) {
  if (!move || !Object.hasOwn(defaults, move.kind)) return false;
  const { start = 0, end = 1 } = move;
  return (
    (move.kind !== 'hold' || move.to === undefined) &&
    (move.kind !== 'pan' ||
      move.to?.scale === undefined ||
      move.to.scale === (move.from?.scale ?? 1)) &&
    Number.isFinite(start) &&
    Number.isFinite(end) &&
    start >= 0 &&
    start < end &&
    end <= 1 &&
    ['from', 'to'].every((key) => {
      const point = move[key];
      return (
        point === undefined ||
        (point &&
          typeof point === 'object' &&
          !Array.isArray(point) &&
          Object.entries(point).every(
            ([k, v]) =>
              ['x', 'y', 'scale'].includes(k) &&
              Number.isFinite(v) &&
              (k === 'scale' ? v >= 0.3 && v <= 3 : Math.abs(v) <= 2)
          ))
      );
    })
  );
}

export function shotOffset(move, elapsed) {
  const origin = { x: 0, y: 0, scale: 1, ...move.from };
  const destination = { ...origin, ...(move.to ?? defaults[move.kind]) };
  const t = smooth(
    (elapsed - (move.start ?? 0)) / ((move.end ?? 1) - (move.start ?? 0))
  );
  const at = (k) => origin[k] + (destination[k] - origin[k]) * t;
  return {
    x: at('x'),
    y: at('y'),
    scale: at('scale'),
    eyeX: move.kind === 'pan' ? origin.x : at('x'),
    eyeY: move.kind === 'pan' ? origin.y : at('y')
  };
}
