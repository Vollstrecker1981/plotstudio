import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as Keys, type ReactNode } from 'react';
import { typedUnit, UNITS } from '../core/units';
import { lang, len, say, t, toast, unit as chosen } from './api';

const fmt = (n: number, d: number) => (Math.round(n * 10 ** d) / 10 ** d).toString().replace('.', t(',', '.'));

/** Accepts simple arithmetic such as "120/2" and decimal commas. */
export function evalNumber(s: string): number {
  const x = s.replace(/,/g, '.').replace(/mm|°|\s/g, '');
  if (!/^-?[\d.]+([+\-*/][\d.]+)*$/.test(x)) return NaN;
  const p = x.match(/^-?[\d.]+|[+\-*/]|[\d.]+/g)!;
  const flat: (number | string)[] = [Number(p[0])];
  for (let i = 1; i < p.length; i += 2) {
    const v = Number(p[i + 1]), last = flat[flat.length - 1] as number;
    if (p[i] === '*') flat[flat.length - 1] = last * v;
    else if (p[i] === '/') flat[flat.length - 1] = last / v;
    else flat.push(p[i] === '-' ? -v : v);
  }
  return (flat as number[]).reduce((a, b) => a + b, 0);
}

/** A number field. Lengths come and go in millimetres and are shown in the person's unit. */
export function Num({ label, value, onChange, unit = 'mm', min = -Infinity, max = Infinity, step = 1, digits = 1, disabled }: { label: string; value: number; onChange: (v: number) => void; unit?: string; min?: number; max?: number; step?: number; digits?: number; disabled?: boolean }) {
  const [draft, setDraft] = useState<string | null>(null), u = chosen(), length = unit === 'mm', { mm, digits: more } = UNITS[length ? u : 'mm'];
  const read = (s: string) => { const [n, by] = length ? typedUnit(s, u) : [s, 1]; return evalNumber(n) * by; };
  const commit = (v: number) => { if (Number.isFinite(v)) { const c = Math.max(min, Math.min(max, v)); if (Math.abs(c - value) > 1e-6) onChange(c); } };
  // A number that jumps to another one without a word looks like a bug.
  const limit = (v: number) => { const c = v < min - 1e-6 ? min : v > max + 1e-6 ? max : null; if (c === null) return; const x = `${fmt(c / mm, digits + more)}${unit === '°' ? '' : ' '}${length ? UNITS[u][lang()] : unit}`.trim(); toast(c === min ? t(`Kleinster Wert: ${x}`, `Smallest value: ${x}`) : t(`Größter Wert: ${x}`, `Largest value: ${x}`)); };
  // Leaving the field is the only place that applies the draft, otherwise Enter would do it twice.
  const drop = useRef(false), done = () => { if (draft !== null) { if (!drop.current) { const v = read(draft); limit(v); commit(v); } setDraft(null); } drop.current = false; };
  return (
    <label className="num">
      <span>{label}</span>
      <span className="num-box">
        <input disabled={disabled} inputMode="decimal" value={draft ?? fmt(value / mm, digits + more)} onChange={(e) => setDraft(e.target.value)} onFocus={(e) => e.target.select()} onBlur={done}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') { drop.current = true; e.currentTarget.blur(); }
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); setDraft(null); commit((draft !== null ? read(draft) : value) + (e.key === 'ArrowUp' ? 1 : -1) * step * (length && u === 'in' ? 1.27 : 1) * (e.shiftKey ? 10 : 1)); }
          }} />
        {unit && <i>{length ? UNITS[u][lang()] : unit}</i>}
      </span>
    </label>
  );
}

