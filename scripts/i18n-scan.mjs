#!/usr/bin/env node
// Inventaire i18n de PlotStudio : littéraux t(de, en), say({de, en}), messages « de / en » du
// moteur et structures { de, en } des données. Sert de base à la table française et au test de couverture.
// Le scan descend dans les interpolations ${…} des gabarits : les appels t(…) y vivent aussi.
// Usage : node scripts/i18n-scan.mjs [--json chemin.json] [--sample]
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(import.meta.dirname, '..');

/** Liste récursive des .ts/.tsx d'un dossier */
function files(dir) {
  const out = [];
  for (const e of readdirSync(dir)) {
    const p = join(dir, e).replaceAll('\\', '/'); // Windows sépare avec \
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (/\.(ts|tsx)$/.test(e) && !e.endsWith('.d.ts') && !p.includes('/src/core/i18n/')) out.push(p);
  }
  return out.sort();
}

/**
 * Lit un littéral de chaîne à partir de src[i] (quote = ' " `).
 * Renvoie { value, end, dynamic, quote, exprs }. Le texte des expressions ${…} d'un gabarit est
 * remplacé par ${…} dans `value` ; `exprs` donne leurs bornes absolues dans src, pour que le
 * scan continue à l'intérieur.
 */
function readString(src, i) {
  const q = src[i];
  let j = i + 1, value = '', dynamic = false;
  const exprs = [];
  while (j < src.length) {
    const c = src[j];
    if (c === '\\') {
      const e = src[j + 1] ?? '';
      value += e === 'n' ? '\n' : e === 't' ? '\t' : e === 'r' ? '\r' : e === 'u' ? String.fromCharCode(parseInt(src.slice(j + 2, j + 6), 16)) : e;
      j += e === 'u' ? 6 : 2; continue;
    }
    if (c === q) return { value, end: j + 1, dynamic, quote: q, exprs };
    if (q === '`' && c === '$' && src[j + 1] === '{') {
      dynamic = true; value += '${…}';
      const start = j + 2;
      let k = start, depth = 1;
      while (k < src.length && depth > 0) {
        const d = src[k];
        if (d === "'" || d === '"' || d === '`') { const s = readString(src, k); k = s.end; continue; }
        if (d === '{') depth++;
        else if (d === '}') { depth--; if (depth === 0) break; }
        k++;
      }
      exprs.push([start, k]);
      j = k + 1; continue;
    }
    value += c; j++;
  }
  return { value, end: j, dynamic, quote: q, exprs, unterminated: true };
}

const ID = (c) => /[A-Za-z0-9_$]/.test(c);

/** Une barre après un opérateur ouvre une expression régulière. Un guillemet qui s'y trouve n'ouvre pas de chaîne. */
function regexAt(src, i) {
  let k = i - 1;
  while (k >= 0 && /\s/.test(src[k])) k--;
  return k < 0 || '(,=:[!&|?;{'.includes(src[k]) || (src[k] === '>' && src[k - 1] === '=');
}
function regexEnd(src, i) {
  let inSet = false;
  for (let j = i + 1; j < src.length && src[j] !== '\n'; j++) {
    if (src[j] === '\\') j++;
    else if (src[j] === '[') inSet = true;
    else if (src[j] === ']') inSet = false;
    else if (src[j] === '/' && !inSet) return j + 1;
  }
  return i + 1;
}

/** Scan récursif d'un code source (ou de l'expression d'un gabarit). */
function scanCode(src, start, end, ctx, rel, lineAt) {
  let i = start;
  while (i < end) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') { const n = src.indexOf('\n', i); i = n < 0 || n > end ? end : n + 1; continue; }
    if (c === '/' && src[i + 1] === '*') { const n = src.indexOf('*/', i + 2); i = n < 0 ? end : n + 2; continue; }
    if (c === '/' && regexAt(src, i)) { i = regexEnd(src, i); continue; }
    if (c === "'" || c === '"' || c === '`') {
      const s = readString(src, i);
      if (!s.dynamic && s.value.includes(' / ')) ctx.bilingual.push({ file: rel, line: lineAt(i), raw: s.value });
      for (const [a, b] of s.exprs) scanCode(src, a, Math.min(b, end), ctx, rel, lineAt);
      i = s.end; continue;
    }
    if (ID(c)) {
      let j = i; while (j < end && ID(src[j])) j++;
      const word = src.slice(i, j), prev = i > 0 ? src[i - 1] : '', line = lineAt(i);
      const isCall = (word === 't' || word === 'say') && prev !== '.' && isOpen(src, j);
      if (isCall) {
        const open = src.indexOf('(', j);
        const args = readArgs(src, open);
        if (word === 't') {
          if (args.length >= 2 && args[0].kind === 'str' && args[1].kind === 'str' && !args[0].dynamic && !args[1].dynamic)
            ctx.t.push({ file: rel, line, de: args[0].value, en: args[1].value });
          else if (args.length >= 2 && args[0].kind === 'str' && args[1].kind === 'str')
            ctx.tTpl.push({ file: rel, line, de: args[0].value, en: args[1].value });
          else ctx.dynamic.push({ file: rel, line, call: 't', snippet: src.slice(open, Math.min(open + 160, end)).replace(/\s+/g, ' ') });
        } else {
          const obj = readObjectLiteral(src, open + 1);
          if (obj && typeof obj.de === 'string' && typeof obj.en === 'string') ctx.sayCalls.push({ file: rel, line, de: obj.de, en: obj.en });
          else if (args.length >= 2 && args[0].kind === 'str' && args[1].kind === 'str') ctx.sayCalls.push({ file: rel, line, de: args[0].value, en: args[1].value });
          else ctx.dynamic.push({ file: rel, line, call: 'say', snippet: src.slice(open, Math.min(open + 160, end)).replace(/\s+/g, ' ') });
        }
        i = j; continue;
      }
      if (word === 'de' && src[j] === ':') {
        const obj = readObjectLiteralBackward(src, i);
        if (obj && typeof obj.de === 'string' && typeof obj.en === 'string') ctx.langObjs.push({ file: rel, line, de: obj.de, en: obj.en });
      }
      i = j; continue;
    }
    i++;
  }
}

