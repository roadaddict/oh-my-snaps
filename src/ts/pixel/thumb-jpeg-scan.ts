export function scanEmbeddedJpegs(u: Uint8Array, maxSegments = 4): Uint8Array[] {
  const starts: number[] = [];
  for (let i = 0; i < u.length - 3; i++) {
    if (u[i] === 0xff && u[i + 1] === 0xd8 && u[i + 2] === 0xff) {
      starts.push(i);
    }
  }
  const segs = starts
    .map((a, k) => ({ a, b: k + 1 < starts.length ? starts[k + 1] : u.length }))
    .sort((x, y) => y.b - y.a - (x.b - x.a))
    .slice(0, Math.max(0, maxSegments));
  const out: Uint8Array[] = [];
  for (const g of segs) {
    let e = g.b;
    while (e > g.a + 2 && !(u[e - 2] === 0xff && u[e - 1] === 0xd9)) {
      e--;
    }
    if (e > g.a + 2) {
      out.push(u.subarray(g.a, e));
    }
  }
  return out;
}
