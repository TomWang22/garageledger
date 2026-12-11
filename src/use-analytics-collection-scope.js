import {useState} from 'react';

export function useAnalyticsCollectionScope({nav, setTab, setCls, setSearch}) {
  const [completionScope, setCompletionScope] = useState(null);

  function openWorkspace(target, nextTab) {
    if (!nav(target)) return false;
    if (target === 'My Garage') setCompletionScope(null);
    if (nextTab) setTab(nextTab);
    return true;
  }

  function openCollectionFromAnalytics(filter) {
    if (!nav('My Garage')) return;
    // Arrive at the full metric population, keeping the prior browsing facets
    // available when the chip is cleared unless the user changes them here.
    setCompletionScope({filter, classFilter: 'All', search: ''});
  }

  const collectionScopeProps = completionScope ? {
    completionFilter: completionScope.filter,
    classFilter: completionScope.classFilter,
    search: completionScope.search,
    onClassFilter: classFilter => {
      setCls(classFilter);
      setCompletionScope(scope => scope && {...scope, classFilter});
    },
    onSearch: search => {
      setSearch(search);
      setCompletionScope(scope => scope && {...scope, search});
    },
    onClearCompletionFilter: () => setCompletionScope(null),
  } : {};
  return {openWorkspace, openCollectionFromAnalytics, collectionScopeProps};
}
