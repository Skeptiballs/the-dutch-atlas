// Trailer renderer: draws every frame offline (not in real time) with the app's renderer, encodes H.264 with
// WebCodecs and writes an MP4 with mp4.js. No installs, no server-side work.
//
// The video is silent by default (no audio track): the sound is made separately (docs/launch/cue-sheet.md). The
// "temp score" checkbox mixes in the synthesised score of score.js as AAC instead, for timing checks.
//
// Saving: with the dev receiver running (`python web/dev/trailer/receive.py`, writes into docs/launch/), the page
// can POST its files there; otherwise "Download MP4" saves the video through the browser.
//
// Console / automation API (window.__trailer):
//   preview(i)              draw frame i into the preview canvas
//   render({save, sound})   render + encode the whole trailer; save=true also POSTs <slug>-trailer.mp4 to the receiver.
//                           sound defaults to the "temp score" checkbox (off)
//   keyframes(times, save)  render the frames at these seconds; save=true POSTs them as frame-01.png, frame-02.png …
//   cueSheet(save)          the cue sheet {json, md} from the storyboard; save=true POSTs cue-sheet.json and cue-sheet.md
//   progress, state         progress text and {phase, frame, frames, error, bytes, ms}
//   blob                    the last MP4 (Download MP4 saves it)
import { loadStage } from "./stage.js";
import { buildStoryboard, activeShots, CONFIG, W, H } from "./storyboard.js";
import { muxMp4, parseBoxes, findBox, tracksOf } from "./mp4.js";
import { runMp4SelfTest } from "./mp4.test.js";
import { cueSheet } from "./cuesheet.js";

// Local receiver that writes POSTed files into docs/launch/ (dev only, see receive.py).
const RECEIVER = "http://127.0.0.1:8799/";
const BITRATE = 8e6; // target (variable bitrate); fine engraving needs more than a painted map
const KEY_EVERY = 60; // frames (2 s)
const AUDIO_BITRATE = 192000;
const AAC_FRAME = 1024; // samples per AAC-LC frame
const SLUG = CONFIG.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "trailer";
const MP4_NAME = `${SLUG}-trailer.mp4`;

const $ = (id) => document.getElementById(id);
const statusEl = $("status");
const T = (window.__trailer = { progress: "loading", state: { phase: "loading" }, blob: null });
const say = (msg, err = false) => {
  statusEl.textContent = msg;
  statusEl.classList.toggle("err", err);
  T.progress = msg;
};

// The atlas faces (Google Fonts in trailer.html): canvas text needs them loaded before the first frame.
const FONTS = ["150px 'IM Fell English SC'", "italic 50px 'IM Fell English'", "500 36px 'EB Garamond'", "400 36px 'EB Garamond'", "italic 30px 'EB Garamond'"];
try {
  await Promise.race([Promise.all(FONTS.map((f) => document.fonts.load(f))), new Promise((r) => setTimeout(r, 6000))]);
} catch { /* render with the fallbacks */ }
const fontsOk = FONTS.every((f) => document.fonts.check(f));

let stage, sb;
try {
  stage = await loadStage("../data/");
  sb = buildStoryboard(stage, CONFIG);
} catch (err) {
  say(`Could not load: ${err.message}`, true);
  T.state = { phase: "error", error: String(err.stack || err) };
  throw err;
}

// --- canvases --------------------------------------------------------------------------------------------------
const mk = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
let SS = 2; // supersampling factor for the map render
let hi = mk(W * SS, H * SS);
const bufs = [mk(W, H), mk(W, H), mk(W, H)];
const frameCv = mk(W, H);
const fctx = frameCv.getContext("2d");
const preview = $("preview");

function setSS(ss) {
  if (ss === SS) return;
  SS = ss;
  hi = mk(W * SS, H * SS);
}

function drawView(ctx, view, alpha, t) {
  const cam = stage.render(hi, { ...view, dpr: stage.dpr * SS }, t);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(hi, 0, 0, W, H);
  ctx.restore();
  return cam;
}

function composeShot(shot, sec, buf, t) {
  const ctx = buf.getContext("2d");
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#efe3c3";
  ctx.fillRect(0, 0, W, H);
  let cam = null;
  for (const l of shot.render(sec)) {
    const c = drawView(ctx, l.view, l.alpha ?? 1, t);
    cam ??= c;
  }
  const kx = W / cam.w, ky = H / cam.h;
  const frame = { cam, toScreen: (x, y) => [((x - cam.x) * cam.scale + cam.w / 2) * kx, ((y - cam.y) * cam.scale + cam.h / 2) * ky] };
  ctx.save();
  shot.overlay?.(ctx, sec, frame);
  ctx.restore();
}