/** Commits when released so that dragging leaves one undo step, not fifty. */
export function Slider({ label, value, min, max, onChange, hint, unit = '' }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void; hint?: string; unit?: string }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const commit = () => { if (v !== value) onChange(v); };
  return (
    <label className="slider" title={hint}>
      <span>{label}<b>{v}{unit}</b></span>
      <input type="range" min={min} max={max} value={v} onChange={(e) => setV(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
    </label>
  );
}

/** The common lengths of a number field to slide through, with 0 in the middle. The field next to it takes the rest. */
export function Reach({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const step = chosen() === 'in' ? 0.635 : 0.5, n = 20;
  return <input className="reach" type="range" aria-label={label} aria-valuetext={len(value)} min={-n} max={n} value={Math.round(value / step)} onChange={(e) => onChange(Number(e.target.value) * step)} />;
}

export function Toggle({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: ReactNode }) {
  return (
    <label className="toggle">
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span><b>{label}</b>{hint && <small>{hint}</small>}</span>
    </label>
  );
}

export function Swatches({ list, value, label, onPick, free }: { list: { hex: string; de: string; en: string }[]; value: string; label: string; onPick: (hex: string) => void; free?: boolean }) {
  const at = list.findIndex((c) => c.hex === value.toLowerCase()), own = !!value && at < 0;
  // One stop for the Tab key, arrows go on from there. A focus ring on another colour would look like a second choice.
  const keys = (e: Keys<HTMLDivElement>) => {
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key], l = [...e.currentTarget.querySelectorAll<HTMLElement>('[role=radio]')], i = l.indexOf(e.target as HTMLElement);
    if (!d || i < 0) return;
    e.preventDefault(); const n = (i + d + l.length) % l.length; l[n].focus(); onPick(list[n].hex);
  };
  return (
    <div className="swatches" role="radiogroup" aria-label={label} onKeyDown={keys}>
      {list.map((c, i) => <button type="button" key={c.hex} role="radio" tabIndex={i === Math.max(0, at) ? 0 : -1} aria-checked={c.hex === value.toLowerCase()} title={say(c)} aria-label={say(c)} style={{ background: c.hex }} onClick={() => onPick(c.hex)} />)}
      {free && <label className={own ? 'free on' : 'free'} title={t('Andere Farbe', 'Another colour')} style={own ? { background: value } : undefined}><input type="color" value={value || '#000000'} aria-label={t('Andere Farbe', 'Another colour')} onChange={(e) => onPick(e.target.value)} /></label>}
    </div>
  );
}

/** One topic of the settings */
export const Card = ({ title, children }: { title: string; children: ReactNode }) => <section className="card"><h3>{title}</h3>{children}</section>;

export function IconBtn({ label, keys, onClick, children, active, disabled }: { label: string; keys?: string; onClick: () => void; children: ReactNode; active?: boolean; disabled?: boolean }) {
  return <button type="button" className={`icon-btn${active ? ' on' : ''}`} aria-label={label} aria-pressed={active} title={keys ? `${label} (${keys})` : label} onClick={onClick} disabled={disabled}>{children}</button>;
}

export function Menu({ button, children, label, align = 'left' }: { button: ReactNode; children: ReactNode; label: string; align?: 'left' | 'right' | 'side' | 'at' }) {
  const [open, setOpen] = useState(false), ref = useRef<HTMLDivElement>(null), btn = useRef<HTMLButtonElement>(null);
  // Placed by the window, so that a scrolling row around the button does not cut the menu off.
  const place = () => { const r = btn.current!.getBoundingClientRect(); return { left: Math.max(8, Math.min(r.left, innerWidth - 270)), top: r.bottom + 6 }; };
  useEffect(() => {
    if (!open) return;
    const out = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => {
      const l = [...ref.current!.querySelectorAll<HTMLButtonElement>('.menu-pop button:not(:disabled)')], i = l.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === 'Escape') { setOpen(false); btn.current?.focus(); }
      else if (e.key === 'ArrowDown') l[(i + 1) % l.length]?.focus();
      else if (e.key === 'ArrowUp') l[(Math.max(i, 0) - 1 + l.length) % l.length]?.focus();
      else return;
      e.preventDefault(); e.stopImmediatePropagation();
    };
    addEventListener('pointerdown', out); addEventListener('keydown', key, true);
    return () => { removeEventListener('pointerdown', out); removeEventListener('keydown', key, true); };
  }, [open]);
  return (
    <div className="menu" ref={ref}>
      <button type="button" ref={btn} className="menu-btn" aria-haspopup="menu" aria-expanded={open} title={label} aria-label={label} onClick={() => setOpen(!open)}>{button}</button>
      {open && <div className={`menu-pop ${align}`} role="menu" style={align === 'at' ? place() : undefined} onClick={(e) => { if ((e.target as Element).closest('button')) { btn.current?.focus({ preventScroll: true }); setOpen(false); } }}>{children}</div>}
    </div>
  );
}

