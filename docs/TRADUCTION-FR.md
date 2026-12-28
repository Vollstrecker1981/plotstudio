# Traduction française de PlotStudio

L'allemand et l'anglais restent dans le code, comme dans l'amont : `t('Deutsch', 'English')` dans
l'interface, messages `deutsch / english` côté moteur, objets `{ de, en }` dans les données.
Le français vit **à côté**, dans `src/core/i18n/fr/`, sans modifier les ~700 appels `t()` : un rebase
sur l'upstream ne produit pas de conflit, et une chaîne anglaise sans traduction reste en anglais
(jamais vide).

## Où se trouve quoi

| Fichier | Contenu |
|---|---|
| `src/core/i18n/index.ts` | `tr(lang, de, en)`, `trMsg(lang, « de / en »)`, `pick(lang, {de,en})`, `hasFrench()` |
| `fr/ui.ts` | libellés de l'interface et de la page téléphone (clé = texte anglais) |
| `fr/names.ts` | noms des données : matériaux, couleurs, modèles, boîtes, conseils |
| `fr/messages.ts` | messages d'erreur et d'information du moteur (clé = partie anglaise) |
| `fr/tpl.ts` | phrases à trous (`Version ${…} is out`) : `${…}` devient une regex |
| `fr/composed.ts` | phrases que le code assemble à l'exécution (préflight, pressage, noms de pièces) |
| `fr/disambig.ts` | homonymes anglais départagés par l'allemand (`Zurück/Back` = Retour, `Rücken/Back` = Dos) |
| `scripts/i18n-scan.mjs` | inventaire : `t()`, gabarits, messages bilingues, objets `{de,en}` |
| `test/i18n.test.ts` | couverture 100 %, zéro tutoiement, zéro unité impériale |

## Ajouter ou corriger une traduction

1. Ajouter la chaîne dans le code comme d'habitude : `t('Deutsch', 'English')`.
2. Lancer `node scripts/i18n-scan.mjs` : s'il affiche des chaînes non couvertes, le test
   `npx vitest run test/i18n.test.ts` échoue et les nomme (`fichier:ligne`).
3. Ajouter l'entrée `"English": "Français"` dans la table qui convient (ui/names/messages).
4. Relancer le test i18n, puis `npm run typecheck && npm test`.

Un homonyme anglais (« Design » = Création dans l'onglet, Motif pour un calque) va dans `disambig.ts`
sous la clé `allemand\u0000anglais`.

Après un `git pull upstream main`, le test i18n signale immédiatement toute phrase anglaise reformulée
en amont : il suffit de mettre à jour la clé dans la table.

## Ce qui reste à faire

- `README.fr.md` (le README n'existe qu'en anglais et en allemand).
- Traduire les docs internes (`docs/PLAN.md`, `RECHERCHE.md`, `MCP.md`) n'est pas prévu : elles sont
  pour les développeurs, en allemand, et changent à chaque version.
