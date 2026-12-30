import type { Step } from './plan';
import type { Pt } from './types';

const dist = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1]);
/** Seconds for a millimetre of a line of this length. Speed level 1 is about 10 mm/s; short segments never reach full speed. */
export const secondsPerMm = (speed: number, length: number) => 1 / (Math.max(1, speed) * 10 * (length < 30 ? 0.35 : 0.6));
/** Seconds to lift the tool, get to the next line and put it down again */
export const secondsBetween = (mm: number) => mm / 300 + 0.12;

/** What costs the machine time, in seconds of a machine that does exactly as expected: the way at full speed, slowing down for corners and short lines, going from line to line, and points */
export type Effort = [way: number, corners: number, gaps: number, points: number];
/** mm/s², and how far in mm a corner may be cut; both only decide what counts as a corner */
const ACCEL = 1500, ROUND = 0.03;
/** Effort for each point of a line but the first. The machine has to be slow at corners, and needs some way to get fast again. */
export function efforts(pts: Pt[], speed: number): Effort[] {
  const v = Math.max(1, speed) * 10, n = pts.length - 1, len = Array.from({ length: n }, (_, i) => dist(pts[i], pts[i + 1])), at = new Array<number>(n + 1).fill(0);
  for (let i = 1; i < n; i++) {
    const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]], cos = ((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])) / (len[i - 1] * len[i] || 1);
    // Half of the angle between the two lines
    const half = Math.sqrt(Math.max(0, (1 + cos) / 2));
    at[i] = half > 0.9999 ? v : Math.min(v, Math.sqrt((ACCEL * ROUND * half) / (1 - half)));
  }
  for (let i = 1; i <= n; i++) at[i] = Math.min(at[i], Math.sqrt(at[i - 1] ** 2 + 2 * ACCEL * len[i - 1]));
  for (let i = n - 1; i >= 0; i--) at[i] = Math.min(at[i], Math.sqrt(at[i + 1] ** 2 + 2 * ACCEL * len[i]));
  return len.map((l, i) => {
    const [a, b] = [at[i], at[i + 1]], top = Math.min(v, Math.sqrt(ACCEL * l + (a * a + b * b) / 2)), ramps = (2 * top * top - a * a - b * b) / (2 * ACCEL);
    return [l / v, (2 * top - a - b) / ACCEL + (l - ramps) / top - l / v, 0, 0.01];
  });
}

function solve(a: number[][], b: number[]): number[] {
  const n = b.length, m = a.map((r, i) => [...r, b[i]]), out = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) for (let k = i + 1; k < n; k++) { const f = m[k][i] / m[i][i]; for (let j = i; j <= n; j++) m[k][j] -= f * m[i][j]; }
  for (let i = n - 1; i >= 0; i--) out[i] = (m[i][n] - out.reduce((s, v, j) => s + (j > i ? v * m[i][j] : 0), 0)) / m[i][i];
  return out;
}

/** How long the machine at hand takes for its efforts. It learns with every check, also from one job to the next. */
export class Pace {
  private static readonly START = [1.2, 1, 1, 0.3];
  /** Trust in the start values, compared to one check */
  private static readonly TRUST = 0.04;
  private c = [...Pace.START];
  private seen: { x: Effort; took: number }[] = [];
  /** The last check says most about the lines that come next. */
  private lately = 1;
  /** What all the checks together say about each kind of effort */
  private known = Pace.START.map((_, i) => Pace.START.map((_, j) => (i === j ? Pace.TRUST : 0)));
  /** By how many seconds the time for this may be off, because little like it has been seen so far: small details after large frames, for example */
  doubt(x: Effort) { return 0.15 * Math.sqrt(Math.max(0, solve(this.known, x).reduce((s, v, i) => s + v * x[i], 0))); }
  /** Seconds */
  time(x: Effort) { return this.lately * x.reduce((s, v, i) => s + v * this.c[i], 0); }
  learn(x: Effort, took: number) {
    this.seen = [...this.seen.slice(-39), { x, took }];
    // Least squares of the relative error, older checks count less
    this.known = x.map((_, i) => x.map((_, j) => (i === j ? Pace.TRUST : 0)));
    const y = Pace.START.map((s) => Pace.TRUST * s);
    this.seen.forEach((o, k) => { const w = 0.93 ** (this.seen.length - 1 - k) / o.took ** 2; o.x.forEach((v, i) => { y[i] += w * v * o.took; o.x.forEach((u, j) => { this.known[i][j] += w * v * u; }); }); });
    const c = solve(this.known, y);
    this.c = c.map((v, i) => Math.max(i < 3 ? 0.1 : 0, Math.min(10, v)));
    this.lately = 1;
    this.lately = Math.max(0.6, Math.min(1.7, Math.sqrt(took / this.time(x))));
  }
  /** For the report */
  get facts() { return this.seen.length ? `${this.c.map((v) => v.toFixed(2)).join(' ')}; ${this.seen.slice(-12).map((o) => `${o.x.map((v) => v.toFixed(1)).join('/')}=${o.took.toFixed(1)}`).join(', ')}` : ''; }
}

