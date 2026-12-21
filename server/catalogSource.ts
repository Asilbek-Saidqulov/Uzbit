import type { CatalogSource } from '../src/judge/catalog/problemCatalog';
import type { Rest } from './supabaseRest';

/** Reads the problem catalog through Supabase's HTTP API with the service key. */
export function restCatalogSource(rest: Rest): CatalogSource {
  const enc = encodeURIComponent;
  return {
    async published(id) {
      const rows = await rest.select<unknown[]>(`published_problems?id=eq.${enc(id)}&select=*`);
      return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
    },
    async status(id) {
      const rows = await rest.select<{ status?: unknown }[]>(`problems?id=eq.${enc(id)}&select=status`);
      const status = rows?.[0]?.status;
      return typeof status === 'string' ? status : null;
    },
    async listPublished() {
      const rows = await rest.select<unknown[]>('published_problems?select=*&order=code.asc');
      if (!Array.isArray(rows)) throw new Error('published_problems did not return a list');
      return rows;
    },
    async statuses() {
      const rows = await rest.select<{ id: string; status: string }[]>('problems?select=id,status');
      if (!Array.isArray(rows)) throw new Error('problems did not return a list');
      return rows;
    },
  };
}
