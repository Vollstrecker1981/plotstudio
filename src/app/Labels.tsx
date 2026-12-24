import { useEffect, useMemo, useState } from 'react';
import type { Doc } from '../core/types';
import type { ProjectInfo } from '../engine/library';
import { findTemplate, nameTexts, parseNames, TEMPLATES, TOPICS, type Template } from '../core/labels';
import { act, call, lang, pickLang, t, toast } from './api';
import { ui } from './ui';
import { Dialog, Num } from './controls';

type Topic = Template['group'];
const Motif = ({ m, name, colour }: { m: Template; name: string; colour: boolean }) => (
  <svg viewBox={`-1 -1 ${m.w + 2} ${m.h + 2}`} aria-hidden="true">
    {m.cut && <path d={m.cut} fill="#fff" fillRule="evenodd" stroke="#d6006d" strokeWidth=".5" />}
    {colour && m.art ? <g dangerouslySetInnerHTML={{ __html: m.art }} /> : <path d={m.ink} fill="#111" fillRule="evenodd" />}
    {m.id === 'folie-rand' && <path d={name} fill="#d6006d" stroke="#d6006d" strokeWidth="5" strokeLinejoin="round" />}
    <path d={name} fill={m.slot.white ? '#fff' : m.id === 'folie-rand' ? '#fff' : m.group === 'vinyl' ? '#d6006d' : '#111'} fillRule="evenodd" />
  </svg>
);
const Names = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
  <label className="field names"><span>{t('Namen, einer pro Zeile', 'Names, one per line')}</span><textarea autoFocus rows={7} value={value} placeholder={'Anna\nBen\nOma Erna'} onChange={(e) => onChange(e.target.value)} /></label>
);
/** Resolves with the reason if it did not work; a toast would stay hidden behind the dialog. */
const finish = async (q: Record<string, unknown>): Promise<string> => {
  let r: { sheets: number; labels: number };
  try { r = await call('labels', { ...q, title: t('Namensschilder', 'Name labels') }); } catch (e) { return pickLang((e as Error).message); }
  ui.set({ dialog: null, home: false, mode: 'design' });
  if (r.sheets > 1) toast(t(`${r.labels} Schilder auf ${r.sheets} Bögen, jeder in einem eigenen Tab`, `${r.labels} labels on ${r.sheets} sheets, each in a tab of its own`));
  return '';
};

/** The printer stays the same, so the choice is remembered. */
const KEY = 'labels.colour', remembered = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
/** Around Christmas its motifs come first. */
const seasonal = (): Topic => (new Date().getMonth() >= 10 ? 'xmas' : 'plain');

