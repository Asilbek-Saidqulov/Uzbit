import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/*
 * A smoke test for a deployed Uzbit. It works whether or not accounts are switched on.
 * Run it with:  LIVE_URL=https://uzbit.vercel.app npm run test:live
 */

const AXE = readFileSync('node_modules/axe-core/axe.min.js', 'utf8');

const ROUTES: [path: string, heading: RegExp][] = [
  ['/', /Math you can move/],
  ['/learn', /Learning paths/],
  ['/learn/algebra/quadratics', /Quadratics and the discriminant/],
  ['/learn/formulas', /Key formulas/],
  ['/explore/graph', /Graph a function/],
  ['/explore/geometry', /Geometry calculator/],
  ['/explore/3d', /3D shapes/],
  ['/practice', /Coding practice/],
  ['/login', /Log in|Welcome back/],
  ['/dashboard', /Your dashboard|Welcome back/],
];

/** Collects script errors and failed requests made to the site itself. */
function watch(page: Page, origin: string) {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`script error: ${e.message}`));
  page.on('response', (r) => {
    if (r.url().startsWith(origin) && r.status() >= 400) problems.push(`${r.status()} ${r.url().replace(origin, '')}`);
  });
  return problems;
}

for (const [path, heading] of ROUTES) {
  test(`opens directly: ${path}`, async ({ page, baseURL }) => {
    const problems = watch(page, baseURL!);
    const res = await page.goto(path, { waitUntil: 'networkidle' });
    expect(res?.status(), 'a deep link must return the app, not a 404').toBe(200);
    await expect(page.getByRole('heading', { level: 1 }).first()).toContainText(heading);
    expect(problems, 'no failed requests or script errors').toEqual([]);
  });
}

test('the share card is declared, absolute, on this site, and loads', async ({ page, baseURL, request }) => {
  await page.goto('/');
  const og = await page.locator('meta[property="og:image"]').getAttribute('content');
  expect(og, 'og:image is missing, so shared links will have no picture').toBeTruthy();
  const url = new URL(og!);
  const live = new URL(baseURL!);
  if (!/^(localhost|127\.0\.0\.1)$/.test(live.hostname)) {
    expect(url.host, `og:image points at ${url.host}, not ${live.host}. Update index.html after moving domains.`).toBe(live.host);
  }
  const res = await request.get(url.pathname); // relative to the site being checked
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toMatch(/^image\//);
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary_large_image');
  await expect(page.locator('link[rel="icon"]')).toHaveCount(1);
});

test('Python really runs in the browser', async ({ page }) => {
  await page.goto('/practice', { waitUntil: 'networkidle' });
  await page.locator('.jw-nav button', { hasText: 'Sandbox' }).click();
  await page.locator('.cm-content').click();
  await page.keyboard.type('print("live check", 6 * 7)');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.locator('.jw-panel')).toContainText('live check 42', { timeout: 90_000 });
});

test('the grapher draws a curve', async ({ page }) => {
  await page.goto('/explore/graph?expr=x%5E2', { waitUntil: 'networkidle' });
  // The graph is a large SVG. Grid lines are short paths; a plotted curve is one long path of many points.
  // Measured: about 21,000 characters with a curve, about 2,400 without one.
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          let longest = 0;
          for (const svg of Array.from(document.querySelectorAll('svg'))) {
            const r = svg.getBoundingClientRect();
            if (r.width < 400 || r.height < 300) continue;
            for (const path of Array.from(svg.querySelectorAll('path'))) longest = Math.max(longest, (path.getAttribute('d') ?? '').length);
          }
          return longest;
        }),
      { message: 'no curve was drawn on the graph', timeout: 20_000 }
    )
    .toBeGreaterThan(8000);
});

test('nothing runs off the side of a phone screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ['/', '/learn', '/learn/formulas', '/dashboard', '/practice', '/explore/geometry']) {
    await page.goto(path, { waitUntil: 'networkidle' });
    await page.waitForTimeout(700);
    const bad = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const root = document.querySelector('#root > div')!;
      const out: string[] = [];
      for (const el of root.querySelectorAll('*')) {
        const b = el.getBoundingClientRect();
        if (b.width < 2 || b.right <= vw + 1) continue;
        let p = el.parentElement;
        let clipped = false;
        while (p && p !== root) {
          const o = getComputedStyle(p).overflowX;
          if (o === 'auto' || o === 'scroll' || o === 'hidden') { clipped = true; break; }
          p = p.parentElement;
        }
        if (!clipped && getComputedStyle(el).position !== 'fixed') out.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ').slice(0, 3).join('.')}`);
      }
      return out.slice(0, 3);
    });
    expect(bad, `${path} has content wider than a 390px screen`).toEqual([]);
  }
});

test('no serious accessibility violations on the main pages', async ({ page }) => {
  for (const path of ['/', '/login', '/learn/formulas', '/practice']) {
    await page.goto(path, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1200);
    await page.addScriptTag({ content: AXE });
    const found = await page.evaluate(async () => {
      const r = await (window as any).axe.run(document, { resultTypes: ['violations'] });
      return r.violations.filter((v: any) => ['serious', 'critical'].includes(v.impact)).map((v: any) => `${v.id}: ${v.nodes.map((n: any) => n.target.join(' ')).join(', ')}`);
    });
    expect(found, `${path}`).toEqual([]);
  }
});

for (const [label, provider] of [['Continue with Google', 'google'], ['Continue with GitHub', 'github']] as const) {
  test(`${provider} sign-in returns to this site, not localhost`, async ({ page, baseURL }) => {
    await page.goto('/login?next=%2Fdashboard', { waitUntil: 'networkidle' });
    const button = page.getByRole('button', { name: label });
    test.skip((await button.count()) === 0, 'Accounts are not switched on in this build');

    const authorize = page.waitForRequest((r) => r.url().includes('/auth/v1/authorize'));
    await page.route('**/auth/v1/authorize**', (route) => route.abort()); // read the request; do not leave for the provider
    await button.click();
    const url = new URL((await authorize).url());
    expect(url.searchParams.get('provider')).toBe(provider);
    const back = new URL(url.searchParams.get('redirect_to') ?? 'about:blank');
    expect(back.origin, `the return address is ${back.origin}. In Supabase set Site URL and Redirect URLs to ${baseURL}`).toBe(new URL(baseURL!).origin);
    expect(back.pathname).toBe('/login');
  });
}
