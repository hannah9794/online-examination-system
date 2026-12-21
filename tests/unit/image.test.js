import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dataUrlBytes, fitWithin, sniffType } from '../../public/js/core/image.js';

test('image helpers: size of a data URL, scaling, and file-type sniffing', () => {
  const b64 = Buffer.from('hello world!!').toString('base64'); // 13 bytes, one "=" of padding
  assert.equal(dataUrlBytes(`data:image/png;base64,${b64}`), 13);
  assert.deepEqual(fitWithin(4000, 3000), { width: 1024, height: 768 });
  assert.deepEqual(fitWithin(300, 200), { width: 300, height: 200 });
  assert.deepEqual(fitWithin(10, 5000), { width: 2, height: 1024 });
  assert.equal(sniffType([0x89, 0x50, 0x4e, 0x47, 0x0d]), 'image/png');
  assert.equal(sniffType([0xff, 0xd8, 0xff, 0xe0]), 'image/jpeg');
  assert.equal(sniffType([...Buffer.from('RIFF'), 0, 0, 0, 0, ...Buffer.from('WEBP')]), 'image/webp');
  assert.equal(sniffType([...Buffer.from('<svg xmlns=')]), null, 'SVG is refused');
  assert.equal(sniffType([...Buffer.from('GIF89a')]), null);
});
