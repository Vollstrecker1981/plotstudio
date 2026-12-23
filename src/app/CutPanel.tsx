import { useEffect, useRef, useState } from 'react';
import { CircleAlert, CircleCheck, Info, Pause, Play, Printer, Scissors, Square, TriangleAlert, X } from 'lucide-react';
import type { CutSettings, Layer } from '../core/types';
import { findMaterial, MATERIALS, type Material } from '../core/materials';
import { regSize, type Plan } from '../core/plan';
import type { Issue } from '../core/preflight';
import { newId } from '../core/commands';
import { act, app, dispatch, pickLang, say, t, toast } from './api';
import { select, ui } from './ui';
import { Position } from './Position';
import { SheetSize } from './DesignPanel';
import { runLayers } from '../core/region';
import { Colours, Parts, Scrap } from './Material';
import { Num, Slider, Toggle } from './controls';
import { TestCut } from './TestCut';

const GROUPS: Record<Material['group'], () => string> = { custom: () => t('Eigene', 'Custom'), vinyl: () => t('Klebefolien', 'Adhesive vinyl'), htv: () => t('Textilfolien', 'Heat transfer'), paper: () => t('Papier und Karton', 'Paper and card'), special: () => t('Sonstiges', 'Other'), pen: () => t('Zeichnen', 'Drawing') };
export const duration = (s: number) => (s < 60 ? t(`${Math.max(5, Math.round(s / 5) * 5)} s`, `${Math.max(5, Math.round(s / 5) * 5)} s`) : `${Math.round(s / 60)} min`);

/** Many printers shrink a page without saying so. Measuring the print tells, and the cut can follow it. */
function Printed() {
  const { job } = app.use().doc!, size = regSize(job), p = job.printed ?? size, want = useRef(p);
  // The second value may be entered before the first one has come back from the engine.
  useEffect(() => { want.current = job.printed ?? size; }, [job.printed, size.w, size.h]);
  const set = (q: Partial<typeof p>) => { want.current = { ...want.current, ...q }; void dispatch({ type: 'job', patch: { printed: { ...want.current } } }).then(() => { want.current = app.get().doc!.job.printed ?? size; }); };
  const n = (v: number) => (Math.round(v * 10) / 10).toString().replace('.', t(',', '.')), pc = n(((p.w / size.w + p.h / size.h) / 2) * 100);
  return <>
    <p className="note">{t(`Miss nach: Von der Oberkante des Quadrats bis zur Linie unten links sind es ${n(size.h)} mm, von seiner linken Kante bis zur Linie rechts ${n(size.w)} mm. Weicht dein Ausdruck ab, trag ein, was du misst.`, `Check with a ruler: from the top of the square to the line at the bottom left it is ${n(size.h)} mm, from its left edge to the line on the right ${n(size.w)} mm. If your print differs, enter what you measure.`)}</p>
    <div className="row2"><Num label={t('Nach unten gemessen', 'Measured downwards')} value={p.h} min={20} max={1000} step={0.5} onChange={(h) => set({ h })} /><Num label={t('Nach rechts gemessen', 'Measured to the right')} value={p.w} min={20} max={1000} step={0.5} onChange={(w) => set({ w })} /></div>
    {job.printed && <p className="note warn" role="status">{t(`Der Drucker hat auf ${pc} % verändert. Klinge sucht und schneidet passend dazu.`, `The printer scaled the sheet to ${pc}%. Klinge searches and cuts to match.`)} <button type="button" className="link" onClick={() => void dispatch({ type: 'job', patch: { printed: null } })}>{t('Zurücksetzen', 'Reset')}</button></p>}
  </>;
}
/** Mats and printers differ, so the start of the mark search can be moved by hand. */
function Search() {
  const s = app.use().config?.search ?? { x: 0, y: 0 }, set = (p: Partial<typeof s>) => void act('config', { search: { ...s, ...p } });
  return <details open={!!(s.x || s.y)}><summary>{t('Marken werden nicht gefunden?', 'Marks not found?')}</summary>
    <p className="note">{t('Beobachte den Lichtpunkt am Anfang der Suche. Er soll knapp links über dem schwarzen Quadrat starten, auf dem Papier. Liegt er zu weit links, erhöhe „Nach rechts“.', 'Watch the light spot when the search begins. It should start just above and left of the black square, on the paper. If it is too far left, raise “To the right”.')}</p>
    <div className="row2"><Num label={t('Nach rechts', 'To the right')} value={s.x} min={-20} max={20} onChange={(x) => set({ x })} /><Num label={t('Nach unten', 'Down')} value={s.y} min={-20} max={20} onChange={(y) => set({ y })} /></div>
  </details>;
}
/** Where the cut lies, so that a scrap of foil can be put in the right spot. Rounded outwards. */
const position = (b: NonNullable<Plan['bounds']>) => {
  const inch = app.get().config?.matUnit !== 'cm', u = inch ? t('Zoll', 'inches') : 'cm', cm = (v: number) => (v / (inch ? 25.4 : 10)).toFixed(1).replace('.', t(',', '.')), lo = (v: number) => cm(inch ? Math.floor(v / 2.54) * 2.54 : Math.floor(v)), hi = (v: number) => cm(inch ? Math.ceil(v / 2.54) * 2.54 : Math.ceil(v));
  return t(`Der Schnitt liegt ${lo(b.x)} bis ${hi(b.x + b.w)} ${u} von links und ${lo(b.y)} bis ${hi(b.y + b.h)} ${u} von oben. Dort muss Folie liegen.`, `The cut spans ${lo(b.x)} to ${hi(b.x + b.w)} ${u} from the left and ${lo(b.y)} to ${hi(b.y + b.h)} ${u} from the top. Cover that area with material.`);
};

