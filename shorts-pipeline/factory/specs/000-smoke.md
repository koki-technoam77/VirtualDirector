# Spec 000-smoke

## User story
As an operator of the app, I want a /health page that shows "ok" and the build time so that I can quickly confirm the app is up and see which build is running.

## Acceptance criteria
1. Given the app source, When a file `app/health/page.tsx` is inspected, Then it exists and default-exports a React component, so that the route `/health` is served by the Next.js App Router.
2. Given the /health page is rendered, When its output is read, Then it contains the exact text `ok`.
3. Given the app is built, When the /health page is rendered, Then it shows a build time as an ISO 8601 UTC timestamp (e.g. `2026-12-05T09:30:00.000Z`) that was captured at build time, not at request time.
4. Given a helper `getBuildTime()` exported from `lib/app-info.ts`, When it is called more than once in the same process, Then it returns the same string each time, and that string is a valid ISO 8601 date (`new Date(value).toISOString() === value`).
5. Given a vitest unit test in `lib/app-info.test.ts`, When `npm test` runs, Then it verifies criterion 4 and passes alongside the existing `appName` test.
6. Given the project, When `npm run build` runs, Then it completes without TypeScript or lint errors and `/health` appears in the list of generated routes.
7. Given the existing home page, When `app/page.tsx` is rendered, Then it is unchanged in behavior.

## Out of scope
- JSON/API health endpoint (e.g. `/api/health`)
- Checks of databases or other dependencies
- Styling, layout design, or localization
- Git commit hash or version number display
- Authentication or access control for the page
