# Plan und Aufbau

## Idee

Ein kleiner Dienst auf dem eigenen Rechner besitzt das Dokument und die Maschine. Fenster und KI sind gleichberechtigte Gäste und schicken dieselben Befehle. So sieht der Mensch jede Änderung sofort, und Rückgängig gilt für alle.

```
 Fenster (React) ── WebSocket ─┐
                               ├─ Engine: Dokument, Rückgängig, Schriften ── Maschine ── USB ── Cameo 4
 KI-Assistent ───── MCP ───────┘                                              └── virtuelle Cameo
```

| Ordner | Inhalt |
|---|---|
| `src/core` | Reine Logik ohne Ein- und Ausgabe: Geometrie, Befehle, Schnittplanung, Prüfung, Import, GPGL |
| `src/engine` | Dienst: Dokument, Schriften, USB, Auftragssteuerung, HTTP, MCP |
| `src/app` | Oberfläche |
| `electron` | Programmfenster um den Dienst |
| `test` | Unit-, Integrations- und Browsertests |

## Entscheidungen

- **TypeScript überall**, damit Fenster und Dienst dieselbe Schnittplanung nutzen. Die Vorschau zeigt genau das, was gesendet wird.
- **Alle Änderungen sind Befehle** (`src/core/commands.ts`). Eine neue Funktion ist damit im Fenster und per MCP erreichbar.
- **Kurven bleiben Kurven.** Nach dem Verschmelzen werden wieder Béziers angepasst, damit Punkte bearbeitbar bleiben.
- **Löcher vor Außenform**, Entgitterschnitte zuletzt, kurze Wege dazwischen.

## Fahrplan

**0.1 (jetzt):** alles aus dem README, geprüft mit der virtuellen Cameo.

**0.2: Erprobung an der echten Cameo 4**
- [x] Verbindung, Laden, Testschnitt, Schnitt per KI
- [x] Testschnitt-Hilfe: Ergebnis beurteilen, nächste Werte, feiner Vergleich, freie Stelle
- [ ] Pause, Abbruch, Wechsel zwischen Stift und Messer
- [ ] Maße und Überschnitt nachmessen, Materialwerte berichtigen
- [x] Passermarken an einem Druck prüfen, Drucker kalibrieren

**0.3**
- [ ] Große Motive in Bahnen teilen
- [x] Passkreuze für mehrfarbige Folien, Schnitt Farbe für Farbe
- [x] Folienreste: Stück auf der Matte aufziehen, Motiv hineinsetzen
- [x] Bluetooth: Verbindung mit einer echten Cameo 4
- [x] Bluetooth: Schnitt an der echten Cameo 4
- [x] Krumme Folienreste mit ihrer ganzen Form nutzen, Motiv passend drehen
- [ ] Anhalten, ruhigeres Bedienfeld und Suche der Passermarken an der echten Cameo 4 prüfen
- [x] Einzelne Teile schneiden, Messkreuz mit Positionskorrektur, QR-Codes
- [x] Folienreste auf einem Foto der Matte erkennen
- [x] Aufkleber mit Schnittlinie und gespiegelter Druck für Sublimation
- [x] Foto direkt vom Handy an PlotStudio schicken (0.8)
- [x] Weitere Modelle von Cameo 3 bis 5 und Portrait 3 und 4 (0.6)
- [ ] Weitere Modelle an echten Maschinen erproben (Cameo 5 Alpha und Cameo 3 aus der Community bestätigt), Werkzeughalter 2
- [x] PDF-Import (0.8)