export function CutPanel({ plan, issues, colour }: { plan: Plan; issues: Issue[]; colour: Layer | null }) {
  const s = app.use(), { job } = s.doc!, custom = s.config?.custom ?? [], mat = findMaterial(job.materialId, custom);
  const cur: CutSettings = { ...mat.settings, ...job.overrides }, changed = !!job.overrides && Object.keys(job.overrides).length > 0;
  const setJob = (patch: Partial<typeof job>) => void dispatch({ type: 'job', patch });
  const over = (p: Partial<CutSettings>) => setJob({ overrides: { ...job.overrides, ...p } });
  const pickMaterial = (id: string) => { const m = findMaterial(id, custom); setJob({ materialId: id, overrides: undefined, mirror: !!m.mirrored, ...(m.needsMat && job.mat === 'none' ? { mat: '12x12' as const } : {}) }); };
  const all = [...custom, ...MATERIALS], busy = !['idle', 'done', 'cancelled', 'error'].includes(s.job.phase);
  // What blocks the cut is shown right above the button that it blocks.
  const block = issues.find((i) => i.level === 'error') ?? null;
  const [naming, setNaming] = useState<string | null>(null);
  // An inline field: the desktop window has no prompt().
  const saveOwn = () => {
    const name = naming?.trim();
    if (!name) return;
    const m: Material = { ...mat, id: newId('m'), name: { de: name, en: name }, group: 'custom', settings: cur };
    setNaming(null);
    void act('material.save', m).then(() => dispatch({ type: 'job', patch: { materialId: m.id, overrides: undefined } })).then(() => toast(t(`„${name}“ gespeichert`, `“${name}” saved`)));
  };
  const askName = () => setNaming(`${say(mat.name)} 2`);
  return (
    <aside className="panel cut" aria-label={t('Schneiden', 'Cut')}>
      <fieldset disabled={busy}>
        <section>
          <header><h3>{t('Material', 'Material')}</h3>{mat.group === 'custom' && <button type="button" className="link" onClick={() => { pickMaterial(MATERIALS[0].id); void act('material.delete', { id: mat.id }); }}>{t('Entfernen', 'Remove')}</button>}</header>
          <select className="big" aria-label={t('Material', 'Material')} value={mat.id} onChange={(e) => pickMaterial(e.target.value)}>
            {(Object.keys(GROUPS) as Material['group'][]).map((g) => { const l = all.filter((m) => m.group === g); return l.length ? <optgroup key={g} label={GROUPS[g]()}>{l.map((m) => <option key={m.id} value={m.id}>{say(m.name)}</option>)}</optgroup> : null; })}
          </select>
          {mat.tip && <p className="note tip">{say(mat.tip)}</p>}
          {(!job.scrap || job.regmarks) && <SheetSize />}
          <div className="chips" role="group" aria-label={t('Schneidematte', 'Cutting mat')}>{([['12x12', t('Matte 12×12', '12×12 mat')], ['12x24', t('Matte 12×24', '12×24 mat')], ['none', t('Ohne Matte', 'No mat')]] as const).map(([k, n]) => <button type="button" key={k} className={job.mat === k ? 'on' : ''} onClick={() => setJob({ mat: k })}>{n}</button>)}</div>
          {!job.regmarks && <Scrap />}
          {plan.bounds && <p className="note where">{position(plan.bounds)}</p>}
        </section>
        <Colours runs={runLayers(s.doc!)} current={colour} busy={busy} />
        <Parts busy={busy} />
        <section>
          <header><h3>{t('Messer', 'Blade')}</h3>{changed && <button type="button" className="link" onClick={() => setJob({ overrides: undefined })}>{t('Zurücksetzen', 'Reset')}</button>}</header>
          <div className="sliders">
            <Slider label={t('Kraft', 'Force')} min={1} max={33} value={cur.force} onChange={(force) => over({ force })} hint={t('Wie fest das Messer drückt', 'How hard the blade presses')} />
            <Slider label={t('Tempo', 'Speed')} min={1} max={30} value={cur.speed} onChange={(speed) => over({ speed })} hint={t('Feine Motive langsamer schneiden', 'Cut fine details more slowly')} />
            {cur.depth !== null && <Slider label={t('Messertiefe', 'Blade depth')} min={0} max={10} value={cur.depth} onChange={(depth) => over({ depth })} hint={t('Das AutoBlade stellt sich selbst ein', 'The AutoBlade adjusts itself')} />}
            <Slider label={t('Durchgänge', 'Passes')} min={1} max={5} value={cur.passes} onChange={(passes) => over({ passes })} />
          </div>
          {naming !== null ? <form className="naming" onSubmit={(e) => { e.preventDefault(); saveOwn(); }}>
            <label className="field"><span>{t('Name des Materials', 'Material name')}</span><input autoFocus value={naming} onFocus={(e) => e.target.select()} onChange={(e) => setNaming(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setNaming(null); }} /></label>
            <div className="acts"><button type="submit" className="primary" disabled={!naming.trim()}>{t('Speichern', 'Save')}</button><button type="button" onClick={() => setNaming(null)}>{t('Verwerfen', 'Discard')}</button></div>
          </form> : changed && <button type="button" className="link" onClick={askName}>{t('Als eigenes Material speichern', 'Save as custom material')}</button>}
        </section>
        <section>
          <Toggle label={t('Gespiegelt schneiden', 'Cut mirrored')} hint={t('Nötig bei Flex, Flock und Sublimation', 'Needed for heat transfer and sublimation')} checked={job.mirror} onChange={(mirror) => setJob({ mirror })} />
          <Toggle label={t('Entgitterrahmen', 'Weeding box')} hint={t('Rahmen um das Motiv, erleichtert das Abziehen', 'A frame that makes peeling easier')} checked={job.weedBox} onChange={(weedBox) => setJob({ weedBox })} />
          {job.weedBox && <div className="row2 sub"><Num label={t('Rand', 'Margin')} value={job.weedMargin} min={0} max={100} onChange={(weedMargin) => setJob({ weedMargin })} /><Num label={t('Hilfsschnitte alle', 'Helper cuts every')} value={job.weedLines} min={0} max={500} step={5} onChange={(weedLines) => setJob({ weedLines })} /></div>}
          <Toggle label={t('Passermarken', 'Registration marks')} hint={t('Erst drucken, dann entlang des Drucks schneiden', 'Print first, then cut along the print')} checked={job.regmarks} onChange={(regmarks) => setJob({ regmarks })} />
          {job.regmarks && <div className="sub"><button type="button" onClick={() => open('/print')}><Printer />{t('Druckbogen drucken', 'Print the sheet')}</button><p className="note">{t('Wähle im Druckdialog unter „Seite einrichten“ die richtige Papiergröße. Das schwarze Quadrat gehört auf der Matte nach oben links.', 'Pick the right paper size under “Page Setup” in the print dialog. The black square goes to the top left of the mat.')}</p>{job.mirror && <p className="note">{t('Der Druck ist schon gespiegelt. Schalte das Spiegeln im Druckertreiber aus.', 'The print is already mirrored. Turn mirroring off in the printer driver.')}</p>}<Printed /><Search /></div>}
        </section>
        <section>
          <header><h3>{t('Prüfung', 'Check')}</h3></header>
          <ul className="issues">
            {issues.filter((i) => i !== block).map((i) => <IssueItem key={i.id} i={i} />)}
            {!issues.some((i) => i.level !== 'info') && <li className="good"><CircleCheck /><div><p>{t('Alles in Ordnung.', 'Everything looks good.')}</p></div></li>}
          </ul>
        </section>
        <TestCut busy={busy} cur={cur} over={over} material={mat} onSave={askName} />
        <Position busy={busy} />
      </fieldset>
      <CutBar plan={plan} block={block} colour={colour} />
    </aside>
  );
}

