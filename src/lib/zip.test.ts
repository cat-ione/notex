import { describe, expect, it } from 'vitest';
import { crc32, unzip, zip } from './zip';

const enc = new TextEncoder(), dec = new TextDecoder();

describe('zip', () => {
  it('reads back what it writes, names in any script', async () => {
    const files = [
      { name: 'Gruppen über ℤ.ntx', data: enc.encode('{"format":"notex"}') },
      { name: 'empty.ntx', data: new Uint8Array() },
    ];
    const back = await unzip(zip(files));
    expect(back.map((f) => [f.name, dec.decode(f.data)])).toEqual([
      ['Gruppen über ℤ.ntx', '{"format":"notex"}'],
      ['empty.ntx', ''],
    ]);
  });

  it('checksums as zip does', () => {
    expect(crc32(enc.encode('123456789')).toString(16)).toBe('cbf43926');
  });

  it('reads deflated files, as other programs write them', async () => {
    const text = 'a note '.repeat(50);
    const packed = await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer();
    // a stored zip of one file, then made deflated by hand
    const z = zip([{ name: 'a.ntx', data: new Uint8Array(packed) }]);
    const v = new DataView(z.buffer);
    v.setUint16(8, 8, true); // (local header: deflated)
    const dir = z.length - 22 - (46 + 5);
    v.setUint16(dir + 10, 8, true);
    v.setUint32(dir + 16, crc32(enc.encode(text)), true);
    v.setUint32(dir + 24, text.length, true);
    const [f] = await unzip(z);
    expect(dec.decode(f.data)).toBe(text);
  });

  it('a damaged file is said to be, and the others are read', async () => {
    const z = zip([{ name: 'a.ntx', data: enc.encode('one') }, { name: 'b.ntx', data: enc.encode('two') }]);
    z[30 + 5] ^= 1; // (the first file's first letter)
    const got = await unzip(z);
    expect(got.map((f) => [f.name, dec.decode(f.data), !!f.bad])).toEqual([['a.ntx', '', true], ['b.ntx', 'two', false]]);
  });

  it('a zip that unpacks to more than notex reads is refused, as it unpacks, whatever it says', async () => {
    const text = '0'.repeat(100_000);
    const packed = await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer();
    const z = zip([{ name: 'a.ntx', data: new Uint8Array(packed) }]);
    const v = new DataView(z.buffer);
    v.setUint16(8, 8, true);
    const dir = z.length - 22 - (46 + 5);
    v.setUint16(dir + 10, 8, true);
    v.setUint32(dir + 16, crc32(enc.encode(text)), true);
    v.setUint32(dir + 24, 10, true); // (it says 10 bytes)
    expect(packed.byteLength).toBeLessThan(1000);
    await expect(unzip(z, 50_000)).rejects.toThrow('more than notex reads');
    expect(dec.decode((await unzip(z, 200_000))[0].data)).toBe(text);
    // (stored files count too, together)
    const stored = zip([{ name: 'a.ntx', data: enc.encode('x'.repeat(600)) }, { name: 'b.ntx', data: enc.encode('y'.repeat(600)) }]);
    await expect(unzip(stored, 1000)).rejects.toThrow('more than notex reads');
  });

  it('says when a file is not a zip', async () => {
    await expect(unzip(enc.encode('not a zip at all, just some text here'))).rejects.toThrow('not a zip file');
  });
});
