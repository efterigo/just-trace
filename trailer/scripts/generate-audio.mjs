import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '..', 'public', 'audio');
fs.mkdirSync(OUT_DIR, { recursive: true });

const SAMPLE_RATE = 44100;

function writeWav(filename, left, right = left) {
  const numChannels = 2;
  const numSamples = left.length;
  const bitsPerSample = 16;
  const byteRate = SAMPLE_RATE * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const dataSize = numSamples * blockAlign;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    buffer.writeInt16LE(Math.round(l * 32767), offset);
    buffer.writeInt16LE(Math.round(r * 32767), offset + 2);
    offset += 4;
  }

  const fullPath = path.join(OUT_DIR, filename);
  fs.writeFileSync(fullPath, buffer);
  console.log(`Generated ${filename} (${(numSamples / SAMPLE_RATE).toFixed(2)}s, ${buffer.length} bytes)`);
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 1. Soft muted glass pop
function genPop() {
  const dur = 0.22;
  const n = Math.floor(SAMPLE_RATE * dur);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const env = Math.exp(-t * 28) * Math.min(1, t / 0.004);
    const freq = 520 * Math.exp(-t * 14) + 175;
    const tone = Math.sin(2 * Math.PI * freq * t) * 0.7 + Math.sin(2 * Math.PI * freq * 2.02 * t) * 0.16;
    left[i] = tone * env * 0.72;
    right[i] = tone * env * 0.70;
  }
  writeWav('pop.wav', left, right);
}

// 2. Warm tactile key tap
function genType() {
  const dur = 0.08;
  const n = Math.floor(SAMPLE_RATE * dur);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const rng = mulberry32(4109);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const clickEnv = Math.exp(-t * 95) * Math.min(1, t / 0.0012);
    const bodyEnv = Math.exp(-t * 46) * Math.min(1, t / 0.002);
    const noise = rng() * 2 - 1;
    lp = lp * 0.74 + noise * 0.26;
    const body = Math.sin(2 * Math.PI * (260 + 180 * Math.exp(-t * 80)) * t);
    const s = (lp * clickEnv * 0.65 + body * bodyEnv * 0.55) * 0.78;
    left[i] = s;
    right[i] = s * 0.96;
  }
  writeWav('type.wav', left, right);
}

// 3. Crisp muted tactile UI click (cursor click & LiquidTabBar switch)
function genClick() {
  const dur = 0.095;
  const n = Math.floor(SAMPLE_RATE * dur);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const rng = mulberry32(9201);
  let hp = 0;
  let prev = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const snapEnv = Math.exp(-t * 140) * Math.min(1, t / 0.0008);
    const glassEnv = Math.exp(-t * 52) * Math.min(1, t / 0.0015);
    const noise = rng() * 2 - 1;
    hp = 0.65 * (hp + noise - prev);
    prev = noise;
    const glassPing =
      Math.sin(2 * Math.PI * 1120 * t) * 0.42 +
      Math.sin(2 * Math.PI * 560 * Math.exp(-t * 16) * t) * 0.58;
    const s = (hp * snapEnv * 0.45 + glassPing * glassEnv * 0.65) * 0.75;
    left[i] = s;
    right[i] = s * 0.98;
  }
  writeWav('click.wav', left, right);
}

// 4. Ultra-soft micro-tick for heatmap cell hover
function genHover() {
  const dur = 0.06;
  const n = Math.floor(SAMPLE_RATE * dur);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const env = Math.exp(-t * 110) * Math.min(1, t / 0.0015);
    const tone =
      Math.sin(2 * Math.PI * 1680 * t) * 0.45 +
      Math.sin(2 * Math.PI * 840 * t) * 0.35;
    left[i] = tone * env * 0.52;
    right[i] = tone * env * 0.54;
  }
  writeWav('hover.wav', left, right);
}

// 5. Richer airy stereo sweep for 3D camera pans & Dark/Light wipe
function genWhoosh() {
  const dur = 0.68;
  const n = Math.floor(SAMPLE_RATE * dur);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const rngL = mulberry32(1337);
  const rngR = mulberry32(4242);
  let lpL = 0;
  let lpR = 0;
  let bpL = 0;
  let bpR = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const u = t / dur;
    const env = Math.sin(Math.PI * Math.pow(u, 0.85)) ** 1.45;
    const cutoff = 0.03 + 0.24 * Math.sin(Math.PI * u);
    const wL = rngL() * 2 - 1;
    const wR = rngR() * 2 - 1;
    lpL = lpL + cutoff * (wL - lpL);
    lpR = lpR + cutoff * (wR - lpR);
    bpL = bpL * 0.88 + (wL - lpL) * 0.12;
    bpR = bpR * 0.88 + (wR - lpR) * 0.12;
    const sub = Math.sin(2 * Math.PI * (65 + 58 * u) * t) * 0.22;
    const pan = 0.5 + 0.24 * Math.sin(Math.PI * (u - 0.5));
    left[i] = ((lpL * 0.72 + bpL * 0.32) * (1.2 - pan) + sub) * env * 0.84;
    right[i] = ((lpR * 0.72 + bpR * 0.32) * (0.8 + pan * 0.4) + sub) * env * 0.84;
  }
  writeWav('whoosh.wav', left, right);
}

