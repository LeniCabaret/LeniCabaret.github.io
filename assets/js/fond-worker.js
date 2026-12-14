/* ==========================================================================
   PORTFOLIO DE LÉNI — BTS SIO
   Web Worker de rendu du fond animé (OffscreenCanvas)
   Fichier autonome complet, encodage UTF-8, fins de ligne LF.
   Exécute le dessin des 14 thèmes en arrière-plan sans bloquer le fil principal.
   ========================================================================== */

'use strict';

// ------------------------------------------------------------------------
// 1. Définition des nuanciers et thèmes animés
// ------------------------------------------------------------------------
var PALETTES = {
  'sombre': { bg: '#14171B', surface: '#1C2026', accent: '#4FB3C9', accentEnd: '#4FB3C9', text: '#F5F4F1' },
  'clair': { bg: '#F3F2EF', surface: '#FFFFFF', accent: '#0F6E80', accentEnd: '#0F6E80', text: '#14171B' },
  'contraste-eleve': { bg: '#000000', surface: '#0A0A0A', accent: '#FFD400', accentEnd: '#FFD400', text: '#FFFFFF' },
  'acrylique': { bg: '#182238', surface: '#212E4A', accent: '#7AA2F7', accentEnd: '#7AA2F7', text: '#EEF2FA' },
  'tons-de-gris': { bg: '#2D2D2D', surface: '#383838', accent: '#D6D6D6', accentEnd: '#D6D6D6', text: '#F2F2F2' },
  'neon-arcade': { bg: '#0D0A14', surface: '#140F1F', accent: '#FF3DAA', accentEnd: '#00E5FF', text: '#F5F0FF' },
  'terminal-retro': { bg: '#030803', surface: '#071207', accent: '#39FF14', accentEnd: '#39FF14', text: '#B8FFB8' },
  'aurore': { bg: '#0B1220', surface: '#111A2C', accent: '#5EEAD4', accentEnd: '#A78BFA', text: '#EAF2FF' },
  'carbone': { bg: '#111214', surface: '#18191C', accent: '#FF4D4D', accentEnd: '#FF8F5C', text: '#F2F2F2' },
  'papier': { bg: '#EFE3CC', surface: '#FAF3E3', accent: '#244E91', accentEnd: '#244E91', text: '#1F2A44' },
  'synthwave': { bg: '#140B24', surface: '#1C1030', accent: '#FF71CE', accentEnd: '#B967FF', text: '#FBF3FF' },
  'bretagne': { bg: '#15171C', surface: '#1C1F26', accent: '#E8A0B4', accentEnd: '#FFE9EE', text: '#F4F1EA' },
  'console-de-poche': { bg: '#C4CFA1', surface: '#D6DEB5', accent: '#1E4D1F', accentEnd: '#1E4D1F', text: '#0F2A10' },
  'volcan': { bg: '#140C0A', surface: '#1E1310', accent: '#FF6A2B', accentEnd: '#FFC14D', text: '#FFF1EA' },
  'abysses': { bg: '#050E1A', surface: '#0A1626', accent: '#3DF2A0', accentEnd: '#7C5CFF', text: '#E6F6FF' },
  'halloween': { bg: '#120D1A', surface: '#1D1429', accent: '#FF7700', accentEnd: '#7C3AED', text: '#F6F2FA' },
  'noel': { bg: '#0A170E', surface: '#13261A', accent: '#B8E986', accentEnd: '#FF6B6B', text: '#F5FAF6' }
};

var THEMES_ANIMES = {
  'sombre': true,
  'clair': true,
  'tons-de-gris': true,
  'acrylique': true,
  'carbone': true,
  'papier': true,
  'bretagne': true,
  'console-de-poche': true,
  'neon-arcade': true,
  'terminal-retro': true,
  'aurore': true,
  'synthwave': true,
  'volcan': true,
  'abysses': true,
  'halloween': true,
  'noel': true
};

// ------------------------------------------------------------------------
// 2. Variables d'état et géométrie
// ------------------------------------------------------------------------
var canvasFond = null;
var ctxFond = null;
var largeurVue = 0;
var hauteurVue = 0;
var dpr = 1;
var themeActif = 'sombre';
var paletteActuelle = PALETTES['sombre'];
var animationsAutorisees = true;
var reducedMotion = false;
var ongletVisible = true;

// Coordonnées de parallaxe transmises par le fil principal
var sourisX = 0;
var sourisY = 0;
var defilementY = 0;

// Gestion de la boucle d'animation
var animationId = null;
var dernierTempsMs = 0;
var tempsSec = 0;
var estAnime = false;
var erreursSignalees = {};

// Réseau supervisé (nœuds, impulsions)
var noeudsReseau = [];
var impulsionsReseau = [];
var tempsProchaineImpulsion = 2.0;

// Caches de motifs pré-rendus hors écran
var canvasMotifsHorsEcran = {};
var motifPapierCache = null;
var motifGranitCache = null;

// ------------------------------------------------------------------------
// 3. Fonctions utilitaires
// ------------------------------------------------------------------------
function hexVersRgb(hex) {
  if (!hex) return { r: 79, g: 179, b: 201 };
  var clean = hex.replace('#', '');
  if (clean.length === 3) {
    clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
  }
  var num = parseInt(clean, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255
  };
}

function reinitialiserNoeuds(w, h) {
  var surface = w * h;
  var cible = Math.min(70, Math.max(40, Math.floor(surface / 22000)));
  noeudsReseau = [];
  for (var i = 0; i < cible; i++) {
    noeudsReseau.push({
      x: Math.random() * w,
      y: Math.random() * h,
      vx: (Math.random() - 0.5) * 0.4,
      vy: (Math.random() - 0.5) * 0.4,
      r: 1.6 + Math.random() * 0.8
    });
  }
  impulsionsReseau = [];
  tempsProchaineImpulsion = tempsSec + 2.0 + Math.random() * 2.0;
}

function ajusterPopulationNoeuds(w, h) {
  if (w <= 0 || h <= 0) return;
  if (noeudsReseau.length === 0) {
    reinitialiserNoeuds(w, h);
  } else {
    var surface = w * h;
    var cible = Math.min(70, Math.max(40, Math.floor(surface / 22000)));
    while (noeudsReseau.length < cible) {
      noeudsReseau.push({
        x: Math.random() * w,
        y: Math.random() * h,
        vx: (Math.random() - 0.5) * 0.4,
        vy: (Math.random() - 0.5) * 0.4,
        r: 1.6 + Math.random() * 0.8
      });
    }
    if (noeudsReseau.length > cible) {
      noeudsReseau.length = cible;
    }
  }
}

function creerCanvasHorsEcran(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(w, h);
  }
  return null;
}

function obtenirMotifHorsEcran(id, dessinateurOriginal, w, h) {
  var cle = id + '_' + w + 'x' + h;
  if (canvasMotifsHorsEcran[cle]) {
    return canvasMotifsHorsEcran[cle];
  }
  try {
    var off = creerCanvasHorsEcran(w, h);
    if (!off) return null;
    var offCtx = off.getContext('2d');
    dessinateurOriginal(offCtx, w, h, 0);
    canvasMotifsHorsEcran[cle] = off;
    return off;
  } catch (err) {
    console.warn('Erreur lors du pré-rendu hors écran pour le motif « ' + id + ' » dans le worker :', err);
    return null;
  }
}

