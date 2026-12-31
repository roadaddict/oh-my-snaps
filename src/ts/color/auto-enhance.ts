export interface AutoEnhanceResult {
  exp: number;
  bl: number;
  wh: number;
  temp: number;
  tint: number;
  hi: number;
  sh: number;
  con: number;
  vib: number;
  cla: number;
  deh: number;
}

export const AUTO_FEATURE_NAMES = [
  'expc', 'exp1', 'exp2', 'hlcompr', 'black', 'bright', 'contr', 'ospread',
  'p1', 'p5', 'p25', 'p50', 'p75', 'p95', 'p99', 'logGeo', 'std', 'chroma',
  'clip', 'dark', 'rb', 'gb',
];

export const AUTO_MODEL: {
  version: number;
  labels: string[];
  clamp: Record<string, [number, number]>;
  mu: number[];
  sd: number[];
  W: number[][];
  trainedOn: number;
} = {
  version: 3,
  labels: ['exp', 'hi', 'sh', 'con', 'wh', 'bl', 'vib'],
  clamp: {
    exp: [-60, 60],
    hi: [-100, 40],
    sh: [-40, 100],
    con: [-30, 40],
    wh: [-50, 50],
    bl: [-50, 30],
    vib: [-10, 50],
  },
  mu: [
    0.1767, 0.3502, 0.0152, 15.3132, 0.3421, 3.3986, 22.6916, 0.6462,
    0.0532, 0.0913, 0.1745, 0.2895, 0.4745, 0.7615, 0.8988, -2.7683,
    0.2249, 0.1355, 0.0167, 0.0411, 0.8882, 0.8728,
  ],
  sd: [
    0.3674, 0.516, 0.3288, 19.9977, 0.5863, 3.2884, 2.8164, 0.0563,
    0.0437, 0.0579, 0.0833, 0.1044, 0.1201, 0.1246, 0.0877, 0.6173,
    0.0559, 0.0592, 0.0309, 0.0807, 0.1242, 0.2466,
  ],
  W: [
    [0.7759, 1.4809, 6.7633, 0.091, -5.4337, 1.0089, 0.0519],
    [3.8287, 0.849, 0.0064, -0.2259, -7.1448, 0.1638, 0.0148],
    [0.0644, -1.8529, -1.4611, -0.0336, -0.7952, 0.0077, 0.8118],
    [-0.4504, 1.6335, -1.8227, -0.0086, 0.4897, 0.1246, 0.1404],
    [-0.3637, -0.7517, 2.7656, 0.006, -1.9759, 0.211, 0.1615],
    [0.7466, 3.2694, 3.2097, 0.025, -1.3269, 0.2283, 0.7328],
    [-0.7751, 0.5524, -0.9589, 0.0153, 1.1493, -0.2174, -0.0024],
    [0.7751, -0.5524, 0.9589, -0.0153, -1.1493, 0.2174, 0.0024],
    [1.8348, 3.4367, -1.6976, 0.0722, 5.6241, 0.4679, -1.0856],
    [-2.8334, -4.0102, -3.4463, -0.0574, -9.2215, -2.061, 1.4809],
    [2.9645, 1.5957, -0.8192, 0.1113, 5.8777, 0.5088, -1.5218],
    [1.9932, 4.3394, 4.2, -0.0526, -3.3631, -0.0185, 0.1985],
    [0.3605, 2.9635, 1.7874, 0.135, -2.6668, 1.5047, 0.3116],
    [1.4343, 0.2132, 1.413, -0.0299, -5.8194, 0.2425, 0.9264],
    [-0.321, -2.5241, 3.3852, -0.0079, -2.498, 0.3891, -0.3105],
    [-4.0976, 1.7218, -2.0448, -0.1404, -3.5728, -0.9785, 1.9101],
    [1.4253, -1.0193, -1.7335, -0.1934, -1.7639, -0.3612, -0.687],
    [0.6757, -1.0003, 3.2246, -0.0754, -4.2678, -0.279, -2.1966],
    [-0.3199, -2.9519, -0.2806, -0.081, -0.2742, -0.1193, 0.4878],
    [-0.1928, 1.1957, -3.1125, 0.053, -0.8952, -0.1847, 0.1247],
    [-1.6259, 0.9723, -0.2079, 0.08, 0.7008, 0.4069, -0.2755],
    [3.6457, -0.0048, 1.6948, -0.0454, -3.3837, 0.5681, -1.2118],
    [7.718, -53.363, 33.6356, 2.9487, 7.8131, -8.0022, 24.6716],
  ],
  trainedOn: 563,
};

