// Minimal parser for Netlify's _headers file, shared by the dev server and tests.
// Supports exact paths, "/*" and "/prefix/*" patterns, which is all BSEMS uses.

/** @returns {{pattern: string, headers: [string, string][]}[]} */
export function parseHeadersFile(text) {
  const rules = [];
  let current = null;
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    if (!/^\s/.test(raw)) {
      current = { pattern: raw.trim(), headers: [] };
      rules.push(current);
    } else if (current) {
      const i = raw.indexOf(':');
      if (i > 0) current.headers.push([raw.slice(0, i).trim(), raw.slice(i + 1).trim()]);
    }
  }
  return rules;
}

export function matches(pattern, path) {
  if (pattern.endsWith('/*')) return path.startsWith(pattern.slice(0, -1));
  return pattern === path;
}

/** Headers that apply to a request path (later rules override earlier ones). */
export function headersFor(rules, path) {
  const out = new Map();
  for (const r of rules) if (matches(r.pattern, path)) for (const [k, v] of r.headers) out.set(k, v);
  return out;
}

/** Parse a CSP string into a Map of directive -> list of sources. */
export function parseCsp(csp) {
  const map = new Map();
  for (const part of csp.split(';')) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (name) map.set(name, values);
  }
  return map;
}
