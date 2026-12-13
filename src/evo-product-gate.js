/**
 * Stage C/D product activation gates for EVO.
 *
 * Editor + resolveSavedBuild production path (when allowEvoProduction) are Stage C.
 * Stage D enables Collection/Compare/Investment/Home Analytics through
 * resolveSavedBuildForWorkspace. A surface only shows EVO Tuned results when the
 * saved configuration is complete and an EVO reference bundle is loaded;
 * otherwise it withholds rather than substituting gold-max.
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
  collectionAuto: true,
  compare: true,
  investment: true,
  homeAnalytics: true,
});

export function evoEditorEnabled() {
  return EVO_PRODUCT_GATE.editor === true;
}

export function evoResolveSavedBuildEnabled() {
  return EVO_PRODUCT_GATE.resolveSavedBuild === true;
}

/** Cross-workspace surfaces that may show calculated EVO Tuned results. */
export const EVO_WORKSPACE_SURFACES = Object.freeze(['collection', 'compare', 'investment', 'homeAnalytics']);

/**
 * Per-surface Stage D gate. `gate` is injectable so tests can exercise both
 * withheld and activated paths without mutating the frozen product gate.
 */
export function evoSurfaceEnabled(surface, gate = EVO_PRODUCT_GATE) {
  switch (surface) {
    case 'collection':
      return gate?.collectionAuto === true;
    case 'compare':
      return gate?.compare === true;
    case 'investment':
      return gate?.investment === true;
    case 'homeAnalytics':
      return gate?.homeAnalytics === true;
    default: {
      const unknown = surface;
      throw new Error('Unknown EVO workspace surface: ' + unknown);
    }
  }
}

export function evoCrossWorkspaceActivationEnabled() {
  return EVO_PRODUCT_GATE.collectionAuto === true
    && EVO_PRODUCT_GATE.compare === true
    && EVO_PRODUCT_GATE.investment === true
    && EVO_PRODUCT_GATE.homeAnalytics === true;
}
