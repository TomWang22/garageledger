import {overviewTallies} from './overview-dashboard.js';
import {CONFIRMATION_STATUSES} from './confirmation-provenance.js';

const count = (value) => (Number.isInteger(value) && value >= 0 ? value : 0);

function ownership(cars) {
  let unlocked = 0;
  let locked = 0;
  for (const car of cars) {
    if (car?.raw?.locked) locked++;
    else if (car?.active !== false) unlocked++;
  }
  return {unlocked, locked};
}

export function buildHomeTallies({
  cars = [],
  catalog = {},
  estimateEnabled = false,
  workspaceEndpointPref = null,
} = {}) {
  const active = cars.filter((car) => car?.active !== false && !car?.raw?.locked);
  const tallies = overviewTallies({
    cars: active,
    records: cars,
    catalog,
    estimateEnabled: estimateEnabled === true,
    workspaceEndpointPref,
  });
  return {
    pending: tallies.confirmation[CONFIRMATION_STATUSES.PENDING],
    autoAvailable: tallies.performance.available,
    autoTotal: tallies.performance.total,
  };
}

export function buildHomeSummary({cars = [], talliesSlice = {}} = {}) {
  return {
    ...ownership(cars),
    pending: count(talliesSlice.pending),
    autoAvailable: count(talliesSlice.autoAvailable),
    autoTotal: count(talliesSlice.autoTotal),
  };
}

export function buildHomeCards({cars = [], talliesSlice = {}} = {}) {
  const summary = buildHomeSummary({cars, talliesSlice});
  return [
    {
      id: 'garage',
      title: 'My Garage',
      description: 'Browse every vehicle and its saved configuration.',
      hrefPage: 'My Garage',
      accent: 'blue',
      art: 'garage',
      preview: {
        kind: 'metrics',
        metrics: [
          {value: summary.unlocked, label: 'unlocked'},
          {value: summary.locked, label: 'locked'},
        ],
      },
    },
    {
      id: 'compare',
      title: 'Car Compare',
      description: 'Place selected cars side by side using available evidence.',
      hrefPage: 'Compare',
      accent: 'cyan',
      art: 'compare',
      preview: {kind: 'label', label: 'Select cars to compare'},
    },
    {
      id: 'investment',
      title: 'Investment Planner',
      description: 'Plan parts and upgrades without filling unknown costs.',
      hrefPage: 'Investment',
      accent: 'gold',
      art: 'investment',
      preview: {kind: 'label', label: 'Exact · estimate · unknown'},
    },
    {
      id: 'configuration',
      title: 'Configuration Center',
      description: 'Review installed-upgrade records in Garage Completion.',
      hrefPage: 'My Garage',
      hrefTab: 'Completion',
      accent: 'orange',
      art: 'configuration',
      preview: {
        kind: 'metrics',
        metrics: [{value: summary.pending, label: 'awaiting review'}],
      },
    },
    {
      id: 'analytics',
      title: 'Garage Analytics',
      description: 'Open ownership, evidence, and configuration summaries.',
      hrefPage: 'Overview',
      accent: 'violet',
      art: 'analytics',
      preview: {
        kind: 'metrics',
        metrics: [{value: `${summary.autoAvailable} of ${summary.autoTotal}`, label: 'Auto sources available'}],
      },
    },
    {
      id: 'import',
      title: 'Import & Review',
      description: 'Bring garage exports in and reconcile review items.',
      hrefPage: 'Import & Review',
      accent: 'green',
      art: 'import',
      preview: {kind: 'label', label: 'Import or reconcile data'},
    },
  ];
}
