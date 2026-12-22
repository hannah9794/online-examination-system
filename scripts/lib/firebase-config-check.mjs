// Checks the public Firebase web-app config before a deployment. Pure; unit-tested.

/** @returns {string[]} problems (empty when the config looks right) */
export function configProblems(cfg) {
  const out = [];
  const v = (k) => String(cfg?.[k] ?? '');
  for (const k of ['apiKey', 'authDomain', 'projectId', 'appId']) {
    if (!v(k) || v(k).includes('REPLACE_ME')) out.push(`${k} is not filled in yet.`);
  }
  if (out.length) return out;
  if (!/^AIza[0-9A-Za-z_-]{35}$/.test(v('apiKey'))) out.push('apiKey does not look like a Firebase web API key (it starts with "AIza" and has 39 characters).');
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(v('projectId'))) out.push('projectId does not look like a Firebase project ID (6–30 lowercase letters, digits and hyphens).');
  if (v('projectId').startsWith('demo-')) out.push('projectId starts with "demo-", which is reserved for the local emulators.');
  if (v('authDomain') !== `${v('projectId')}.firebaseapp.com`) out.push(`authDomain should be "${v('projectId')}.firebaseapp.com".`);
  if (!/^1:\d+:web:[0-9a-f]+$/.test(v('appId'))) out.push('appId does not look like a Firebase web app ID (for example 1:1234567890:web:abc123).');
  return out;
}
