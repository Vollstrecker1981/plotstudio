import { useEffect, useRef, useState, type ReactNode } from 'react';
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
  const done = () => { if (draft !== null) { commit(evalNumber(draft)); setDraft(null); } };
  return (
    <label className="num">
      <span>{label}</span>
      <span className="num-box">
        <input disabled={disabled} inputMode="decimal" value={draft ?? fmt(value, digits)} onChange={(e) => setDraft(e.target.value)} onFocus={(e) => e.target.select()} onBlur={done}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { done(); e.currentTarget.blur(); }
            if (e.key === 'Escape') { setDraft(null); e.currentTarget.blur(); }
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
  const [open, setOpen] = useState(false), ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false); };
    addEventListener('pointerdown', out); addEventListener('keydown', out);
    return () => { removeEventListener('pointerdown', out); removeEventListener('keydown', out); };
  }, [open]);
  return (
    <div className="menu" ref={ref}>
      <button type="button" className="menu-btn" aria-haspopup="menu" aria-expanded={open} title={label} aria-label={label} onClick={() => setOpen(!open)}>{button}</button>
      {open && <div className={`menu-pop ${align}`} role="menu" onClick={(e) => { if ((e.target as Element).closest('button')) setOpen(false); }}>{children}</div>}
    </div>
  );
}

export function Dialog({ title, onClose, children, actions, tone }: { title: string; onClose?: () => void; children: ReactNode; actions: ReactNode; tone?: 'cut' }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className={tone} onCancel={(e) => { e.preventDefault(); onClose?.(); }} aria-label={title}>
      <h2>{title}</h2>
      <div className="dialog-body">{children}</div>
      <footer>{actions}</footer>
    </dialog>
  );
}