// ------------------------------------------------------------------------
// 4. Moteur du réseau supervisé
// ------------------------------------------------------------------------
function dessinerReseauSupervise(ctx, w, h, t) {
  if (!noeudsReseau || noeudsReseau.length === 0) {
    reinitialiserNoeuds(w, h);
  }

  var pal = paletteActuelle || PALETTES[themeActif] || PALETTES['sombre'];
  var rgb = hexVersRgb(pal.accent);
  var seuilDist = 140;
  var seuilDistSq = seuilDist * seuilDist;

  // Déplacement lent des nœuds avec rebond doux sur les bords
  for (var i = 0; i < noeudsReseau.length; i++) {
    var n = noeudsReseau[i];
    n.x += n.vx;
    n.y += n.vy;

    if (n.x < 0) { n.x = 0; n.vx = Math.abs(n.vx); }
    else if (n.x > w) { n.x = w; n.vx = -Math.abs(n.vx); }
    if (n.y < 0) { n.y = 0; n.vy = Math.abs(n.vy); }
    else if (n.y > h) { n.y = h; n.vy = -Math.abs(n.vy); }
  }

  // Liens entre nœuds à moins de 140 px (regroupés en 3 paliers d'opacité : 3 strokes au lieu de ~150)
  ctx.lineWidth = 1;
  var liensActifs = [];
  var b0 = [], b1 = [], b2 = [];

  for (var a = 0; a < noeudsReseau.length; a++) {
    var na = noeudsReseau[a];
    for (var b = a + 1; b < noeudsReseau.length; b++) {
      var nb = noeudsReseau[b];
      var dx = nb.x - na.x;
      var dy = nb.y - na.y;
      var distSq = dx * dx + dy * dy;
      if (distSq < seuilDistSq) {
        var dist = Math.sqrt(distSq);
        var ratio = 1 - dist / seuilDist;
        if (ratio > 0.66) b2.push(na, nb);
        else if (ratio > 0.33) b1.push(na, nb);
        else b0.push(na, nb);
        liensActifs.push({ na: na, nb: nb, dist: dist });
      }
    }
  }

  var seaux = [
    { pts: b0, a: 0.035 },
    { pts: b1, a: 0.075 },
    { pts: b2, a: 0.115 }
  ];
  for (var s = 0; s < seaux.length; s++) {
    var pts = seaux[s].pts;
    if (!pts.length) continue;
    ctx.strokeStyle = 'rgba(' + rgb.r + ',' + rgb.g + ',' + rgb.b + ',' + seaux[s].a + ')';
    ctx.beginPath();
    for (var q = 0; q < pts.length; q += 2) {
      ctx.moveTo(pts[q].x, pts[q].y);
      ctx.lineTo(pts[q + 1].x, pts[q + 1].y);
    }
    ctx.stroke();
  }

  // Nœuds (opacité 0.35, un seul fill groupé)
  ctx.fillStyle = 'rgba(' + rgb.r + ',' + rgb.g + ',' + rgb.b + ', 0.35)';
  ctx.beginPath();
  for (var k = 0; k < noeudsReseau.length; k++) {
    var nd = noeudsReseau[k];
    ctx.moveTo(nd.x + nd.r, nd.y);
    ctx.arc(nd.x, nd.y, nd.r, 0, Math.PI * 2);
  }
  ctx.fill();

  // Déclenchement d'une impulsion lumineuse toutes les 2 à 4 s (paquet réseau)
  if (t >= tempsProchaineImpulsion && liensActifs.length > 0) {
    tempsProchaineImpulsion = t + 2.0 + Math.random() * 2.0;
    var lienChoisi = liensActifs[Math.floor(Math.random() * liensActifs.length)];
    impulsionsReseau.push({
      na: lienChoisi.na,
      nb: lienChoisi.nb,
      debut: t,
      duree: 0.6 + Math.random() * 0.4
    });
  }

  // Dessin et progression des impulsions
  for (var m = impulsionsReseau.length - 1; m >= 0; m--) {
    var imp = impulsionsReseau[m];
    var p = (t - imp.debut) / imp.duree;
    if (p >= 0 && p <= 1) {
      var ix = imp.na.x + (imp.nb.x - imp.na.x) * p;
      var iy = imp.na.y + (imp.nb.y - imp.na.y) * p;
      var opaciteImp = 0.85 * (1 - Math.abs(p - 0.5) * 0.5);
      ctx.fillStyle = 'rgba(' + rgb.r + ',' + rgb.g + ',' + rgb.b + ', ' + opaciteImp.toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(ix, iy, 3.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (p > 1) {
      impulsionsReseau.splice(m, 1);
    }
  }
}

// ------------------------------------------------------------------------
// 5. Algorithmes de dessin des fonds (copiés à l'identique de themes.js)
// ------------------------------------------------------------------------

// 5.1 Fond statique uniforme
function dessinerStatiqueUni(ctx, w, h, couleur) {
  ctx.fillStyle = couleur || '#14171B';
  ctx.fillRect(0, 0, w, h);
}

// 5.2 Aurore boréale : dégradé glissant + 4 voiles verticaux ondulants
function dessinerAurore(ctx, w, h, t) {
  ctx.fillStyle = '#0B1220';
  ctx.fillRect(0, 0, w, h);

  // Dégradé diagonal glissant verticalement sur 20 s (-40 px à +40 px)
  var dy = Math.sin(2 * Math.PI * t / 20.0) * 40;
  var grad = ctx.createLinearGradient(0, dy, w, h + dy);
  grad.addColorStop(0, 'rgba(94, 234, 212, 0.16)');
  grad.addColorStop(1, 'rgba(167, 139, 250, 0.16)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // 4 voiles verticaux ondulants
  var voiles = [
    { r: 94, g: 234, b: 212, pX: 11.0, wBase: 90 },
    { r: 167, g: 139, b: 250, pX: 13.0, wBase: 105 },
    { r: 126, g: 231, b: 135, pX: 9.5, wBase: 80 },
    { r: 94, g: 234, b: 212, pX: 12.0, wBase: 95 }
  ];

  for (var i = 0; i < voiles.length; i++) {
    var v = voiles[i];
    var xBase = (w / (voiles.length + 1)) * (i + 1);
    var xOffset = Math.sin(t * (2 * Math.PI / v.pX) + i * 1.3) * 42;
    var cx = xBase + xOffset;
    var wVoile = v.wBase * (0.85 + 0.35 * Math.sin(t * 0.7 + i));
    var opacite = 0.28 + 0.32 * (0.5 + 0.5 * Math.sin(t * (0.9 + i * 0.18) + i * 1.5));
    var hVoile = h * 0.65;
    var yVoile = h * 0.04 + Math.sin(t * 0.4 + i) * 15;

    var gVoile = ctx.createLinearGradient(cx - wVoile / 2, 0, cx + wVoile / 2, 0);
    gVoile.addColorStop(0, 'rgba(' + v.r + ',' + v.g + ',' + v.b + ', 0)');
    gVoile.addColorStop(0.5, 'rgba(' + v.r + ',' + v.g + ',' + v.b + ', ' + opacite + ')');
    gVoile.addColorStop(1, 'rgba(' + v.r + ',' + v.g + ',' + v.b + ', 0)');

    ctx.fillStyle = gVoile;
    ctx.fillRect(cx - wVoile / 2, yVoile, wVoile, hVoile);
  }
}

// 5.3 Néon arcade : quadrillage rétro + pulsation dégradé 4 s
function dessinerGrilleNeon(ctx, w, h, t) {
  ctx.fillStyle = '#0D0A14';
  ctx.fillRect(0, 0, w, h);

  var pulse = 0.85 + 0.15 * (0.5 + 0.5 * Math.sin(2 * Math.PI * t / 4.0 - Math.PI / 2));

  var grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, 'rgba(255, 61, 170, ' + (0.12 * pulse) + ')');
  grad.addColorStop(1, 'rgba(0, 229, 255, ' + (0.12 * pulse) + ')');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Quadrillage fin
  ctx.strokeStyle = 'rgba(255, 61, 170, ' + (0.05 * pulse) + ')';
  ctx.lineWidth = 1;
  ctx.beginPath();
  var pas = 40;
  for (var x = 0; x < w; x += pas) {
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, h);
  }
  for (var y = 0; y < h; y += pas) {
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(w, y + 0.5);
  }
  ctx.stroke();

  // Halo d'accent central
  var rMax = Math.max(w, h) * 0.55;
  var halo = ctx.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, rMax);
  halo.addColorStop(0, 'rgba(255, 61, 170, ' + (0.07 * pulse) + ')');
  halo.addColorStop(1, 'rgba(0, 229, 255, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, w, h);
}

// 5.4 Terminal rétro : écran cathodique (trame 3 px, phosphore 6,5 s, scintillement)
function dessinerCRT(ctx, w, h, t) {
  ctx.fillStyle = '#030803';
  ctx.fillRect(0, 0, w, h);

  // Scintillement à cycle 4,7 s
  var tCycle = t % 4.7;
  var scintillement = 1.0;
  if (tCycle >= 2.95 && tCycle <= 3.0) scintillement = 0.5;
  else if (tCycle >= 3.43 && tCycle <= 3.47) scintillement = 0.7;

  // Trame horizontale CRT (1 px vert pâle, 2 px vides)
  ctx.fillStyle = 'rgba(57, 255, 20, ' + (0.09 * scintillement) + ')';
  for (var y = 0; y < h; y += 3) {
    ctx.fillRect(0, y, w, 1);
  }

  // Bande de phosphore descendante de 150 px en 6,5 s
  var yBande = ((t % 6.5) / 6.5) * (h + 150) - 150;
  var gPhosphore = ctx.createLinearGradient(0, yBande, 0, yBande + 150);
  gPhosphore.addColorStop(0, 'rgba(57, 255, 20, 0)');
  gPhosphore.addColorStop(0.85, 'rgba(57, 255, 20, ' + (0.13 * scintillement) + ')');
  gPhosphore.addColorStop(0.975, 'rgba(57, 255, 20, ' + (0.46 * scintillement) + ')');
  gPhosphore.addColorStop(1, 'rgba(57, 255, 20, 0)');
  ctx.fillStyle = gPhosphore;
  ctx.fillRect(0, yBande, w, 150);

  // Ligne parasite aléatoire tremblante (cycle 7,3 s)
  var tPar = t % 7.3;
  if ((tPar >= 1.6 && tPar <= 1.78) || (tPar >= 4.9 && tPar <= 4.98)) {
    var yPar = (tPar < 3 ? 0.32 : 0.74) * h;
    var dx = (Math.sin(t * 45) > 0 ? 5 : -5);
    ctx.fillStyle = 'rgba(184, 255, 184, 0.28)';
    ctx.fillRect(dx, yPar, w, 2);
  }
}

// 5.5 Tissage carbone 4×4 px statique
function dessinerCarbone(ctx, w, h) {
  ctx.fillStyle = '#111214';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
  for (var y = 0; y < h; y += 4) {
    for (var x = 0; x < w; x += 4) {
      ctx.fillRect(x, y, 2, 2);
      ctx.fillRect(x + 2, y + 2, 2, 2);
    }
  }
}

// 5.6 Grain papier parchemin (dégradé + tuile de bruit fixe 96×96)
function dessinerPapier(ctx, w, h) {
  ctx.fillStyle = '#EFE3CC';
  ctx.fillRect(0, 0, w, h);

  var grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.45)');
  grad.addColorStop(1, 'rgba(226, 211, 181, 0.45)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  if (!motifPapierCache) {
    try {
      var off = creerCanvasHorsEcran(96, 96);
      if (off) {
        var offCtx = off.getContext('2d');
        var imgData = offCtx.createImageData(96, 96);
        var seed = 1729; // Graine officielle de l'étude
        for (var i = 0; i < 96 * 96; i++) {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          if ((seed % 100) > 48) {
            var val = (seed >>> 8) % 32;
            var idx = i * 4;
            imgData.data[idx] = 31;
            imgData.data[idx + 1] = 42;
            imgData.data[idx + 2] = 68;
            imgData.data[idx + 3] = val;
          }
        }
        offCtx.putImageData(imgData, 0, 0);
        motifPapierCache = ctx.createPattern(off, 'repeat');
      }
    } catch (err) {
      console.warn('Erreur lors de la génération du motif papier dans le worker :', err);
      motifPapierCache = null;
    }
  }

  if (motifPapierCache) {
    ctx.fillStyle = motifPapierCache;
    ctx.fillRect(0, 0, w, h);
  }
}

