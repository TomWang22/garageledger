/**
 * Stage C editor helpers for personal EVO configuration drafts.
 * Does not load or publish catalog bytes — callers inject authorized bundles.
 */

import {
  createEvoReferenceSelection,
  EVO_SOURCE_CATEGORIES,
} from './evo-reference.js';
import {
  createEvoConfiguration,
  deriveEvoConfigurationFromCar,
  isEvoConfigurationIncomplete,
  setActiveMode,
  setEquipped,
  setOwnership,
  setReferenceSelection,
} from './evo-configuration.js';
import {isCompatibleGoldMaxStandard} from './evo-evaluate.js';
import {maxPartsFromReference} from './gold-max-config.js';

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

export function goldMaxStatus(parts, reference) {
  const expected = maxPartsFromReference(reference);
  if (!expected) return {ok: false, reason: 'gold_max_reference_unavailable', expected: null};
  return {...isCompatibleGoldMaxStandard(parts, expected), expected};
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

export function equipEvoComponent(draft, category, componentId) {
  return setEquipped(draft, category, componentId);
}

export function setEvoOwnership(draft, category, componentId, state) {
  return setOwnership(draft, category, componentId, state);
}

export function setEvoActiveMode(draft, mode) {
  return setActiveMode(draft, mode);
}

export function evoIncomplete(draft) {
  return isEvoConfigurationIncomplete(draft);
}

export function blankEvoConfiguration(carId) {
  return createEvoConfiguration({carId});
}
