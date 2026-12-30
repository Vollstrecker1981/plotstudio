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

/**
 * What the machine still has to do. It only says whether it is moving, not how far it is, so the rest is an estimate that
 * has to be checked now and then: after a while `sure` turns false, and the next packet waits until everything is done.
 * As long as the estimate proves right, that happens less and less often.
 */
export class Flow {
  /** Moves and strokes sent so far */
  sent = 0;
  idle = true;
  /** How much longer than estimated the machine has needed lately */
  private slow = 1;
  private checks = 0;
  private span = FIRST;
  private from = { time: 0, at: 0 };
  private last = 0;
  constructor(private track: Tracker, private pace = 1, private now = Date.now) {}
  private get end() { return this.track.seconds(0, this.sent); }
  private get rate() { return Math.max(1e-6, this.pace * this.slow * 1000); }
  add(n: number) {
    if (this.idle) this.from = { time: this.end, at: this.now() };
    this.last = this.end; this.sent += n; this.idle = false;
  }
  /** Seconds of the plan that should be done. Short of the end until the machine confirms it. */
  private get done() { return this.idle ? this.end : Math.min(this.end - (this.end - this.last) * 0.03, this.from.time + (this.now() - this.from.at) / this.rate); }
  part() { return this.end ? this.done / this.end : 1; }
  /** ms until the machine runs dry */
  left() { return this.idle ? 0 : Math.max(0, (this.end - this.from.time) * this.rate - (this.now() - this.from.at)); }
  /** Whether the estimate is good enough to send ahead */
  get sure() { return this.checks >= 2 && this.end - this.from.time < this.span; }
  settle() {
    if (this.idle) return;
    const work = this.end - this.from.time;
    if (work > 0.3) {
      const was = this.slow, seen = Math.max(0.3, Math.min(4, (this.now() - this.from.at) / (work * this.pace * 1000))), off = Math.abs(seen / was - 1), much = work > FIRST / 2 ? 0.7 : 0.4;
      this.slow = was * (1 - much) + seen * much;
      this.checks++;
      if (this.checks > 2) this.span = Math.max(FIRST, Math.min(MOST, this.span * 3, DRIFT / (off + 1e-6)));
    }
    this.idle = true;
  }
}
/** Seconds of work between two checks, and by how many the estimate may be off until then */
const FIRST = 6, MOST = 60, DRIFT = 1.5;