// 5.7 Granit ardoise statique (dégradé + grain subtil)
function dessinerGranit(ctx, w, h) {
  ctx.fillStyle = '#15171C';
  ctx.fillRect(0, 0, w, h);

  var grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, 'rgba(46, 52, 64, 0.20)');
  grad.addColorStop(1, 'rgba(21, 23, 28, 0.20)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  if (!motifGranitCache) {
    try {
      var off = creerCanvasHorsEcran(96, 96);
      if (off) {
        var offCtx = off.getContext('2d');
        var imgData = offCtx.createImageData(96, 96);
        var seed = 2026;
        for (var i = 0; i < 96 * 96; i++) {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          var mod = seed % 100;
          var idx = i * 4;
          if (mod < 25) {
            imgData.data[idx] = 255;
            imgData.data[idx + 1] = 255;
            imgData.data[idx + 2] = 255;
            imgData.data[idx + 3] = 12;
          } else if (mod > 75) {
            imgData.data[idx] = 0;
            imgData.data[idx + 1] = 0;
            imgData.data[idx + 2] = 0;
            imgData.data[idx + 3] = 15;
          }
        }
        offCtx.putImageData(imgData, 0, 0);
        motifGranitCache = ctx.createPattern(off, 'repeat');
      }
    } catch (err) {
      console.warn('Erreur lors de la génération du motif granit dans le worker :', err);
      motifGranitCache = null;
    }
  }

  if (motifGranitCache) {
    ctx.fillStyle = motifGranitCache;
    ctx.fillRect(0, 0, w, h);
  }
}

// 5.8 Lignes tramées LCD statiques
function dessinerLCD(ctx, w, h) {
  ctx.fillStyle = '#C4CFA1';
  ctx.fillRect(0, 0, w, h);

  var grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, 'rgba(224, 232, 192, 0.30)');
  grad.addColorStop(1, 'rgba(155, 170, 106, 0.30)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(30, 77, 31, 0.06)';
  for (var y = 0; y < h; y += 3) {
    ctx.fillRect(0, y, w, 1);
  }
}

// 5.9 Lave incandescente : pulsation magmatique + braises montantes
function dessinerLave(ctx, w, h, t) {
  ctx.fillStyle = '#140C0A';
  ctx.fillRect(0, 0, w, h);

  var pulse = 0.85 + 0.15 * (0.5 + 0.5 * Math.sin(2 * Math.PI * t / 4.0 - Math.PI / 2));
  var grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, 'rgba(255, 61, 0, ' + (0.16 * pulse) + ')');
  grad.addColorStop(1, 'rgba(122, 30, 0, ' + (0.16 * pulse) + ')');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Braises montantes (16 braises régulières)
  for (var i = 0; i < 16; i++) {
    var taille = 2.0 + (i % 3);
    var duree = 4.2 + (i % 4) * 0.9;
    var debut = (i * 0.72) % duree;
    var prog = ((t + debut) % duree) / duree;
    var y = h - prog * (h * 0.75);
    var xBase = (18 + i * 59) % Math.max(100, w - 30);
    var x = xBase + Math.sin(t * 1.6 + i) * 12;
    var opacite = prog < 0.12 ? (prog / 0.12) : (prog > 0.65 ? (1 - prog) / 0.35 : 0.88);

    ctx.fillStyle = (i % 2 === 0 ? 'rgba(255, 193, 77, ' : 'rgba(255, 106, 43, ') + (opacite * 0.75) + ')';
    ctx.beginPath();
    ctx.arc(x, y, taille / 2, 0, Math.PI * 2);
    ctx.fill();
  }
}