function renderFrame(i) {
  const t = i / sb.fps;
  fctx.setTransform(1, 0, 0, 1, 0, 0);
  fctx.globalAlpha = 1;
  fctx.fillStyle = "#efe3c3";
  fctx.fillRect(0, 0, W, H);
  // crossfades: each visible shot composed whole (map and overlays), drawn over the one before at its alpha
  activeShots(sb, t).forEach((a, k) => {
    composeShot(a.shot, a.sec, bufs[k], t);
    fctx.globalAlpha = a.alpha;
    fctx.drawImage(bufs[k], 0, 0);
  });
  fctx.globalAlpha = 1;
  return frameCv;
}

function showPreview() {
  preview.getContext("2d").drawImage(frameCv, 0, 0);
}

T.preview = (i) => {
  renderFrame(Math.max(0, Math.min(sb.frames - 1, i | 0)));
  showPreview();
  $("time").textContent = `${(i / sb.fps).toFixed(2)} s`;
};

async function post(name, blob) {
  const r = await fetch(RECEIVER + encodeURIComponent(name), { method: "POST", body: blob });
  if (!r.ok) throw new Error(`receiver: ${name}: HTTP ${r.status}`);
  return (await r.json().catch(() => ({}))).path || name;
}
const png = (cv) => new Promise((res) => cv.toBlob(res, "image/png"));

/** Render the frames at times (s) into PNGs; save=true POSTs them as frame-01.png … Returns the frame numbers. */
T.keyframes = async (times, save = false) => {
  const out = [];
  for (let k = 0; k < times.length; k++) {
    const i = Math.min(sb.frames - 1, Math.round(times[k] * sb.fps));
    T.preview(i);
    if (save) await post(`frame-${String(k + 1).padStart(2, "0")}.png`, await png(frameCv));
    out.push(i);
  }
  return out;
};

T.cueSheet = async (save = false) => {
  const cs = cueSheet(sb);
  if (save) {
    await post("cue-sheet.json", new Blob([cs.json], { type: "application/json" }));
    await post("cue-sheet.md", new Blob([cs.md], { type: "text/markdown" }));
  }
  return cs;
};

async function pickConfig() {
  const base = { width: W, height: H, bitrate: BITRATE, framerate: sb.fps, avc: { format: "avc" }, latencyMode: "quality", bitrateMode: "variable" };
  for (const codec of ["avc1.640028", "avc1.4d0028", "avc1.42e028"]) {
    for (const hw of ["no-preference", "prefer-software"]) {
      const c = { ...base, codec, hardwareAcceleration: hw };
      try {
        const s = await VideoEncoder.isConfigSupported(c);
        if (s.supported) return s.config;
      } catch { /* try the next */ }
    }
  }
  throw new Error("no supported H.264 encoder configuration");
}

// --- temp score (off by default) -----------------------------------------------------------------------------------

const aacConfig = (SR) => ({ codec: "mp4a.40.2", sampleRate: SR, numberOfChannels: 2, bitrate: AUDIO_BITRATE, bitrateMode: "constant" });
const bytesOf = (d) => (d instanceof ArrayBuffer ? new Uint8Array(d.slice(0)) : new Uint8Array(d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength)));

/** Encode planar float channels as AAC-LC: {asc, chunks: [Uint8Array]}. */
async function encodeAac(chs, SR) {
  const out = [];
  let asc = null, err = null;
  const enc = new AudioEncoder({
    output(c, meta) {
      if (meta?.decoderConfig?.description && !asc) asc = bytesOf(meta.decoderConfig.description);
      const d = new Uint8Array(c.byteLength);
      c.copyTo(d);
      out.push({ d, ts: c.timestamp });
    },
    error(e) { err = e; },
  });
  enc.configure(aacConfig(SR));
  const n = chs[0].length;
  for (let p = 0; p < n; p += AAC_FRAME) {
    const k = Math.min(AAC_FRAME, n - p);
    const buf = new Float32Array(2 * k);
    buf.set(chs[0].subarray(p, p + k), 0);
    buf.set(chs[1].subarray(p, p + k), k);
    const ad = new AudioData({ format: "f32-planar", sampleRate: SR, numberOfFrames: k, numberOfChannels: 2, timestamp: Math.round((p / SR) * 1e6), data: buf });
    enc.encode(ad);
    ad.close();
    if (err) throw err;
  }
  await enc.flush();
  enc.close();
  if (err) throw err;
  if (!asc) throw new Error("AAC encoder gave no AudioSpecificConfig");
  return { asc, chunks: out.map((o) => o.d) };
}

