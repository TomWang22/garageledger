import {useMemo} from 'react';
import {pathForPage} from './app-routes.js';
import {CLASS_ORDER} from './class-colors.js';
import {isProgressionMetric} from './progression-metrics.js';

function scopeFromHash(hash) {
  const params = new URLSearchParams(hash.slice(1));
  const kind = params.get('analytics');
  if (!isProgressionMetric(kind)) return null;
  const metricClass = params.get('metricClass');
  const classFilter = params.get('class');
  return {
    filter: {kind, classFilter: CLASS_ORDER.includes(metricClass) ? metricClass : undefined},
    classFilter: CLASS_ORDER.includes(classFilter) ? classFilter : 'All',
    search: params.get('search') ?? '',
  };
}

function scopeHash({filter, classFilter, search}) {
  const params = new URLSearchParams({analytics: filter.kind});
  if (CLASS_ORDER.includes(filter.classFilter)) params.set('metricClass', filter.classFilter);
  if (CLASS_ORDER.includes(classFilter)) params.set('class', classFilter);
  if (search) params.set('search', search);
  return `#${params}`;
}

export function useAnalyticsCollectionScope({router, nav, setTab, setCls, setSearch}) {
  const {page, hash, navigate} = router;
  const completionScope = useMemo(() => page === 'My Garage' ? scopeFromHash(hash) : null, [page, hash]);

  function openWorkspace(target, nextTab) {
    if (!nav(target)) return false;
    if (nextTab) setTab(nextTab);
    return true;
  }

  function openCollectionFromAnalytics(filter) {
    // Arrive at the full metric population, keeping the prior browsing facets
    // available when the chip is cleared unless the user changes them here.
    nav('My Garage', {hash: scopeHash({filter})});
  }

  function replaceScope(scope) {
    navigate(pathForPage('My Garage'), {replace: true, hash: scope ? scopeHash(scope) : ''});
  }

  const collectionScopeProps = completionScope ? {
    completionFilter: completionScope.filter,
    classFilter: completionScope.classFilter,
    search: completionScope.search,
    onClassFilter: classFilter => {
      setCls(classFilter);
      replaceScope({...completionScope, classFilter});
    },
    onSearch: search => {
      setSearch(search);
      replaceScope({...completionScope, search});
    },
    onClearCompletionFilter: () => replaceScope(null),
  } : {};
  return {openWorkspace, openCollectionFromAnalytics, collectionScopeProps};
}
