export function isAiEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.AI_ENABLED === 'true';
}
