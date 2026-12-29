// Zero-dependency ZIP/CRC32 builder for .docx and .epub export.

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
