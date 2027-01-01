import { useEffect, useState } from 'react';
import { CircleAlert, FileDown, Info, Pause, Play, Printer, Shirt, Square, Trash2, TriangleAlert, X } from 'lucide-react';
import type { CutSettings, Layer, MatKind } from '../core/types';
import { canUse, MATS, mediaFor } from '../core/machines';
import { INK_FILM, allMaterials, builtIn, findMaterial, MATERIALS, type Material } from '../core/materials';
import { hasBack, layerSettings, measuredOn, workOf, type Plan, type Work } from '../core/plan';
import type { Issue } from '../core/preflight';
import { newId } from '../core/commands';
import { UNITS } from '../core/units';
import { act, app, dispatch, lang, matName, USB_ONLY, plotter, savePrint, say, t, toast, unit } from './api';
import { select, ui, showTab, useWrongTool } from './ui';
import { ToolDialog } from './dialogs';
import { PressLine } from './Shirt';
import { pressOf } from '../core/press';
import { Position } from './Position';
import { percent, size } from './Calibrate';
import { SheetSize } from './DesignPanel';
import { runLayers } from '../core/region';
import { Colours, Parts, Scrap } from './Material';
import { Dialog, Num, Slider, Toggle } from './controls';
import { StoneTest } from './Stones';
import { TestCut, words } from './TestCut';

const GROUPS: Record<Material['group'], () => string> = { custom: () => t('Eigene', 'Custom'), vinyl: () => t('Klebefolien', 'Adhesive vinyl'), htv: () => t('Zum Aufpressen', 'Heat press'), paper: () => t('Papier und Karton', 'Paper and card'), special: () => t('Sonstiges', 'Other'), pen: () => t('Zeichnen', 'Drawing') };
/** The last entry of the list, no material itself */
const NEW = 'new';
export const duration = (s: number) => (s < 60 ? t(`${Math.max(5, Math.round(s / 5) * 5)} s`, `${Math.max(5, Math.round(s / 5) * 5)} s`) : `${Math.round(s / 60)} min`);

/** What the person changed compared to the material */
const changes = (a: CutSettings, b: CutSettings): Partial<CutSettings> => Object.fromEntries((['force', 'speed', 'depth', 'passes'] as const).filter((k) => a[k] !== b[k]).map((k) => [k, a[k]]));
/** One line about the printer; the measuring itself is done once in the settings. */
function PrinterLine() {
  const { doc, config } = app.use(), p = config?.printer, job = doc!.job, other = !!p && !measuredOn(job.media, p);
  return <p className={other ? 'note warn' : 'note'}>
    {!p ? t('Sitzt der Schnitt nicht genau?', 'Is the cut not quite on the print?') : other ? t(`Der Drucker ist für ${size(p.sheet)} kalibriert. Miss ihn für diese Blattgröße neu.`, `The printer is calibrated for ${size(p.sheet)}. Measure it again for this sheet size.`) : t(`Drucker kalibriert: ${percent(p)}.`, `Printer calibrated: ${percent(p)}.`)}{' '}
    <button type="button" className="link" onClick={() => ui.set({ dialog: 'calibrate' })}>{p && !other ? t('Ändern', 'Change') : t('Drucker kalibrieren', 'Calibrate the printer')}</button>
  </p>;
}
/** Only for sheets that are printed on both sides */
function BackLine() {
  const { doc } = app.use();
  return hasBack(doc!) && <p className="note">{t('Beidseitig drucken, an der langen Kante gewendet. Kann dein Drucker das nicht: erst Seite 1, dann das Blatt wenden und Seite 2.', 'Print on both sides, flipped on the long edge. If your printer cannot do that: print page 1, turn the sheet over, then page 2.')}{' '}
    <button type="button" className="link" onClick={() => ui.set({ dialog: 'backside' })}>{t('Rückseite ausrichten', 'Align the back')}</button></p>;
}
/** Where the cut lies, so that a scrap of foil can be put in the right spot. Rounded outwards. */
const position = (b: NonNullable<Plan['bounds']>, work: Work) => {
  const u = UNITS[unit()], grid = unit() === 'in' ? 2.54 : 1, n = (v: number) => ((v * grid) / u.mm).toFixed(unit() === 'mm' ? 0 : 1).replace('.', t(',', '.')), lo = (v: number) => n(Math.floor(v / grid)), hi = (v: number) => n(Math.ceil(v / grid));
  return t(`${{ cut: 'Der Schnitt', pen: 'Die Zeichnung', both: 'Das Motiv' }[work]} liegt ${lo(b.x)} bis ${hi(b.x + b.w)} ${u[lang()]} von links und ${lo(b.y)} bis ${hi(b.y + b.h)} ${u[lang()]} von oben. Dort muss Material liegen.`, `The ${{ cut: 'cut', pen: 'drawing', both: 'design' }[work]} spans ${lo(b.x)} to ${hi(b.x + b.w)} ${u[lang()]} from the left and ${lo(b.y)} to ${hi(b.y + b.h)} ${u[lang()]} from the top. Cover that area with material.`);
};

