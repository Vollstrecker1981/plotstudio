# PlotStudio

**Das Schneidestudio für Silhouette-Plotter unter Linux.** Entwerfen, prüfen, schneiden, und wenn du magst, hilft eine KI mit.

[English summary](README.en.md)

![Gestalten](docs/img/gestalten.jpg)

> **Stand: Version 0.5.** Bis 0.1.6 hieß das Programm „Klinge“. An einer echten Cameo 4 erprobt sind Schneiden per USB und Bluetooth, Testschnitt, mehrere Farben, Folienreste, gedruckte Aufkleber mit Passermarken und die Bedienung per KI. Anhalten, Sublimation und der Wechsel zwischen Stift und Messer sind dort noch nicht bestätigt. Mach bei jedem neuen Material einen Testschnitt auf einem Reststück und bleib daneben stehen. Rückmeldungen sind sehr willkommen.

## Was PlotStudio kann

| | |
|---|---|
| **Projekte** | Startseite mit Vorschaubildern, mehrere Projekte in Tabs, jedes mit eigenem Rückgängig. Gespeichert wird von selbst |
| **Gestalten** | Text mit allen installierten Schriften (Schreibschrift wird automatisch verschweißt, Text im Bogen), Formen, Zeichenfeder, Punktbearbeitung, Verschmelzen, Abziehen, Konturen mit Abstand, Ausrichten, magnetische Hilfslinien |
| **Schilder mit Namen** | Namensliste eintippen, Motive wählen, fertig ist der Druckbogen mit Schnittlinien, in Farbe oder für Schwarz-Weiß-Drucker. 94 Motive nach Themen, vom schlichten Anhänger mit Loch bis zum Dinosaurier, mit Etiketten für Gläser, Flaschen, Kräutertöpfe und Beete, jedes in beliebiger Menge, dazu Namen aus Folie. Oder ein eigenes Projekt mit Namen füllen |
| **Schablonen** | Stege halten das Innere von a, e und o fest, mit einem Schalter beim Text |
| **Importieren** | SVG, DXF, PNG und JPG. Bilder werden nachgezeichnet: als Form, als Außenkontur oder mit einer Ebene je Folienfarbe |
| **Mehrere Farben** | Farbe für Farbe schneiden, mit gleichen Passkreuzen auf jeder Folie zum genauen Übereinanderkleben |
| **Material sparen** | Folienreste: Stück auf der Matte aufziehen, PlotStudio setzt das Motiv hinein. Oder ein Foto der Matte laden, PlotStudio findet die Stücke und nutzt auch krumme ganz aus. Dazu Raster, Material füllen, platzsparendes Anordnen nach echter Form |
| **Schneiden** | 17 Materialien mit Startwerten, eigene Materialien, Entgitterrahmen und Hilfsschnitte, Perforieren, Zeichnen mit Stift, mehrere Durchgänge, Passermarken für Print & Cut |
| **Bedruckte Aufkleber** | Bild laden, PlotStudio zieht die Schnittlinie darum, druckt Passermarken mit und schneidet danach. Verkleinert dein Drucker das Blatt, misst du ihn einmal in den Einstellungen, und jeder Schnitt passt dazu. Für Sublimation werden Druck und Schnitt gemeinsam gespiegelt |
| **QR-Codes** | Für Links oder das WLAN, direkt als Schnittmotiv |
| **Nachbessern** | Einzelne Teile noch einmal schneiden, Position auf der Matte und Drucker einmal kalibrieren |
| **Fehler vermeiden** | Prüfung vor jedem Schnitt mit Reparatur per Klick: Spiegeln vergessen, Motiv neben dem Material, Überschneidungen, doppelte Linien, zu kleine Teile |
| **Testschnitt** | Ein Kästchen oder ein Vergleich vieler Einstellungen. Du tippst das beste Kästchen an, PlotStudio übernimmt die Werte |
| **Vorschau** | Der echte Messerweg als Animation, mit geschätzter Dauer |
| **KI (MCP)** | Ein Assistent arbeitet live im selben Entwurf. Geschnitten wird nur, wenn du es im Fenster bestätigst |

![Schilder mit Namen](docs/img/schilder.jpg)

![Schneiden](docs/img/schneiden.jpg)

## Installieren

[**PlotStudio herunterladen**](../../releases): Unter „Assets“ liegen ein AppImage für alle Linux-Systeme und ein `.deb` für Debian, Ubuntu und Mint.

**AppImage:** Datei ausführbar machen (Rechtsklick, Eigenschaften) und starten. Damit PlotStudio die Cameo per USB erreicht, einmalig diesen Befehl ausführen und danach das USB-Kabel neu einstecken:

```bash
echo 'SUBSYSTEM=="usb", ATTR{idVendor}=="0b4d|3844", TAG+="uaccess", MODE="0660", GROUP="lp"' | sudo tee /etc/udev/rules.d/70-plotstudio.rules && sudo udevadm control --reload && sudo udevadm trigger
```

**`.deb`:** installieren und starten, der USB-Zugriff ist schon eingerichtet.

### Aus dem Quellcode

Du brauchst Node.js 20 oder neuer.

```bash
npm ci
```
```bash
npm run build
```
```bash
npm start
```

PlotStudio öffnet sich dann im Browser. `npm run app` startet stattdessen das Programmfenster. Ohne Maschine probierst du alles mit `npm start -- --simulator` aus.

## In fünf Schritten zum ersten Aufkleber

1. Text tippen (Taste `T`) oder eine Datei ins Fenster ziehen.
2. Oben auf **Schneiden** wechseln und das Material wählen.
3. Hinweise unter **Prüfung** mit einem Klick beheben.
4. Material auf die Matte kleben, Matte einlegen, an der Cameo laden.
5. **Testschnitt**, dann **Jetzt schneiden**.

## Mit einer KI verbinden

PlotStudio starten und in Claude Code einmal ausführen:

```bash
claude mcp add --transport http plotstudio http://127.0.0.1:4747/mcp
```

Danach zum Beispiel: *„Mach mir 12 runde Aufkleber mit 4 cm Durchmesser und ‚Omas Marmelade‘ im Bogen.“* Andere Programme und alle Werkzeuge: [docs/MCP.md](docs/MCP.md).

## Maschinen

Ziel ist die **Cameo 4**. Cameo 4 Plus/Pro, Cameo 5 (Plus) und Portrait 3/4 sprechen dasselbe Protokoll und werden erkannt, PlotStudio rechnet bei ihnen aber noch mit der Breite der Cameo 4. Bluetooth ist ein Versuch: Die Cameo muss über klassisches Bluetooth gekoppelt sein, nicht über Bluetooth LE. PlotStudio erkennt das und zeigt die Schritte.

## Mehr

- [Recherche: Was eine gute Plottersoftware ausmacht](docs/RECHERCHE.md)
- [Plan, Aufbau und Fahrplan](docs/PLAN.md)

PlotStudio ist kostenlos. Wenn es dir hilft, freue ich mich über einen [Kaffee](https://buymeacoffee.com/plotstudio). ☕

Lizenz: GPL-3.0-or-later. Mitgelieferte Schriften: SIL OFL (siehe `assets/fonts`). Das Maschinenprotokoll ist dank der Notizen des Projekts [inkscape-silhouette](https://github.com/fablabnbg/inkscape-silhouette) bekannt. PlotStudio ist unabhängig und steht in keiner Verbindung zu Silhouette America.
