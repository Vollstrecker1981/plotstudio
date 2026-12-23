# Klinge

**A cutting studio for Silhouette plotters on Linux.** Design, check, cut, with an optional AI assistant working in the same document. The interface is available in German and English.

> **Version 0.1.** Cutting over USB and control by an AI assistant have worked on a real Cameo 4. Registration marks, pause, cancel and switching between pen and blade are only tested on the virtual Cameo so far. Start with a test cut on scrap material and stay with the machine.

- Text with every installed font (script letters are welded automatically), shapes, pen tool, node editing, booleans, offsets, true shape nesting
- Printed stickers and sublimation with registration marks, QR codes, recutting single parts, position correction, experimental Bluetooth
- Leftover pieces: find them in a photo of the mat or draw the scrap on the mat and Klinge places the design on it; multi-colour vinyl cut one colour at a time with matching alignment crosses
- SVG, DXF, PNG and JPG import, tracing by shape, outer edge or vinyl colour
- Material presets, weeding box, perforation, pen, multiple passes, registration marks
- A check before every cut with one-click repairs, a force and speed comparison cut, an animated tool path
- Built-in MCP server; the blade only moves after a person confirms in the window

```bash
npm ci
```
```bash
npm run build
```
```bash
npm start
```

USB access needs `packaging/70-klinge.rules` in `/etc/udev/rules.d/` (the `.deb` installs it). MCP: `claude mcp add --transport http klinge http://127.0.0.1:4747/mcp`.

License: GPL-3.0-or-later. Not affiliated with Silhouette America.
