// Citizen figures for the City View's rows (citizens.json): one small person per group, drawn as the staffage of an
// engraved atlas. Iron-gall ink outlines, a flat hand-coloured wash for the clothes in the atlas palette (NOTES §1),
// the shadow side cross-hatched in hairlines, one parchment tone for every face (the rows describe work, age,
// birthplace, schooling and households, never race), and a hatched patch of ground under the feet. Canvas 2D paths,
// no images. usaciv's figures (gilt-rimmed tokens, gradients) and its US categories are gone.
//
//   figureCanvas(row, key, cssH, dpr) → canvas   a cached canvas of one figure, cssH css px tall, 2:3 aspect
//   CATEGORY_COLOR[row][key]                     the wash a group uses in figures, legends and the national bar

export const CATEGORY_COLOR = {
  work: {
    agriculture: "#7f9a55", industry: "#a8693a", trade: "#d6a640", business: "#4e6b85",
    public: "#7d5a86", health: "#ece4d2", culture: "#b84a3a",
  },
  age: { child: "#e2bf55", young: "#7f9a55", adult: "#4e6b85", midlife: "#a8693a", elder: "#9a8f84" },
  origin: { born_nl: "#d98a3a", born_europe: "#4e6b85", born_outside: "#7f9a55" },
  education: { low: "#cdb98e", middle: "#7f97a6", high: "#3f5a72" },
  households: { single: "#c9905a", couple: "#7f9a55", family: "#b84a3a" },
};
// The swatch for a legend: health's linen would vanish on paper, so its key shows the vermilion of its cross.
export const SWATCH = { work: { health: "#c9bc9e" } };
export const swatchOf = (row, key) => SWATCH[row]?.[key] || CATEGORY_COLOR[row]?.[key] || "#9a8f84";

const INK = "#3b2b1c";
const SKIN = "#f2dfbd"; // one parchment tone for every face
const HAIR = "#6b5034";
const LEGS = "#5a4a3a";
const PAPER = "#f6ecd2";
const VERM = "#a8432a";

const cache = new Map(); // `${row}|${key}|${cssH}|${dpr}` → canvas

export function figureCanvas(row, key, cssH, dpr = 1) {
  const k = `${row}|${key}|${cssH}|${dpr}`;
  let cv = cache.get(k);
  if (cv) return cv;
  const cssW = Math.round((cssH * 2) / 3);
  cv = document.createElement("canvas");
  cv.width = Math.ceil(cssW * dpr);
  cv.height = Math.ceil(cssH * dpr);
  const ctx = cv.getContext("2d");
  ctx.scale(dpr, dpr);
  // Art units: the box is 2 × 3 units (x 0..2, y 0..3), feet at y ≈ 2.86. One unit = cssH / 3 css px.
  const u = cssH / 3;
  ctx.scale(u, u);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const hair = Math.max(0.05, 0.85 / u); // the ink line stays about 0.85 css px whatever the size
  paint(ctx, row, key, CATEGORY_COLOR[row]?.[key] || "#9a8f84", hair);
  cache.set(k, cv);
  return cv;
}

// --- drawing kit (art units) --------------------------------------------------------------------------------------
let LW = 0.075; // ink line width for the figure being drawn

function inked(ctx, fill, lw = LW) {
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  ctx.lineWidth = lw;
  ctx.strokeStyle = INK;
  ctx.stroke();
}

/** Cross-hatch the current path's right-hand part (the shadow side): hairlines at 45°, `gap` apart. */
function hatch(ctx, x0, y0, x1, y1, gap = 0.2, alpha = 0.42) {
  ctx.save();
  ctx.clip();
  ctx.beginPath();
  ctx.rect(x0, y0, x1 - x0, y1 - y0);
  ctx.clip();
  ctx.beginPath();
  for (let t = x0 - (y1 - y0); t < x1; t += gap) {
    ctx.moveTo(t, y1);
    ctx.lineTo(t + (y1 - y0), y0);
  }
  ctx.strokeStyle = `rgba(59,43,28,${alpha})`;
  ctx.lineWidth = LW * 0.55;
  ctx.stroke();
  ctx.restore();
}

