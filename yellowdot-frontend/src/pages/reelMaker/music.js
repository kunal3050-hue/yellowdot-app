/**
 * music.js — the Reel Maker's built-in tracks
 * ─────────────────────────────────────────────────────────────────────
 * Every built-in track is composed here and synthesised in the browser with
 * an OfflineAudioContext, so there is no audio file to license: a school can
 * post the reel anywhere. Each track is a short loop of chords, a melody and
 * a beat, rendered to exactly the reel's length with a fade in and out.
 *
 * renderTrack(id, seconds) → AudioBuffer
 */

const SR = 44100;

// Note numbers are MIDI (60 = middle C).
const hz = n => 440 * Math.pow(2, (n - 69) / 12);

export const TRACKS = [
  { id: "sunny",    name: "Sunny Steps",     mood: "Bouncy and bright" },
  { id: "gentle",   name: "Gentle Morning",  mood: "Soft piano" },
  { id: "festival", name: "Festival Lights", mood: "Drums and celebration" },
  { id: "clouds",   name: "Little Clouds",   mood: "Light marimba" },
];

// ── Instruments ─────────────────────────────────────────────────────────────
// Each takes (ctx, out, time, note, length, velocity).

function envGain(ctx, out, t, attack, peak, decayTo, decay, release, end) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0001, decayTo), t + attack + decay);
  g.gain.setValueAtTime(Math.max(0.0001, decayTo), Math.max(t + attack + decay, end));
  g.gain.exponentialRampToValueAtTime(0.0001, end + release);
  g.connect(out);
  return g;
}

function osc(ctx, type, f, t, end, dest, detune = 0) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  o.detune.setValueAtTime(detune, t);
  o.connect(dest);
  o.start(t);
  o.stop(end + 0.05);
  return o;
}

const INSTRUMENTS = {
  pluck(ctx, out, t, n, len, v = 1) {
    const end = t + Math.min(len, 0.5);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(5200, t);
    lp.frequency.exponentialRampToValueAtTime(900, t + 0.35);
    const g = envGain(ctx, lp, t, 0.004, 0.22 * v, 0.03 * v, 0.3, 0.08, end);
    lp.connect(out);
    osc(ctx, "triangle", hz(n), t, end + 0.1, g);
    osc(ctx, "square", hz(n), t, end + 0.1, envGain(ctx, g, t, 0.003, 0.25, 0.01, 0.12, 0.05, t + 0.12), 4);
  },
  piano(ctx, out, t, n, len, v = 1) {
    const end = t + len;
    const g = envGain(ctx, out, t, 0.006, 0.2 * v, 0.02 * v, 1.6, 0.4, end);
    osc(ctx, "sine", hz(n), t, end + 0.4, g);
    const g2 = envGain(ctx, g, t, 0.004, 0.35, 0.02, 0.6, 0.2, end);
    osc(ctx, "sine", hz(n) * 2, t, end + 0.4, g2);
    const g3 = envGain(ctx, g, t, 0.002, 0.15, 0.005, 0.25, 0.1, end);
    osc(ctx, "triangle", hz(n) * 3, t, end + 0.3, g3);
  },
  marimba(ctx, out, t, n, len, v = 1) {
    const end = t + Math.min(len, 0.6);
    const g = envGain(ctx, out, t, 0.002, 0.28 * v, 0.004, 0.45, 0.05, end);
    osc(ctx, "sine", hz(n), t, end + 0.1, g);
    osc(ctx, "sine", hz(n) * 4, t, end, envGain(ctx, g, t, 0.001, 0.3, 0.001, 0.08, 0.02, t + 0.1));
  },
  lead(ctx, out, t, n, len, v = 1) {
    const end = t + len * 0.95;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 3200;
    lp.connect(out);
    const g = envGain(ctx, lp, t, 0.02, 0.11 * v, 0.08 * v, 0.2, 0.12, end);
    const o = osc(ctx, "sawtooth", hz(n), t, end + 0.15, g);
    // a little vibrato on longer notes
    if (len > 0.3) {
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.frequency.value = 5.5;
      depth.gain.value = 9;
      lfo.connect(depth).connect(o.detune);
      lfo.start(t + 0.15);
      lfo.stop(end + 0.15);
    }
    osc(ctx, "sawtooth", hz(n), t, end + 0.15, g, 8);
  },
  pad(ctx, out, t, n, len, v = 1) {
    const end = t + len;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 1400;
    lp.connect(out);
    const g = envGain(ctx, lp, t, 0.6, 0.05 * v, 0.045 * v, 0.4, 0.8, end);
    osc(ctx, "sawtooth", hz(n), t, end + 0.8, g, -7);
    osc(ctx, "sawtooth", hz(n), t, end + 0.8, g, 7);
  },
  bass(ctx, out, t, n, len, v = 1) {
    const end = t + len * 0.9;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 700;
    lp.connect(out);
    const g = envGain(ctx, lp, t, 0.01, 0.32 * v, 0.2 * v, 0.15, 0.06, end);
    osc(ctx, "triangle", hz(n), t, end + 0.1, g);
    osc(ctx, "sine", hz(n) / 2, t, end + 0.1, g);
  },
};

