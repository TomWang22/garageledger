/**
 * Stage C editor helpers for personal EVO configuration drafts.
 * Does not load or publish catalog bytes — callers inject authorized bundles.
 */

import {
  createEvoReferenceSelection,
  EVO_SOURCE_CATEGORIES,
} from './evo-reference.js';
import {
  confirmA9OnlyEligibility,
  createEvoConfiguration,
  deriveEvoConfigurationFromCar,
  isEvoConfigurationIncomplete,
  isStockSelection,
  recordExplicitStandardGoldMax,
  setActiveMode,
  setEquipped,
  setOwnership,
  setReferenceSelection,
  setUnlock,
} from './evo-configuration.js';
import {isCompatibleGoldMaxStandard} from './evo-evaluate.js';
import {goldMaxExpectedPackage} from './gold-max-config.js';
import {draftFromParts} from './configuration-editor.js';
import {resolveEvoProviderForDraft} from './evo-provider-preference.js';

function clone(value) {
  return value == null ? value : structuredClone(value);
}

function sameJson(left, right) {
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
}

/** Initial draft: saved evo_configuration or scaffolding from car (no equipped inference). */
export function initialEvoDraft(car, {catalogCapability = null} = {}) {
  if (car?.evo_configuration?.schema === 'garageledger-evo-configuration-1') {
    return clone(car.evo_configuration);
  }
  const capability = catalogCapability == null
    ? (car?.raw?.evo_supported === true || car?.evo_supported === true ? true : null)
    : catalogCapability;
  return deriveEvoConfigurationFromCar(car, {catalogCapability: capability});
}

export function evoDraftChanged(saved, draft) {
  return !sameJson(saved ?? null, draft ?? null);
}

/**
 * Edit entry. A saved EVO unlock with recorded gold-max evidence opens tuning
 * without re-prompting. Unlock alone is not enough — gold-max must still match
 * (live counts or an explicit package confirmation that still applies).
 * First-time confirmation stays one explicit action.
 */
export function evoEditorGoldMaxSurface({
  draft,
  pendingActualConfirm = false,
  goldMaxOk = false,
  explicitGoldMax = false,
  starsAtMax = false,
} = {}) {
  const goldMaxEvidence = goldMaxOk === true || explicitGoldMax === true;
  const directTuning = draft?.active_mode === 'evo'
    && draft?.unlock === 'unlocked'
    && goldMaxEvidence
    && starsAtMax === true;
  if (directTuning) {
    return {directTuning: true, showGoldMaxConfirm: false, showGoldMaxReconciliation: false};
  }
  const pending = pendingActualConfirm === true;
  return {
    directTuning: false,
    showGoldMaxConfirm: pending,
    showGoldMaxReconciliation: !pending && draft?.active_mode === 'evo',
  };
}

export function goldMaxStatus(parts, reference) {
  const resolved = goldMaxExpectedPackage(reference);
  if (!resolved?.parts) {
    return {ok: false, reason: 'gold_max_reference_unavailable', expected: null, provenance: null};
  }
  return {
    ...isCompatibleGoldMaxStandard(parts, resolved.parts),
    expected: resolved.parts,
    provenance: {
      source: resolved.provenance.source,
      costConflict: resolved.provenance.costConflict === true,
    },
  };
}

/**
 * Explicit provider selection. Refuses the switch when equipped ids cannot be
 * mapped unambiguously into the target bundle (retains prior configuration).
 */
export function selectEvoProvider(draft, {
  carId,
  provider,
  bundles,
  compatibility = null,
} = {}) {
  if (provider !== 'asec' && provider !== 'a9garage') {
    return {ok: false, reason: 'invalid_provider', draft};
  }
  const bundle = bundles?.[provider] ?? null;
  if (!bundle) {
    return {ok: false, reason: 'provider_bundle_unavailable', draft};
  }
  const priorProvider = draft?.reference_selection?.provider ?? null;
  if (priorProvider && priorProvider !== provider) {
    for (const category of EVO_SOURCE_CATEGORIES) {
      const id = draft?.equipped?.[category];
      if (typeof id !== 'string' || !id) continue;
      const present = (bundle.parts?.[category] ?? []).some((part) => part.id === id);
      if (!present) {
        return {
          ok: false,
          reason: 'provider_component_map_ambiguous',
          draft,
          category,
          componentId: id,
          note: 'Prior equipped ids cannot be mapped unambiguously — retain prior configuration and reconcile explicitly.',
        };
      }
    }
  }
  const created = createEvoReferenceSelection({
    carId,
    provider,
    mode: provider === 'asec' ? 'asec_only' : 'a9_only',
    version: bundle.acquisition?.acquired_at ?? null,
    releaseId: bundle.acquisition?.release_id ?? null,
    asecId: bundle.asec_id ?? null,
    semanticPrimaryCompatible: compatibility?.semantic_primary_compatible === true,
    eligibility: draft?.eligibility ?? null,
  });
  if (created.ok !== true || !created.selection) {
    return {
      ok: false,
      reason: created.reason ?? 'reference_selection_blocked',
      draft,
      policy: created.policy ?? null,
    };
  }
  return {
    ok: true,
    draft: setReferenceSelection(draft, created.selection),
    selection: created.selection,
  };
}

