import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { PAPERS } from '../core/boxes';
import { fullMats, MATS, sheetLimit } from '../core/machines';
import { findMaterial } from '../core/materials';
import { matName, plotter, say, t } from './api';

type Sheet = [name: string, w: number, h: number];
/** The paper someone has stays the same, so the choice is remembered. */
const KEY = 'box.paper', saved = (): { sheet?: string; paper?: string } => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { return {}; } };
/** Paper that a normal printer takes */
export const paperSizes = ['A4', 'A3'];
/** Only sheets that some mat of the cutter can carry */
function sheets() {
  const m = plotter(), all: Sheet[] = [['A4', 210, 297], ['A3', 297, 420], ...fullMats(m).map((k): Sheet => [matName(k), MATS[k].w, MATS[k].h])];
  return all.filter(([, w, h]) => m.mats.some((k) => { const s = sheetLimit(k, m); return w <= s.w + 0.01 && h <= s.h + 0.01; }));
}
/** Sheet and paper for everything that is made of card */
export function usePaper() {
  const list = useMemo(sheets, []), [sheet, setSheet] = useState(() => list.find((x) => x[0] === saved().sheet) ?? list[0]), [paper, setPaper] = useState<typeof PAPERS[number]>(() => PAPERS.find((p) => p[0] === saved().paper) ?? PAPERS[1]);
  const pick = (s: Sheet, p: typeof paper) => { setSheet(s); setPaper(p); try { localStorage.setItem(KEY, JSON.stringify({ sheet: s[0], paper: p[0] })); } catch { /* only not remembered */ } };
  return { list, sheet, paper, size: { w: sheet[1], h: sheet[2] }, pick, /** Only for this once, so it is not remembered */ printable: () => setSheet(list.find((s) => s[0] === 'A4')!) };
}
export const Choice = ({ label, options, value, onPick, className = 'chips' }: { label: string; options: [id: string, name: ReactNode, style?: CSSProperties][]; value: string; onPick: (v: string) => void; className?: string }) => (
  <div className="field stack"><span>{label}</span><div className={className} role="group" aria-label={label}>{options.map(([k, n, style]) => <button type="button" key={k} className={k === value ? 'on' : ''} aria-pressed={k === value} style={style} onClick={() => onPick(k)}>{n}</button>)}</div></div>
);
export const PaperFields = ({ paper: { list, sheet, paper, pick }, printed }: { paper: ReturnType<typeof usePaper>; printed?: boolean }) => (<>
  <Choice label={t('Blatt', 'Sheet')} options={list.filter((s) => !printed || paperSizes.includes(s[0])).map((s) => [s[0], s[0]])} value={sheet[0]} onPick={(v) => pick(list.find((s) => s[0] === v)!, paper)} />
  <label className="field stack"><span>{t('Papier', 'Paper')}</span><select value={paper[0]} onChange={(e) => pick(sheet, PAPERS.find((p) => p[0] === e.target.value)!)}>{PAPERS.map(([id]) => <option key={id} value={id}>{say(findMaterial(id).name)}</option>)}</select></label>
</>);