function ground(ctx, cx, w = 0.62) {
  ctx.beginPath();
  ctx.ellipse(cx, 2.88, w, 0.09, 0, 0, Math.PI * 2);
  ctx.save();
  ctx.clip();
  ctx.beginPath();
  for (let x = cx - w; x < cx + w; x += 0.13) {
    ctx.moveTo(x, 2.98);
    ctx.lineTo(x + 0.12, 2.78);
  }
  ctx.strokeStyle = "rgba(59,43,28,.5)";
  ctx.lineWidth = LW * 0.5;
  ctx.stroke();
  ctx.restore();
}

function head(ctx, x, y, r, hair = HAIR) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  inked(ctx, SKIN);
  if (hair) {
    ctx.beginPath();
    ctx.arc(x, y, r, Math.PI * 1.02, Math.PI * 1.98);
    ctx.quadraticCurveTo(x, y - r * 0.35, x - r * 0.99, y - r * 0.06);
    ctx.closePath();
    ctx.fillStyle = hair;
    ctx.fill();
  }
}

/** A coat or dress: shoulders at y0, hem at y1, half widths ws (shoulders) and wh (hem); hatched on the shadow side. */
function torso(ctx, cx, y0, y1, ws, wh, color) {
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(cx - ws, y0 + 0.16);
    ctx.quadraticCurveTo(cx - ws, y0, cx - ws + 0.16, y0);
    ctx.lineTo(cx + ws - 0.16, y0);
    ctx.quadraticCurveTo(cx + ws, y0, cx + ws, y0 + 0.16);
    ctx.lineTo(cx + wh, y1);
    ctx.lineTo(cx - wh, y1);
    ctx.closePath();
  };
  path();
  ctx.fillStyle = color;
  ctx.fill();
  path();
  hatch(ctx, cx + ws * 0.25, y0, cx + Math.max(ws, wh) + 0.1, y1, 0.19);
  path();
  inked(ctx, null);
}

function legs(ctx, cx, y0, y1, w, stride = 0) {
  for (const s of [-1, 1]) {
    const x = cx + s * w * 0.55;
    ctx.beginPath();
    ctx.moveTo(x - w * 0.4, y0);
    ctx.lineTo(x + w * 0.4, y0);
    ctx.lineTo(x + w * 0.34 + s * stride, y1);
    ctx.lineTo(x - w * 0.34 + s * stride, y1);
    ctx.closePath();
    inked(ctx, LEGS, LW * 0.8);
  }
  // shoes
  for (const s of [-1, 1]) {
    const x = cx + s * w * 0.55 + s * stride;
    ctx.beginPath();
    ctx.ellipse(x + s * 0.04, y1, w * 0.45, w * 0.17, 0, 0, Math.PI * 2);
    inked(ctx, INK, LW * 0.6);
  }
}

/** A standing person; returns anchors for accessories. s scales (children, couples); cx moves it across the box. */
function person(ctx, color, { s = 1, cx = 1, hair = HAIR, stride = 0, wide = 0, shadow = true } = {}) {
  const feet = 2.84;
  const hTot = 2.5 * s;
  const top = feet - hTot;
  const hr = 0.35 * s;
  const hy = top + hr;
  const sh = hy + hr + 0.05 * s;
  const hip = sh + 0.95 * s;
  if (shadow) ground(ctx, cx, 0.55 * s + 0.08);
  legs(ctx, cx, hip - 0.05, feet - 0.05 * s, 0.3 * s, stride);
  torso(ctx, cx, sh, hip, (0.52 + wide) * s, (0.44 + wide) * s, color);
  head(ctx, cx, hy, hr, hair);
  return { hx: cx, hy, hr, sh, hip, feet, s, cx };
}

