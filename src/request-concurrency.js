/**
 * Browser request caps for GarageLedger fan-out.
 * HTTP/1.1 origins keep the historical 6-connection budget.
 * HTTP/2 and HTTP/3 origins can overlap more small artwork and EVO reads.
 */

export const HTTP1_REQUEST_CONCURRENCY = 6;
export const HTTP2_REQUEST_CONCURRENCY = 24;

export function browserHopProtocol(perf = globalThis.performance) {
  try {
    const nav = perf?.getEntriesByType?.('navigation')?.[0];
    if (nav?.nextHopProtocol) return String(nav.nextHopProtocol);
    const resources = perf?.getEntriesByType?.('resource') || [];
    for (const entry of resources) {
      if (entry?.nextHopProtocol) return String(entry.nextHopProtocol);
    }
  } catch {
    return '';
  }
  return '';
}

export function requestConcurrencyLimit(protocol = browserHopProtocol()) {
  switch (protocol) {
    case 'h2':
    case 'h3':
      return HTTP2_REQUEST_CONCURRENCY;
    case 'http/1.1':
    case 'http/1.0':
    case '':
      return HTTP1_REQUEST_CONCURRENCY;
    default:
      return HTTP1_REQUEST_CONCURRENCY;
  }
}

export function createRequestQueue(max = HTTP1_REQUEST_CONCURRENCY) {
  let active = 0;
  const waiters = [];
  return {
    max,
    get active() {
      return active;
    },
    get waiting() {
      return waiters.length;
    },
    acquire() {
      if (active < max) {
        active += 1;
        return Promise.resolve();
      }
      return new Promise((resolve) => {
        waiters.push(() => {
          active += 1;
          resolve();
        });
      });
    },
    release() {
      active = Math.max(0, active - 1);
      const next = waiters.shift();
      if (next) next();
    },
  };
}

export function createLazyRequestQueue(limitFn = requestConcurrencyLimit) {
  let inner = null;
  const get = () => {
    if (!inner) inner = createRequestQueue(limitFn());
    return inner;
  };
  return {
    get max() {
      return get().max;
    },
    get active() {
      return get().active;
    },
    get waiting() {
      return get().waiting;
    },
    acquire() {
      return get().acquire();
    },
    release() {
      get().release();
    },
  };
}