**Übersicht geht vor Umfang**
- [x] Startseite mit den letzten Projekten und Vorschaubildern
- [x] Rechtsklick-Menü, das nur zeigt, was zur Auswahl passt
- [x] Mehrere Projekte in Tabs, jedes von selbst gespeichert
- [x] Etiketten und Schilder: Motive oder eigenes Projekt mit einer Liste füllen (0.4)
- [x] Stege für Schablonenschrift (0.4)
- [x] Verbindungswarnungen, die keine Schalter verdecken (0.4)
- [x] 94 Motive nach Themen, auch für Gläser und Töpfe, mit Menge je Schild, jedes in Farbe und Schwarz-Weiß (0.5)
- [x] Schachteln nach Maß, sechzehn Arten (0.6, 0.7)
- [x] Hinweis auf neue Versionen, abschaltbar
- [x] Schachteln mit Muster und Namen bedrucken, Bericht für Tester, bewährte Werte merken, große Motive auf mehrere Bögen teilen (0.8)
- [x] Zeichnen mit Stift: Schriften aus einer Linie, Flächen ausmalen (0.8)
- [x] Mac-Version für Apple-Chip und Intel, ohne Signatur von Apple, nur USB (0.8.1)
- [x] Hinweis auf neue Versionen oben rechts neben den Einstellungen, in jeder Ansicht (0.9)
- [x] Dateien aus Silhouette Studio öffnen (`.studio3`, `.studio`), außer kopiergeschützten (0.9); Farben und Text an eigenen Dateien prüfen
- [x] Silhouette Studio: gestrichelte Falze, Lochreihen und Linien ohne Schnitt übernehmen (0.13, von ciroiriarte). Der Abstand der Löcher ist angenähert (bis 0,1 mm je Loch), Skizzier-, Präge- und Gravurmuster fehlen noch: der Umriss wird geschnitten, eine Meldung weist darauf hin
- [ ] Bluetooth ohne vorheriges Koppeln: gebaut (0.9), an der Cameo zu bestätigen; laut [BladePilot](https://github.com/TechnikWeber/BladePilot) geht es an der Portrait 4 (nächste Version)
- [ ] Kleine Matte (A4) an der Cameo: wählbar (0.9), Lage des Schnitts zu bestätigen. Die echte A4-Matte läuft an der Cameo 3 mit der Einstellung 12 × 12 (zwei Schnitte, Community)
- [x] Beiträge aus der Community: Bluetooth LE am Mac und zwei Halter (Melkaz), Französisch und Cameo 4 Plus (petitwilly). Neue Texte brauchen eine französische und eine spanische Fassung in `src/core/i18n/fr/` und `es/`, sonst schlagen `test/i18n.test.ts` und `test/i18n-es.test.ts` fehl
- [ ] Windows: Testversion gebaut (USB über den Druckertreiber von Windows, ohne Treibertausch), an einem echten Plotter zu bestätigen. Liegt als Testversion im Release. Mit Zadig getauschte Treiber werden erkannt und das Zurückstellen erklärt (0.17), an einem echten Gerät zu prüfen. Signieren über die SignPath Foundation prüfen, wenn es keine Testversion mehr ist. Bluetooth vielleicht über `ble.ts` (noble kann auch Windows)
- [x] Importknopf (0.21): Dateiarten nennen (SVG, PDF, PNG …), SVG wurde trotz vorhandenem Import nicht gefunden
- [x] Mac: Schnitt am echten Plotter (Cameo 5 Alpha, per Bluetooth; Cameo 4 mit Stift vom Intel-Mac, per Bluetooth; Portrait 4 mit macOS 27, per Bluetooth, dünnes Papier mit Tiefe 2); per USB noch zu bestätigen
- [x] Mac: Bluetooth LE (`src/engine/ble.ts`, eigener Prozess `ble-helper.ts`), an einer echten Cameo 5 Alpha gezeichnet und geschnitten
- [ ] Schachteln an echtem Karton falten und kleben (Schleifenbox gebaut, Boden danach zum Kleben geändert)
- [x] Herzschachtel (0.25): Die offene Herzbox konnte nicht stehen (an echtem Karton gebaut, sonst passte sie). Jetzt ein flaches Herz mit Deckel, zwei Wandstreifen je Teil treffen sich an Spitze und Kerbe, in der Startgröße passt alles auf ein A4-Blatt. Noch an echtem Karton zu bauen
- [ ] Einzelne Innenlinien eines Motivs vom Schnitt ausnehmen

- [x] T-Shirts: 18 Vorlagen, Vorschau in echter Größe auf dem Shirt, Namen und Nummern aus einer Liste, Anleitung zum Pressen (0.10); an echter Folie und Presse zu bestätigen
- [x] Trikots von der Rolle ohne Matte, Vorschau für jedes Shirt eines Bogens einzeln (0.10.1); lange Bahnen am echten Plotter zu bestätigen
- [x] Überlappende Folien aussparen, mit Rand zum Unterlegen (0.10)
- [x] Motivsammlung aus Fluent Emoji (MIT), Suche auf Deutsch und Englisch, ein- oder mehrfarbig, erzeugt mit `scripts/motifs.mts` (0.10)
- [x] Text entlang einer Welle, eines Kreises oder einer eigenen Linie (0.10)

**Später**
- [x] Puzzles (0.12): `src/core/puzzle.ts`. Raster mit fast quadratischen Teilen, jede Trennlinie nur einmal, erst Innenlinien, dann Rand; Splitter am Rand gehen im Nachbarteil auf; große Puzzles werden entlang der Trennlinien geteilt; Foto über Drucken und Schneiden, Rahmen mit Bodenplatte, zweite Lage gespiegelt
- [x] Girlanden (0.12): `src/core/banner.ts`. Angeregt von [Snip & String](https://snip-and-string.com/), von dort am 29.12.2026 auf Reddit erlaubt. Bedingung: Der Link bleibt in der Oberfläche direkt bei den Girlanden. Eigene Vorlagen und eigener Code
- [x] Werkzeughalter von Hand angeben (0.14), für Halter, die der Plotter nicht erkennt. Gilt, bis er etwas anderes meldet.
- [x] Neuerungen vor dem Download (0.14): Der Hinweis auf eine neue Version zeigt zuerst die Texte aller übersprungenen Versionen, dazu ein dezenter Hinweis auf den Kaffee. Die Versionstexte auf GitHub brauchen dafür immer diese Form: Englisch, eine Zeile `---`, Deutsch, eine Zeile `---`, Französisch, eine Zeile `---`, Spanisch
- [x] Zeichnen mit gedrucktem Stifthalter („Cameo 4 universal pen holder“, MakerWorld) an der Cameo 4 bestätigt. Punkte und Kommas in kleiner Schrift fehlten: kurze Striche werden jetzt hin und her gezeichnet (0.14, an der Maschine zu prüfen)
- [x] Beitrag von Melkaz (PR 6) auf `v0.15` eingebaut: eine Leiste, „Fertigen“ statt „Schneiden“, Einstellungen nach Themen, Auswahl nach Richtung, Einrasten, Einheiten, Mattenfarbe, Reststück mit dem Plotter zeigen, Blatt über den Mattenrand
- [x] Reststück mit dem Plotter zeigen: an der Cameo 4 geprüft
- [x] Blatt, das rechts übersteht: an der Cameo 4 geprüft, kommt frei an den Rollen vorbei und die Zeichnung sitzt richtig
- [x] Bilder und Wortlaut im README für 0.15 erneuert
- [ ] Übersetzungen mit festen Kennungen (Issue 7, Vorschlag von ciroiriarte), in kleinen Schritten. Erster Schritt übernommen (0.17), zweiter in 0.18 (alle Fehlermeldungen), dritter die Größenprüfungen der Schachteln: 213 Texte in `locales/`, siehe `locales/README.md`; nach einem Zusammenführen `npm run i18n -- --catalog`. Als Nächstes die Prüfungen vor dem Schnitt (`preflight.ts`), nach 0.19
- [ ] Danach die gängigsten Sprachen vorbereiten: Italienisch, Niederländisch, Portugiesisch (Brasilien), Polnisch. Spanisch übersetzt ciroiriarte selbst und öffnet dafür einen Pull Request. 0.15.0 wartet nicht darauf, Spanisch kommt mit der Version danach. Jede Sprache gilt als Entwurf, bis jemand mit dieser Muttersprache sie gegengelesen hat, und ist in der Sprachauswahl so gekennzeichnet
- [ ] Zweite Runde: Chinesisch (Mandarin, vereinfachte Schrift). Vorher prüfen, ob die Schriften im Programm, auf der Matte und in der Vorschau die Zeichen darstellen. Hindi, sobald jemand gegenlesen möchte
- [x] Stickerbogen (0.16): `src/core/stickers.ts`, `src/app/Stickers.tsx`, `create_stickers`. Hintergrund wird entfernt, ein Bild mit vielen Motiven (auch als PDF, etwa aus einer Bild-KI) zerlegt `src/core/motifsheet.ts`, Schnittlinie um das Motiv, eckig oder rund, Anzahl je Bild oder ganzer Bogen. Werte für „ganz durchgeschnitten“ (Tiefe 4, Kraft 20, Tempo 4) sind geschätzt und an der Maschine zu prüfen
- [x] Platzsparendes Anordnen (0.17) auch ohne Auswahl im Bereich „Gestalten“ und im Kontextmenü
- [x] Rückfrage vor dem Start (0.17), wenn im Halter für den Stift ein Messer steckt oder umgekehrt, auch beim Start durch eine KI
- [x] Nachschub ohne Pause (0.17): Das nächste Paket geht hinaus, solange die Maschine noch arbeitet, damit sie nicht stehen bleibt und das Bedienfeld nicht blinkt. An der Cameo 4 über USB bestätigt: kaum noch Blinken, saubere Linien, Weiter an derselben Stelle. Die Zeitschätzung lernt am Gerät dazu, damit Livebild und Anhalten nicht hinterherlaufen (bestätigt, ebenso Abbrechen). Über LE am Mac noch abgeschaltet
- [ ] Bluetooth an der Cameo 4 Pro: klassisch trennt nach etwa 30 Sekunden, auch LE brach beim Schneiden ab (Bericht aus der Community). Erst Betriebssystem, Version und Bericht klären, dann über LE unter Linux entscheiden. Mit 0.22 bricht klassisches Bluetooth beim ersten Nachschub ab: Schalter „Vorsichtig senden“ gebaut (0.22.1, Einstellungen, Plotter, Bluetooth), er schickt nichts voraus; Ergebnis am Gerät steht aus
- [x] Cameo 4 Pro in den READMEs bestätigt: Schneiden und Passermarken per USB mit 0.22 auf 24 × 24 Zoll, Marken nach etwa 18 Sekunden gefunden
- [ ] Stickerbogen, zweiter Schritt: außen herum zusätzlich ganz durchschneiden, damit ein kleiner Bogen zum Mitgeben entsteht. Größe je Bild, falls es gewünscht wird
- [x] Startseite (0.16): sechs Kacheln: Sticker und Etiketten zusammen, Girlanden, Puzzles und Karten haben je eine eigene
- [x] Strass (0.18, Wunsch aus Reddit): `src/core/stones.ts`. Die Steine sind eine Eigenschaft des Objekts wie das Ausmalen, Text und Form bleiben änderbar, und beim Vergrößern behalten die Löcher ihr Maß. Vier Anordnungen: eine Reihe in der Mitte der Striche (Ausdünnen auf einem feinen Raster), gefüllt entlang des Umrisses, versetzte Reihen, nur am Rand. Lochtest mit fünf Größen als eigenes Projekt, die Antwort geht zurück ins Motiv und bleibt je Steingröße gemerkt. Lochgrößen aus Tabellen von Händlern, Schnittwerte für die Schablonenfolie geschätzt: beides in der Praxis noch zu prüfen. Treffen sich mehrere Objekte, lässt das spätere die Steine weg, für die kein Platz ist. Auch bei einer Zeichnung für den Stift einschaltbar, „Schablone vorbereiten“ stellt dann alles auf Schneiden um. Gibt es mehrere Farben der Steine, liegt jede auf einer eigenen Ebene
- [x] Hintergrund entfernen (0.19) beim Einfügen eines Bildes zum Drucken: Der Schalter erscheint nur bei einem einfarbigen, nicht weißen Hintergrund. Dieselbe Erkennung wie bei den Stickern, eingeschlossene Flächen in dieser Farbe bleiben. Läuft nicht durch kleine Lücken der Umrandung in dunkle Stellen des Motivs. Ein Klick oder Strich in der Vorschau holt Fehlendes zurück oder nimmt Übriges weg
- [x] Schnitt außerhalb der Passermarken (0.19): eigene Meldung statt „liegt auf den Marken“, ein Klick verschiebt oder verkleinert das Motiv samt Druck
- [x] Strass lesbar (0.19.1): Kurze Striche wie der Querbalken des t bleiben in der einzelnen Reihe erhalten. Strass beginnt mit Fredoka, weil verbundene Schreibschrift in einer Reihe schlecht lesbar ist
- [x] Steine einzeln bearbeiten (0.20, Wunsch aus Reddit), auch mehrere Größen in einer Schablone: Beim ersten Eingriff wird die Anordnung zur Liste `own` im Objekt, jeder Stein mit eigener Größe und eigenem Loch. Klick setzt, Ziehen verschiebt, Rahmen wählt mehrere, Entf löscht. Ein Stein rutscht neben das, was im Weg ist, deshalb gibt es keine zu engen Stellen; wird ein Stein größer, weichen die Nachbarn. Verschieben, Drehen und Skalieren erhalten die Handarbeit. Ein anderer Text oder Umriss ordnet neu an, PlotStudio sagt das, und Rückgängig holt sie zurück
- [x] Strass, zweiter Wunschzettel (0.21): Farbe für alle Steine (`color`) und für einzelne (fünfter Wert in `own`), ohne Einfluss auf den Schnitt. Eigene Größen heißen nach dem Durchmesser (`d3.2`). Bestellliste als PDF (`src/core/list-pdf.ts`, ohne Bibliothek) und zum Kopieren, mit 10 % Reserve. In Kreise umwandeln, das Original bleibt in einer ausgeblendeten Ebene
- [x] Abstand der Steine (0.21.1, Meldung aus Reddit): ab 0,1 mm, zwei Nachkommastellen, Zahlenfelder nennen ihre Grenze, statt still zu springen
- [x] Als Folie zeigen (0.22): Knopf unten rechts und Taste F, ersetzt den Schalter „Schnittflächen einfärben“ in den Einstellungen. Eine Ebene ist ein Stück Folie, Formen darin sind Löcher. Schnittlinie rot, auf roter Folie dunkel. Glitzer je Ebene (`finish`) oder vom Material, auch in der Shirt-Vorschau. Nicht bei Gedrucktem, dort ist der Bogen kein farbiges Material
- [x] Buchstaben einzeln (0.22): `letters` im Text, Wege als Anteil der Schriftgröße. Ein Buchstabe in anderer Farbe muss aus anderer Folie geschnitten werden, deshalb liegt er auf einer anderen Ebene: Der Text besteht dann aus mehreren Objekten mit demselben `link`, jedes zeigt `only` seine Buchstaben (`src/core/letters.ts`). Liegen alle wieder auf einer Ebene, wird es wieder ein Objekt
- [x] Korrekturen (0.22.1): Ein neues Projekt übernimmt den Druckbogen nicht mehr, eine Zeichnung aus Inkscape kommt ohne fremdes Material, ohne Spiegelung und ohne leere Ebene an, helles Creme heißt „Beige“
- [x] Inkscape-Erweiterung (0.22): `assets/inkscape`, eingerichtet mit einem Klick, schickt an `/open-svg` nur auf diesem Computer. Mit Inkscape 1.2 unter Linux geprüft. Flatpak, Snap, Windows und Mac: Ordner nach Dokumentation, dort noch zu prüfen
- [x] Eigene Steine (0.24): `stoneKinds` in den Einstellungen, Name mit Größe und Farbe, ein Klick setzt beides, der Name steht in der Bestellliste. Neues Material beginnt direkt in der Materialliste
- [x] SVG in den Assistenten (0.24): `openPicture` in `src/app/raster.ts` malt Zeichnungen mit genug Punkten, `svgPng` dasselbe für Assistenten
- [ ] Dünnes Papier als eigenes Material mit kleiner Tiefe prüfen
- [x] Stickdateien (DST, 0.23): Die erste Naht einer Applikation wird zur Schnittlinie in echter Größe, Fadenwege zwischen Außen- und Innenkontur fallen weg, Nähte werden geschlossen. Was von der Stickerei am Ende zu sehen ist, liegt als Vorlage auf einer Ebene „Stickerei“ (Nur drucken). Eine Kontur darum landet auf der Schnittebene und kann Strass tragen
- [x] Stickdateien (0.23.1): Schnitt kleiner oder größer als die erste Naht, Standard 0 genau darauf (aus der Community bestätigt). Gezählt wird immer ab der Naht, Löcher in Buchstaben gehen mit
- [ ] Stickdateien: weitere Formate (PES, JEF, EXP) nur bei Bedarf
- [x] Ebenen (0.23): Ein Klick wählt nur, „Auswahl auf … legen“ verschiebt ausdrücklich, Objekte sind unter ihrer Ebene aufklappbar
- [ ] Strass: strahlenförmige Füllung, freihändig gezeichnete Linien
- [x] Eigene Motive (0.24): jedes ein kleines Projekt im Ordner `motifs`, mit Ebenen, Größe und Strass. Merken per Rechtsklick, Einfügen über „Motive“, Thema „Eigene“
- [ ] Partnerlinks: Amazon erlaubt sie weder in installierter Software noch in PDFs, höchstens auf einer eigenen Webseite
- [x] Gedrucktes auf dem Shirt (0.19): Die Vorschau zeigt Bilder an der Schnittlinie ausgeschnitten. Bei Sublimation mischen sich die Farben mit dem Stoff, auf sublimierbarer Flexfolie liegen sie auf Weiß. Neues Material „Flexfolie, sublimierbar“: erst Folie ohne Passermarken schneiden und pressen, dann das Übertragungspapier drucken. Schnittwerte geschätzt, in der Praxis zu prüfen
- [x] Passermarken über USB (0.16): Die usb-Bibliothek behält abgelaufene Anfragen, und diese verschluckten die Antwort der Suche (`patient` in `src/engine/transport.ts`). An der Cameo 4 bestätigt
- [x] Druckbogen als PDF (0.24): `src/engine/print-pdf.ts`, ohne Bibliothek. Formen bleiben Formen, JPEGs werden unverändert übernommen, Rückseite als zweite Seite. Der gemessene Versatz der Rückseite gilt nur für den eigenen Drucker und fehlt hier absichtlich. Auf Papier beim Copyshop noch nicht geprüft
- [ ] Mehrere Drucker mit eigener Kalibrierung und eigenem Versatz der Rückseite (0.15)
- [ ] Kartenvorlagen mit Name, Bild, Text und Werten, auch aus einer Liste, einige in Schwarz-Weiß
- [ ] Karten 1: fertige Kartenbögen aus anderen Programmen schneiden, etwa aus Proxxied (PDF und Silhouette-Export). Der Silhouette-Export von Proxxied ist laut deren Seite ein SVG mit Passermarken und Schnittlinien. Zuerst eine Beispieldatei ansehen: Sind Marken, Bilder und Schnittlinien getrennt, wo sitzen die Marken? Ziel: öffnen, drucken, schneiden, ohne Silhouette Studio
- [x] Karten 2 (0.13): `src/core/cards.ts`. Eigene Bilder, Größen für Spielkarte, Memo, Visitenkarte und frei, runde Ecken, Beschnitt aus gespiegelten Bildrändern, Rückseite gemeinsam oder je Karte (Ebene mit `side: 'back'`, Druckseite 2). Messblatt für beide Seiten, der Versatz steht als `duplex` in den Einstellungen. Keine Kartensuche und keine Bilder von Spieleverlagen
- [ ] Laminierte Karten (etwa 0,34 mm) als Material mit mehreren Durchgängen. Werte und die Markensuche unter glänzender Folie nur mit jemandem, der es an der Maschine prüft
- [ ] Dicker Karton mit dem Kraftmesser (3 mm nur im rechten Halter der Cameo 4, 2 mm links mit Adapter): Messer wählbar machen, mehrere Durchgänge mit steigender Kraft, langsam; Werte und Messerversatz an der echten Maschine ermitteln
- [ ] Weitere Marken: Plotter mit offener Sprache (HPGL, GPGL: Graphtec, Roland, Vevor und ähnliche) und Dateien für den Brother ScanNCut, jeweils nur mit jemandem, der das Gerät hat. Cricut nicht direkt: verschlüsselte Verbindung, nur das eigene Programm ist zugelassen. Dafür bleibt der Weg über SVG und Design Space
- Nach jedem Release: die Download-Links oben in den drei README auf die neue Version setzen, erst wenn alle fünf Dateien da sind
- [ ] Flatpak
