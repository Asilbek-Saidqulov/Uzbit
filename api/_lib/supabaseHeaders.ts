/**
 * Headers for calling Supabase's database API with the server's secret key.
 *
 * Supabase has two kinds of secret key. The newer one starts with "sb_secret_" and is not a JWT: it goes in the `apikey`
 * header only, and must not also be sent as a Bearer token. The older "service_role" key is a JWT and is sent both ways.
 * Either one may be set in SUPABASE_SERVICE_ROLE_KEY.
 */
export function serviceHeaders(key: string): Record<string, string> {
  return key.startsWith('sb_secret_') ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` };
}
