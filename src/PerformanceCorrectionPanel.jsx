/**
 * Focused per-metric correction panel (Option C).
 * Apply and Save commit explicit overrides. Cancel does not write.
 * Guidance chips fill a field; they do not switch the saved provider or Manual mode.
 */
import React, {useState} from 'react';
import {
  formatPerfStat,
  formatRank,
  formatTopSpeedMph,
} from './asphalt-format.js';
import {
  PERF_CORRECTION_METRICS,
  activePerformanceCorrections,
  buildCorrectionRaw,
} from './performance-corrections.js';

const LABELS = Object.freeze({
  ground_top_speed: 'Ground top speed',
  maximum_air_speed: 'Maximum air speed',
  corrected_real_air: 'Corrected real air',
  nitro_mode_nitro: 'Nitro · Normal',
  nitro_mode_explosive: 'Nitro · Triple-tap',
  nitro_mode_perfect: 'Nitro · Perfect',
  nitro_mode_shock: 'Nitro · Shockwave',
  ground_acceleration: 'Ground acceleration',
  air_acceleration: 'Air acceleration',
  handling: 'Handling',
  steering: 'Steering',
  nitro_basic: 'Nitro',
  weight: 'Weight',
  rank: 'Rank',
});

const SPEED = new Set([
  'ground_top_speed', 'maximum_air_speed', 'corrected_real_air',
  'nitro_mode_nitro', 'nitro_mode_explosive', 'nitro_mode_perfect', 'nitro_mode_shock',
]);

const PRIMARY = new Set(['ground_acceleration', 'handling', 'nitro_basic']);

function formatMetricValue(key, value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (SPEED.has(key)) return formatTopSpeedMph(value, {unit: true});
  if (key === 'rank') return formatRank(Math.round(value));
  if (PRIMARY.has(key) || key === 'steering' || key === 'air_acceleration') return formatPerfStat(value);
  if (key === 'weight') return `${Math.round(value)} kg`;
  return String(value);
}

function currentOf(snapshot, key, activeRow) {
  const metrics = snapshot?.metrics;
  if (!metrics) return {text: '—', availability: 'unavailable', overridden: false};
  let value = null;
  let availability = 'unavailable';
  if (key === 'ground_top_speed' || key === 'maximum_air_speed' || key === 'corrected_real_air') {
    const field = key === 'ground_top_speed' ? 'groundTopSpeed'
      : key === 'maximum_air_speed' ? 'maximumAirSpeed'
        : 'correctedRealAir';
    const row = metrics[field];
    value = row?.valueMph;
    availability = row?.availability || 'unavailable';
  } else if (key.startsWith('nitro_mode_')) {
    const mode = key.slice('nitro_mode_'.length);
    const row = metrics.nitroModes?.find((entry) => entry.mode === mode);
    value = row?.absoluteMph;
    availability = row?.availability || 'unavailable';
  } else {
    const dynKey = {
      ground_acceleration: 'acceleration_ground',
      air_acceleration: 'acceleration_air',
      handling: 'handling',
      steering: 'handling_steer',
      nitro_basic: 'nitro_basic',
      weight: 'weight',
      rank: 'rank',
    }[key];
    const row = metrics.dynamics?.find((entry) => entry.key === dynKey);
    value = row?.value;
    availability = row?.availability || 'unavailable';
  }
  const text = formatMetricValue(key, value) || '—';
  return {
    text,
    availability,
    overridden: !!activeRow,
  };
}

function seedDraft(car) {
  const {active} = activePerformanceCorrections(car);
  const draft = {};
  for (const key of PERF_CORRECTION_METRICS) {
    const row = active[key];
    draft[key] = {
      text: row ? String(row.value) : '',
      source: row?.source || 'manual_entry',
      provider: row?.provider || null,
      note: row?.note || null,
      reset: false,
    };
  }
  return draft;
}

function suggestionButtonLabel(providerName, key, value) {
  const formatted = formatMetricValue(key, value);
  return formatted ? `Use ${providerName} · ${formatted}` : `Use ${providerName}`;
}

