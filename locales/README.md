# Translations

`messages.pot` holds the English texts. Each language has one file next to it, such as `es.po`. The build turns them into a module, PlotStudio itself never reads PO.

Only part of PlotStudio works this way so far. The other texts are still in the code and in `src/core/i18n/<language>/`.

## Translating

Open the file of your language in [Poedit](https://poedit.net) or a text editor.

- The note above each text says where it appears.
- Keep the names in braces, such as `{x}`. PlotStudio puts a value there. Their order may change.
- A text marked “needs work” (`fuzzy`) had its English changed. PlotStudio goes on showing the old translation until you have checked it, unless its values no longer fit. Then the text is English.
- A text without a translation appears in English.
- Saving the file is enough. To see it in PlotStudio, build it or run `npm run dev`.

## A new language

Save `messages.pot` as `<code>.po`, for example `it.po`, with `Language` and `Plural-Forms` in its header (Poedit fills in both). Add the line `X-Draft: yes` to the header until somebody with that mother tongue has checked the file. The settings then show “(draft)” behind its name. Run `npm run i18n` once: languages differ in their number of plural forms, and this sets it right.

Add the name of the language to `LANG_NAMES` in `src/core/i18n/index.ts`. `npm run typecheck` then lists what else it needs.

## Changing or adding a text in the code

1. Add it to `messages.pot`: a note (`#.`), an ID (`msgctxt`) and the English text. The ID never changes, the English may.
2. Run `npm run i18n`. It updates every `.po` file and lists what is missing or needs a review.
3. Use it: `msg('locate.right')` in the window, `message(lang, id)` elsewhere, `later(id)` for data that is shown later. The compiler checks the ID and its values.

Not covered yet: errors the engine throws reach the window as “German / English” and are still translated in `src/core/i18n/<language>/composed.ts`. “Objects extend past the material” is one of them, so its translation is in both places for now.

A text that depends on a number needs `msgid_plural`, and the number is called `{n}`.
