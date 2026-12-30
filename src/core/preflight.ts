import { hasPrint } from './tiles';
import type { DesignObject, Doc, Matrix, Pt } from './types';
import { applyPt, boxOfContours, boxOfPts, flatten, insideRings, polyArea, polyLength, translate } from './geometry';
import { booleanRings, closedRings, ringsArea } from './boolean';
import { objectContours, onlyLines } from './shapes';
import { findMaterial, STONE_FILM, type Material } from './materials';
import { buildPlan, isPen, layerSettings, REG, shiftPlan, type Printer } from './plan';
import { canUse, DEFAULT_PLOTTER, fitSheet, holderOf, MATS, matLabel, reach, sheetLimit, sheetMost, SMALL_MAT, type Plotter } from './machines';
import type { Command } from './commands';
import { later, type Text } from './i18n/message';
import { onShape, placeOnMaterial, shrinkOntoMaterial, region, runLayers, within } from './region';

export interface Issue {
  id: string;
  /** error blocks the cut, warning needs a look, info is a hint */
  level: 'error' | 'warning' | 'info';
  text: Text;
  objects?: string[];
  /** One click repair */
  fix?: { label: { de: string; en: string }; commands: Command[]; /** Needs a decision, so the window opens a dialog instead of repairing right away */ open?: 'split' };
}

