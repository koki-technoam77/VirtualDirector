export const appName = "c0mpiled15";

// Captured once when the module is first evaluated (at build time for the prerendered /health page).
const buildTime = new Date().toISOString();

export function getBuildTime(): string {
  return buildTime;
}
