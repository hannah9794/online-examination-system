// CSV export (RFC 4180) with spreadsheet formula-injection protection.
// Pure functions except download(); unit-tested in Node.

/** Cells starting with = + - @ (or tab/CR) are prefixed with ' so spreadsheets show them as text. */
export function csvCell(value) {
  if (value === null || value === undefined) return '';
  let s = value instanceof Date ? value.toISOString() : String(value);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * @param {object[]} rows
 * @param {{ label: string, value: (row) => any }[]} columns
 * @returns {string} CSV text with a header row and CRLF line endings
 */
export function toCsv(rows, columns) {
  const lines = [columns.map((c) => csvCell(c.label)).join(',')];
  for (const row of rows) lines.push(columns.map((c) => csvCell(c.value(row))).join(','));
  return lines.join('\r\n') + '\r\n';
}

/** Safe file name: letters, digits, dot, dash, underscore. */
export function fileName(base, ext) {
  const clean = String(base).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'export';
  return `${clean}.${ext}`;
}

/** Offer text as a download (browser only). A BOM helps Excel read UTF-8 names correctly. */
export function download(name, text, type = 'text/csv') {
  const blob = new Blob([type === 'text/csv' ? '\ufeff' : '', text], { type: `${type};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