// ── Drums ───────────────────────────────────────────────────────────────────

let noiseCache = null;
function noise(ctx) {
  if (noiseCache && noiseCache.sampleRate === ctx.sampleRate) return noiseCache;
  const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let seed = 12345;
  for (let i = 0; i < d.length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;   // repeatable: the same reel sounds the same
    d[i] = (seed / 0x7fffffff) * 2 - 1;
  }
  noiseCache = buf;
  return buf;
}

function noiseHit(ctx, out, t, { type = "highpass", freq = 7000, q = 0.7, peak = 0.2, decay = 0.05 }) {
  const src = ctx.createBufferSource();
  src.buffer = noise(ctx);
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(peak, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  src.connect(f).connect(g).connect(out);
  src.start(t, (t * 7.31) % 0.5);
  src.stop(t + decay + 0.02);
}

function tone(ctx, out, t, { from, to, peak, decay, type = "sine" }) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + decay * 0.6);
  const g = ctx.createGain();
  g.gain.setValueAtTime(peak, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + decay + 0.02);
}

const DRUMS = {
  K: (ctx, out, t) => tone(ctx, out, t, { from: 150, to: 45, peak: 0.55, decay: 0.28 }),          // soft kick
  S: (ctx, out, t) => { noiseHit(ctx, out, t, { type: "bandpass", freq: 1800, q: 0.8, peak: 0.22, decay: 0.14 }); tone(ctx, out, t, { from: 240, to: 160, peak: 0.12, decay: 0.08, type: "triangle" }); },
  C: (ctx, out, t) => { for (const dt of [0, 0.011, 0.023]) noiseHit(ctx, out, t + dt, { type: "bandpass", freq: 1500, q: 1.2, peak: 0.16, decay: 0.09 }); },   // clap
  H: (ctx, out, t) => noiseHit(ctx, out, t, { freq: 8000, peak: 0.07, decay: 0.035 }),            // closed hat
  h: (ctx, out, t) => noiseHit(ctx, out, t, { freq: 9000, peak: 0.035, decay: 0.025 }),           // quiet hat
  M: (ctx, out, t) => noiseHit(ctx, out, t, { type: "bandpass", freq: 6000, q: 1.5, peak: 0.06, decay: 0.06 }),   // shaker
  D: (ctx, out, t) => tone(ctx, out, t, { from: 110, to: 62, peak: 0.6, decay: 0.35 }),           // dhol low
  T: (ctx, out, t) => { tone(ctx, out, t, { from: 420, to: 300, peak: 0.22, decay: 0.09, type: "triangle" }); noiseHit(ctx, out, t, { type: "bandpass", freq: 3200, q: 2, peak: 0.12, decay: 0.05 }); },  // dhol slap
};

// ── Songs ───────────────────────────────────────────────────────────────────
// Chords are root + intervals, one per bar. Drum patterns are 16 steps.
// Melody: [step, note, lengthInSteps] over a 2-bar phrase, repeated.

