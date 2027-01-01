// Zero-dependency ZIP/CRC32 builder for .docx and .epub export, and a reader for importing .docx.

/* ==========================================================================
   8. ZERO-DEPENDENCY UTF-8 CRC32/ZIP BUILDER FOR REAL .DOCX & .EPUB
   ========================================================================== */
export const CRC_TBL = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1); t[i] = c >>> 0; }
  return t;
})();

export function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC_TBL[(c ^ u8[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

export function buildZipBytes(files) {
  const enc = new TextEncoder(), loc = [], cen = []; let off = 0;
  files.forEach(f => {
    const nb = enc.encode(f.name), db = typeof f.data === 'string' ? enc.encode(f.data) : f.data, crc = crc32(db);
    const lh = new Uint8Array(30 + nb.length), lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true);
    lv.setUint16(10, 0x0000, true); lv.setUint16(12, 0x0021, true);
    lv.setUint32(14, crc, true); lv.setUint32(18, db.length, true); lv.setUint32(22, db.length, true); lv.setUint16(26, nb.length, true);
    lh.set(nb, 30); loc.push(lh, db);
    const ch = new Uint8Array(46 + nb.length), cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true);
    cv.setUint16(12, 0x0000, true); cv.setUint16(14, 0x0021, true);
    cv.setUint32(16, crc, true); cv.setUint32(20, db.length, true); cv.setUint32(24, db.length, true); cv.setUint16(28, nb.length, true); cv.setUint32(42, off, true);
    ch.set(nb, 46); cen.push(ch); off += lh.length + db.length;
  });
  const cSz = cen.reduce((s, a) => s + a.length, 0), eocd = new Uint8Array(22), ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true); ev.setUint32(12, cSz, true); ev.setUint32(16, off, true);
  const out = new Uint8Array(off + cSz + 22);
  let pos = 0;
  loc.forEach(p => { out.set(p, pos); pos += p.length; });
  cen.forEach(p => { out.set(p, pos); pos += p.length; });
  out.set(eocd, pos);
  return out;
}

export function buildZip(files) { return new Blob([buildZipBytes(files)], { type: 'application/zip' }); }

// The files inside a zip: { names, text(name) }. Throws if it isn't one. text() gives '' for a
// file that isn't there, and throws past MOST, so a small file can't unpack to fill the memory.
const MOST = 120e6;
export function readZip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), dec = new TextDecoder(), at = new Map();
  let end = bytes.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) { end--; if (bytes.length - end > 66000) end = -1; }
  if (end < 0) throw new Error('not a zip');
  let pos = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    if (v.getUint32(pos, true) !== 0x02014b50) throw new Error('damaged zip');
    const len = v.getUint16(pos + 28, true), name = dec.decode(bytes.subarray(pos + 46, pos + 46 + len));
    at.set(name, { locked: v.getUint16(pos + 8, true) & 1, how: v.getUint16(pos + 10, true), size: v.getUint32(pos + 20, true), start: v.getUint32(pos + 42, true) });
    pos += 46 + len + v.getUint16(pos + 30, true) + v.getUint16(pos + 32, true);
  }
  return {
    names: [...at.keys()],
    async text(name) {
      const f = at.get(name); if (!f) return '';
      if (f.locked || (f.how !== 0 && f.how !== 8)) throw new Error('locked zip');
      const from = f.start + 30 + v.getUint16(f.start + 26, true) + v.getUint16(f.start + 28, true), packed = bytes.subarray(from, from + f.size);
      if (f.how === 0) return dec.decode(packed);
      const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), parts = [];
      for (let total = 0; ;) {
        const { done, value } = await reader.read(); if (done) break;
        total += value.length; if (total > MOST) { void reader.cancel(); throw new Error('too large'); }
        parts.push(value);
      }
      return new Blob(parts).text();
    }
  };
}