export function CutPanel({ plan, issues, colour }: { plan: Plan; issues: Issue[]; colour: Layer | null }) {
  const s = app.use(), { job } = s.doc!, custom = s.config?.custom ?? [], mat = findMaterial(job.materialId, custom);
  const machine = plotter(), cur: CutSettings = { ...mat.settings, ...job.overrides }, pen = cur.bladeOffset === 0, own = changes(cur, mat.settings), changed = Object.keys(own).length > 0;
  const setJob = (patch: Partial<typeof job>) => void dispatch({ type: 'job', patch });
  const over = (p: Partial<CutSettings>) => setJob({ overrides: { ...job.overrides, ...p } });
  // Film for sublimation is blank, the marks are only on printed sheets.
  const prints = s.doc!.objects.some((o) => s.doc!.layers.some((l) => l.id === o.layerId && l.visible && l.action === 'print'));
  const pickMaterial = (id: string) => { const m = findMaterial(id, custom); setJob({ materialId: id, overrides: undefined, mirror: !!m.mirrored, ...(id === INK_FILM ? { regmarks: false } : job.materialId === INK_FILM && prints ? { regmarks: true } : {}), ...(m.needsMat && job.mat === 'none' ? { mat: machine.mats[0] } : {}) }); };
  const all = allMaterials(custom), kept = custom.some((m) => m.id === mat.id && builtIn(m.id)), busy = !['idle', 'done', 'cancelled', 'error'].includes(s.job.phase);
  // The most important remark stands right above the button, where nobody can miss it.
  const lead = issues.find((i) => i.level === 'error') ?? issues.find((i) => i.level === 'warning') ?? null, rest = issues.filter((i) => i !== lead), { parts, scrapping } = ui.use();
  const [more, setMore] = useState<boolean | null>(null), [removing, setRemoving] = useState(false);
  // Pen layers have values of their own, those of the material belong to the blade.
  const penLayers = runLayers(s.doc!).filter((l) => l.action === 'pen' && plan.steps.some((x) => x.layerId === l.id)), work = workOf(plan.steps.map((x) => x.kind === 'pen')), draws = work === 'pen', onlyPens = penLayers.length > 0 && penLayers.length === plan.steps.length;
  const ink = penLayers.length ? layerSettings(s.doc!, penLayers[0], custom) : null, setInk = (p: Partial<CutSettings> | undefined) => void dispatch(...penLayers.map((l) => ({ type: 'layer.update' as const, id: l.id, patch: { settings: p && { ...l.settings, ...p } } })));
  const [naming, setNaming] = useState<string | null>(null), [fresh, setFresh] = useState(false);
  // An inline field: the desktop window has no prompt().
  const saveOwn = () => {
    const name = naming?.trim();
    if (!name) return;
    const m: Material = { ...mat, id: newId('m'), name: { de: name, en: name }, group: 'custom', settings: cur };
    setNaming(null);
    void act('material.save', m).then(() => dispatch({ type: 'job', patch: { materialId: m.id, overrides: undefined } })).then(() => toast(t(`„${name}“ gespeichert`, `“${name}” saved`)));
  };
  const remember = () => void act('material.remember').then(() => toast(t(`Gemerkt für „${say(mat.name)}“`, `Kept for “${say(mat.name)}”`)));
  /** Below the list of materials when it starts there, otherwise next to the changed values */
  const askName = (top: boolean) => { setFresh(top); setNaming(`${say(mat.name)} 2`); };
  const nameForm = naming !== null && <form className="naming" onSubmit={(e) => { e.preventDefault(); saveOwn(); }}>
    <label className="field stack"><span>{t('Name des Materials', 'Material name')}</span><input autoFocus value={naming} maxLength={80} onFocus={(e) => e.target.select()} onChange={(e) => setNaming(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setNaming(null); }} /></label>
    {fresh && !changed && <p className="note">{t(`Es beginnt mit den Werten von „${say(mat.name)}“. Stell sie danach unter „Messer“ ein und klick auf „Werte merken“.`, `It starts with the settings of “${say(mat.name)}”. Adjust them under “Blade” afterwards and click “Keep settings”.`)}</p>}
    <div className="acts"><button type="submit" className="primary" disabled={!naming.trim()}>{t('Speichern', 'Save')}</button><button type="button" onClick={() => setNaming(null)}>{t('Verwerfen', 'Discard')}</button></div>
  </form>;
  const matPick = <label className="field stack"><span>{t('Matte', 'Mat')}</span><select value={job.mat} onChange={(e) => { const mat = e.target.value as MatKind; setJob({ mat, media: mediaFor(mat, job, machine) }); }}>
    {!canUse(job.mat, machine) && <option value={job.mat}>{t(`${matName(job.mat)}, passt nicht`, `${matName(job.mat)}, does not fit`)}</option>}
    {machine.mats.map((m) => <option key={m} value={m}>{matName(m)}</option>)}<option value="none">{t('Ohne Matte', 'No mat')}</option></select></label>;
  return (
    <aside className="panel cut" aria-label={t('Fertigen', 'Make')}>
      <fieldset disabled={busy}>
        <StoneTest />
        <section>
          <header><h3>{t('Material', 'Material')}</h3>{mat.group === 'custom' && !onlyPens && <button type="button" className="link" onClick={() => setRemoving(true)}>{t('Material löschen', 'Delete material')}</button>}</header>
          {removing && <Dialog title={t(`„${say(mat.name)}“ löschen?`, `Delete “${say(mat.name)}”?`)} onClose={() => setRemoving(false)} actions={<><button type="button" onClick={() => setRemoving(false)}>{t('Behalten', 'Keep')}</button><button type="button" className="danger" onClick={() => { setRemoving(false); pickMaterial(MATERIALS[0].id); void act('material.delete', { id: mat.id }); }}><Trash2 />{t('Löschen', 'Delete')}</button></>}><p>{t(`Die Werte dieses Materials sind dann weg: ${words(mat.settings)}.`, `The settings of this material will be gone: ${words(mat.settings)}.`)}</p></Dialog>}
          {!onlyPens && <><select className="big" aria-label={t('Material', 'Material')} value={mat.id} onChange={(e) => (e.target.value === NEW ? askName(true) : pickMaterial(e.target.value))}>
            {(Object.keys(GROUPS) as Material['group'][]).map((g) => { const l = all.filter((m) => m.group === g); return l.length ? <optgroup key={g} label={GROUPS[g]()}>{l.map((m) => <option key={m.id} value={m.id}>{say(m.name)}</option>)}</optgroup> : null; })}
            <hr /><option value={NEW}>{t('Neues Material anlegen …', 'Create a new material …')}</option>
          </select>
          {fresh && nameForm}
          {mat.tip && <p className="note tip">{say(mat.tip)}</p>}</>}
          {!onlyPens && <PressLine />}
          {!job.scrap || job.regmarks ? <SheetSize>{matPick}</SheetSize> : matPick}
          {!job.regmarks && <Scrap />}
          {plan.bounds && !job.scrap && !scrapping && <p className="note where">{position(plan.bounds, work)}</p>}
        </section>
        <Colours runs={runLayers(s.doc!)} current={colour} busy={busy} />
        {rest.length > 0 && <section>
          <header><h3>{t('Hinweise', 'Notes')}</h3></header>
          <ul className="issues">{rest.map((i) => <IssueItem key={i.id} i={i} />)}</ul>
        </section>}
        {!draws && <TestCut busy={busy} cur={cur} over={over} material={mat} changed={changed} onSave={remember} />}
        {ink && <section>
          <header><h3>{t('Stift', 'Pen')}</h3>{penLayers.some((l) => l.settings && Object.keys(l.settings).length > 0) && <button type="button" className="link" onClick={() => setInk(undefined)}>{t('Zurücksetzen', 'Reset')}</button>}</header>
          {machine.holders === 2 && <label className="field stack"><span>{t('Werkzeughalter', 'Tool holder')}</span><select value={ink.tool} onChange={(e) => setInk({ tool: Number(e.target.value) as 1 | 2 })}><option value={1}>{t('Links, statt des Messers', 'Left, instead of the blade')}</option><option value={2}>{t('Rechts, das Messer bleibt drin', 'Right, the blade stays in')}</option></select></label>}
          <div className="sliders">
            <Slider label={t('Kraft', 'Force')} min={1} max={33} value={ink.force} onChange={(force) => setInk({ force })} hint={t('Mehr, wenn die Linie aussetzt', 'More if the line has gaps')} />
            <p className="note">{t('Gelstift etwa 10, Kugelschreiber etwa 20', 'Gel pen about 10, ballpoint about 20')}</p>
            <Slider label={t('Tempo', 'Speed')} min={1} max={machine.maxSpeed} value={ink.speed} onChange={(speed) => setInk({ speed })} hint={t('Langsamer, wenn der Stift nicht nachkommt', 'Slower if the ink cannot keep up')} />
          </div>
        </section>}
        {!onlyPens && <section>
          <header><h3>{pen ? t('Stift', 'Pen') : t('Messer', 'Blade')}</h3>{changed && <button type="button" className="link" onClick={() => setJob({ overrides: undefined })}>{t('Zurücksetzen', 'Reset')}</button>}
            {!changed && kept && <button type="button" className="link" title={t('Du hast eigene Werte für dieses Material gemerkt', 'You keep settings of your own for this material')} onClick={() => void act('material.delete', { id: mat.id })}>{t('Auf Original zurücksetzen', 'Back to original')}</button>}</header>
          <div className="sliders">
            <Slider label={t('Kraft', 'Force')} min={1} max={33} value={cur.force} onChange={(force) => over({ force })} hint={pen ? t('Wie fest der Stift drückt', 'How hard the pen presses') : t('Wie fest das Messer drückt', 'How hard the blade presses')} />
            <Slider label={t('Tempo', 'Speed')} min={1} max={machine.maxSpeed} value={cur.speed} onChange={(speed) => over({ speed })} hint={t('Bei feinen Motiven langsamer', 'Slower for fine details')} />
            {cur.depth !== null && <Slider label={t('Messertiefe', 'Blade depth')} min={0} max={10} value={cur.depth} onChange={(depth) => over({ depth })} hint={t('Das AutoBlade stellt sich von selbst auf diese Tiefe', 'The AutoBlade sets itself to this depth')} />}
            <Slider label={t('Durchgänge', 'Passes')} min={1} max={5} value={cur.passes} onChange={(passes) => over({ passes })} />
          </div>
          {naming !== null && !fresh ? nameForm : changed && <div className="links"><button type="button" title={t(`Gilt dann immer für „${say(mat.name)}“`, `Then always used for “${say(mat.name)}”`)} onClick={remember}>{t('Werte merken', 'Keep settings')}</button><button type="button" className="link" onClick={() => askName(false)}>{t('Als neues Material', 'As a new material')}</button></div>}
        </section>}
        <details className="more" open={more ?? (job.regmarks || job.weedBox || !!parts || job.mirror !== !!mat.mirrored)}>
          <summary onClick={(e) => { e.preventDefault(); setMore(!(e.currentTarget.parentElement as HTMLDetailsElement).open); }}>{t('Weitere Einstellungen', 'More settings')}</summary>
          <Parts busy={busy} />
          <section>
            {(!draws || job.mirror) && <Toggle label={t('Gespiegelt schneiden', 'Cut mirrored')} hint={t('Nötig bei Flex, Flock und Sublimation', 'Needed for heat transfer and sublimation')} checked={job.mirror} onChange={(mirror) => setJob({ mirror })} />}
            {(!draws || job.weedBox) && <Toggle label={t('Entgitterrahmen', 'Weeding box')} hint={t('So löst du den überflüssigen Rest leichter ab', 'Makes it easier to peel off the excess')} checked={job.weedBox} onChange={(weedBox) => setJob({ weedBox })} />}
            {job.weedBox && <div className="row2 sub"><Num label={t('Rand', 'Margin')} value={job.weedMargin} min={0} max={100} onChange={(weedMargin) => setJob({ weedMargin })} /><Num label={t('Hilfsschnitte alle', 'Helper cuts every')} value={job.weedLines} min={0} max={500} step={5} onChange={(weedLines) => setJob({ weedLines })} /></div>}
            <Toggle label={t('Passermarken', 'Registration marks')} hint={t('Erst drucken, dann entlang des Drucks schneiden', 'Print first, then cut along the print')} checked={job.regmarks} onChange={(regmarks) => setJob({ regmarks })} />
            {job.regmarks && <div className="sub"><p className="note">{t('Das schwarze Quadrat gehört auf der Matte nach oben links.', 'The black square goes to the top left of the mat.')}</p>{job.mirror && <p className="note">{t('Der Druck ist schon gespiegelt. Schalte das Spiegeln im Druckertreiber aus.', 'The print is already mirrored. Turn mirroring off in the printer driver.')}</p>}<PrinterLine /></div>}
          </section>
        </details>
        <Position />
      </fieldset>
      <CutBar plan={plan} lead={lead} colour={colour} keep={changed ? { what: words(own), name: say(mat.name), save: remember } : null} />
    </aside>
  );
}

