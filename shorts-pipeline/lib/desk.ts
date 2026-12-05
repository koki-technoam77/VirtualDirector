export function isDeskEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.DESK_ENABLED === "1";
}
