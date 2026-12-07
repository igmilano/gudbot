import type { Backends, CheckResult, StartOk, Stats, StoredReport } from '../shared/types';

export interface ApiError { error: string; to?: string; retryAfterS?: number }
export interface Api {
  getStats(): Promise<Stats>;
  startScan(host: string, turnstile: string): Promise<StartOk | ApiError>;
  runBatchCall(token: string, index: number): Promise<{ results: CheckResult[] } | ApiError>;
  fetchBundle(token: string, url: string): Promise<{ text: string; hasMap: boolean } | ApiError>;
  probeBackends(token: string, backends: Backends): Promise<{ results: CheckResult[] } | ApiError>;
  checkVersions(token: string, packages: { next: string }): Promise<{ results: CheckResult[] } | ApiError>;
}

export interface ReportApi {
  shareReport(token: string, results: CheckResult[], skippedBundles: number): Promise<{ id: string } | ApiError>;
  getReport(id: string): Promise<StoredReport | ApiError>;
}

async function post(path: string, body: unknown): Promise<Response | ApiError> {
  try {
    return await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    return { error: 'network' };
  }
}

async function readError(res: Response): Promise<ApiError> {
  try {
    const body = (await res.json()) as Partial<ApiError>;
    if (typeof body.error === 'string') return { error: body.error, to: body.to, retryAfterS: body.retryAfterS };
  } catch {
    // A non-JSON error page (proxy, platform outage) falls through to the generic code.
  }
  return { error: 'unexpected' };
}

async function postJson<T>(path: string, body: unknown): Promise<T | ApiError> {
  const res = await post(path, body);
  if (!(res instanceof Response)) return res;
  if (!res.ok) return readError(res);
  try {
    return (await res.json()) as T;
  } catch {
    return { error: 'unexpected' };
  }
}

export const api: Api = {
  async getStats() {
    const res = await fetch('/api/stats');
    if (!res.ok) throw new Error(`stats ${res.status}`);
    return (await res.json()) as Stats;
  },

  startScan(host, turnstile) {
    return postJson<StartOk>('/api/scan/start', { host, turnstile });
  },

  runBatchCall(token, index) {
    return postJson<{ results: CheckResult[] }>('/api/scan/batch', { token, index });
  },

  async fetchBundle(token, url) {
    const res = await post('/api/scan/bundle', { token, url });
    if (!(res instanceof Response)) return res;
    if (!res.ok) return readError(res);
    try {
      return { text: await res.text(), hasMap: res.headers.get('x-gudbot-map') === 'present' };
    } catch {
      return { error: 'network' };
    }
  },

  probeBackends(token, backends) {
    return postJson<{ results: CheckResult[] }>('/api/scan/backend', { token, backends });
  },

  checkVersions(token, packages) {
    return postJson<{ results: CheckResult[] }>('/api/scan/versions', { token, packages });
  },
};

export const reportApi: ReportApi = {
  shareReport(token, results, skippedBundles) {
    return postJson<{ id: string }>('/api/report', { token, results, skippedBundles });
  },

  async getReport(id) {
    let res: Response;
    try {
      res = await fetch(`/api/report/${id}`);
    } catch {
      return { error: 'network' };
    }
    if (!res.ok) return readError(res);
    try {
      return (await res.json()) as StoredReport;
    } catch {
      return { error: 'unexpected' };
    }
  },
};
