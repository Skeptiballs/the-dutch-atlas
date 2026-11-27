// Minimap: a small atlas thumbnail (parchment, sea tint, province washes, the smoothed hex coast) + the camera's view box.
// In lens mode the hexes carry the lens colours.
import { atlasModel } from "../render/art/model.js";
import { P } from "../render/art/paper.js";

export class Minimap {
  constructor(canvas, world, camera, onJump) {
    this.canvas = canvas;
    this.w = world;
    this.cam = camera;
    const W = 200;
    this.k = W / world.raw.width;
    this.cssW = W;
    this.cssH = Math.round(world.raw.height * this.k);
    const dpr = window.devicePixelRatio || 1;
    canvas.width = this.cssW * dpr;
    canvas.height = this.cssH * dpr;
    canvas.style.width = this.cssW + "px";
    canvas.style.height = this.cssH + "px";
    this.dpr = dpr;
    this.base = document.createElement("canvas");
    this.base.width = canvas.width;
    this.base.height = canvas.height;
    this.lens = false;

    let dragging = false;
    const jump = (e) => {
      const r = canvas.getBoundingClientRect();
      onJump((e.clientX - r.left) / this.k, (e.clientY - r.top) / this.k);
    };
    canvas.addEventListener("pointerdown", (e) => { dragging = true; canvas.setPointerCapture(e.pointerId); jump(e); });
    canvas.addEventListener("pointermove", (e) => dragging && jump(e));
    canvas.addEventListener("pointerup", () => (dragging = false));
  }

  rebuild(lens = this.lens) {
    this.lens = !!lens;
    const H = atlasModel(this.w).hex, g = this.w.grid, own = this.w.raw.owner;
    const ctx = this.base.getContext("2d");
    const k = this.k * this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = P.paper;
    ctx.fillRect(0, 0, this.base.width, this.base.height);
    ctx.fillStyle = "rgba(96,140,138,.16)";
    ctx.fillRect(0, 0, this.base.width, this.base.height);
    // the same hex-derived land as the map (NOTES §15): neighbours, then the Dutch provinces, inside the smoothed coast
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.save();
    ctx.clip(H.land, "evenodd");
    ctx.fillStyle = "#e9dcbb";
    ctx.fillRect(-50, -50, this.w.raw.width + 100, this.w.raw.height + 100);
    ctx.fillStyle = P.paper;
    ctx.fill(H.nl);
    if (this.lens) {
      for (let i = 0; i < g.size; i++) {
        if (!(own[i] >= 0)) continue;
        ctx.fillStyle = this.w.colors[i];
        ctx.fillRect(g.cx(i) - g.W / 2, g.cy(i) - g.H / 2, g.W + 0.3, g.H + 0.3);
      }
    } else {
      ctx.globalAlpha = 0.42;
      H.prov.forEach((p, i) => {
        ctx.fillStyle = P.wash[i % P.wash.length];
        ctx.fill(p);
      });
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    ctx.strokeStyle = P.inkA(0.75);
    ctx.lineWidth = 0.7 / k;
    ctx.stroke(H.coastNL);
    this.sig = "";
    this.draw();
  }

  // Called every map frame: repaints only when the view box moved (or rebuild() changed the thumbnail).
  draw() {
    const v = this.cam.view();
    const sig = `${v.x0},${v.y0},${v.x1},${v.y1}`;
    if (sig === this.sig) return;
    this.sig = sig;
    const ctx = this.canvas.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.base, 0, 0);
    const k = this.k * this.dpr;
    ctx.strokeStyle = "rgba(244,234,208,.9)";
    ctx.lineWidth = 3 * this.dpr;
    ctx.strokeRect(v.x0 * k, v.y0 * k, (v.x1 - v.x0) * k, (v.y1 - v.y0) * k);
    ctx.strokeStyle = P.verm;
    ctx.lineWidth = 1.4 * this.dpr;
    ctx.strokeRect(v.x0 * k, v.y0 * k, (v.x1 - v.x0) * k, (v.y1 - v.y0) * k);
  }
}
