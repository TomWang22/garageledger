/**
 * Screenshot acquisition intake contract.
 * Automatic OCR is available for supported layouts via src/screenshot-extract.js.
 * Unsupported layouts and low-confidence fields fall back to manual correction.
 */

export const SCREENSHOT_CATEGORIES = [
  'in_game_vehicle_detail',
  'in_game_garage_upgrade',
  'a9garage_vehicle_card',
  'a9garage_garage_overview',
];

export const EXTRACTION_STATUS = [
  'pending_manual',
  'manual_corrected',
  'ocr_candidate', // reserved; not auto-promoted
  'ambiguous',
  'rejected',
];

export const SOURCE_KINDS = [
  'manual_observation',
  'game_screenshot_observation',
  'tracker_displayed_value',
  'published_reference',
  'calculated_candidate',
];

const ALLOWED_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_BYTES = 12 * 1024 * 1024;

export function validateScreenshotFile(file) {
  if (!file || typeof file !== 'object') throw new Error('Screenshot file required');
  const name = file.name || 'upload';
  const type = file.type || '';
  const size = Number(file.size || 0);
  if (!ALLOWED_TYPES.has(type) && !/\.(png|jpe?g|webp)$/i.test(name)) {
    throw new Error('Unsupported image type');
  }
  if (!Number.isFinite(size) || size <= 0 || size > MAX_BYTES) {
    throw new Error('Image exceeds size limits');
  }
  return {
    name,
    type: type || guessType(name),
    size,
    valid: true,
  };
}

function guessType(name) {
  if (/\.png$/i.test(name)) return 'image/png';
  if (/\.webp$/i.test(name)) return 'image/webp';
  return 'image/jpeg';
}

/**
 * Create an intake record. Automatic OCR fields stay empty until a tested extractor exists.
 */
export function createScreenshotIntake({
  category,
  fileMeta,
  capturedAt = null,
  speedUnit = 'mph',
  sourceUrl = null,
  notes = null,
} = {}) {
  if (!SCREENSHOT_CATEGORIES.includes(category)) throw new Error('Unsupported screenshot category');
  const file = validateScreenshotFile(fileMeta || {name: 'placeholder.png', type: 'image/png', size: 1});
  if (capturedAt != null && Number.isNaN(Date.parse(capturedAt))) throw new Error('capturedAt must be ISO-8601');
  if (!['mph', 'km/h'].includes(speedUnit)) throw new Error('speedUnit must be mph or km/h');
  return {
    schema: 'garageledger-screenshot-intake-1',
    category,
    file,
    captured_at: capturedAt,
    ingested_at: new Date().toISOString(),
    speed_unit: speedUnit,
    source_url: sourceUrl,
    notes,
    vehicles: [],
    extraction: {
      status: 'pending_manual',
      method: 'manual_entry',
      ocr_engine: null,
      ocr_available: false,
      confidence: null,
      notes: 'Awaiting extraction or manual correction. Supported automatic layouts: A9Garage vehicle cards; in-game detail when labeled metrics are visible.',
    },
    imagePreviewUrl: null,
    crop: null,
    provenance: {
      kind: 'game_screenshot_observation',
      category,
      private: true,
      share_consent: false,
    },
  };
}

export function emptyVehicleFields() {
  return {
    identityCandidates: [],
    canonicalId: null,
    displayName: null,
    ownedStars: null,
    upgradeStars: null,
    locked: null,
    evo: false,
    overclock: false,
    noEip: null,
    rank: null,
    top_speed_mph: null,
    acceleration: null,
    handling: null,
    nitro: null,
    epic: null,
    reviewStatus: 'unknown',
    ambiguities: [],
  };
}

/** Apply manual corrections — the supported path until OCR is evidenced. */
export function applyManualVehicleFields(intake, index, fields = {}) {
  if (!intake || intake.schema !== 'garageledger-screenshot-intake-1') throw new Error('Invalid intake');
  const next = structuredClone(intake);
  while (next.vehicles.length <= index) next.vehicles.push(emptyVehicleFields());
  const row = next.vehicles[index];
  const merged = {...row, ...fields};
  if (merged.ownedStars != null && (!Number.isInteger(merged.ownedStars) || merged.ownedStars < 0 || merged.ownedStars > 6)) {
    throw new Error('Invalid owned stars');
  }
  if (merged.upgradeStars != null && (!Number.isInteger(merged.upgradeStars) || merged.upgradeStars < 0)) {
    throw new Error('Invalid upgrade stars');
  }
  if (merged.ownedStars != null && merged.upgradeStars != null && merged.upgradeStars > merged.ownedStars) {
    throw new Error('Upgrade stars exceed owned stars');
  }
  for (const k of ['rank', 'top_speed_mph', 'acceleration', 'handling', 'nitro']) {
    if (merged[k] == null || merged[k] === '') {
      merged[k] = null;
      continue;
    }
    const n = Number(merged[k]);
    if (!Number.isFinite(n) || n <= 0 || (k === 'rank' && !Number.isInteger(n))) throw new Error('Invalid ' + k);
    merged[k] = n;
  }
  if (!merged.canonicalId && !merged.displayName) merged.ambiguities = [...new Set([...(merged.ambiguities || []), 'identity'])];
  merged.reviewStatus = merged.canonicalId ? 'corrected' : 'ambiguous';
  next.vehicles[index] = merged;
  next.extraction = {
    ...next.extraction,
    status: 'manual_corrected',
    method: 'manual_entry',
    ocr_available: false,
  };
  return next;
}

export function summarizeIntake(intake) {
  const vehicles = intake?.vehicles || [];
  return {
    category: intake?.category ?? null,
    vehicleCount: vehicles.length,
    corrected: vehicles.filter((v) => v.reviewStatus === 'corrected').length,
    ambiguous: vehicles.filter((v) => v.reviewStatus === 'ambiguous' || (v.ambiguities || []).length).length,
    unknownFields: vehicles.reduce((n, v) => n + ['rank', 'top_speed_mph', 'acceleration', 'handling', 'nitro', 'ownedStars']
      .filter((k) => v[k] == null).length, 0),
    ocrClaimed: intake?.extraction?.ocr_available === true,
  };
}