// 5.10 Abysses : dégradé marin abyssal + méduses bioluminescentes et bulles
function dessinerAbysses(ctx, w, h, t) {
  ctx.fillStyle = '#050E1A';
  ctx.fillRect(0, 0, w, h);

  var grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, 'rgba(11, 61, 92, 0.20)');
  grad.addColorStop(1, 'rgba(5, 14, 26, 0.20)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // 4 méduses bioluminescentes
  for (var i = 0; i < 4; i++) {
    var cycle = 15 + i * 2;
    var prog = ((t + i * 3.1) % cycle) / cycle;
    var y = (h * 0.85) - prog * (h * 0.5);
    var x = (w / 5) * (i + 1) + Math.sin(t * 0.6 + i) * 14;
    var scaleX = 1.0 - 0.14 * Math.sin(t * 2.8 + i);
    var alpha = (prog < 0.2 ? prog / 0.2 : (prog > 0.75 ? (1 - prog) / 0.25 : 0.85)) * 0.6;

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scaleX, 1);
    ctx.strokeStyle = 'rgba(34, 229, 208, ' + alpha + ')';
    ctx.lineWidth = 1.2;

    // Ombrelle cloche
    ctx.beginPath();
    ctx.moveTo(-11, 0);
    ctx.bezierCurveTo(-11, -13, 11, -13, 11, 0);
    ctx.bezierCurveTo(5, -2, -5, -2, -11, 0);
    ctx.fillStyle = 'rgba(34, 229, 208, ' + (alpha * 0.25) + ')';
    ctx.fill();
    ctx.stroke();

    // Tentacules
    ctx.lineWidth = 0.8;
    for (var tk = -6; tk <= 6; tk += 4) {
      ctx.beginPath();
      ctx.moveTo(tk, 0);
      var tx1 = tk + Math.sin(t * 3.2 + tk) * 3;
      var tx2 = tk - Math.sin(t * 3.2 + tk) * 3;
      ctx.bezierCurveTo(tx1, 7, tx2, 13, tk, 18);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Bulles ascendantes
  for (var b = 0; b < 10; b++) {
    var bDuree = 9.5 + (b % 4) * 2;
    var bProg = ((t + b * 1.4) % bDuree) / bDuree;
    var by = h - bProg * (h + 30);
    var bx = (24 + b * 71) % Math.max(100, w - 40) + Math.sin(t * 1.2 + b) * 8;
    var bRayon = 2.5 + (b % 3);
    var bAlpha = (bProg < 0.1 ? bProg / 0.1 : (bProg > 0.85 ? (1 - bProg) / 0.15 : 0.8)) * 0.35;

    ctx.strokeStyle = 'rgba(34, 229, 208, ' + bAlpha + ')';
    ctx.fillStyle = 'rgba(34, 229, 208, ' + (bAlpha * 0.15) + ')';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(bx, by, bRayon, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

// 5.11 Scène Halloween : lune avec halo, chauves-souris, citrouilles vacillantes
function dessinerHalloween(ctx, w, h, t) {
  ctx.fillStyle = '#120D1A';
  ctx.fillRect(0, 0, w, h);

  var grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, 'rgba(124, 58, 237, 0.14)');
  grad.addColorStop(1, 'rgba(255, 119, 0, 0.14)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Lune et halo pulsant (cycle 4 s)
  var lx = Math.max(80, w - 90);
  var ly = 75;
  var pulseHalo = 0.6 + 0.4 * (0.5 + 0.5 * Math.sin(2 * Math.PI * t / 4.0));
  var gHalo = ctx.createRadialGradient(lx, ly, 18, lx, ly, 75);
  gHalo.addColorStop(0, 'rgba(246, 242, 250, ' + (0.24 * pulseHalo) + ')');
  gHalo.addColorStop(1, 'rgba(246, 242, 250, 0)');
  ctx.fillStyle = gHalo;
  ctx.beginPath();
  ctx.arc(lx, ly, 75, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(246, 242, 250, 0.72)';
  ctx.beginPath();
  ctx.arc(lx, ly, 23, 0, Math.PI * 2);
  ctx.fill();

  // 4 chauves-souris traversantes
  for (var cs = 0; cs < 4; cs++) {
    var csDuree = 8 + cs * 1.5;
    var csProg = ((t + cs * 2.3) % csDuree) / csDuree;
    var versGauche = (cs % 2 === 1);
    var csX = versGauche ? (w + 40 - csProg * (w + 80)) : (-40 + csProg * (w + 80));
    var csY = 40 + cs * 35 + Math.sin(t * 1.5 + cs) * 15;
    var wingScaleY = 0.25 + 0.75 * Math.abs(Math.sin(t * 12 + cs * 2));

    ctx.save();
    ctx.translate(csX, csY);
    if (versGauche) ctx.scale(-1, 1);
    ctx.scale(1, wingScaleY);
    ctx.fillStyle = 'rgba(181, 168, 199, 0.45)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(8, -8, 14, -4);
    ctx.quadraticCurveTo(8, 2, 0, 4);
    ctx.quadraticCurveTo(-8, 2, -14, -4);
    ctx.quadraticCurveTo(-8, -8, 0, 0);
    ctx.fill();
    ctx.restore();
  }

  // 3 citrouilles au sol avec bougie vacillante
  var solY = h - 25;
  for (var cp = 0; cp < 3; cp++) {
    var cpx = (w / 4) * (cp + 1);
    var cpTaille = cp === 1 ? 22 : 18;
    var flicker = 0.55 + 0.45 * Math.sin(t * 8 + Math.cos(t * 15 + cp * 3));

    var gLueur = ctx.createRadialGradient(cpx, solY, 2, cpx, solY, cpTaille * 2);
    gLueur.addColorStop(0, 'rgba(255, 119, 0, ' + (0.35 * flicker) + ')');
    gLueur.addColorStop(1, 'rgba(255, 119, 0, 0)');
    ctx.fillStyle = gLueur;
    ctx.beginPath();
    ctx.arc(cpx, solY, cpTaille * 2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 119, 0, ' + (0.5 + 0.4 * flicker) + ')';
    ctx.beginPath();
    ctx.ellipse(cpx, solY, cpTaille, cpTaille * 0.75, 0, 0, Math.PI * 2);
    ctx.fill();

    // Yeux et sourire taillés
    ctx.fillStyle = '#120D1A';
    ctx.beginPath();
    ctx.moveTo(cpx - 6, solY - 3);
    ctx.lineTo(cpx - 3, solY - 6);
    ctx.lineTo(cpx - 1, solY - 3);
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(cpx + 1, solY - 3);
    ctx.lineTo(cpx + 3, solY - 6);
    ctx.lineTo(cpx + 6, solY - 3);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cpx, solY + 3, 5, 0.2, Math.PI - 0.2);
    ctx.stroke();
  }
}

// 5.12 Neige : 18 flocons tombant verticalement (algorithme officiel C#)
function dessinerNeige(ctx, w, h, t) {
  ctx.fillStyle = '#0A170E';
  ctx.fillRect(0, 0, w, h);

  var grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, 'rgba(16, 185, 129, 0.12)');
  grad.addColorStop(1, 'rgba(239, 68, 68, 0.12)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  var nbFlocons = 18;
  for (var i = 0; i < nbFlocons; i++) {
    var taille = 2.0 + (i % 3);
    var duree = 11.0 + (i % 5) * 1.8;
    var begin = (i * 0.65) % duree;
    var prog = ((t + begin) % duree) / duree;
    var y = prog * (h + 30) - 10;
    var xBase = 12 + ((i * 15) % Math.max(100, w - 24));
    var x = xBase + Math.sin(t * 0.75 + i) * 6;
    var opacite = 0.25 + (i % 4) * 0.08;

    ctx.fillStyle = 'rgba(245, 250, 246, ' + opacite + ')';
    ctx.beginPath();
    ctx.arc(x, y, taille / 2, 0, Math.PI * 2);
    ctx.fill();
  }
}

// 5.13 Acrylique : bandeau supérieur verre translucide statique
function dessinerAcrylique(ctx, w, h) {
  ctx.fillStyle = '#182238';
  ctx.fillRect(0, 0, w, h);

  var grad = ctx.createLinearGradient(0, 0, 0, 48);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.28)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0.08)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, 48);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.15)';
  ctx.fillRect(0, 47, w, 1);
}