export function PerformanceCorrectionPanel({
  car,
  snapshot,
  guidance = null,
  onApply,
  onSave,
  onCancel,
  canSave = false,
  saving = false,
}) {
  const [draft, setDraft] = useState(() => seedDraft(car));
  const [error, setError] = useState('');
  const {active, stale} = activePerformanceCorrections(car);
  const staleCount = Object.keys(stale).length;
  const asec = guidance?.asec || null;
  const a9 = guidance?.a9garage || null;
  const name = car?.raw?.car || car?.raw?.carId || 'Vehicle';

  function commit(kind) {
    setError('');
    let raw;
    try {
      raw = buildCorrectionRaw(car, draft);
    } catch (err) {
      setError(err?.message || 'Enter a finite number.');
      return;
    }
    if (kind === 'save') onSave?.(raw);
    else onApply?.(raw);
  }

  function useValue(key, provider) {
    const suggestion = provider === 'asec' ? asec : a9;
    const value = suggestion?.values?.[key];
    if (typeof value !== 'number') return;
    setDraft((current) => ({
      ...current,
      [key]: {
        text: String(value),
        source: 'provider_guidance',
        provider,
        note: suggestion.referencePackage
          ? `${suggestion.referencePackage} reference package`
          : (suggestion.label || null),
        reset: false,
      },
    }));
  }

  return (
    <section className="perf-correction-panel" aria-label="Correct values">
      <header className="perf-correction-identity">
        <p className="eyebrow">Correct values</p>
        <h3>{name}</h3>
        <p className="muted">
          Overrides apply to this configuration only. They do not switch the saved provider
          and they do not put the whole car in Manual mode. Guidance is a catalog reference,
          not an in-game verification.
        </p>
      </header>
      {staleCount > 0 ? (
        <p className="muted" data-stale-corrections={staleCount}>
          {staleCount === 1
            ? '1 correction saved for a previous configuration is not applied. Reset that row to drop it.'
            : `${staleCount} corrections saved for a previous configuration are not applied. Reset a row to drop it.`}
        </p>
      ) : null}
      <div className="perf-correction-rows">
        {PERF_CORRECTION_METRICS.map((key) => {
          const current = currentOf(snapshot, key, active[key]);
          const row = draft[key];
          const asecValue = asec?.values?.[key];
          const a9Value = a9?.values?.[key];
          const asecReason = asec?.unavailable?.[key] || asec?.reason || 'No ASEC suggestion for this metric';
          const a9Reason = a9?.unavailable?.[key] || a9?.reason || 'No A9Garage suggestion for this metric';
          const hasOverride = !!active[key] || (row?.text !== '' && !row?.reset);
          return (
            <div key={key} className="perf-correction-row" data-metric={key} data-overridden={hasOverride ? 'true' : 'false'}>
              <div className="perf-correction-label">
                <strong>{LABELS[key] || key}</strong>
                <small className="muted">
                  Current {current.text}
                  {current.availability && current.availability !== 'calculated' ? ` · ${current.availability}` : ''}
                  {current.overridden ? ' · override active' : ''}
                </small>
              </div>
              <input
                aria-label={LABELS[key] || key}
                inputMode="decimal"
                value={row?.text ?? ''}
                placeholder={SPEED.has(key) ? 'Override (mph)' : 'Override'}
                onChange={(event) => {
                  const text = event.target.value;
                  setDraft((prev) => ({
                    ...prev,
                    [key]: {text, source: 'manual_entry', provider: null, note: null, reset: false},
                  }));
                }}
              />
              <div className="perf-correction-actions">
                <button
                  type="button"
                  title={typeof asecValue === 'number' ? undefined : asecReason}
                  disabled={typeof asecValue !== 'number'}
                  onClick={() => useValue(key, 'asec')}
                >
                  {typeof asecValue === 'number'
                    ? suggestionButtonLabel('ASEC', key, asecValue)
                    : 'ASEC unavailable'}
                </button>
                <button
                  type="button"
                  title={typeof a9Value === 'number' ? undefined : a9Reason}
                  disabled={typeof a9Value !== 'number'}
                  onClick={() => useValue(key, 'a9garage')}
                >
                  {typeof a9Value === 'number'
                    ? suggestionButtonLabel('A9Garage', key, a9Value)
                    : 'A9Garage unavailable'}
                </button>
                <button
                  type="button"
                  disabled={!hasOverride && !row?.text}
                  title={hasOverride || row?.text ? 'Clear override and restore automatic resolution' : 'No override on this metric'}
                  onClick={() => setDraft((prev) => ({
                    ...prev,
                    [key]: {text: '', source: 'manual_entry', provider: null, note: null, reset: true},
                  }))}
                >
                  {hasOverride || row?.text ? 'Reset to automatic' : 'No override'}
                </button>
              </div>
              {typeof asecValue !== 'number' && typeof a9Value !== 'number' ? (
                <p className="muted perf-correction-reason">{a9Reason || asecReason}</p>
              ) : null}
            </div>
          );
        })}
      </div>
      {error ? <p className="negative" role="alert">{error}</p> : null}
      <div className="perf-correction-footer">
        <button type="button" onClick={() => onCancel?.()}>Cancel</button>
        <button type="button" className="primary" data-action="apply-corrections" onClick={() => commit('apply')}>
          Apply to working garage
        </button>
        <button
          type="button"
          data-action="save-corrections"
          disabled={!canSave || saving}
          onClick={() => commit('save')}
        >
          {saving ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </section>
  );
}
