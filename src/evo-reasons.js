/**
 * Player-visible wording for EVO resolver / evaluator reason codes.
 * Unknown codes fall back to readable text rather than raw identifiers.
 */

const EVO_REASON_LABELS = Object.freeze({
  evo_cross_workspace_gated: 'EVO Tuned results are not enabled on this page yet',
  evo_configuration_incomplete: 'EVO configuration incomplete — choose a provider and every component',
  evo_reference_missing: 'EVO reference catalog not loaded for this vehicle',
  missing_reference_bundle: 'EVO reference catalog not loaded for this vehicle',
  evo_unavailable: 'EVO Tuned result unavailable',
  a9_only_eligibility_gated: 'A9Garage-only vehicle — eligibility awaits operator policy',
  reference_provider_mismatch: 'Saved provider does not match the loaded EVO catalog',
  incompatible_reference_version: 'Saved EVO catalog version differs from the loaded catalog',
  incompatible_reference_release: 'Saved EVO catalog release differs from the loaded release',
  evo_reference_release_unavailable: 'Saved EVO catalog release is no longer available — choose a release explicitly',
  evo_reference_release_vehicle_missing: 'Saved EVO catalog release does not include this vehicle',
  missing_gold_max_baseline: 'Catalog gold-max package unavailable',
  gold_max_reference_unavailable: 'Catalog gold-max package unavailable',
  missing_standard_parts: 'Standard upgrades not recorded',
  incomplete_standard_parts: 'Standard upgrades partly recorded — gold-max not confirmed',
  standard_parts_not_gold_max: 'Standard upgrades are not at gold-max',
  invalid_catalog: 'EVO catalog incomplete for this vehicle',
  missing_selection: 'One or more EVO components not recorded',
  missing_ref: 'Equipped component not found in the EVO catalog',
  out_of_range: 'Tuned weight falls outside every archetype band',
  ambiguous_archetype: 'Tuned weight matches more than one archetype band',
  unsupported_effect: 'Component effect not supported by the calculator',
  provider_bundle_unavailable: 'That EVO provider is unavailable for this vehicle',
  provider_component_map_ambiguous: 'Equipped components cannot be mapped to that provider',
  invalid_provider: 'Unknown EVO provider',
  modifier_configuration: 'Overclock configuration unsupported',
  reference_missing: 'Vehicle reference missing from the catalog',
  installed_configuration_unknown: 'Installed configuration unknown',
});

export function evoReasonLabel(code) {
  if (typeof code !== 'string' || !code) return 'Incomplete configuration';
  if (Object.hasOwn(EVO_REASON_LABELS, code)) return EVO_REASON_LABELS[code];
  const text = code.replaceAll('_', ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}