// 5.14 Synthwave : dégradé coucher de soleil glissant sur 20 s
function dessinerSynthwave(ctx, w, h, t) {
  ctx.fillStyle = '#140B24';
  ctx.fillRect(0, 0, w, h);

  var dy = Math.sin(2 * Math.PI * t / 20.0) * 40;
  var grad = ctx.createLinearGradient(0, dy, w, h + dy);
  grad.addColorStop(0, 'rgba(255, 113, 206, 0.16)');
  grad.addColorStop(1, 'rgba(1, 205, 254, 0.16)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Voile néon horizontal
  var pulse = 0.5 + 0.5 * Math.sin(t * 0.6);
  var gLigne = ctx.createLinearGradient(0, h * 0.45, w, h * 0.45);
  gLigne.addColorStop(0, 'rgba(255, 113, 206, 0)');
  gLigne.addColorStop(0.5, 'rgba(185, 103, 255, ' + (0.10 * pulse) + ')');
  gLigne.addColorStop(1, 'rgba(1, 205, 254, 0)');
  ctx.fillStyle = gLigne;
  ctx.fillRect(0, h * 0.35, w, h * 0.3);
}

// Table de routage des dessinateurs par identifiant de thème
var DESSINATEURS = {
  'sombre': function (ctx, w, h, t) {
    dessinerStatiqueUni(ctx, w, h, (paletteActuelle || PALETTES['sombre']).bg);
    dessinerReseauSupervise(ctx, w, h, t);
  },
  'clair': function (ctx, w, h, t) {
    dessinerStatiqueUni(ctx, w, h, (paletteActuelle || PALETTES['clair']).bg);
    dessinerReseauSupervise(ctx, w, h, t);
  },
  'tons-de-gris': function (ctx, w, h, t) {
    dessinerStatiqueUni(ctx, w, h, (paletteActuelle || PALETTES['tons-de-gris']).bg);
    dessinerReseauSupervise(ctx, w, h, t);
  },
  'contraste-eleve': function (ctx, w, h) {
    dessinerStatiqueUni(ctx, w, h, '#000000');
  },
  'acrylique': function (ctx, w, h, t) {
    var off = obtenirMotifHorsEcran('acrylique', dessinerAcrylique, w, h);
    if (off) ctx.drawImage(off, 0, 0);
    else dessinerAcrylique(ctx, w, h);
    dessinerReseauSupervise(ctx, w, h, t);
  },
  'carbone': function (ctx, w, h, t) {
    var off = obtenirMotifHorsEcran('carbone', dessinerCarbone, w, h);
    if (off) ctx.drawImage(off, 0, 0);
    else dessinerCarbone(ctx, w, h);
    dessinerReseauSupervise(ctx, w, h, t);
  },
  'papier': function (ctx, w, h, t) {
    var off = obtenirMotifHorsEcran('papier', dessinerPapier, w, h);
    if (off) ctx.drawImage(off, 0, 0);
    else dessinerPapier(ctx, w, h);
    dessinerReseauSupervise(ctx, w, h, t);
  },
  'bretagne': function (ctx, w, h, t) {
    var off = obtenirMotifHorsEcran('bretagne', dessinerGranit, w, h);
    if (off) ctx.drawImage(off, 0, 0);
    else dessinerGranit(ctx, w, h);
    dessinerReseauSupervise(ctx, w, h, t);
  },
  'console-de-poche': function (ctx, w, h, t) {
    var off = obtenirMotifHorsEcran('console-de-poche', dessinerLCD, w, h);
    if (off) ctx.drawImage(off, 0, 0);
    else dessinerLCD(ctx, w, h);
    dessinerReseauSupervise(ctx, w, h, t);
  },
  'neon-arcade': dessinerGrilleNeon,
  'terminal-retro': dessinerCRT,
  'aurore': dessinerAurore,
  'synthwave': dessinerSynthwave,
  'volcan': dessinerLave,
  'abysses': dessinerAbysses,
  'halloween': dessinerHalloween,
  'noel': dessinerNeige
};

// ------------------------------------------------------------------------
// 5.20 Fonds au choix (réglage « Fond animé ») : indépendants du thème, aux couleurs de sa palette.
// Hasard : générateur à graine (mulberry32), donc la même image fixe à chaque chargement.
// ------------------------------------------------------------------------
var styleFond = 'nimbra';
var NOMS_STYLES = { nimbra: true, theme: true, orbes: true, constellation: true, ondes: true, points: true, aucun: true };

// Caches hors écran pour le mode Aurore / Nimbra et Orbes (zéro gradient recréé par image)
var cacheHalos = {};
var etatEtoilesNimbra = null;

function creerAlea(graine) {
  var a = graine >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    var t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fondEstClair() {
  var p = paletteActuelle || PALETTES['sombre'];
  var c = hexVersRgb(p.bg);
  return (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) > 150;
}

function rgba(hex, a) {
  var c = hexVersRgb(hex);
  return 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',' + a + ')';
}

function obtenirSpriteHalo(hex, alpha) {
  var cle = hex + '_' + alpha.toFixed(3);
  if (cacheHalos[cle]) return cacheHalos[cle];
  var off = creerCanvasHorsEcran(256, 256);
  if (!off) return null;
  var octx = off.getContext('2d');
  var g = octx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, rgba(hex, alpha));
  g.addColorStop(0.42, rgba(hex, alpha * 0.45));
  g.addColorStop(0.76, rgba(hex, alpha * 0.12));
  g.addColorStop(1, rgba(hex, 0));
  octx.fillStyle = g;
  octx.fillRect(0, 0, 256, 256);
  cacheHalos[cle] = off;
  return off;
}

// ------------------------------------------------------------------------
// Aurore (Nimbra) : reproduction du fond de nimbra.me
//   - 4 halos elliptiques très flous (violet, rose, ambre, bleu : positions, rayons, flous et opacités
//     de aurora-dark.svg / aurora-light.svg), ancrés au centre de la page comme sur nimbra.me ;
//   - mouvement du shader de nimbra.me : chaque halo dérive sur une courbe lente (deux sinus), « respire » (±10 % de
//     rayon) et subit une déformation ondulante lente de ±46 px ;
//   - en thème sombre : ciel étoilé qui scintille et étoile filante rare (NightSky de nimbra.me).
// Chaque halo est pré-rendu une seule fois dans un sprite (bord gaussien) : par image, quatre drawImage seulement.
// ------------------------------------------------------------------------
var HALOS_NIMBRA = [
  // dx, dy : centre par rapport au milieu haut de la page (px à 1440 de large) ; rx, ry : rayons ; flou : écart-type du flou
  { dx: -600, dy: -80, rx: 500, ry: 380, flou: 120, op: 0.55, neutre: '#6B4DFF', role: 'accent' },
  { dx: 630, dy: 680, rx: 410, ry: 320, flou: 120, op: 0.42, neutre: '#FF4FA0', role: 'rose' },
  { dx: -80, dy: 820, rx: 340, ry: 260, flou: 130, op: 0.28, neutre: '#FFA94D', role: 'fin' },
  { dx: 640, dy: -150, rx: 300, ry: 210, flou: 110, op: 0.26, neutre: '#3FA9FF', role: 'fin2' }
];
var cacheSpritesNimbra = {};

// Sprite d'un halo : ellipse au bord flou, même profil que le shader de nimbra.me
// (couverture = 0,5 − 0,5·tanh(1,2025·bord / (flou·√2)), bord = (distance normalisée − 1)·√(rx·ry)).
function obtenirSpriteNimbra(hex, rx, ry, flou, op) {
  var cle = hex + '_' + rx.toFixed(1) + '_' + ry.toFixed(1) + '_' + flou.toFixed(1) + '_' + op.toFixed(3);
  if (cacheSpritesNimbra[cle]) return cacheSpritesNimbra[cle];
  var ECHELLE = 0.25; // le flou est large : un sprite au quart de la taille suffit, le lissage fait le reste
  var demiW = rx + 3 * flou;
  var demiH = ry + 3 * flou;
  var pw = Math.max(8, Math.ceil(demiW * 2 * ECHELLE));
  var ph = Math.max(8, Math.ceil(demiH * 2 * ECHELLE));
  var off = creerCanvasHorsEcran(pw, ph);
  if (!off) return null;
  var octx = off.getContext('2d');
  var img = octx.createImageData(pw, ph);
  var d = img.data;
  var c = hexVersRgb(hex);
  var moy = Math.sqrt(rx * ry);
  var k = 1.2025 / (flou * 1.41421356);
  for (var j = 0; j < ph; j++) {
    var y = ((j + 0.5) / ph * 2 - 1) * demiH;
    for (var i = 0; i < pw; i++) {
      var x = ((i + 0.5) / pw * 2 - 1) * demiW;
      var dist = Math.sqrt((x * x) / (rx * rx) + (y * y) / (ry * ry));
      var bord = (dist - 1) * moy;
      var e = Math.exp(2 * k * bord);
      var couv = 1 / (1 + e); // = 0,5 − 0,5·tanh(k·bord)
      var o = (j * pw + i) * 4;
      d[o] = c.r;
      d[o + 1] = c.g;
      d[o + 2] = c.b;
      d[o + 3] = Math.round(255 * couv * op);
    }
  }
  octx.putImageData(img, 0, 0);
  var res = { canvas: off, demiW: demiW, demiH: demiH };
  cacheSpritesNimbra[cle] = res;
  return res;
}

// Ciel étoilé de nimbra.me : étoiles fixes qui scintillent (période 4,5 à 9 s, un tiers reste stable),
// léger éclat sur les plus brillantes, étoile filante toutes les 8 à 22 s.
function hashNimbra(n) {
  return Math.imul(n, 0x9e3779b1) >>> 0;
}

function obtenirEtoilesNimbra(w, h) {
  if (etatEtoilesNimbra && etatEtoilesNimbra.w === w && etatEtoilesNimbra.h === h) {
    return etatEtoilesNimbra.etoiles;
  }
  var alea = creerAlea(20261214);
  var nb = Math.max(36, Math.min(80, Math.round((w * h) / 17000)));
  var liste = [];
  for (var i = 0; i < nb; i++) {
    liste.push({
      x: alea() * w,
      y: alea() * h * 0.62, // le ciel reste en partie haute, comme sur nimbra.me
      r: alea() > 0.8 ? 1.5 : 0.9,
      o: 0.2 + alea() * 0.6
    });
  }
  etatEtoilesNimbra = { w: w, h: h, etoiles: liste, filante: null, prochaine: 3.5, graine: 0x2545f491 };
  return liste;
}

function brillanceEtoileNimbra(i, t) {
  var hs = hashNimbra(i);
  if (hs % 3 === 0) return 1;
  var a = 0.5 + 0.5 * Math.cos(2 * Math.PI * t / (4.5 + ((hs >>> 8) % 100) / 100 * 4.5) + ((hs >>> 16) % 628) / 100);
  var lisse = a * a * (3 - 2 * a);
  return 1 - 0.9 * Math.min(t / 2, 1) * (1 - lisse);
}

function hasardFilanteNimbra(etat) {
  var s = etat.graine;
  s ^= s << 13; s >>>= 0;
  s ^= s >>> 17;
  s ^= s << 5;
  etat.graine = s >>> 0;
  return (etat.graine % 10000) / 10000;
}

function dessinerCielNimbra(ctx, w, h, t) {
  var etoiles = obtenirEtoilesNimbra(w, h);
  var etat = etatEtoilesNimbra;
  var i;
  var tuilesBlanches = [[], [], [], []]; // 4 paliers d'opacité : peu de fill()
  for (i = 0; i < etoiles.length; i++) {
    var st = etoiles[i];
    var al = st.o * brillanceEtoileNimbra(i, t);
    var p = al > 0.5 ? 3 : al > 0.33 ? 2 : al > 0.18 ? 1 : 0;
    tuilesBlanches[p].push(st.x, st.y, st.r);
    if (hashNimbra(i) % 3 !== 0) {
      var sp = Math.max((brillanceEtoileNimbra(i, t) - 0.8) / 0.2, 0);
      if (sp > 0.05 && st.r > 1) {
        var rr = 7;
        var g = ctx.createRadialGradient(st.x, st.y, 0, st.x, st.y, rr);
        g.addColorStop(0, 'rgba(255,255,255,' + (0.35 * sp * sp * st.o).toFixed(3) + ')');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(st.x - rr, st.y - rr, rr * 2, rr * 2);
      }
    }
  }
  var alphas = [0.2, 0.4, 0.62, 0.85];
  for (var q = 0; q < 4; q++) {
    var arr = tuilesBlanches[q];
    if (!arr.length) continue;
    ctx.fillStyle = 'rgba(255,255,255,' + alphas[q] + ')';
    ctx.beginPath();
    for (var j = 0; j < arr.length; j += 3) {
      ctx.moveTo(arr[j] + arr[j + 2], arr[j + 1]);
      ctx.arc(arr[j], arr[j + 1], arr[j + 2], 0, Math.PI * 2);
    }
    ctx.fill();
  }

  // Étoile filante
  if (etat.filante && t - etat.filante.debut >= 1.1) etat.filante = null;
  if (!etat.filante && t >= etat.prochaine) {
    var fx = 0.15 + 0.7 * hasardFilanteNimbra(etat);
    var fy = 0.03 + 0.2 * hasardFilanteNimbra(etat);
    var ang = (18 + 20 * hasardFilanteNimbra(etat)) * Math.PI / 180;
    etat.filante = { debut: t, x: fx, y: fy, dx: (fx < 0.5 ? 1 : -1) * Math.cos(ang), dy: Math.sin(ang) };
    etat.prochaine = t + 8 + 14 * hasardFilanteNimbra(etat);
  }
  var f = etat.filante;
  if (f) {
    var u = Math.min(Math.max((t - f.debut) / 1.1, 0), 1);
    var dist = 260 * (1 - (1 - u) * (1 - u));
    var queue = Math.min(dist, 120 * (1 - 0.4 * u));
    var vis = Math.min(u / 0.12, 1) * Math.min((1 - u) / 0.35, 1);
    var sx = f.x * w;
    var sy = f.y * h * 0.62;
    var tx = sx + f.dx * dist;
    var ty = sy + f.dy * dist;
    var qx = sx + f.dx * (dist - queue);
    var qy = sy + f.dy * (dist - queue);
    var lg = ctx.createLinearGradient(tx, ty, qx, qy);
    lg.addColorStop(0, 'rgba(255,255,255,' + (0.7 * vis).toFixed(3) + ')');
    lg.addColorStop(0.35, 'rgba(255,255,255,' + (0.22 * vis).toFixed(3) + ')');
    lg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.strokeStyle = lg;
    ctx.lineCap = 'round';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(qx, qy);
    ctx.lineTo(tx, ty);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,' + vis.toFixed(3) + ')';
    ctx.beginPath();
    ctx.arc(tx, ty, 1.3, 0, Math.PI * 2);
    ctx.fill();
  }
}