function rect(ctx, x, y, w, h, fill, lw = LW) {
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  inked(ctx, fill, lw);
}

function collar(ctx, p, fill = PAPER) {
  ctx.beginPath();
  ctx.moveTo(p.cx - 0.2 * p.s, p.sh);
  ctx.lineTo(p.cx, p.sh + 0.2 * p.s);
  ctx.lineTo(p.cx + 0.2 * p.s, p.sh);
  ctx.closePath();
  inked(ctx, fill, LW * 0.6);
}

function brimHat(ctx, p, fill = INK, crown = INK) {
  // the wide-brimmed hat of a Golden Age burgher
  ctx.beginPath();
  ctx.ellipse(p.hx, p.hy - p.hr * 0.55, p.hr * 1.7, p.hr * 0.3, 0, 0, Math.PI * 2);
  inked(ctx, fill, LW * 0.7);
  ctx.beginPath();
  ctx.moveTo(p.hx - p.hr * 0.78, p.hy - p.hr * 0.6);
  ctx.lineTo(p.hx - p.hr * 0.62, p.hy - p.hr * 1.65);
  ctx.lineTo(p.hx + p.hr * 0.62, p.hy - p.hr * 1.65);
  ctx.lineTo(p.hx + p.hr * 0.78, p.hy - p.hr * 0.6);
  ctx.closePath();
  inked(ctx, crown, LW * 0.7);
}

function paint(ctx, row, key, color, hair) {
  LW = hair;
  const f = PAINT[row]?.[key];
  if (f) f(ctx, color);
  else person(ctx, color);
}