/**
 * Explicit UI confirm for a single-provider A9Garage car.
 * Persists eligibility on the draft only. Does not read raw.evo, does not
 * change ownership or equipped components, and does not replace a saved provider.
 */
export function confirmA9OnlyEligibilityAndResolve(draft, {
  carId,
  bundles,
  compatibility = null,
  preferredProvider = null,
  draftOverride = null,
  savedProvider = null,
  confirmedAt = new Date().toISOString(),
} = {}) {
  const confirmed = confirmA9OnlyEligibility(draft, {confirmedAt});
  const saved = savedProvider ?? confirmed.reference_selection?.provider ?? null;
  const resolved = resolveEvoProviderForDraft({
    savedProvider: saved,
    draftOverride,
    bundles,
    preferredProvider,
    carId,
    eligibility: confirmed.eligibility,
  });
  if (!resolved.provider || confirmed.reference_selection?.provider) {
    return {
      ok: true,
      draft: confirmed,
      provider: confirmed.reference_selection?.provider ?? resolved.provider ?? null,
      reason: confirmed.reference_selection?.provider ? 'saved_selection' : resolved.reason,
    };
  }
  const selected = selectEvoProvider(confirmed, {
    carId,
    provider: resolved.provider,
    bundles,
    compatibility,
  });
  if (!selected.ok) {
    return {ok: false, draft: confirmed, provider: null, reason: selected.reason ?? resolved.reason};
  }
  return {ok: true, draft: selected.draft, provider: resolved.provider, reason: resolved.reason};
}

export function equipEvoComponent(draft, category, componentId) {
  return setEquipped(draft, category, componentId);
}

function stockIdForCategory(bundle, category) {
  const parts = bundle?.parts?.[category] ?? [];
  const stock = parts.find((part) => part.stock || part.type === 'stock' || /_stock$/i.test(part.id));
  return stock?.id ?? null;
}

/**
 * Actual personal equip: non-stock equipped components become owned.
 * Previously equipped ids keep ownership. Stock does not invent ownership.
 */
export function equipEvoComponentActual(draft, category, componentId, {bundle = null} = {}) {
  const stockId = stockIdForCategory(bundle, category);
  let next = setEquipped(draft, category, componentId);
  if (typeof componentId === 'string' && componentId && !isStockSelection(componentId, stockId)) {
    next = setOwnership(next, category, componentId, 'owned');
  }
  return next;
}

/**
 * Explicit confirmation that a reverse-match candidate is actual installed equipment.
 * Updates equipped + owned for non-stock parts. Does not change performance source.
 */
export function confirmActualMatchEquipment(draft, candidate, {bundle = null} = {}) {
  if (!draft || !candidate?.equipped) {
    return {ok: false, reason: 'invalid_candidate_or_draft', draft};
  }
  let next = draft;
  for (const category of EVO_SOURCE_CATEGORIES) {
    const id = candidate.equipped[category];
    if (typeof id !== 'string' || !id) {
      return {ok: false, reason: 'incomplete_candidate_equipment', draft, category};
    }
    next = equipEvoComponentActual(next, category, id, {bundle});
  }
  return {
    ok: true,
    draft: next,
    note: 'Actual installed equipment confirmed in draft. Ownership updated for non-stock parts. Manual performance and Calculated source unchanged until you choose them.',
  };
}

/** Unequipped owned component ids for inventory UI. */
export function unequippedOwnedInventory(draft, bundle = null) {
  const rows = [];
  if (!draft?.ownership) return rows;
  for (const category of EVO_SOURCE_CATEGORIES) {
    const ownedMap = draft.ownership[category] ?? {};
    const equippedId = draft.equipped?.[category] ?? null;
    for (const [componentId, state] of Object.entries(ownedMap)) {
      if (state !== 'owned') continue;
      if (componentId === equippedId) continue;
      const stockId = stockIdForCategory(bundle, category);
      if (isStockSelection(componentId, stockId)) continue;
      const part = (bundle?.parts?.[category] ?? []).find((row) => row.id === componentId);
      rows.push({
        category,
        componentId,
        name: part?.name ?? componentId,
      });
    }
  }
  return rows;
}

/**
 * Explicit actual EVO Tuned confirmation: published gold-max package, unlock, and active mode.
 * A complete schedule supplies counts; otherwise an agreeing max-star profile does.
 * Does not infer from historical raw.evo, and does not change eligibility or equipped parts.
 */
