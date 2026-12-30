import type { CutSettings, JobSetup, Pt } from './types';
import type { Plan, Step } from './plan';
import { DEFAULT_PLOTTER, holderOf, matCode, matSize, type Plotter } from './machines';

/**
 * Graphtec GPGL as spoken by the Cameo 3, 4 and 5 and the Portrait 3 and 4. Command semantics follow the notes collected by the
 * inkscape-silhouette project (Commands.md); this encoder is an independent implementation.
 */
export const ETX = '\x03';
export const INIT = '\x1b\x04';
export const STATUS = '\x1b\x05';
export const TOOLS = '\x1b\x15';
export const VERSION = `FG${ETX}`;

const su = (mm: number) => Math.round(mm * 20); // 1/20 mm machine units

export const setupCommands = (mat: JobSetup['mat'], m: Plotter = DEFAULT_PLOTTER) => {
  const { w, h } = matSize(mat, m);
  return [`TG${matCode(mat, m)}`, 'FN0', 'TB50,0', '\\0,0', `Z${su(h)},${su(w)}`];
};

/**
 * `shift` moves the start of the search. It begins a little above and left of the square, but on the paper: from
 * the very corner of the sheet the sensor meets the edge of the paper or the bare mat first. 4.1 mm is what a
 * recorded, successful search on a Cameo 4 used.
 */
export function regmarkCommands(r: NonNullable<Plan['regmarks']>, shift = { x: 0, y: 0 }): string[] {
  const from = (d: number) => su(Math.max(0, r.inset - 4.1 + d));
  return ['TB50,0', 'TB99', 'TB52,2', 'TB51,400', 'TB53,10', 'TB55,1', `TB123,${su(r.h)},${su(r.w)},${from(shift.y)},${from(shift.x)}`];
}
/** Exact reply to a successful registration search; the padding tells it apart from the plain "ready" status. */
export const REG_FOUND = `    0${ETX}`;

const range = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));
export function toolCommands(s: CutSettings, kind: Step['kind'], setDepth = true, m: Plotter = DEFAULT_PLOTTER): string[] {
  const t = holderOf(s, m), force = `FX${range(s.force, 1, 33)},${t}`, speed = `!${range(s.speed, 1, m.maxSpeed)},${t}`, corner = kind === 'pen' ? 0 : 1, turn = `FC${kind === 'pen' ? 0 : su(s.bladeOffset)},1,${t}`;
  const lift = [`FE0,${t}`, `FF${corner},0,${t}`, `FF${corner},${corner},${t}`], out = m.holders === 1 ? [] : [`J${t}`];
  if (m.dialect === 3) out.push(speed, force, ...lift, `FC0,1,${t}`, ...(kind === 'pen' ? [] : [turn]));
  // Force, acceleration and offset are deliberately sent twice, exactly like the vendor software does.
  else out.push(force, 'TJ0', speed, `FC0,1,${t}`, ...lift, force, 'TJ3', turn);
  if (setDepth && kind === 'blade' && s.depth !== null && t === 1) out.push(`TF${range(s.depth, 0, 10)},1`);
  return out;
}

/** The machine's first axis is the paper feed, therefore y goes before x. */
export function pathCommands(paths: Pt[][], origin: Pt = [0, 0]): string[] {
  const out: string[] = [];
  for (const p of paths) {
    let last = '';
    p.forEach(([x, y], i) => {
      const c = `${su(y - origin[1])},${su(x - origin[0])}`;
      if (i && c === last) return;
      out.push((i ? 'D' : 'M') + c);
      last = c;
    });
  }
  return out;
}
export const homeCommands = () => ['L0', '\\0,0', 'M0,0', 'J0', 'FN0', 'TB50,0'];

export const encode = (cmds: string[]) => cmds.map((c) => c + ETX).join('');
const at = (c: string): Pt => c.slice(1).split(',').map(Number) as Pt;
/** Millimetres the tool travels while it is down */
export function cutLength(packet: string): number {
  let sum = 0, pos: Pt | null = null;
  for (const c of packet.split(ETX)) if (/^[MD][-\d]/.test(c)) { const p = at(c); if (c[0] === 'D' && pos) sum += Math.hypot(p[0] - pos[0], p[1] - pos[1]) / 20; pos = p; }
  return sum;
}
/** Whether the blade has to turn so far at `b` that it stops there anyway */
function sharp(a: string | undefined, b: string, c: string): boolean {
  if (c[0] !== 'D' || !/^[MD][-\d]/.test(a ?? '')) return false;
  const [p, q, r] = [at(a!), at(b), at(c)], u = [q[0] - p[0], q[1] - p[1]], v = [r[0] - q[0], r[1] - q[1]];
  return u[0] * v[0] + u[1] * v[1] < 0.8 * Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1]);
}
/** Whether the second packet goes on in the middle of a curve, where a stop would leave a mark */
export const inCurve = (before: string, next: string) => { const [a, b] = before.split(ETX).slice(-3); return next[0] === 'D' && !!b && !sharp(a, b, next.split(ETX)[0]); };
/**
 * Packs whole commands into packets for the plotter's buffer. The machine stops after every packet, so
 * packets end between two lines wherever possible: a stop in the middle of a line looks jerky and may
 * leave a mark in the cut. The vendor software sends up to 3k at once.
 * What has been sent cannot be held back, so a packet also ends after `mm` of cutting, at the next lift of the
 * tool or at a sharp corner, where the blade stops anyway. That is what makes a pause work quickly.
 * `cost` measures by something else than mm. With `hard`, where the machine is sent more in time and does not stop, a
 * packet ends there even in the middle of a curve.
 */
export const packets = (cmds: string[], size = 3072, mm = Infinity) => [...packing(cmds, size, mm)];
export function* packing(cmds: string[], size: number, mm: number, hard = Infinity, cost = (i: number) => (i && cmds[i][0] === 'D' ? cutLength(encode(['M' + cmds[i - 1].slice(1), cmds[i]])) : 0)): Generator<string> {
  let cur = '', cut = 0;
  const corner = (i: number) => sharp(cmds[i - 2], cmds[i - 1], cmds[i]);
  for (let i = 0; i < cmds.length;) {
    // One line: a move (or setup command) and all the strokes after it
    let j = i + 1, len = cmds[i].length + 1;
    while (j < cmds.length && cmds[j][0] === 'D') len += cmds[j++].length + 1;
    if (cur && (cur.length + len > size || cut >= mm)) { yield cur; cur = ''; cut = 0; }
    for (; i < j; i++) {
      if (cur && (cur.length + cmds[i].length + 1 > size || (cut >= mm && corner(i)) || (cut >= hard && cmds[i][0] === 'D'))) { yield cur; cur = ''; cut = 0; }
      cut += cost(i);
      cur += cmds[i] + ETX;
    }
  }
  if (cur) yield cur;
}
/** The complete job as text, for the dry run export and for tests. */
export function planToGpgl(plan: Plan, search = { x: 0, y: 0 }, m: Plotter = DEFAULT_PLOTTER): string {
  const o: Pt = plan.regmarks ? [plan.regmarks.inset, plan.regmarks.inset] : [0, 0];
  return INIT + encode([...setupCommands(plan.mat, m), ...(plan.regmarks ? regmarkCommands(plan.regmarks, search) : []), ...plan.steps.flatMap((s) => [...toolCommands(s.settings, s.kind, true, m), ...pathCommands(s.paths, o)]), ...homeCommands()]);
}