// 6. Deep sub-bass + crystalline transient for Scene 3 Singularity Spark
function genSpark() {
  const dur = 1.05;
  const n = Math.floor(SAMPLE_RATE * dur);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const subEnv = Math.exp(-t * 3.8) * Math.min(1, t / 0.015);
    const subFreq = 92 * Math.exp(-t * 2.1) + 38;
    const sub = Math.sin(2 * Math.PI * subFreq * t) * subEnv * 0.62;

    const flashT = t - 0.58;
    let crystal = 0;
    if (flashT > 0) {
      const cEnv = Math.exp(-flashT * 9.5) * Math.min(1, flashT / 0.004);
      crystal =
        (Math.sin(2 * Math.PI * 1318.5 * flashT) * 0.4 +
          Math.sin(2 * Math.PI * 1975.5 * flashT) * 0.28 +
          Math.sin(2 * Math.PI * 2637.0 * flashT) * 0.18) *
        cEnv *
        0.58;
    }

    left[i] = sub + crystal;
    right[i] = sub + crystal * 0.96;
  }
  writeWav('spark.wav', left, right);
}

// 7. Minimalist warm harmonic chime for 2026-12-26 unlock
function genChime() {
  const dur = 1.65;
  const n = Math.floor(SAMPLE_RATE * dur);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const freqs = [587.33, 880.0, 1174.66, 1318.51];
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    let sL = 0;
    let sR = 0;
    for (let k = 0; k < freqs.length; k++) {
      const delay = k * 0.032;
      const dt = t - delay;
      if (dt <= 0) continue;
      const env = Math.exp(-dt * (2.2 + k * 0.65)) * Math.min(1, dt / 0.006);
      const amp = 0.34 / (1 + k * 0.38);
      sL += Math.sin(2 * Math.PI * freqs[k] * dt) * env * amp;
      sR += Math.sin(2 * Math.PI * (freqs[k] * 1.0025) * dt) * env * amp;
    }
    left[i] = sL * 0.92;
    right[i] = sR * 0.92;
  }
  writeWav('chime.wav', left, right);
}

// 8. Atmospheric dark-ambient synth bed
function genAmbientBed(durationSec) {
  const n = Math.floor(SAMPLE_RATE * durationSec);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const rng = mulberry32(7733);

  const voices = [
    { fL: 73.42, fR: 73.58, amp: 0.26 },
    { fL: 110.0, fR: 110.22, amp: 0.19 },
    { fL: 146.83, fR: 146.52, amp: 0.15 },
    { fL: 164.81, fR: 165.18, amp: 0.11 },
    { fL: 220.0, fR: 219.6, amp: 0.08 },
    { fL: 293.66, fR: 294.2, amp: 0.05 },
  ];

  let lpL = 0;
  let lpR = 0;

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const fadeIn = Math.min(1, t / 1.4);
    const fadeOut = Math.min(1, (durationSec - t) / 2.2);
    const masterEnv = fadeIn * fadeOut;

    const lfo1 = 0.82 + 0.18 * Math.sin(2 * Math.PI * 0.13 * t);
    const lfo2 = 0.86 + 0.14 * Math.cos(2 * Math.PI * 0.09 * t + 0.8);

    let sL = 0;
    let sR = 0;
    for (let v = 0; v < voices.length; v++) {
      const voice = voices[v];
      const mod = v % 2 === 0 ? lfo1 : lfo2;
      sL += Math.sin(2 * Math.PI * voice.fL * t + v * 0.7) * voice.amp * mod;
      sR += Math.sin(2 * Math.PI * voice.fR * t + v * 1.1) * voice.amp * mod;
    }

    const w = rng() * 2 - 1;
    lpL = lpL * 0.97 + w * 0.03;
    lpR = lpR * 0.968 + (rng() * 2 - 1) * 0.032;

    left[i] = (sL * 0.65 + lpL * 0.12) * masterEnv;
    right[i] = (sR * 0.65 + lpR * 0.12) * masterEnv;
  }

  writeWav('ambient-bed.wav', left, right);
}

const durArg = Number(process.argv[2]);
const bedDuration = Number.isFinite(durArg) && durArg >= 10 ? durArg : 28;

genPop();
genType();
genClick();
genHover();
genWhoosh();
genSpark();
genChime();
genAmbientBed(bedDuration);