export function confirmActualEvoTuned({
  evoDraft,
  reference,
  ownedStars,
  maxStars,
} = {}) {
  if (!evoDraft) return {ok: false, reason: 'missing_evo_draft'};
  if (!reference) return {ok: false, reason: 'reference_missing'};
  if (!Number.isInteger(maxStars)) {
    return {
      ok: false,
      reason: 'max_stars_unknown',
      detail: 'Maximum stars are not recorded for this vehicle. Record owned max stars before confirming EVO Tuned.',
    };
  }
  if (!Number.isInteger(ownedStars) || ownedStars !== maxStars) {
    return {
      ok: false,
      reason: 'star_ownership_conflict',
      detail: `EVO requires the complete compatible gold-max package at ${maxStars}★. Owned stars are ${ownedStars ?? 'unknown'}. Resolve star ownership before applying.`,
    };
  }
  const resolved = goldMaxExpectedPackage(reference);
  if (!resolved?.parts) {
    return {ok: false, reason: 'gold_max_reference_unavailable', detail: 'Catalog gold-max package unavailable for this vehicle.'};
  }
  // Published package grid (complete schedule, or agreeing max-star profile).
  // Does not walk conflicting upgrade-cost slots and does not invent counts.
  const partsDraft = draftFromParts(resolved.parts, maxStars);
  const provenance = {
    source: resolved.provenance.source,
    costConflict: resolved.provenance.costConflict === true,
  };
  let nextEvo = setActiveMode(evoDraft, 'evo');
  nextEvo = setUnlock(nextEvo, 'unlocked');
  nextEvo = recordExplicitStandardGoldMax(nextEvo, {
    maxStars,
    packageSource: provenance.source,
    costConflict: provenance.costConflict,
  });
  return {
    ok: true,
    evoDraft: nextEvo,
    partsDraft,
    expected: resolved.parts,
    provenance,
    note: 'Actual EVO Tuned confirmed: compatible gold-max package and unlock recorded in draft. Save to persist. Historical import flags were not used as evidence.',
  };
}

export function setEvoOwnership(draft, category, componentId, state) {
  return setOwnership(draft, category, componentId, state);
}

export function setEvoActiveMode(draft, mode) {
  return setActiveMode(draft, mode);
}

export function setEvoUnlock(draft, unlock) {
  return setUnlock(draft, unlock);
}

export function evoIncomplete(draft) {
  return isEvoConfigurationIncomplete(draft);
}

export function blankEvoConfiguration(carId) {
  return createEvoConfiguration({carId});
}

/**
 * Explicit preset: set every EVO category to the bundle stock id.
 * Does not infer or change ownership. Never applied automatically.
 */
export function setAllEvoComponentsToStock(draft, bundle) {
  if (!bundle?.parts) {
    return {ok: false, reason: 'provider_bundle_unavailable', draft};
  }
  let next = draft;
  const applied = [];
  for (const category of EVO_SOURCE_CATEGORIES) {
    const stock = (bundle.parts[category] ?? []).find((part) => part.stock || part.type === 'stock' || /_stock$/i.test(part.id));
    if (!stock?.id) {
      return {ok: false, reason: 'stock_component_missing', draft, category};
    }
    next = setEquipped(next, category, stock.id);
    applied.push({category, id: stock.id});
  }
  return {ok: true, draft: next, applied, note: 'Stock selected for all categories. Ownership unchanged.'};
}

/**
 * Concise readiness checklist for the EVO editor (performance-source-first).
 * Does not mutate configuration.
 */
export function evoEditorReadiness({
  performanceSource = null,
  goldMaxOk = false,
  draft = null,
  bundle = null,
  evaluation = null,
} = {}) {
  const requirements = [
    {
      id: 'performance_source',
      label: 'Performance source',
      ready: performanceSource === 'calculated' || performanceSource === 'imported' || performanceSource === 'manual',
      detail: performanceSource
        ? `Selected: ${performanceSource}`
        : 'Choose Calculated, Imported, or Manual before saving.',
      action: 'Choose performance source',
    },
    {
      id: 'gold_max',
      label: 'Standard gold-max configuration',
      ready: goldMaxOk === true,
      detail: goldMaxOk
        ? 'Standard parts match the catalog gold-max package.'
        : 'Confirm the full compatible gold-max package and EVO unlock (explicit player action).',
      action: 'Confirm gold-max and unlock',
    },
    {
      id: 'reference',
      label: 'Compatible EVO reference',
      ready: !!draft?.reference_selection?.provider && !!bundle,
      detail: draft?.reference_selection?.provider
        ? `Provider: ${draft.reference_selection.provider}`
        : 'Select ASEC or A9Garage explicitly.',
      action: 'Choose EVO reference',
    },
    {
      id: 'components',
      label: 'Equipped component selections',
      ready: !!draft && EVO_SOURCE_CATEGORIES.every((category) => {
        const id = draft.equipped?.[category];
        return typeof id === 'string' && id.length > 0;
      }),
      detail: (() => {
        if (!draft) return 'Open EVO Tuned and record all five categories (stock ≠ not recorded).';
        const missing = EVO_SOURCE_CATEGORIES.filter((category) => {
          const id = draft.equipped?.[category];
          return id == null || id === '';
        });
        return missing.length
          ? `Not recorded: ${missing.join(', ')}. Use Set all to stock, then change equipped parts.`
          : 'All five categories have an equipped id.';
      })(),
      action: 'Configure components',
    },
  ];
  const calculable = evaluation?.available === true && goldMaxOk === true;
  return {
    requirements,
    remaining: requirements.filter((row) => !row.ready),
    ready: requirements.every((row) => row.ready),
    calculable,
    tunedRank: calculable ? evaluation?.tuned?.rank ?? null : null,
  };
}
