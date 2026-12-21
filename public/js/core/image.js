// Image preparation for image-based questions (decision D4: no Cloud Storage).
// The browser re-draws the picture on a <canvas>, which strips metadata and anything
// embedded in the file, scales it to at most 1024 px and re-encodes it as WebP or JPEG
// small enough for the Security Rules (≤ 256 KiB of image data in the media document).

export const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
export const MAX_INPUT_BYTES = 10 * 1024 * 1024;
export const MAX_SIDE = 1024;
export const MAX_BYTES = 240 * 1024; // under the rules' 262,144-byte limit
const MAX_DATA_URL = 359_000; // rules: dataUrl.size() <= 360000

/** Decoded size of a base64 data URL. */
export function dataUrlBytes(dataUrl) {
  const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - pad;
}

/** Scale (w, h) to fit inside max × max, keeping the aspect ratio. */
export function fitWithin(w, h, max = MAX_SIDE) {
  const s = Math.min(1, max / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)) };
}

/** Checks the first bytes so a renamed file (for example an SVG called .png) is refused. */
export function sniffType(bytes) {
  const b = bytes;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return null;
}

const fail = (message) => Object.assign(new Error(message), { userMessage: message });

/**
 * Re-encode a File. Resolves to { dataUrl, width, height, bytes }; rejects with a userMessage.
 * Browser only.
 */
export async function prepareImage(file) {
  if (!file) throw fail('Choose a picture.');
  if (file.size > MAX_INPUT_BYTES) throw fail('The picture is larger than 10 MB. Choose a smaller one.');
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const kind = sniffType(head);
  if (!kind || !ACCEPTED_TYPES.includes(file.type || kind)) throw fail('Use a PNG, JPEG or WebP picture. Other formats (such as SVG) are not accepted.');

  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw fail('This picture could not be read. Try another file.');
  }
  let { width, height } = fitWithin(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');

  for (let attempt = 0; attempt < 6; attempt++) {
    canvas.width = width;
    canvas.height = height;
    ctx.fillStyle = '#ffffff'; // transparent areas become white (JPEG has no transparency)
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    for (const quality of [0.85, 0.72, 0.6, 0.48]) {
      let url = canvas.toDataURL('image/webp', quality);
      if (!url.startsWith('data:image/webp')) url = canvas.toDataURL('image/jpeg', quality);
      const bytes = dataUrlBytes(url);
      if (bytes <= MAX_BYTES && url.length <= MAX_DATA_URL) {
        bitmap.close?.();
        return { dataUrl: url, width, height, bytes };
      }
    }
    ({ width, height } = fitWithin(width, height, Math.round(Math.max(width, height) * 0.75)));
  }
  bitmap.close?.();
  throw fail('This picture is too detailed to store. Crop it or use a simpler picture.');
}
