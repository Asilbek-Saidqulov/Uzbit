import { serviceHeaders } from '../api/_lib/supabaseHeaders';

/** The two things the server needs from Supabase's HTTP API, with the service key applied. */
export interface Rest {
  /** Calls a database function: POST /rest/v1/rpc/<fn>. */
  rpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T>;
  /** Reads rows: GET /rest/v1/<path>. */
  select<T = unknown>(path: string): Promise<T>;
}

export class RestError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = 'RestError';
  }
}

export function createRest(supabaseUrl: string, serviceKey: string, fetchImpl: typeof fetch = fetch): Rest {
  const base = supabaseUrl.replace(/\/+$/, '');
  async function parse(res: Response, what: string): Promise<any> {
    const text = await res.text();
    if (!res.ok) throw new RestError(res.status, `${what} failed (HTTP ${res.status}): ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  }
  return {
    async rpc(fn, args = {}) {
      const res = await fetchImpl(`${base}/rest/v1/rpc/${fn}`, {
        method: 'POST',
        headers: { ...serviceHeaders(serviceKey), 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
      });
      return parse(res, `rpc ${fn}`);
    },
    async select(path) {
      const res = await fetchImpl(`${base}/rest/v1/${path}`, { headers: serviceHeaders(serviceKey) });
      return parse(res, `select ${path.split('?')[0]}`);
    },
  };
}
