/**
 * Focused per-metric correction panel (Option C).
 * Apply and Save commit explicit overrides. Cancel does not write.
 * Guidance chips fill a field; they do not switch the saved provider or Manual mode.
 */
import React, {useState} from 'react';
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

function currentOf(snapshot, key) {
  const metrics = snapshot?.metrics;
  if (!metrics) return {text: '—', availability: 'unavailable'};
  if (key === 'ground_top_speed' || key === 'maximum_air_speed' || key === 'corrected_real_air') {
    const field = key === 'ground_top_speed' ? 'groundTopSpeed'
      : key === 'maximum_air_speed' ? 'maximumAirSpeed'
        : 'correctedRealAir';
    const row = metrics[field];
    return {
      text: typeof row?.valueMph === 'number' ? `${row.valueMph} mph` : '—',
      availability: row?.availability || 'unavailable',
    };
  }
  if (key.startsWith('nitro_mode_')) {
    const mode = key.slice('nitro_mode_'.length);
    const row = metrics.nitroModes?.find((entry) => entry.mode === mode);
    return {
      text: typeof row?.absoluteMph === 'number' ? `${row.absoluteMph} mph` : '—',
      availability: row?.availability || 'unavailable',
    };
  }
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
  const text = row?.value == null ? '—' : (key === 'weight' ? `${row.value} kg` : String(row.value));
  return {text, availability: row?.availability || 'unavailable'};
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

function providerCaption(suggestion, name) {
  if (!suggestion) return null;
  const pkg = suggestion.referencePackage ? `${suggestion.referencePackage} reference package` : null;
  const formula = suggestion.label || null;
  return [name, pkg, formula].filter(Boolean).join(' · ');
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
  const staleCount = Object.keys(activePerformanceCorrections(car).stale).length;
  const asec = guidance?.asec || null;
  const a9 = guidance?.a9garage || null;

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
      <h3>Correct values</h3>
      <p className="muted">
        Overrides apply to this configuration only. They do not switch the saved provider
        and they do not put the whole car in Manual mode. Guidance is a catalog formula,
        not an in-game verification.
        {providerCaption(asec, 'ASEC') ? ` ${providerCaption(asec, 'ASEC')}.` : ''}
        {providerCaption(a9, 'A9Garage') ? ` ${providerCaption(a9, 'A9Garage')}.` : ''}
      </p>
      {staleCount > 0 ? (
        <p className="muted" data-stale-corrections={staleCount}>
          {staleCount === 1
            ? '1 correction saved for a previous configuration is not applied. Reset that row to drop it.'
            : `${staleCount} corrections saved for a previous configuration are not applied. Reset a row to drop it.`}
        </p>
      ) : null}
      <div className="perf-correction-rows">
        {PERF_CORRECTION_METRICS.map((key) => {
          const current = currentOf(snapshot, key);
          const row = draft[key];
          const asecValue = asec?.values?.[key];
          const a9Value = a9?.values?.[key];
          return (
            <div key={key} className="perf-correction-row" data-metric={key}>
              <div className="perf-correction-label">
                <strong>{LABELS[key] || key}</strong>
                <small className="muted">
                  Current {current.text}
                  {current.availability && current.availability !== 'calculated' ? ` · ${current.availability}` : ''}
                  {SPEED.has(key) ? ' · mph' : ''}
                </small>
              </div>
              <input
                aria-label={LABELS[key] || key}
                inputMode="decimal"
                value={row?.text ?? ''}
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
                  disabled={typeof asecValue !== 'number'}
                  onClick={() => useValue(key, 'asec')}
                >
                  Use ASEC{asec?.referencePackage ? ` ${asec.referencePackage}` : ''}
                </button>
                <button
                  type="button"
                  disabled={typeof a9Value !== 'number'}
                  onClick={() => useValue(key, 'a9garage')}
                >
                  Use A9Garage{a9?.referencePackage ? ` ${a9.referencePackage}` : ''}
                </button>
                <button
                  type="button"
                  onClick={() => setDraft((prev) => ({
                    ...prev,
                    [key]: {text: '', source: 'manual_entry', provider: null, note: null, reset: true},
                  }))}
                >
                  Reset
                </button>
              </div>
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