function IssueItem({ i }: { i: Issue }) {
  return <li className={i.level}>
              {i.level === 'error' ? <CircleAlert /> : i.level === 'warning' ? <TriangleAlert /> : <Info />}
              <div><p>{say(i.text)}</p>
                {i.fix && <button type="button" onClick={() => (i.fix!.open ? ui.set({ dialog: i.fix!.open }) : void dispatch(...i.fix!.commands))}>{say(i.fix.label)}</button>}
                {i.objects?.length ? <button type="button" className="link" onClick={() => { ui.set({ mode: 'design', tool: 'select' }); select(i.objects!); }}>{t('Zeigen', 'Show')}</button> : null}
              </div></li>;
}

/** The machine is busy with another tab, or that one waits for someone to look at the result. */
function Elsewhere() {
  const { anyJob: j, jobTab, tabs } = app.use(), name = tabs.find((x) => x.id === jobTab)?.name ?? '', over = ['done', 'cancelled', 'error'].includes(j.phase), waits = j.phase === 'paused' || j.phase === 'toolchange';
  return (
    <div className={`cutbar ${j.phase}`} role="status">
      <div className="job-head"><b>{over ? j.phase === 'done' ? t(`„${name}“ ist fertig`, `“${name}” is done`) : t(`„${name}“ wurde nicht fertig`, `“${name}” was not finished`) : waits ? t(`„${name}“ wartet`, `“${name}” is waiting`) : t(`„${name}“ läuft`, `“${name}” is running`)}</b>{!over && <span>{Math.round(j.progress * 100)} %</span>}</div>
      {!over && <progress max={1} value={j.progress} />}
      <div className="acts">
        <button type="button" className="primary" onClick={() => void showTab(jobTab!)}>{t('Zum Projekt', 'Go to project')}</button>
        {over ? <button type="button" onClick={() => void act('dismiss')}><X />{t('Schließen', 'Close')}</button> : <button type="button" className="danger" onClick={() => void act('cancel')}><Square />{t('Abbrechen', 'Cancel')}</button>}
      </div>
    </div>
  );
}

