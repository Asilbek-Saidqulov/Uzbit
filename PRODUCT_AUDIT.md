# Uzbit product audit and transformation notes

## Product identity

Uzbit is an interactive learning environment for mathematics and computer science. Its core value is learning by doing: students read a concept, manipulate an example, write or change code, run it, inspect the result, and use that feedback to make progress.

It should not be treated as a generic SaaS dashboard. The dashboard is a return point; the learning environments are the product.

## Existing product architecture

### Application shell and routes

- `/` — public introduction and interactive product preview.
- `/dashboard` — learner overview, recommendations, activity and progress.
- `/login`, `/signup`, `/u/:username` — authentication and public profile.
- `/learn`, `/learn/:track/:lesson`, `/learn/formulas` — mathematics learning paths, lessons and reference.
- `/explore/graph`, `/explore/geometry`, `/explore/3d` — interactive mathematics tools.
- `/practice` — coding area containing Problems, Lessons and Sandbox.

The app is a React 19 + TypeScript + Vite SPA. `src/App.tsx` owns the route-level shell; `src/lib/routes.ts` resolves routes; `src/lib/navGroups.ts` defines primary navigation; `src/components/Breadcrumb.tsx` defines the section trail.

### Coding environment

The coding experience is already a real subsystem rather than a static mockup:

- `src/judge/JudgeWorkspace.tsx` owns the Problems / Lessons / Sandbox navigation, selected problem, language, draft and workspace state.
- `ProblemList.tsx` provides search, difficulty filters, status and a recommended next problem.
- `LearnPanel.tsx` contains coding lessons, algorithm explanations and a technique guide.
- `SolveView.tsx` composes the problem statement, CodeMirror editor, terminal, custom input, test results and submission history.
- `CodeEditor.tsx` provides language-aware editing and diagnostic markers.
- `Terminal.tsx` preserves stdout/stderr order and links diagnostic locations back to the editor.
- `src/judge/engine/` contains the execution, judging, diagnostics and harness logic.

The supported languages are Python, JavaScript, TypeScript, C++17 and Rust. Python/JavaScript/TypeScript use a browser worker; C++ and Rust use the `/api/judge0` proxy when configured. The proxy keeps the RapidAPI key server-side and validates language, source size, input size and CPU limits.

### Learning and progress

- Mathematics lessons are defined in `src/data/mathLessons.ts` and their progress is stored by `src/lib/ProgressProvider.tsx`.
- Coding problems and attempts are defined/stored under `src/judge/` and contribute to the learner dashboard.
- Local browser progress can be synchronized to Supabase when configured.
- Coding lesson content exists in `src/judge/data/lessons.ts`; however, the current progress model visibly tracks coding problem attempts, not completion/mastery of those coding lessons.

## What should be preserved

1. The Press Proof visual direction: paper for reading, night for instruments and code.
2. The dedicated coding workspace and its distinct editor/terminal layout.
3. Five-language support, per-problem language availability and saved drafts.
4. Real execution and judging feedback; no fake compiler output or placeholder success states.
5. Diagnostic navigation from terminal/compiler output to the relevant editor location.
6. Local-first progress with optional Supabase synchronization.
7. Existing mathematics tools and learning content; the product is both mathematics and computer science, not a coding-only rewrite.

## First-pass weaknesses and risks

### Product experience

- The coding route previously inherited the generic page-content wrapper and an additional page-introduction block before the workspace. That consumed vertical space and made the editor/terminal feel like a feature embedded in a normal content page rather than a primary working environment.
- The global navigation called this area “Practice”, even though it contains a problem set, lessons and a sandbox. “Coding” communicates the actual destination more accurately.
- Coding lesson completion is not currently represented in the shared progress model. Avoid displaying lesson mastery or completion metrics until the data model and interaction are implemented.
- The code workspace has a distinct local navigation system. Keep its Problems / Lessons / Sandbox structure local to the coding environment instead of flattening every item into global navigation.

### Engineering and deployment

- The project is primarily a static Vite SPA, but C++/Rust execution depends on a server-side `/api/judge0` function and server environment variables. A static host alone does not provide this endpoint; deployment documentation should make that distinction explicit.
- The Judge0 proxy validates payload size, language and CPU time and does not expose the RapidAPI key to the browser. The inspected proxy does not implement per-user/IP rate limiting. Configure provider quotas and an edge/server rate limit before opening unrestricted public access.
- C++/Rust execution is unavailable unless `JUDGE0_RAPIDAPI_KEY` and `JUDGE0_RAPIDAPI_HOST` are configured on the server. The frontend already has an unavailable-service state; preserve it.
- `SECURITY_CHANGES.md` refers to a `server.ts` and Express endpoints that are not present in the supplied repository snapshot. Treat that document as historical notes, not proof that those server routes ship in this version.
- `VISUAL_CHANGES.md` describes an earlier indigo/cyan/emerald/amber palette, while `DESIGN.md` and the current token system describe Press Proof's paper/night and vermilion direction. The latter is the current design source of truth; update or archive stale design notes when doing a broader documentation pass.

## Implemented in this pass

1. The coding route no longer uses the generic constrained content container. It receives a full-width main region so the editor, statement and terminal can use the available working area.
2. Removed the redundant outer “Coding practice” page-introduction block; the coding environment now owns its own page heading and section navigation.
3. Renamed the global destination from “Practice” to “Coding”.
4. Updated the coding breadcrumb to “Coding / Workspace”.
5. Updated the corresponding breadcrumb and navigation browser tests to reflect the new product language.

These changes are intentionally narrow: they improve the coding environment's hierarchy without rewriting the judge, changing route URLs, removing features or changing the execution model.

## Verification status

- Source files and route/component relationships were inspected.
- `npm ci --ignore-scripts --no-audit --no-fund` did not complete within the available execution window; the dependency directory was not populated.
- Therefore type-checking, unit tests, Playwright tests and a production build were **not run** in this environment. Do not treat this pass as a verified production release.

## Recommended next engineering stages

1. Run `npm ci`, `npm run lint`, `npm test`, `npm run build` and `npm run test:e2e` in a network-enabled environment.
2. Add browser-level checks for the full-width coding workspace at laptop, tablet and phone sizes, including the fixed mobile navigation overlap.
3. Design a real coding curriculum progression model: lesson viewed, exercise attempted, exercise passed and mastery criteria. Sync it through the existing progress provider only after the data model is defined.
4. Organize the coding problem set into a deliberate beginner-to-advanced sequence, with prerequisite relationships and clear next steps.
5. Add server-side rate limiting and provider quotas to the Judge0 proxy before public scale.
6. Verify Supabase RLS, OAuth redirects and Judge0 configuration on the deployed domain using real project credentials.
7. Reconcile stale documentation and ensure the deployment guide distinguishes static assets from serverless execution dependencies.
