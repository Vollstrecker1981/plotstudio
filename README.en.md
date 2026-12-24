# PlotStudio

**A cutting studio for Silhouette plotters on Linux.** Design, check, cut, with an optional AI assistant working in the same document. The interface is available in German and English.

> **Version 0.7.** The program was called “Klinge” up to 0.1.6. Proven on a real Cameo 4: cutting over USB and Bluetooth, test cuts, several colours, leftover pieces, printed stickers with registration marks and control by an AI assistant. Pause, sublimation and switching between pen and blade are not confirmed there yet. Start with a test cut on scrap material and stay with the machine.

- Start page with previews, several projects in tabs, each with its own undo history and saved automatically
- Text with every installed font (script letters are welded automatically), shapes, pen tool, node editing, booleans, offsets, true shape nesting
- Folded boxes in any size: tuck box, box with lid, gable box, handbag box, pillow box, exploding box, polygon box, drawer box, round box, little house, pyramid, basket, card wallet, bow box, heart box and gift bag, laid out with cut and fold lines
- Labels and signs: type a list, pick from 94 motifs, among them labels for jars, bottles and plant pots, in colour or black and white, and get a sheet to print and cut, or fill a project of your own from a list. Stencil bridges for lettering at the flick of a switch
- Printed stickers and sublimation with registration marks, QR codes, recutting single parts, position correction, Bluetooth
- Leftover pieces: find them in a photo of the mat or draw the scrap on the mat and PlotStudio places the design on it; multi-colour vinyl cut one colour at a time with matching alignment crosses
- SVG, DXF, PNG and JPG import, tracing by shape, outer edge or vinyl colour
- Material presets, weeding box, perforation, pen, multiple passes, registration marks
- A check before every cut with one-click repairs, a force and speed comparison cut, an animated tool path
- Built-in MCP server; the blade only moves after a person confirms in the window

[**Download PlotStudio**](../../releases): an AppImage for every Linux system and a `.deb` for Debian, Ubuntu and Mint. Or build it yourself with Node.js 20 or newer:

```bash
npm ci
```
```bash
npm run build
```
```bash
npm start
```

The `.deb` sets up USB access. With the AppImage run this once, then replug the cable:

```bash
echo 'SUBSYSTEM=="usb", ATTR{idVendor}=="0b4d|3844", TAG+="uaccess", MODE="0660", GROUP="lp"' | sudo tee /etc/udev/rules.d/70-plotstudio.rules && sudo udevadm control --reload && sudo udevadm trigger
```

## Cutters

Proven on a real **Cameo 4**. Cameo 4 Plus and Pro, Cameo 5, 5 Plus, 5 Alpha and 5 Alpha Plus, Cameo Pro MK-II, Cameo 3, Portrait 3 and Portrait 4 are set up from published notes but not tried on real machines yet; [reports are welcome](https://github.com/Vollstrecker1981/plotstudio/issues). Cameo 1 and 2 and Portrait 1 and 2 are not supported yet.

MCP: `claude mcp add --transport http plotstudio http://127.0.0.1:4747/mcp`.

PlotStudio is free. If it helps you, you can [buy me a coffee](https://buymeacoffee.com/plotstudio). ☕

License: GPL-3.0-or-later. Not affiliated with Silhouette America.