// --- the figures ----------------------------------------------------------------------------------------------------
const PAINT = {
  work: {
    agriculture(ctx, c) {
      // a farmer with a straw hat and a pitchfork
      ctx.beginPath();
      ctx.moveTo(1.62, 2.86);
      ctx.lineTo(1.62, 0.95);
      inked(ctx, null, LW * 1.4);
      ctx.beginPath();
      for (const dx of [-0.16, 0, 0.16]) { ctx.moveTo(1.62 + dx, 0.95); ctx.lineTo(1.62 + dx, 0.62); }
      ctx.moveTo(1.46, 0.95);
      ctx.lineTo(1.78, 0.95);
      inked(ctx, null, LW);
      const p = person(ctx, c, { cx: 0.92 });
      ctx.beginPath();
      ctx.ellipse(p.hx, p.hy - p.hr * 0.5, p.hr * 1.75, p.hr * 0.3, 0, 0, Math.PI * 2);
      inked(ctx, "#e6c878", LW * 0.7);
      ctx.beginPath();
      ctx.arc(p.hx, p.hy - p.hr * 0.55, p.hr * 0.78, Math.PI, 0);
      ctx.closePath();
      inked(ctx, "#d9b45a", LW * 0.7);
    },
    industry(ctx, c) {
      // a worker in a flat cap with a hammer over the shoulder
      const p = person(ctx, c, { cx: 0.95 });
      ctx.beginPath();
      ctx.arc(p.hx, p.hy - p.hr * 0.25, p.hr * 1.02, Math.PI, 0);
      ctx.lineTo(p.hx + p.hr * 1.5, p.hy - p.hr * 0.22);
      ctx.closePath();
      inked(ctx, "#5a4a3a", LW * 0.7);
      ctx.beginPath();
      ctx.moveTo(1.18, p.sh + 0.55);
      ctx.lineTo(1.72, p.sh - 0.25);
      inked(ctx, null, LW * 1.6);
      ctx.save();
      ctx.translate(1.74, p.sh - 0.3);
      ctx.rotate(0.6);
      rect(ctx, -0.26, -0.11, 0.52, 0.22, "#b9b4a8", LW * 0.8);
      ctx.restore();
    },
    trade(ctx, c) {
      // a trader in an apron, carrying a bale
      const p = person(ctx, c, { cx: 0.88 });
      ctx.beginPath();
      ctx.moveTo(p.cx - 0.3, p.sh + 0.32);
      ctx.lineTo(p.cx + 0.3, p.sh + 0.32);
      ctx.lineTo(p.cx + 0.36, p.hip + 0.22);
      ctx.lineTo(p.cx - 0.36, p.hip + 0.22);
      ctx.closePath();
      inked(ctx, PAPER, LW * 0.7);
      rect(ctx, 1.22, 1.86, 0.66, 0.6, "#c99a52", LW * 0.9);
      ctx.beginPath();
      ctx.moveTo(1.22, 2.16); ctx.lineTo(1.88, 2.16);
      ctx.moveTo(1.55, 1.86); ctx.lineTo(1.55, 2.46);
      inked(ctx, null, LW * 0.6);
    },
    business(ctx, c) {
      // a merchant in a dark coat with a white collar and a ledger case
      const p = person(ctx, c, { cx: 0.9 });
      collar(ctx, p);
      ctx.beginPath();
      ctx.moveTo(p.cx - 0.05, p.sh + 0.08);
      ctx.lineTo(p.cx + 0.05, p.sh + 0.08);
      ctx.lineTo(p.cx + 0.07, p.sh + 0.52);
      ctx.lineTo(p.cx, p.sh + 0.6);
      ctx.lineTo(p.cx - 0.07, p.sh + 0.52);
      ctx.closePath();
      ctx.fillStyle = VERM;
      ctx.fill();
      rect(ctx, 1.34, 1.98, 0.56, 0.42, "#8a5a32", LW * 0.9);
      ctx.beginPath();
      ctx.moveTo(1.52, 1.98); ctx.lineTo(1.52, 1.88); ctx.lineTo(1.72, 1.88); ctx.lineTo(1.72, 1.98);
      inked(ctx, null, LW * 0.7);
    },
    public(ctx, c) {
      // a clerk or teacher holding an open book
      const p = person(ctx, c);
      collar(ctx, p);
      ctx.beginPath();
      ctx.moveTo(1.0, 1.78);
      ctx.quadraticCurveTo(0.72, 1.66, 0.38, 1.74);
      ctx.lineTo(0.38, 2.12);
      ctx.quadraticCurveTo(0.72, 2.04, 1.0, 2.16);
      ctx.quadraticCurveTo(1.28, 2.04, 1.62, 2.12);
      ctx.lineTo(1.62, 1.74);
      ctx.quadraticCurveTo(1.28, 1.66, 1.0, 1.78);
      ctx.closePath();
      inked(ctx, PAPER, LW * 0.8);
      ctx.beginPath();
      ctx.moveTo(1.0, 1.78); ctx.lineTo(1.0, 2.16);
      for (const y of [1.86, 1.95, 2.04]) { ctx.moveTo(0.5, y); ctx.lineTo(0.88, y + 0.02); ctx.moveTo(1.12, y + 0.02); ctx.lineTo(1.5, y); }
      inked(ctx, null, LW * 0.45);
    },
    health(ctx, c) {
      // a nurse in linen with a vermilion cross
      const p = person(ctx, c, { hair: HAIR });
      ctx.beginPath();
      ctx.moveTo(p.hx - p.hr * 1.05, p.hy - p.hr * 0.2);
      ctx.quadraticCurveTo(p.hx, p.hy - p.hr * 1.75, p.hx + p.hr * 1.05, p.hy - p.hr * 0.2);
      ctx.closePath();
      inked(ctx, PAPER, LW * 0.7);
      ctx.fillStyle = VERM;
      ctx.fillRect(p.cx - 0.17, p.sh + 0.3, 0.34, 0.11);
      ctx.fillRect(p.cx - 0.055, p.sh + 0.185, 0.11, 0.34);
    },
    culture(ctx, c) {
      // a musician with a lute
      const p = person(ctx, c, { cx: 0.9 });
      collar(ctx, p);
      ctx.save();
      ctx.translate(1.3, 2.02);
      ctx.rotate(-0.75);
      ctx.beginPath();
      ctx.moveTo(0.18, 0);
      ctx.lineTo(0.92, 0);
      inked(ctx, null, LW * 1.4);
      ctx.beginPath();
      ctx.ellipse(0, 0, 0.3, 0.24, 0, 0, Math.PI * 2);
      inked(ctx, "#a8784a", LW * 0.9);
      ctx.beginPath();
      ctx.arc(0.02, 0, 0.07, 0, Math.PI * 2);
      ctx.fillStyle = INK;
      ctx.fill();
      ctx.restore();
      void p;
    },
  },
  age: {
    child(ctx, c) {
      // a child with a hoop and stick, as in a Golden Age street scene
      ctx.beginPath();
      ctx.arc(1.48, 2.34, 0.42, 0, Math.PI * 2);
      inked(ctx, null, LW * 1.1);
      const p = person(ctx, c, { s: 0.64, cx: 0.78 });
      ctx.beginPath();
      ctx.moveTo(p.cx + 0.22, p.sh + 0.25);
      ctx.lineTo(1.2, 2.2);
      inked(ctx, null, LW * 0.9);
    },
    young(ctx, c) {
      const p = person(ctx, c, { stride: 0.1, cx: 0.92 });
      rect(ctx, p.cx + 0.44, p.sh + 0.08, 0.26, 0.62, "#a8784a", LW * 0.8);
    },
    adult(ctx, c) {
      const p = person(ctx, c);
      collar(ctx, p);
    },
    midlife(ctx, c) {
      const p = person(ctx, c, { wide: 0.05 });
      collar(ctx, p);
      brimHat(ctx, p);
    },
    elder(ctx, c) {
      ctx.save();
      ctx.translate(0.85, 2.86);
      ctx.rotate(-0.07);
      ctx.translate(-0.85, -2.86);
      person(ctx, c, { s: 0.94, cx: 0.85, hair: "#e4ddd0" });
      ctx.restore();
      ctx.beginPath();
      ctx.moveTo(1.6, 2.86);
      ctx.lineTo(1.53, 1.82);
      ctx.quadraticCurveTo(1.53, 1.64, 1.34, 1.7);
      inked(ctx, null, LW * 1.5);
    },
  },
  origin: {
    born_nl(ctx, c) {
      // born here: holding a tulip
      const p = person(ctx, c, { cx: 0.88 });
      collar(ctx, p);
      ctx.beginPath();
      ctx.moveTo(1.5, 2.2);
      ctx.quadraticCurveTo(1.56, 1.7, 1.56, 1.3);
      inked(ctx, null, LW * 1.1);
      ctx.beginPath();
      ctx.moveTo(1.56, 1.5);
      ctx.quadraticCurveTo(1.78, 1.62, 1.76, 1.82);
      ctx.quadraticCurveTo(1.6, 1.72, 1.56, 1.5);
      inked(ctx, "#7f9a55", LW * 0.6);
      ctx.beginPath();
      ctx.moveTo(1.38, 1.02);
      ctx.lineTo(1.46, 1.18);
      ctx.lineTo(1.56, 1.0);
      ctx.lineTo(1.66, 1.18);
      ctx.lineTo(1.74, 1.02);
      ctx.quadraticCurveTo(1.76, 1.34, 1.56, 1.34);
      ctx.quadraticCurveTo(1.36, 1.34, 1.38, 1.02);
      ctx.closePath();
      inked(ctx, VERM, LW * 0.7);
    },
    born_europe(ctx, c) {
      // from elsewhere in Europe: with a travelling case
      person(ctx, c, { stride: 0.1, cx: 0.88 });
      rect(ctx, 1.32, 2.08, 0.54, 0.48, "#8a5a32", LW * 0.9);
      ctx.beginPath();
      ctx.moveTo(1.48, 2.08); ctx.lineTo(1.48, 1.96); ctx.lineTo(1.7, 1.96); ctx.lineTo(1.7, 2.08);
      ctx.moveTo(1.32, 2.3); ctx.lineTo(1.86, 2.3);
      inked(ctx, null, LW * 0.6);
    },
    born_outside(ctx, c) {
      // from outside Europe: with a terrestrial globe
      person(ctx, c, { cx: 0.86 });
      ctx.beginPath();
      ctx.moveTo(1.56, 2.54); ctx.lineTo(1.56, 2.72);
      ctx.moveTo(1.36, 2.74); ctx.lineTo(1.76, 2.74);
      inked(ctx, null, LW * 1.1);
      ctx.beginPath();
      ctx.arc(1.56, 2.16, 0.36, 0, Math.PI * 2);
      inked(ctx, "#b7cbc4", LW * 0.9);
      ctx.beginPath();
      ctx.ellipse(1.56, 2.16, 0.15, 0.36, 0, 0, Math.PI * 2);
      ctx.moveTo(1.2, 2.16); ctx.lineTo(1.92, 2.16);
      ctx.moveTo(1.26, 1.98); ctx.quadraticCurveTo(1.56, 2.06, 1.86, 1.98);
      ctx.moveTo(1.26, 2.34); ctx.quadraticCurveTo(1.56, 2.26, 1.86, 2.34);
      inked(ctx, null, LW * 0.5);
    },
  },
  education: {
    low(ctx, c) {
      const p = person(ctx, c);
      collar(ctx, p);
    },
    middle(ctx, c) {
      // a closed book under the arm
      const p = person(ctx, c, { cx: 0.92 });
      collar(ctx, p);
      ctx.save();
      ctx.translate(1.5, 2.0);
      ctx.rotate(-0.18);
      rect(ctx, -0.24, -0.34, 0.48, 0.66, "#7a4a3a", LW * 0.9);
      ctx.fillStyle = PAPER;
      ctx.fillRect(0.17, -0.3, 0.05, 0.58);
      ctx.restore();
    },
    high(ctx, c) {
      // a graduate's cap and a sealed scroll
      const p = person(ctx, c, { cx: 0.9 });
      const y = p.hy - p.hr * 0.8;
      ctx.beginPath();
      ctx.moveTo(p.hx - 0.52, y); ctx.lineTo(p.hx, y - 0.19); ctx.lineTo(p.hx + 0.52, y); ctx.lineTo(p.hx, y + 0.19);
      ctx.closePath();
      inked(ctx, INK, LW * 0.6);
      ctx.save();
      ctx.translate(1.5, 2.04);
      ctx.rotate(-0.5);
      rect(ctx, -0.4, -0.1, 0.8, 0.2, PAPER, LW * 0.8);
      ctx.fillStyle = VERM;
      ctx.beginPath();
      ctx.arc(0.02, 0.12, 0.08, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    },
  },
  households: {
    single(ctx, c) {
      // one person at a door
      ctx.beginPath();
      ctx.moveTo(1.3, 2.86); ctx.lineTo(1.3, 1.2); ctx.quadraticCurveTo(1.6, 0.96, 1.9, 1.2); ctx.lineTo(1.9, 2.86);
      inked(ctx, "#e2d4b4", LW * 0.9);
      const p = person(ctx, c, { s: 0.9, cx: 0.78 });
      void p;
    },
    couple(ctx, c) {
      person(ctx, c, { s: 0.78, cx: 0.56 });
      person(ctx, c, { s: 0.82, cx: 1.42 });
    },
    family(ctx, c) {
      person(ctx, c, { s: 0.84, cx: 0.62 });
      person(ctx, "#e2bf55", { s: 0.52, cx: 1.48 });
    },
  },
};
