/**
 * Custom Build editor flow (post-#85 Slice 4).
 *
 * Primary order: performance source → owned stars → installed package →
 * optional component customization → performance preview → remaining cost → save.
 * A new/unset configuration unlocks those steps in order. A saved performance
 * source is restored as-is and is never asked for again.
 *
 * The installed package control merges the former "Installed upgrade package"
 * and "Upgrade status" rows: Stock, legal N★ packages up to owned stars,
 * complete regulars without EIPs, complete regulars with custom EIPs, and
 * Custom (arbitrary counts edited under Advanced).
 */
import {regularsMatchPackage} from './installed-build.js';

export const EDITOR_FLOW_STEPS = Object.freeze(['source', 'stars', 'package', 'components', 'preview', 'cost']);

export const PACKAGE_INTENTS = Object.freeze(['maxed_no_eip', 'maxed_custom_eip', 'custom']);

const PART_METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];

export function editorFlowStepLabel(step) {
  switch (step) {
    case 'source':
      return 'Performance source';
    case 'stars':
      return 'Owned stars';
    case 'package':
      return 'Installed package';
    case 'components':
      return 'Components';
    case 'preview':
      return 'Performance preview';
    case 'cost':
      return 'Remaining cost';
    default: {
      const unknown = /** @type {never} */ (step);
      throw new Error('Unknown editor flow step: ' + unknown);
    }
  }
}

function stepUnlocked(step, {sourceChosen, packageChosen, calculated}) {
  switch (step) {
    case 'source':
      return true;
    case 'stars':
    case 'package':
      return sourceChosen;
    case 'components':
    case 'cost':
      return sourceChosen && packageChosen;
    case 'preview':
      // Imported / Manual numbers do not depend on the installed package.
      return sourceChosen && (packageChosen || !calculated);
    default: {
      const unknown = /** @type {never} */ (step);
      throw new Error('Unknown editor flow step: ' + unknown);
    }
  }
}

/**
 * @param {{mode: 'calculated'|'imported'|'manual'|null, packageChosen: boolean}} input
 * @returns {{steps: {step: string, label: string, unlocked: boolean}[], unlocked: Record<string, boolean>, locked: string[]}}
 */
export function editorFlowSteps({mode, packageChosen}) {
  const context = {
    sourceChosen: mode === 'calculated' || mode === 'imported' || mode === 'manual',
    packageChosen: packageChosen === true,
    calculated: mode === 'calculated',
  };
  const steps = EDITOR_FLOW_STEPS.map((step) => ({
    step,
    label: editorFlowStepLabel(step),
    unlocked: stepUnlocked(step, context),
  }));
  return {
    steps,
    unlocked: Object.fromEntries(steps.map(({step, unlocked}) => [step, unlocked])),
    locked: steps.filter(({unlocked}) => !unlocked).map(({step}) => step),
  };
}

function anyEpicInstalled(parts) {
  return PART_METRICS.some((metric) => Number.isInteger(parts?.[metric]?.epic) && parts[metric].epic > 0);
}

/**
 * Selected installed-package option for the draft. Derived from the resolved
 * installed build; `intent` only disambiguates states several options share
 * (complete regulars with zero/unknown EIPs, or an explicit Custom pick).
 * Returns null while nothing is declared (new configuration).
 *
 * @param {{kind: string, installedProfileForCalc: number|'custom'|null, packageProfile: number|null}} installedBuild
 * @param {{intent?: string|null, parts?: object, reference?: object, ownedStars?: number|null}} context
 * @returns {number|'maxed_no_eip'|'maxed_custom_eip'|'custom'|null}
 */
export function installedPackageChoice(installedBuild, {intent = null, parts, reference, ownedStars} = {}) {
  if (intent === 'custom') return 'custom';
  const {kind, installedProfileForCalc, packageProfile} = installedBuild;
  switch (kind) {
    case 'stock':
    case 'stock_declared':
      return 0;
    case 'package_fill':
      return Number.isInteger(installedProfileForCalc) ? installedProfileForCalc : 'custom';
    case 'historical_package_unknown_parts':
      return Number.isInteger(packageProfile) && packageProfile > 0 ? packageProfile : null;
    case 'regulars_complete_custom_eip': {
      // Explicit maxed intent wins while the resolver still classifies regulars-complete.
      if (intent === 'maxed_no_eip' || intent === 'maxed_custom_eip') return intent;
      if (!regularsMatchPackage(parts, reference, ownedStars)) return 'custom';
      return anyEpicInstalled(parts) ? 'maxed_custom_eip' : 'maxed_no_eip';
    }
    case 'arbitrary_custom':
      return 'custom';
    case 'unknown':
      return null;
    default: {
      const unknown = /** @type {never} */ (kind);
      throw new Error('Unknown installed build kind: ' + unknown);
    }
  }
}

/**
 * Options for the single installed-package control.
 * `maxed` carries {ok, reason} for the two complete-regulars options. They are
 * omitted when owned stars have no EIP slots, where the owned-star package
 * already is "complete regulars".
 *
 * @param {{ownedStars: number|null, maxStars: number|null, ownedEpicSlots: number|null,
 *   maxed: {maxed_no_eip: {ok: boolean, reason: string|null}, maxed_custom_eip: {ok: boolean, reason: string|null}}}} input
 */
export function installedPackageOptions({ownedStars, maxStars, ownedEpicSlots, maxed}) {
  const top = Number.isInteger(ownedStars) && ownedStars > 0 ? ownedStars : 0;
  const options = [{value: 0, label: 'Stock', ok: true, reason: null, title: 'All upgrades at zero'}];
  for (let n = 1; n <= top; n++) {
    options.push({
      value: n,
      label: `${n}★ package`,
      ok: true,
      reason: null,
      title: n === maxStars ? 'Complete gold-max package' : `Every ${n}★ upgrade and EIP installed`,
    });
  }
  if (ownedEpicSlots !== 0) {
    options.push(
      {
        value: 'maxed_no_eip',
        label: 'Maxed without EIPs',
        ok: maxed.maxed_no_eip.ok,
        reason: maxed.maxed_no_eip.reason,
        title: `Regular upgrades complete at ${top}★; recorded EIPs kept`,
      },
      {
        value: 'maxed_custom_eip',
        label: 'Maxed with custom EIPs',
        ok: maxed.maxed_custom_eip.ok,
        reason: maxed.maxed_custom_eip.reason,
        title: `Regular upgrades complete at ${top}★; enter EIPs per attribute`,
      },
    );
  }
  options.push({
    value: 'custom',
    label: 'Custom',
    ok: true,
    reason: null,
    title: 'Arbitrary counts — edit individual components under Advanced',
  });
  return options;
}

/** Known EIP slots at owned stars, or null when any cap is unknown. */
export function epicSlotsTotal(limits) {
  let total = 0;
  for (const metric of PART_METRICS) {
    const value = limits?.[metric]?.epic;
    if (!Number.isInteger(value)) return null;
    total += value;
  }
  return total;
}
