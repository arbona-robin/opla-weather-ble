"use strict";

// SVG line+area chart, normalized to its own min/max.
// Reused for both the small card sparkline and the full-history popup.
//
// opts:
//   width, height   viewBox size
//   padX, padY      inner padding (px in viewBox units)
//   className       CSS class on the <svg>
//   fixedSpan       if set, the x axis spans this many points instead of
//                   data.length-1 (keeps a partly-filled window from stretching)
export class LineChart {
  constructor(opts) {
    this.opts = { padX: 0, padY: 3, className: "spark", fixedSpan: null, ...opts };
    const { width, height, className } = this.opts;

    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("class", className);
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    svg.setAttribute("preserveAspectRatio", "none");

    this.area = document.createElementNS(NS, "path");
    this.area.setAttribute("class", "area");
    this.line = document.createElementNS(NS, "path");
    this.line.setAttribute("class", "line");
    svg.append(this.area, this.line);

    this.svg = svg;
  }

  get element() { return this.svg; }

  // Redraws from an array of numbers. Clears when there is too little data.
  render(data) {
    if (data.length < 2) {
      this.line.setAttribute("d", "");
      this.area.setAttribute("d", "");
      return;
    }

    let min = Math.min(...data), max = Math.max(...data);
    if (min === max) { min -= 1; max += 1; }   // avoid division by zero on a flat line

    // Kept so callers can map a point back to viewBox coords (cursor/tooltip).
    this._min = min; this._max = max; this._n = data.length;

    const x = i => this.xOf(i);
    const y = v => this.yOf(v);

    let path = "";
    data.forEach((v, i) => { path += (i === 0 ? "M" : "L") + x(i).toFixed(1) + " " + y(v).toFixed(1) + " "; });
    path = path.trim();

    const { height: H } = this.opts;
    this.line.setAttribute("d", path);
    const x0 = x(0).toFixed(1), x1 = x(data.length - 1).toFixed(1);
    this.area.setAttribute("d", `${path} L${x1} ${H} L${x0} ${H} Z`);
  }

  // X position (viewBox units) of point i.
  xOf(i) {
    const { width: W, padX, fixedSpan } = this.opts;
    const span = fixedSpan ?? (this._n - 1);
    return padX + (span === 0 ? 0 : (i / span) * (W - 2 * padX));
  }

  // Y position (viewBox units) of value v, using the last render's scale.
  yOf(v) {
    const { height: H, padY } = this.opts;
    return H - padY - ((v - this._min) / (this._max - this._min)) * (H - 2 * padY);
  }

  // Nearest point index for an X given in viewBox units (clamped to range).
  indexAtX(xVB) {
    const { width: W, padX, fixedSpan } = this.opts;
    if (!this._n) return 0;
    const span = fixedSpan ?? (this._n - 1);
    const frac = (W - 2 * padX) === 0 ? 0 : (xVB - padX) / (W - 2 * padX);
    return Math.max(0, Math.min(this._n - 1, Math.round(frac * span)));
  }
}
