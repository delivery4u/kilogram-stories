export function readConfig(env: NodeJS.ProcessEnv) {
  const port = Number(env.PORT ?? '3000');
  if (!/^\d+$/.test(env.PORT ?? '3000') || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
  for (const key of ['DATABASE_URL', 'DIRECT_URL'] as const) {
    try {
      const url = new URL(env[key] ?? '');
      if (!['postgresql:', 'postgres:'].includes(url.protocol) || !url.hostname || url.pathname.length < 2) throw new Error();
    } catch { throw new Error('Invalid ' + key); }
  }
  return { port };
}
