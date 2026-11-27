// The advisors' emblems in the atlas's badge family (NOTES §18): a paper disc, the advisor's wash pooling at the rim,
// a ruled ink edge with a hairline inside, and the glyph in iron-gall ink. Inline SVG, original art. usaciv's gilt
// medallions are gone.
import { esc } from "./util.js";

const INK = "#3b2b1c";
const PAPER = "#f6ecd2";

const GLYPHS = {
  // a merchant's balance, a coin on one pan
  economy: `<path d="M32 16v30" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M16 22h32" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>
    <circle cx="32" cy="15" r="2.6" fill="${PAPER}" stroke="${INK}" stroke-width="1.3"/>
    <path d="m18 22-5 12M18 22l5 12M46 22l-5 12M46 22l5 12" stroke="${INK}" stroke-width="1" fill="none"/>
    <path d="M11 34h14c0 4-3 6.5-7 6.5S11 38 11 34zM39 34h14c0 4-3 6.5-7 6.5S39 38 39 34z" fill="${PAPER}" stroke="${INK}" stroke-width="1.3" stroke-linejoin="round"/>
    <ellipse cx="18" cy="32.6" rx="3.8" ry="1.6" fill="#d9b45a" stroke="${INK}" stroke-width="1"/>
    <path d="M24 50h16l-2.6-4.5H26.6z" fill="${PAPER}" stroke="${INK}" stroke-width="1.3" stroke-linejoin="round"/>`,
  // two citizens, one in front, with a brimmed hat
  people: `<circle cx="24" cy="24" r="6" fill="${PAPER}" stroke="${INK}" stroke-width="1.3"/>
    <path d="M13 47c0-8 5-13 11-13s11 5 11 13z" fill="#e2c7a8" stroke="${INK}" stroke-width="1.3"/>
    <circle cx="38" cy="27" r="6.8" fill="${PAPER}" stroke="${INK}" stroke-width="1.4"/>
    <path d="M29.5 22.5h17M33 22.5l1-5h8l1 5" fill="${INK}" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M25 52c0-9 6-15 13-15s13 6 13 15z" fill="${PAPER}" stroke="${INK}" stroke-width="1.4"/>
    <path d="M34 37.5 38 43l4-5.5" fill="none" stroke="${INK}" stroke-width="1.1"/>`,
  // a canal house with a stepped gable
  housing: `<path d="M19 51V31h3v-4h3.5v-4H29v-6h6v6h3.5v4H42v4h3v20z" fill="${PAPER}" stroke="${INK}" stroke-width="1.5" stroke-linejoin="round"/>
    <path d="M26 30h4v5h-4zM34 30h4v5h-4zM26 39h4v5h-4zM34 39h4v5h-4z" fill="#c98a6a" stroke="${INK}" stroke-width="1"/>
    <path d="M30 22h4v4h-4z" fill="${INK}"/>
    <path d="M29.5 51v-4.5a2.5 2.5 0 0 1 5 0V51" fill="#7a4a3a" stroke="${INK}" stroke-width="1"/>
    <path d="M14 51h36" stroke="${INK}" stroke-width="1.6" stroke-linecap="round"/>`,
  // a windmill: the Dutch mill that ground, sawed and drained
  energy: `<path d="M27 51 29.2 30h5.6L37 51z" fill="${PAPER}" stroke="${INK}" stroke-width="1.5" stroke-linejoin="round"/>
    <path d="M29.6 30a2.4 2.4 0 0 1 4.8 0" fill="${INK}"/>
    <g stroke="${INK}" stroke-width="1.2" fill="${PAPER}" stroke-linejoin="round">
      <path d="m32 27-13-13 2.4-2.4 13 13z"/><path d="m32 27 13-13 2.4 2.4-13 13z" transform="rotate(0 32 27)"/>
      <path d="m32 27 13 13-2.4 2.4-13-13z"/><path d="m32 27-13 13-2.4-2.4 13-13z"/>
    </g>
    <path d="m21 13 8 8M43 13l-8 8M43 41l-8-8M21 41l8-8" stroke="${INK}" stroke-width=".6" opacity=".7"/>
    <circle cx="32" cy="27" r="2.1" fill="${INK}"/>
    <path d="M30.5 51v-4h3v4" fill="${INK}"/>
    <path d="M14 51h36" stroke="${INK}" stroke-width="1.6" stroke-linecap="round"/>`,
  // a dike between the sea and a polder below its level
  land: `<circle cx="44" cy="17" r="4.4" fill="#e0c46a" stroke="${INK}" stroke-width="1.2"/>
    <path d="M10 33c3-2 5-2 8 0s5 2 8 0M10 38c3-2 5-2 8 0s5 2 8 0M10 43c3-2 5-2 8 0s5 2 8 0" fill="none" stroke="#5b8584" stroke-width="1.3" stroke-linecap="round"/>
    <path d="M23 47 30 29h5l7 12h12v8H10v-2z" fill="${PAPER}" stroke="${INK}" stroke-width="1.5" stroke-linejoin="round"/>
    <path d="M42 41v8M46 41v8M50 41v8" stroke="#7f9a55" stroke-width="1.2"/>
    <path d="M10 49h44" stroke="${INK}" stroke-width="1.4"/>`,
  // a compass rose
  explorer: `<circle cx="32" cy="32" r="17" fill="none" stroke="${INK}" stroke-width="1" stroke-dasharray="2 2.6"/>
    <path d="M32 11 36 28 53 32 36 36 32 53 28 36 11 32 28 28z" fill="${PAPER}" stroke="${INK}" stroke-width="1.4" stroke-linejoin="round"/>
    <path d="M32 11 36 28 32 32zM53 32 36 36 32 32zM32 53 28 36 32 32zM11 32 28 28 32 32z" fill="${INK}"/>
    <circle cx="32" cy="32" r="2.4" fill="#a8432a" stroke="${INK}" stroke-width=".8"/>`,
};

/** The badge SVG for an advisor ({id, color}). */
export function emblem(adv, size = 48, title = "") {
  const g = GLYPHS[adv.id] || GLYPHS.explorer;
  const gid = `advg-${adv.id}-${size}`;
  const a11y = title ? `role="img" aria-label="${esc(title)}"` : `aria-hidden="true" focusable="false"`;
  return `<svg class="adv-emblem" ${a11y} width="${size}" height="${size}" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">
    <defs><radialGradient id="${gid}" cx="50%" cy="50%" r="50%"><stop offset=".55" stop-color="${esc(adv.color)}" stop-opacity=".22"/><stop offset="1" stop-color="${esc(adv.color)}" stop-opacity=".62"/></radialGradient></defs>
    <circle cx="32" cy="32" r="30.6" fill="#f4ead0"/>
    <circle cx="32" cy="32" r="30.6" fill="url(#${gid})" stroke="${INK}" stroke-width="1.6"/>
    <circle cx="32" cy="32" r="27.4" fill="none" stroke="${INK}" stroke-width=".7" opacity=".55"/>
    ${g}
  </svg>`;
}