/** Menu at the pointer; stays inside the window and can be used with the arrow keys */
export function Popup({ x, y, label, onClose, children }: { x: number; y: number; label: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), [pos, setPos] = useState({ left: x, top: y });
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => { const r = ref.current!.getBoundingClientRect(); setPos({ left: Math.max(8, Math.min(x, innerWidth - r.width - 8)), top: Math.max(8, Math.min(y, innerHeight - r.height - 8)) }); ref.current!.focus({ preventScroll: true }); }, [x, y]);
  useEffect(() => {
    const out = (e: Event) => { if (!ref.current?.contains(e.target as Node)) close.current(); };
    const key = (e: KeyboardEvent) => {
      const l = [...ref.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')], i = l.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === 'Escape' || e.key === 'Tab') close.current();
      else if (e.key === 'ArrowDown') l[(i + 1) % l.length]?.focus();
      else if (e.key === 'ArrowUp') l[(Math.max(i, 0) - 1 + l.length) % l.length]?.focus();
      else if (!(i >= 0 && (e.key === 'Enter' || e.key === ' '))) { close.current(); return; }
      else return;
      e.preventDefault(); e.stopImmediatePropagation();
    };
    const gone = () => close.current();
    addEventListener('pointerdown', out, true); addEventListener('wheel', out, true); addEventListener('keydown', key, true); addEventListener('resize', gone);
    return () => { removeEventListener('pointerdown', out, true); removeEventListener('wheel', out, true); removeEventListener('keydown', key, true); removeEventListener('resize', gone); };
  }, []);
  return <div ref={ref} className="menu-pop at" role="menu" aria-label={label} tabIndex={-1} style={pos} onContextMenu={(e) => e.preventDefault()} onClick={(e) => { if ((e.target as Element).closest('button')) onClose(); }}>{children}</div>;
}

/** Text field for renaming in place; the desktop window has no prompt(). */
export function Rename({ value, label, onDone }: { value: string; label: string; onDone: (v: string | null) => void }) {
  const [v, setV] = useState(value), over = useRef(false);
  const end = (ok: boolean) => { if (over.current) return; over.current = true; onDone(ok && v.trim() && v.trim() !== value ? v.trim() : null); };
  return <input className="rename" autoFocus aria-label={label} value={v} maxLength={200} onFocus={(e) => e.target.select()} onChange={(e) => setV(e.target.value)} onBlur={() => end(true)} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); e.stopPropagation(); }} />;
}

export function Dialog({ title, onClose, children, actions, tone }: { title: string; onClose?: () => void; children: ReactNode; actions: ReactNode; tone?: 'cut' | 'wide' | 'settings' }) {
  const ref = useRef<HTMLDialogElement>(null);
  // Closing gives the focus back to where it was.
  useEffect(() => { const from = document.activeElement as HTMLElement | null; ref.current?.showModal(); return () => { if (from?.isConnected) from.focus({ preventScroll: true }); }; }, []);
  return (
    <dialog ref={ref} className={tone} onCancel={(e) => { e.preventDefault(); onClose?.(); }} aria-label={title}>
      <h2>{title}</h2>
      <div className="dialog-body">{children}</div>
      <footer>{actions}</footer>
    </dialog>
  );
}
