# Portfolio de Léni Cabaret · Tableau de bord SISR

Portfolio professionnel de Léni Cabaret pour le BTS SIO option SISR (session 2027, AFTEC Rennes) et son poste en alternance chez Loste Tradi-France à Bédée. Publié sur GitHub Pages : [https://lenicabaret.github.io/](https://lenicabaret.github.io/).

Le site adopte une interface de **dashboard de supervision technique** (inspiration Grafana / Zabbix), accessible, sobre et dynamique.

---

## Structure du projet

```text
.
├── src/
│   ├── index.html            # Page d'accueil : tableau de bord (chiffres clés, alternance, projets, heatmap E5, Gantt, contact)
│   ├── e5.html               # Tableau de synthèse E5 officiel (22 réalisations, 6 compétences, galerie des captures, visionneuse)
│   ├── mini-si-albatros.html # Fiche projet détaillée Mini-SI Albatros (architecture, AD/GPO, Docker, PRA restic, incidents, retex)
│   ├── accessibilite.html    # Déclaration d'accessibilité (liée depuis le pied de page)
│   └── 404.html              # Page « introuvable »
├── assets/
│   ├── css/
│   │   ├── site.css          # Feuille de styles principale (variables CSS, mise en page, responsive, accessibilité)
│   │   ├── themes.css        # Les 14 thèmes
│   │   └── fx.css            # Effets : démarrage, palette de commandes, console, schéma réseau
│   ├── js/
│   │   ├── site.js           # Interactions : calcul de l'âge, animations, visionneuse de captures, formulaire
│   │   ├── themes.js         # Sélecteur de thèmes et fond animé
│   │   ├── fond-worker.js    # Fond animé dans un Web Worker
│   │   ├── fluide.js         # Fonds WebGL fluides (simulation de nimbra.me : fumée, rubans, caustiques), chargé à la demande
│   │   └── fx*.js            # Effets, console de l'accueil, schéma réseau Albatros
│   ├── fonts/                # Polices locales (Geist et Geist Mono en WOFF2)
│   ├── docs/                 # Documents téléchargeables (Tableau E5 .xlsx, rapport Sony Pictures .pdf)
│   └── img/                  # Logos, favicon, image de partage (og-portfolio.png) et captures des projets
│                             #   (mini-si/vignettes/ : miniatures 720 px de la galerie, pleine taille pour la visionneuse)
├── tools/
│   ├── build.py              # Script de build statique en Python 3 (standard library)
│   ├── controle/             # Contrôle en une commande (liens, axe, Lighthouse, débordements, captures)
│   ├── schemas/              # Source HTML/SVG du schéma réseau Mini-SI (mini-si-01.webp)
│   └── og/                   # Source HTML de l'image de partage (og-portfolio.png)
└── README.md                 # Documentation du projet
```

---

## Règles et principes de conception

- **Source de vérité :** Le tableau de synthèse officiel `assets/docs/tableau-synthese-e5-leni-cabaret.xlsx` ; les pages doivent dire la même chose que lui.
- **Calculs dynamiques :** L'âge est calculé dynamiquement en JavaScript à partir du 20/07/1998 (jamais écrit en dur). Les années de bénévolat sont également calculées depuis 2016.
- **Aucune donnée inventée :** pas de faux relevé, de ping, de courbe ni d'état « en direct » ; l'habillage tableau de bord n'affiche que des faits.
- **Confidentialité :** Aucun numéro de téléphone sur l'ensemble du site.
- **Accessibilité :**
  - Navigation au clavier complète (`:focus-visible` soigné, lien d'évitement).
  - Balisage sémantique (`<main>`, `<header>`, `<caption>`, `th scope="col"`).
  - Textes alternatifs (`alt`) sur toutes les images.
  - Respect strict des préférences utilisateur (`prefers-reduced-motion: reduce`).
- **Visionneuse d'images :** Basée sur la balise native accessible `<dialog>` avec gestion du clavier (Échap pour fermer, flèches gauche/droite pendant la consultation).
- **Responsive design :** Aucun débordement horizontal. Jusqu'à 940 px, les tableaux deviennent des fiches et la frise passe sous ses intitulés.

---

## Compilation et publication locale

Le build nécessite uniquement **Python 3** (sans aucune dépendance externe) :

```bash
py tools/build.py      # Windows (python3 tools/build.py ailleurs)
```

Le script réalise automatiquement :
1. Le nettoyage et la recréation de `dist/`.
2. La copie des pages HTML à la racine de `dist/`.
3. La copie du dossier `assets/` (en excluant les métadonnées internes comme `captures.json`).
4. L'injection sécurisée de la clé publique de production Web3Forms (`WEB3FORMS_KEY`).
5. La vérification automatisée de l'absence de numéros de téléphone.
6. Le contrôle d'intégrité de tous les liens et images relatifs référencés dans les pages.
7. La génération du fichier `dist/.nojekyll` pour GitHub Pages.

Une fois le build exécuté, ouvrez `dist/index.html` dans votre navigateur.

---

## Contour animé de la souris

La flèche et la main du curseur ont un contour néon animé (`assets/js/curseur.js`, chargé par `themes.js` sur les écrans avec souris). Animations reprises de Superviseur JER : Respiration (par défaut), Tour, Comète, Double trait, Arc-en-ciel, Battement, Grésillement, Étincelles, ou « Aucune » ; choix dans les paramètres d'affichage, mémorisé (`portfolio-curseur`). Curseur fixe si la case « Animations » est décochée, avec prefers-reduced-motion, en contraste élevé ou en couleurs forcées. Animation figée onglet caché, souris immobile depuis 10 s et pendant un défilement. Seul l'élément survolé reçoit l'image du moment ; la cadence baisse si recalculer son style est coûteux (grands conteneurs).

## Contrôle en une commande

Avant toute publication, depuis la racine du dépôt (Node.js 18 ou plus et Google Chrome installés) :

```bash
node tools/controle/controle.mjs
```

La première fois, le script installe ses dépendances dans `tools/controle/node_modules` (`npm ci` : playwright-core, axe-core, lighthouse, chrome-launcher, html-validate). Tout tourne dans Chrome sans fenêtre, lancé avec un rendu figé (sans GPU, couleurs sRGB, texte sans sous-pixels ; environ 5 minutes) :

1. build (`py tools/build.py`), puis un petit serveur local sur `dist/` qui répond comme GitHub Pages (404.html avec le statut 404, textes compressés en gzip, `Cache-Control: max-age=600`) ;
   validation HTML de chaque page de `dist/` (html-validate, règles du standard seulement : mêmes erreurs que le validateur du W3C) et métadonnées (`lang`, titre et description uniques, Open Graph complet avec image présente, adresse canonique et `og:url`, `noindex` sur la 404, `robots.txt` et `sitemap.xml` qui listent les pages hors 404 ; « 1 bis » à l'écran) ;
2. pour les 4 pages (accueil, E5, Mini-SI, page introuvable), en bureau 1366 px et en téléphone 390 px : statut HTTP, erreurs de la console (y compris celles du worker du fond, `fond-worker.js`), ressources en échec, axe (WCAG 2.2 A et AA), débordement horizontal, poids transféré au chargement (au-delà de 400 Kio : « à regarder ») ;
3. accueil : séquence de démarrage, titre en machine à écrire et curseur absents (texte final d'emblée) quand la case « Animations » est décochée ou avec prefers-reduced-motion, présents sinon (première visite), arrêtés aussitôt quand on décoche la case pendant les effets ; le titre est toujours lu en entier par un lecteur d'écran, jamais lettre par lettre (« 3 bis » à l'écran) ;
   de même, les titres de section « décryptés » (page Mini-SI) et les compteurs de l'accueil : coupés par la case ou prefers-reduced-motion, joués sinon, rendus aussitôt à leur texte ou valeur finale quand on décoche la case (« 3 ter » à l'écran) ;
4. liens internes (fichier présent et ancre `#…` présente dans la page visée) et liens externes ;
5. contraste (axe) sur les 4 pages dans chacun des 14 thèmes ;
6. fond animé visible, animations permises (canvas non masqué ; « 6 bis » à l'écran) : dans chacun des 14 thèmes sur l'accueil et en thème sombre sur les autres pages, le canvas doit exister, être visible, dessiner (plus de 10 pixels changent quand on le masque), bouger (plus de 10 pixels changent en 2 s) et ne produire ni erreur ni repli hors worker ; Contraste élevé, dont le fond est voulu noir uni et fixe, n'est pas soumis aux deux tests de pixels ; captures `fond-*.png`, jamais comparées puisqu'il bouge ;
7. Lighthouse bureau et téléphone : accessibilité 100 exigée, bonnes pratiques et SEO 90 ou plus (SEO non compté pour la 404, en `noindex`), performance 80 ou plus (entre 80 et 90 : simple avertissement, la mesure locale varie), CLS 0,1 au plus ;
   avant Lighthouse, « 6 ter » : chaque page parcourue en défilant, aucune image téléchargée plus de deux fois plus large que sa place à l'écran (et d'au moins 200 px : srcset/sizes à revoir) ;
   « 6 quater » : impression de l'accueil, de l'E5 et du Mini-SI en PDF A4 (`impression-*.pdf` dans le rapport, nombre de pages plafonné), et en média « print » sur la largeur utile d'une feuille : rien de plus large que la feuille, ni barre du haut, ni boutons de thème ou de retour en haut, ni palette, ni formulaire, ni fond, histogramme visible, captures jamais coupées entre deux pages (captures `impression-*.png`, comparées comme les autres) ;
8. captures pleine page (bureau, téléphone, visionneuse, palette de commandes, console, choix du thème, et une par thème), avec l'heure figée, le hasard rejoué à l'identique, les animations coupées et le fond dessiné en canvas masqué, pour qu'elles soient identiques d'une fois sur l'autre.

Le rapport daté est écrit dans `tools/controle/rapports/AAAA-MM-JJ_HHhMMmSS/` (`rapport.md`, `resultats.json`, `captures/`, dossier ignoré par git). La dernière ligne affichée est `BILAN : TOUT EST VERT` (code de sortie 0) ou `BILAN : ROUGE (n problème(s))` (code 1) ; les points « à regarder » n'empêchent pas le vert.

Options :

- `--rapide` : sans Lighthouse ni passage des 14 thèmes (fond vérifié en thème sombre sur l'accueil seulement ; environ 1 minute) ;
- `--sans-externes` : ne vérifie pas les liens vers d'autres sites ;
- `--comparer tools/controle/rapports/<rapport précédent>` : compare chaque capture pixel par pixel avec celles d'un rapport précédent (un pixel compte s'il change de plus de 2 niveaux sur un canal ; jusqu'à 10 pixels isolés tolérés) et range l'image des écarts (en rouge) dans `captures-ecarts/`. Une capture différente, ou présente d'un seul côté, rend le bilan ROUGE. Limite : le fond en canvas étant masqué dans les captures comparées, la transparence des panneaux y est comparée sur le fond uni du thème (le fond lui-même est vérifié à l'étape 6). Sert à prouver qu'une retouche du CSS ou du JavaScript ne change pas l'aspect : faire un contrôle avant, retoucher, puis un contrôle avec `--comparer`.

### Autres navigateurs et lecteur d'écran

Deux contrôles complémentaires, sans fenêtre, avec le même rapport daté dans `tools/controle/rapports/` et la même dernière ligne `BILAN : …` :

```bash
node tools/controle/node_modules/playwright-core/cli.js install firefox webkit   # une seule fois
node tools/controle/navigateurs.mjs      # Firefox et WebKit comparés à Chrome (environ 10 minutes ; --rapide : 2 minutes)
node tools/controle/lecteur-ecran.mjs    # lecteur d'écran simulé (environ 1 minute)
```

- `navigateurs.mjs` : dans Chrome, Firefox et WebKit (moteur de Safari), les 4 pages en bureau et téléphone (statut, erreurs de la console et du worker du fond, requêtes en échec, images cassées, polices employées et chargées, débordement horizontal, palette, visionneuse et paramètres d'affichage qui s'ouvrent, prennent le focus et se ferment à Échap), les 14 thèmes (thème appliqué, contraste axe sur les 4 pages) et le fond animé des 14 thèmes dans Firefox et WebKit. Les captures sont comparées à celles de Chrome : hauteur de page, position des titres, part de pixels différents (le texte est lissé différemment d'un moteur à l'autre : quelques % sont normaux) ; un écart notable n'est qu'« à regarder », avec l'image des écarts dans `ecarts/`.
- `lecteur-ecran.mjs` : arbre d'accessibilité de Playwright de chaque page (bureau et téléphone), enregistré brut (`arbre-*.yml`) et en lecture linéaire en français (`lecture-*.txt`, à relire comme on l'écouterait) ; vérifie un seul titre de niveau 1 et aucun niveau sauté, titres, liens, boutons, champs et images nommés, repères (bannière, contenu principal, pied de page, navigation nommée), pas deux liens de même nom vers des adresses différentes ni de lien au nom vague, pas de mots collés pour un lecteur d'écran (« 28ans ») ; parcours complet au clavier (chaque arrêt visible, nommé, hors d'un bloc `aria-hidden`, avec un indicateur de focus) ; palette, visionneuse et paramètres d'affichage annoncés comme fenêtres nommées, focus placé dedans puis rendu.

### Accessibilité complète

```bash
node tools/controle/accessibilite.mjs               # environ 10 minutes ; lancé aussi par controle.mjs (sauf --rapide)
node tools/controle/accessibilite.mjs --lighthouse  # ajoute le score Lighthouse « accessibilité » de chaque page
node tools/controle/accessibilite.mjs --captures    # ajoute les captures : zoom 400 %, contraste forcé, daltonismes, espacement
```

Sur les 4 pages, la déclaration d'accessibilité et les 2 pages /hl-sync/, en bureau et téléphone, thèmes Clair et Sombre : axe (WCAG 2.0 à 2.2, A et AA, bonnes pratiques, libellé visible dans le nom accessible), contraste renforcé 7:1 (AAA), cibles de 44 × 44 px (AAA, sauf liens dans une phrase), refusion à 320 et 640 px de large (zoom 400 % et 200 %), espacement du texte (WCAG 1.4.12), parcours au clavier sans piège avec focus visible, jamais caché sous la barre du haut, et avec un contour aussi en mode contraste élevé de Windows (forced-colors), animations arrêtées par prefers-reduced-motion et par la case « Animations », langue, autocomplete des champs, PDF balisés. La déclaration (`src/accessibilite.html`) dit ce qui est vérifié : la tenir à jour avec ce script.

Les scripts partagent `tools/controle/commun.mjs` (pages, vues, thèmes, serveur local, rendu figé, captures stables, comparaison d'images).

---

## Images générées

Le schéma Mini-SI et l'image de partage sont dessinés en HTML/SVG puis rendus par Chrome sans fenêtre :

```bash
chrome --headless=new --hide-scrollbars --force-device-scale-factor=1 --window-size=1600,1500 --screenshot=schema.png tools/schemas/mini-si-01.html
chrome --headless=new --hide-scrollbars --force-device-scale-factor=1 --window-size=1200,630 --screenshot=og.png tools/og/og-portfolio.html
```

Le schéma est ensuite converti en WebP sans perte (`assets/img/projets/mini-si/mini-si-01.webp`, miniature dans `vignettes/`), l'image de partage en PNG 1200x630. Tout fait affiché sur ces images doit venir du dossier du projet ou des captures.
