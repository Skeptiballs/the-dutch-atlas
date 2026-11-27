// Motion (docs/design/NOTES.md §5): one thin canvas over the cached map, ~12 fps, on which the four water-lines
// nearest every shore breathe (one swell every 7 s, travelling outward). It draws straight into its own on-screen
// canvas (never a freshly modified offscreen canvas per frame). The geometry is the static cache's (render/map.js),
// drawn with the transform that places the cache on screen, so the breathing stays glued to the map while it pans
// and zooms. The loop runs only while motion is on, pauses when the tab is hidden, and stops when motion is off.
import { clamp } from "./art/paper.js";
import { strokeRings, RING, ANIM_RINGS, DELTA_KEEP } from "./art/base.js";

const STORE = "dutchatlas.motion.enabled";
const FRAME_MS = 80;

function loadChoice() {
  try { const v = localStorage.getItem(STORE); return v === "1" ? true : v === "0" ? false : null; } catch { return null; }
}
function saveChoice(on) {
  try { localStorage.setItem(STORE, on ? "1" : "0"); } catch { /* private mode: the choice lasts for this visit */ }
}

/**
 * canvas: the motion canvas; cam: the Camera.
 * Returns {setBase({vp, v, G}), setLens(on), resize(cssW, cssH, dpr), sync(), set(on), enabled, stats(), probe(n)}.
 * Motion starts off when the system asks for reduced motion, on otherwise, unless the user chose before.
 */
export function createMotion({ canvas, cam }) {
  const ctx = canvas.getContext("2d");
  const sysReduced = (() => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } })();
  const S = { on: loadChoice() ?? !sysReduced, t: 0, ms: 0, frames: 0, lens: false };
  let base = null, dpr = 1, raf = 0, lastClock = 0, lastDraw = 0, lastSync = -1;
  document.body.classList.toggle("still", !S.on);

  function xform() {
    const k = cam.scale / base.vp.s, [dx, dy] = cam.toScreen(base.vp.x0, base.vp.y0);
    return [dpr * k, 0, 0, dpr * k, dpr * dx, dpr * dy];
  }

  // The breathing water-lines (rings 1-4; 5-9 are static in the base)
  function draw() {
    const g = ctx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    if (!base || !S.on) return;
    const t0 = performance.now(), G = base.G, v = base.v;
    g.setTransform(...xform());
    g.lineJoin = "round";
    g.lineCap = "round";
    const t = S.t, om = (2 * Math.PI) / 7, AMP = [1.4, 1.0, 0.62, 0.28];
    const ph = (k) => 0.5 * (1 - Math.cos(om * t - (k - 1) * 0.75));
    const rad = (k) => k * RING.sp + AMP[k - 1] * ph(k), am = S.lens ? 0.55 : 1;
    const pulse = (k) => 1 - 0.22 * ph(k) * (1 - (k - 1) / 4); // a swelling line lightens a little
    strokeRings(g, G.shore, DELTA_KEEP + 1, ANIM_RINGS, rad, am, pulse);
    g.globalCompositeOperation = "destination-out";
    g.fillStyle = "#000";
    g.fill(G.delta, "evenodd");
    strokeRings(g, G.shore, 1, DELTA_KEEP, rad, am, pulse);
    g.globalCompositeOperation = "destination-in";
    g.drawImage(G.waterMask, 0, 0, v.w, v.h);
    g.globalCompositeOperation = "source-over";
    S.ms = S.ms * 0.9 + (performance.now() - t0) * 0.1;
    S.frames++;
  }

  function tick(now) {
    raf = 0;
    if (document.hidden || !S.on) return;
    S.t += clamp((now - lastClock) / 1000, 0, 0.1);
    lastClock = now;
    if (now - lastSync > 12 && now - lastDraw >= FRAME_MS) { // main already drew this frame while the camera moved
      draw();
      lastDraw = now;
    }
    raf = requestAnimationFrame(tick);
  }
  function kick() {
    if (!raf && !document.hidden && S.on) {
      lastClock = performance.now();
      raf = requestAnimationFrame(tick);
    }
  }
  function sync() {
    lastSync = performance.now();
    draw();
    kick();
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) sync(); });

  return {
    setBase(b) { base = b; },
    setLens(on) { S.lens = !!on; },
    resize(w, h, r) {
      dpr = r;
      canvas.width = Math.round(w * r);
      canvas.height = Math.round(h * r);
      canvas.style.width = w + "px";
      canvas.style.height = h + "px";
    },
    sync,
    get enabled() { return S.on; },
    set(on) {
      S.on = !!on;
      saveChoice(S.on);
      document.body.classList.toggle("still", !S.on);
      if (!S.on && raf) { cancelAnimationFrame(raf); raf = 0; }
      sync(); // draws the rings (on) or clears the canvas (off); the loop restarts only when on
    },
    stats: () => ({ ms: S.ms, frames: S.frames, running: !!raf, on: S.on }),
    // A cost probe: n frames plus a 1-px readback that makes the GPU finish (ms per frame). Always draws, even when off.
    probe(n = 30) {
      const was = S.on;
      S.on = true;
      const t0 = performance.now();
      for (let i = 0; i < n; i++) { S.t += 0.04; draw(); }
      ctx.getImageData(0, 0, 1, 1);
      const ms = (performance.now() - t0) / n;
      S.on = was;
      draw();
      return { ms };
    },
  };
}

/** The top-bar Motion button as a plain on/off toggle (pressed = breathing shorelines on). */
export function initMotionToggle(motion, button) {
  const show = () => {
    const on = motion.enabled;
    button.setAttribute("aria-pressed", String(on));
    button.title = on ? "Motion is on: the shorelines breathe. Click to turn it off." : "Motion is off. Click to make the shorelines breathe.";
  };
  button.onclick = () => { motion.set(!motion.enabled); show(); };
  show();
}
