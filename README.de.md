# PlotStudio

**Das Schneidestudio für Silhouette-Plotter unter Linux und auf dem Mac, zum Ausprobieren auch unter Windows.** Entwerfen, prüfen, schneiden, und wenn du magst, hilft eine KI mit.

[English](README.md) · [Français](README.fr.md) · [Español](README.es.md)

## Herunterladen

| Linux | Mac | Windows |
|---|---|---|
| [**AppImage**](https://github.com/Vollstrecker1981/plotstudio/releases/download/v0.24.0/PlotStudio-0.24.0-x86_64.AppImage), alle Systeme | [**Apple Silicon (M-Chip)**](https://github.com/Vollstrecker1981/plotstudio/releases/download/v0.24.0/PlotStudio-0.24.0-mac-apple-silicon.dmg) | [**Testversion**](https://github.com/Vollstrecker1981/plotstudio/releases/download/v0.24.0/PlotStudio-0.24.0-windows.exe) |
| [**.deb**](https://github.com/Vollstrecker1981/plotstudio/releases/download/v0.24.0/PlotStudio-0.24.0-amd64.deb), Debian, Ubuntu, Mint | [**Intel**](https://github.com/Vollstrecker1981/plotstudio/releases/download/v0.24.0/PlotStudio-0.24.0-mac-intel.dmg) | |

Erster Start: [Linux](#installieren) · [Mac](#mac-neu) · [Windows](#windows-testversion). Ältere Versionen liegen auf der [Release-Seite](../../releases).

![Gestalten](docs/img/de/design.jpg)

> **Stand: Version 0.24.0.** Bis 0.1.6 hieß das Programm „Klinge“. An einer echten Cameo 4 erprobt sind Schneiden per USB und Bluetooth, Testschnitt, Zeichnen mit Stift, mehrere Farben, Reststücke, gedruckte Aufkleber mit Passermarken, Anhalten und Abbrechen und die Bedienung per KI. Die T-Shirt-Funktionen mit echter Folie und Presse, Sublimation, bedruckte Schachteln, Girlanden, Puzzles, Karten, Strass-Schablonen und der Wechsel zwischen Stift und Messer sind dort noch nicht bestätigt. Mach bei jedem neuen Material einen Testschnitt auf einem Reststück und bleib daneben stehen. Rückmeldungen sind sehr willkommen.

## PlotStudio im Video

[![Das ist PlotStudio: alles Wichtige in gut einer Minute](https://i.ytimg.com/vi/IcDdaDD29rc/maxresdefault.jpg)](https://www.youtube.com/watch?v=IcDdaDD29rc)

**[Das ist PlotStudio: alles Wichtige in gut einer Minute](https://www.youtube.com/watch?v=IcDdaDD29rc)**

Einzelne Themen, je eine Minute:

| [![Bild aufs dunkle Shirt](https://i.ytimg.com/vi/Z7vmuD6twjE/maxresdefault.jpg)](https://www.youtube.com/watch?v=Z7vmuD6twjE) | [![Eigene Sticker](https://i.ytimg.com/vi/fauy-5CqEXg/maxresdefault.jpg)](https://www.youtube.com/watch?v=fauy-5CqEXg) | [![Strass-Schablone](https://i.ytimg.com/vi/EDDWO02LDU4/maxresdefault.jpg)](https://www.youtube.com/watch?v=EDDWO02LDU4) |
|:-:|:-:|:-:|
| [Bild aufs dunkle Shirt](https://www.youtube.com/watch?v=Z7vmuD6twjE) | [Eigene Sticker](https://www.youtube.com/watch?v=fauy-5CqEXg) | [Strass-Schablone](https://www.youtube.com/watch?v=EDDWO02LDU4) |

Neu: [Sieben Wege zum eigenen Shirt](https://www.youtube.com/watch?v=AzO55DBLAhc), in zwei Minuten.

Mehr davon gibt es auf dem [YouTube-Kanal](https://www.youtube.com/@PlotStudio-software).

## Was PlotStudio kann

| | |
|---|---|
| **Projekte** | Startseite mit Vorschaubildern, mehrere Projekte in Tabs, jedes mit eigenem Rückgängig. Gespeichert wird von selbst |
| **Gestalten** | Text mit allen installierten Schriften (Schreibschrift wird automatisch verschweißt, Text im Bogen, als Welle, im Kreis oder entlang jeder Linie), Formen, Zeichenfeder, Punktbearbeitung, Punkte rasten an nahen Pfaden ein, Verschmelzen, Abziehen, Konturen mit Abstand, Ausrichten, magnetische Hilfslinien. Nach rechts aufziehen wählt, was ganz im Rahmen liegt, nach links alles, was er berührt. Einheiten in mm, cm oder Zoll, und die Matte in deiner Farbe. Einzelne Buchstaben lassen sich verschieben, vergrößern, drehen und färben, der Text bleibt änderbar. Ein Knopf zeigt das Motiv als Folie, auch als Glitzerfolie, mit der Schnittlinie darauf |
| **T-Shirts** | Achtzehn Vorlagen vom Junggesellinnenabschied bis zum Fußballverein: Text, Motiv und Farben ändern und das Ergebnis in echter Größe auf dem Shirt sehen. Namen und Nummern für ein ganzes Team kommen aus einer Liste, auf Wunsch auf Folie von der Rolle ohne Matte. Überlappende Folien lassen sich aussparen, damit das Shirt weich bleibt, und eine Anleitung führt durchs Pressen. Auch gedruckte Bilder gehen: PlotStudio entfernt einen einfarbigen Hintergrund, du korrigierst mit einem Klick, und mit weißer, sublimierbarer Folie kommen sie auf dunkle Shirts |
| **Motive** | Rund 1450 Motive, durchsuchbar auf Deutsch und Englisch, ein- oder mehrfarbig. Du darfst sie auch für Sachen nehmen, die du verkaufst. Eigene Motive merkst du dir mit Größe, Farben und Strasssteinen und hast sie in jedem Projekt |
| **Sticker** | Eigene Bilder hineinziehen, so viele du willst, und fertig ist der Bogen zum Drucken und Schneiden. PlotStudio entfernt einen einfarbigen Hintergrund, zieht die Schnittlinie um jedes Bild und dreht sie so, dass wenig Papier übrig bleibt. Ein Bild mit vielen Motiven wird zerlegt, auch aus einer PDF. Größe, weißer Rand und Anzahl sind frei, oder du füllst den ganzen Bogen. Bei runden und eckigen Stickern wählst du den Ausschnitt mit der Maus. Geschnitten wird zum Abziehen oder ganz durch, als einzelne Stücke. SVG-Zeichnungen gehen auch, ebenso bei Karten und Puzzles |
| **Etiketten und Schilder** | Texte eintippen, Motive wählen, fertig ist der Druckbogen mit Schnittlinien, in Farbe oder für Schwarz-Weiß-Drucker. 94 Motive nach Themen, vom schlichten Anhänger mit Loch bis zum Dinosaurier, mit Etiketten für Gläser, Flaschen, Kräutertöpfe und Beete, jedes in beliebiger Menge, dazu Schriftzüge aus Folie. Oder ein eigenes Projekt mit einer Liste füllen |
| **Girlanden** | Text eintippen und aufhängen: einzelne Buchstaben oder Wimpel mit Buchstaben zum Aufkleben, mit Löchern oder einer Lasche für die Schnur. Alles sitzt so, dass es gerade hängt, sogar die Punkte vom Ä halten, und die Teile liegen nach Farben sortiert auf den Bögen. Die Idee stammt von [Snip & String](https://snip-and-string.com/), einem Girlanden-Generator für den Browser |
| **Schachteln** | Sechzehn Arten zum Falten: Faltschachtel, Schachtel mit Deckel, Tragebox, Henkelbox ohne Kleber, Kissenschachtel, Explosionsbox, Vieleckschachtel, Schubladenbox, runde Dose, Häuschen, Pyramide, Körbchen, Gutscheinbox, Schleifenbox, Herzschachtel und Geschenktüte mit Wellenrand. Innenmaße eintippen, Fenster dazu, und die Teile liegen mit Schnitt- und Falzlinien auf dem Blatt, wenn nötig schräg. Mit Muster und Namen bedrucken geht auch |
| **Puzzles** | Rechteck, Kreis, Herz oder jedes der Motive, mit klassischen, verspielten oder eckigen Nasen. Auf Wunsch mit eigenem Foto über Drucken und Schneiden, mit Rahmen oder doppelter Stärke. Jede Linie wird nur einmal geschnitten, und große Puzzles verteilen sich auf mehrere Bögen |
| **Strass** | Macht aus Schrift, Formen und Linien Schablonen für Steine zum Aufbügeln: einreihig, gefüllt oder am Rand, in fünf Größen oder mit eigenem Durchmesser in mm. Die Steine können Farben haben, alle zusammen oder einzeln. PlotStudio zählt die Steine, und der Text bleibt änderbar. Steine, die du zu Hause hast, merkst du dir mit Name, Größe und Farbe. Einzelne Steine lassen sich von Hand setzen, verschieben und löschen, auch in mehreren Größen auf einer Schablone. Die Bestellliste nach Größe und Farbe gibt es als PDF, und die Steine lassen sich in normale Kreise umwandeln. Ein kleiner Testbogen findet das Loch, das zu deinen Steinen passt. Mit echter Schablonenfolie noch nicht erprobt |
| **Karten** | Spielkarten, Memos, Visitenkarten oder eigene Größen aus deinen Bildern, mit runden Ecken und fertigem Druckbogen samt Passermarken. Auf Wunsch mit Rückseite, gemeinsam oder je Karte. Ein Messblatt gleicht aus, wenn dein Drucker beide Seiten versetzt druckt |
| **Schablonen** | Stege halten das Innere von a, e und o fest, mit einem Schalter beim Text |
| **Importieren** | SVG, DXF, PDF, PNG, JPG und Projekte aus Silhouette Studio (`.studio3`, außer kopiergeschützten), mit gestrichelten Falzen, Lochreihen und Linien ohne Schnitt. Text in einer SVG bleibt bearbeitbar. Eine PDF behält ihre echte Größe, bei mehreren Seiten wählst du eine. Bilder werden nachgezeichnet: als Form, als Außenkontur oder mit einer Ebene je Folienfarbe. Aus Inkscape schickt ein Eintrag im Menü Erweiterungen die Zeichnung oder die Auswahl direkt an PlotStudio (einrichten unter Einstellungen, Allgemein) Eine Stickdatei (DST) bringt die erste Naht einer Applikation als Schnittlinie mit und die Stickerei als Vorlage. Der Schnitt lässt sich kleiner oder größer machen als die Naht. |
| **Mehrere Farben** | Farbe für Farbe schneiden, mit gleichen Passkreuzen auf jeder Folie zum genauen Übereinanderkleben |
| **Material sparen** | Reststücke: Stück auf der Matte aufziehen oder den Plotter mit angehobenem Messer die Ecken anfahren lassen. Oder die Matte mit dem Handy fotografieren: QR-Code scannen, das Bild landet direkt in PlotStudio. Es findet die Stücke und nutzt auch krumme ganz aus. Dazu Raster, Material füllen, platzsparendes Anordnen nach echter Form mit eigenem Abstand. Das Blatt darf etwas größer sein als die Matte |
| **Schneiden** | 19 Materialien mit Startwerten, bewährte Werte merkt sich PlotStudio, eigene Materialien, Entgitterrahmen und Hilfsschnitte, Perforieren, mehrere Durchgänge, Passermarken für Print & Cut |
| **Große Motive** | Wandtattoos und Schriftzüge, die breiter sind als die Matte, teilt PlotStudio auf mehrere Bögen. Die Nähte liegen möglichst in Lücken |
| **Schreiben und Zeichnen** | Mit einem Stift im Plotter: sieben Schriften aus einer einzigen Linie für Karten und Umschläge, Flächen mit Linien, Gitter oder Ringen ausmalen. Zeichnen und Schneiden gehen in einem Auftrag |
| **Bedruckte Aufkleber** | Bild laden, PlotStudio zieht die Schnittlinie darum, druckt Passermarken mit und schneidet danach. Verkleinert dein Drucker das Blatt, misst du ihn einmal in den Einstellungen, und jeder Schnitt passt dazu. Für Sublimation werden Druck und Schnitt gemeinsam gespiegelt. Den Druckbogen gibt es auch als PDF in Originalgröße, mit Rückseite, zum Drucken an einem anderen Ort |
| **QR-Codes** | Für Links oder das WLAN, direkt als Schnittmotiv |
| **Nachbessern** | Einzelne Teile noch einmal schneiden, Position auf der Matte und Drucker einmal kalibrieren |
| **Fehler vermeiden** | Prüfung vor jedem Schnitt mit Reparatur per Klick: Spiegeln vergessen, Motiv neben dem Material, Überschneidungen, doppelte Linien, zu kleine Teile |
| **Testschnitt** | Ein Kästchen oder ein Vergleich vieler Einstellungen. Du tippst das beste Kästchen an, PlotStudio übernimmt die Werte |
| **Vorschau** | Der echte Messerweg als Animation, mit geschätzter Dauer |
| **KI (MCP)** | Ein Assistent arbeitet live im selben Entwurf. Geschnitten wird nur, wenn du es im Fenster bestätigst |

![T-Shirts](docs/img/de/shirts.jpg)

![Schachteln](docs/img/de/boxes.jpg)

![Girlanden](docs/img/de/banner.jpg)

![Puzzles](docs/img/de/puzzle.jpg)

![Strass](docs/img/de/stones.jpg)

![Karten](docs/img/de/cards.jpg)

![Sticker](docs/img/de/stickers.jpg)

![Etiketten und Schilder](docs/img/de/labels.jpg)

![Schneiden](docs/img/de/cut.jpg)

![Stiftzeichnung eines Eckhauses](docs/img/pen-drawing.jpg)

*Mit dem Stift auf einer Cameo 4 gezeichnet, von einem Intel-Mac über Bluetooth. Zeichnung und Foto: Muted-Ad-6499 auf Reddit, gezeigt mit Erlaubnis.*

## Installieren

Die Dateien stehen [oben auf dieser Seite](#herunterladen). Zu Mac und Windows geht es [weiter unten](#mac-neu). Unter Linux nimm im Zweifel das AppImage.

**AppImage:** Datei ausführbar machen (Rechtsklick, Eigenschaften) und starten. Damit PlotStudio den Plotter per USB erreicht, einmalig diesen Befehl ausführen und danach das USB-Kabel neu einstecken:

```bash
echo 'SUBSYSTEM=="usb", ATTR{idVendor}=="0b4d|3844", TAG+="uaccess", MODE="0660", GROUP="lp"' | sudo tee /etc/udev/rules.d/70-plotstudio.rules && sudo udevadm control --reload && sudo udevadm trigger
```

**`.deb`:** installieren und starten, der USB-Zugriff ist schon eingerichtet.

### Mac (neu)

Nimm die `.dmg` mit `apple-silicon` für einen Mac mit M-Chip oder `intel` für einen älteren. Nötig ist macOS 13 oder neuer. Öffne die Datei und zieh PlotStudio in den Ordner „Programme“.

**PlotStudio ist nicht von Apple signiert oder geprüft**, denn dafür braucht man ein kostenpflichtiges Entwicklerkonto. Dein Mac verweigert deshalb den ersten Start. So erlaubst du ihn einmalig:

1. Starte PlotStudio und schließ die Warnung mit **Fertig**, nicht mit „In den Papierkorb legen“.
2. Öffne **Systemeinstellungen, Datenschutz & Sicherheit** und scroll nach unten.
3. Klick neben PlotStudio auf **Dennoch öffnen** und bestätige.

Mach das nur mit einer Datei von [dieser Seite](../../releases). Der ganze Quellcode ist offen, du kannst die App also auch selbst bauen.

Die App wird automatisch auf echten Macs gebaut und gestartet, und **ein erster Auftrag wurde vom Mac aus gezeichnet und geschnitten**: per Bluetooth, an einer echten Cameo 5 Alpha. Aus der Community wurde auch von einem Intel-Mac mit macOS 13 (Ventura) aus per Bluetooth mit Stift auf einer Cameo 4 gezeichnet. Aus der Community wurde auch ein erster Schnitt mit einem Portrait 4 unter macOS 27 gemeldet. USB am Mac und andere Modelle sind noch nicht bestätigt. Schließ den Plotter per USB an oder, neu, per Bluetooth: Einstellungen, **Plotter suchen**, und den Zugriff erlauben, wenn macOS fragt. In den Systemeinstellungen koppeln musst du nichts. Beende vorher Silhouette Studio und [schreib uns](https://github.com/Vollstrecker1981/plotstudio/issues), wie es lief.

### Windows (Testversion)

Nimm `PlotStudio-…-windows.exe` und öffne sie. Sie ist nicht signiert, deshalb warnt Windows: Klick auf **Weitere Informationen** und dann auf **Trotzdem ausführen**.

Die App wird automatisch auf einem echten Windows installiert und gestartet, aber **noch niemand hat einen Schnitt unter Windows gemeldet**. Verbinde den Plotter per USB, Bluetooth geht dort bisher nicht. Du musst keinen Treiber tauschen, nur Silhouette Studio vorher schließen. Hast du den Treiber für ein anderes Programm mit Zadig getauscht, merkt PlotStudio das und zeigt, wie du ihn zurückstellst. Beginne mit einem Kästchen auf einem Reststück und [sag uns, wie es lief](https://github.com/Vollstrecker1981/plotstudio/issues).

### Neue Versionen

PlotStudio fragt einmal am Tag bei GitHub nach, ob es eine neue Version gibt, und zeigt dann einen Hinweis oben rechts. Installiert wird nichts von selbst. Abschalten kannst du das unter Einstellungen, Allgemein.

### Aus dem Quellcode

Du brauchst Node.js 22.13 oder neuer.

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
2. Rechts oben auf **Fertigen** wechseln und das Material wählen.
3. Steht über dem Knopf ein Hinweis, behebst du ihn mit einem Klick.
4. Material auf die Matte kleben, Matte einlegen, am Plotter laden.
5. **Testschnitt**, dann **Jetzt schneiden**.

## Mit einer KI verbinden

PlotStudio starten und in Claude Code einmal ausführen:

```bash
claude mcp add --transport http plotstudio http://127.0.0.1:4747/mcp
```

Danach zum Beispiel: *„Mach mir 12 runde Aufkleber mit 4 cm Durchmesser und ‚Omas Marmelade‘ im Bogen.“* Andere Programme und alle Werkzeuge: [docs/MCP.md](docs/MCP.md).

## Maschinen

| Modell | Stand |
|---|---|
| **Cameo 4** | an der echten Maschine erprobt, per USB und Bluetooth. Zeichnen mit Stift in einem Halter aus dem 3D-Drucker: oben auf den Halter klicken und „Stift“ wählen. Aus der Community wurde per Bluetooth von einem Intel-Mac aus gezeichnet |
| **Cameo 5 Alpha** | mit Version 0.8 per USB aus der Community bestätigt: Schneiden verschiedener Materialien und Zeichnen mit Stift. Per Bluetooth vom Mac aus: Zeichnen mit Kugelschreiber und Schneiden von Karton mit dem AutoBlade |
| **Cameo 3** | mit Version 0.8.1 per Bluetooth aus der Community bestätigt: Schneiden von Vinylfolie mit dem AutoBlade, auch auf der A4-Matte von Silhouette (Einstellung 12 × 12 Zoll) |
| **Cameo 4 Plus** | Testschnitt von einem Nutzer mit Version 0.10.1 per USB bestätigt (80-g-Papier, Kraft 5, Tempo 8) |
| **Cameo 4 Pro** | von einem Nutzer mit Version 0.22 per USB bestätigt: Passermarken gefunden und ein Motiv auf einem Bogen von 24 × 24 Zoll geschnitten. Über Bluetooth bricht die Verbindung beim Schneiden noch ab, nimm also USB |
| **Portrait 4** | von einem Mac mit macOS 27 per Bluetooth aus der Community bestätigt: dünnes Papier mit dem AutoBlade bei Tiefe 2 geschnitten |
| Cameo 5, 5 Plus, 5 Alpha Plus, Cameo Pro MK-II, Portrait 3 | eingerichtet nach veröffentlichten Notizen, noch an keiner echten Maschine erprobt |
| Cameo 1 und 2, Portrait 1 und 2 | noch nicht unterstützt |

PlotStudio erkennt das Modell beim Anschließen und stellt Breite, Matten und Befehle darauf ein. Hast du ein noch nicht erprobtes Modell, mach den ersten Schnitt mit einem Reststück und [schreib uns](https://github.com/Vollstrecker1981/plotstudio/issues), wie es lief.

Für Bluetooth genügt in den Einstellungen **Plotter suchen**, vorher koppeln musst du nicht mehr. Lehnt die Maschine die direkte Verbindung ab, zeigt PlotStudio die Schritte zum Koppeln. Eine kleine Matte (8,5 × 12 Zoll, A4) lässt sich auch an der Cameo wählen. Beides ist neu und an einer echten Cameo noch nicht bestätigt. Liegt der Schnitt mit der kleinen Matte falsch, stell 12 × 12 Zoll ein und als Größe A4: So hat es an einer Cameo 3 geklappt.

## Mehr

- [Recherche: Was eine gute Plottersoftware ausmacht](docs/RECHERCHE.md)
- [Plan, Aufbau und Fahrplan](docs/PLAN.md)
- [Gestaltung: so sieht PlotStudio aus, für alle, die mitbauen](DESIGN.md) (englisch)

PlotStudio ist kostenlos. Wenn es dir hilft, freue ich mich über einen [Kaffee](https://buymeacoffee.com/plotstudio). ☕

Lizenz: [GPL-3.0-or-later](LICENSE). Die Motive sind [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) von Microsoft unter der MIT-Lizenz. Die Lizenztexte aller mitgelieferten Bausteine liegen jedem Download bei, siehe Einstellungen, Lizenzen. Das Dateiformat von Silhouette Studio haben [studio3svg](https://github.com/zaydmulani09/studio3svg) und [craft-libs](https://github.com/storytold/craft-libs) beschrieben. Das Maschinenprotokoll ist dank der Notizen des Projekts [inkscape-silhouette](https://github.com/fablabnbg/inkscape-silhouette) bekannt. PlotStudio ist unabhängig und steht in keiner Verbindung zu Silhouette America.
