import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serviceHeaders } from '../../api/_lib/supabaseHeaders.ts';

test('the newer secret key goes in apikey only, never as a Bearer token', () => {
  assert.deepEqual(serviceHeaders('sb_secret_abc123'), { apikey: 'sb_secret_abc123' });
});

test('the older service_role key is a JWT and is sent both ways', () => {
  assert.deepEqual(serviceHeaders('eyJhbGciOi.payload.sig'), { apikey: 'eyJhbGciOi.payload.sig', Authorization: 'Bearer eyJhbGciOi.payload.sig' });
});