const SONGS = {
  sunny: {
    bpm: 112,
    chords: [[60, [0, 4, 7]], [55, [0, 4, 7]], [57, [0, 3, 7]], [53, [0, 4, 7]]],   // C G Am F
    comp:  { inst: "pluck", steps: [0, 3, 6, 8, 11, 14], octave: 12, vel: 0.8 },
    bass:  { steps: [0, 6, 8, 14], octave: -24 },
    melody: { inst: "pluck", vel: 1.1, notes: [[0, 76, 2], [2, 79, 2], [4, 81, 2], [6, 79, 2], [8, 76, 4], [12, 74, 2], [14, 72, 2],
                                                [16, 74, 2], [18, 76, 2], [20, 79, 4], [24, 77, 2], [26, 76, 2], [28, 74, 4]] },
    drums: { K: "x.......x.x.....", C: "....x.......x...", H: "x.x.x.x.x.x.x.x.", h: ".x.x.x.x.x.x.x.x" },
    melodyFromBar: 2,
  },
  gentle: {
    bpm: 72,
    chords: [[53, [0, 4, 7, 11]], [52, [0, 3, 8, 10]], [50, [0, 3, 7, 10]], [58, [0, 4, 7, 9]]],   // Fmaj7 C/E Dm7 Bb6
    arp:   { inst: "piano", pattern: [0, 2, 1, 3, 2, 1, 3, 2], octave: 12, vel: 0.7 },
    pad:   { octave: 0 },
    bass:  { steps: [0], octave: -12, len: 16 },
    melody: { inst: "piano", vel: 0.9, notes: [[0, 81, 6], [6, 79, 2], [8, 77, 8], [16, 76, 6], [22, 77, 2], [24, 74, 8]] },
    drums: {},
    melodyFromBar: 4,
  },
  festival: {
    bpm: 120,
    chords: [[62, [0, 4, 7]], [60, [0, 4, 7]], [62, [0, 4, 7]], [67, [0, 4, 7]]],   // D C D G (mixolydian lift)
    comp:  { inst: "pluck", steps: [0, 2, 4, 6, 8, 10, 12, 14], octave: 12, vel: 0.55 },
    bass:  { steps: [0, 3, 8, 11], octave: -24 },
    melody: { inst: "lead", vel: 1, notes: [[0, 74, 2], [2, 76, 2], [4, 78, 2], [6, 81, 4], [10, 79, 2], [12, 78, 2], [14, 76, 2],
                                            [16, 74, 2], [18, 72, 2], [20, 74, 4], [24, 76, 2], [26, 78, 2], [28, 74, 4]] },
    drums: { D: "x..x..x...x..x..", T: "..x...x.x...x.xx", M: "xxxxxxxxxxxxxxxx", C: "....x.......x..." },
    melodyFromBar: 2,
  },
  clouds: {
    bpm: 96,
    chords: [[67, [0, 4, 7]], [64, [0, 3, 7]], [60, [0, 4, 7]], [62, [0, 4, 7]]],   // G Em C D
    arp:   { inst: "marimba", pattern: [0, 1, 2, 1, 0, 2, 1, 2], octave: 0, vel: 0.75 },
    bass:  { steps: [0, 8], octave: -24 },
    melody: { inst: "marimba", vel: 1, notes: [[0, 79, 2], [3, 83, 1], [4, 81, 4], [8, 79, 2], [10, 76, 2], [12, 74, 4],
                                               [16, 76, 2], [19, 79, 1], [20, 81, 4], [24, 83, 2], [26, 81, 2], [28, 79, 4]] },
    drums: { M: "x.x.x.x.x.x.x.x.", K: "x.......x.......", h: "....x.......x..." },
    melodyFromBar: 2,
  },
};

