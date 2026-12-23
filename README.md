# Klinge

**Das Schneidestudio für Silhouette-Plotter unter Linux.** Entwerfen, prüfen, schneiden, und wenn du magst, hilft eine KI mit.

[English summary](README.en.md)

![Gestalten](docs/img/gestalten.jpg)

> **Stand: Version 0.1.** Schneiden per USB und die Bedienung per KI haben an einer echten Cameo 4 funktioniert. Passermarken, Pause, Abbrechen und der Wechsel zwischen Stift und Messer sind bisher nur mit der virtuellen Cameo geprüft. Mach bei jedem neuen Material einen Testschnitt auf einem Reststück und bleib daneben stehen. Rückmeldungen sind sehr willkommen.

## Was Klinge kann

| | |
|---|---|
| **Gestalten** | Text mit allen installierten Schriften (Schreibschrift wird automatisch verschweißt, Text im Bogen), Formen, Zeichenfeder, Punktbearbeitung, Verschmelzen, Abziehen, Konturen mit Abstand, Ausrichten, magnetische Hilfslinien |
| **Importieren** | SVG, DXF, PNG und JPG. Bilder werden nachgezeichnet: als Form, als Außenkontur oder mit einer Ebene je Folienfarbe |
| **Mehrere Farben** | Farbe für Farbe schneiden, mit gleichen Passkreuzen auf jeder Folie zum genauen Übereinanderkleben |
| **Material sparen** | Folienreste: Stück auf der Matte aufziehen, Klinge setzt das Motiv hinein. Oder ein Foto der Matte laden, Klinge findet die Stücke und nutzt auch krumme ganz aus. Dazu Raster, Material füllen, platzsparendes Anordnen nach echter Form |
| **Schneiden** | 17 Materialien mit Startwerten, eigene Materialien, Entgitterrahmen und Hilfsschnitte, Perforieren, Zeichnen mit Stift, mehrere Durchgänge, Passermarken für Print & Cut |
| **Bedruckte Aufkleber** | Bild laden, Klinge zieht die Schnittlinie darum, druckt Passermarken mit und schneidet danach. Verkleinert dein Drucker das Blatt, misst du ihn einmal in den Einstellungen, und jeder Schnitt passt dazu. Für Sublimation werden Druck und Schnitt gemeinsam gespiegelt |
| **QR-Codes** | Für Links oder das WLAN, direkt als Schnittmotiv |
| **Nachbessern** | Einzelne Teile noch einmal schneiden, Position auf der Matte und Drucker einmal kalibrieren |
| **Fehler vermeiden** | Prüfung vor jedem Schnitt mit Reparatur per Klick: Spiegeln vergessen, Motiv neben dem Material, Überschneidungen, doppelte Linien, zu kleine Teile |
| **Testschnitt** | Ein Kästchen oder ein Vergleich vieler Einstellungen. Du tippst das beste Kästchen an, Klinge übernimmt die Werte |
| **Vorschau** | Der echte Messerweg als Animation, mit geschätzter Dauer |
| **KI (MCP)** | Ein Assistent arbeitet live im selben Entwurf. Geschnitten wird nur, wenn du es im Fenster bestätigst |

![Schneiden](docs/img/schneiden.jpg)

## Installieren

Fertige Pakete (`.deb` und `.AppImage`) hängen an den Releases dieses Repos. Das `.deb` richtet den USB-Zugriff gleich mit ein.

Beim AppImage oder aus dem Quellcode einmalig den Zugriff erlauben und danach das USB-Kabel neu einstecken:

```bash
sudo cp packaging/70-klinge.rules /etc/udev/rules.d/ && sudo udevadm control --reload && sudo udevadm trigger
```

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

Klinge öffnet sich dann im Browser. `npm run app` startet stattdessen das Programmfenster. Ohne Maschine probierst du alles mit `npm start -- --simulator` aus.

## In fünf Schritten zum ersten Aufkleber

1. Text tippen (Taste `T`) oder eine Datei ins Fenster ziehen.
2. Oben auf **Schneiden** wechseln und das Material wählen.
3. Hinweise unter **Prüfung** mit einem Klick beheben.
4. Material auf die Matte kleben, Matte einlegen, an der Cameo laden.
5. **Testschnitt**, dann **Jetzt schneiden**.

## Mit einer KI verbinden

Klinge starten und in Claude Code einmal ausführen:

```bash
claude mcp add --transport http klinge http://127.0.0.1:4747/mcp
```

Danach zum Beispiel: *„Mach mir 12 runde Aufkleber mit 4 cm Durchmesser und ‚Omas Marmelade‘ im Bogen.“* Andere Programme und alle Werkzeuge: [docs/MCP.md](docs/MCP.md).

## Maschinen

Ziel ist die **Cameo 4**. Cameo 4 Plus/Pro, Cameo 5 (Plus) und Portrait 3/4 sprechen dasselbe Protokoll und werden erkannt, Klinge rechnet bei ihnen aber noch mit der Breite der Cameo 4. Bluetooth ist ein Versuch: Die Cameo muss über klassisches Bluetooth gekoppelt sein, nicht über Bluetooth LE. Klinge erkennt das und zeigt die Schritte.

## Mehr

- [Recherche: Was eine gute Plottersoftware ausmacht](docs/RECHERCHE.md)
- [Plan, Aufbau und Fahrplan](docs/PLAN.md)

Lizenz: GPL-3.0-or-later. Mitgelieferte Schriften: SIL OFL (siehe `assets/fonts`). Das Maschinenprotokoll ist dank der Notizen des Projekts [inkscape-silhouette](https://github.com/fablabnbg/inkscape-silhouette) bekannt. Klinge ist unabhängig und steht in keiner Verbindung zu Silhouette America.