// Aurore / Nimbra (rendu principal par défaut)
function dessinerNimbra(ctx, w, h, t) {
  var pal = paletteActuelle || PALETTES['sombre'];
  if (themeActif === 'contraste-eleve') {
    dessinerStatiqueUni(ctx, w, h, '#000000');
    return;
  }
  var clair = fondEstClair();
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, w, h);

  // Couleurs de nimbra.me (violet, rose, ambre, bleu) sur les thèmes neutres ; teintées par le thème actif sinon
  var neutre = (themeActif === 'sombre' || themeActif === 'clair' || themeActif === 'aurore' || themeActif === 'acrylique' || themeActif === 'tons-de-gris');
  var couleurs = neutre
    ? [HALOS_NIMBRA[0].neutre, HALOS_NIMBRA[1].neutre, HALOS_NIMBRA[2].neutre, HALOS_NIMBRA[3].neutre]
    : [pal.accent, pal.accentEnd, pal.accent, pal.accentEnd];
  // Tons-de-gris : halos gris, sans teinte
  if (themeActif === 'tons-de-gris') couleurs = [pal.accent, pal.accent, pal.accent, pal.accent];
  var kOp = clair ? 0.92 : 1;

  // Mise à l'échelle : le tracé de nimbra.me est donné pour 1440 px de large
  var s = Math.min(1, Math.max(0.55, w / 1440));
  var tt = t + 40; // nimbra.me démarre son horloge à 40 s
  for (var i = 0; i < HALOS_NIMBRA.length; i++) {
    var hl = HALOS_NIMBRA[i];
    var sp = obtenirSpriteNimbra(couleurs[i], hl.rx * s, hl.ry * s, hl.flou * s, hl.op * kOp);
    if (!sp) continue;
    var px = w / 2 + hl.dx * s;
    var py = hl.dy * s;
    // Dérive lente (deux sinus), amplitude 22 % des rayons
    var derX = (Math.sin(tt * (0.26 + i * 0.047) + i * 1.7) + 0.35 * Math.sin(tt * (0.61 + i * 0.09) + i)) * hl.rx * s * 0.22;
    var derY = (Math.cos(tt * (0.21 + i * 0.041) + i * 2.3) + 0.35 * Math.cos(tt * (0.53 + i * 0.07) + i * 0.5)) * hl.ry * s * 0.22;
    // Déformation ondulante lente (±46 px), évaluée au centre du halo
    var warpX = (Math.sin(py * 0.0042 + tt * 0.35) + 0.5 * Math.sin(py * 0.009 - tt * 0.27 + 1.3)) * 46 * s;
    var warpY = (Math.cos(px * 0.0038 - tt * 0.31) + 0.5 * Math.cos(px * 0.0081 + tt * 0.23 + 2.1)) * 46 * s;
    var respire = 1 + 0.1 * Math.sin(tt * (0.37 + i * 0.06) + i);
    var cx = px + derX - warpX;
    var cy = py + derY - warpY;
    var dw = sp.demiW * respire;
    var dh = sp.demiH * respire;
    ctx.drawImage(sp.canvas, cx - dw, cy - dh, dw * 2, dh * 2);
  }

  // Ciel étoilé : thème sombre seulement, comme nimbra.me
  if (!clair) dessinerCielNimbra(ctx, w, h, t);
}

