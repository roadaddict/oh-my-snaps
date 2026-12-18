export function neutralizeExifOrientation(seg: Uint8Array): Uint8Array {
  try {
    if (seg[0] !== 0xff || seg[1] !== 0xe1) return seg;
    if (seg[4] === 0x68 && seg[5] === 0x74 && seg[6] === 0x74 && seg[7] === 0x70) {
      let t = '';
      for (let i = 0; i < seg.length; i++) t += String.fromCharCode(seg[i]);
      const key = 'tiff:Orientation';
      const copy = seg.slice();
      let hit = false;
      let at = t.indexOf(key);
      while (at >= 0) {
        let j = at + key.length;
        while (j < t.length && (t.charCodeAt(j) < 48 || t.charCodeAt(j) > 57) && j - at < key.length + 8) j++;
        if (t.charCodeAt(j) >= 50 && t.charCodeAt(j) <= 56) {
          copy[j] = 49;
          hit = true;
        }
        at = t.indexOf(key, at + key.length);
      }
      return hit ? copy : seg;
    }
    if (!(seg[4] === 0x45 && seg[5] === 0x78 && seg[6] === 0x69 && seg[7] === 0x66)) return seg;
    const t = 10;
    const le = seg[t] === 0x49 && seg[t + 1] === 0x49;
    const u16 = (o: number) => (le ? seg[o] | (seg[o + 1] << 8) : (seg[o] << 8) | seg[o + 1]);
    const u32 = (o: number) =>
      le
        ? (seg[o] | (seg[o + 1] << 8) | (seg[o + 2] << 16) | (seg[o + 3] << 24)) >>> 0
        : ((seg[o] << 24) | (seg[o + 1] << 16) | (seg[o + 2] << 8) | seg[o + 3]) >>> 0;
    const ifd0 = t + u32(t + 4);
    const n = u16(ifd0);
    for (let e = 0; e < n; e++) {
      const off = ifd0 + 2 + e * 12;
      if (u16(off) === 0x0112) {
        const copy = seg.slice();
        const vo = off + 8;
        if (le) {
          copy[vo] = 1;
          copy[vo + 1] = 0;
        } else {
          copy[vo] = 0;
          copy[vo + 1] = 1;
        }
        return copy;
      }
    }
  } catch {
    // Preserve original metadata segment on malformed inputs.
  }
  return seg;
}
