# Recherche: Was eine gute Plottersoftware ausmacht

Stand: Dezember 2026. Grundlage sind Websuchen (Zusammenfassungen, nicht jede Seite vollständig gelesen) und der Quellcode von inkscape-silhouette.

## Was es gibt

| Software | Stärken | Lücken |
|---|---|---|
| Silhouette Studio | Alles aus einem Guss, passt zur Maschine | Kein Linux. SVG-Import erst ab der kostenpflichtigen Designer-Version, automatische Entgitterlinien erst in Business [1][2] |
| Profi-Software (VinylMaster, SignMaster, Easy Cut Studio) | Konturschnitt, Verschweißen, Nesting, viele Maschinen [3] | Kostenpflichtig, auf Schilderwerkstätten zugeschnitten, in den Quellen kein Linux erwähnt |
| inkscape-silhouette | Frei, unterstützt die Cameo 4 unter Linux [4] | Erweiterung mit einem großen Formular, keine Materialführung und keine Prüfung |
| robocut | Freies, eigenständiges Programm [5] | Alt, für frühere Maschinen gemacht |

## Woran Projekte scheitern

- **Spiegeln vergessen** ist bei Flexfolie der meistgenannte Anfängerfehler [6]. → PlotStudio spiegelt bei Flexfolie von selbst und sperrt sonst den Schnitt.
- **Falsche Messerwerte.** Die Quellen widersprechen sich je nach Folienmarke deutlich [7][8]. Silhouette rät zum niedrigsten Wert, der sauber schneidet. → Startwerte plus Vergleichsschnitt statt blindem Vertrauen in Tabellen.
- **Messerversatz und offene Ecken.** Ein Schleppmesser läuft der Achse nach und braucht Versatz und Überschnitt [9]. → Beides ist voreingestellt.
- **Passermarken werden nicht erkannt**, meist wegen Druckrand, falscher Seitengröße oder Licht [10]. → Druckbogen in Originalgröße, Sperrzonen um die Marken.

## Daraus abgeleitete Grundsätze

1. **Zwei Zustände statt vieler Fenster:** Gestalten und Schneiden.
2. **Ebene = Aktion.** Schneiden, Perforieren, Zeichnen oder nur Drucken.
3. **Die Software denkt mit.** Jeder Hinweis bringt, wenn möglich, die Reparatur gleich mit.
4. **Nichts Wesentliches kostet extra.**
5. **Die Maschine bleibt beim Menschen.** Eine KI darf gestalten, der Schnitt braucht ein Ja.

## Zum Maschinenprotokoll

Die Cameo 4 spricht GPGL (Textbefehle, 1/20 mm, Vorschubachse zuerst). Vorlage waren die Befehlsliste und der Ablauf aus [4]. PlotStudio sendet kleine Pakete und wartet jeweils auf „bereit“, damit Anhalten und Abbrechen greifen.

Die Materialwerte für Flexfolie und Karton lehnen sich an [7][8] an. Die übrigen sind begründete Schätzungen und müssen sich an der Maschine noch beweisen.

## Quellen

1. https://silhouetteamerica.freshdesk.com/support/solutions/articles/35000209778
2. https://www.silhouetteschoolblog.com/2016/11/silhouette-studio-designer-edition-vs.html
3. https://www.sourceforge.net/software/compare/EasyCut-Pro-vs-Vinyl-Express-LXI
4. https://github.com/fablabnbg/inkscape-silhouette
5. https://github.com/alpharesearch/robocut
6. https://www.printablepress.com/how-to-mirror-heat-transfer-vinyl/
7. https://www.gmcrafts.co.uk/silhouette-cameo-4-cut-settings
8. https://www.proworldinc.com/media/pdf/siser-cutter-settings-2023.pdf
9. https://support.uscutter.com/support/solutions/articles/153000143426-blade-offset
10. https://silhouetteamerica.freshdesk.com/support/solutions/articles/35000209051
