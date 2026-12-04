import test from 'node:test';
import assert from 'node:assert/strict';
import type { User } from '@supabase/supabase-js';
import { authRedirectUrl, readAuthError, withoutAuthError } from './redirect.ts';
import { displayName } from './profile.ts';

const ORIGIN = 'https://uzbit.example';

test('email links and OAuth return to the log in page of this site, carrying the next page', () => {
  assert.equal(authRedirectUrl('/learn/algebra/quadratics', ORIGIN), `${ORIGIN}/login?next=%2Flearn%2Falgebra%2Fquadratics`);
  assert.equal(authRedirectUrl(null, ORIGIN), `${ORIGIN}/login?next=%2Fdashboard`);
  assert.equal(authRedirectUrl(undefined, `${ORIGIN}/`), `${ORIGIN}/login?next=%2Fdashboard`);
});

test('the redirect can never be steered to another site', () => {
  for (const evil of ['https://evil.example', '//evil.example', '/\\evil.example', 'javascript:alert(1)', '/login']) {
    const url = authRedirectUrl(evil, ORIGIN);
    assert.ok(url.startsWith(`${ORIGIN}/login?next=`), url);
    assert.equal(new URL(url).origin, ORIGIN);
    assert.equal(new URL(url).searchParams.get('next'), '/dashboard', `fell back to the dashboard for ${evil}`);
  }
});

test('a localhost origin produces a localhost link, so development keeps working', () => {
  assert.equal(authRedirectUrl('/practice', 'http://localhost:5173'), 'http://localhost:5173/login?next=%2Fpractice');
});

test('a failed sign-in is explained in our words, from the hash or the query', () => {
  assert.equal(readAuthError('', ''), null);
  assert.equal(readAuthError('#access_token=abc&type=signup', ''), null);
  assert.match(readAuthError('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid', '')!, /expired or was already used/);
  assert.match(readAuthError('', '?error=access_denied&error_description=User+denied')!, /cancelled/);
  assert.match(readAuthError('#error=server_error', '')!, /Something went wrong/);
});

test('the provider-supplied description is never echoed back onto the page', () => {
  const msg = readAuthError('#error=server_error&error_description=Call+555-0100+to+fix+your+account', '')!;
  assert.ok(!msg.includes('555'), msg);
});

test('removing a sign-in error from the address keeps the page the learner was headed to', () => {
  assert.equal(withoutAuthError('/login', '?next=%2Fdashboard&error=access_denied&error_code=x&error_description=y'), '/login?next=%2Fdashboard');
  assert.equal(withoutAuthError('/login', '?error=access_denied'), '/login');
});

const user = (meta: Record<string, unknown>, email = 'aziz.k@mail.uz') => ({ id: 'u', email, user_metadata: meta }) as unknown as User;

test('the greeting uses whichever name the sign-in method provides', () => {
  assert.equal(displayName(user({ name: 'Dilnoza' })), 'Dilnoza');
  assert.equal(displayName(user({ full_name: 'Aziz Karimov' })), 'Aziz'); // Google
  assert.equal(displayName(user({ user_name: 'octocat' })), 'octocat'); // GitHub
  assert.equal(displayName(user({})), 'aziz.k');
  assert.equal(displayName(user({ name: '   ' })), 'aziz.k');
  assert.equal(displayName(null), undefined);
});
