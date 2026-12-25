import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { t } from './api';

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

export function Num({ label, value, onChange, unit = 'mm', min = -Infinity, max = Infinity, step = 1, digits = 1, disabled }: { label: string; value: number; onChange: (v: number) => void; unit?: string; min?: number; max?: number; step?: number; digits?: number; disabled?: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (v: number) => { if (Number.isFinite(v)) { const c = Math.max(min, Math.min(max, v)); if (Math.abs(c - value) > 1e-6) onChange(c); } };
  // Leaving the field is the only place that applies the draft, otherwise Enter would do it twice.
  const drop = useRef(false), done = () => { if (draft !== null) { if (!drop.current) commit(evalNumber(draft)); setDraft(null); } drop.current = false; };
  return (
    <label className="num">
      <span>{label}</span>
      <span className="num-box">
        <input disabled={disabled} inputMode="decimal" value={draft ?? fmt(value, digits)} onChange={(e) => setDraft(e.target.value)} onFocus={(e) => e.target.select()} onBlur={done}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') { drop.current = true; e.currentTarget.blur(); }
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); setDraft(null); commit((draft !== null ? evalNumber(draft) : value) + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1)); }
          }} />
        {unit && <i>{unit}</i>}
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

export function Toggle({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: ReactNode }) {
  return (
    <label className="toggle">
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span><b>{label}</b>{hint && <small>{hint}</small>}</span>
    </label>
  );
}

export function IconBtn({ label, keys, onClick, children, active, disabled }: { label: string; keys?: string; onClick: () => void; children: ReactNode; active?: boolean; disabled?: boolean }) {
  return <button type="button" className={`icon-btn${active ? ' on' : ''}`} aria-label={label} aria-pressed={active} title={keys ? `${label} (${keys})` : label} onClick={onClick} disabled={disabled}>{children}</button>;
}

export function Menu({ button, children, label, align = 'left' }: { button: ReactNode; children: ReactNode; label: string; align?: 'left' | 'right' | 'side' }) {
  const [open, setOpen] = useState(false), ref = useRef<HTMLDivElement>(null), btn = useRef<HTMLButtonElement>(null);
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
      {open && <div className={`menu-pop ${align}`} role="menu" onClick={(e) => { if ((e.target as Element).closest('button')) { btn.current?.focus({ preventScroll: true }); setOpen(false); } }}>{children}</div>}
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

export function Dialog({ title, onClose, children, actions, tone }: { title: string; onClose?: () => void; children: ReactNode; actions: ReactNode; tone?: 'cut' | 'wide' }) {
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