/** Decode AAC frames back to the left channel's samples (for measuring the encoder's delay). */
async function decodeAac(asc, chunks, SR) {
  const parts = [];
  let err = null;
  const dec = new AudioDecoder({
    output(a) { const f = new Float32Array(a.numberOfFrames); a.copyTo(f, { planeIndex: 0, format: "f32-planar" }); parts.push(f); a.close(); },
    error(e) { err = e; },
  });
  dec.configure({ codec: "mp4a.40.2", sampleRate: SR, numberOfChannels: 2, description: asc });
  chunks.forEach((d, i) => dec.decode(new EncodedAudioChunk({ type: "key", timestamp: Math.round(((i * AAC_FRAME) / SR) * 1e6), data: d })));
  await dec.flush();
  dec.close();
  if (err) throw err;
  const all = new Float32Array(parts.reduce((a, f) => a + f.length, 0));
  let p = 0;
  for (const f of parts) { all.set(f, p); p += f.length; }
  return all;
}

/** The encoder's priming (samples of delay before the input's first sample), measured with an impulse. */
let primingCache = null;
async function aacPriming(SR) {
  if (primingCache != null) return primingCache;
  const n = 12000, at = 3000;
  const L = new Float32Array(n), R = new Float32Array(n);
  L[at] = R[at] = 0.8;
  const { asc, chunks } = await encodeAac([L, R], SR);
  const y = await decodeAac(asc, chunks, SR);
  let mi = 0;
  for (let i = 0; i < y.length; i++) if (Math.abs(y[i]) > Math.abs(y[mi])) mi = i;
  const p = mi - at;
  if (!(p >= 0 && p < 5000)) throw new Error(`could not measure the AAC encoder's priming (got ${p})`);
  return (primingCache = p);
}

/** score.js was written against usaciv's eight shots; it reads them by id. The temp score maps this storyboard's
 *  eight shots onto those ids in order, so its chord changes and hits land on these cuts. */
const SCORE_IDS = ["title", "rockies", "cities", "lenses", "improvements", "city", "trade", "end"];
const scoreView = (sb) => ({ ...sb, shots: sb.shots.map((s, i) => ({ ...s, id: SCORE_IDS[i] ?? s.id })) });

/** The temp score as an MP4 audio track: {track (for muxMp4), stats}. */
async function makeAudio() {
  say("Composing the temp score…");
  const { buildScore, SR } = await import("./score.js");
  const { buffer, stats } = await buildScore(scoreView(sb));
  say("Encoding the audio (AAC)…");
  const skip = await aacPriming(SR);
  const chs = [buffer.getChannelData(0), buffer.getChannelData(1)];
  const { asc, chunks } = await encodeAac(chs, SR);
  if (chunks.length * AAC_FRAME < skip + buffer.length) throw new Error(`AAC: ${chunks.length} frames do not cover ${buffer.length} samples + ${skip} priming`);
  const track = { sampleRate: SR, channels: 2, asc, skip, duration: buffer.length, samples: chunks.map((data) => ({ data, duration: AAC_FRAME })) };
  return { track, stats: { ...stats, aacFrames: chunks.length, priming: skip } };
}