/** Whether lines or closed shapes reach into one of the squares of side `a` */
function inZones(lines: Pt[][], closed: boolean, zones: number[][], a: number): boolean {
  return zones.some(([x, y]) => lines.some((l) => l.some(([px, py], i) => {
    const [qx, qy] = i ? l[i - 1] : [px, py], n = Math.max(1, Math.ceil(Math.hypot(px - qx, py - qy)));
    for (let k = 0; k <= n; k++) { const u = qx + ((px - qx) * k) / n, v = qy + ((py - qy) * k) / n; if (u > x && u < x + a && v > y && v < y + a) return true; }
    return false;
  })) || (closed && insideRings(x + a / 2, y + a / 2, lines)));
}
/** `offset`: position correction of the machine. `tool`: what the machine reports for holder 1, if a machine is connected, `tools`: for each holder */
export function preflight(doc: Doc, custom: Material[] = [], tool: string | null = null, offset: { x: number; y: number } = { x: 0, y: 0 }, printer?: Printer | null, machine: Plotter = DEFAULT_PLOTTER, tools: string[] = [], matUnit: 'in' | 'cm' = 'in'): Issue[] {
  const out: Issue[] = [], { job } = doc, mat = findMaterial(job.materialId, custom);
  const plan = buildPlan(doc, custom, printer);
  const active = new Map(doc.layers.filter((l) => l.visible && l.action !== 'print').map((l) => [l.id, l]));
  const objs = doc.objects.filter((o) => active.has(o.layerId) && o.type !== 'image' && o.contours.length);

  if (!plan.steps.length) {
    out.push({ id: 'empty', level: 'error', text: { de: 'Es gibt nichts zu schneiden. Lege ein Motiv an oder stelle eine Ebene auf „Schneiden“ oder blende eine Ebene wieder ein.', en: 'There is nothing to cut. Add a design, set a layer to “Cut” or show a hidden layer.' } });
    return out;
  }

  const outside = objs.filter((o) => {
    const b = boxOfContours(objectContours(o));
    return b && (b.x < -0.01 || b.y < -0.01 || b.x + b.w > job.media.w + 0.01 || b.y + b.h > job.media.h + 0.01);
  });
  const cm = (v: number) => (v / 10).toFixed(1), dc = (v: number) => cm(v).replace('.', ',');
  if (job.scrap && !job.regmarks || (job.colorMarks && !outside.length)) {
    const shape = !job.regmarks && job.scrap?.shape;
    if (plan.bounds && !within(plan.bounds, region(job)) && !(shape && onShape(plan.steps.flatMap((s) => s.paths), shape))) {
      const p = placeOnMaterial(doc), r = region(job), what = job.scrap ? { de: 'Der Schnitt liegt nicht ganz auf dem Reststück.', en: 'The cut is not entirely on the leftover piece.' } : within(plan.bounds, { x: 0, y: 0, ...job.media }) ? { de: 'Die Passkreuze liegen neben der Matte.', en: 'The alignment crosses are off the mat.' } : { de: 'Die Passkreuze liegen neben dem Material.', en: 'The alignment crosses are off the material.' };
      const need = p && !p.commands ? shape ? { de: ' Es passt auch gedreht nicht auf die Form des Stücks.', en: ' It does not fit the shape of the piece, not even turned.' } : { de: ` Das Motiv braucht ${dc(p.need.w)} × ${dc(p.need.h)} cm${job.colorMarks ? ' mit Passkreuzen' : ''}, da sind nur ${dc(r.w)} × ${dc(r.h)} cm.`, en: ` The design needs ${cm(p.need.w)} × ${cm(p.need.h)} cm${job.colorMarks ? ' with its crosses' : ''}, there are only ${cm(r.w)} × ${cm(r.h)} cm.` } : { de: '', en: '' };
      const less = p && !p.commands ? shrinkOntoMaterial(doc, p.need) : null;
      out.push({ id: 'place', level: 'error', text: { de: what.de + need.de, en: what.en + need.en }, fix: p?.commands ? { label: job.scrap ? { de: 'Motiv hineinsetzen', en: 'Place the design on it' } : { de: 'Motiv verschieben', en: 'Move the design' }, commands: p.commands } : less ? { label: { de: 'Passend verkleinern', en: 'Shrink to fit' }, commands: less } : undefined });
    }
  } else if (outside.length) {
    // Printed parts move along, otherwise the cut would no longer match them.
    const shown = new Set(doc.layers.filter((l) => l.visible || job.separate).map((l) => l.id)), ids = doc.objects.filter((o) => shown.has(o.layerId)).map((o) => o.id), all = boxOfPts(objs.flatMap((o) => objectContours(o).map((c) => flatten(c, 0.05))))!;
    const room = region(job), fits = all.w <= room.w && all.h <= room.h, drawn = !fits && plan.steps.every((s) => s.kind === 'pen'), less = drawn ? shrinkOntoMaterial(doc, { w: all.w, h: all.h }) : null;
    out.push({
      id: 'outside', level: 'error', objects: outside.map((o) => o.id),
      text: later('check.outside', { n: outside.length }),
      fix: fits ? { label: { de: 'Auf das Material schieben', en: 'Move onto material' }, commands: [{ type: 'align', ids, edge: 'inside', to: 'media' }] } : less ? { label: { de: 'Passend verkleinern', en: 'Shrink to fit' }, commands: less } : !hasPrint(doc) ? { label: { de: 'Auf mehrere Bögen teilen', en: 'Split over several sheets' }, commands: [], open: 'split' } : undefined,
    });
  }
  const usual = machine.mats[0];
  if (!canUse(job.mat, machine)) {
    out.push({
      id: 'mat-model', level: 'error', text: { de: `Die Matte ${matLabel(job.mat, matUnit === 'cm', false)} passt nicht in die ${machine.name}.`, en: `The ${matLabel(job.mat, matUnit === 'cm')} mat does not fit the ${machine.name}.` },
      fix: { label: { de: `Matte ${matLabel(usual, matUnit === 'cm', false)} verwenden`, en: `Use the ${matLabel(usual, matUnit === 'cm')} mat` }, commands: [{ type: 'job', patch: { mat: usual, media: fitSheet(job.media, usual, machine) } }] },
    });
  }
  const m = sheetLimit(job.mat, machine), most = sheetMost(job.mat, machine), far = reach(job.mat, machine), mm = (v: number) => Math.round(v * 10) / 10;
  if (job.media.w > most.w + 0.01 || job.media.h > most.h + 0.01) {
    out.push({
      id: 'media', level: 'error', text: { de: `Das Material ist ${job.mat === 'none' ? 'größer als die Maschinenbreite' : 'zu groß für die Matte'} (höchstens ${mm(most.w)} × ${mm(most.h)} mm).`, en: `The material is ${job.mat === 'none' ? 'larger than the machine width' : 'too large for the mat'} (at most ${mm(most.w)} × ${mm(most.h)} mm).` },
      fix: { label: { de: 'Größe anpassen', en: 'Adjust size' }, commands: [{ type: 'job', patch: { media: fitSheet(job.media, job.mat, machine) } }] },
    });
  }
  // Printing leaves the marks where they are, so they have to be on the mat as well, or the sensor looks for them in the air.
  const extra = job.mat === 'none' ? { w: 0, h: 0 } : { w: job.media.w - m.w, h: job.media.h - m.h }, past = Math.max(extra.w, extra.h);
  if (plan.regmarks && !out.length && past > job.regInset) {
    const regInset = Math.ceil(past) + 1;
    out.push({
      id: 'reg-mat', level: 'error', text: { de: 'Das Blatt ragt über die Matte, und eine Passermarke läge daneben. Rücke die Marken nach innen und drucke das Blatt danach neu.', en: 'The sheet sticks out past the mat, and a registration mark would be off it. Move the marks inwards, then print the sheet again.' },
      fix: { label: { de: 'Marken nach innen rücken', en: 'Move the marks inwards' }, commands: [{ type: 'job', patch: { regInset } }] },
    });
  }
  // The correction may push a cut at the very edge out of the reach of the machine, and some take wider sheets than they can cut.
  const at = plan.regmarks ? null : shiftPlan(plan, offset).bounds;
  if (at && !out.length && !within(at, { x: 0, y: 0, ...far }, 0.05)) {
    const need = (lo: number, len: number, max: number) => (lo < 0 ? -lo : lo + len > max ? max - lo - len : 0), dx = need(at.x, at.w, far.w), dy = need(at.y, at.h, far.h);
    const pen = plan.steps.every((x) => x.kind === 'pen');
    out.push({
      id: 'reach', level: 'error', text: offset.x || offset.y ? { de: 'Mit der Positionskorrektur liegt der Schnitt zu nah am Rand, der Plotter kommt dort nicht hin.', en: 'With the position correction the cut is too close to the edge for the cutter to reach.' } : at.y + at.h > far.h + 0.05 || (at.x + at.w > far.w + 0.05 && job.mat !== 'none' && far.w === MATS[job.mat].w) ? (pen ? { de: 'Die Zeichnung reicht über die Matte hinaus. Dort hat der Stift keine Unterlage.', en: 'The drawing reaches past the mat, where the pen has nothing under it.' } : { de: 'Der Schnitt reicht über die Matte hinaus. Dort hat das Messer keine Unterlage.', en: 'The cut reaches past the mat, where the blade has nothing under it.' }) : { de: `Der Schnitt liegt zu nah am Rand. Die ${machine.name} schneidet höchstens ${mm(far.w).toString().replace('.', ',')} mm breit.`, en: `The cut is too close to the edge. The ${machine.name} cuts up to ${mm(far.w)} mm wide.` },
      fix: at.w <= far.w && at.h <= far.h ? { label: { de: 'Motiv verschieben', en: 'Move the design' }, commands: [{ type: 'transform', ids: doc.objects.map((o) => o.id), matrix: translate(job.mirror ? -dx : dx, dy) }] } : undefined,
    });
  }
  if (!job.scrap && extra.w > 0.05 && !out.some((i) => i.id === 'media')) out.push({ id: 'overhang', level: 'warning', text: { de: `Das Material ragt rechts ${mm(extra.w).toString().replace('.', ',')} mm über das Raster der Matte. Dieser Streifen bleibt frei, das Motiv muss auf der Matte liegen. Prüfe, ob das Material frei an den Andruckrollen vorbeikommt, oder lege es hochkant auf.`, en: `The material sticks out ${mm(extra.w)} mm past the grid of the mat on the right. This strip stays empty, the design has to lie on the mat. Check that the material clears the pinch rollers, or lay it down upright.` } });
  const blade = plan.steps.some((s) => s.kind === 'blade');
  if (blade && mat.mirrored && !job.mirror && !objs.every((o) => o.stones)) {
    out.push({ id: 'mirror', level: 'error', text: { de: 'Dieses Material muss gespiegelt geschnitten werden, sonst ist das Motiv am Ende verkehrt herum.', en: 'This material has to be cut mirrored, otherwise the design ends up reversed.' }, fix: { label: { de: 'Spiegeln einschalten', en: 'Turn on mirroring' }, commands: [{ type: 'job', patch: { mirror: true } }] } });
  } else if (!mat.mirrored && job.mirror && mat.group !== 'custom') {
    out.push({ id: 'mirror-off', level: 'warning', text: { de: 'Spiegeln ist an, für dieses Material aber unüblich.', en: 'Mirroring is on, which is unusual for this material.' }, fix: { label: { de: 'Spiegeln ausschalten', en: 'Turn off mirroring' }, commands: [{ type: 'job', patch: { mirror: false } }] } });
  }
  if (blade && mat.needsMat && job.mat === 'none') out.push({ id: 'mat', level: 'warning', text: { de: 'Dieses Material braucht eine Schneidematte, ohne sie schneidet das Messer in den Plotter.', en: 'This material needs a cutting mat. Without it the blade cuts into the cutter itself.' }, fix: { label: { de: `Matte ${MATS[usual].name} verwenden`, en: `Use the ${MATS[usual].name} mat` }, commands: [{ type: 'job', patch: { mat: usual } }] } });

  // Film for pressing is blank. The cutter would search in vain for marks that are printed on other sheets.
  if (blade && plan.regmarks && mat.group === 'htv' && mat.id !== 'sublimation') out.push({ id: 'marks-film', level: 'warning', text: { de: 'Passermarken sind an, aber auf dieser Folie ist nichts gedruckt. Der Plotter würde sie vergeblich suchen.', en: 'Registration marks are on, but nothing is printed on this film. The cutter would search for them in vain.' }, fix: { label: { de: 'Passermarken ausschalten', en: 'Turn off the marks' }, commands: [{ type: 'job', patch: { regmarks: false } }] } });

  if (plan.regmarks) {
    if (Math.min(job.media.w, job.media.h) > 297 || Math.max(job.media.w, job.media.h) > 420) out.push({ id: 'reg-paper', level: 'warning', text: { de: 'Das Blatt ist größer als A3. Ein normaler Drucker verkleinert es, und die Passermarken liegen dann falsch.', en: 'The sheet is larger than A3. A normal printer shrinks it, which puts the registration marks in the wrong place.' }, fix: { label: { de: 'Blattgröße A4 verwenden', en: 'Use an A4 sheet' }, commands: [{ type: 'job', patch: { media: { w: 210, h: 297 } } }] } });
    const i = job.regInset, a = REG.arm + 1, W = job.media.w, H = job.media.h;
    if (plan.regmarks.w < 60 || plan.regmarks.h < 60) out.push({ id: 'reg-size', level: 'error', text: { de: 'Das Blatt ist für Passermarken zu klein.', en: 'The sheet is too small for registration marks.' } });
    const zones = [[i, i], [W - i - a, i], [i, H - i - a]];
    const lines = (o: DesignObject) => objectContours(o).map((q) => flatten(q, 0.05)), shapes = objs.map((o) => ({ o, l: lines(o), closed: objectContours(o).every((q) => q.closed) }));
    // Only the shape itself counts: a large box may leave the corners free although its rectangle does not.
    const onMark = (l: Pt[][], closed: boolean) => {
      const c = boxOfPts(l), b = c && (job.mirror ? { ...c, x: W - c.x - c.w } : c), near = b ? zones.filter(([x, y]) => b.x < x + a && b.x + b.w > x && b.y < y + a && b.y + b.h > y) : [];
      return near.length > 0 && inZones(job.mirror ? l.map((q) => q.map(([x, y]): Pt => [W - x, y])) : l, closed, near, a);
    };
    const past = (l: Pt[][]) => { const b = boxOfPts(l); return !!b && (b.x < i || b.y < i || b.x + b.w > W - i || b.y + b.h > H - i); };
    const over = shapes.filter((x) => past(x.l)), hit = over.length ? [] : shapes.filter((x) => onMark(x.l, x.closed));
    if (over.length || hit.length) {
      // As large as it can stay and as close to where it is as possible. Printed parts come along.
      const all = boxOfPts(shapes.flatMap((x) => x.l))!, free = { w: W - 2 * i - 1, h: H - 2 * i - 1 }, most = Math.min(1, free.w / all.w, free.h / all.h), seen = new Set(doc.layers.filter((l) => l.visible).map((l) => l.id));
      let fix: Issue['fix'];
      for (let k = most; !fix && k > most * 0.7; k -= 0.02) {
        const w = all.w * k, h = all.h * k, stay = (at: number, len: number, room: number) => Math.min(i + 0.5 + room - len, Math.max(i + 0.5, at));
        for (const [x, y] of [[stay(all.x + (all.w - w) / 2, w, free.w), stay(all.y + (all.h - h) / 2, h, free.h)], [(W - w) / 2, (H - h) / 2]]) {
          const m: Matrix = [k, 0, 0, k, x - all.x * k, y - all.y * k];
          if (shapes.some((q) => onMark(q.l.map((r) => r.map(([u, v]) => applyPt(m, u, v))), q.closed))) continue;
          fix = { label: k < 1 ? { de: 'Passend verkleinern', en: 'Shrink to fit' } : { de: 'Motiv verschieben', en: 'Move the design' }, commands: [{ type: 'transform', ids: doc.objects.filter((o) => seen.has(o.layerId)).map((o) => o.id), matrix: m }] };
          break;
        }
      }
      out.push({ id: 'reg-zone', level: 'error', objects: (over.length ? over : hit).map((x) => x.o.id), fix, text: over.length ? { de: 'Der Schnitt reicht zu nah an den Rand. Mit Passermarken muss er zwischen den Marken liegen.', en: 'The cut comes too close to the edge. With registration marks it has to lie between the marks.' }
        : { de: 'Objekte liegen im Bereich der Passermarken. Der Sensor würde sie falsch lesen.', en: 'Objects overlap the registration mark area. The sensor would misread the marks.' } });
    }
  }

  // Unwelded overlaps would cut right through the neighbour.
  const drawn = new Set([...active.values()].filter((l) => isPen(doc, l, custom)).map((l) => l.id)), cut = objs.filter((o) => active.get(o.layerId)!.action === 'cut' && !drawn.has(o.layerId));
  const set = cut.filter((o) => o.stones), plain = cut.filter((o) => !o.stones);
  const geo = plain.slice(0, 150).map((o) => { const cs = objectContours(o); return { o, cs, b: boxOfContours(cs)!, closed: cs.some((c) => c.closed) }; }).filter((g) => g.closed);
  const over = new Set<string>(), dup = new Set<string>();
  for (let i = 0; i < geo.length; i++) for (let j = i + 1; j < geo.length; j++) {
    const p = geo[i], q = geo[j];
    if (p.o.layerId !== q.o.layerId || p.b.x > q.b.x + q.b.w || q.b.x > p.b.x + p.b.w || p.b.y > q.b.y + q.b.h || q.b.y > p.b.y + p.b.h) continue;
    const inter = ringsArea(booleanRings('intersect', p.cs, [q.cs]));
    if (inter < 0.05) continue;
    const ap = ringsArea(booleanRings('union', p.cs, [])), aq = ringsArea(booleanRings('union', q.cs, []));
    if (inter > 0.995 * Math.max(ap, aq)) dup.add(q.o.id);
    // Fully contained shapes are holes or inner details and cut cleanly.
    else if (inter < 0.995 * Math.min(ap, aq)) { over.add(p.o.id); over.add(q.o.id); }
  }
  if (dup.size) out.push({ id: 'duplicate', level: 'warning', objects: [...dup], text: { de: `${dup.size} Objekt(e) liegen doppelt übereinander und würden zweimal geschnitten.`, en: `${dup.size} object(s) are exact duplicates and would be cut twice.` }, fix: { label: { de: 'Doppelte löschen', en: 'Delete duplicates' }, commands: [{ type: 'delete', ids: [...dup] }] } });
  if (over.size) out.push({ id: 'overlap', level: 'warning', objects: [...over], text: { de: 'Objekte überschneiden sich. Das Messer schneidet dort quer durch das Nachbarmotiv.', en: 'Objects overlap. The blade will cut straight through the neighbouring shape.' }, fix: { label: { de: 'Verschmelzen', en: 'Weld' }, // One weld per layer, so that nothing changes colour.
    commands: [...active.keys()].map((id) => cut.filter((o) => o.layerId === id && over.has(o.id)).map((o) => o.id)).filter((ids) => ids.length).map((ids): Command => ({ type: 'boolean', op: 'union', ids })) } });

  // A template is nothing but holes. It is made on its own, whatever else belongs to the design.
  const film = { label: { de: 'Schablone vorbereiten', en: 'Get the template ready' }, commands: [{ type: 'template' } as Command] };
  if (objs.some((o) => o.stones && drawn.has(o.layerId))) out.push({ id: 'stones-pen', level: 'warning', text: { de: 'Der Stift zeichnet die Löcher für die Steine nur auf. PlotStudio kann alles für die Schablone einstellen: Schablonenfolie, und geschnitten werden nur die Löcher.', en: 'The pen only draws the holes for the stones. PlotStudio can set everything up for the template: template film, and only the holes get cut.' }, fix: film });
  else if (set.length && job.materialId !== STONE_FILM && (mat.mirrored || mat.group === 'vinyl')) out.push({ id: 'stones-film', level: 'info', text: { de: 'Die Löcher für die Steine schneidest du in Schablonenfolie für Strass, nicht in das Material für das Shirt. Zum Ausprobieren geht auch Karton.', en: 'The holes for the stones are cut into rhinestone template film, not into the material for the shirt. Card will do to try it out.' }, fix: film });
  else if (set.length && plain.length && job.materialId === STONE_FILM) out.push({ id: 'stones-only', level: 'warning', text: { de: 'Außer den Löchern werden noch andere Linien in die Schablonenfolie geschnitten.', en: 'Other lines will be cut into the template film along with the holes.' }, fix: { ...film, label: { de: 'Nur die Löcher schneiden', en: 'Cut only the holes' } } });

  const tiny = geo.filter((g) => closedRings(g.cs, 0.05).some((r, _, all) => {
    const b = boxOfPts([r])!;
    return Math.max(b.w, b.h) < 1.2 && !(all.length > 1 && all.some((q) => q !== r && Math.abs(polyArea(q)) < Math.abs(polyArea(r)) && insideRings(q[0][0], q[0][1], [r])));
  }));
  if (tiny.length) out.push({ id: 'tiny', level: 'warning', objects: tiny.map((g) => g.o.id), text: { de: 'Einige Teile sind kleiner als 1,2 mm. Sie lösen sich beim Entgittern leicht mit ab.', en: 'Some parts are smaller than 1.2 mm and tend to lift off while weeding.' } });

  const written = objs.filter((o) => o.type === 'text' && !o.stones && onlyLines(o) && !drawn.has(o.layerId));
  if (written.length) out.push({ id: 'pen-text', level: 'warning', objects: written.map((o) => o.id), text: { de: 'Diese Schrift ist zum Schreiben mit dem Stift gedacht. Das Messer würde nur feine Schlitze ins Material ritzen.', en: 'This writing is meant for a pen. The blade would only slit fine lines into the material.' }, fix: { label: { de: 'Mit dem Stift zeichnen', en: 'Draw it with the pen' }, commands: [{ type: 'draw', ids: written.map((o) => o.id) }] } });
  // The lines of a puzzle run from edge to edge, so this hint would only confuse.
  const open = plain.filter((o) => !(o.layerId === 'inner' && doc.layers.some((l) => l.id === 'rim')) && !written.includes(o) && o.contours.some((c) => !c.closed && polyLength(flatten(c)) > 2));
  if (open.length) out.push({ id: 'open', level: 'info', objects: open.map((o) => o.id), text: { de: 'Offene Linien werden geschnitten, lösen aber kein Teil heraus.', en: 'Open lines will be cut but do not release a piece.' } });

  for (const l of active.values()) {
    const s = layerSettings(doc, l, custom);
    if (s.force > 33 || s.force < 1 || s.speed < 1 || s.speed > machine.maxSpeed || (s.depth !== null && (s.depth < 0 || s.depth > 10))) out.push({ id: `range-${l.id}`, level: 'error', text: { de: `Ebene „${l.name}“: Kraft 1–33, Tempo 1–${machine.maxSpeed} und Tiefe 0–10 sind erlaubt.`, en: `Layer “${l.name}”: force must be 1–33, speed 1–${machine.maxSpeed} and depth 0–10.` } });
  }
  const pen = plan.steps.find((s) => s.kind === 'pen'), knife = plan.steps.find((s) => s.kind === 'blade'), sits = (n: 1 | 2) => (n === 1 ? tool : tools[1] ?? null);
  // In holders of their own, pen and blade can both be in place from the start.
  const penAt = pen && holderOf(pen.settings, machine), swap = !!pen && !!knife && holderOf(knife.settings, machine) === penAt;
  if (knife && !swap && sits(holderOf(knife.settings, machine)) === 'pen') {
    out.push({ id: 'holder-pen', level: 'warning', text: { de: 'Im Halter für das Messer steckt ein Stift. Setz das Messer ein. Hast du den Stift selbst angegeben, stell den Halter oben wieder auf „Automatisch“.', en: 'There is a pen in the holder for the blade. Insert the blade. If you have set the pen yourself, set the holder at the top back to “Automatic”.' } });
  }
  if (knife && !swap && sits(holderOf(knife.settings, machine)) === 'empty') {
    const side = machine.holders === 1 ? { de: '', en: '' } : holderOf(knife.settings, machine) === 2 ? { de: 'rechts ', en: 'right ' } : { de: 'links ', en: 'left ' };
    out.push({ id: 'holder-empty', level: 'warning', text: { de: `Der Plotter meldet, dass kein Messer eingesetzt ist. Setz es ${side.de}bis zum Anschlag ein und verriegle es.`, en: `The cutter reports that no blade is inserted. Push it all the way into the ${side.en}holder and lock it.` } });
  }
  if (blade && tool === 'ratchet') out.push({ id: 'ratchet', level: 'info', text: { de: 'Ratschenmesser erkannt: Stell die Tiefe am Messer selbst ein, der Regler für die Messertiefe wirkt hier nicht.', en: 'Ratchet blade detected: set the depth on the blade itself, the blade depth slider has no effect.' } });
  const colours = runLayers(doc).filter((l) => l.action === 'cut');
  if (!job.separate && !job.regmarks && new Set(colours.map((l) => l.color.toLowerCase())).size > 1) out.push({ id: 'colors', level: 'info', text: { de: `Das Motiv hat ${colours.length} Farben, sie würden alle aus demselben Material geschnitten. Sollen es verschiedene werden, schneide Ebene für Ebene.`, en: `The design has ${colours.length} colours, which would all be cut from the same material. For different materials, cut one layer at a time.` }, fix: { label: { de: 'Ebene für Ebene', en: 'One layer at a time' }, commands: [{ type: 'job', patch: { separate: true, colorMarks: true } }] } });
  if (penAt && sits(penAt) !== 'pen') {
    const holder = machine.holders === 1 ? { de: 'in den Halter, wo sonst das Messer sitzt,', en: 'into the holder, where the blade usually sits,' } : penAt === 1 ? { de: 'in den linken Halter, wo sonst das Messer sitzt,', en: 'into the left holder, where the blade usually sits,' } : { de: 'in den rechten Halter', en: 'into the right holder' };
    out.push({ id: 'pen', level: swap || (sits(penAt) && sits(penAt) !== 'empty') ? 'warning' : 'info', text: { de: `Setz den Stift ${holder.de} und verriegle ihn. Dünne Stifte brauchen dafür einen Stiftadapter.`, en: `Put the pen ${holder.en} and lock it. Thin pens need a pen adapter for this.` } });
  }
  if (swap) out.push({ id: 'toolchange', level: 'info', text: { de: 'Erst wird gezeichnet, dann geschnitten. Dazwischen hält PlotStudio an, damit du den Stift gegen das Messer tauschen kannst. Das Material bleibt dabei eingelegt.', en: 'Drawing comes first, then cutting. PlotStudio pauses in between so you can swap the pen for the blade. Leave the material loaded.' } });
  const pens = runLayers(doc).filter((l) => l.action === 'pen');
  if (!job.separate && new Set(pens.map((l) => l.color.toLowerCase())).size > 1) out.push({ id: 'pens', level: 'info', text: { de: `Es gibt ${pens.length} Ebenen zum Zeichnen in verschiedenen Farben. Sie werden alle mit demselben Stift gezeichnet. Willst du den Stift wechseln, zeichne Ebene für Ebene.`, en: `There are ${pens.length} layers to draw in different colours. They are all drawn with the same pen. To change pens, draw one layer at a time.` }, fix: { label: { de: 'Ebene für Ebene', en: 'One layer at a time' }, commands: [{ type: 'job', patch: { separate: true } }] } });
  if (job.mat === SMALL_MAT && machine.width > 300) out.push({ id: 'small-mat', level: 'info', text: { de: 'Kleine Matte: Setz die rechte Andruckrolle so um, dass beide Rollen die Matte greifen, und mach zuerst einen Testschnitt.', en: 'Small mat: move the right pinch roller so that both rollers grip the mat, and make a test cut first.' } });
  if (job.mat === 'none' && job.media.w < machine.width - 60) out.push({ id: 'narrow', level: 'info', text: { de: 'Schmales Material ohne Matte: Prüfe, ob beide Andruckrollen das Material greifen.', en: 'Narrow material without a mat: make sure both pinch rollers grip it.' } });
  return out.sort((a, b) => 'ewi'.indexOf(a.level[0]) - 'ewi'.indexOf(b.level[0]));
}