function CutBar({ plan, lead, colour, keep }: { plan: Plan; lead: Issue | null; colour: Layer | null; /** Settings that differ from those of the material */ keep: { what: string; name: string; save: () => void } | null }) {
  const { machine: m, job, pausing, config, running, runLayer, runParts, cutLayers, doc, tab, jobTab, anyJob } = app.use(), { sim, playing, parts } = ui.use(), virtual = m.kind === 'simulator';
  const [now, setNow] = useState(Date.now());
  const wrong = useWrongTool(plan.steps), [asking, setAsking] = useState(false);
  useEffect(() => { if (!wrong) setAsking(false); }, [wrong]);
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
  const work = workOf(plan.steps.map((x) => x.kind === 'pen')), draws = work === 'pen';
  if (jobTab && jobTab !== tab && anyJob.phase !== 'idle') return <Elsewhere />;
  if (job.phase !== 'idle') {
    const pct = Math.round(job.progress * 100), finished = ['done', 'cancelled', 'error'].includes(job.phase);
    // Only asked after a real cut with settings of the person's own.
    const ask = job.phase === 'done' && running === 'cut' && !virtual && !!keep;
    const el = job.startedAt ? (now - job.startedAt) / 1000 : 0, left = job.progress > 0.08 ? (el / job.progress) * (1 - job.progress) : null;
    const title = { registering: t('Suche Passermarken', 'Looking for registration marks'), running: pausing ? t('Hält nach dieser Form an', 'Pausing after this shape') : virtual ? t('Simuliert', 'Simulating') : (work === 'both' ? plan.steps[job.step - 1]?.kind === 'pen' : draws) ? t('Zeichnet', 'Drawing') : t('Schneidet', 'Cutting'), paused: t('Angehalten', 'Paused'), toolchange: job.needs === 'blade' ? t('Bitte Messer einsetzen', 'Please insert the blade') : t('Bitte Stift einsetzen', 'Please insert the pen'), done: virtual ? t('Simulation fertig', 'Simulation finished') : draws ? t('Fertig gezeichnet', 'Finished drawing') : work === 'both' ? t('Fertig gezeichnet und geschnitten', 'Finished drawing and cutting') : t('Fertig geschnitten', 'Finished cutting'), cancelled: t('Abgebrochen', 'Cancelled'), error: t('Es gab ein Problem', 'Something went wrong') }[job.phase];
    const side = job.holder === 2 ? t('rechten', 'right') : t('linken', 'left');
    return (
      <div className={`cutbar ${job.phase}`} role="status">
        <div className="job-head"><b>{title}</b>{!finished && job.phase !== 'registering' && <span>{pct} %{left !== null && job.phase === 'running' ? ` · ${t('noch', 'about')} ${duration(left)}` : ''}</span>}</div>
        {!finished && <progress max={1} value={job.phase === 'registering' ? undefined : job.progress} />}
        {job.error && <p className="note">{say(job.error)}{job.error.msg?.id === 'marks.notFound' && <> <button type="button" className="link" onClick={() => ui.set({ dialog: 'calibrate' })}>{t('Zur Kalibrierung', 'Open calibration')}</button></>}</p>}
        {job.phase === 'done' && <p className="note">{virtual ? draws ? t('Es wurde nichts gezeichnet: Der virtuelle Plotter ist aktiv.', 'Nothing was drawn: the virtual cutter is active.') : work === 'both' ? t('Es wurde nichts gezeichnet oder geschnitten: Der virtuelle Plotter ist aktiv.', 'Nothing was drawn or cut: the virtual cutter is active.') : t('Es wurde nichts geschnitten: Der virtuelle Plotter ist aktiv.', 'Nothing was cut: the virtual cutter is active.') : running === 'position' ? t('Du kannst die Matte zum Messen herausnehmen. Trag die Werte oben ein.', 'You can take the mat out to measure. Enter the values above.') : running !== 'cut' ? t('Lass das Material eingelegt und beurteile oben den Test.', 'Leave the material loaded and judge the test above.') : draws ? t('Lass die Tinte kurz trocknen, bevor du das Material herausnimmst.', 'Let the ink dry for a moment before you take the material out.') : t('Prüfe den Schnitt, bevor du das Material auswirfst.', 'Check the cut before you unload the material.')}</p>}
        {job.phase === 'toolchange' && <p className="note">{job.swap === false ? (job.needs === 'blade'
          ? t(`Das Gezeichnete ist fertig. Setz das Messer in den ${side} Halter und verriegle es. Der Stift kann bleiben, wo er ist. Lass das Material eingelegt.`, `The drawing is done. Put the blade into the ${side} holder and lock it. The pen can stay where it is. Leave the material loaded.`)
          : t(`Setz den Stift in den ${side} Halter und verriegle ihn. Das Messer kann bleiben, wo es ist. Lass das Material eingelegt.`, `Put the pen into the ${side} holder and lock it. The blade can stay where it is. Leave the material loaded.`))
          : job.needs === 'blade' ? t('Das Gezeichnete ist fertig. Nimm den Stift heraus und setz das Messer in denselben Halter. Lass das Material eingelegt.', 'The drawing is done. Take out the pen and put the blade into the same holder. Leave the material loaded.') : t('Nimm das Messer heraus und setz den Stift in denselben Halter. Lass das Material eingelegt.', 'Take out the blade and put the pen into the same holder. Leave the material loaded.')}</p>}
        {ask && <div className="keep"><p>{t(`War der Schnitt gut? Dann merkt sich PlotStudio ${keep!.what} für „${keep!.name}“.`, `Was the cut good? PlotStudio can keep ${keep!.what} for “${keep!.name}”.`)}</p><button type="button" className="primary" onClick={() => { keep!.save(); if (!next) void act('dismiss'); }}>{t('Ja, merken', 'Yes, keep')}</button></div>}
        <div className="acts">
          {job.phase === 'running' && <button type="button" onClick={() => void act('pause')} disabled={pausing}><Pause />{t('Anhalten', 'Pause')}</button>}
          {(job.phase === 'paused' || job.phase === 'toolchange') && <button type="button" className="primary" onClick={() => void act('resume')}><Play />{t('Weiter', 'Continue')}</button>}
          {next && <button type="button" className="primary" onClick={() => { ui.set({ colour: next.id }); void act('dismiss'); }}><i className="dot" style={{ background: next.color }} />{t(`Weiter: ${next.name}`, `Next: ${next.name}`)}</button>}
          {job.phase === 'done' && running === 'cut' && !next && !draws && pressOf(findMaterial(doc!.job.materialId, config?.custom)) && <button type="button" className="primary" onClick={() => ui.set({ dialog: 'press' })}><Shirt />{t('So wird gepresst', 'How to press it')}</button>}
          {finished ? <button type="button" onClick={() => { ui.set({ colour: null }); void act('dismiss'); }}><X />{t('Schließen', 'Close')}</button> : <button type="button" className="danger" onClick={() => void act('cancel')}><Square />{t('Abbrechen', 'Cancel')}</button>}
        </div>
      </div>
    );
  }
  const printFirst = doc!.job.regmarks && !parts, inkLast = !printFirst && !parts && doc!.job.materialId === INK_FILM && doc!.objects.some((o) => doc!.layers.some((l) => l.id === o.layerId && l.visible && l.action === 'print'));
  const start = (sure = false) => { setAsking(false); ui.set({ sim: null, playing: false, placing: null }); void act('cut', { kind: 'cut', layer: colour?.id, ids: parts ?? undefined, sure }); };
  const why = m.status === 'offline' ? m.driver ? t('Der Plotter hat unter Windows einen anderen Treiber. In den Einstellungen steht, wie du ihn zurückstellst.', 'The cutter has another driver on Windows. The settings show how to change it back.') : USB_ONLY ? t('Schalte den Plotter ein und verbinde ihn per USB.', 'Turn on the cutter and connect it by USB.') : t('Schalte den Plotter ein und verbinde ihn per USB oder Bluetooth.', 'Turn on the cutter and connect it by USB or Bluetooth.') : m.status === 'no-permission' ? USB_ONLY ? t('Ein anderes Programm benutzt den Plotter. Schließe Silhouette Studio und steck das USB-Kabel neu ein.', 'Another program is using the cutter. Quit Silhouette Studio and replug the USB cable.') : t('Linux verweigert den Zugriff auf den Plotter. Anleitung in den Einstellungen.', 'Linux denies access to the cutter. See settings for help.') : m.status === 'unloaded' ? t('Lege das Material ein und drücke am Plotter auf Laden.', 'Insert the material and press load on the cutter.') : m.status === 'moving' ? t('Der Plotter bewegt sich noch.', 'The cutter is still moving.') : null;
  const asPdf = <button type="button" className="icon-btn" title={t('Als PDF speichern, zum Drucken an einem anderen Ort', 'Save as PDF, to print it somewhere else')} aria-label={t('Druckbogen als PDF speichern', 'Save the print sheet as PDF')} onClick={() => void savePrint()}><FileDown /></button>;
  return (
    <div className="cutbar">
      <div className="simrow">
        <button type="button" className="icon-btn" aria-label={playing ? t('Vorschau anhalten', 'Pause preview') : t('Ablauf vorab ansehen', 'Preview the run')} title={t('Ablauf vorab ansehen', 'Preview the run')} disabled={!plan.steps.length} onClick={() => ui.set({ playing: !playing, sim: sim ?? 0 })}>{playing ? <Pause /> : <Play />}</button>
        <input type="range" aria-label={t('Vorschau', 'Preview')} min={0} max={1000} value={(sim ?? 1) * 1000} onChange={(e) => { const v = Number(e.target.value) / 1000; ui.set({ sim: v >= 1 ? null : v, playing: false }); }} />
      </div>
      <p className="estimate">{t('etwa', 'about')} <b>{duration(plan.stats.seconds)}</b> · {(plan.stats.cutLength / (unit() === 'in' ? 304.8 : 1000)).toFixed(1).replace('.', t(',', '.'))} {unit() === 'in' ? t('Fuß', 'ft') : 'm'} · {plan.stats.shapes} {plan.stats.shapes === 1 ? t('Linie', 'line') : t('Linien', 'lines')}</p>
      {lead && <ul className="issues"><IssueItem i={lead} /></ul>}
      {why && <p className="note">{why}{(m.status === 'offline' || m.status === 'no-permission') && !config?.simulator && <> <button type="button" className="link" onClick={() => ui.set({ dialog: 'cutter' })}>{t('Hilfe', 'Help')}</button></>}</p>}
      {virtual && !why && <p className="note warn">{draws ? t('Virtueller Plotter aktiv: Es wird nichts wirklich gezeichnet.', 'Virtual cutter active: nothing will really be drawn.') : work === 'both' ? t('Virtueller Plotter aktiv: Es wird nichts wirklich gezeichnet oder geschnitten.', 'Virtual cutter active: nothing will really be drawn or cut.') : t('Virtueller Plotter aktiv: Es wird nichts wirklich geschnitten.', 'Virtual cutter active: nothing will really be cut.')} <button type="button" className="link" onClick={() => ui.set({ dialog: 'cutter' })}>{t('Ändern', 'Change')}</button></p>}
      {printFirst && <BackLine />}
      {printFirst && <div className="step-row"><button type="button" className="step" onClick={() => open('/print')}><Printer />{t('1. Druckbogen drucken', '1. Print the sheet')}</button>{asPdf}</div>}
      <button type="button" className="go" disabled={lead?.level === 'error' || !!why} onClick={() => (wrong ? setAsking(true) : start())}>{printFirst ? '2. ' : inkLast && '1. '}{parts ? virtual ? t('Teile simulieren', 'Simulate the parts') : draws ? t('Teile zeichnen', 'Draw the parts') : work === 'both' ? t('Teile zeichnen und schneiden', 'Draw and cut the parts') : t('Teile schneiden', 'Cut the parts') : colour ? virtual ? t(`„${colour.name}“ simulieren`, `Simulate “${colour.name}”`) : draws ? t(`„${colour.name}“ zeichnen`, `Draw “${colour.name}”`) : t(`„${colour.name}“ schneiden`, `Cut “${colour.name}”`) : virtual ? draws ? t('Zeichnen simulieren', 'Simulate the drawing') : work === 'both' ? t('Zeichnen und Schneiden simulieren', 'Simulate drawing and cutting') : t('Schnitt simulieren', 'Simulate the cut') : draws ? t('Jetzt zeichnen', 'Draw now') : work === 'both' ? t('Jetzt zeichnen und schneiden', 'Draw and cut now') : t('Jetzt schneiden', 'Cut now')}</button>
      {inkLast && <div className="step-row"><button type="button" className="step" onClick={() => open('/print')}><Printer />{t('2. Übertragungspapier drucken', '2. Print the transfer paper')}</button>{asPdf}</div>}
      {asking && wrong && <ToolDialog needs={wrong} onClose={() => setAsking(false)} onGo={() => start(true)} />}
    </div>
  );
}