/** Render a built-in track to exactly `seconds`, with a fade in and out. */
export async function renderTrack(id, seconds) {
  const song = SONGS[id] || SONGS.sunny;
  const length = Math.max(1, Math.ceil((seconds + 0.5) * SR));
  const ctx = new OfflineAudioContext(2, length, SR);

  const master = ctx.createGain();
  master.gain.value = 0.9;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 3;
  master.connect(comp).connect(ctx.destination);

  // a touch of space: a short feedback delay, panned slightly
  const delay = ctx.createDelay(1);
  delay.delayTime.value = (60 / song.bpm) * 0.75;
  const fb = ctx.createGain();
  fb.gain.value = 0.22;
  const wet = ctx.createGain();
  wet.gain.value = 0.18;
  delay.connect(fb).connect(delay);
  delay.connect(wet).connect(master);
  const send = ctx.createGain();
  send.connect(delay);
  const music = ctx.createGain();
  music.connect(master);
  music.connect(send);

  const step = 60 / song.bpm / 4;
  const barLen = step * 16;
  const bars = Math.ceil(seconds / barLen) + 1;

  for (let bar = 0; bar < bars; bar++) {
    const t0 = bar * barLen;
    if (t0 > seconds + 0.5) break;
    const [root, ivs] = song.chords[bar % song.chords.length];
    const chord = ivs.map(i => root + i);

    if (song.comp) {
      for (const s of song.comp.steps) chord.forEach(n => INSTRUMENTS[song.comp.inst](ctx, music, t0 + s * step, n + song.comp.octave - 12, step * 2, song.comp.vel / chord.length * 2));
    }
    if (song.arp) {
      song.arp.pattern.forEach((ci, k) => INSTRUMENTS[song.arp.inst](ctx, music, t0 + k * step * 2, chord[ci % chord.length] + song.arp.octave, step * 4, song.arp.vel));
    }
    if (song.pad) chord.forEach(n => INSTRUMENTS.pad(ctx, music, t0, n + song.pad.octave, barLen));
    if (song.bass) {
      for (const s of song.bass.steps) INSTRUMENTS.bass(ctx, music, t0 + s * step, root + 12 + song.bass.octave, step * (song.bass.len || 2));
    }
    if (song.melody && bar >= song.melodyFromBar) {
      const phraseBar = (bar - song.melodyFromBar) % 2;
      for (const [s, n, l] of song.melody.notes) {
        if (Math.floor(s / 16) !== phraseBar) continue;
        INSTRUMENTS[song.melody.inst](ctx, music, t0 + (s % 16) * step, n - 12, l * step, song.melody.vel);
      }
    }
    for (const [name, pat] of Object.entries(song.drums)) {
      // the beat comes in on bar 2, so the intro card opens gently
      if (bar < 1 && name !== "M" && name !== "h") continue;
      for (let s = 0; s < 16; s++) if (pat[s] === "x") DRUMS[name](ctx, master, t0 + s * step);
    }
  }

  const out = await ctx.startRendering();
  fade(out, 0.6, 2.2, seconds);
  return out;
}

/** Fade an AudioBuffer in and out in place; `seconds` is where it should end. */
export function fade(buf, fadeIn, fadeOut, seconds = buf.duration) {
  const sr = buf.sampleRate;
  const endS = Math.min(buf.length, Math.round(seconds * sr));
  const inS = Math.round(fadeIn * sr);
  const outS = Math.round(fadeOut * sr);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < inS && i < d.length; i++) d[i] *= i / inS;
    for (let i = Math.max(0, endS - outS); i < endS; i++) d[i] *= Math.max(0, (endS - i) / outS);
    for (let i = endS; i < d.length; i++) d[i] = 0;
  }
  return buf;
}

/**
 * An uploaded song, cut or looped to `seconds`, faded. Returns null when the
 * browser cannot decode the file.
 */
export async function prepareUpload(file, seconds) {
  try {
    const ctx = new OfflineAudioContext(2, Math.ceil((seconds + 0.5) * SR), SR);
    const decoded = await ctx.decodeAudioData(await file.arrayBuffer());
    const src = ctx.createBufferSource();
    src.buffer = decoded;
    src.loop = decoded.duration < seconds;
    src.connect(ctx.destination);
    src.start(0);
    const out = await ctx.startRendering();
    return fade(out, 0.4, 2.2, seconds);
  } catch {
    return null;
  }
}
