/**
 * Explicit cross-source identity resolution.
 * Fuzzy suggestions never auto-publish.
 */

function norm(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function tokens(s) {
  return new Set(norm(s).split(' ').filter(Boolean));
}

function jaccard(a, b) {
  const A = tokens(a), B = tokens(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}

/** Built-in reviewed aliases observed from live ASEC / A9Garage / garage export. */
export const REVIEWED_ALIASES = [
  {
    canonicalId: 'mitsubishi-lancer-evolution-x',
    displayName: 'Mitsubishi Lancer Evolution X',
    asecId: 1,
    a9Slug: 'mitsubishi-lancer-evolution-x',
    aliases: ['Mitsubishi Lancer X Evolution', 'Mitsubishi Lancer Evolution X'],
    status: 'exact',
    notes: 'ASEC list title uses "Lancer X Evolution"; garage/A9Garage use "Lancer Evolution X".',
  },
  {
    canonicalId: 'mitsubishi-lancer-evolution-x-tekken-ed',
    displayName: 'Mitsubishi Lancer Evolution X Tekken Ed.',
    asecId: 350,
    a9Slug: 'mitsubishi-lancer-evolution-x-tekken-ed',
    aliases: ['Mitsubishi Lancer Evolution X Tekken Ed.'],
    status: 'exact',
    notes: 'Distinct vehicle from the base Evo X.',
  },
  {
    canonicalId: 'lotus-e-r9',
    displayName: 'Lotus E-R9',
    asecId: 170,
    a9Slug: 'lotus-e-r9',
    aliases: ['Lotus E-R9'],
    status: 'exact',
  },
  {
    canonicalId: 'lamborghini-temerario',
    displayName: 'Lamborghini Temerario',
    asecId: 169,
    a9Slug: 'lamborghini-temerario',
    aliases: ['Lamborghini Temerario'],
    status: 'exact',
  },
  {
    canonicalId: 'devel-sixteen',
    displayName: 'Devel Sixteen',
    asecId: 306,
    a9Slug: 'devel-sixteen',
    aliases: ['Devel Sixteen'],
    status: 'exact',
  },
  {
    canonicalId: 'lamborghini-sesto-elemento',
    displayName: 'Lamborghini Sesto Elemento',
    asecId: 158,
    a9Slug: 'lamborghini-sesto-elemento',
    aliases: ['Lamborghini Sesto Elemento'],
    status: 'exact',
  },
  {
    canonicalId: 'lamborghini-manifesto',
    displayName: 'Lamborghini Manifesto',
    asecId: 363,
    a9Slug: null,
    aliases: ['Lamborghini Manifesto'],
    status: 'asec-only',
    notes: 'Present on ASEC /cars/363; absent from A9Garage sitemap and the Dec 8 garage export.',
  },
  {
    canonicalId: 'aston-martin-victor',
    displayName: 'Aston Martin Victor',
    asecId: 206,
    a9Slug: 'aston-martin-victor',
    aliases: ['Aston Martin Victor'],
    status: 'exact',
  },
  {
    canonicalId: 'arash-af10',
    displayName: 'Arash AF10',
    asecId: 110,
    a9Slug: 'arash-af10',
    aliases: ['Arash AF10'],
    status: 'exact',
    notes: 'Garage export marks noEip=true; use as no-EIP cohort member when catalog confirms.',
  },
  {
    canonicalId: 'chevrolet-camaro-lt',
    displayName: 'Chevrolet Camaro LT',
    asecId: 3,
    a9Slug: 'chevrolet-camaro-lt',
    aliases: ['Chevrolet Camaro LT'],
    status: 'exact',
  },
  {
    canonicalId: 'bentley-mulliner-batur',
    displayName: 'Bentley Mulliner Batur',
    asecId: 353,
    a9Slug: 'bentley-mulliner-batur',
    aliases: ['Bentley Mulliner Batur', 'Bentley Batur'],
    status: 'exact',
    notes: 'Garage/A9 slug uses Mulliner; ASEC carsList title is "Bentley Batur" (id 353). Absent from acquired A9 lite/details dump.',
  },
  {
    canonicalId: 'ferrari-849-testarossa',
    displayName: 'Ferrari 849 Testarossa',
    asecId: 354,
    a9Slug: 'ferrari-849-testarossa',
    aliases: ['Ferrari 849 Testarossa'],
    status: 'exact',
    notes: 'Present on ASEC carsList id 354; absent from acquired A9 lite/details dump.',
  },
  {
    canonicalId: 'ferrari-f80',
    displayName: 'Ferrari F80',
    asecId: 355,
    a9Slug: 'ferrari-f80',
    aliases: ['Ferrari F80'],
    status: 'exact',
    notes: 'Present on ASEC carsList id 355; absent from acquired A9 lite/details dump.',
  },
  {
    canonicalId: 'ford-mustang-rtr-spec-5-10th-anniversary',
    displayName: 'Ford Mustang RTR Spec 5 10th Anniv.',
    asecId: 108,
    a9Slug: 'ford-mustang-rtr-spec-5-10th-anniversary',
    aliases: ['Ford Mustang RTR Spec 5 10th Anniv.', 'Ford Mustang RTR Spec 5 10th Anniversary'],
    status: 'exact',
    notes: 'ASEC list abbreviation "Anniv." vs garage "anniversary".',
  },
  {
    canonicalId: 'infiniti-project-black-s',
    displayName: 'Infiniti Project Black S',
    asecId: 16,
    a9Slug: 'infiniti-project-black-s',
    aliases: ['Infiniti Project Black S', 'Infinity Project Black S'],
    status: 'exact',
    notes: 'ASEC carsList brand spelling "Infinity"; garage/A9 use Infiniti.',
  },
  {
    canonicalId: 'nissan-370z-neon-edition',
    displayName: 'Nissan 370Z Neon Edition',
    asecId: 28,
    a9Slug: 'nissan-370z-neon-edition',
    aliases: ['Nissan 370Z Neon Edition', 'Nissan 370Z Neon Ed.'],
    status: 'exact',
  },
  {
    canonicalId: 'nissan-gt-r-neon-edition',
    displayName: 'Nissan GT-R Neon Edition',
    asecId: 248,
    a9Slug: 'nissan-gt-r-neon-edition',
    aliases: ['Nissan GT-R Neon Edition', 'Nissan GT-R Neon Ed.'],
    status: 'exact',
  },
  {
    canonicalId: 'porsche-918-spyder-asphalt-edition',
    displayName: 'Porsche 918 Spyder Asphalt Edition',
    asecId: 330,
    a9Slug: 'porsche-918-spyder-asphalt-edition',
    aliases: ['Porsche 918 Spyder Asphalt Edition', 'Porsche 918 Spyder Asphalt Ed.'],
    status: 'exact',
  },
];

export function indexIdentityMap(entries = REVIEWED_ALIASES) {
  const byCanonical = new Map();
  const byAsec = new Map();
  const byA9 = new Map();
  const byAlias = new Map();
  for (const e of entries) {
    byCanonical.set(e.canonicalId, e);
    if (e.asecId != null) byAsec.set(Number(e.asecId), e);
    if (e.a9Slug) byA9.set(e.a9Slug, e);
    for (const a of e.aliases || []) byAlias.set(norm(a), e);
    byAlias.set(norm(e.displayName), e);
    byAlias.set(norm(e.canonicalId.replaceAll('-', ' ')), e);
  }
  return {byCanonical, byAsec, byA9, byAlias, entries};
}

export function resolveIdentity({canonicalId, asecId, a9Slug, name} = {}, map = indexIdentityMap()) {
  if (canonicalId && map.byCanonical.has(canonicalId)) {
    return {match: map.byCanonical.get(canonicalId), method: 'canonical', confidence: 'exact'};
  }
  if (asecId != null && map.byAsec.has(Number(asecId))) {
    return {match: map.byAsec.get(Number(asecId)), method: 'asecId', confidence: 'exact'};
  }
  if (a9Slug && map.byA9.has(a9Slug)) {
    return {match: map.byA9.get(a9Slug), method: 'a9Slug', confidence: 'exact'};
  }
  if (name && map.byAlias.has(norm(name))) {
    return {match: map.byAlias.get(norm(name)), method: 'alias', confidence: 'exact'};
  }
  return {match: null, method: null, confidence: 'unresolved'};
}

/** Suggestions only — never treat as published identity. */
export function suggestIdentities(name, map = indexIdentityMap(), {limit = 5, minScore = 0.45} = {}) {
  const scored = map.entries.map((e) => {
    const score = Math.max(jaccard(name, e.displayName), ...((e.aliases || []).map((a) => jaccard(name, a))));
    return {entry: e, score};
  }).filter((x) => x.score >= minScore).sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((x) => ({
    canonicalId: x.entry.canonicalId,
    displayName: x.entry.displayName,
    score: Number(x.score.toFixed(3)),
    status: x.entry.status,
  }));
}

export function mapGarageIdentities(garageCars, map = indexIdentityMap()) {
  const rows = [];
  for (const c of garageCars) {
    const carId = c.carId || c.imported?.carId;
    const name = c.car || c.imported?.car;
    const resolved = resolveIdentity({canonicalId: carId, a9Slug: carId, name}, map);
    rows.push({
      garageId: carId,
      name,
      locked: !!(c.locked ?? c.imported?.locked),
      resolved: !!resolved.match,
      method: resolved.method,
      canonicalId: resolved.match?.canonicalId ?? null,
      asecId: resolved.match?.asecId ?? null,
      status: resolved.match?.status ?? 'unresolved',
      suggestions: resolved.match ? [] : suggestIdentities(name, map),
    });
  }
  return rows;
}

/**
 * Detect duplicate canonical IDs, ASEC IDs, A9 slugs and ambiguous alias collisions.
 * Distinct vehicle variants must remain separate entries.
 */
export function detectIdentityConflicts(entries = REVIEWED_ALIASES) {
  const conflicts = [];
  const byCanonical = new Map();
  const byAsec = new Map();
  const byA9 = new Map();
  const byAlias = new Map();
  for (const e of entries) {
    if (byCanonical.has(e.canonicalId)) {
      conflicts.push({type: 'duplicate_canonical', value: e.canonicalId, entries: [byCanonical.get(e.canonicalId), e.canonicalId]});
    } else byCanonical.set(e.canonicalId, e.canonicalId);
    if (e.asecId != null) {
      const id = Number(e.asecId);
      if (byAsec.has(id) && byAsec.get(id) !== e.canonicalId) {
        conflicts.push({type: 'duplicate_asec_id', value: id, entries: [byAsec.get(id), e.canonicalId]});
      } else byAsec.set(id, e.canonicalId);
    }
    if (e.a9Slug) {
      if (byA9.has(e.a9Slug) && byA9.get(e.a9Slug) !== e.canonicalId) {
        conflicts.push({type: 'duplicate_a9_slug', value: e.a9Slug, entries: [byA9.get(e.a9Slug), e.canonicalId]});
      } else byA9.set(e.a9Slug, e.canonicalId);
    }
    for (const a of [...(e.aliases || []), e.displayName]) {
      const key = norm(a);
      if (!key) continue;
      if (byAlias.has(key) && byAlias.get(key) !== e.canonicalId) {
        conflicts.push({type: 'ambiguous_alias', value: a, entries: [byAlias.get(key), e.canonicalId]});
      } else byAlias.set(key, e.canonicalId);
    }
  }
  return conflicts;
}

/** Build a reviewed registry snapshot with conflict visibility. */
export function buildIdentityRegistry(entries = REVIEWED_ALIASES) {
  const conflicts = detectIdentityConflicts(entries);
  return {
    entries: entries.slice(),
    count: entries.length,
    conflicts,
    conflictFree: conflicts.length === 0,
    index: indexIdentityMap(entries),
  };
}
