/* ==========================================================================
   PORTFOLIO DE LÉNI — BTS SIO
   Contour néon animé de la flèche et de la main du curseur
   Chargé à la demande par themes.js (souris uniquement). Animations portées de
   Superviseur JER (CurseursTheme.cs), précalcul et pauses de H Launcher (curseurs.js).
   Encodage UTF-8, fins de ligne LF. Seule globale : window.PortfolioCurseur

   Un curseur CSS ne s'anime pas : les images du cycle sont dessinées dans un canvas
   (à leur premier affichage, puis gardées) et seul l'élément sous la souris reçoit,
   en style en ligne, l'image du moment. Sans ce style, le curseur SVG fixe du thème
   (--cur-fleche, --cur-main) reste en place.
   ========================================================================== */

(function () {
  'use strict';

  var IMAGES = 24;          // un cycle de 1,2 s à 20 images par seconde
  var PERIODE_MS = 50;
  var REPOS_MS = 10000;     // souris immobile : animation figée
  var DEFILEMENT_MS = 150;  // défilement : animation figée (le style de l'élément survolé n'est pas recalculé)
  // Changer le curseur d'un grand conteneur recalcule le style de tous ses enfants (2 à 9 ms pour la page entière) :
  // la cadence baisse avec ce coût (au plus un dixième du fil principal), image fixe au-delà de LOURD_MS.
  var LOURD_MS = 25;
  var PART_COUT = 10;

  var etat = {
    options: null, cle: '', images: {}, survole: null, forme: null, sauvegarde: null,
    minuterie: 0, dernierMouvement: 0, defilement: -1e9, t0: 0,
    couts: new WeakMap(), derniere: 0,
    stats: { images: 0, mesures: 0, totalMs: 0, maxMs: 0 }
  };

  var imageSet = !!(window.CSS && CSS.supports &&
    CSS.supports('cursor', 'image-set(url("data:image/png;base64,AA==") 2x) 1 1, auto'));

  var longueurs = {};
  function longueur(chemin) {
    if (!longueurs[chemin]) {
      var p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', chemin);
      longueurs[chemin] = p.getTotalLength();
    }
    return longueurs[chemin];
  }

  // ------------------------------------------------------------------------
  // Dessin (repère de 32 unités, comme le SVG fixe de themes.js)
  // ------------------------------------------------------------------------
  function corps(ctx, forme, o) {
    var c = o.chemins;
    var chemin = new Path2D(c[forme]);
    // Dégradé diagonal sur la boîte de la forme, comme le linearGradient du SVG
    var b = forme === 'fleche' ? [3, 2, 22, 25] : [7, 2.5, 25.6, 28.6];
    var g = ctx.createLinearGradient(b[0], b[1], b[2], b[3]);
    g.addColorStop(0, o.accent);
    g.addColorStop(1, o.accentFin);
    ctx.lineJoin = 'round';
    ctx.fillStyle = g;
    ctx.fill(chemin);
    ctx.strokeStyle = o.bord;
    ctx.lineWidth = 1.75;
    ctx.stroke(chemin);
    if (forme === 'fleche') {
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = '#FFFFFF';
      ctx.fill(new Path2D(c.reflet));
    } else {
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1;
      ctx.lineCap = 'round';
      ctx.stroke(new Path2D(c.doigts));
      ctx.lineCap = 'butt';
      ctx.globalAlpha = 0.3;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(12.6, 4.4, 1.4, 7, 0.7); else ctx.rect(12.6, 4.4, 1.4, 7);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // Tout le contour allumé à une intensité donnée : halos de plus en plus fins et cœur blanc
  function contour(ctx, chemin, couleur, intensite) {
    var passes = [
      [3.4 + 1.6 * intensite, 0.16, couleur], [2.6 + 0.6 * intensite, 0.35, couleur],
      [1.6, 0.95, couleur], [0.6, 0.7, '#FFFFFF']
    ];
    var p = new Path2D(chemin);
    ctx.lineJoin = 'round';
    passes.forEach(function (passe) {
      ctx.globalAlpha = passe[1] * intensite;
      ctx.lineWidth = passe[0];
      ctx.strokeStyle = passe[2];
      ctx.stroke(p);
    });
    ctx.globalAlpha = 1;
  }

  // Un trait sur une partie du contour (debut et part en fraction du tour)
  function trait(ctx, chemin, couleur, debut, part, force, finesse) {
    var tour = longueur(chemin);
    debut -= Math.floor(debut);
    var p = new Path2D(chemin);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.setLineDash([tour * part, tour * (1 - part)]);
    ctx.lineDashOffset = -debut * tour;
    [[4.4, 0.16, couleur], [2.9, 0.35, couleur], [1.7, 0.95, couleur], [0.7, 0.8, '#FFFFFF']].forEach(function (passe) {
      ctx.globalAlpha = passe[1] * force;
      ctx.lineWidth = Math.max(0.4, passe[0] * finesse);
      ctx.strokeStyle = passe[2];
      ctx.stroke(p);
    });
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
    ctx.lineCap = 'butt';
    ctx.globalAlpha = 1;
  }

  function etoile(ctx, x, y, r, couleur) {
    var m = r * 0.28;
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    [[m, -m], [r, 0], [m, m], [0, r], [-m, m], [-r, 0], [-m, -m]].forEach(function (d) { ctx.lineTo(x + d[0], y + d[1]); });
    ctx.closePath();
    ctx.fillStyle = couleur;
    ctx.fill();
  }

  // Cinq étoiles nées à la pointe à des moments décalés, vers la droite et le bas (le reste sortirait de l'image)
  function etincelles(ctx, x, y, couleur, position) {
    [5, 25, 45, 70, 95].forEach(function (angle, i) {
      var vie = (position + i / 5) % 1;
      var distance = 1.5 + 8 * vie;
      var rayon = 2.6 * Math.sin(Math.PI * vie);
      if (rayon < 0.2) return;
      var a = angle * Math.PI / 180;
      var cx = x + distance * Math.cos(a), cy = y + distance * Math.sin(a);
      ctx.globalAlpha = 1 - vie * 0.6;
      etoile(ctx, cx, cy, rayon * 1.6, couleur);
      etoile(ctx, cx, cy, rayon, '#FFFFFF');
      ctx.globalAlpha = 1;
    });
  }

  function pulsation(p, centre) { return Math.exp(-Math.pow((p - centre) / 0.07, 2)); }

  function melange(couleurs, p) {
    var x = p * couleurs.length;
    var i = Math.floor(x) % couleurs.length;
    var f = x - Math.floor(x);
    var a = parseInt(couleurs[i].slice(1), 16), b = parseInt(couleurs[(i + 1) % couleurs.length].slice(1), 16);
    function canal(d) {
      var u = (a >> d) & 255, v = (b >> d) & 255;
      return Math.round(u + (v - u) * f);
    }
    return 'rgb(' + canal(16) + ',' + canal(8) + ',' + canal(0) + ')';
  }

  function neon(ctx, forme, o, animation, p) {
    var chemin = o.chemins[forme];
    var couleur = o.accentFin;
    switch (animation) {
      case 'tour':
        trait(ctx, chemin, couleur, p, 0.28, 1, 1);
        break;
      case 'comete':
        trait(ctx, chemin, couleur, p, 0.10, 1, 1);
        for (var k = 1; k <= 6; k++) trait(ctx, chemin, couleur, p - 0.06 * k, 0.07, 1 - k / 7, 1 - k * 0.09);
        break;
      case 'double':
        trait(ctx, chemin, couleur, p, 0.17, 1, 1);
        trait(ctx, chemin, couleur, p + 0.5, 0.17, 1, 1);
        break;
      case 'arc-en-ciel':
        contour(ctx, chemin, melange(o.arcEnCiel, p), 0.9);
        break;
      case 'battement':
        contour(ctx, chemin, couleur, Math.min(1, 0.1 + 0.9 * Math.max(pulsation(p, 0.12), 0.7 * pulsation(p, 0.34))));
        break;
      case 'gresillement':
        contour(ctx, chemin, couleur, p >= 0.30 && p < 0.36 ? 0.1 : p >= 0.40 && p < 0.46 ? 0.6 : p >= 0.70 && p < 0.76 ? 0.05 : 0.95);
        break;
      case 'etincelles':
        contour(ctx, chemin, couleur, 0.3);
        etincelles(ctx, forme === 'fleche' ? 3.6 : 13.7, forme === 'fleche' ? 2.8 : 3, couleur, p);
        break;
      default: // respiration : courbe en cosinus, jamais tout à fait éteint
        contour(ctx, chemin, couleur, 0.12 + 0.88 * (0.5 - 0.5 * Math.cos(2 * Math.PI * p)));
    }
  }

  // Une image PNG (data URL) d'une forme à un instant du cycle (p de 0 à 1)
  function dessiner(forme, p, cote) {
    var toile = document.createElement('canvas');
    toile.width = toile.height = cote;
    var ctx = toile.getContext('2d');
    ctx.scale(cote / 32, cote / 32);
    corps(ctx, forme, etat.options);
    neon(ctx, forme, etat.options, etat.options.animation, p);
    return toile.toDataURL('image/png');
  }

  function valeur(forme, index) {
    var cle = forme + index;
    if (!etat.images[cle]) {
      // Écran à 125-300 % : image en pixels réels, déclarée à sa résolution (taille affichée : 32 px CSS)
      var ratio = imageSet ? Math.max(1, Math.min(3, window.devicePixelRatio || 1)) : 1;
      var cote = Math.round(32 * ratio);
      var url = 'url("' + dessiner(forme, index / IMAGES, cote) + '")';
      if (ratio !== 1) url = 'image-set(' + url + ' ' + (cote / 32).toFixed(3) + 'x)';
      etat.images[cle] = url + (forme === 'fleche' ? ' 4 3, auto' : ' 13 3, pointer');
    }
    return etat.images[cle];
  }

  // ------------------------------------------------------------------------
  // Pose sur l'élément survolé
  // ------------------------------------------------------------------------
  function restaurer() {
    var el = etat.survole, s = etat.sauvegarde;
    etat.sauvegarde = null;
    etat.forme = null;
    if (!el || !s) return;
    if (s.valeur) el.style.setProperty('cursor', s.valeur, s.priorite);
    else el.style.removeProperty('cursor');
    if (s.sansStyle && !el.getAttribute('style')) el.removeAttribute('style');
  }

  // Forme demandée par la feuille de style : seuls la flèche et la main du thème sont animées
  function formeDe(el) {
    var c = getComputedStyle(el).cursor;
    if (c.indexOf('url(') === -1) return '';
    if (/,\s*pointer$/.test(c)) return 'main';
    if (/,\s*auto$/.test(c)) return 'fleche';
    return '';
  }

  function arreter() {
    if (etat.minuterie) window.clearInterval(etat.minuterie);
    etat.minuterie = 0;
  }

  function image() {
    var el = etat.survole, maintenant = performance.now();
    if (!etat.options || document.hidden || !el || !el.isConnected || maintenant - etat.dernierMouvement > REPOS_MS) {
      arreter();
      return;
    }
    if (maintenant - etat.defilement < DEFILEMENT_MS) return;
    // Coût retenu : la plus petite des trois premières mesures (un pic isolé ne ralentit pas l'élément)
    var cout = etat.couts.get(el) || { essais: 0, ms: Infinity };
    if (cout.essais >= 3 && (cout.ms > LOURD_MS || maintenant - etat.derniere < cout.ms * PART_COUT - PERIODE_MS / 2)) return;
    if (etat.forme === null) etat.forme = formeDe(el);
    if (!etat.forme) return;
    var index = Math.floor((maintenant - etat.t0) / PERIODE_MS) % IMAGES;
    var v = valeur(etat.forme, index);
    if (!etat.sauvegarde) {
      etat.sauvegarde = {
        valeur: el.style.getPropertyValue('cursor'),
        priorite: el.style.getPropertyPriority('cursor'),
        sansStyle: !el.hasAttribute('style')
      };
    }
    var mesurer = cout.essais < 3;
    var debut = mesurer ? performance.now() : 0;
    el.style.setProperty('cursor', v, 'important');
    etat.derniere = maintenant;
    etat.stats.images++;
    if (!mesurer) return;
    // Lecture forcée du style : mesure ce que coûte le recalcul
    void getComputedStyle(el).cursor;
    var duree = performance.now() - debut;
    cout.essais++;
    cout.ms = Math.min(cout.ms, duree);
    etat.couts.set(el, cout);
    etat.stats.mesures++;
    etat.stats.totalMs += duree;
    etat.stats.maxMs = Math.max(etat.stats.maxMs, duree);
  }

  function demarrer() {
    if (!etat.minuterie && etat.options && !document.hidden) etat.minuterie = window.setInterval(image, PERIODE_MS);
  }

  function surSurvol(e) {
    if (e.pointerType !== 'mouse' || !etat.options) return;
    var el = e.target && e.target.nodeType === 1 ? e.target : null;
    if (el === etat.survole) return;
    restaurer();
    etat.survole = el;
    // Pendant un défilement, les éléments passent sous la souris immobile : on n'y touche pas
    if (performance.now() - etat.defilement < DEFILEMENT_MS) return;
    etat.dernierMouvement = performance.now();
    demarrer();
    image();
  }

  function surMouvement(e) {
    if (e.pointerType !== 'mouse' || !etat.options) return;
    etat.dernierMouvement = performance.now();
    if (!etat.survole) surSurvol(e);
    else demarrer();
  }

  // Sortie de la fenêtre : relatedTarget vide
  function surSortie(e) {
    if (e.relatedTarget) return;
    restaurer();
    etat.survole = null;
    arreter();
  }

  document.addEventListener('pointerover', surSurvol, true);
  document.addEventListener('pointermove', surMouvement, { capture: true, passive: true });
  document.addEventListener('pointerout', surSortie, true);
  // Clic qui change l'état de l'élément (bouton désactivé, classe) : la forme est relue
  document.addEventListener('click', function () {
    window.setTimeout(function () { restaurer(); image(); }, 0);
  }, true);
  document.addEventListener('scroll', function () { etat.defilement = performance.now(); }, { capture: true, passive: true });
  document.addEventListener('visibilitychange', function () { if (document.hidden) arreter(); });

  /**
   * options = null (curseur fixe) ou { accent, accentFin, bord, arcEnCiel: ['#RRGGBB'], animation,
   * chemins: { fleche, reflet, main, doigts } }.
   */
  function definir(options) {
    var cle = options ? JSON.stringify([options, window.devicePixelRatio || 1]) : '';
    if (cle === etat.cle) return;
    restaurer();
    etat.cle = cle;
    etat.options = options;
    etat.images = {};
    etat.t0 = performance.now();
    if (!options) {
      arreter();
      etat.survole = null;
    } else if (etat.survole) {
      etat.dernierMouvement = performance.now();
      demarrer();
    }
  }

  window.PortfolioCurseur = {
    definir: definir,
    stats: etat.stats,
    // Pour les contrôles à l'écran : image PNG d'une forme à un instant du cycle
    apercu: function (forme, p, cote) { return etat.options ? dessiner(forme, p, cote || 32) : null; }
  };
})();