function IssueItem({ i }: { i: Issue }) {
  return <li className={i.level}>
              {i.level === 'error' ? <CircleAlert /> : i.level === 'warning' ? <TriangleAlert /> : <Info />}
              <div><p>{say(i.text)}</p>
                {i.fix && <button type="button" onClick={() => void dispatch(...i.fix!.commands)}>{say(i.fix.label)}</button>}
                {i.objects?.length ? <button type="button" className="link" onClick={() => { ui.set({ mode: 'design', tool: 'select' }); select(i.objects!); }}>{t('Zeigen', 'Show')}</button> : null}
              </div></li>;
}

function CutBar({ plan, block, colour }: { plan: Plan; block: Issue | null; colour: Layer | null }) {
  const { machine: m, job, pausing, config, running, runLayer, runParts, cutLayers, doc } = app.use(), { sim, playing, parts } = ui.use(), virtual = m.kind === 'simulator';
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (job.phase !== 'running') return; const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, [job.phase]);
  // Play the simulation at about ten times real speed
  useEffect(() => {
    if (!playing) return;
    let last = performance.now(), raf = 0;
    const len = Math.max(3, Math.min(25, plan.stats.seconds / 10));
    const tick = (n: number) => { const v = (ui.get().sim ?? 0) + (n - last) / 1000 / len; last = n; if (v >= 1) { ui.set({ sim: null, playing: false }); return; } ui.set({ sim: v }); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, plan]);

  // After a finished colour, offer the next one that is still missing.
  const runs = doc!.job.separate && runLayer && !runParts && running === 'cut' ? runLayers(doc!) : [], next = job.phase === 'done' && runs.length > 1 ? runs.find((l) => l.id !== runLayer && !cutLayers.includes(l.id)) : undefined;
  if (job.phase !== 'idle') {
    const pct = Math.round(job.progress * 100), finished = ['done', 'cancelled', 'error'].includes(job.phase);
    const el = job.startedAt ? (now - job.startedAt) / 1000 : 0, left = job.progress > 0.08 ? (el / job.progress) * (1 - job.progress) : null;
    const title = { registering: t('Suche Passermarken', 'Looking for registration marks'), running: pausing ? t('Hält nach dieser Form an', 'Pausing after this shape') : virtual ? t('Simuliert', 'Simulating') : t('Schneidet', 'Cutting'), paused: t('Angehalten', 'Paused'), toolchange: job.needs === 'blade' ? t('Bitte Messer einsetzen', 'Please insert the blade') : t('Bitte Stift einsetzen', 'Please insert the pen'), done: virtual ? t('Simulation fertig', 'Simulation finished') : t('Fertig geschnitten', 'Finished cutting'), cancelled: t('Abgebrochen', 'Cancelled'), error: t('Es gab ein Problem', 'Something went wrong') }[job.phase];
    return (
      <div className={`cutbar ${job.phase}`} role="status">
        <div className="job-head"><b>{title}</b>{!finished && job.phase !== 'registering' && <span>{pct} %{left !== null && job.phase === 'running' ? ` · ${t('noch', 'about')} ${duration(left)}` : ''}</span>}</div>
        {!finished && <progress max={1} value={job.phase === 'registering' ? undefined : job.progress} />}
        {job.error && <p className="note">{pickLang(job.error)}</p>}
        {job.phase === 'done' && <p className="note">{virtual ? t('Es wurde nichts geschnitten: Die virtuelle Cameo ist aktiv.', 'Nothing was cut: the virtual Cameo is active.') : running === 'position' ? t('Du kannst die Matte zum Messen herausnehmen. Trag die Werte oben ein.', 'You can take the mat out to measure. Enter the values above.') : running !== 'cut' ? t('Lass das Material eingelegt und beurteile oben den Test.', 'Leave the material loaded and judge the test above.') : t('Prüfe den Schnitt, bevor du das Material auswirfst.', 'Check the cut before you unload the material.')}</p>}
        <div className="acts">
          {job.phase === 'running' && <button type="button" onClick={() => void act('pause')} disabled={pausing}><Pause />{t('Anhalten', 'Pause')}</button>}
          {(job.phase === 'paused' || job.phase === 'toolchange') && <button type="button" className="primary" onClick={() => void act('resume')}><Play />{t('Weiter', 'Continue')}</button>}
          {next && <button type="button" className="primary" onClick={() => { ui.set({ colour: next.id }); void act('dismiss'); }}><i className="dot" style={{ background: next.color }} />{t(`Weiter: ${next.name}`, `Next: ${next.name}`)}</button>}
          {finished ? <button type="button" onClick={() => { ui.set({ colour: null }); void act('dismiss'); }}><X />{t('Schließen', 'Close')}</button> : <button type="button" className="danger" onClick={() => void act('cancel')}><Square />{t('Abbrechen', 'Cancel')}</button>}
        </div>
      </div>
    );
  }
  const why = m.status === 'offline' ? t('Schalte die Cameo ein und verbinde sie per USB.', 'Turn on the Cameo and connect it by USB.') : m.status === 'no-permission' ? t('Linux verweigert den Zugriff auf die Cameo. Anleitung in den Einstellungen.', 'Linux denies access to the Cameo. See settings for help.') : m.status === 'unloaded' ? t('Lege das Material ein und drücke an der Cameo auf Laden.', 'Insert the material and press load on the Cameo.') : m.status === 'moving' ? t('Die Cameo bewegt sich noch.', 'The Cameo is still moving.') : null;
  return (
    <div className="cutbar">
      <div className="simrow">
        <button type="button" className="icon-btn" aria-label={playing ? t('Vorschau anhalten', 'Pause preview') : t('Schnitt vorab ansehen', 'Preview the cut')} title={t('Schnitt vorab ansehen', 'Preview the cut')} disabled={!plan.steps.length} onClick={() => ui.set({ playing: !playing, sim: sim ?? 0 })}>{playing ? <Pause /> : <Play />}</button>
        <input type="range" aria-label={t('Vorschau', 'Preview')} min={0} max={1000} value={(sim ?? 1) * 1000} onChange={(e) => { const v = Number(e.target.value) / 1000; ui.set({ sim: v >= 1 ? null : v, playing: false }); }} />
      </div>
      <p className="estimate">{t('etwa', 'about')} <b>{duration(plan.stats.seconds)}</b> · {(plan.stats.cutLength / 1000).toFixed(1).replace('.', t(',', '.'))} m · {plan.stats.shapes} {t('Linien', 'lines')}</p>
      {block && <ul className="issues"><IssueItem i={block} /></ul>}
      {why && <p className="note">{why}{(m.status === 'offline' || m.status === 'no-permission') && !config?.simulator && <> <button type="button" className="link" onClick={() => ui.set({ dialog: 'settings' })}>{t('Hilfe', 'Help')}</button></>}</p>}
      {virtual && !why && <p className="note warn">{t('Virtuelle Cameo aktiv: Es wird nichts wirklich geschnitten.', 'Virtual Cameo active: nothing will really be cut.')} <button type="button" className="link" onClick={() => ui.set({ dialog: 'settings' })}>{t('Ändern', 'Change')}</button></p>}
      <button type="button" className="go" disabled={!!block || !!why} onClick={() => { ui.set({ sim: null, playing: false, placing: null }); void act('cut', { kind: 'cut', layer: colour?.id, ids: parts ?? undefined }); }}><Scissors />{parts ? virtual ? t('Teile simulieren', 'Simulate the parts') : t('Teile schneiden', 'Cut the parts') : colour ? virtual ? t(`${colour.name} simulieren`, `Simulate ${colour.name}`) : t(`${colour.name} schneiden`, `Cut ${colour.name}`) : virtual ? t('Schnitt simulieren', 'Simulate the cut') : t('Jetzt schneiden', 'Cut now')}</button>
    </div>
  );
}
