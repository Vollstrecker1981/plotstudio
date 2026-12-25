// pdf.js expects a browser. Nothing is painted here, so empty stand-ins are enough.
const g = globalThis as Record<string, unknown>;
g.DOMMatrix ??= class {};
g.Path2D ??= class {};
// Newer versions of Node have it, and pdf.js then rounds letter shapes so much that it shows on large text.
delete g.Float16Array;
export {};