/** Motif labels: names on the left, motifs on the right, and what each name gets below. */
export function LabelsDialog() {
  const [text, setText] = useState(''), [motifs, setMotifs] = useState<string[]>([]), [size, setSize] = useState(50), [own, setOwn] = useState<Record<number, string>>({}), [wrong, setWrong] = useState(''), [topic, setTopic] = useState<Topic>(seasonal), [colour, setColour] = useState(remembered);
  const names = useMemo(() => parseNames(text), [text]), first = names[0] ?? 'Name', vinyl = findTemplate(motifs[0] ?? '')?.group === 'vinyl';
  const items = motifs.length ? names.map((name, i) => ({ name, template: motifs.includes(own[i]) ? own[i] : motifs[i % motifs.length] })) : [];
  const [paths, setPaths] = useState<Record<string, string>>({}), wanted = useMemo(() => [...TEMPLATES.filter((m) => m.group === topic).map((m) => ({ template: m.id, name: first })), ...items.slice(0, 60)], [first, topic, JSON.stringify(items)]);
  useEffect(() => {
    const timer = setTimeout(() => void act<string[]>('labels.names', { items: wanted }).then((r) => { if (r) setPaths((old) => ({ ...old, ...Object.fromEntries(wanted.map((w, i) => [`${w.template}|${w.name}`, r[i]])) })); }), 200);
    return () => clearTimeout(timer);
  }, [wanted]);
  const pick = (m: Template) => {
    const same = motifs.filter((x) => (findTemplate(x)!.group === 'vinyl') === (m.group === 'vinyl'));
    if (!same.length) setSize(m.group === 'vinyl' ? 80 : 50);
    setMotifs(same.includes(m.id) ? same.filter((x) => x !== m.id) : [...same, m.id]);
  };
  const close = () => ui.set({ dialog: null });
  const paint = (on: boolean) => { setColour(on); try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* only not remembered */ } };
  return (
    <Dialog tone="wide" title={t('Schilder mit Namen', 'Labels with names')} onClose={close} actions={<>
      <p className="note">{!names.length ? t('Trag zuerst die Namen ein.', 'Enter the names first.') : !items.length ? t('Wähle ein Motiv oder mehrere.', 'Pick one or more motifs.') : vinyl ? t('Wird direkt aus Folie geschnitten.', 'Cut straight from vinyl.') : colour ? t('Zum Drucken in Farbe und Ausschneiden.', 'To print in colour and cut.') : t('Zum Drucken und Ausschneiden, auch mit einem Schwarz-Weiß-Drucker.', 'To print and cut, a black and white printer is fine.')}</p>
      <button type="button" onClick={close}>{t('Abbrechen', 'Cancel')}</button>
      <button type="button" className="primary" disabled={!items.length} onClick={() => void finish({ items, size, colour: colour && !vinyl }).then(setWrong)}>{names.length > 1 ? t(`${names.length} Schilder anlegen`, `Create ${names.length} labels`) : t('Schild anlegen', 'Create label')}</button></>}>
      <div className="labels">
        <div>
          <Names value={text} onChange={(v) => { setText(v); setOwn({}); }} />
          <Num label={t('Längste Seite', 'Longest side')} value={size} min={15} max={280} step={5} onChange={(v) => { setSize(v); setWrong(''); }} />
          <div className="field printer"><span>{t('Druck', 'Print')}</span><div className="chips" role="group" aria-label={t('Druck', 'Print')}>{([[false, t('Schwarz-Weiß', 'Black and white')], [true, t('Farbe', 'Colour')]] as const).map(([on, label]) => <button type="button" key={label} className={on === colour ? 'on' : ''} aria-pressed={on === colour} disabled={vinyl} onClick={() => paint(on)}>{label}</button>)}</div></div>
          {wrong && <p className="note warn" role="alert">{wrong}</p>}
        </div>
        <div>
          <div className="chips" role="group" aria-label={t('Thema', 'Topic')}>{(Object.keys(TOPICS) as Topic[]).map((g) => <button type="button" key={g} className={g === topic ? 'on' : ''} aria-pressed={g === topic} onClick={() => setTopic(g)}>{TOPICS[g][lang()]}</button>)}</div>
          <div className="motifs" key={topic}>{TEMPLATES.filter((m) => m.group === topic).map((m) => <button type="button" key={m.id} aria-pressed={motifs.includes(m.id)} title={m.name[lang()]} aria-label={m.name[lang()]} onClick={() => pick(m)}><Motif m={m} colour={colour} name={paths[`${m.id}|${first}`] ?? ''} /></button>)}</div>
        </div>
      </div>
      {items.length > 0 && <section className="labels-out">
        <h3>{t('So wird es', 'The result')}{motifs.length > 1 && <small>{t('Klick auf ein Schild, um das Motiv zu tauschen', 'Click a label to swap its motif')}</small>}<button type="button" className="link" onClick={() => { setMotifs([]); setOwn({}); }}>{t('Auswahl aufheben', 'Clear selection')}</button></h3>
        <div>{items.slice(0, 60).map((i, n) => <button type="button" key={n} disabled={motifs.length < 2} title={i.name} aria-label={t(`${i.name}: Motiv tauschen`, `${i.name}: swap motif`)} onClick={() => setOwn({ ...own, [n]: motifs[(motifs.indexOf(i.template) + 1) % motifs.length] })}><Motif m={findTemplate(i.template)!} colour={colour} name={paths[`${i.template}|${i.name}`] ?? ''} /></button>)}{items.length > 60 && <span className="note">{t(`und ${items.length - 60} weitere`, `and ${items.length - 60} more`)}</span>}</div>
      </section>}
    </Dialog>
  );
}

/** A project of the person as the template */
export function FillDialog({ project }: { project: ProjectInfo }) {
  const [text, setText] = useState(''), [doc, setDoc] = useState<Doc | null>(null), [field, setField] = useState(''), [wrong, setWrong] = useState('');
  useEffect(() => { void act<Doc>('project.read', { id: project.id }).then((d) => { if (d) { setDoc(d); setField(nameTexts(d)[0]?.id ?? ''); } }); }, [project.id]);
  const names = parseNames(text), texts = doc ? nameTexts(doc) : [], close = () => ui.set({ dialog: null });
  return (
    <Dialog title={t(`„${project.name}“ mit Namen füllen`, `Fill “${project.name}” with names`)} onClose={close} actions={<><button type="button" onClick={close}>{t('Abbrechen', 'Cancel')}</button><button type="button" className="primary" disabled={!names.length || !field} onClick={() => void finish({ project: project.id, textId: field, names }).then(setWrong)}>{names.length > 1 ? t(`${names.length} Stück anlegen`, `Create ${names.length} copies`) : t('Anlegen', 'Create')}</button></>}>
      {doc && !texts.length ? <p className="note warn">{t('In diesem Projekt gibt es keinen Text, den PlotStudio ersetzen könnte. Setz mit dem Textwerkzeug einen Beispielnamen ein.', 'This project has no text that PlotStudio could replace. Add a sample name with the text tool.')}</p> : <>
        <p>{t('Für jeden Namen entsteht eine Kopie des Entwurfs. Dein Projekt bleibt, wie es ist.', 'Every name gets a copy of the design. Your project stays as it is.')}</p>
        <Names value={text} onChange={setText} />
        {wrong && <p className="note warn" role="alert">{wrong}</p>}
        {texts.length > 1 && <label className="field"><span>{t('Dieser Text wird ersetzt', 'This text is replaced')}</span><select value={field} onChange={(e) => setField(e.target.value)}>{texts.map((x) => <option key={x.id} value={x.id}>{x.text.replace(/\n/g, ' ')}</option>)}</select></label>}
      </>}
    </Dialog>
  );
}
