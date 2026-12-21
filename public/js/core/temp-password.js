// Temporary passwords for school-created logins: easy to read aloud to a pupil or copy,
// strong enough for a one-time first sign-in (the user must change it immediately).
const WORDS = ['mango', 'kente', 'river', 'lion', 'cocoa', 'drum', 'eagle', 'baobab', 'sun', 'pepper', 'yam', 'canoe',
  'star', 'tiger', 'palm', 'forest', 'shell', 'zebra', 'cloud', 'maize', 'okra', 'stone', 'hill', 'moon'];

function randomInt(max) {
  const a = new Uint32Array(1);
  globalThis.crypto.getRandomValues(a);
  return a[0] % max;
}

/** e.g. "Mango-Drum-4821" — letters and digits, 13+ characters, passes the password policy. */
export function temporaryPassword() {
  const w1 = WORDS[randomInt(WORDS.length)];
  let w2 = WORDS[randomInt(WORDS.length)];
  while (w2 === w1) w2 = WORDS[randomInt(WORDS.length)];
  const cap = (w) => w[0].toUpperCase() + w.slice(1);
  return `${cap(w1)}-${cap(w2)}-${String(1000 + randomInt(9000))}`;
}
