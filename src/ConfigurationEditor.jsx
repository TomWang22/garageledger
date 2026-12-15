import React, {useCallback, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {ArtworkEditorPanel} from './ArtworkEditorPanel.jsx';
import {BlueprintInventoryEditor} from './BlueprintInventoryEditor.jsx';
import {confirmationStatus} from './confirmation-provenance.js';
import {COMPLETENESS, partsCompleteness} from './configuration-evidence.js';
import {
  PART_ATTRIBUTES,
  PART_KINDS,
  comparisonColumns,
  defaultWriteCandidate,
  draftFromCar,
  draftFromParts,
  maxStarsOf,
  presetDraft,
  presetOptions,
  previewConfiguration,
  retargetDraftProfile,
  setDraftValue,
  writeCandidateAfterSave,
} from './configuration-editor.js';
import {
  AttributeCalculatorSection,
  BuildSummarySection,
  CostPanel,
  EditorNextSteps,
  EipSection,
  InstalledPackageSection,
  ObservationsSection,
  OwnedStarsSection,
  PerformanceSourceSection,
  SaveConfirmation,
} from './CustomBuildPanels.jsx';
import {
  markFreshnessRequired,
  prefillObservationDraft,
} from './custom-build-observation.js';
import {
  estimatePreferenceEnabled,
  writeEstimatePreference,
} from './custom-build-estimate-pref.js';
import {
  editorFlowSteps,
  epicSlotsTotal,
  installedPackageChoice,
  installedPackageOptions,
} from './editor-flow.js';
import {writeCompatibleEndpointProvider} from './published-endpoint-metrics.js';
import {
  confirmCustomBuildWithPerformance,
  describeImportedEvoContext,
  editorPerformanceSourceState,
  importedConfigurationSummary,
  initialManualText,
  normalizePerformanceMode,
  parseManualPerformanceText,
  performanceDisplayForMode,
  readExplicitPerformanceSource,
  readImportedPerformance,
} from './performance-source.js';
import {
  calculateReferenceRank,
  installedFromParts,
  packageStarsForRank,
} from './reference-rank.js';
import {applyUpgradeStatus, limitsAtStar, retargetOwnedStars} from './custom-build-presets.js';
import {
  ATTRIBUTE_LABELS,
  STAT_KEY_BY_ATTRIBUTE,
  assembleAttributeCalculatorRows,
  buildCalculatorSummary,
  buildPerformanceRows,
  configurationChanges,
  draftPartsFromValues,
  draftRemainingCost,
  eipAttributeRows,
  eipOverall,
  observationEdited,
  observationTextFromDraft,
  parseObservationText,
  referenceTargets,
  regularsCompleteInDraft,
} from './custom-build-view.js';
import {resolveInstalledBuild} from './installed-build.js';
import {compatiblePackageParts} from './schedule-parts.js';
import {progressionClass} from './garage-progression.js';
import {formatStat, formatRank} from './asphalt-format.js';
import {StatDisplay} from './StatDisplay.jsx';
import {statRows} from './stat-display.js';
import {isPersonalWorkspaceId} from './workspace-slot.js';
import {evoEditorEnabled} from './evo-product-gate.js';
import {
  evoCatalogCapabilitySeed,
  evoCatalogCapable,
  isA9OnlySelectionGated,
  showEvoActiveConfiguration,
} from './evo-editor-eligibility.js';
import {
  readEvoProviderPreference,
  resolveEvoProviderForDraft,
  writeEvoProviderPreference,
} from './evo-provider-preference.js';
import {
  readStandardEndpointPreference,
  resolveEffectiveEndpointProvider,
} from './standard-endpoint-preference.js';
import {
  ActiveConfigurationSection,
  EvoActualTunedConfirmSection,
  EvoAssistedReconstructionSection,
  EvoComponentEditorSection,
  EvoGoldMaxCompleteSummary,
  EvoGoldMaxReconciliationSection,
  EvoPerformanceComparisonSection,
  EvoReadinessSection,
  EvoReferenceSelectionSection,
  EvoUnequippedInventorySection,
  a9OnlyGateForCar,
} from './EvoTuningPanels.jsx';
import {
  confirmA9OnlyEligibilityAndResolve,
  confirmActualEvoTuned,
  confirmActualMatchEquipment,
  evoDraftChanged,
  evoEditorGoldMaxSurface,
  evoEditorReadiness,
  evoIncomplete,
  equipEvoComponent,
  equipEvoComponentActual,
  goldMaxStatus,
  initialEvoDraft,
  selectEvoProvider,
  setAllEvoComponentsToStock,
  setEvoActiveMode,
  setEvoOwnership,
  unequippedOwnedInventory,
} from './evo-editor.js';
import {evaluateProductionEvo} from './evo-evaluate.js';
import {
  clearExplicitStandardGoldMax,
  equippedForEvaluator,
  explicitStandardGoldMaxApplies,
  hasExplicitStandardGoldMax,
} from './evo-configuration.js';
// clearExplicitStandardGoldMax is applied only when the operator edits parts,
// never on editor open (cancel must remain a workspace no-op).
import {previewGoldMaxPartChanges, resolveEvoGoldMaxDeltaPresentation} from './evo-gold-max-delta.js';
import {
  normalizeObservedPerformance,
  reverseMatchEvoEquipmentByProvider,
} from './evo-reverse-match.js';
import {resolveSavedBuild} from './saved-build-resolution.js';
import {formatDelta} from './stat-display.js';

/** Legacy endpoint presets that stay reachable from Advanced configuration. */
const ADVANCED_PRESET_KINDS = ['selected_profile', 'no_eip'];
const EDITOR_TABS = {
  edit: 'Custom Build',
  advanced: 'Advanced configuration',
  inventory: 'Blueprint progression',
  artwork: 'Artwork',
};

function completenessLabel(completeness) {
  switch (completeness) {
    case COMPLETENESS.UNKNOWN:
      return 'Installed configuration unknown';
    case COMPLETENESS.PARTIAL:
      return 'Installed configuration partial';
    case COMPLETENESS.COMPLETE:
      return 'Installed configuration fully recorded';
    default: {
      const unknown = completeness;
      throw new Error('Unknown completeness: ' + unknown);
    }
  }
}

function planNote(plan) {
  switch (plan.outcome) {
    case 'exact':
      return 'Recorded parts equal a published endpoint. Not operator-verified in game.';
    case 'installed':
      return 'Calculated from known parts with validated effects.';
    case 'estimate':
      return `From the selected profile — does not describe your installed parts (${plan.installedBlockedReason || 'installed parts unknown'}).`;
    case 'unsupported':
      return `No honest performance numbers for this mix: ${plan.reason}. Parts can still be saved.`;
    case 'blocked':
      return `Calculation blocked: ${plan.reason}. Parts can still be saved.`;
    default: {
      const unknown = plan.outcome;
      throw new Error('Unknown plan outcome: ' + unknown);
    }
  }
}

function partText(value, limit) {
  if (limit === 0) return 'N/A';
  return value == null ? 'unknown' : String(value);
}

function profileText(profile) {
  return profile === 0 ? 'Stock' : `${profile}★`;
}

function ownedStarsOf(car) {
  return Number.isInteger(car?.raw?.star) ? car.raw.star : null;
}

/** Exact endpoint or validated-effect plans are the only supported build stats. */
function validatedStatsFrom(plan) {
  if (plan?.outcome !== 'exact' && plan?.outcome !== 'installed') return null;
  return Object.fromEntries(Object.entries(STAT_KEY_BY_ATTRIBUTE).map(([attribute, key]) => [attribute, plan.stats?.[key] ?? null]));
}

/**
 * Custom Build sheet opened from Collection Edit (primary editing experience).
 *
 * Configuration draft (owned stars, parts, reference profile) and observed performance are
 * independent; editing the configuration never touches observed numbers. Cancel/Escape discards
 * both. "Apply to working garage" / "Save changes" open confirmation; only Confirm writes,
 * through confirmCustomBuildWithPerformance: parts_only / parts_and_manual by performance mode,
 * or parts_and_stats when the operator explicitly confirms in-game freshness.
 * Durable "Save changes" also PUTs PostgreSQL and shows success only after server ack.
 */
export function ConfigurationEditor({
  car,
  state,
  catalog,
  workspaceId,
  onCommit,
  onClose,
  onManualStats,
  onAdvancedParts,
  onOpenImportReview = null,
  artworkApi = null,
  artworkMode = 'dev',
  artworkCsrf = null,
  artworkRegistry = null,
  onArtworkChange = null,
  prefStorage = typeof localStorage === 'undefined' ? null : localStorage,
  /** Optional Stage A vehicle row: {bundles:{asec,a9garage}, compatibility} — never invents catalog. */
  evoVehicleRow = null,
  /**
   * Durable PostgreSQL save: async (nextState) => {ok, revision?, error?}.
   * When null, only working-garage apply is offered.
   */
  onPersistDurable = null,
  /** Browser garage already differs from last acknowledged PostgreSQL revision. */
  workspaceDirty = false,
}) {
  const dialogRef = useRef(null);
  const savedStars = ownedStarsOf(car);
  const [stars, setStars] = useState(savedStars);
  const [draft, setDraft] = useState(() => draftFromCar(car));
  const [obs] = useState(() => prefillObservationDraft(car, {catalog}));
  const [initialObsText] = useState(() => observationTextFromDraft(obs));
  const [obsText, setObsText] = useState(initialObsText);
  const [sourceState] = useState(() => editorPerformanceSourceState(car));
  const [performanceMode, setPerformanceMode] = useState(() => sourceState.draftMode);
  const [initialManual] = useState(() => initialManualText(car));
  const [manualText, setManualText] = useState(initialManual);
  const [step, setStep] = useState('edit');
  const evoUiEnabled = evoEditorEnabled();
  const [evoDraft, setEvoDraft] = useState(() => initialEvoDraft(car, {
    catalogCapability: evoCatalogCapabilitySeed(car, catalog?.[car?.raw?.carId], evoVehicleRow),
  }));
  const [initialEvo, setInitialEvo] = useState(() => initialEvoDraft(car, {
    catalogCapability: evoCatalogCapabilitySeed(car, catalog?.[car?.raw?.carId], evoVehicleRow),
  }));
  const [assistSearching, setAssistSearching] = useState(false);
  const [assistResults, setAssistResults] = useState(null);
  const [pendingActualEvo, setPendingActualEvo] = useState(false);
  const [preferredEvoProvider, setPreferredEvoProvider] = useState(
    () => readEvoProviderPreference(workspaceId, prefStorage),
  );
  const assistSearchGen = useRef(0);
  const assistSearchFingerprint = useRef(null);
  const assistPrevContextKey = useRef(null);
  const autoProviderApplied = useRef(false);
  const savedPerformanceSource = readExplicitPerformanceSource(car);
  const needsSourceChooser = sourceState.needsChooser;
  const sourceDraftChosen = performanceMode === 'calculated'
    || performanceMode === 'imported'
    || performanceMode === 'manual';
  const sourceSelectionChanged = sourceDraftChosen
    && performanceMode !== savedPerformanceSource;
  const [writeChoice, setWriteChoice] = useState(null);
  const [estimateOn, setEstimateOn] = useState(() => estimatePreferenceEnabled(workspaceId, prefStorage));
  const workspaceEndpointPref = readStandardEndpointPreference(workspaceId, prefStorage);
  const [confirming, setConfirming] = useState(false);
  const [persistIntent, setPersistIntent] = useState(/** @type {'working'|'durable'} */ ('working'));
  const [durableBusy, setDurableBusy] = useState(false);
  /** Working copy already applied; PostgreSQL ack still required (retry Save changes). */
  const [durableNeedsAck, setDurableNeedsAck] = useState(false);
  const durablePendingState = useRef(null);
  const durableInFlight = useRef(false);
  /** Pending explicit package fill confirmation (Stock or N★). */
  const [packageFillPending, setPackageFillPending] = useState(/** @type {number|null} */ (null));
  /** UI-only: Custom pressed without mutating draft.profile (validateDraft needs an integer). */
  const [packageCustomOverride, setPackageCustomOverride] = useState(false);
  /** Disambiguates maxed_no_eip vs maxed_custom_eip when regulars are complete. */
  const [packageIntent, setPackageIntent] = useState(/** @type {string|null} */ (null));
  const [recordObs, setRecordObs] = useState(false);
  const savedEndpointProvider = car.raw?.compatible_endpoint_provider === 'asec'
    || car.raw?.compatible_endpoint_provider === 'a9garage'
    || car.raw?.compatible_endpoint_provider === 'withhold'
    ? car.raw.compatible_endpoint_provider
    : null;
  const [endpointProvider, setEndpointProvider] = useState(savedEndpointProvider);
  /** @type {[{text: string, tone: 'error'|'success'|'info'}|null, Function]} */
  const [footerMessage, setFooterMessage] = useState(null);
  function setMessage(text, tone = 'error') {
    if (text == null || text === '') {
      setFooterMessage(null);
      return;
    }
    setFooterMessage({text: String(text), tone});
  }

  const attach = useCallback((node) => {
    dialogRef.current = node;
    if (node && !node.open) node.showModal();
    // Open at the top on a heading — never autofocus EIP counters or other inputs.
    // Focus from the dialog attach callback so open stays free of effectful mounts.
    if (node) {
      const focusTarget = node.querySelector('[data-editor-initial-focus]');
      if (focusTarget && typeof focusTarget.focus === 'function') {
        try {
          focusTarget.focus({preventScroll: false});
        } catch {
          focusTarget.focus();
        }
      }
    }
  }, []);

  const carId = car.raw.carId;
  const reference = catalog?.[carId];
  const showEvoUi = evoUiEnabled && showEvoActiveConfiguration(car, reference, evoVehicleRow);
  const catalogCapableNow = evoCatalogCapable(car, reference, evoVehicleRow);
  const evoChanged = showEvoUi && evoDraftChanged(initialEvo, evoDraft);
  const maxStars = maxStarsOf(car, reference);
  const displayClass = progressionClass(car, catalog);
  const draftCar = useMemo(
    () => (stars === savedStars ? car : {...car, raw: {...car.raw, star: stars}}),
    [car, stars, savedStars],
  );
  const draftState = useMemo(() => (stars === savedStars ? state : {
    ...state,
    cars: state.cars.map((item) => (item.active && item.raw?.carId === carId ? {...item, raw: {...item.raw, star: stars}} : item)),
  }), [state, stars, savedStars, carId]);
  const preview = useMemo(() => previewConfiguration(draftState, carId, draft, catalog), [draftState, carId, draft, catalog]);
  const {validation, diff, plan} = preview;
  const errors = Object.fromEntries(validation.errors.map((error) => [error.field, error.message]));
  const draftParts = useMemo(() => draftPartsFromValues(draft), [draft]);
  const conflicts = useMemo(() => retargetOwnedStars({parts: draftParts, profile: draft.profile}, stars, reference).conflicts, [draftParts, draft.profile, stars, reference]);
  const profileConflict = Number.isInteger(stars) && Number.isInteger(draft.profile) && draft.profile > stars ? draft.profile : null;
  const conflictFields = new Set(conflicts.map((conflict) => `${conflict.attribute}.${conflict.kind}`));
  const statusCar = useMemo(() => {
    const raw = {...draftCar.raw};
    if (endpointProvider === 'asec' || endpointProvider === 'a9garage' || endpointProvider === 'withhold') {
      raw.compatible_endpoint_provider = endpointProvider;
    } else {
      delete raw.compatible_endpoint_provider;
    }
    return {...draftCar, parts: draftParts, raw};
  }, [draftCar, draftParts, endpointProvider]);
  const draftInstalledBuild = useMemo(
    () => resolveInstalledBuild(statusCar, reference),
    [statusCar, reference],
  );
  const maxedNoEip = useMemo(
    () => applyUpgradeStatus('maxed_no_eip', {car: statusCar, reference, draft: {parts: draftParts}}),
    [statusCar, reference, draftParts],
  );
  const maxedCustomEip = useMemo(
    () => applyUpgradeStatus('maxed_custom_eip', {car: statusCar, reference, draft: {parts: draftParts}}),
    [statusCar, reference, draftParts],
  );
  const ownedEpicSlots = useMemo(
    () => epicSlotsTotal(limitsAtStar(reference, stars)),
    [reference, stars],
  );
  const packageOptions = useMemo(
    () => installedPackageOptions({
      ownedStars: stars,
      maxStars,
      ownedEpicSlots,
      maxed: {
        maxed_no_eip: {ok: maxedNoEip.ok, reason: maxedNoEip.reason},
        maxed_custom_eip: {ok: maxedCustomEip.ok, reason: maxedCustomEip.reason},
      },
    }),
    [stars, maxStars, ownedEpicSlots, maxedNoEip, maxedCustomEip],
  );
  const packageChoice = packageCustomOverride
    ? 'custom'
    : installedPackageChoice(draftInstalledBuild, {
      intent: packageIntent,
      parts: draftParts,
      reference,
      ownedStars: stars,
    });
  const packageChosen = packageChoice != null;
  const flow = useMemo(
    () => editorFlowSteps({mode: performanceMode, packageChosen}),
    [performanceMode, packageChosen],
  );
  const packageLabel = (() => {
    if (packageChoice === 'custom') return 'Custom configuration';
    if (packageChoice === 'maxed_no_eip') return 'Maxed without EIPs';
    if (packageChoice === 'maxed_custom_eip') return 'Maxed with custom EIPs';
    if (packageChoice === 0) return 'Stock';
    if (Number.isInteger(packageChoice)) return `Complete ${packageChoice}★ package`;
    const {kind, installedProfileForCalc, packageProfile} = draftInstalledBuild;
    switch (kind) {
      case 'stock':
      case 'stock_declared':
        return 'Stock';
      case 'package_fill':
        return Number.isInteger(installedProfileForCalc)
          ? `Complete ${installedProfileForCalc}★ package`
          : 'Complete package';
      case 'regulars_complete_custom_eip':
        return 'Full regulars · custom epic';
      case 'arbitrary_custom':
        return 'Custom configuration';
      case 'historical_package_unknown_parts':
        return Number.isInteger(packageProfile)
          ? `Historical ${packageProfile}★ (parts unknown)`
          : 'Historical package (parts unknown)';
      case 'unknown':
        return 'Not yet declared';
      default: {
        const _exhaustive = kind;
        return String(_exhaustive);
      }
    }
  })();
  const advancedPresets = presetOptions(draftCar, reference, draft.profile).filter((option) => ADVANCED_PRESET_KINDS.includes(option.kind));
  const columns = comparisonColumns(car, catalog, draft.profile);
  const writeCandidate = !!plan?.writable && (writeChoice ?? defaultWriteCandidate(plan));
  const confirmation = confirmationStatus(car.configurationConfirmation?.kind);
  // A draft profile above the draft stars stays selectable so the conflict is visible, not masked.
  const profileTop = Math.max(0, Math.min(stars ?? 0, maxStars ?? stars ?? 0), Number.isInteger(draft.profile) ? draft.profile : 0);
  const profileChoices = Array.from({length: profileTop + 1}, (_, i) => i);
  const eipRows = eipAttributeRows(validation.limits, draft);
  const overall = eipOverall(eipRows);
  const parsedObs = useMemo(() => parseObservationText(obsText), [obsText]);
  const initialObs = useMemo(() => parseObservationText(initialObsText).values, [initialObsText]);
  const obsEdited = observationEdited(initialObs, parsedObs.values);
  const parsedManual = useMemo(() => parseManualPerformanceText(manualText), [manualText]);
  const initialManualValues = useMemo(() => parseManualPerformanceText(initialManual).values, [initialManual]);
  const manualEdited = observationEdited(initialManualValues, parsedManual.values);
  const targets = useMemo(() => referenceTargets(draftCar, reference, {
    selectedProvider: resolveEffectiveEndpointProvider(statusCar, workspaceEndpointPref).selectedProvider,
  }), [draftCar, reference, statusCar, workspaceEndpointPref]);
  // Standard calculator path never inherits historical raw.evo as a modifier.
  // Active EVO Tuned uses evaluateProductionEvo / resolveSavedBuild separately.
  const standardEvoModifier = false;
  const packageLimits = Number.isInteger(draftInstalledBuild.installedProfileForCalc)
    ? limitsAtStar(reference, draftInstalledBuild.installedProfileForCalc)
    : validation.limits;
  const regularsCompleteForPerf = regularsCompleteInDraft(
    draftInstalledBuild.kind === 'package_fill' || draftInstalledBuild.kind === 'stock'
      ? packageLimits
      : validation.limits,
    draft,
  );
  const performanceRows = buildPerformanceRows({
    limits: draftInstalledBuild.kind === 'package_fill' || draftInstalledBuild.kind === 'stock'
      ? packageLimits
      : validation.limits,
    draft,
    car: statusCar,
    reference,
    estimateEnabled: estimateOn,
    modifiers: {
      evo: standardEvoModifier,
      oc: car.raw?.oc === true,
      regularsComplete: regularsCompleteForPerf,
    },
    validatedStats: validatedStatsFrom(plan),
    installedBuild: draftInstalledBuild,
    workspaceEndpointPref,
  });
  const referenceRank = useMemo(() => {
    if (!reference || !validation.ok) return null;
    return calculateReferenceRank({
      reference,
      ownedStars: stars,
      packageStars: packageStarsForRank(draftInstalledBuild),
      installed: installedFromParts(validation.parts),
      evo: standardEvoModifier,
      oc: car.raw?.oc === true,
      selectedProvider: resolveEffectiveEndpointProvider(statusCar, workspaceEndpointPref).selectedProvider,
    });
  }, [reference, validation.ok, validation.parts, stars, car.raw?.oc, draftInstalledBuild, statusCar, workspaceEndpointPref]);
  const remainingCost = useMemo(
    () => (validation.ok ? draftRemainingCost(validation.parts, reference, stars) : null),
    [validation.ok, validation.parts, reference, stars],
  );
  const calculatorSummary = useMemo(
    () => buildCalculatorSummary({referenceRank, remaining: remainingCost, overall}),
    [referenceRank, remainingCost, overall],
  );
  const calculatorRows = useMemo(
    () => assembleAttributeCalculatorRows({
      eipRows,
      performanceRows,
      referenceRank,
      parts: validation.ok ? validation.parts : null,
      reference,
      ownedStars: stars,
    }),
    [eipRows, performanceRows, referenceRank, validation.ok, validation.parts, reference, stars],
  );
  const modeDisplay = useMemo(() => {
    if (!sourceDraftChosen) {
      return Object.freeze({
        mode: null,
        label: 'Choose a source',
        stats: null,
        rank: null,
        disclosure: 'Pick Calculated, Imported, or Manual to continue.',
        editable: false,
        channel: 'unset',
      });
    }
    return performanceDisplayForMode(performanceMode, {
      car,
      catalog,
      calculatedRank: referenceRank?.status === 'calculated' ? referenceRank.predicted_rank : null,
      calculatedDisclosure: referenceRank?.disclosure,
      calculatedStats: Object.fromEntries(
        performanceRows.map((row) => [STAT_KEY_BY_ATTRIBUTE[row.attribute], row.build.value]),
      ),
    });
  }, [sourceDraftChosen, performanceMode, car, catalog, referenceRank, performanceRows]);

  const assistObserved = useMemo(() => normalizeObservedPerformance({
    rank: modeDisplay.rank,
    top_speed_mph: modeDisplay.stats?.top_speed_mph,
    acceleration: modeDisplay.stats?.acceleration,
    handling: modeDisplay.stats?.handling,
    nitro: modeDisplay.stats?.nitro,
  }), [modeDisplay]);

  function setEstimatePreference(next) {
    setEstimateOn(writeEstimatePreference(next, workspaceId, prefStorage));
  }

  function setPreferredProviderPreference(next) {
    setPreferredEvoProvider(writeEvoProviderPreference(next, workspaceId, prefStorage));
  }
  const changes = configurationChanges({car, ownedStars: stars, diff});
  const nonEpicErrors = validation.errors.filter((error) => (
    !String(error.field).endsWith('.epic') && error.field !== 'profile' && !conflictFields.has(error.field)
  ));
  const hasConflicts = conflicts.length > 0 || profileConflict != null;
  const goldMax = goldMaxStatus(draftParts, reference);
  const gatedA9 = a9OnlyGateForCar(carId, evoDraft);
  const confirmA9OnlyVisible = !!gatedA9
    && gatedA9.a9_catalog_retained === true
    && evoVehicleRow?.bundles?.a9garage != null;
  const activeEvoMode = evoDraft?.active_mode === 'evo';
  const starsAtMax = Number.isInteger(stars)
    && Number.isInteger(maxStars)
    && stars === maxStars;
  const explicitGoldMaxRecorded = hasExplicitStandardGoldMax(evoDraft);
  const explicitGoldMax = explicitStandardGoldMaxApplies(evoDraft, draftParts, reference);
  const goldMaxSurface = evoEditorGoldMaxSurface({
    draft: evoDraft,
    pendingActualConfirm: pendingActualEvo,
    goldMaxOk: goldMax.ok === true,
    explicitGoldMax,
    starsAtMax,
  });
  const directEvoTuning = goldMaxSurface.directTuning;
  const selectedProvider = evoDraft?.reference_selection?.provider ?? null;
  const selectedBundle = selectedProvider
    ? (evoVehicleRow?.bundles?.[selectedProvider] ?? null)
    : null;
  const evoEvaluation = useMemo(() => {
    if (!showEvoUi || !activeEvoMode || !selectedBundle) return null;
    return evaluateProductionEvo({
      referenceBundle: selectedBundle,
      referenceSelection: evoDraft.reference_selection,
      standardParts: draftParts,
      expectedGoldMaxParts: goldMax.expected,
      equipped: equippedForEvaluator(evoDraft),
      options: {
        a9OnlyPolicyAllowed: !isA9OnlySelectionGated(carId, evoDraft),
        eligibility: evoDraft?.eligibility ?? null,
      },
    });
  }, [showEvoUi, activeEvoMode, selectedBundle, evoDraft, draftParts, goldMax.expected, reference]);
  // Editor-only preview through the same resolver production path (gated allow flag).
  const evoSavedPreview = useMemo(() => {
    if (!showEvoUi || !activeEvoMode) return null;
    return resolveSavedBuild(
      {...draftCar, parts: draftParts, evo_configuration: evoDraft},
      catalog,
      {
        estimateEnabled: estimateOn,
        allowEvoProduction: true,
        evoReferenceBundle: selectedBundle,
        expectedGoldMaxParts: goldMax.expected,
        workspaceEndpointPref,
      },
    );
  }, [showEvoUi, activeEvoMode, draftCar, draftParts, evoDraft, catalog, estimateOn, selectedBundle, goldMax.expected, reference, workspaceEndpointPref]);
  const evoPanelEvaluation = useMemo(() => evoEvaluation || (evoSavedPreview?.evo?.available === false
    ? {
      available: false,
      reason: evoSavedPreview.evo?.reason || evoSavedPreview.unsupportedReasons?.[0],
      baseline: evoSavedPreview.evo?.baseline,
    }
    : evoSavedPreview?.evo), [evoEvaluation, evoSavedPreview]);
  const evoReadiness = useMemo(() => {
    if (!showEvoUi || !activeEvoMode) return null;
    return evoEditorReadiness({
      performanceSource: performanceMode,
      goldMaxOk: goldMax.ok === true,
      draft: evoDraft,
      bundle: selectedBundle,
      evaluation: evoPanelEvaluation,
    });
  }, [showEvoUi, activeEvoMode, performanceMode, goldMax.ok, evoDraft, selectedBundle, evoPanelEvaluation]);
  // Save confirmation must never present the Standard calculated rank as the tuned rank.
  const evoSaveSummary = useMemo(() => {
    if (!showEvoUi || !activeEvoMode) return null;
    const evaluation = evoPanelEvaluation;
    if (evaluation?.available === true && goldMax.ok === true && Number.isFinite(evaluation.tuned?.rank)) {
      return {
        available: true,
        rank: evaluation.tuned.rank,
        baselineRank: Number.isFinite(evaluation.baseline?.rank) ? evaluation.baseline.rank : null,
        reason: null,
      };
    }
    return {
      available: false,
      rank: null,
      baselineRank: null,
      reason: evaluation?.reason
        || (goldMax.ok !== true ? 'standard_parts_not_gold_max' : null)
        || (selectedBundle ? 'evo_configuration_incomplete' : 'evo_reference_missing'),
    };
  }, [showEvoUi, activeEvoMode, evoPanelEvaluation, goldMax.ok, selectedBundle]);

  const assistContextKey = useMemo(() => JSON.stringify({
    mode: performanceMode,
    provider: evoDraft?.reference_selection?.provider ?? null,
    release: evoDraft?.reference_selection?.release_id ?? null,
    version: evoDraft?.reference_selection?.version ?? null,
    goldOk: goldMax.ok === true,
    observed: assistObserved,
  }), [
    performanceMode,
    evoDraft?.reference_selection?.provider,
    evoDraft?.reference_selection?.release_id,
    evoDraft?.reference_selection?.version,
    goldMax.ok,
    assistObserved,
  ]);

  const evoInventoryRows = useMemo(
    () => (showEvoUi && directEvoTuning ? unequippedOwnedInventory(evoDraft, selectedBundle) : []),
    [showEvoUi, directEvoTuning, evoDraft, selectedBundle],
  );

  const actualEvoStarConflict = useMemo(() => {
    if (!Number.isInteger(maxStars)) {
      return 'Maximum stars are not recorded for this vehicle. Record owned max stars before confirming EVO Tuned.';
    }
    if (!Number.isInteger(stars) || stars !== maxStars) {
      return `EVO requires the complete compatible gold-max package at ${maxStars}★. Owned stars are ${stars ?? 'unknown'}. Resolve star ownership before applying.`;
    }
    return null;
  }, [stars, maxStars]);

  // Derived stale flag — no mount effect (editor open stays a no-op).
  if (assistPrevContextKey.current !== assistContextKey) {
    assistPrevContextKey.current = assistContextKey;
    if (assistSearching || assistResults) assistSearchGen.current += 1;
  }
  const assistResultsStale = Boolean(
    assistResults
    && assistSearchFingerprint.current
    && assistSearchFingerprint.current !== assistContextKey,
  );

  function invalidateAssistSearch() {
    assistSearchGen.current += 1;
    setAssistSearching(false);
  }

  // Draft-only provider resolve during render (mount effects forbidden here): saved selection wins;
  // else single provider / workspace preference. Updates baseline too so Cancel/Save stay honest.
  if (showEvoUi && !autoProviderApplied.current) {
    if (evoDraft?.reference_selection?.provider) {
      autoProviderApplied.current = true;
    } else if (evoVehicleRow?.bundles) {
      const resolved = resolveEvoProviderForDraft({
        savedProvider: car?.evo_configuration?.reference_selection?.provider ?? null,
        bundles: evoVehicleRow.bundles,
        preferredProvider: preferredEvoProvider,
        carId,
        eligibility: evoDraft?.eligibility ?? car?.evo_configuration?.eligibility ?? null,
      });
      if (!resolved.provider) {
        if (resolved.reason === 'explicit_selection_required' || resolved.reason === 'no_compatible_provider') {
          autoProviderApplied.current = true;
        }
      } else {
        const result = selectEvoProvider(evoDraft, {
          carId,
          provider: resolved.provider,
          bundles: evoVehicleRow.bundles,
          compatibility: evoVehicleRow.compatibility,
        });
        autoProviderApplied.current = true;
        if (result.ok) {
          setEvoDraft(result.draft);
          setInitialEvo(result.draft);
        }
      }
    }
  }

  function edited() {
    setMessage('');
    setConfirming(false);
    // Draft changed after a failed durable write — do not replay the stale snapshot.
    durablePendingState.current = null;
    setDurableNeedsAck(false);
  }

  function updateEvo(next) {
    setEvoDraft(next);
    edited();
  }

  function confirmA9GarageOnlyEligibility() {
    const result = confirmA9OnlyEligibilityAndResolve(evoDraft, {
      carId,
      bundles: evoVehicleRow?.bundles,
      compatibility: evoVehicleRow?.compatibility,
      preferredProvider: preferredEvoProvider,
      savedProvider: evoDraft?.reference_selection?.provider
        ?? car?.evo_configuration?.reference_selection?.provider
        ?? null,
    });
    if (!result.ok) {
      setMessage(result.reason || 'Could not confirm A9Garage-only eligibility.');
      return;
    }
    invalidateAssistSearch();
    updateEvo(result.draft);
    setMessage('Actual EVO eligibility confirmed for this vehicle (A9Garage-only).', 'success');
  }

  function applyActualEvoTunedConfirm() {
    const result = confirmActualEvoTuned({
      evoDraft,
      car: draftCar,
      reference,
      ownedStars: stars,
      maxStars,
    });
    if (!result.ok) {
      setMessage(result.detail || result.reason || 'Could not confirm actual EVO Tuned.');
      return;
    }
    if (result.partsDraft) updateDraft(result.partsDraft);
    updateEvo(result.evoDraft);
    setPendingActualEvo(false);
    setMessage(result.note || 'Actual EVO Tuned confirmed.', 'success');
  }

  function updateDraft(next) {
    setDraft(next);
    // Parts edits that contradict an explicit package confirmation clear it in
    // the same draft mutation. Opening the editor must not run effects.
    if (explicitGoldMaxRecorded) {
      const nextParts = draftPartsFromValues(next);
      if (!explicitStandardGoldMaxApplies(evoDraft, nextParts, reference)) {
        setEvoDraft((current) => (
          hasExplicitStandardGoldMax(current) ? clearExplicitStandardGoldMax(current) : current
        ));
      }
    }
    edited();
  }

  function changeStars(next) {
    setStars(next);
    edited();
  }

  function fitToStars() {
    const limits = limitsAtStar(reference, stars);
    let next = draft;
    for (const {attribute, kind} of conflicts) next = setDraftValue(next, attribute, kind, String(limits[attribute][kind]));
    if (profileConflict != null) next = {...next, profile: stars};
    updateDraft(next);
  }

  function selectInstalledPackage(value) {
    if (value === 'custom') {
      setPackageFillPending(null);
      setPackageIntent('custom');
      // Do not null draft.profile — validateDraft requires an integer. Custom is UI intent;
      // parts edits (or leaving a non-matching package) keep resolution as custom.
      setPackageCustomOverride(true);
      return;
    }
    if (value === 'maxed_no_eip' || value === 'maxed_custom_eip') {
      setPackageFillPending(null);
      setPackageCustomOverride(false);
      setPackageIntent(value);
      const result = applyUpgradeStatus(value, {car: statusCar, reference, draft: {parts: draftParts}});
      if (result.ok) updateDraft(draftFromParts(result.draft.parts, result.draft.profile));
      else setMessage(result.reason);
      return;
    }
    const profile = Number(value);
    if (!Number.isInteger(profile) || profile < 0) return;
    if (profile > (stars ?? 0)) {
      setMessage(`Owned stars (${stars ?? '—'}★) must cover the ${profile}★ package before selecting it.`);
      return;
    }
    setPackageCustomOverride(false);
    setPackageIntent(null);
    setPackageFillPending(profile);
  }

  function confirmPackageFill() {
    const profile = packageFillPending;
    setPackageFillPending(null);
    if (!Number.isInteger(profile) || profile < 0) return;
    setPackageCustomOverride(false);
    setPackageIntent(null);
    if (profile === 0) {
      const stockParts = {
        top_speed: {stage: 0, common: 0, rare: 0, epic: 0},
        acceleration: {stage: 0, common: 0, rare: 0, epic: 0},
        handling: {stage: 0, common: 0, rare: 0, epic: 0},
        nitro: {stage: 0, common: 0, rare: 0, epic: 0},
      };
      const next = draftFromParts(stockParts, 0);
      if (JSON.stringify(next) === JSON.stringify(draft)) return;
      updateDraft(next);
      return;
    }
    // Complete N★ package from the merged schedule, or from a published star profile /
    // agreeing provider schedules when upgrade costs conflict. Does not invent counts.
    const filled = compatiblePackageParts(reference, profile, 'all_installed');
    if (!filled?.parts) {
      setMessage(`Compatible ${profile}★ package counts are unavailable in reference.`);
      return;
    }
    const next = draftFromParts(filled.parts, profile);
    if (JSON.stringify(next) === JSON.stringify(draft)) return;
    updateDraft(next);
  }

  function cancelPackageFill() {
    setPackageFillPending(null);
  }

  function setEpicCount(attribute, value) {
    updateDraft(setDraftValue(draft, attribute, 'epic', String(value)));
  }

  function changeProfile(value) {
    const next = retargetDraftProfile({...draft, parts: null}, value, reference);
    updateDraft({profile: next.profile, values: next.values});
  }

  function cancel() {
    dialogRef.current?.close();
    onClose?.();
  }

  function leave(callback) {
    cancel();
    callback?.(car);
  }

  function requestSave(intent = 'working') {
    setMessage('');
    if (intent === 'durable' && typeof onPersistDurable !== 'function') {
      setMessage('Durable PostgreSQL save is unavailable in this session.');
      return;
    }
    if (!sourceDraftChosen) {
      setMessage('Choose how performance should be shown before saving.');
      return;
    }
    if (hasConflicts) {
      setMessage(`Resolve the ${stars ?? '?'}★ conflicts before saving — nothing was removed.`);
      return;
    }
    if (!validation.ok) {
      setMessage('Fix the highlighted fields before saving.');
      return;
    }
    const manualDirty = performanceMode === 'manual' && manualEdited;
    const localDirty = changes.changed || obsEdited || manualDirty || sourceSelectionChanged || evoChanged
      || endpointProvider !== savedEndpointProvider;
    // After a failed durable write, working copy already matches the draft — still allow retry.
    if (!localDirty && !(intent === 'durable' && durableNeedsAck)) {
      setMessage('Nothing changed — no configuration was saved.');
      return;
    }
    if (performanceMode === 'manual' && !parsedManual.ok) {
      setMessage('Fix the manual performance fields before saving.');
      return;
    }
    setPersistIntent(intent === 'durable' ? 'durable' : 'working');
    setRecordObs(false);
    setConfirming(true);
  }

  async function save() {
    if (durableInFlight.current || durableBusy) return;
    try {
      if (!sourceDraftChosen) {
        setMessage('Choose how performance should be shown before saving.');
        return;
      }
      let nextState = durableNeedsAck ? durablePendingState.current : null;
      if (!nextState) {
        const partsDraft = {
          parts: validation.parts,
          profile: validation.profile,
          ...(Number.isInteger(stars) ? {ownedStars: stars} : {}),
          // Only attach when the EVO draft actually changed — never invent a blank
          // evo_configuration on source-only / observation-only saves.
          ...(showEvoUi && evoChanged ? {evo_configuration: evoDraft} : {}),
        };
        // Ordinary Calculated/Manual save never attests observations (Advanced only).
        const attest = step === 'advanced' && recordObs === true;
        const observationDraft = {...obs, ...parsedObs.values, freshnessConfirmed: attest};
        const written = confirmCustomBuildWithPerformance({
          state,
          carId,
          partsDraft,
          observationDraft,
          performanceMode,
          manualValues: parsedManual,
          recordInGameConfirmation: attest,
          persistPerformanceSource: true,
          // Source-only Manual saves must not restamp manual_performance revision for Auto.
          writeManualPerformanceIfUnchanged: manualEdited || changes.changed || attest,
        });
        // Source-only preference saves must not invent a fresh Collection candidate.
        let result = writeCandidateAfterSave(written, carId, {
          catalog,
          writeCandidate: writeCandidate && (changes.changed || attest),
        });
        if (endpointProvider !== savedEndpointProvider) {
          result = {...result, state: writeCompatibleEndpointProvider(result.state, carId, endpointProvider)};
        }
        const committed = onCommit(result.state);
        if (!committed) {
          setMessage('Working garage apply failed — browser cache refused the write.');
          return;
        }
        nextState = result.state;
      }
      if (persistIntent !== 'durable') {
        setConfirming(false);
        durablePendingState.current = null;
        setDurableNeedsAck(false);
        onClose?.();
        return;
      }
      // Working copy is applied; dirty must stay until PostgreSQL acknowledges.
      durableInFlight.current = true;
      setDurableBusy(true);
      durablePendingState.current = nextState;
      setDurableNeedsAck(true);
      setMessage('Saving to PostgreSQL…', 'info');
      try {
        const persisted = await onPersistDurable(nextState);
        if (!persisted?.ok) {
          // Stay on confirm so Confirm apply retries without a second WC commit.
          setMessage(
            persisted?.error
              || 'PostgreSQL save failed. Working garage kept your edits — retry Confirm apply or use Settings.',
          );
          return;
        }
        durablePendingState.current = null;
        setDurableNeedsAck(false);
        setConfirming(false);
        setMessage(
          `Saved to PostgreSQL (revision ${persisted.revision ?? 'ok'}).`,
          'success',
        );
        onClose?.();
      } finally {
        durableInFlight.current = false;
        setDurableBusy(false);
      }
    } catch (error) {
      durableInFlight.current = false;
      setDurableBusy(false);
      setMessage(error.message);
    }
  }

  const nextRevision = (car.revision ?? 0) + 1;
  const buildTab = step === 'edit' || step === 'advanced';
  const freshness = markFreshnessRequired(obs, validation.ok
    ? {parts: validation.parts, profile: validation.profile, ownedStars: stars}
    : undefined);
  const staleSavedObservation = changes.changed && !!car.current;
  const importedConfig = performanceMode === 'imported'
    ? importedConfigurationSummary(car, catalog)
    : null;
  const importedEvo = performanceMode === 'imported' && car.raw?.evo === true
    ? describeImportedEvoContext(car, catalog)
    : null;
  const importedChannel = performanceMode === 'imported'
    ? readImportedPerformance(car, {catalog})
    : null;

  const performanceSourcePanel = (
    <PerformanceSourceSection
      mode={performanceMode}
      needsChooser={needsSourceChooser}
      onChange={(value) => {
        invalidateAssistSearch();
        // Changing the source never mutates installed configuration.
        setPerformanceMode(normalizePerformanceMode(value));
        setMessage('');
      }}
      importedSummary={modeDisplay.disclosure}
      manualEditor={(
        <div className="cb-manual-grid" role="group" aria-label="Manual performance">
          {['rank', 'top_speed_mph', 'acceleration', 'handling', 'nitro'].map((key) => (
            <label key={key} className="cb-field">
              <span className="cb-field-label">{key === 'top_speed_mph' ? 'Top speed (mph)' : key}</span>
              <input
                aria-label={`Manual ${key}`}
                aria-invalid={parsedManual.errors[key] ? true : undefined}
                inputMode={key === 'rank' ? 'numeric' : 'decimal'}
                placeholder="unknown"
                value={manualText[key]}
                onChange={(event) => {
                  setManualText((current) => ({...current, [key]: event.target.value}));
                  edited();
                }}
              />
              {parsedManual.errors[key] ? <small role="alert" className="config-error">{parsedManual.errors[key]}</small> : null}
            </label>
          ))}
          <p className="muted">Blank stays unknown (not zero). Saving stores the numbers you type — no in-game check required.</p>
        </div>
      )}
    />
  );

  const lockedNext = flow.steps.filter((entry) => !entry.unlocked);
  const showStars = flow.unlocked.stars;
  const showPackage = flow.unlocked.package;
  const showComponents = flow.unlocked.components;
  const showPreview = flow.unlocked.preview;
  const showCost = flow.unlocked.cost;

  const buildPanel = (
    <div className="cb-primary">
      {performanceSourcePanel}
      {!sourceDraftChosen ? (
        <EditorNextSteps
          steps={lockedNext}
          reason="Choose a performance source to continue. Owned stars and the installed package unlock next."
        />
      ) : null}
      {showEvoUi ? (
        <ActiveConfigurationSection
          mode={evoDraft?.active_mode === 'evo' ? 'evo' : 'standard'}
          pendingActualConfirm={pendingActualEvo}
          onChange={(value) => {
            if (value === 'standard') {
              setPendingActualEvo(false);
              updateEvo(setEvoActiveMode(evoDraft, 'standard'));
              return;
            }
            // Re-enter without another gold-max prompt when unlock and package identity
            // (or matching detailed counts) are already recorded.
            if (
              evoDraft?.unlock === 'unlocked'
              && starsAtMax
              && (goldMax.ok === true || explicitGoldMax)
            ) {
              setPendingActualEvo(false);
              updateEvo(setEvoActiveMode(evoDraft, 'evo'));
              return;
            }
            setPendingActualEvo(true);
          }}
          catalogCapable={catalogCapableNow}
          historicalRawEvo={car.raw?.evo === true || evoDraft?.historical_raw_evo === true}
          unlock={evoDraft?.unlock}
          goldMaxOk={goldMax.ok === true}
          incomplete={activeEvoMode && evoIncomplete(evoDraft)}
          gatedA9Only={!!gatedA9}
          skipGoldMaxPrompt={directEvoTuning}
        />
      ) : null}
      {showEvoUi ? (
        <EvoActualTunedConfirmSection
          visible={goldMaxSurface.showGoldMaxConfirm}
          previewChanges={previewGoldMaxPartChanges(draftParts, goldMax.expected)}
          applyBlockedReason={!goldMax.expected ? 'Catalog gold-max package unavailable for this vehicle.' : null}
          starConflict={actualEvoStarConflict}
          onConfirm={applyActualEvoTunedConfirm}
          onCancel={() => setPendingActualEvo(false)}
        />
      ) : null}
      {!directEvoTuning && showStars ? (
        <OwnedStarsSection
          stars={stars}
          savedStars={savedStars}
          maxStars={maxStars}
          locked={car.raw.locked === true}
          conflicts={conflicts}
          profileConflict={profileConflict}
          onChange={changeStars}
          onFit={fitToStars}
        />
      ) : null}
      {!directEvoTuning && showPackage ? (
        <InstalledPackageSection
          options={packageOptions}
          packageChoice={packageChoice}
          packageLabel={packageLabel}
          onSelect={selectInstalledPackage}
          fillPending={packageFillPending}
          onConfirmFill={confirmPackageFill}
          onCancelFill={cancelPackageFill}
          onOpenAdvanced={() => setStep('advanced')}
        />
      ) : null}
      {sourceDraftChosen && !packageChosen && !directEvoTuning ? (
        <EditorNextSteps
          steps={lockedNext.filter((entry) => entry.step !== 'package')}
          reason="Choose an installed package to unlock components, preview, and remaining cost."
        />
      ) : null}
      {showEvoUi && goldMaxSurface.showGoldMaxReconciliation ? (
        <EvoGoldMaxReconciliationSection
          visible
          reference={reference}
          parts={draftParts}
          unlock={evoDraft?.unlock ?? 'unknown'}
          previewChanges={previewGoldMaxPartChanges(draftParts, goldMax.expected)}
          applyBlockedReason={
            actualEvoStarConflict
              || (!goldMax.expected ? 'Catalog gold-max package unavailable for this vehicle.' : null)
          }
          onConfirmGoldMaxAndUnlock={applyActualEvoTunedConfirm}
        />
      ) : null}
      {showEvoUi ? (
        <EvoGoldMaxCompleteSummary
          visible={directEvoTuning && (goldMax.ok === true || explicitGoldMax)}
          countsRecorded={goldMax.ok === true}
          ownedStars={stars}
          maxStars={maxStars}
          unlock={evoDraft?.unlock}
        />
      ) : null}
      {nonEpicErrors.length && !directEvoTuning && showComponents ? (
        <p role="alert" className="config-error">
          Fix in Advanced configuration: {nonEpicErrors.map((error) => error.message).join('; ')}
        </p>
      ) : null}
      {!directEvoTuning && showPreview && performanceMode === 'calculated' && !activeEvoMode ? (
        <>
          <BuildSummarySection
            summary={calculatorSummary}
            estimateOn={estimateOn}
            onEstimateToggle={setEstimatePreference}
            onEndpointProvider={setEndpointProvider}
            storedEndpointProvider={endpointProvider}
            endpointEffectiveReason={
              resolveEffectiveEndpointProvider(statusCar, workspaceEndpointPref).reason
            }
          />
          {showComponents ? (
            <AttributeCalculatorSection
              rows={calculatorRows}
              partErrors={errors}
              onSetCount={setEpicCount}
              ownedStars={stars}
              overall={overall}
              endpointsOnly={!estimateOn}
            />
          ) : null}
        </>
      ) : null}
      {!directEvoTuning && showComponents && !(performanceMode === 'calculated' && !activeEvoMode) ? (
        <EipSection
          rows={eipRows}
          overall={overall}
          partErrors={errors}
          onSetCount={setEpicCount}
          ownedStars={stars}
        />
      ) : null}
      {showEvoUi && activeEvoMode ? (
        <>
          {!directEvoTuning ? (
            <EvoReadinessSection
              readiness={evoReadiness}
              onJump={(id) => {
                const map = {
                  performance_source: '.cb-performance-source, [aria-label="Performance source"]',
                  gold_max: '[aria-label="Gold-max reconciliation"], [aria-label="Confirm actual EVO Tuned"], [aria-label="Upgrade status"]',
                  reference: '[aria-label="EVO reference selection"]',
                  components: '[aria-label="EVO components"]',
                };
                const node = document.querySelector(map[id] || '');
                node?.scrollIntoView?.({behavior: 'smooth', block: 'start'});
              }}
            />
          ) : null}
          <EvoReferenceSelectionSection
            selection={evoDraft?.reference_selection}
            bundles={evoVehicleRow?.bundles}
            compatibility={evoVehicleRow?.compatibility}
            gatedPolicy={gatedA9}
            disabled={!!gatedA9}
            confirmA9OnlyVisible={confirmA9OnlyVisible}
            onConfirmA9OnlyEligibility={confirmA9GarageOnlyEligibility}
            preferredProvider={preferredEvoProvider}
            onPreferredProviderChange={setPreferredProviderPreference}
            onSelectProvider={(provider) => {
              const result = selectEvoProvider(evoDraft, {
                carId,
                provider,
                bundles: evoVehicleRow?.bundles,
                compatibility: evoVehicleRow?.compatibility,
              });
              if (!result.ok) {
                setMessage(result.note || `Provider selection blocked: ${result.reason}`);
                return;
              }
              invalidateAssistSearch();
              updateEvo(result.draft);
            }}
          />
          <EvoComponentEditorSection
            bundle={selectedBundle}
            equipped={evoDraft?.equipped}
            ownership={evoDraft?.ownership}
            actualConfiguration={directEvoTuning}
            disabled={!selectedBundle || !!gatedA9}
            onEquip={(category, componentId) => {
              // Ownership auto-mark only for explicitly confirmed actual EVO configuration.
              updateEvo(
                directEvoTuning
                  ? equipEvoComponentActual(evoDraft, category, componentId, {bundle: selectedBundle})
                  : equipEvoComponent(evoDraft, category, componentId),
              );
            }}
            onOwnership={(category, componentId, stateValue) => {
              if (
                activeEvoMode
                && evoDraft?.equipped?.[category] === componentId
                && stateValue === 'unowned'
              ) {
                setMessage('Equipped non-stock components must remain owned.');
                return;
              }
              updateEvo(setEvoOwnership(evoDraft, category, componentId, stateValue));
            }}
            onSetAllStock={() => {
              const result = setAllEvoComponentsToStock(evoDraft, selectedBundle);
              if (!result.ok) {
                setMessage(result.reason || 'Could not apply stock preset.');
                return;
              }
              updateEvo(result.draft);
              setMessage(result.note || 'All EVO components set to stock.', 'info');
            }}
          />
          <EvoPerformanceComparisonSection
            evaluation={evoPanelEvaluation}
            goldMaxOk={goldMax.ok === true}
          />
          <EvoUnequippedInventorySection
            rows={evoInventoryRows}
            disabled={!!gatedA9}
            onClearOwnership={(category, componentId) => {
              updateEvo(setEvoOwnership(evoDraft, category, componentId, 'unowned'));
            }}
          />
          <EvoAssistedReconstructionSection
            visible={performanceMode === 'manual' || performanceMode === 'imported'}
            canSearch={goldMax.ok === true && !!(evoVehicleRow?.bundles?.asec || evoVehicleRow?.bundles?.a9garage)}
            searching={assistSearching}
            results={assistResults}
            resultsStale={assistResultsStale}
            observed={assistObserved}
            searchBlockedReason={
              goldMax.ok !== true
                ? 'Confirm compatible gold-max standard parts before reverse matching.'
                : !(evoVehicleRow?.bundles?.asec || evoVehicleRow?.bundles?.a9garage)
                  ? 'No EVO provider catalog available for this vehicle.'
                  : null
            }
            onCancelSearch={() => {
              assistSearchGen.current += 1;
              setAssistSearching(false);
              setMessage('Assisted reconstruction search cancelled.');
            }}
            onSearch={() => {
              const gen = ++assistSearchGen.current;
              const fingerprint = assistContextKey;
              setAssistSearching(true);
              setAssistResults(null);
              assistSearchFingerprint.current = fingerprint;
              // Defer so the Searching… label paints before the sync enumeration.
              window.setTimeout(() => {
                if (gen !== assistSearchGen.current) return;
                try {
                  const expected = goldMax.expected;
                  const results = reverseMatchEvoEquipmentByProvider({
                    bundles: evoVehicleRow?.bundles ?? {},
                    target: assistObserved,
                    standardParts: draftParts,
                    expectedGoldMaxParts: expected,
                    options: {
                      evaluatorOptions: {
                        a9OnlyPolicyAllowed: !isA9OnlySelectionGated(carId, evoDraft),
                        eligibility: evoDraft?.eligibility ?? null,
                      },
                    },
                    referenceSelectionByProvider: {
                      asec: evoDraft?.reference_selection?.provider === 'asec'
                        ? evoDraft.reference_selection
                        : {provider: 'asec', mode: 'asec_only', car_id: carId},
                      a9garage: evoDraft?.reference_selection?.provider === 'a9garage'
                        ? evoDraft.reference_selection
                        : {provider: 'a9garage', mode: 'a9_only', car_id: carId},
                    },
                  });
                  if (gen !== assistSearchGen.current) return;
                  setAssistResults(results);
                  setMessage('Assisted reconstruction suggestions ready — not applied. Ownership unchanged until you confirm actual installed equipment.', 'info');
                } catch (error) {
                  if (gen !== assistSearchGen.current) return;
                  setMessage(error?.message || 'Assisted reconstruction failed.');
                } finally {
                  setAssistSearching((active) => (
                    gen === assistSearchGen.current ? false : active
                  ));
                }
              }, 0);
            }}
            onAcceptCandidate={(provider, candidate) => {
              if (assistResultsStale) {
                setMessage('Suggestions are stale — search again before applying.');
                return;
              }
              const currentProvider = evoDraft?.reference_selection?.provider ?? null;
              if (currentProvider !== provider) {
                setMessage(
                  `Select the ${provider === 'a9garage' ? 'A9Garage' : 'ASEC'} reference explicitly before confirming that suggestion. Provider is not switched automatically.`,
                );
                return;
              }
              const applied = confirmActualMatchEquipment(evoDraft, candidate, {
                bundle: evoVehicleRow?.bundles?.[provider] ?? selectedBundle,
              });
              if (!applied.ok) {
                setMessage(applied.reason || 'Could not confirm actual installed equipment.');
                return;
              }
              updateEvo(applied.draft);
              setMessage(
                `${applied.note} Provider ${provider}. Performance source remains ${performanceMode}.`,
                'success',
              );
            }}
          />
        </>
      ) : null}
      {performanceMode === 'imported' || performanceMode === 'manual' ? (
        <section className="cb-performance" aria-label={`${modeDisplay.label} performance`}>
          <h3>{performanceMode === 'imported' ? 'Imported performance (historical)' : `${modeDisplay.label} performance`}</h3>
          <p className="muted">{modeDisplay.disclosure}</p>
          {(() => {
            const displayResolution = {
              source: performanceMode === 'manual' ? 'manual' : 'tracker',
              stats: {
                rank: modeDisplay.rank ?? null,
                top_speed_mph: modeDisplay.stats?.top_speed_mph ?? null,
                acceleration: modeDisplay.stats?.acceleration ?? null,
                handling: modeDisplay.stats?.handling ?? null,
                nitro: modeDisplay.stats?.nitro ?? null,
              },
              savedBuild: evoSavedPreview,
            };
            const delta = activeEvoMode
              ? resolveEvoGoldMaxDeltaPresentation({
                car: {...draftCar, parts: draftParts, evo_configuration: evoDraft},
                resolution: displayResolution,
              })
              : null;
            const byKey = delta && !delta.withheld && delta.rows
              ? Object.fromEntries(delta.rows.map((row) => [row.key, row]))
              : null;
            const cell = (key, value, format) => {
              const formatted = byKey?.[key]?.formatted || (byKey?.[key] ? formatDelta(byKey[key].delta, key) : null);
              return (
                <div data-stat={key}>
                  <dt>{key === 'top_speed_mph' ? 'Top speed' : key === 'rank' ? 'Rank' : key.charAt(0).toUpperCase() + key.slice(1)}</dt>
                  <dd>
                    {format(value)}
                    {formatted ? <small className={`vehicle-delta ${formatted.tone === 'positive' ? 'positive' : formatted.tone === 'negative' ? 'negative' : 'muted'}`} data-delta-vs="gold-max"> {formatted.text}</small> : null}
                  </dd>
                </div>
              );
            };
            return (
              <>
                <dl className="cb-ref-rank-totals">
                  {cell('rank', modeDisplay.rank, (v) => formatRank(v) ?? '—')}
                  {cell('top_speed_mph', modeDisplay.stats?.top_speed_mph, (v) => formatStat('top_speed_mph', v, {unit: true}) ?? '—')}
                  {cell('acceleration', modeDisplay.stats?.acceleration, (v) => formatStat('acceleration', v) ?? '—')}
                  {cell('handling', modeDisplay.stats?.handling, (v) => formatStat('handling', v) ?? '—')}
                  {cell('nitro', modeDisplay.stats?.nitro, (v) => formatStat('nitro', v) ?? '—')}
                </dl>
                {delta && !delta.withheld ? (
                  <p className="muted" data-evo-delta-note="gold-max">
                    Changes from original gold-max
                    {delta.componentsRecorded === false ? ' · component configuration not recorded' : ''}
                    {' · not EVO calculated'}
                  </p>
                ) : null}
                {delta?.withheld ? (
                  <p className="muted" role="status">
                    {delta.reason === 'gold_max_baseline_conflict'
                      ? 'Gold-max baselines disagree — select a compatible EVO reference before deltas can display.'
                      : 'Original gold-max reference unavailable — deltas withheld.'}
                  </p>
                ) : null}
              </>
            );
          })()}
          {performanceMode === 'imported' && importedChannel ? (
            <p className="muted" role="status">
              Source: {importedChannel.sourceLabel}
              {importedChannel.capturedAt ? ` · captured ${importedChannel.capturedAt}` : ' · capture date unknown'}
            </p>
          ) : null}
          {importedConfig ? (
            <div className="cb-import-config" role="group" aria-label="Import configuration">
              <h4>Import configuration</h4>
              <p className="muted">{importedConfig.note}</p>
              <ul className="muted">
                <li>Owned stars: {importedConfig.ownedStars ?? 'unknown'}{importedConfig.maxStars != null ? ` / ${importedConfig.maxStars}` : ''}</li>
                <li>Installed upgrades / EIPs: {importedConfig.partsStatus}</li>
                <li>EVO flag: {importedConfig.evoFlag ? 'yes' : 'no'} · EVO components: {importedConfig.evoComponentsStatus}</li>
              </ul>
              {importedEvo ? <p className="muted">{importedEvo.disclosure}</p> : null}
            </div>
          ) : null}
          {performanceMode === 'imported' && onOpenImportReview ? (
            <p className="cb-import-refresh">
              <button
                type="button"
                onClick={() => {
                  onClose?.();
                  onOpenImportReview();
                }}
              >
                Refresh / reconcile via Import &amp; Review
              </button>
              <span className="muted"> Explicit refresh only — nothing is overwritten automatically.</span>
            </p>
          ) : null}
        </section>
      ) : null}
      {!directEvoTuning && showCost ? (
        <CostPanel parts={validation.ok ? validation.parts : null} reference={reference} ownedStars={stars} />
      ) : null}
    </div>
  );

  const advancedPanel = step === 'advanced' && (
        <section className="cb-advanced" aria-label="Advanced configuration">
          <h3>Advanced configuration</h3>
          <p className="muted" title={confirmation.title}>
            Configuration evidence: {confirmation.label}.
            {changes.changed && car.configurationConfirmation?.kind
              ? ' The saved confirmation describes the previous configuration.'
              : ''}
            {' '}Ordinary Save does not attest in-game observations.
          </p>
          <ObservationsSection
            targets={targets}
            observation={{
              text: obsText,
              errors: parsedObs.errors,
              values: parsedObs.values,
              sourceLabel: obs.sourceLabel,
              onChange: (key, value) => {
                setObsText((current) => ({...current, [key]: value}));
                edited();
              },
            }}
          />
          <div className="cb-build-controls">
            <label className="cb-profile">
              Selected reference profile
              <select value={draft.profile} onChange={(event) => changeProfile(Number(event.target.value))}>
                {profileChoices.map((value) => <option key={value} value={value}>{profileText(value)}</option>)}
              </select>
            </label>
            <p className="muted">{completenessLabel(partsCompleteness(car.parts))}</p>
          </div>
          <div className="config-presets" role="group" aria-label="Advanced presets">
            {advancedPresets.map((option) => (
              <button
                key={option.kind}
                type="button"
                disabled={!option.ok}
                title={option.reason || 'Fills the draft only — nothing is saved until you save'}
                onClick={() => {
                  const result = presetDraft(option.kind, {car: draftCar, reference, profile: draft.profile});
                  if (result.ok) updateDraft(result.draft);
                  else setMessage(result.reason);
                }}
              >
                {option.label}
              </button>
            ))}
            <button type="button" onClick={() => { setStars(savedStars); updateDraft(draftFromCar(car)); }}>Revert to saved</button>
          </div>
          <div className="compare-scroll"><table className="config-parts">
            <thead>
              <tr><th>Attribute</th>{PART_KINDS.map((kind) => <th key={kind}>{kind}</th>)}</tr>
            </thead>
            <tbody>
              {PART_ATTRIBUTES.map((attribute) => (
                <tr key={attribute}>
                  <th scope="row">{ATTRIBUTE_LABELS[attribute]}</th>
                  {PART_KINDS.map((kind) => {
                    const limit = validation.limits[attribute][kind];
                    const field = `${attribute}.${kind}`;
                    const label = `${ATTRIBUTE_LABELS[attribute]} ${kind}`;
                    if (limit === 0) {
                      return <td key={kind}><span className="config-na" title="Catalog defines 0 slots at owned stars">N/A</span></td>;
                    }
                    return (
                      <td key={kind}>
                        <input
                          aria-label={label}
                          aria-invalid={errors[field] ? true : undefined}
                          inputMode="numeric"
                          placeholder="unknown"
                          value={draft.values[attribute][kind]}
                          onChange={(event) => updateDraft(setDraftValue(draft, attribute, kind, event.target.value))}
                        />
                        <small>{limit == null ? 'limit ?' : `/ ${limit}`}</small>
                        {errors[field] ? <small role="alert" className="config-error">{errors[field]}</small> : null}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table></div>
          <p className="muted">Blank = unknown. 0 = none installed. Limits are catalog slots at the draft owned stars.</p>
          <label className="config-write cb-candidate-choice">
            <input
              type="checkbox"
              checked={writeCandidate}
              disabled={!plan?.writable}
              onChange={(event) => setWriteChoice(event.target.checked)}
            />
            <span>
              Also write a fresh candidate when saving
              {plan?.writable
                ? (plan.outcome === 'estimate' ? ' (unverified reference-profile estimate)' : ' (unverified)')
                : ' (not available for this draft)'}
            </span>
          </label>
          <section className="config-preview" aria-label="Calculated candidate (supported only)">
            <h4>Calculated (supported only)</h4>
            {plan ? (
              <>
                <div className="vehicle-card-meta">
                  <span className="vehicle-source" data-evidence={plan.outcome}>{plan.label}</span>
                  <span className="vehicle-source-note">Unverified</span>
                </div>
                <p className="muted config-plan-note">{planNote(plan)}</p>
                <StatDisplay
                  resolution={{stats: plan.stats, manualRank: car.raw.manualRank ?? null}}
                  showProgress={false}
                />
              </>
            ) : <p className="muted">Fix the highlighted fields to preview.</p>}
          </section>
          <h4>Source comparisons</h4>
          <div className="compare-scroll">
            <table className="config-compare">
              <thead>
                <tr><th>Stat</th>{columns.map((column) => <th key={column.key} title={column.note}>{column.label}<small>{column.note}</small></th>)}</tr>
              </thead>
              <tbody>
                {statRows({stats: null}).map((row) => (
                  <tr key={row.key}>
                    <th scope="row">{row.label}</th>
                    {columns.map((column) => (
                      <td key={column.key}>{statRows({stats: column.stats}).find((item) => item.key === row.key).display}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {changes.changed ? (
            <details className="config-review">
              <summary>Review pending changes</summary>
              <div className="compare-scroll"><table className="config-diff">
                <thead><tr><th>Field</th><th>Saved</th><th>Draft</th></tr></thead>
                <tbody>
                  {changes.stars.changed ? (
                    <tr>
                      <th scope="row">Owned stars</th>
                      <td>{changes.stars.before ?? 'unknown'}★</td>
                      <td>{changes.stars.after ?? 'unknown'}★</td>
                    </tr>
                  ) : null}
                  {diff?.profile.changed ? (
                    <tr>
                      <th scope="row">Selected reference profile</th>
                      <td>{diff.profile.before == null ? 'unknown' : profileText(diff.profile.before)}</td>
                      <td>{profileText(draft.profile)}</td>
                    </tr>
                  ) : null}
                  {(diff?.changedRows ?? []).map((row) => (
                    <tr key={`${row.attribute}.${row.kind}`} data-change={row.change}>
                      <th scope="row">{ATTRIBUTE_LABELS[row.attribute]} {row.kind}</th>
                      <td>{partText(row.before, null)}</td>
                      <td>{partText(row.after, validation.limits[row.attribute][row.kind])}{validation.limits[row.attribute][row.kind] === 0 ? ' (0 recorded)' : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
              <p className="muted">
                “unknown” means not recorded; 0 means none installed. Saving records revision {car.revision} → {nextRevision}
                {workspaceId ? <> in workspace <code>{workspaceId}</code></> : null}.
                Nothing is marked verified and manual rank is kept.
                {isPersonalWorkspaceId(workspaceId) ? ' This is your personal garage.' : ''}
              </p>
            </details>
          ) : null}
          <div className="config-advanced">
            {onManualStats ? <button type="button" onClick={() => leave(onManualStats)}>Manual stats…</button> : null}
            {onAdvancedParts ? <button type="button" onClick={() => leave(onAdvancedParts)}>Parts tab…</button> : null}
          </div>
        </section>
  );

  return createPortal(
    <dialog ref={attach} className="modal config-editor custom-build" aria-labelledby="config-editor-title" onClose={() => onClose?.()}>
      <div className="cb-editor-body" role="region" aria-label="Vehicle editor content" tabIndex={0}>
        <div className="refresh-dialog-head">
          <div>
            <small>{EDITOR_TABS[step].toUpperCase()}</small>
            <h2 id="config-editor-title">{car.raw.car}</h2>
            <p className="muted cb-subtitle">
              Custom Build · {car.raw.star ?? '?'}★ / {maxStars ?? '?'}★ · Class {displayClass}
            </p>
          </div>
          <button type="button" onClick={cancel}>Close</button>
        </div>
        <div className="tabs" role="group" aria-label="Vehicle editor">
          {Object.entries(EDITOR_TABS).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={step === id} onClick={() => setStep(id)}>{label}</button>
          ))}
        </div>
        <div hidden={step !== 'inventory'}>
          <BlueprintInventoryEditor cars={[car]} state={state} catalog={catalog} onCommit={onCommit} />
        </div>
        <div hidden={step !== 'artwork'}>
          <ArtworkEditorPanel
            carId={carId}
            carName={car.raw.car}
            apiBase={artworkApi}
            mode={artworkMode}
            csrfToken={artworkCsrf}
            registry={artworkRegistry}
            onChanged={onArtworkChange}
          />
        </div>
        {buildTab && errors.profile && profileConflict == null ? <p role="alert" className="config-error">{errors.profile}</p> : null}
        <div hidden={step !== 'edit'}>{buildPanel}</div>
        {advancedPanel}
      </div>
      {buildTab && <footer className="config-actions">
        {footerMessage ? (
          <p
            role={footerMessage.tone === 'error' ? 'alert' : 'status'}
            className={
              footerMessage.tone === 'error'
                ? 'config-error'
                : footerMessage.tone === 'success'
                  ? 'config-ok'
                  : 'muted'
            }
            data-footer-tone={footerMessage.tone}
          >
            {footerMessage.text}
          </p>
        ) : null}
        {confirming ? (
          <SaveConfirmation
            changes={changes}
            limits={validation.limits}
            observation={{
              ok: parsedObs.ok,
              hasValue: parsedObs.hasValue,
              values: parsedObs.values,
              edited: obsEdited,
              freshnessRequired: freshness.freshnessRequired,
            }}
            record={recordObs}
            onRecord={setRecordObs}
            staleSavedObservation={staleSavedObservation}
            manualChanged={performanceMode === 'manual' && manualEdited}
            performanceSourceChanged={sourceSelectionChanged}
            evoConfigurationChanged={evoChanged}
            performanceMode={sourceDraftChosen ? normalizePerformanceMode(performanceMode) : 'calculated'}
            calculatorSummary={calculatorSummary}
            remaining={remainingCost}
            allowObservationAttestation={step === 'advanced'}
            evoTuned={evoSaveSummary}
            persistIntent={persistIntent}
            workspaceDirty={workspaceDirty}
            durableBusy={durableBusy}
            durableNeedsAck={durableNeedsAck}
            onBack={() => { if (!durableBusy) setConfirming(false); }}
            onConfirm={save}
          />
        ) : null}
        <div className="cb-save-buttons">
          <button type="button" onClick={cancel} disabled={durableBusy}>Cancel</button>
          {confirming ? null : (
            <>
              <button
                type="button"
                className={typeof onPersistDurable === 'function' ? undefined : 'primary'}
                onClick={() => requestSave('working')}
              >
                Apply to working garage
              </button>
              {typeof onPersistDurable === 'function' ? (
                <button type="button" className="primary" onClick={() => requestSave('durable')}>
                  Save changes
                </button>
              ) : null}
            </>
          )}
        </div>
      </footer>}
    </dialog>,
    document.body,
  );
}