function isOpen(src, j) {
  while (j < src.length && /\s/.test(src[j])) j++;
  return src[j] === '(';
}
/** Lit les arguments d'un appel jusqu'à sa parenthèse fermante : chaque argument = littéral ou autre. */
function readArgs(src, open) {
  const args = [];
  let i = open + 1, cur = '', depth = 0;
  const flush = () => { const s = cur.trim(); if (s) args.push(parseArg(s)); cur = ''; };
  while (i < src.length) {
    const c = src[i];
    if (c === "'" || c === '"' || c === '`') {
      const s = readString(src, i);
      cur += src.slice(i, s.end);
      i = s.end; continue;
    }
    if ('([{'.includes(c)) depth++;
    if (')]}'.includes(c)) { if (depth === 0 && c === ')') { flush(); return args; } depth--; }
    if (c === ',' && depth === 0) { flush(); i++; continue; }
    cur += c; i++;
    if (cur.length > 6000) return args;
  }
  flush(); return args;
}
function parseArg(s) {
  if (/^(?:'[^']*'|"[^"]*"|`[^`]*`)$/.test(s) && !/\$\{/.test(s)) {
    return { kind: 'str', value: readString(s, 0).value, dynamic: false };
  }
  if (/^`[\s\S]*`$/.test(s)) return { kind: 'str', value: readString(s, 0).value, dynamic: true };
  return { kind: 'expr', value: s, dynamic: true };
}
/** Lit { de: '…', en: '…' } à partir de la position de « de » ou de l'accolade. */
function readObjectLiteral(src, pos) {
  const open = src.indexOf('{', pos);
  if (open < 0) return null;
  const body = src.slice(open + 1, Math.min(open + 2000, src.length));
  const mDe = /(?:^|[,{\s])de\s*:\s*(['"`])((?:\\.|(?!\1).)*)\1/.exec(body);
  const mEn = /(?:^|[,{\s])en\s*:\s*(['"`])((?:\\.|(?!\1).)*)\1/.exec(body);
  if (!mDe || !mEn) return null;
  return { de: mDe[2].replace(/\\(.)/g, '$1'), en: mEn[2].replace(/\\(.)/g, '$1') };
}
function readObjectLiteralBackward(src, pos) {
  let depth = 0, i = pos;
  while (i > 0 && i > pos - 800) {
    const c = src[i];
    if (c === '}') depth++;
    else if (c === '{') { if (depth === 0) return readObjectLiteral(src, i); depth--; }
    i--;
  }
  return null;
}

function scanFile(path) {
  const src = readFileSync(path, 'utf8');
  const rel = relative(ROOT, path).replaceAll('\\', '/');
  const lineAt = (pos) => src.slice(0, pos).split('\n').length;
  const ctx = { t: [], tTpl: [], sayCalls: [], dynamic: [], bilingual: [], langObjs: [] };
  scanCode(src, 0, src.length, ctx, rel, lineAt);
  return ctx;
}

const out = { t: [], tTpl: [], sayCalls: [], dynamic: [], bilingual: [], langObjs: [] };
for (const dir of ['src/app', 'src/core', 'src/engine', 'electron']) {
  for (const f of files(join(ROOT, dir))) {
    const r = scanFile(f);
    for (const k of Object.keys(out)) out[k].push(...r[k]);
  }
}
for (const k of ['t', 'tTpl', 'sayCalls', 'langObjs']) {
  const seen = new Set();
  out[k] = out[k].filter((x) => { const key = x.de + '\0' + x.en; if (seen.has(key)) return false; seen.add(key); return true; });
}
const uniq = (arr) => [...new Set(arr)];
const report = {
  counts: {
    t_calls: out.t.length, t_unique: uniq(out.t.map((x) => x.de + '\0' + x.en)).length, t_tpl: out.tTpl.length,
    say_calls: out.sayCalls.length, dynamic: out.dynamic.length,
    bilingual: uniq(out.bilingual.map((x) => x.raw)).length, langObjs: out.langObjs.length,
  },
  ...out,
};
const jsonArg = process.argv.indexOf('--json');
if (jsonArg > 0) writeFileSync(process.argv[jsonArg + 1], JSON.stringify(report, null, 1));
console.log(JSON.stringify(report.counts, null, 1));
if (process.argv.includes('--sample')) {
  console.log('--- dynamic (10) ---'); for (const d of out.dynamic.slice(0, 10)) console.log(d.file + ':' + d.line, d.call, d.snippet.slice(0, 140));
  console.log('--- bilingual avec plusieurs " / " (10) ---');
  const multi = uniq(out.bilingual.map((x) => x.raw)).filter((s) => s.split(' / ').length > 2);
  console.log(multi.length, 'messages'); for (const s of multi.slice(0, 10)) console.log(' ', s.slice(0, 160));
  console.log('--- langObjs (8) ---'); for (const o of out.langObjs.slice(0, 8)) console.log(o.file + ':' + o.line, o.de, '|', o.en);
}
