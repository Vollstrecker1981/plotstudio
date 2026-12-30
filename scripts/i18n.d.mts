export interface Entry { msgid: string; msgid_plural?: string; msgstr: string[]; comments?: { extracted?: string; flag?: string; previous?: string; translator?: string } }
export interface Language { file: object; texts: Map<string, string[]>; plural: { count: number; rule: string; alone: boolean[] }; draft: boolean; missing: string[]; review: string[]; current: boolean }
export interface Catalog { source: Map<string, Entry>; langs: Record<string, Language> }
export function load(dir?: string): Catalog;
export function written(file: object): string;
export function compile(catalog: Catalog): string;
export function writeCatalog(): void;