const cl = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = cl((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
const softDead = (v: number, dz: number): number => (
  Math.abs(v) <= dz ? 0 : Math.sign(v) * (Math.abs(v) - dz)
);
const s2l = (c: number): number => (
  c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
);

export function autoEnhanceRules(data: ArrayLike<number>): AutoEnhanceResult {
  const n = data.length >> 2;
  if (n <= 0) {
    return { exp: 0, bl: 0, wh: 0, temp: 0, tint: 0, hi: 0, sh: 0, con: 0, vib: 0, cla: 0, deh: 0 };
  }

  const lin = new Float32Array(n);
  const sl = new Float32Array(n);
  const mxArr = new Float32Array(n);

  let logSum = 0;
  let satSum = 0;
  let vividN = 0;
  let skinN = 0;
  let coolHazeN = 0;
  let hiZoneN = 0;

  // Linear-light neutral & bright-anchor accumulators + log-chroma consistency variance
  let allR = 0;
  let allG = 0;
  let allB = 0;
  let allW = 0;
  let allCnt = 0;
  let brR = 0;
  let brG = 0;
  let brB = 0;
  let brW = 0;
  let brCnt = 0;
  let lrbSum = 0;
  let lrbSq = 0;

  for (let i = 0; i < n; i++) {
    const r = data[i * 4] / 255;
    const g = data[i * 4 + 1] / 255;
    const b = data[i * 4 + 2] / 255;
    const rl = s2l(r);
    const gl = s2l(g);
    const bl = s2l(b);
    const y = 0.2126 * rl + 0.7152 * gl + 0.0722 * bl;
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    const ch = mx - mn;
    const sv = mx > 1e-4 ? ch / mx : 0;

    lin[i] = y;
    sl[i] = l;
    mxArr[i] = mx;
    logSum += Math.log(y + 1e-4);
    satSum += sv;
    if (sv > 0.60 && l > 0.12) vividN++;
    if (l > 0.82) hiZoneN++;

    // Tight YCbCr + RGB portrait skin locus (rejects brick/stone better than wide HSV orange)
    const cb = 128 - 43.027 * r - 84.473 * g + 127.5 * b;
    const cr = 128 + 127.5 * r - 106.765 * g - 20.735 * b;
    if (
      r > 0.35 && g > 0.16 && b > 0.08
      && r > g && g > b && (r - g) > 0.05 && (r - b) > 0.11
      && sv < 0.56 && cb >= 77 && cb <= 126 && cr >= 134 && cr <= 172
    ) {
      skinN++;
    }

    // Cool atmospheric haze (excludes warm/neutral white indoor walls)
    if (l > 0.35 && l < 0.86 && sv > 0.05 && sv < 0.30 && b > r + 0.015) {
      coolHazeN++;
    }

    // Strict relative-saturation neutral sampling (rejects dark foliage & clipped highlights)
    if (l > 0.16 && l < 0.93 && mx < 0.97 && sv < 0.30) {
      const wSat = Math.pow(1 - sv / 0.30, 2);
      const w = wSat * (0.3 + 1.4 * l * l);
      allR += rl * w;
      allG += gl * w;
      allB += bl * w;
      allW += w;
      allCnt++;
      const lrb = Math.log((bl + 1e-4) / (rl + 1e-4));
      lrbSum += lrb * w;
      lrbSq += lrb * lrb * w;
      if (l >= 0.58) {
        brR += rl * w;
        brG += gl * w;
        brB += bl * w;
        brW += w;
        brCnt++;
      }
    }
  }

  const sL = Float32Array.from(lin).sort();
  const sS = Float32Array.from(sl).sort();
  const sM = Float32Array.from(mxArr).sort();
  const q = (a: Float32Array, p: number) => a[Math.min(n - 1, Math.floor(n * p))];

  const p01 = q(sS, 0.01);
  const p05 = q(sS, 0.05);
  const p25 = q(sS, 0.25);
  const p50 = q(sS, 0.50);
  const p75 = q(sS, 0.75);
  const p95 = q(sS, 0.95);
  const p99 = q(sS, 0.99);
  const linGeo = Math.exp(logSum / n);
  const linP50 = q(sL, 0.50);
  const mxP99 = q(sM, 0.99);
  const mxP995 = q(sM, 0.995);
  const mxLinP995 = s2l(mxP995);

  const spread = p95 - p05;
  const midSpread = p75 - p25;
  const avgSat = satSum / n;
  const vividFrac = vividN / n;
  const skinFrac = skinN / n;
  const coolHazeFrac = coolHazeN / n;
  const drRatio = mxP99 / Math.max(0.06, p50);

  // Continuous scene descriptors
  const nightKey = smoothstep(0.32, 0.18, p50) * smoothstep(0.68, 0.84, mxP99) * smoothstep(2.6, 4.2, drRatio);
  const highKey = smoothstep(0.52, 0.64, p50) * smoothstep(0.22, 0.10, p05);
  const portraitW = smoothstep(0.03, 0.14, skinFrac);

  // 1. Subtle scene-aware exposure (deadzone + partial adaptation + night & peak headroom guards)
  const key = Math.max(0.003, 0.5 * linGeo + 0.5 * linP50);
  const baseTarget = 0.175 + highKey * (cl(key, 0.175, 0.34) - 0.175);
  const rawStops = Math.log2(baseTarget / key);
  const absRaw = Math.abs(rawStops);
  let stops = Math.sign(rawStops) * (
    absRaw <= 0.32
      ? absRaw * 0.22
      : 0.32 * 0.22 + (absRaw - 0.32) * 0.58
  );
  if (nightKey > 0.01 && stops > 0) {
    stops *= 1 - 0.88 * nightKey;
  }
  if (stops < 0 && p05 < 0.18 && p95 < 0.96) {
    stops *= 0.35;
  }
  if (stops > 0 && mxLinP995 > 0.005) {
    const headroom = Math.max(0, Math.log2(0.96 / mxLinP995) + 0.22);
    stops = Math.min(stops, headroom);
  }
  stops = cl(stops, -1.25, 1.50);
  const exp = Math.round(stops * 20);

  // 2. Post-exposure highlight pressure & shadow crush
  const gain = Math.pow(2, stops);
  let clipN = 0;
  let darkN = 0;
  for (let i = 0; i < n; i++) {
    const v = Math.min(1, lin[i] * gain);
    const mv = Math.min(1, s2l(mxArr[i]) * gain);
    if (v > 0.82 || mv > 0.88 || sl[i] > 0.94) clipN++;
    if (v < 0.005) darkN++;
  }
  const clipFrac = clipN / n;
  const darkFrac = darkN / n;

  let hiRaw = -(clipFrac * 105 + Math.max(0, hiZoneN / n - 0.18) * 14);
  if (clipFrac > 0.012 && hiRaw > -6) hiRaw = -6;
  const hi = Math.round(cl(hiRaw, -45, 0));

  let shRaw = darkFrac * 88;
  if (darkFrac > 0.015 && darkFrac < 0.10) shRaw = Math.max(shRaw, 4 + darkFrac * 60);
  shRaw *= 1 - 0.42 * nightKey;
  const sh = Math.round(cl(shRaw, 0, 38));

  // 3. Contrast, blacks, and whites
  let conRaw: number;
  if (spread < 0.68) {
    conRaw = (5 + (0.68 - spread) * 34) * (1 - 0.72 * nightKey);
  } else if (spread > 0.93 && midSpread > 0.68) {
    conRaw = -(spread - 0.88) * 90;
  } else {
    conRaw = (5.5 - (spread - 0.68) * 10) * (1 - 0.30 * portraitW) * (1 - 0.35 * nightKey);
  }
  const con = Math.round(cl(conRaw, -16, 24));

  const bl = Math.round(cl(-Math.max(0, p01 - 0.03) * 55, -14, 0));
  const whRoom = Math.min(Math.max(0, 0.96 - p99), Math.max(0, 0.96 - mxP99));
  const wh = Math.round(cl(whRoom * 42 * (1 - 0.55 * nightKey), 0, 12));

  // 4. Confidence-gated bright-anchor + neutral-consistency white balance (before dehaze)
  let temp = 0;
  let tint = 0;
  if (allCnt / n >= 0.05 && allW > 1e-6) {
    const rN = allR / allW;
    const gN = allG / allW;
    const bN = allB / allW;
    const meanLrb = lrbSum / allW;
    const stdLrb = Math.sqrt(Math.max(0, lrbSq / allW - meanLrb * meanLrb));
    const consist = 1 - smoothstep(0.10, 0.28, stdLrb);

    let rb = (bN - rN) / (rN + bN + 1e-9);
    let gm = 1 - (rN + bN) / (2 * gN + 1e-9);

    if (brCnt / n >= 0.025 && brW > 1e-6) {
      const rB = brR / brW;
      const gB = brG / brW;
      const bB = brB / brW;
      const rbB = (bB - rB) / (rB + bB + 1e-9);
      const gmB = 1 - (rB + bB) / (2 * gB + 1e-9);
      rb = Math.sign(rb) === Math.sign(rbB)
        ? Math.sign(rb) * Math.min(Math.abs(rb), Math.abs(rbB) * 1.2 + 0.015)
        : 0;
      gm = Math.sign(gm) === Math.sign(gmB)
        ? Math.sign(gm) * Math.min(Math.abs(gm), Math.abs(gmB) * 1.2 + 0.012)
        : 0;
    }

    const rbEff = softDead(rb, 0.055) * consist;
    const gmEff = softDead(gm, 0.045) * consist;
    temp = Math.round(cl((rbEff / 0.22) * 100 * 0.22, -18, 18));
    tint = Math.round(cl((gmEff / 0.14) * 100 * 0.16 * (1 - 0.35 * portraitW), -10, 10));
  }

  // 5. Scene-aware vibrance
  const satDeficit = cl((0.40 - avgSat) / 0.28, 0, 1);
  let vibRaw = (4 + satDeficit * 11) * (1 - 0.45 * smoothstep(0.12, 0.35, vividFrac));
  vibRaw *= 1 - 0.35 * portraitW;
  vibRaw *= 1 - 0.45 * nightKey;
  if (avgSat < 0.02) vibRaw = Math.min(vibRaw, 6);
  const vib = Math.round(cl(vibRaw, 0, 16));

  // 6. Subtle Google Photos "Pop" (clarity) & conditional atmospheric dehaze
  const extremeContrast = smoothstep(0.92, 0.98, spread) * smoothstep(0.65, 0.85, midSpread);
  const claRaw = (6 + cl((0.68 - spread) * 14, 0, 6))
    * (1 - 0.55 * portraitW)
    * (1 - 0.45 * nightKey)
    * (1 - extremeContrast);
  const cla = Math.round(cl(claRaw, 0, 12));

  const coolCastDamp = 1 - smoothstep(4, 14, temp);
  const milkyFog = smoothstep(0.11, 0.24, p05) * smoothstep(0.62, 0.38, spread);
  const hazeSignal = Math.max(smoothstep(0.08, 0.26, coolHazeFrac) * coolCastDamp, milkyFog);
  const deh = Math.round(cl(hazeSignal * 10 * (1 - 0.75 * portraitW) * (1 - nightKey), 0, 11));

  return { exp, bl, wh, temp, tint, hi, sh, con, vib, cla, deh };
}

export function autoEnhanceFeatures(data: ArrayLike<number>): number[] {
  const n = data.length >> 2;
  const imax = 65536;
  const s2lLocal = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const hist = new Uint32Array(imax);
  const sl = new Float32Array(n);
  let sum = 0;
  let ave = 0;
  let rawmax = 0;
  let logSum = 0;
  let chromaSum = 0;
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let clip = 0;
  let dark = 0;
  for (let i = 0; i < n; i++) {
    const r = data[i * 4] / 255;
    const g = data[i * 4 + 1] / 255;
    const b = data[i * 4 + 2] / 255;
    const y = 0.2126 * s2lLocal(r) + 0.7152 * s2lLocal(g) + 0.0722 * s2lLocal(b);
    const bin = Math.min(imax - 1, Math.round(y * (imax - 1)));
    hist[bin]++;
    sum++;
    ave += bin;
    if (bin > rawmax) rawmax = bin;
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    sl[i] = l;
    logSum += Math.log(y + 1e-4);
    chromaSum += Math.max(r, g, b) - Math.min(r, g, b);
    sr += r;
    sg += g;
    sb += b;
    if (l > 0.95) clip++;
    if (l < 0.04) dark++;
  }
  ave /= sum;
  const sorted = Float32Array.from(sl).sort();
  const q = (p: number) => sorted[Math.min(n - 1, Math.floor(n * p))];
  let median = 0;
  let cnt = 0;
  for (let i = 0; i < imax; i++) {
    cnt += hist[i];
    if (cnt >= sum / 2) {
      median = i;
      break;
    }
  }
  const oct = [0, 0, 0, 0, 0, 0, 0, 0];
  let j = 0;
  cnt = 0;
  for (let i = 0; i < imax && j < 8; i++) {
    cnt += hist[i];
    if (cnt > (j < 7 ? sum / 8 : sum / 16)) {
      oct[j] = Math.log2(1 + i);
      cnt = 0;
      j++;
    }
  }
  for (let k = 1; k < 8; k++) if (!oct[k]) oct[k] = oct[k - 1];
  const topBits = Math.log2(imax);
  if (oct[6] > topBits - 0.05) {
    oct[6] = 1.5 * oct[5] - 0.5 * oct[4];
  }
  if (oct[7] > topBits - 0.05) {
    oct[7] = 1.5 * oct[6] - 0.5 * oct[5];
  }
  let ospread = 0;
  for (let i = 1; i <= 5; i++) {
    const d = i > 2 ? oct[i + 1] - oct[3] : oct[3] - oct[i];
    ospread += (oct[i + 1] - oct[i]) / Math.max(0.5, d);
  }
  ospread /= 5;
  const clippable = sum * 0.002;
  let whiteclip = imax - 1;
  let c2 = 0;
  while (whiteclip > 1 && c2 + hist[whiteclip] <= clippable) {
    c2 += hist[whiteclip];
    whiteclip--;
  }
  let shc = 0;
  c2 = 0;
  while (shc < whiteclip - 1 && c2 + hist[shc] <= clippable) {
    c2 += hist[shc];
    shc++;
  }
  const mid = 0.1842;
  const e1 = Math.log2((mid * imax) / Math.max(1e-6, ave - shc + mid * shc));
  const e2 = 0.5 * (15.5 - (2 * oct[7] - oct[6]) + Math.log2(imax / Math.max(1, rawmax)));
  let expc =
    Math.abs(e1) - Math.abs(e2) > 1
      ? (e1 * Math.abs(e2) + e2 * Math.abs(e1)) / Math.max(1e-6, Math.abs(e1) + Math.abs(e2))
      : 0.5 * e1 + 0.5 * e2;
  expc = Math.max(-5, Math.min(5, expc));
  const gain = Math.pow(2, expc);
  const corr = Math.sqrt((gain * imax) / Math.max(1, rawmax));
  const hlcompr = Math.max(0, Math.min(100, (100 * ((gain * whiteclip) / imax - 1) * 2.3) / (Math.max(0, expc) + 1)));
  const black = (shc * corr) / imax;
  const midtmp = (gain * Math.sqrt(Math.max(1, median) * Math.max(1, ave))) / imax;
  const bright = Math.max(
    -100,
    Math.min(100, (0.25 * Math.max(0, (mid - midtmp) * 15)) / (midtmp < 0.1 ? midtmp : 0.10833 - 0.0833 * midtmp)),
  );
  const contr = Math.max(0, Math.min(100, 50 * (1.1 - ospread)));
  const clampF = (v: number) => Math.max(-1e3, Math.min(1e3, v));
  return [
    expc, e1, e2, hlcompr, black * 100, bright, contr, ospread,
    q(0.01), q(0.05), q(0.25), q(0.5), q(0.75), q(0.95), q(0.99), logSum / n,
    Math.sqrt(sl.reduce((s, v) => s + (v - q(0.5)) * (v - q(0.5)), 0) / n),
    chromaSum / n, clip / n, dark / n, sr / (sg + 1e-6), sb / (sg + 1e-6),
  ].map(clampF);
}

export interface AutoEnhanceModel {
  version?: number;
  labels: string[];
  clamp?: Record<string, [number, number]>;
  mu: number[];
  sd: number[];
  W: number[][];
  trainedOn?: number;
}

export function autoEnhanceParams(
  data: ArrayLike<number>,
  model: AutoEnhanceModel | null | undefined = null,
): AutoEnhanceResult {
  if (model) {
    try {
      const x = autoEnhanceFeatures(data);
      const out: Record<string, number> = {};
      model.labels.forEach((l, o) => {
        let v = model.W[model.mu.length][o];
        for (let a = 0; a < model.mu.length; a++) v += ((x[a] - model.mu[a]) / model.sd[a]) * model.W[a][o];
        const c = model.clamp && model.clamp[l] ? model.clamp[l] : [-100, 100];
        out[l] = Math.round(Math.max(c[0], Math.min(c[1], v)));
      });
      const base = autoEnhanceRules(data);
      return {
        exp: out.exp,
        bl: out.bl,
        wh: out.wh,
        temp: base.temp,
        tint: base.tint,
        hi: out.hi,
        sh: out.sh,
        con: out.con,
        vib: out.vib,
        cla: base.cla,
        deh: base.deh,
      };
    } catch {
      // Fall through to the rule engine.
    }
  }
  return autoEnhanceRules(data);
}
