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
│   └── 404.html              # Page « introuvable »
├── assets/
│   ├── css/
│   │   ├── site.css          # Feuille de styles principale (variables CSS, mise en page, responsive, accessibilité)
│   │   ├── themes.css        # Les 17 thèmes
│   │   └── fx.css            # Effets : démarrage, palette de commandes, console, schéma réseau
│   ├── js/
│   │   ├── site.js           # Interactions : calcul de l'âge, animations, visionneuse de captures, formulaire
│   │   ├── themes.js         # Sélecteur de thèmes et fond animé
│   │   ├── fond-worker.js    # Fond animé dans un Web Worker
│   │   └── fx*.js            # Effets, console de l'accueil, schéma réseau Albatros
│   ├── fonts/                # Polices locales (Geist et Geist Mono en WOFF2)
│   ├── docs/                 # Documents téléchargeables (Tableau E5 .xlsx, rapport Sony Pictures .pdf)
│   └── img/                  # Logos, favicon, image de partage (og-portfolio.png) et captures des projets
│                             #   (mini-si/vignettes/ : miniatures 720 px de la galerie, pleine taille pour la visionneuse)
├── tools/
│   ├── build.py              # Script de build statique en Python 3 (standard library)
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

## Images générées

Le schéma Mini-SI et l'image de partage sont dessinés en HTML/SVG puis rendus par Chrome sans fenêtre :

```bash
chrome --headless=new --hide-scrollbars --force-device-scale-factor=1 --window-size=1600,1500 --screenshot=schema.png tools/schemas/mini-si-01.html
chrome --headless=new --hide-scrollbars --force-device-scale-factor=1 --window-size=1200,630 --screenshot=og.png tools/og/og-portfolio.html
```

Le schéma est ensuite converti en WebP sans perte (`assets/img/projets/mini-si/mini-si-01.webp`, miniature dans `vignettes/`), l'image de partage en PNG 1200x630. Tout fait affiché sur ces images doit venir du dossier du projet ou des captures.
