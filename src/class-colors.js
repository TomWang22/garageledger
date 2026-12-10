export const CLASS_ORDER = ['D', 'C', 'B', 'A', 'S', 'Unknown'];

const VAR = {
  D: '--gl-class-d',
  C: '--gl-class-c',
  B: '--gl-class-b',
  A: '--gl-class-a',
  S: '--gl-class-s',
  Unknown: '--gl-class-unknown',
};

function resolveClass(cls) {
  return CLASS_ORDER.includes(cls) ? cls : 'Unknown';
}

export function classAccent(cls) {
  const key = resolveClass(cls);
  return {cssVar: VAR[key], label: key};
}

export function classBadgeProps(cls) {
  const key = resolveClass(cls);
  return {letter: key === 'Unknown' ? '?' : key, className: `class-badge class-${key.toLowerCase()}`};
}
