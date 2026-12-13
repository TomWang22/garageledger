/**
 * Stage C/D product activation gates for EVO.
 *
 * Editor + resolveSavedBuild production path (when allowEvoProduction) are Stage C.
 * Cross-workspace Collection/Compare/Investment/Home Auto EVO stays off until Stage D.
 */

export const EVO_PRODUCT_GATE = Object.freeze({
  /** Custom Build EVO Tuned UI and draft evaluation. */
  editor: true,
  /**
   * When true, resolveSavedBuild may return calculable EVO metrics if the caller
   * also passes allowEvoProduction: true (editor / Stage D surfaces).
   */
  resolveSavedBuild: true,
  /** Collection Auto / sort / disclosure of EVO calculated sources. */
  collectionAuto: false,
  compare: false,
  investment: false,
  homeAnalytics: false,
});

export function evoEditorEnabled() {
  return EVO_PRODUCT_GATE.editor === true;
}

export function evoResolveSavedBuildEnabled() {
  return EVO_PRODUCT_GATE.resolveSavedBuild === true;
}

export function evoCrossWorkspaceActivationEnabled() {
  return EVO_PRODUCT_GATE.collectionAuto === true
    && EVO_PRODUCT_GATE.compare === true
    && EVO_PRODUCT_GATE.investment === true
    && EVO_PRODUCT_GATE.homeAnalytics === true;
}
