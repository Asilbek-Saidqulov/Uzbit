/**
 * Where the judge lives. Two kinds of Judge0 are supported, chosen by which variables are set:
 *
 *   Self-hosted (preferred):  JUDGE0_URL=https://judge.example.com   JUDGE0_AUTH_TOKEN=...   (sent as X-Auth-Token)
 *   RapidAPI:                 JUDGE0_RAPIDAPI_HOST=judge0-ce.p.rapidapi.com   JUDGE0_RAPIDAPI_KEY=...
 */
export interface Judge0Config {
  baseUrl: string;
  headers: Record<string, string>;
  kind: 'self-hosted' | 'rapidapi';
  pollIntervalMs: number;
  deadlineMs: number;
}

type Env = Record<string, string | undefined>;
const clean = (v: string | undefined) => (v ?? '').trim();
const intOr = (v: string | undefined, fallback: number) => (v && /^\d+$/.test(v.trim()) ? Number(v.trim()) : fallback);

export function judge0ConfigFromEnv(e: Env): Judge0Config | null {
  const url = clean(e.JUDGE0_URL).replace(/\/+$/, '');
  const common = { pollIntervalMs: intOr(e.JUDGE0_POLL_MS, 400), deadlineMs: intOr(e.JUDGE0_DEADLINE_MS, 20_000) };
  if (url) {
    const token = clean(e.JUDGE0_AUTH_TOKEN);
    return { ...common, kind: 'self-hosted', baseUrl: url, headers: token ? { 'X-Auth-Token': token } : {} };
  }
  const host = clean(e.JUDGE0_RAPIDAPI_HOST).replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const key = clean(e.JUDGE0_RAPIDAPI_KEY);
  if (!host || !key) return null;
  return { ...common, kind: 'rapidapi', baseUrl: `https://${host}`, headers: { 'X-RapidAPI-Key': key, 'X-RapidAPI-Host': host } };
}

export function supabaseFromEnv(e: Env): { url: string; anonKey: string; serviceKey: string } | null {
  const url = clean(e.SUPABASE_URL ?? e.VITE_SUPABASE_URL).replace(/\/+$/, '');
  const anonKey = clean(e.SUPABASE_ANON_KEY ?? e.VITE_SUPABASE_ANON_KEY);
  const serviceKey = clean(e.SUPABASE_SERVICE_ROLE_KEY);
  return url && serviceKey ? { url, anonKey, serviceKey } : null;
}

export function languageIdsFromEnv(e: Env): Partial<Record<string, number>> {
  const id = (v: string | undefined) => (v && /^\d+$/.test(v.trim()) ? Number(v.trim()) : undefined);
  return { python: id(e.JUDGE0_LANG_PYTHON), javascript: id(e.JUDGE0_LANG_JAVASCRIPT), cpp: id(e.JUDGE0_LANG_CPP), rust: id(e.JUDGE0_LANG_RUST) };
}
