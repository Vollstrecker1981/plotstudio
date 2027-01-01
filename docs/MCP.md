# PlotStudio mit einer KI bedienen (MCP)

Der MCP-Server steckt in PlotStudio selbst. Fenster und KI arbeiten am selben Dokument: Jede Änderung erscheint sofort und lässt sich mit Strg+Z zurücknehmen.

## Verbinden

**Über HTTP** (PlotStudio läuft bereits), hier für Claude Code:

```bash
claude mcp add --transport http plotstudio http://127.0.0.1:4747/mcp
```

Ist der Port 4747 belegt, nimmt PlotStudio einen anderen. Der genaue Befehl steht immer in den Einstellungen.

**Über einen lokalen Befehl**, etwa für Claude Desktop. Läuft PlotStudio schon, klinkt sich der Befehl dort ein, sonst startet er es. Nach Installation des `.deb`:

```json
{ "mcpServers": { "plotstudio": { "command": "plotstudio-mcp" } } }
```

Aus dem Quellcode: `"command": "node", "args": ["/pfad/zu/plotstudio/dist/engine/mcp-stdio.js"]`.

## Werkzeuge

| Werkzeug | Zweck |
|---|---|
| `get_document`, `render_preview` | Entwurf lesen und als Bild ansehen (auch mit echtem Messerweg) |
| `list_fonts`, `list_materials` | Schriften und Materialien. Schriften für den Stift stehen unter `pen` und gehören mit `add_text` auf eine Ebene mit der Aktion `pen` |
| `add_qr` | QR-Code für Text, Link oder WLAN |
| `set_job` | Material, Blattgröße, Matte, Spiegeln, Entgittern, Passermarken, Farbe für Farbe (`separate`) mit Passkreuzen (`colorMarks`), Reststück (`scrap`). `remember` merkt sich Kraft und Tempo für dieses Material |
| `add_text`, `add_shape`, `add_path`, `import_file` | Inhalte anlegen oder importieren |
| `create_tshirt` | T-Shirt aus einer Vorlage oder Namen und Nummern für ein Team, mit einer Ebene je Folie |
| `motifs` | Motive in der Sammlung suchen und einfügen, eigene Motive merken (`own: save`), auflisten (`own: list`) und einfügen |
| `text_on_line` | Text an eine Linie oder Form setzen |
| `create_labels` | Etiketten und Schilder aus fertigen Motiven oder aus einem eigenen Projekt, als neuer Druckbogen |
| `create_box` | Schachtel zum Falten und Kleben nach Innenmaßen, auf Wunsch mit Muster und Namen bedruckt (`print`), ein neues Projekt je Bogen |
| `create_banner` | Girlande aus Buchstaben oder Wimpeln zum Aufhängen, ein neues Projekt je Bogen, nach Farben sortiert |
| `create_puzzle` | Puzzle als Rechteck, Kreis, Herz oder Motiv, auf Wunsch mit Foto (`photo`), Rahmen oder zweiter Lage, ein neues Projekt je Bogen |
| `create_stickers` | Stickerbogen aus eigenen Bildern: Schnittlinie um jedes Motiv (oder eckig, rund), weißer Rand, platzsparend angeordnet mit Passermarken, auf Wunsch ein ganzer Bogen (`fill`). Zeigt ein Bild oder eine PDF mehrere Motive, wird jedes ein Sticker (`apart`), aufgedruckte Strichellinien verschwinden. Zum Abziehen oder einzeln je nach `material`, ein neues Projekt je Bogen |
| `create_cards` | Karten aus eigenen Bildern (im Seitenverhältnis der Karte, ohne Beschnitt, der entsteht von selbst) mit Druckbogen und Passermarken, auf Wunsch mit Rückseite (`back` je Karte oder für alle, oder `backPattern`), ein neues Projekt je Bogen |
| `split_design` | Großes Motiv auf mehrere Bögen teilen, je Bogen ein neues Projekt |
| `edit_objects`, `edit_text`, `delete_objects` | Ändern und löschen. `penFill` malt eine Fläche mit dem Stift aus, `stones` besetzt sie mit Strasssteinen, `set` und `remove` darin setzen oder entfernen einzelne, auch in anderen Größen, `color` und `paint` färben, `circles` macht normale Kreise daraus. Wie viele Steine welcher Größe und Farbe gebraucht werden, steht in `get_document` unter `stonesToBuy` |
| `edit_letters` | Einzelne Buchstaben eines Textes verschieben, vergrößern, drehen oder färben. Ein Buchstabe in anderer Farbe kommt auf eine Ebene dieser Farbe, der Text bleibt mit `edit_text` änderbar |
| `create_stone_test` | Bogen mit fünf Lochgrößen, um das passende Loch für die Steine zu finden |
| `combine`, `offset_outline`, `cut_allowance`, `arrange` | Verschmelzen, Konturen, Schnitt kleiner oder größer als die Naht einer Stickerei, Ausrichten, Raster, Platz sparen |
| `set_layer` | Ebenen, ihre Aktion und ob ihre Folie glitzert (`finish`) |
| `check_job` | Prüfung samt Reparaturen und Zeitschätzung |
| `test_cut`, `start_cut` | Schneiden, **nach Bestätigung im Fenster**. Der Testschnitt geht einzeln, grob oder fein vergleichend und an jeder Stelle. Farbe für Farbe braucht `start_cut` die Ebene (`layer`), mit `objects` schneidet es nur einzelne Objekte |
| `test_advice` | Nächste Werte aus dem Ergebnis eines Testschnitts vorschlagen |
| `machine_status`, `control_job` | Zustand, Anhalten, Abbrechen |
| `projects` | Projekte auflisten, öffnen, neu beginnen. Mit `discard` räumt der Assistent Projekte weg, die er gerade selbst angelegt hat und die niemand geändert hat; alle anderen löschst nur du. Alle Werkzeuge arbeiten im vordersten Tab. Wechselst du ihn, ändert der Assistent erst wieder etwas, wenn er den neuen Entwurf gelesen hat |
| `project_file`, `undo` | Speichern, Exportieren (SVG, Druckbogen als PDF), Öffnen, Rückgängig |
| `report` | Angaben zu Plotter und System für eine Fehlermeldung |

## Sicherheit

- Jeder Schnitt durch die KI öffnet eine Rückfrage. Ändert sich der Entwurf nach der Anfrage, verfällt sie. Ohne offenes Fenster wird nicht geschnitten.
- In den Einstellungen lässt sich das Schneiden durch die KI ganz sperren oder ohne Rückfrage erlauben. Die KI selbst kann diese Einstellung nicht ändern.
- Fortsetzen nach einer Pause geht nur im Fenster.
- Der Server ist nur vom eigenen Rechner erreichbar und weist fremde Webseiten ab. Andere Benutzerkonten desselben Rechners könnten ihn erreichen, auf geteilten Rechnern also bedenken.
- Einzige Ausnahme ist „Per Foto“: Solange dieses Fenster offen ist, nimmt PlotStudio im Heimnetz genau ein Bild an, unter einer geheimen Adresse, die nur im QR-Code steht. Sonst ist dort nichts erreichbar.
- Die KI darf über Pfade nur `.svg`, `.dxf`, `.pdf`, `.studio3`, `.studio`, `.png`, `.jpg` und `.plotstudio` lesen und nur `.plotstudio` und `.svg` schreiben.