// Orbes : grandes taches de lumière floue qui dérivent lentement (sprites pré-rendus pour fluidité)
function dessinerOrbes(ctx, w, h, t) {
  var pal = paletteActuelle || PALETTES['sombre'];
  var clair = fondEstClair();
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, w, h);
  var base = Math.max(w, h);
  var alpha = clair ? 0.2 : 0.3;
  var defs = [
    { x: 0.2, y: 0.25, r: 0.5, vx: 0.11, vy: 0.08, p: 0.0, c: pal.accent },
    { x: 0.8, y: 0.2, r: 0.45, vx: 0.07, vy: 0.12, p: 1.7, c: pal.accentEnd },
    { x: 0.55, y: 0.75, r: 0.55, vx: 0.09, vy: 0.06, p: 3.1, c: pal.accent },
    { x: 0.1, y: 0.85, r: 0.4, vx: 0.13, vy: 0.1, p: 4.6, c: pal.accentEnd },
    { x: 0.9, y: 0.7, r: 0.38, vx: 0.08, vy: 0.09, p: 5.9, c: pal.accent }
  ];
  for (var i = 0; i < defs.length; i++) {
    var d = defs[i];
    var cx = (d.x + 0.12 * Math.sin(t * d.vx + d.p)) * w;
    var cy = (d.y + 0.12 * Math.cos(t * d.vy + d.p * 1.3)) * h;
    var r = d.r * base * (1 + 0.06 * Math.sin(t * 0.2 + d.p));
    var sp = obtenirSpriteHalo(d.c, alpha);
    if (sp) {
      ctx.drawImage(sp, cx - r, cy - r, r * 2, r * 2);
    }
  }
}

// Constellation : points qui flottent, reliés quand ils se rapprochent ; la souris les attire doucement
var etatConstellation = null;
function dessinerConstellation(ctx, w, h, t) {
  var pal = paletteActuelle || PALETTES['sombre'];
  var clair = fondEstClair();
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, w, h);
  var i, j;
  if (!etatConstellation || etatConstellation.w !== w || etatConstellation.h !== h) {
    var alea = creerAlea(20261214);
    var n = Math.max(28, Math.min(90, Math.round(w * h / 22000)));
    var neufs = [];
    for (i = 0; i < n; i++) {
      var ang = alea() * Math.PI * 2;
      var v0 = 6 + alea() * 12;
      neufs.push({ x: alea() * w, y: alea() * h, vx: Math.cos(ang) * v0, vy: Math.sin(ang) * v0, r: 1 + alea() * 1.6 });
    }
    etatConstellation = { w: w, h: h, pts: neufs, t: t };
  }
  var e = etatConstellation;
  var dt = Math.max(0, Math.min(0.1, t - e.t));
  e.t = t;
  var pts = e.pts;
  for (i = 0; i < pts.length; i++) {
    var p = pts[i];
    if (!reducedMotion && animationsAutorisees && sourisX > 0) {
      var dx = sourisX - p.x, dy = sourisY - p.y, d2 = dx * dx + dy * dy;
      if (d2 < 40000 && d2 > 1) {
        var f = 18 / Math.sqrt(d2);
        p.vx += dx * f * dt * 0.05;
        p.vy += dy * f * dt * 0.05;
      }
    }
    var vit = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
    if (vit > 22) { p.vx *= 22 / vit; p.vy *= 22 / vit; }
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.x < -10) p.x = w + 10; else if (p.x > w + 10) p.x = -10;
    if (p.y < -10) p.y = h + 10; else if (p.y > h + 10) p.y = -10;
  }
  var portee = Math.min(150, Math.max(90, w / 9));
  ctx.lineWidth = 1;
  for (i = 0; i < pts.length; i++) {
    for (j = i + 1; j < pts.length; j++) {
      var ex = pts[i].x - pts[j].x, ey = pts[i].y - pts[j].y;
      var dist = Math.sqrt(ex * ex + ey * ey);
      if (dist < portee) {
        ctx.strokeStyle = rgba(pal.accent, (1 - dist / portee) * (clair ? 0.3 : 0.4));
        ctx.beginPath();
        ctx.moveTo(pts[i].x, pts[i].y);
        ctx.lineTo(pts[j].x, pts[j].y);
        ctx.stroke();
      }
    }
  }
  ctx.fillStyle = rgba(pal.accentEnd, clair ? 0.6 : 0.75);
  for (i = 0; i < pts.length; i++) {
    ctx.beginPath();
    ctx.arc(pts[i].x, pts[i].y, pts[i].r, 0, Math.PI * 2);
    ctx.fill();
  }
}

// Ondes : bandes de vagues superposées, qui glissent à des vitesses différentes
function dessinerOndes(ctx, w, h, t) {
  var pal = paletteActuelle || PALETTES['sombre'];
  var clair = fondEstClair();
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, w, h);
  for (var k = 0; k < 5; k++) {
    var y0 = h * (0.45 + k * 0.12);
    var amp = h * (0.04 + k * 0.012);
    var freq = 0.0026 - k * 0.00025;
    var vit = 0.18 + k * 0.07;
    var g = ctx.createLinearGradient(0, y0 - amp, 0, h);
    g.addColorStop(0, rgba(k % 2 ? pal.accentEnd : pal.accent, clair ? 0.18 : 0.22));
    g.addColorStop(1, rgba(pal.accent, 0));
    var haut = [];
    for (var x = 0; x <= w + 12; x += 12) {
      haut.push(y0 + Math.sin(x * freq + t * vit + k * 1.9) * amp + Math.sin(x * freq * 2.3 - t * vit * 0.7 + k) * amp * 0.35);
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (var i = 0; i < haut.length; i++) ctx.lineTo(i * 12, haut[i]);
    ctx.lineTo((haut.length - 1) * 12, h);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = rgba(pal.accent, clair ? 0.3 : 0.35);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (i = 0; i < haut.length; i++) {
      if (i === 0) ctx.moveTo(0, haut[0]); else ctx.lineTo(i * 12, haut[i]);
    }
    ctx.stroke();
  }
}

