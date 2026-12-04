# Accounts: Supabase, Google and GitHub

The code is ready for email, Google and GitHub sign-in. What is left is configuration in three dashboards.
Do them in this order. Replace `uzbit.example` with your real domain and `abcd1234` with your Supabase project ref
(the first part of your Supabase URL).

## 1. Fix the confirmation link that points to localhost

Supabase builds email links from its **Site URL**. Yours is still `http://localhost:...`.

Supabase dashboard → **Authentication → URL Configuration**:

| Field | Value |
|---|---|
| **Site URL** | `https://uzbit.example` |
| **Redirect URLs** (add each) | `https://uzbit.example/**` |
| | `http://localhost:5173/**` (local development) |
| | `https://*-your-team.vercel.app/**` (optional: Vercel preview deployments) |

Why both lists: the app now asks for a return address on whatever site the person is using (`/login?next=...`).
Supabase only honours addresses on the Redirect URLs list. Anything else silently falls back to the Site URL.
So development emails link to localhost, and production emails link to your domain.

**Emails already sent keep the old localhost link.** Press **Send it again** on the "Check your email" screen,
or delete the test user (Authentication → Users) and sign up again.

## 2. Google

1. [Google Cloud Console](https://console.cloud.google.com) → create or pick a project.
2. **APIs & Services → OAuth consent screen**: user type **External**, fill in app name and support email.
   Scopes: the defaults (`openid`, `email`, `profile`) are enough. Then press **Publish app**.
   If you leave it in "Testing", only the test users you list can sign in.
3. **Credentials → Create credentials → OAuth client ID → Web application**.
   - Authorized JavaScript origins: `https://uzbit.example` and `http://localhost:5173`
   - Authorized redirect URIs: `https://abcd1234.supabase.co/auth/v1/callback`
4. Copy the **Client ID** and **Client secret**.
5. Supabase → **Authentication → Providers → Google**: enable, paste both, save.

## 3. GitHub

1. GitHub → **Settings → Developer settings → OAuth Apps → New OAuth App**.
   - Homepage URL: `https://uzbit.example`
   - Authorization callback URL: `https://abcd1234.supabase.co/auth/v1/callback`
2. Create the app, then **Generate a new client secret**.
3. Supabase → **Authentication → Providers → GitHub**: enable, paste Client ID and secret, save.

The callback is always Supabase's address, never yours, so one GitHub app and one Google client serve
both development and production.

## 4. Before you invite real users

- **Email sending.** Supabase's built-in sender allows only a few emails per hour. Under
  **Authentication → SMTP Settings** connect a real provider (Resend, Postmark, Brevo...) and send from your own domain.
  Otherwise sign-ups will fail as soon as more than a handful of people try at once.
- **Confirm email.** Authentication → Providers → Email → "Confirm email" stays on. Google and GitHub
  sign-ins arrive already verified.
- **Shared email addresses.** If someone signs up with email and later uses Google with the same address, check
  how your project links identities (Authentication → Sign In / Providers) so they end up with one account.

## How the flow works

1. A button calls `supabase.auth.signInWithOAuth` (or `signUp`) with a return address from `src/auth/redirect.ts`.
2. After the provider (or the email click), Supabase sends the browser to `/login?next=...` with a session in the address.
3. The Supabase client picks the session up, `AuthPage` sees a signed-in user and moves them on to `next`.
4. If something failed, the reason is in the address. `AuthPage` shows a plain message and cleans the address.

`next` is always checked by `safeNext` and the return address is always built on the current site, so a crafted
link cannot send someone to another domain. This is covered by tests in `src/auth/redirect.test.ts`.

Email confirmation uses Supabase's default flow, so a link opened on a different device from the one that signed
up still works. That matters on phones, where mail apps often open links in their own browser.

## Testing it

- **Locally:** run `npm run dev`, with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `.env.local`.
  A sign-up from `localhost` produces a localhost link, and that is correct.
- **Production:** sign up from the live site with a fresh address. The email link should open your domain.