T.render = async ({ save = false, sound = $("opt-score").checked } = {}) => {
  if (T.state.phase === "rendering") throw new Error("already rendering");
  const t0 = performance.now();
  T.state = { phase: "rendering", frame: 0, frames: sb.frames, ss: SS, sound };
  $("btn-render").disabled = true;
  $("btn-download").disabled = true;
  try {
    const config = await pickConfig();
    T.state.codec = config.codec;
    const samples = [];
    let description = null, colorSpace = null, encErr = null;
    const encoder = new VideoEncoder({
      output(chunk, meta) {
        const dc = meta?.decoderConfig;
        if (dc?.description && !description) {
          description = bytesOf(dc.description);
          colorSpace = dc.colorSpace || null;
        }
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        samples.push({ data, ts: chunk.timestamp, key: chunk.type === "key" });
      },
      error(e) { encErr = e; },
    });
    encoder.configure(config);
    const frameUs = 1e6 / sb.fps;
    for (let i = 0; i < sb.frames; i++) {
      if (encErr) throw encErr;
      renderFrame(i);
      const vf = new VideoFrame(frameCv, { timestamp: Math.round(i * frameUs), duration: Math.round(frameUs) });
      encoder.encode(vf, { keyFrame: i % KEY_EVERY === 0 });
      vf.close();
      T.state.frame = i + 1;
      if (i % 10 === 0) {
        showPreview();
        say(`Rendering frame ${i + 1} / ${sb.frames} (${((performance.now() - t0) / 1000).toFixed(0)} s)`);
      }
      // backpressure + let the page breathe
      while (encoder.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 2));
      if (i % 4 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    say("Flushing the encoder…");
    await encoder.flush();
    encoder.close();
    if (encErr) throw encErr;
    // Exactly one chunk per frame, in order, keyframes where asked.
    if (samples.length !== sb.frames) throw new Error(`encoder returned ${samples.length} chunks for ${sb.frames} frames`);
    samples.forEach((s, i) => {
      if (s.ts !== Math.round(i * frameUs)) throw new Error(`chunk ${i}: timestamp ${s.ts}, expected ${Math.round(i * frameUs)} (reordered output?)`);
    });
    if (!description) throw new Error("encoder gave no avcC description");
    const timescale = sb.fps * 1000;
    const audio = sound ? await makeAudio() : null;
    const muxIn = {
      width: W, height: H, timescale, avcC: description, colorSpace,
      samples: samples.map((s) => ({ data: s.data, key: s.key, duration: 1000 })),
      audio: audio?.track,
    };
    const bytes = muxMp4(muxIn);
    // read it back: ftyp, moov, mdat; one video track with every frame (and the audio track only with the temp score)
    const top = parseBoxes(bytes);
    const trs = tracksOf(top);
    const vsz = findBox(trs[0]?.boxes || [], "stsz");
    const asz = audio ? findBox(trs[1]?.boxes || [], "stsz") : null;
    if (top.map((b) => b.type).join() !== "ftyp,moov,mdat" || vsz?.count !== sb.frames || trs.length !== (audio ? 2 : 1) ||
      (audio && asz?.count !== audio.track.samples.length)) throw new Error("MP4 read-back failed");
    const mvhd = findBox(top, "mvhd");
    T.blob = new Blob([bytes], { type: "video/mp4" });
    T.state = {
      ...T.state, phase: "encoded", bytes: bytes.length, keyframes: samples.filter((s) => s.key).length, tracks: trs.length,
      duration: mvhd ? mvhd.duration / mvhd.timescale : null, mbps: +((bytes.length * 8) / sb.duration / 1e6).toFixed(2), colorSpace,
      ms: Math.round(performance.now() - t0), audio: audio?.stats || null,
    };
    if (save) {
      say(`Saving ${MP4_NAME}…`);
      T.state.savedAs = await post(MP4_NAME, T.blob);
      T.state.saved = true;
    }
    T.state.phase = "done";
    const snd = audio ? " + temp score (AAC)" : " (silent, no audio track)";
    say(`Done: ${(bytes.length / 1e6).toFixed(1)} MB, ${sb.frames} frames, ${config.codec}${snd}, ${(T.state.ms / 1000).toFixed(0)} s${save ? ` · saved ${MP4_NAME}` : ""}`);
    $("btn-download").disabled = false;
  } catch (err) {
    T.state = { ...T.state, phase: "error", error: String(err.stack || err) };
    say(`Render failed: ${err.message}`, true);
    throw err;
  } finally {
    $("btn-render").disabled = false;
  }
};

// --- UI ----------------------------------------------------------------------------------------------------------
$("scrub").max = String(sb.frames - 1);
$("scrub").addEventListener("input", (e) => T.preview(+e.target.value));
$("opt-ss").addEventListener("change", (e) => setSS(e.target.checked ? 2 : 1));
$("btn-render").addEventListener("click", () => T.render({ save: new URLSearchParams(location.search).has("save") }).catch(() => {}));
$("btn-download").addEventListener("click", () => {
  if (!T.blob) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(T.blob);
  a.download = MP4_NAME;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
});
$("btn-test").addEventListener("click", () => {
  const r = runMp4SelfTest();
  say(r.ok ? `MP4 self-test passed (${r.checks} checks)` : `MP4 self-test FAILED: ${r.fails.join("; ")}`, !r.ok);
});
/** Dev check for motion design: render frames a..b and return "i mean diff" per frame (luma sampled every 20 px),
 *  so jolts at shot boundaries show up without encoding. */
T.motion = (a, b) => {
  let prev = null;
  const rows = [];
  for (let i = a; i <= b; i++) {
    renderFrame(i);
    const px = fctx.getImageData(0, 0, W, H).data;
    const cur = [];
    for (let y = 10; y < H; y += 20) for (let x = 10; x < W; x += 20) {
      const o = (y * W + x) * 4;
      cur.push(0.299 * px[o] + 0.587 * px[o + 1] + 0.114 * px[o + 2]);
    }
    const mean = cur.reduce((s, v) => s + v, 0) / cur.length;
    const d = prev ? cur.reduce((s, v, k) => s + Math.abs(v - prev[k]), 0) / cur.length : 0;
    rows.push(`${i} ${mean.toFixed(1)} ${d.toFixed(2)}`);
    prev = cur;
  }
  return rows.join("\n");
};
T.selfTest = runMp4SelfTest;
T.muxMp4 = muxMp4;
T.parseBoxes = parseBoxes;
T.stage = stage;
T.sb = sb;
T.fontsOk = fontsOk;
T.state = { phase: "ready" };
$("btn-render").disabled = false;
T.preview(0);
say(`Ready: ${sb.frames} frames at ${sb.fps} fps${fontsOk ? "" : " · ATLAS FONTS DID NOT LOAD"}. Press Render.`, !fontsOk);
