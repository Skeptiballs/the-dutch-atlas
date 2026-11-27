// The map's frame (NOTES §3, §8, §12): the neatline with its graduated degree band and degree labels, computed from
// the real projection (RD New -> WGS84, so the meridians' slight convergence shows in the ticks), plus the
// scale bar and the compass rose (DOM SVG). The map inside is clipped to the neatline by painting the margin.
import { P, FONT_SC, FONT_IT } from "./art/paper.js";

const STEPS = [1, 2, 5, 10, 15, 20, 30, 60]; // arc minutes

export function frameRect(cssW, cssH, topbarH = 40) {
  const phone = cssW <= 700, m = phone ? 5 : 8;
  return { phone, m, x0: m, y0: topbarH + m, x1: cssW - m, y1: cssH - m, b: 5 };
}

/** canvas: a fixed full-screen canvas over the map; geo: makeGeo(); returns {resize, draw(force)}. */
export function createFrame(canvas, cam, geo, { scalebar = null, compass = null, topbarH = 40 } = {}) {
  const g = canvas.getContext("2d");
  let cssW = 1, cssH = 1, dpr = 1, sig = "", lastKm = 0;
  // Marginal notes for what lies just beyond the frame (NOTES §12): [{id, dir: "N"|"W", bb: [x0, y0, x1, y1] km,
  // name, rest, onClick}], set by the map extension; noteHits = where they were drawn (css px boxes).
  let notes = [], noteHits = [];
  if (compass) compass.innerHTML = compassSVG();

  const fmt = (deg, st) => {
    const d = Math.floor(deg + 1e-9), mm = Math.round((deg - d) * 60);
    return st >= 60 || mm === 0 ? `${d}°` : `${d}°${String(mm).padStart(2, "0")}′`;
  };
  // Where the graticule values `st` (minutes) cross one edge: [{v, at}] with at in css px along the edge.
  function crossings(a0, a1, val, st0) {
    const n = Math.max(8, Math.ceil(Math.abs(a1 - a0) / 3)), xs = [], vs = [];
    for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; xs.push(a); vs.push(val(a)); }
    const lo = Math.min(vs[0], vs[n]), hi = Math.max(vs[0], vs[n]);
    const pxPerMin = Math.abs(a1 - a0) / ((hi - lo) * 60 || 1);
    const st = st0 ?? (STEPS.find((s) => s * pxPerMin >= 26) || 60);
    const out = [];
    for (let k = Math.floor((lo * 60) / st) - 1; k <= Math.ceil((hi * 60) / st) + 1; k++) {
      const t = (k * st) / 60;
      for (let i = 0; i < n; i++) {
        const u = vs[i], w = vs[i + 1];
        if ((u - t) * (w - t) <= 0 && u !== w) { out.push({ k, v: t, at: xs[i] + ((t - u) / (w - u)) * (xs[i + 1] - xs[i]) }); break; }
      }
    }
    return { st, out };
  }

  function draw(force = false) {
    const s = `${cam.x.toFixed(4)},${cam.y.toFixed(4)},${cam.scale.toFixed(5)},${cssW},${cssH}`;
    if (!force && s === sig) return;
    sig = s;
    const F = frameRect(cssW, cssH, topbarH), { x0, y0, x1, y1, b } = F;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, cssW, cssH);
    // the paper margin outside the neatline
    g.fillStyle = P.paper;
    g.fillRect(0, 0, cssW, y0);
    g.fillRect(0, y1, cssW, cssH - y1);
    g.fillRect(0, y0, x0, y1 - y0);
    g.fillRect(x1, y0, cssW - x1, y1 - y0);
    g.strokeStyle = P.ink;
    g.lineWidth = 1.5;
    g.strokeRect(x0 + 0.75, y0 + 0.75, x1 - x0 - 1.5, y1 - y0 - 1.5);
    updateScale();
    noteHits = [];
    if (F.phone) return;
    const ix0 = x0 + b + 1.5, iy0 = y0 + b + 1.5, ix1 = x1 - b - 1.5, iy1 = y1 - b - 1.5;
    g.lineWidth = 0.6;
    g.strokeRect(ix0 + 0.3, iy0 + 0.3, ix1 - ix0 - 0.6, iy1 - iy0 - 0.6);
    drawNotes(ix0, iy0, ix1, iy1);
    g.fillStyle = P.ink;
    g.font = `italic 10.5px ${FONT_IT}`;
    g.textBaseline = "middle";
    const lonAt = (sx, sy) => geo.toLonLat(...cam.toWorld(sx, sy))[0];
    const latAt = (sx, sy) => geo.toLonLat(...cam.toWorld(sx, sy))[1];
    // longitude: bands top and bottom, labels along the top
    const top = crossings(ix0, ix1, (x) => lonAt(x, iy0));
    const bot = crossings(ix0, ix1, (x) => lonAt(x, iy1), top.st);
    // alternate dark and light lengths between successive crossings (and the edge ends)
    const band = (list, lo, hi, val, rect) => {
      const cuts = [lo, ...list.out.map((p) => p.at).filter((a) => a > lo && a < hi).sort((p, q) => p - q), hi];
      for (let i = 0; i < cuts.length - 1; i++) {
        const a = cuts[i], c = cuts[i + 1];
        if (c - a < 0.3) continue;
        if (Math.floor((val((a + c) / 2) * 60) / list.st) & 1) rect(a, c);
      }
    };
    band(top, ix0, ix1, (x) => lonAt(x, iy0), (a, c) => g.fillRect(a, y0 + 1.5, c - a, b));
    band(bot, ix0, ix1, (x) => lonAt(x, iy1), (a, c) => g.fillRect(a, iy1 + 0.2, c - a, b));
    g.textAlign = "center";
    // a degree label under a note is skipped
    const underNote = (dir, a, pad) => noteHits.some((h) => h.note.dir === dir && (dir === "N" ? a > h.box[0] - pad && a < h.box[2] + pad : Math.abs(a - h.ty) < pad));
    for (const p of top.out) {
      if (Math.abs((p.v * 60) / (top.st * 2) - Math.round((p.v * 60) / (top.st * 2))) > 1e-6) continue;
      if (p.at > ix0 + 40 && p.at < ix1 - 40 && !underNote("N", p.at, 18)) g.fillText(fmt(p.v, top.st), p.at, iy0 + 11);
    }
    // latitude: bands left and right, labels inside both edges
    const left = crossings(iy0, iy1, (y) => latAt(ix0, y));
    const right = crossings(iy0, iy1, (y) => latAt(ix1, y), left.st);
    band(left, iy0, iy1, (y) => latAt(ix0, y), (a, c) => g.fillRect(x0 + 1.5, a, b, c - a));
    band(right, iy0, iy1, (y) => latAt(ix1, y), (a, c) => g.fillRect(ix1 + 0.2, a, b, c - a));
    const labelLat = (list, x, align) => {
      g.textAlign = align;
      for (const p of list.out) {
        if (Math.abs((p.v * 60) / (list.st * 2) - Math.round((p.v * 60) / (list.st * 2))) > 1e-6) continue;
        if (p.at > iy0 + 40 && p.at < iy1 - 70 && !(align === "left" && underNote("W", p.at, 14))) g.fillText(fmt(p.v, list.st), x, p.at);
      }
    };
    labelLat(left, ix0 + 5, "left");
    labelLat(right, ix1 - 5, "right");
  }

  // A park within ~420 px beyond the top (N) or left (W) edge: an arrow out of the frame and "GEMINI 150 turbines,
  // 56 km north of Schiermonnikoog" in the register of the degree labels, at the park's true longitude (latitude).
  function drawNotes(ix0, iy0, ix1, iy1) {
    const textW = (t, font, ls) => {
      g.font = font;
      if ("letterSpacing" in g) g.letterSpacing = `${ls}px`;
      const w = g.measureText(t).width;
      if ("letterSpacing" in g) g.letterSpacing = "0px";
      return w;
    };
    const SC = `10.5px ${FONT_SC}`, IT = `italic 10.5px ${FONT_IT}`;
    for (const n of notes) {
      const tw = textW(n.name, SC, 0.6) + textW(n.rest, IT, 0);
      let ax, ay, tx, ty;
      if (n.dir === "N") {
        const yb = cam.toScreen(0, n.bb[3])[1];
        if (!(yb < iy0 && iy0 - yb < 420)) continue;
        const x = cam.toScreen((n.bb[0] + n.bb[2]) / 2, 0)[0];
        if (x < ix0 + 50 || x > ix1 - 50) continue;
        const left = x + 8 + tw > ix1 - 30;
        [ax, ay, tx, ty] = [x, iy0, left ? x - 8 - tw : x + 8, iy0 + 11];
      } else {
        const xr = cam.toScreen(n.bb[2], 0)[0];
        if (!(xr < ix0 && ix0 - xr < 420)) continue;
        const y = cam.toScreen(0, (n.bb[1] + n.bb[3]) / 2)[1];
        if (y < iy0 + 60 || y > iy1 - 60) continue;
        [ax, ay, tx, ty] = [ix0, y, ix0 + 20, y];
      }
      g.save();
      g.strokeStyle = P.ink;
      g.fillStyle = P.ink;
      g.lineWidth = 0.7;
      g.lineCap = "round";
      g.beginPath();
      if (n.dir === "N") {
        g.moveTo(ax, ay + 22);
        g.lineTo(ax, ay + 3);
        g.stroke();
        g.beginPath();
        g.moveTo(ax, ay + 1.5);
        g.lineTo(ax - 2.6, ay + 7.5);
        g.lineTo(ax + 2.6, ay + 7.5);
      } else {
        g.moveTo(ax + 16, ay);
        g.lineTo(ax + 3, ay);
        g.stroke();
        g.beginPath();
        g.moveTo(ax + 1.5, ay);
        g.lineTo(ax + 7.5, ay - 2.6);
        g.lineTo(ax + 7.5, ay + 2.6);
      }
      g.closePath();
      g.fill();
      g.textAlign = "left";
      g.textBaseline = "middle";
      g.lineJoin = "round";
      g.strokeStyle = "rgba(241,231,203,.9)";
      g.lineWidth = 3;
      g.font = SC;
      if ("letterSpacing" in g) g.letterSpacing = "0.6px";
      g.strokeText(n.name, tx, ty);
      g.fillText(n.name, tx, ty);
      const nw = g.measureText(n.name).width;
      g.font = IT;
      if ("letterSpacing" in g) g.letterSpacing = "0px";
      g.strokeText(n.rest, tx + nw, ty);
      g.fillText(n.rest, tx + nw, ty);
      g.restore();
      noteHits.push({ note: n, ty, box: [Math.min(ax, tx) - 6, ty - (n.dir === "N" ? 10 : 9), Math.max(ax, tx + tw) + 6, ty + (n.dir === "N" ? 14 : 9)] });
    }
  }

  function updateScale() {
    if (!scalebar) return;
    const nice = [1, 2, 5, 10, 20, 25, 50, 100], km = nice.find((k) => k * cam.scale >= 70) || 100, px = km * cam.scale;
    if (Math.abs(px - lastKm) < 0.05) return;
    lastKm = px;
    let svg = `<g transform="translate(6,4)"><rect x="0" y="0" width="${px.toFixed(1)}" height="4" fill="none" stroke="${P.ink}" stroke-width=".8"/>`;
    for (let i = 0; i < 4; i += 2) svg += `<rect x="${((px * i) / 4).toFixed(1)}" y="0" width="${(px / 4).toFixed(1)}" height="4" fill="${P.ink}"/>`;
    svg += `<text x="0" y="16" class="sb-t">0</text><text x="${px.toFixed(1)}" y="16" class="sb-t">${km} km</text></g>`;
    scalebar.setAttribute("width", Math.ceil(px + 24));
    scalebar.innerHTML = svg;
  }

  return {
    resize(w, h, r) {
      cssW = w;
      cssH = h;
      dpr = r;
      canvas.width = Math.round(w * r);
      canvas.height = Math.round(h * r);
      canvas.style.width = w + "px";
      canvas.style.height = h + "px";
      draw(true);
    },
    draw,
    rect: () => frameRect(cssW, cssH, topbarH),
    setNotes(list) {
      notes = Array.isArray(list) ? list : [];
      draw(true);
    },
    /** Where the notes stand (css px boxes), for the city banners to keep clear of. */
    noteBoxes: () => noteHits.map((h) => h.box),
    /** The note drawn under a screen point (css px), or null. */
    hitNote: (mx, my) => noteHits.find((h) => mx >= h.box[0] && mx <= h.box[2] && my >= h.box[1] && my <= h.box[3])?.note || null,
  };
}