// Points : trame de points dont la taille ondule comme une houle
function dessinerPoints(ctx, w, h, t) {
  var pal = paletteActuelle || PALETTES['sombre'];
  var clair = fondEstClair();
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, w, h);
  var pas = w < 600 ? 28 : 36;
  for (var y = pas / 2; y < h + pas; y += pas) {
    for (var x = pas / 2; x < w + pas; x += pas) {
      var v = Math.sin(x * 0.012 + t * 0.7) + Math.sin(y * 0.015 - t * 0.5) + Math.sin((x + y) * 0.008 + t * 0.3);
      var k = (v + 3) / 6;
      ctx.fillStyle = rgba(k > 0.62 ? pal.accentEnd : pal.accent, (clair ? 0.12 : 0.1) + k * (clair ? 0.35 : 0.45));
      ctx.beginPath();
      ctx.arc(x, y, 0.8 + k * 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

var STYLES_FOND = {
  nimbra: dessinerNimbra,
  orbes: dessinerOrbes,
  constellation: dessinerConstellation,
  ondes: dessinerOndes,
  points: dessinerPoints,
  aucun: function (ctx, w, h) { dessinerStatiqueUni(ctx, w, h, (paletteActuelle || PALETTES['sombre']).bg); }
};

// Le fond est animé si le thème l'est, ou si un fond au choix animé le remplace (Contraste élevé reste toujours uni et fixe)
function fondAnimable() {
  if (themeActif === 'contraste-eleve') return false;
  if (styleFond !== 'theme') return styleFond !== 'aucun';
  return !!THEMES_ANIMES[themeActif];
}

// ------------------------------------------------------------------------
// 6. Moteur de rendu et boucle d'animation du Worker (plafonné à 30 i/s)
// ------------------------------------------------------------------------
function dessinerImage(t) {
  if (!ctxFond || largeurVue <= 0 || hauteurVue <= 0) return;

  ctxFond.setTransform(dpr, 0, 0, dpr, 0, 0);
  var dessinateur = (themeActif === 'contraste-eleve')
    ? DESSINATEURS['contraste-eleve']
    : ((styleFond !== 'theme' && STYLES_FOND[styleFond]) || DESSINATEURS[themeActif] || DESSINATEURS['sombre']);
  try {
    dessinateur(ctxFond, largeurVue, hauteurVue, t);
  } catch (err) {
    if (!erreursSignalees[themeActif]) {
      erreursSignalees[themeActif] = true;
      console.warn('Erreur lors du dessin du fond pour le thème « ' + themeActif + ' » dans le worker :', err);
    }
    var pal = paletteActuelle || PALETTES[themeActif] || PALETTES['sombre'];
    dessinerStatiqueUni(ctxFond, largeurVue, hauteurVue, pal.bg);
    arreterBoucle();
  }
}

// Détection de requestAnimationFrame dans le scope global du Web Worker
var supporteRaf = (typeof self.requestAnimationFrame === 'function');

function planifierProchaineImage(cb) {
  if (supporteRaf) {
    return self.requestAnimationFrame(cb);
  }
  return self.setTimeout(function () {
    cb((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now());
  }, 1000 / 30);
}

function annulerProchaineImage(id) {
  if (supporteRaf && typeof self.cancelAnimationFrame === 'function') {
    self.cancelAnimationFrame(id);
  } else {
    self.clearTimeout(id);
  }
}

// Cadence plafonnée à 30 i/s (~33 ms) : fluide sur tous les écrans (y compris 120/144 Hz) sans saturer le compositeur pendant le défilement
var INTERVALLE_MIN_MS = 32;

function boucleAnimation(timestamp) {
  animationId = null;

  if (!estAnime || !ongletVisible || reducedMotion || !animationsAutorisees) {
    return;
  }

  var delta = timestamp - dernierTempsMs;
  if (delta >= INTERVALLE_MIN_MS || delta < 0) {
    dernierTempsMs = timestamp;
    if (delta > 0 && delta < 500) {
      tempsSec += delta / 1000;
    } else {
      tempsSec += 1 / 30;
    }
    dessinerImage(tempsSec);
  }

  if (estAnime) {
    animationId = planifierProchaineImage(boucleAnimation);
  }
}

function demarrerBoucle() {
  arreterBoucle();

  if (reducedMotion || !animationsAutorisees || !fondAnimable()) {
    estAnime = false;
    dessinerImage(0);
    return;
  }

  estAnime = true;
  dernierTempsMs = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  dessinerImage(tempsSec);
  animationId = planifierProchaineImage(boucleAnimation);
}

function arreterBoucle() {
  if (animationId !== null) {
    annulerProchaineImage(animationId);
    animationId = null;
  }
  estAnime = false;
}

function evaluerEtatAnimation() {
  var doitAnimer = ongletVisible && animationsAutorisees && !reducedMotion && fondAnimable();
  if (doitAnimer) {
    demarrerBoucle();
  } else {
    arreterBoucle();
    dessinerImage(0, true);
  }
}

// ------------------------------------------------------------------------
// 7. Écouteur des messages envoyés par le fil principal
// ------------------------------------------------------------------------
self.addEventListener('message', function (e) {
  var msg = e.data;
  if (!msg || !msg.type) return;

  switch (msg.type) {
    case 'init':
      canvasFond = msg.canvas;
      if (canvasFond && canvasFond.getContext) {
        try {
          ctxFond = canvasFond.getContext('2d');
        } catch (err) {
          console.error('Erreur lors de l\'obtention du contexte 2D OffscreenCanvas dans le worker :', err);
          ctxFond = null;
        }
      }
      largeurVue = msg.largeur || 0;
      hauteurVue = msg.hauteur || 0;
      dpr = Math.min(Math.max(Number(msg.dpr) || 1, 1), 2);
      if (canvasFond) {
        canvasFond.width = Math.max(1, Math.round(largeurVue * dpr));
        canvasFond.height = Math.max(1, Math.round(hauteurVue * dpr));
      }
      if (ctxFond) ctxFond.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (msg.theme) themeActif = msg.theme;
      if (msg.palette) paletteActuelle = msg.palette;
      if (msg.styleFond && NOMS_STYLES[msg.styleFond]) styleFond = msg.styleFond;
      if (typeof msg.animationsAutorisees !== 'undefined') animationsAutorisees = !!msg.animationsAutorisees;
      if (typeof msg.reducedMotion !== 'undefined') reducedMotion = !!msg.reducedMotion;
      if (typeof msg.visible !== 'undefined') ongletVisible = !!msg.visible;

      ajusterPopulationNoeuds(largeurVue, hauteurVue);
      evaluerEtatAnimation();
      break;

    case 'redimensionner':
      largeurVue = msg.largeur || 0;
      hauteurVue = msg.hauteur || 0;
      if (msg.dpr) dpr = Math.min(Math.max(Number(msg.dpr) || 1, 1), 2);
      if (canvasFond) {
        canvasFond.width = Math.max(1, Math.round(largeurVue * dpr));
        canvasFond.height = Math.max(1, Math.round(hauteurVue * dpr));
      }
      if (ctxFond) ctxFond.setTransform(dpr, 0, 0, dpr, 0, 0);
      canvasMotifsHorsEcran = {};
      etatEtoilesNimbra = null;
      etatConstellation = null;
      ajusterPopulationNoeuds(largeurVue, hauteurVue);
      dessinerImage(tempsSec);
      break;

    case 'theme':
      themeActif = msg.theme || 'sombre';
      if (msg.palette) paletteActuelle = msg.palette;
      evaluerEtatAnimation();
      break;

    case 'style-fond':
      styleFond = (msg.style && NOMS_STYLES[msg.style]) ? msg.style : 'nimbra';
      etatConstellation = null;
      evaluerEtatAnimation();
      break;

    case 'parallaxe':
      sourisX = msg.sourisX || 0;
      sourisY = msg.sourisY || 0;
      defilementY = msg.defilementY || 0;
      break;

    case 'visibilite':
      ongletVisible = !!msg.visible;
      evaluerEtatAnimation();
      break;

    case 'animations':
      animationsAutorisees = !!msg.autorisees;
      evaluerEtatAnimation();
      break;

    case 'reduced-motion':
      reducedMotion = !!msg.active;
      evaluerEtatAnimation();
      break;

    case 'image-fixe':
      arreterBoucle();
      dessinerImage(0, true);
      break;

    default:
      console.warn('Type de message non reconnu dans fond-worker.js :', msg.type);
      break;
  }
});
