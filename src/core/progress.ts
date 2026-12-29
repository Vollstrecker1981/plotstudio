import type { Step } from './plan';
import type { Pt } from './types';

const dist = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1]);
/** Seconds for a millimetre of a line of this length. Speed level 1 is about 10 mm/s; short segments never reach full speed. */
export const secondsPerMm = (speed: number, length: number) => 1 / (Math.max(1, speed) * 10 * (length < 30 ? 0.35 : 0.6));
/** Seconds to lift the tool, get to the next line and put it down again */
export const secondsBetween = (mm: number) => mm / 300 + 0.12;

/**
 * Follows a job through its commands. `strokes` counts the lines of the whole plan that are done, with the
 * part of the current one behind the point; `share` is the part of the estimated time that has passed.
 */
export class Tracker {
  /** Estimated seconds up to the end of each command */
  private time = [0];
  /** Lines done at the end of each command */
  private line = [0];
  private at: Pt = [0, 0];
  private done = 0;
  add(step: Pick<Step, 'settings'>, paths: Pt[][], commands: (paths: Pt[][]) => string[]) {
    for (const p of paths) {
      const pts = commands([p]).map((c): Pt => { const [y, x] = c.slice(1).split(',').map(Number); return [x / 20, y / 20]; });
      let len = 0, run = 0;
      for (let i = 1; i < pts.length; i++) len += dist(pts[i - 1], pts[i]);
      const per = secondsPerMm(step.settings.speed, len);
      this.push(secondsBetween(dist(this.at, pts[0])), pts.length > 1 ? this.done : this.done + 1);
      for (let i = 1; i < pts.length; i++) { const l = dist(pts[i - 1], pts[i]); run += l; this.push(l * per, i === pts.length - 1 ? this.done + 1 : this.done + run / (len || 1)); }
      this.at = pts[pts.length - 1]; this.done++;
    }
  }
  private push(seconds: number, line: number) { this.time.push(this.time[this.time.length - 1] + seconds); this.line.push(line); }
  seconds(from: number, to: number) { return this.time[to] - this.time[from]; }
  /** `part` 0..1 of the way from command `from` to command `to` */
  where(from: number, to: number, part: number) {
    const t = this.time[from] + this.seconds(from, to) * part, total = this.time[this.time.length - 1];
    let i = from;
    while (i < to && this.time[i + 1] <= t) i++;
    const f = i < to && this.time[i + 1] > this.time[i] ? (t - this.time[i]) / (this.time[i + 1] - this.time[i]) : 0;
    return { strokes: i < to ? this.line[i] + (this.line[i + 1] - this.line[i]) * f : this.line[to], share: total ? Math.min(1, t / total) : 1 };
  }
}
