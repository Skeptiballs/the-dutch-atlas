// RD New (EPSG:28992) <-> WGS84 and map km (world.json `projection`), for the atlas: graticule ticks on the
// neatline, hand-placed label anchors (lon/lat). Approximation by Schreutelkamp & Strang van Hees
// (about 1 m inside the Netherlands; still within some tens of metres at the frame's far corners, plenty for ticks).

const X0 = 155000, Y0 = 463000, PHI0 = 52.1551744, LAM0 = 5.38720621;
// RD -> WGS84: phi = PHI0 + sum(K[p,q] dx^p dy^q) / 3600, lam likewise with L; dx, dy in 1e5 m.
const K = [[0, 1, 3235.65389], [2, 0, -32.58297], [0, 2, -0.2475], [2, 1, -0.84978], [0, 3, -0.0655], [2, 2, -0.01709],
  [1, 0, -0.00738], [4, 0, 0.0053], [2, 3, -0.00039], [4, 1, 0.00033], [1, 1, -0.00012]];
const L = [[1, 0, 5260.52916], [1, 1, 105.94684], [1, 2, 2.45656], [3, 0, -0.81885], [1, 3, 0.05594], [3, 1, -0.05607],
  [0, 1, 0.01199], [3, 2, -0.00256], [1, 4, 0.00128], [0, 2, 0.00022], [2, 0, -0.00022], [5, 0, 0.00026]];
// WGS84 -> RD: X = X0 + sum(R[p,q] dphi^p dlam^q), Y likewise with S; dphi, dlam in 0.36 * degrees.
const R = [[0, 1, 190094.945], [1, 1, -11832.228], [2, 1, -114.221], [0, 3, -32.391], [1, 0, -0.705], [3, 1, -2.34],
  [1, 3, -0.608], [0, 2, -0.008], [2, 3, 0.148]];
const S = [[1, 0, 309056.544], [0, 2, 3638.893], [2, 0, 73.077], [1, 2, -157.984], [3, 0, 59.788], [0, 1, 0.433],
  [2, 2, -6.439], [1, 1, -0.032], [0, 4, 0.092], [1, 4, -0.054]];

const poly = (T, a, b) => {
  let s = 0;
  for (const [p, q, c] of T) s += c * a ** p * b ** q;
  return s;
};

export function rdToWgs(x, y) {
  const dx = (x - X0) * 1e-5, dy = (y - Y0) * 1e-5;
  return [LAM0 + poly(L, dx, dy) / 3600, PHI0 + poly(K, dx, dy) / 3600];
}

export function wgsToRd(lon, lat) {
  const dp = 0.36 * (lat - PHI0), dl = 0.36 * (lon - LAM0);
  return [X0 + poly(R, dp, dl), Y0 + poly(S, dp, dl)];
}

/** Map km (y down) <-> lon/lat for a world.json `projection`. */
export function makeGeo(projection) {
  const ox = projection?.origin_x ?? -35000, oy = projection?.origin_y ?? 644000;
  return {
    toKm(lon, lat) {
      const [x, y] = wgsToRd(lon, lat);
      return [(x - ox) / 1000, (oy - y) / 1000];
    },
    toLonLat(xKm, yKm) {
      return rdToWgs(ox + xKm * 1000, oy - yKm * 1000);
    },
  };
}
