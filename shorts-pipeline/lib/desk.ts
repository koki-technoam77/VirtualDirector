// The HTTP API for the teammates' app (`/api/shorts`).
export function isApiEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.DESK_ENABLED === "1";
}

// The editor-desk pages have no login, so they stay off whenever the API is protected by a
// token (that is, on Cloud Run): only the token-checked API and the rendered files are served.
export function isDeskEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return isApiEnabled(env) && !env.PIPELINE_TOKEN;
}
