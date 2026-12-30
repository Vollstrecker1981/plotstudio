# PlotStudio design guide

How PlotStudio looks, sounds and behaves, for anyone who adds to it, person or AI.
The values live in [`src/app/styles.css`](src/app/styles.css). If this page and the code disagree, the code is right and this page needs a fix.

## Idea

PlotStudio is a workbench. In the middle lies the cutting mat, true to scale, with the design on it. Everything else steps back.

The people who use it make stickers, shirts and cards at home. They know their craft, not the technology, and a mistake costs them material.

**The most important rule: the window must not get cluttered.** Before you add a control, check in this order:

1. Can PlotStudio decide it by itself?
2. Does it fit into a control that is already there?
3. Can it appear only when it matters, for example for the chosen object or material?
4. Can it go under “More”, into a menu or into the settings?

Only then does it get a permanent place.

## Layout

- **Top bar:** projects as tabs on the left, the cutter and its holders on the right.
- **Left rail** (53 px): tools, only while designing.
- **Middle:** mat and rulers. It is the largest area and stays in place when you switch.
- **Right panel** (316 px): **Design** changes the project, **Make** checks and starts it. The start button always sits at the bottom of Make.
- **Dialogs** are for a task with a beginning and an end, such as making labels or a box. They show a preview that follows every change.

## Colour

Green comes from the cutting mat, magenta from the print trade, where cut lines are drawn in it. Always use the variables, never the hex value: they change with the dark view and with the colour a person has chosen for the mat.

| Variable | Light | Dark | Use |
|---|---|---|---|
| `--mat` | `#2f6b5e` | `#24564b` | the mat, controls that are on |
| `--mat-soft` | `#e0ede9` | `#23433b` | quiet background for something active |
| `--accent` | `#2f6b5e` | `#7cc9b2` | green that has to be readable on a panel |
| `--cut` | `#d6006d` | `#ff4d9e` | the start button, deleting and cancelling, errors, what is not saved |
| `--sel` | `#1769e0` | `#6aa5ff` | selection, handles, guides, keyboard focus |
| `--fold` | `#0077c8` | `#5cb6f2` | fold lines in previews |
| `--ok` | `#1a7a50` | `#63cf9b` | ready, done |
| `--warn` on `--warn-bg` | `#8f5600` on `#fff3dc` | `#ffc46b` on `#3b2d12` | look at this before you start |
| `--ink`, `--muted` | `#16211f`, `#54635f` | `#e6edeb`, `#9db0ab` | text, secondary text |
| `--panel`, `--field` | `#fff`, `#eef2f1` | `#1b2422`, `#283330` | panels, fields and buttons |
| `--desk`, `--line` | `#dbe2e0`, `#d8dfdd` | `#111816`, `#33403d` | around the mat, dividing lines |

- Magenta is rare. One start button per view, nothing else that loud.
- Blue is the tool speaking, not the design: whatever is blue on the mat will not be cut.
- Objects keep the colour of their layer, so that people recognise their vinyl.
- Never tell something by colour alone. Add a word, a symbol or a shape.
- Text needs a contrast of at least 4.5 : 1, in both views.
- Paper stays light in the dark view, because real paper does.

## Type

Hanken Grotesk, 14 px with a line height of 1.45, figures of equal width. The other fonts in the app are for people's designs, not for the interface.

| Size | Weight | Use |
|---|---|---|
| 20 px | 700 | dialog titles |
| 14 px | 680 | section headings |
| 14 px | 400, buttons 550 | normal text |
| 13 px | 400 | notes in `--muted` |
| 11.5 px | 400 to 500 | short additions, never a sentence someone has to read |

Capital letters only where the language wants them. No labels in all caps, no headline above a headline.

## Shape and space

- **Corners:** 8 px for buttons and fields, 10 to 12 px for grouped areas and menus, 16 px for dialogs. Round only for dots, handles and badges.
- **Space:** 8 to 10 px within a group, 14 to 16 px around a section, 24 px at the sides of a dialog.
- **Height:** 34 px for buttons and fields, more for the main steps.
- **Shadow** only for what floats: menus, dialogs, the zoom button. Panels are divided by a line.
- **Icons:** [Lucide](https://lucide.dev), 18 px, stroke 1.75. An icon without a word needs an `aria-label` and a hint.

## Controls

Use what is in [`controls.tsx`](src/app/controls.tsx) before you build something new.

| Button | Class | Use |
|---|---|---|
| magenta | `go` | starts the cutter |
| dark | `primary` | the main step in a dialog, at most one |
| grey | none | everything else |
| magenta text | `danger` | takes something away or stops it |
| underlined | `link` | a side path |

- Number fields accept “120/2” and a comma or a point. Lengths are stored in millimetres and shown in the chosen unit.
- A control that makes no sense right now is not there. One that will make sense in a moment is disabled and says why.
- Everything works with the keyboard, and the focus is always visible.
- Everything can be undone. Ask first only when it cannot, or when a machine starts to move.

## Movement

Only to show what changed, for 0.1 to 0.2 seconds. Nothing moves to decorate, nothing fades in on opening. `prefers-reduced-motion` switches it off.

While the cutter works, the picture follows the machine. It never shows more than has been sent.

## Words

- Say what someone sees on the table, not how it works inside: “Weeding box”, not “offset frame”.
- A button says what happens: “Draw the parts”, not “OK”.
- Short sentences, spoken to directly. German uses “du”, French “vous”, Spanish “tú”.
- An error says what is wrong and what to do now. It does not apologise and blames nobody.
- Warn before material is lost, and only then. Too many warnings are read by no one.
- Do not promise what has not been tried on a real machine. Say so instead.
- Every text exists in English, German, French and Spanish. `npx vitest run test/i18n.test.ts test/i18n-es.test.ts` names what is missing.

## Check before you finish

- [ ] Light and dark view, and one other colour for the mat
- [ ] A small window (about 1000 × 700) and a large one
- [ ] German, French and Spanish: their words are longer than the English ones
- [ ] Keyboard only
- [ ] An empty project and one with several hundred objects
- [ ] Does it need all of its controls?
