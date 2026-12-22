import type { CutSettings, JobSetup, Pt } from './types';
import type { Plan, Step } from './plan';

/**
 * Graphtec GPGL as spoken by the Cameo 4 family. Command semantics follow the notes collected by the
 * inkscape-silhouette project (Commands.md); this encoder is an independent implementation.
 */
export const ETX = '\x03';
export const INIT = '\x1b\x04';
export const STATUS = '\x1b\x05';
export const TOOLS = '\x1b\x15';
export const VERSION = `FG${ETX}`;

const su = (mm: number) => Math.round(mm * 20); // 1/20 mm machine units
const inch = (v: number) => Math.round(v * 508);
const MAT: Record<JobSetup['mat'], { code: number; box: string }> = {
  '12x12': { code: 1, box: `Z${inch(12)},${inch(12)}` },
  '12x24': { code: 2, box: `Z${inch(24)},${inch(12)}` },
  none: { code: 0, box: `Z${su(3000)},${su(304.8)}` },
};

export const setupCommands = (mat: JobSetup['mat']) => [`TG${MAT[mat].code}`, 'FN0', 'TB50,0', '\\0,0', MAT[mat].box];

export function regmarkCommands(r: NonNullable<Plan['regmarks']>): string[] {
  const from = su(Math.max(0, r.inset - 10));
  return ['TB50,0', 'TB99', 'TB52,2', 'TB51,400', 'TB53,10', 'TB55,1', `TB123,${su(r.h)},${su(r.w)},${from},${from}`];
}
/** Exact reply to a successful registration search; the padding tells it apart from the plain "ready" status. */
export const REG_FOUND = `    0${ETX}`;

const range = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));
export function toolCommands(s: CutSettings, kind: Step['kind'], setDepth = true): string[] {
  const t = s.tool, force = range(s.force, 1, 33), corner = kind === 'pen' ? 0 : 1;
  // Force, acceleration and offset are deliberately sent twice, exactly like the vendor software does.
  const out = [`J${t}`, `FX${force},${t}`, 'TJ0', `!${range(s.speed, 1, 30)},${t}`, `FC0,1,${t}`, `FE0,${t}`, `FF${corner},0,${t}`, `FF${corner},${corner},${t}`, `FX${force},${t}`, 'TJ3', `FC${kind === 'pen' ? 0 : su(s.bladeOffset)},1,${t}`];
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
/**
 * Packs whole commands into packets for the plotter's buffer. The machine stops after every packet, so
 * packets end between two lines wherever possible: a stop in the middle of a line looks jerky and may
 * leave a mark in the cut. The vendor software sends up to 3k at once.
 */
export function packets(cmds: string[], size = 3072): string[] {
  const out: string[] = [];
  let cur = '';
  const flush = () => { if (cur) out.push(cur); cur = ''; };
  for (let i = 0; i < cmds.length;) {
    // One line: a move (or setup command) and all the strokes after it
    let j = i + 1, len = cmds[i].length + 1;
    while (j < cmds.length && cmds[j][0] === 'D') len += cmds[j++].length + 1;
    if (cur.length + len > size) flush();
    for (; i < j; i++) {
      if (cur.length + cmds[i].length + 1 > size) flush();
      cur += cmds[i] + ETX;
    }
  }
  flush();
  return out;
}
/** The complete job as text, for the dry run export and for tests. */
export function planToGpgl(plan: Plan): string {
  const o: Pt = plan.regmarks ? [plan.regmarks.inset, plan.regmarks.inset] : [0, 0];
  return INIT + encode([...setupCommands(plan.mat), ...(plan.regmarks ? regmarkCommands(plan.regmarks) : []), ...plan.steps.flatMap((s) => [...toolCommands(s.settings, s.kind), ...pathCommands(s.paths, o)]), ...homeCommands()]);
}
