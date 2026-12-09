/**
 * Screenshot extraction orchestration: validate → OCR → layout parse → catalog assist.
 * Never replaces observed OCR values with reference values.
 */
import {createOcrAdapter, recognizeWithAdapter} from './ocr-adapter.js';
import {
  SUPPORTED_LAYOUTS,
  detectLayout,
  parseByLayout,
  toMph,
} from './screenshot-layouts.js';
import {validateScreenshotFile, createScreenshotIntake, emptyVehicleFields} from './screenshot-intake.js';
import {resolveIdentity, suggestIdentities} from './identity-map.js';

function val(field) {
  return field && typeof field === 'object' && 'value' in field ? field.value : field;
}

export function assistWithCatalog(vehicleFields, catalog = {}) {
  const name = val(vehicleFields.displayName);
  const identity = resolveIdentity({name, canonicalId: vehicleFields.canonicalId});
  const suggestions = identity.match ? [] : suggestIdentities(name || '');
  const match = identity.match;
  const ref = match ? (catalog[match.canonicalId] || null) : null;
  const maxStars = ref?.max_stars ?? ref?.raw?.max_stars ?? null;
  const owned = val(vehicleFields.ownedStars);
  const warnings = [];
  if (owned != null && maxStars != null && owned > maxStars) {
    warnings.push('Owned stars exceed catalog maximum');
  }
  // Suspicious numeric checks vs reference — warn only, never overwrite.
  if (ref?.stock_stats && val(vehicleFields.rank) != null) {
    const rank = val(vehicleFields.rank);
    const maxRank = ref.raw?.star_profiles?.[maxStars]?.stats?.rank
      || ref.max_stats?.rank
      || null;
    if (maxRank != null && rank > maxRank * 1.25) warnings.push('Rank unusually high vs catalog max profile');
    if (ref.stock_stats.rank != null && rank < ref.stock_stats.rank * 0.5) warnings.push('Rank unusually low vs catalog stock');
  }
  return {
    canonicalId: match?.canonicalId ?? vehicleFields.canonicalId ?? null,
    displayName: match?.displayName ?? name ?? null,
    identityMethod: identity.method,
    identityResolved: !!match,
    suggestions,
    maxStars,
    warnings,
    referenceAvailable: !!ref,
  };
}

function flattenVehicle(parsedVehicle, speedUnit, catalog) {
  const top = val(parsedVehicle.top_speed);
  const unit = parsedVehicle.top_speed?.unit || speedUnit;
  const topMph = toMph(top, unit);
  const base = {
    ...emptyVehicleFields(),
    displayName: val(parsedVehicle.displayName),
    ownedStars: val(parsedVehicle.ownedStars),
    upgradeStars: val(parsedVehicle.upgradeStars),
    rank: val(parsedVehicle.rank),
    top_speed_mph: topMph,
    acceleration: val(parsedVehicle.acceleration),
    handling: val(parsedVehicle.handling),
    nitro: val(parsedVehicle.nitro),
    reviewStatus: 'ocr_candidate',
    ambiguities: [],
    fieldMeta: {
      displayName: parsedVehicle.displayName,
      ownedStars: parsedVehicle.ownedStars,
      upgradeStars: parsedVehicle.upgradeStars,
      rank: parsedVehicle.rank,
      top_speed: parsedVehicle.top_speed,
      acceleration: parsedVehicle.acceleration,
      handling: parsedVehicle.handling,
      nitro: parsedVehicle.nitro,
    },
    observationKind: parsedVehicle.observationKind,
    layout: parsedVehicle.layout,
  };
  for (const [k, meta] of Object.entries(base.fieldMeta)) {
    if (meta?.ambiguous || meta?.value == null) base.ambiguities.push(k);
  }
  const assist = assistWithCatalog(base, catalog);
  base.canonicalId = assist.canonicalId;
  if (assist.displayName) base.displayName = assist.displayName;
  base.identityCandidates = assist.suggestions;
  base.identityMethod = assist.identityMethod;
  base.catalogWarnings = assist.warnings;
  if (!assist.identityResolved) base.ambiguities.push('identity');
  base.reviewStatus = base.ambiguities.length ? 'ambiguous' : 'ocr_candidate';
  return base;
}

/**
 * Extract vehicles from a screenshot file/blob/path.
 * @param {object} args
 * @param {File|Blob|string} args.image - browser File/Blob or Node path/Buffer source for OCR
 * @param {object} args.fileMeta - {name,type,size}
 */
export async function extractFromScreenshot({
  image,
  fileMeta,
  category,
  speedUnit = 'mph',
  catalog = {},
  crop = null,
  adapter = null,
  onProgress = null,
  signal = null,
  capturedAt = null,
} = {}) {
  const t0 = Date.now();
  const meta = validateScreenshotFile(fileMeta || {name: 'upload.png', type: 'image/png', size: 1});
  const intake = createScreenshotIntake({category, fileMeta: meta, speedUnit, capturedAt});
  const ocr = adapter || createOcrAdapter();

  let ocrResult;
  try {
    ocrResult = await recognizeWithAdapter(ocr, image, {
      rectangle: crop || null,
      onProgress,
      signal,
    });
  } catch (e) {
    intake.extraction = {
      status: 'rejected',
      method: 'ocr_failed',
      ocr_engine: ocr.id,
      ocr_available: true,
      confidence: null,
      notes: e.message,
      elapsed_ms: Date.now() - t0,
      uploaded: false,
    };
    return {intake, ok: false, error: e.message, elapsed_ms: Date.now() - t0};
  }

  const detection = detectLayout(ocrResult.text, category);
  if (!detection.supported) {
    intake.extraction = {
      status: 'pending_manual',
      method: 'ocr_unsupported_layout',
      ocr_engine: ocrResult.engine,
      ocr_available: true,
      confidence: ocrResult.confidence,
      notes: detection.reason,
      raw_text: ocrResult.text,
      elapsed_ms: Date.now() - t0,
      uploaded: false,
    };
    intake.ocr = {text: ocrResult.text, confidence: ocrResult.confidence, words: ocrResult.words};
    return {intake, ok: false, error: detection.reason, elapsed_ms: Date.now() - t0, fallback: 'manual'};
  }

  const parsed = parseByLayout(detection.layout, ocrResult.text, {
    speedUnit,
    ocrConfidence: ocrResult.confidence,
  });
  intake.vehicles = (parsed.vehicles || []).map((v) => flattenVehicle(v, speedUnit, catalog));
  intake.provenance.kind = SUPPORTED_LAYOUTS[detection.layout]?.observationKind || intake.provenance.kind;
  intake.extraction = {
    status: intake.vehicles.length ? 'ocr_candidate' : 'pending_manual',
    method: 'local_ocr',
    ocr_engine: ocrResult.engine,
    ocr_available: true,
    confidence: ocrResult.confidence,
    layout: detection.layout,
    layout_evidenced: SUPPORTED_LAYOUTS[detection.layout]?.evidenced === true,
    notes: SUPPORTED_LAYOUTS[detection.layout]?.notes || null,
    crop: crop || null,
    elapsed_ms: Date.now() - t0,
    uploaded: false,
  };
  intake.ocr = {
    text: ocrResult.text,
    confidence: ocrResult.confidence,
    words: ocrResult.words,
  };
  return {
    intake,
    ok: intake.vehicles.length > 0,
    elapsed_ms: Date.now() - t0,
    layout: detection.layout,
  };
}