function compassSVG() {
  const r = 24;
  let s = `<circle r="${r}" fill="rgba(244,234,208,.55)" stroke="${P.ink}" stroke-width=".9"/><circle r="${r - 3.5}" fill="none" stroke="${P.ink}" stroke-width=".5"/>`;
  for (let k = 0; k < 16; k++) {
    const a = (k * Math.PI) / 8 - Math.PI / 2, L = k % 4 === 0 ? r + 6 : k % 2 ? r * 0.52 : r * 0.78, w = k % 4 === 0 ? 4.6 : 2.9;
    const x1 = Math.cos(a) * L, y1 = Math.sin(a) * L, xl = Math.cos(a + Math.PI / 2) * w, yl = Math.sin(a + Math.PI / 2) * w;
    s += `<path d="M${x1.toFixed(1)} ${y1.toFixed(1)}L${xl.toFixed(1)} ${yl.toFixed(1)}L0 0Z" fill="${k % 2 ? "#f4ead0" : P.ink}" stroke="${P.ink}" stroke-width=".5"/>`;
    s += `<path d="M${x1.toFixed(1)} ${y1.toFixed(1)}L${(-xl).toFixed(1)} ${(-yl).toFixed(1)}L0 0Z" fill="${k % 2 ? P.ink : k === 0 ? P.verm : "#f4ead0"}" stroke="${P.ink}" stroke-width=".5"/>`;
  }
  s += `<circle r="2.2" fill="${P.verm}" stroke="${P.ink}" stroke-width=".5"/><text y="${-r - 10}" text-anchor="middle" class="cp-n">N</text>`;
  return s;
}
