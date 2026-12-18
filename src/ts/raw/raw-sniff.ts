export interface CameraDcpRule {
  test: RegExp;
  model: RegExp;
  prefix: string;
}

export const CAMERA_DCP_PREFIXES: CameraDcpRule[] = [
  { test: /panasonic/i, model: /dc-s9/i, prefix: 'Panasonic DC-S9' },
  { test: /sony/i, model: /dsc-rx100m5/i, prefix: 'Sony DSC-RX100M5' },
];

export function rawSniffMakeModel(bytes: Uint8Array): { make: string; model: string } | null {
  try {
    const n = bytes.length;
    if (n < 32) return null;
    const str = (o: number, len: number) => {
      let s = '';
      for (let i = 0; i < len && o + i < n; i++) {
        const c = bytes[o + i];
        if (!c) break;
        s += String.fromCharCode(c);
      }
      return s.trim();
    };
    if (str(0, 15) === 'FUJIFILMCCD-RAW') return { make: 'FUJIFILM', model: str(0x1c, 32) };
    const le = bytes[0] === 0x49 && bytes[1] === 0x49;
    if (!le && !(bytes[0] === 0x4d && bytes[1] === 0x4d)) return null;
    const d = new DataView(bytes.buffer, bytes.byteOffset, n);
    let make: string | null = null;
    let model: string | null = null;
    const seen = new Set<number>();
    const walk = (off: number, depth: number) => {
      if (depth > 4 || !off || seen.has(off) || off + 2 > n || (make && model)) return;
      seen.add(off);
      const cnt = d.getUint16(off, le);
      if (cnt > 1000) return;
      const next: number[] = [];
      for (let i = 0; i < cnt; i++) {
        const e = off + 2 + 12 * i;
        if (e + 12 > n) return;
        const tag = d.getUint16(e, le);
        const typ = d.getUint16(e + 2, le);
        const c = d.getUint32(e + 4, le);
        const v = c > 4 ? d.getUint32(e + 8, le) : e + 8;
        if (typ === 2 && (tag === 271 || tag === 272) && c < 256 && v + c <= n) {
          const s = str(v, c);
          if (tag === 271 && make == null) make = s;
          else if (tag === 272 && model == null) model = s;
        } else if ((tag === 330 || tag === 34665) && (typ === 4 || typ === 13)) {
          for (let k = 0; k < c && k < 8; k++) {
            const p = c > 1 ? v + 4 * k : e + 8;
            if (p + 4 <= n) next.push(d.getUint32(p, le));
          }
        }
      }
      if (off + 2 + 12 * cnt + 4 <= n) next.push(d.getUint32(off + 2 + 12 * cnt, le));
      for (const o of next) walk(o, depth + 1);
    };
    walk(d.getUint32(4, le), 0);
    return make && model ? { make, model } : null;
  } catch {
    return null;
  }
}

export function rawSniffRulesOutBundledDcp(sn: { make?: string; model?: string } | null | undefined): boolean {
  if (!sn || !sn.make || !sn.model) return false;
  return !CAMERA_DCP_PREFIXES.some((c) => c.model.test(sn.model!) || c.model.test(sn.make + ' ' + sn.model));
}
