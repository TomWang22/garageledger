import {evoReasonLabel} from './evo-reasons.js';

/** Historical import flag only — never implies equipped components. */
export function evoRecordedInstalled(car) {
  return car?.raw?.evo === true;
}

/**
 * Saved active configuration (Standard vs EVO Tuned), independent of raw.evo.
 * Null when the car has no saved EVO configuration.
 * `savedBuild` (from the shared resolver) reports whether the tuned result is calculable here.
 */
export function evoActiveIndicator(car, {savedBuild = null} = {}) {
  const mode = car?.evo_configuration?.active_mode;
  switch (mode) {
    case 'standard':
      return {
        mode,
        label: 'Standard',
        calculable: null,
        title: 'Active configuration: Standard. EVO components (if any) are saved but not applied.',
      };
    case 'evo': {
      const evo = savedBuild?.evo;
      const calculable = evo?.available === true;
      return {
        mode,
        label: 'EVO Tuned',
        calculable,
        title: calculable
          ? 'Active configuration: EVO Tuned. Calculated from your saved components — not verified in-game.'
          : `Active configuration: EVO Tuned. Tuned result withheld — ${evoReasonLabel(evo?.reason)}.`,
      };
    }
    default:
      return null;
  }
}