/** Follows a job through its commands, the moves and strokes. */
export class Tracker {
  /** Estimated seconds up to the end of each command */
  private time = [0];
  /** Lines done at the end of each command, with the part of the current one behind the point */
  private line = [0];
  private sum: Effort[] = [[0, 0, 0, 0]];
  private at: Pt = [0, 0];
  private done = 0;
  add(step: Pick<Step, 'settings'>, paths: Pt[][], commands: (paths: Pt[][]) => string[]) {
    for (const p of paths) {
      const pts = commands([p]).map((c): Pt => { const [y, x] = c.slice(1).split(',').map(Number); return [x / 20, y / 20]; }), cost = efforts(pts, step.settings.speed);
      let len = 0, run = 0;
      for (let i = 1; i < pts.length; i++) len += dist(pts[i - 1], pts[i]);
      const per = secondsPerMm(step.settings.speed, len), gap = secondsBetween(dist(this.at, pts[0]));
      this.push(gap, pts.length > 1 ? this.done : this.done + 1, [0, 0, gap, 0]);
      for (let i = 1; i < pts.length; i++) { const l = dist(pts[i - 1], pts[i]); run += l; this.push(l * per, i === pts.length - 1 ? this.done + 1 : this.done + run / (len || 1), cost[i - 1]); }
      this.at = pts[pts.length - 1]; this.done++;
    }
  }
  private push(seconds: number, line: number, x: Effort) { const s = this.sum[this.sum.length - 1]; this.time.push(this.time[this.time.length - 1] + seconds); this.line.push(line); this.sum.push(s.map((v, i) => v + x[i]) as Effort); }
  effort(from: number, to: number) { const a = this.sum[from], b = this.sum[Math.min(to, this.sum.length - 1)]; return b.map((v, i) => v - a[i]) as Effort; }
  /** `n` commands are done, the last one perhaps in part. `strokes` counts the lines of the whole plan, `share` is the part of the estimated time that has passed. */
  where(n: number) {
    const i = Math.min(Math.floor(n), this.time.length - 1), j = Math.min(i + 1, this.time.length - 1), f = n - i, total = this.time[this.time.length - 1], mix = (a: number[]) => a[i] + (a[j] - a[i]) * f;
    return { strokes: mix(this.line), share: total ? Math.min(1, mix(this.time) / total) : 1 };
  }
}

/**
 * What the machine still has to do. It only says whether it is moving, not how far it is, so the rest is an estimate that
 * has to be checked now and then: after a while `sure` turns false, and the next packet waits until everything is done.
 * The better the estimate has been lately, the less often that happens.
 */
export class Flow {
  /** Moves and strokes sent so far */
  sent = 0;
  idle = true;
  private checks = 0;
  private span = FIRST;
  private wrong = 0.3;
  private from = { n: 0, at: 0 };
  private last = 0;
  /** `speedup`: for the simulator, see Transport.pace */
  constructor(private track: Tracker, private pace = new Pace(), private speedup = 1, private now = Date.now) {}
  /** ms for these commands */
  time(from: number, to: number) { return this.pace.time(this.track.effort(from, to)) * this.speedup * 1000; }
  add(n: number) {
    if (this.idle) this.from = { n: this.sent, at: this.now() };
    this.last = this.sent; this.sent += n; this.idle = false;
  }
  /** Commands that should be done. Short of the end until the machine confirms it. */
  get done() {
    if (this.idle) return this.sent;
    const { n, at } = this.from, gone = this.now() - at;
    if (gone >= this.time(n, this.sent) * 0.99) return Math.max(this.last, this.sent - 0.1);
    let lo = n, hi = this.sent;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (this.time(n, mid) <= gone) lo = mid; else hi = mid; }
    const a = this.time(n, lo), b = this.time(n, hi);
    return lo + (b > a ? Math.min(0.99, (gone - a) / (b - a)) : 0);
  }
  /** ms until the machine runs dry */
  left() { return this.idle ? 0 : Math.max(0, this.time(this.from.n, this.sent) - (this.now() - this.from.at)); }
  /** Whether the estimate is good enough to send ahead. `lift`: the tool goes up next, a better moment to wait than the middle of a line. */
  sure(lift = true) { const more = lift ? 1 : 1.6; return this.checks >= 2 && this.time(this.from.n, this.sent) < this.span * more * this.speedup * 1000 && this.pace.doubt(this.track.effort(this.from.n, this.sent)) < DRIFT * more; }
  settle() {
    if (this.idle) return;
    const x = this.track.effort(this.from.n, this.sent), guess = this.pace.time(x), took = (this.now() - this.from.at) / this.speedup / 1000;
    if (guess > 0.3 && took > 0) {
      this.wrong = Math.max(this.wrong * 0.7, Math.abs(took / guess - 1));
      this.pace.learn(x, took);
      if (++this.checks > 2) this.span = Math.max(FIRST, Math.min(MOST, this.span * 2, DRIFT / this.wrong));
    }
    this.idle = true;
  }
}
/** Seconds of work between two checks, and by how many the estimate may be off until then */
const FIRST = 4, MOST = 45, DRIFT = 1;
