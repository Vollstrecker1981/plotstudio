# PlotStudio

**Le studio de découpe pour traceurs Silhouette sous Linux et sur Mac, et à l’essai sous Windows.** Concevez, vérifiez, découpez, et laissez un assistant IA vous aider si vous voulez. Libre et open source, en anglais, en allemand, en français et en espagnol.

[Deutsch](README.de.md) · [English](README.md) · [Español](README.es.md)

## Télécharger

| Linux | Mac | Windows |
|---|---|---|
| [**AppImage**](https://github.com/Vollstrecker1981/plotstudio/releases/download/v0.23.1/PlotStudio-0.23.1-x86_64.AppImage), tous les systèmes | [**Apple silicon (puce M)**](https://github.com/Vollstrecker1981/plotstudio/releases/download/v0.23.1/PlotStudio-0.23.1-mac-apple-silicon.dmg) | [**Version d’essai**](https://github.com/Vollstrecker1981/plotstudio/releases/download/v0.23.1/PlotStudio-0.23.1-windows.exe) |
| [**.deb**](https://github.com/Vollstrecker1981/plotstudio/releases/download/v0.23.1/PlotStudio-0.23.1-amd64.deb), Debian, Ubuntu, Mint | [**Intel**](https://github.com/Vollstrecker1981/plotstudio/releases/download/v0.23.1/PlotStudio-0.23.1-mac-intel.dmg) | |

Premier démarrage : [Linux](#installer) · [Mac](#mac-nouveau) · [Windows](#windows-version-dessai). Les anciennes versions sont sur la [page des versions](../../releases).

![Création](docs/img/en/design.jpg)

> **Version 0.24.0.** Jusqu’à 0.1.6, le programme s’appelait « Klinge ». Éprouvé sur une vraie Cameo 4 : découpe par USB et Bluetooth, tests de découpe, dessin au stylo, plusieurs couleurs, chutes, autocollants imprimés avec repères d’alignement, pause et annulation, et pilotage par un assistant IA. Pas encore confirmés sur cette machine : les fonctions t-shirt avec du vrai flex et une presse, la sublimation, les boîtes imprimées, les guirlandes, les puzzles, les cartes, les gabarits pour strass, le passage du stylo à la lame et le pliage des boîtes dans du vrai carton. Faites un test de découpe sur une chute à chaque nouveau matériau et restez à côté de la machine. Les retours sont très bienvenus.

## PlotStudio en vidéo

[![Découvrez PlotStudio : l’essentiel en un peu plus d’une minute](https://i.ytimg.com/vi/VTfmuTpo834/maxresdefault.jpg)](https://www.youtube.com/watch?v=VTfmuTpo834)

**[Découvrez PlotStudio : l’essentiel en un peu plus d’une minute](https://www.youtube.com/watch?v=VTfmuTpo834)**

Par thème, une minute chacun :

| [![Votre image sur un t-shirt foncé](https://i.ytimg.com/vi/iTKNPs4d1Y0/maxresdefault.jpg)](https://www.youtube.com/watch?v=iTKNPs4d1Y0) | [![Vos propres autocollants](https://i.ytimg.com/vi/uahxPxLw1ME/maxresdefault.jpg)](https://www.youtube.com/watch?v=uahxPxLw1ME) | [![Gabarit pour strass](https://i.ytimg.com/vi/p-s56y5rmM8/maxresdefault.jpg)](https://www.youtube.com/watch?v=p-s56y5rmM8) |
|:-:|:-:|:-:|
| [Votre image sur un t-shirt foncé](https://www.youtube.com/watch?v=iTKNPs4d1Y0) | [Vos propres autocollants](https://www.youtube.com/watch?v=uahxPxLw1ME) | [Gabarit pour strass](https://www.youtube.com/watch?v=p-s56y5rmM8) |

Nouveau : [Sept façons de créer votre t-shirt](https://www.youtube.com/watch?v=J8s--nrKCGc), en deux minutes (en anglais).

Les vidéos sont en anglais. Retrouvez-les sur la [chaîne YouTube](https://www.youtube.com/@PlotStudio-software).

## Ce que PlotStudio sait faire

| | |
|---|---|
| **Projets** | Page d’accueil avec aperçus et plusieurs projets en onglets, chacun avec son propre historique d’annulation. Tout est enregistré pour vous |
| **Création** | Texte dans toutes les polices installées (les lettres cursives sont soudées automatiquement, texte sur un arc, une vague, un cercle ou une ligne quelconque), formes, outil plume, édition des nœuds, soudure, soustraction, contours décalés, alignement et guides magnétiques. Tirez vers la droite pour sélectionner ce qui est entièrement dans le cadre, vers la gauche pour tout ce qu’il touche. Unités en mm, cm ou pouces, et le tapis dans votre couleur. Les lettres se déplacent, s’agrandissent, se tournent et se colorent une par une, et le texte reste modifiable. Un bouton montre le motif comme film, même pailleté, avec la ligne de coupe par-dessus |
| **T-shirts** | Dix-huit modèles, de l’enterrement de vie de jeune fille au club de foot : changez le texte, le motif et les couleurs et voyez le dessin à taille réelle sur le t-shirt. Noms et numéros de toute une équipe depuis une liste, aussi en flex sans tapis depuis le rouleau. Les flex qui se chevauchent peuvent être découpés pour que le t-shirt reste souple, et un guide vous accompagne au pressage. Les images imprimées aussi : PlotStudio retire un fond uni, vous corrigez d’un clic, et avec un film blanc pour sublimation elles vont sur les t-shirts foncés |
| **Motifs** | Environ 1450 motifs à rechercher en anglais et en allemand, en une ou plusieurs couleurs. Vous pouvez aussi les utiliser sur ce que vous vendez. Conservez vos propres motifs avec leur taille, leurs couleurs et leurs strass, et retrouvez-les dans chaque projet |
| **Autocollants** | Déposez vos propres images, autant que vous voulez, et obtenez une planche prête à imprimer et à découper. PlotStudio retire un fond uni, trace la ligne de découpe autour de chaque image et les tourne pour économiser le papier. Une image qui contient plusieurs motifs est séparée, même depuis un PDF. Choisissez la taille, le bord blanc et le nombre de chacun, ou remplissez la feuille. Pour les autocollants ronds et carrés, vous choisissez le cadrage à la souris. Découpe à décoller, ou de part en part, à l’unité. Les dessins SVG fonctionnent aussi, de même pour les cartes et les puzzles |
| **Étiquettes et panneaux** | Tapez une liste, choisissez vos motifs et obtenez une feuille à imprimer et à découper, en couleur ou pour imprimantes noir et blanc. 94 motifs, de la simple étiquette avec trou aux étiquettes pour bocaux, bouteilles, pots d’herbes et bacs du jardin, chacun en quantité libre. Ou remplissez un projet à vous depuis une liste |
| **Guirlandes** | Tapez un texte et accrochez-le : lettres seules ou fanions avec lettres à coller, avec des trous ou un rabat pour la ficelle. Tout est placé pour pendre droit, même les points d’un Ä tiennent, et les pièces sont triées par couleur sur les feuilles. L’idée vient de [Snip & String](https://snip-and-string.com/), un générateur de guirlandes pour le navigateur |
| **Boîtes** | Seize types à plier : boîte à rabats, boîte avec couvercle, boîte à toit, boîte sac sans colle, boîte coussin, boîte explosive, boîte polygone, boîte tiroir, boîte ronde, petite maison, pyramide, petit panier, étui à cartes, boîte à nœud, boîte cœur et sac cadeau. Tapez la taille, ajoutez une fenêtre, et les pièces se posent sur votre feuille avec lignes de découpe et de pliage. Imprimez-y un motif et un nom si vous voulez |
| **Puzzles** | Rectangle, cercle, cœur ou n’importe quel motif, avec des emboîtements classiques, fantaisie ou anguleux. Avec votre propre photo en impression et découpe, un cadre ou une double épaisseur. Chaque ligne n’est découpée qu’une fois, et les grands puzzles se répartissent sur plusieurs feuilles |
| **Strass** | Transforme textes, formes et lignes en gabarits pour strass thermocollants : une rangée, rempli ou sur le contour, en cinq tailles ou avec un diamètre libre en mm. Les strass peuvent avoir des couleurs, tous ensemble ou un par un. PlotStudio compte les strass et le texte reste modifiable. Les strass que vous avez chez vous se conservent avec nom, taille et couleur. Vous pouvez poser, déplacer et supprimer les strass un par un, même en plusieurs tailles sur un même gabarit. La liste de commande par taille et couleur s’enregistre en PDF, et les strass se convertissent en simples cercles. Une petite feuille d’essai trouve le trou adapté à vos strass. Pas encore éprouvé avec du vrai film pour gabarit |
| **Cartes** | Cartes à jouer, jeux de paires, cartes de visite ou formats libres à partir de vos images, avec coins arrondis et feuille à imprimer munie de repères d’alignement. Avec un verso si vous le souhaitez, commun ou propre à chaque carte. Une feuille de mesure corrige l’imprimante qui décale les deux faces |
| **Pochoirs** | Des ponts maintiennent l’intérieur des a, e et o en place, d’un simple interrupteur |
| **Import** | SVG, DXF, PDF, PNG, JPG et projets Silhouette Studio (`.studio3`, sauf les protégés), avec leurs plis en pointillés, leurs lignes de trous et leurs lignes sans découpe. Le texte d’un SVG reste modifiable. Un PDF garde sa taille réelle et, s’il a plusieurs pages, vous en choisissez une. Les images sont vectorisées en forme, en bord extérieur ou avec un calque par couleur de vinyle. Depuis Inkscape, une entrée du menu Extensions envoie le dessin ou la sélection directement à PlotStudio (à installer dans Réglages, Général) Un fichier de broderie (DST) apporte la première couture d’un appliqué comme ligne de découpe et la broderie comme repère, et la découpe peut être plus petite ou plus grande que la couture. |
| **Plusieurs couleurs** | Découpez couleur par couleur, avec des croix de repérage assorties sur chaque vinyle pour les superposer exactement |
| **Économiser le matériau** | Indiquez où se trouve votre chute : dessinez-la sur le tapis, laissez le traceur rejoindre ses coins, lame relevée, ou photographiez le tapis avec votre téléphone : scannez un QR code et la photo arrive dans PlotStudio, qui trouve les pièces, même de travers. Plus des grilles, le remplissage d’une feuille et l’imbrication par forme réelle avec l’espacement de votre choix. La feuille peut être un peu plus grande que le tapis |
| **Découpe** | 19 matériaux avec des valeurs de départ, les bons réglages peuvent être conservés, vos propres matériaux, cadre d’échenillage et découpes d’aide, perforation, passages multiples, repères d’alignement pour l’impression et la découpe |
| **Grands dessins** | Les stickers muraux et les lettrages plus larges que votre tapis sont répartis sur plusieurs feuilles, avec les joints dans les vides quand c’est possible |
| **Écrire et dessiner** | Avec un stylo dans le traceur : sept polices faites d’un seul trait pour cartes et enveloppes, formes coloriées avec des lignes, des hachures croisées ou des anneaux. Le dessin et la découpe se font dans un seul travail |
| **Autocollants imprimés** | Chargez une image, PlotStudio trace la ligne de découpe autour, imprime les repères d’alignement et découpe en les suivant. Si votre imprimante réduit la page, mesurez-la une fois et chaque découpe tombe juste. La sublimation imprime et découpe en miroir en même temps. La feuille à imprimer s’enregistre aussi en PDF à taille réelle, avec son verso, pour l’imprimer ailleurs |
| **QR codes** | Pour des liens ou votre Wi-Fi, prêts à découper |
| **Retouches** | Découpez à nouveau des pièces isolées, calibrez une fois pour toutes la position sur le tapis et votre imprimante |
| **Éviter les erreurs** | Un contrôle avant chaque découpe avec des réparations en un clic : miroir oublié, dessins à côté du matériau, chevauchements, lignes doublées, pièces trop petites |
| **Test de découpe** | Un carré, ou une comparaison de plusieurs réglages. Cliquez sur le meilleur carré et PlotStudio reprend ses valeurs |
| **Aperçu** | Le vrai trajet de la lame en animation, avec une durée estimée |
| **IA (MCP)** | Un assistant travaille en direct dans le même dessin. La lame ne bouge qu’après votre confirmation dans la fenêtre |

![T-shirts](docs/img/en/shirts.jpg)

![Boîtes](docs/img/en/boxes.jpg)

![Guirlandes](docs/img/en/banner.jpg)

![Puzzles](docs/img/en/puzzle.jpg)

![Strass](docs/img/en/stones.jpg)

![Cartes](docs/img/en/cards.jpg)

![Autocollants](docs/img/en/stickers.jpg)

![Étiquettes et panneaux](docs/img/en/labels.jpg)

![Découpe](docs/img/en/cut.jpg)

![Dessin au stylo d’un immeuble d’angle](docs/img/pen-drawing.jpg)

*Dessiné au stylo sur une Cameo 4, depuis un Mac Intel par Bluetooth. Dessin et photo : Muted-Ad-6499 sur Reddit, avec autorisation.*

## Installer

Les fichiers se trouvent [en haut de cette page](#télécharger). Pour Mac et Windows, voir [plus bas](#mac-nouveau). Sous Linux, prenez l’AppImage en cas de doute.

**AppImage :** rendez le fichier exécutable (clic droit, Propriétés) et lancez-le. Pour que PlotStudio atteigne le traceur par USB, exécutez ceci une fois, puis rebranchez le câble USB :

```bash
echo 'SUBSYSTEM=="usb", ATTR{idVendor}=="0b4d|3844", TAG+="uaccess", MODE="0660", GROUP="lp"' | sudo tee /etc/udev/rules.d/70-plotstudio.rules && sudo udevadm control --reload && sudo udevadm trigger
```

**`.deb` :** installez-le et lancez-le, l’accès USB est déjà en place.

### Mac (nouveau)

Prenez le `.dmg` avec `apple-silicon` pour un Mac à puce M, ou `intel` pour un plus ancien. Il faut macOS 13 ou plus récent. Ouvrez le fichier et glissez PlotStudio dans Applications.

**PlotStudio n’est ni signé ni vérifié par Apple**, car cela exige un compte développeur payant. Votre Mac refuse donc le premier démarrage. Pour l’autoriser une fois :

1. Lancez PlotStudio et fermez l’avertissement avec **Terminé**, pas avec « Placer dans la corbeille ».
2. Ouvrez **Réglages Système, Confidentialité et sécurité** et faites défiler vers le bas.
3. Cliquez sur **Ouvrir quand même** à côté de PlotStudio et confirmez.

Ne le faites qu’avec un fichier de [cette page](../../releases). Tout le code source est ouvert, vous pouvez donc aussi compiler l’application vous-même.

L’application est compilée et lancée automatiquement sur de vrais Mac, et **un premier travail a été dessiné et découpé depuis un Mac** : par Bluetooth, sur une vraie Cameo 5 Alpha. Un dessin au stylo a aussi été réalisé sur une Cameo 4 depuis un Mac Intel sous macOS 13 (Ventura), par Bluetooth. Une première découpe sur une Portrait 4 sous macOS 27 a aussi été signalée. L’USB sur Mac et les autres modèles ne sont pas encore confirmés. Branchez le traceur en USB ou, nouveauté, par Bluetooth : ouvrez les réglages, **Rechercher le traceur**, et autorisez l’accès quand macOS le demande. Il n’y a rien à appairer dans les Réglages Système. Quittez Silhouette Studio d’abord et [dites-nous ce que cela a donné](https://github.com/Vollstrecker1981/plotstudio/issues).

### Windows (version d’essai)

Prenez `PlotStudio-…-windows.exe` et ouvrez-le. Il n’est pas signé, Windows affiche donc un avertissement : cliquez sur **Informations complémentaires**, puis sur **Exécuter quand même**.

L’application est installée et lancée automatiquement sur un vrai Windows, mais **personne n’a encore signalé de découpe depuis Windows**. Branchez le traceur en USB, le Bluetooth n’y fonctionne pas pour l’instant. Aucun pilote à changer, mais fermez d’abord Silhouette Studio. Si vous avez remplacé le pilote avec Zadig pour un autre programme, PlotStudio le remarque et explique comment le remettre. Commencez par un seul carré de test sur une chute et [dites-nous ce que cela a donné](https://github.com/Vollstrecker1981/plotstudio/issues).

### Mises à jour

PlotStudio demande une fois par jour à GitHub s’il existe une version plus récente et affiche une indication en haut à droite. Il n’installe rien tout seul, et vous pouvez désactiver cela dans Réglages, Apparence.

### Depuis les sources

Il vous faut Node.js 22.13 ou plus récent.

```bash
npm ci
```
```bash
npm run build
```
```bash
npm start
```

PlotStudio s’ouvre alors dans votre navigateur. `npm run app` lance la fenêtre de l’application à la place. Sans machine, vous pouvez tout essayer avec `npm start -- --simulator`.

## Votre premier autocollant en cinq étapes

1. Tapez un texte (touche `T`) ou glissez un fichier dans la fenêtre.
2. Passez à **Fabriquer** en haut à droite et choisissez votre matériau.
3. Si une indication s’affiche au-dessus du bouton, corrigez-la d’un clic.
4. Posez le matériau sur le tapis et chargez le tapis dans le traceur.
5. Faites un **test de découpe**, puis découpez.

## Traceurs

| Modèle | État |
|---|---|
| **Cameo 4** | éprouvé sur la vraie machine, par USB et Bluetooth. Dessin au stylo dans un support imprimé en 3D : cliquez sur le porte-outil en haut et choisissez « Stylo ». Un dessin a été réalisé par Bluetooth depuis un Mac Intel |
| **Cameo 5 Alpha** | confirmé par un utilisateur avec la version 0.8 par USB : découpe de plusieurs matériaux et dessin au stylo. Par Bluetooth depuis un Mac : dessin au stylo à bille et découpe de papier cartonné avec l’AutoBlade |
| **Cameo 3** | confirmé par un utilisateur avec la version 0.8.1 par Bluetooth : découpe de vinyle avec la lame automatique, aussi sur le tapis A4 de Silhouette (réglé sur 30,5 × 30,5 cm) |
| **Cameo 4 Plus** | test de découpe réussi par un utilisateur par USB (papier 80 g, force 5, vitesse 8) |
| **Cameo 4 Pro** | confirmé par un utilisateur avec la version 0.22 par USB : repères détectés et motif découpé sur une feuille de 24 × 24 pouces. En Bluetooth, la connexion se coupe encore pendant la découpe : utilisez l’USB |
| **Portrait 4** | confirmé par la communauté depuis un Mac sous macOS 27 en Bluetooth : papier fin découpé avec l’AutoBlade à la profondeur 2 |
| Cameo 5, 5 Plus, 5 Alpha Plus, Cameo Pro MK-II, Portrait 3 | configurés d’après des notes publiées, pas encore essayés sur une vraie machine |
| Cameo 1 et 2, Portrait 1 et 2 | pas encore pris en charge |

PlotStudio reconnaît le modèle quand vous le branchez et règle la largeur, les tapis et les commandes en conséquence.

**Vous avez un modèle qui n’a pas encore été essayé ?** Faites la première découpe sur une chute, restez à côté de la machine et [dites-nous ce que cela a donné](https://github.com/Vollstrecker1981/plotstudio/issues). C’est ce que vous pouvez faire de plus utile pour ce projet.

Pour le Bluetooth, choisissez **Rechercher le traceur** dans les réglages, inutile de l’appairer d’abord. Si la machine refuse la connexion directe, PlotStudio montre comment l’appairer. Un petit tapis (A4) peut maintenant être choisi sur une Cameo aussi. Les deux sont nouveaux et pas encore confirmés sur une vraie Cameo. Si la découpe est décalée avec le petit tapis, choisissez 30,5 × 30,5 cm et A4 comme taille : cela a fonctionné sur une Cameo 3.

## Brancher une IA

Lancez PlotStudio et exécutez ceci une fois dans Claude Code :

```bash
claude mcp add --transport http plotstudio http://127.0.0.1:4747/mcp
```

Essayez ensuite : *« Fais 12 autocollants ronds, 4 cm de diamètre, avec “Confiture de mamie” sur un arc. »* Autres programmes et tous les outils : [docs/MCP.md](docs/MCP.md) (en allemand).

## Plus

- [Recherche : ce qui fait un bon logiciel de découpe](docs/RECHERCHE.md)
- [Plan, structure et feuille de route](docs/PLAN.md)
- [Guide de style, pour celles et ceux qui participent](DESIGN.md) (en anglais)

PlotStudio est gratuit. S’il vous aide, vous pouvez [m’offrir un café](https://buymeacoffee.com/plotstudio). ☕

Licence : [GPL-3.0-or-later](LICENSE). Les motifs sont [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) de Microsoft sous licence MIT. Les textes des licences de tous les éléments fournis accompagnent chaque téléchargement, voir Réglages, Licences. Le format de fichier de Silhouette Studio a été décrit par [studio3svg](https://github.com/zaydmulani09/studio3svg) et [craft-libs](https://github.com/storytold/craft-libs). Le protocole des machines est connu grâce aux notes du projet [inkscape-silhouette](https://github.com/fablabnbg/inkscape-silhouette). PlotStudio est indépendant et n’est lié à Silhouette America d’aucune manière.
