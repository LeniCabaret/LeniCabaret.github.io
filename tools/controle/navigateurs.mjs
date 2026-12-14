#!/usr/bin/env node
/* Contrôle du portfolio dans Firefox et WebKit (moteur de Safari), comparé à Chrome.

   Usage (depuis la racine du dépôt) :
     node tools/controle/navigateurs.mjs [--rapide]

   Une fois : node tools/controle/node_modules/playwright-core/cli.js install firefox webkit
   (navigateurs de Playwright, dans %LOCALAPPDATA%\ms-playwright ; Chrome est celui installé sur la machine).

   Pour chaque moteur (Chrome, Firefox, WebKit), sans fenêtre :
   1. les 4 pages en bureau 1366 px et téléphone 390 px : statut HTTP, erreurs de la console (et du worker du fond),
      requêtes en échec, images cassées, polices Geist chargées, débordement horizontal, capture pleine page ;
      fenêtres et menus : palette de commandes (Ctrl+K), visionneuse, paramètres d'affichage (ouverture, focus placé dedans,
      fermeture à Échap, focus rendu à ce qui les a ouverts ; palette : retour du focus non exigé) ;
   2. les 17 thèmes : thème appliqué, contraste (axe) sur les 4 pages, capture du haut de l'accueil ;
   3. le fond animé (animations permises) dans les 17 thèmes, Firefox et WebKit : canvas visible, qui dessine et bouge,
      sans erreur (Chrome : déjà vérifié par controle.mjs, étape 6 bis).
   Les captures de Firefox et WebKit sont comparées à celles de Chrome : pixels qui changent de plus de 24 niveaux
   (les moteurs lissent le texte différemment : un écart de quelques % est normal ; au-delà de 15 % en pleine page
   ou de 8 % sur un écran → « à regarder », image des écarts dans ecarts/), hauteur de page, position des titres.
   Écart de mise en page notable → « à regarder » ; erreurs, débordements, images cassées, polices employées mais non chargées, fenêtres
   qui ne s'ouvrent pas, contraste → ROUGE.

   --rapide : thèmes vérifiés sur l'accueil seulement, sans axe, et fond en thème sombre seulement.

   Rapport : tools/controle/rapports/navigateurs_AAAA-MM-JJ_HHhMMmSS/ (rapport.md, resultats.json, captures/, ecarts/). */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ICI, PAGES, VUES, THEMES, FONDS_UNIS, ARGS_RENDU, dependances, construire, demarrerServeur, horodatage,
  nouvellePage, capturer, charger, ecouterErreurs, comparerImages } from './commun.mjs';

const args = process.argv.slice(2);
const RAPIDE = args.includes('--rapide');
if (!dependances()) { console.error('ERREUR : npm ci a échoué'); process.exit(2); }
const { chromium, firefox, webkit } = await import('playwright-core');
const axeSource = readFileSync(join(ICI, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');

const SEUIL_NIVEAUX = 24;      // écart par canal au-delà duquel un pixel compte comme différent entre moteurs
// Part de pixels différents au-delà de laquelle une capture est « à regarder » : pleine page, le moindre décalage
// vertical déplace tout le texte qui suit (mesuré le 11/12 : 1 à 13 % sans défaut visible) ; haut de l'accueil : 2 à 5 %.
const ECART_PIXELS_ATT = { pleinePage: 0.15, ecran: 0.08 };
const ECART_HAUTEUR_ATT = 0.03; // hauteur de page : écart relatif « à regarder »
const DERIVE_TITRES_ATT = 48;  // décalage vertical d'un titre h2 (px) « à regarder »
const BRUIT_PIXELS = 10;

const DOSSIER = join(ICI, 'rapports', 'navigateurs_' + horodatage());
const DOSSIER_CAPTURES = join(DOSSIER, 'captures');
const DOSSIER_ECARTS = join(DOSSIER, 'ecarts');
mkdirSync(DOSSIER_CAPTURES, { recursive: true });
mkdirSync(DOSSIER_ECARTS, { recursive: true });

const problemes = [], attentions = [];
const res = { date: new Date().toISOString(), rapide: RAPIDE, moteurs: {}, pages: [], themes: [], fonds: [] };
const rouge = (m) => { problemes.push(m); console.log('  ✗ ' + m); };
const attention = (m) => { attentions.push(m); console.log('  ! ' + m); };

console.log('1. Build (py tools/build.py)');
const erreurBuild = construire();
if (erreurBuild) { rouge('Le build a échoué : ' + erreurBuild); ecrireRapport(); process.exit(1); }
const { serveur, BASE } = await demarrerServeur();
console.log(`2. Serveur local : ${BASE}`);

// ---------- Moteurs ----------
const MOTEURS = [
  { nom: 'chrome', type: chromium, options: { channel: 'chrome', headless: true, args: ARGS_RENDU } },
  { nom: 'firefox', type: firefox, options: { headless: true } },
  { nom: 'webkit', type: webkit, options: { headless: true } },
];
for (const m of MOTEURS) {
  try {
    m.nav = await m.type.launch(m.options);
    res.moteurs[m.nom] = m.nav.version();
    console.log(`  ${m.nom} ${m.nav.version()}`);
  } catch (e) {
    rouge(`${m.nom} ne démarre pas (${e.message.split('\n')[0]}) — installer : node tools/controle/node_modules/playwright-core/cli.js install firefox webkit`);
  }
}
const actifs = MOTEURS.filter((m) => m.nav);
const chrome = actifs.find((m) => m.nom === 'chrome');
if (!chrome) { ecrireRapport(); process.exit(1); }
// Page Chrome qui sert à comparer les images
const pageComparaison = await (await chrome.nav.newContext()).newPage();

async function comparer(nomCapture, refBuffer, buffer, contexte, seuil) {
  const r = await comparerImages(pageComparaison, refBuffer, buffer, SEUIL_NIVEAUX);
  const part = r.n / r.total;
  if (r.png && part > seuil) writeFileSync(join(DOSSIER_ECARTS, nomCapture), Buffer.from(r.png, 'base64'));
  if (part > seuil) attention(`${contexte} : ${(part * 100).toFixed(1)} % des pixels diffèrent de Chrome (image : ecarts/${nomCapture})`);
  return { pixels: r.n, part: +(part * 100).toFixed(2), tailles: r.taille };
}

async function lancerAxe(page, regles) {
  await page.addScriptTag({ content: axeSource });
  return page.evaluate(async (regles) => {
    const r = await window.axe.run(document, { runOnly: { type: 'rule', values: regles } });
    return r.violations.map((v) => ({ id: v.id, total: v.nodes.length, noeuds: v.nodes.slice(0, 3).map((n) => n.target.join(' ')) }));
  }, regles);
}

// ---------- 3. Pages ----------
console.log('3. Pages (4 pages × 2 vues × moteurs)');
const references = new Map(); // `${page}-${vue}` → { capture, mesures } de Chrome
for (const p of PAGES) {
  for (const vue of Object.keys(VUES)) {
    for (const m of actifs) {
      const ici = `${p.nom} (${vue}, ${m.nom})`;
      const ligne = { page: p.nom, vue, moteur: m.nom };
      const { ctx, page } = await nouvellePage(m.nav, vue);
      const { erreurs, requetes } = ecouterErreurs(page, BASE + p.chemin);
      try {
        const r = await charger(page, BASE + p.chemin);
        ligne.statut = r ? r.status() : 0;
        if (ligne.statut !== (p.statutAttendu || 200)) rouge(`${ici} : statut HTTP ${ligne.statut}`);
        const nomCapture = `${p.nom}-${vue}-${m.nom}.png`;
        const capture = await capturer(page, { path: join(DOSSIER_CAPTURES, nomCapture), fullPage: true });
        const mesures = await page.evaluate(() => {
          const imgs = [...document.images].filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.getAttribute('src'));
          const h2 = [...document.querySelectorAll('main h2')].map((t) => Math.round(t.getBoundingClientRect().top + window.scrollY));
          return {
            largeur: document.documentElement.clientWidth,
            scrollWidth: document.documentElement.scrollWidth,
            hauteur: document.documentElement.scrollHeight,
            imagesCassees: imgs,
            // Familles réellement employées par un texte de la page (une police non employée n'est jamais téléchargée)
            // (affichés seulement : le texte d'une fenêtre fermée ne fait pas télécharger sa police)
            policesUtilisees: [...new Set([...document.querySelectorAll('body *')]
              .filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden')
              .filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))
              .map((e) => getComputedStyle(e).fontFamily.split(',')[0].trim().replace(/["']/g, '')))],
            policesChargees: [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/"/g, '')),
            h2,
            theme: document.documentElement.dataset.theme,
          };
        });
        Object.assign(ligne, { hauteur: mesures.hauteur, scrollWidth: mesures.scrollWidth, largeur: mesures.largeur });
        if (mesures.scrollWidth > mesures.largeur) rouge(`${ici} : débordement horizontal (${mesures.scrollWidth} px pour ${mesures.largeur})`);
        if (mesures.imagesCassees.length) rouge(`${ici} : image(s) cassée(s) : ${mesures.imagesCassees.join(', ')}`);
        for (const f of ['Geist', 'Geist Mono']) if (mesures.policesUtilisees.includes(f) && !mesures.policesChargees.includes(f)) rouge(`${ici} : police ${f} employée mais non chargée`);

        if (m.nom === 'chrome') references.set(`${p.nom}-${vue}`, { capture, mesures });
        else {
          const ref = references.get(`${p.nom}-${vue}`);
          if (ref) {
            ligne.comparaison = await comparer(nomCapture, ref.capture, capture, ici, ECART_PIXELS_ATT.pleinePage);
            const dh = (mesures.hauteur - ref.mesures.hauteur) / ref.mesures.hauteur;
            ligne.ecartHauteur = +(dh * 100).toFixed(1);
            if (Math.abs(dh) > ECART_HAUTEUR_ATT) attention(`${ici} : page ${mesures.hauteur} px de haut contre ${ref.mesures.hauteur} px dans Chrome (${ligne.ecartHauteur} %)`);
            const derive = mesures.h2.map((y, i) => Math.abs(y - (ref.mesures.h2[i] ?? y)));
            ligne.deriveTitres = derive.length ? Math.max(...derive) : 0;
            if (mesures.h2.length !== ref.mesures.h2.length) rouge(`${ici} : ${mesures.h2.length} titres h2 contre ${ref.mesures.h2.length} dans Chrome`);
            else if (ligne.deriveTitres > DERIVE_TITRES_ATT) attention(`${ici} : un titre de section est décalé de ${ligne.deriveTitres} px par rapport à Chrome`);
          }
        }

        // Fenêtres et menus : s'ouvrent, se ferment à Échap, rendent le focus
        // Fenêtre : s'ouvre, prend le focus, se ferme à Échap, rend le focus à son déclencheur (retourAttendu, évalué dans la page)
        const verifierDialogue = async (nom, ouvrir, selecteurOuvert, retourAttendu) => {
          await ouvrir();
          await page.waitForTimeout(350);
          const ouvert = await page.locator(selecteurOuvert).count();
          if (!ouvert) { rouge(`${ici} : ${nom} ne s'ouvre pas`); return; }
          let ok = true;
          const focusDedans = await page.evaluate((s) => { const d = document.querySelector(s); return !!(d && d.contains(document.activeElement)); }, selecteurOuvert);
          if (!focusDedans) { ok = false; rouge(`${ici} : ${nom} ouvert(e) sans y mettre le focus`); }
          await capturer(page, { path: join(DOSSIER_CAPTURES, `${p.nom}-${vue}-${m.nom}-${nom.replace(/\W+/g, '-')}.png`) });
          await page.keyboard.press('Escape');
          await page.waitForTimeout(300);
          if (await page.locator(selecteurOuvert).count()) { ok = false; rouge(`${ici} : ${nom} ne se ferme pas avec Échap`); }
          else if (retourAttendu && !(await page.evaluate(retourAttendu))) { ok = false; rouge(`${ici} : après ${nom}, le focus ne revient pas sur ce qui l'a ouvert(e)`); }
          if (ok) ligne[nom] = 'ok';
        };
        if (p.nom === 'index') await verifierDialogue('palette', () => page.keyboard.press('Control+k'), 'dialog.fx-palette[open]');
        if (p.nom === 'e5' || p.nom === 'mini-si') {
          const b = page.locator('[data-gallery-src]').first();
          if (await b.count()) {
            await verifierDialogue('visionneuse', async () => { await b.scrollIntoViewIfNeeded(); await b.click(); }, '#image-viewer[open]',
              () => !!document.activeElement && document.activeElement.hasAttribute('data-gallery-src'));
          }
        }
        const boutonTheme = page.locator('#theme-toggle-btn');
        if (await boutonTheme.count()) {
          await verifierDialogue('themes', () => boutonTheme.click(), '#theme-popover.is-open',
            () => !!document.activeElement && document.activeElement.id === 'theme-toggle-btn');
        } else rouge(`${ici} : bouton des paramètres d'affichage absent`);
      } catch (e) {
        rouge(`${ici} : contrôle interrompu : ${e.message.split('\n')[0]}`);
      }
      if (erreurs.length) rouge(`${ici} : erreur(s) console : ${[...new Set(erreurs)].join(' | ')}`);
      if (requetes.length) rouge(`${ici} : requête(s) en échec : ${[...new Set(requetes)].join(' | ')}`);
      ligne.erreurs = [...new Set(erreurs)]; ligne.requetes = [...new Set(requetes)];
      res.pages.push(ligne);
      await ctx.close();
    }
    console.log(`  · ${p.nom} (${vue})`);
  }
}

// ---------- 4. 17 thèmes ----------
const pagesThemes = RAPIDE ? [PAGES[0]] : PAGES;
console.log(`4. Thèmes (${THEMES.length} × ${pagesThemes.length} page(s) × ${actifs.length} moteurs${RAPIDE ? ', sans axe' : ', contraste axe'})`);
for (const theme of THEMES) {
  for (const p of pagesThemes) {
    let ref = null;
    for (const m of actifs) {
      const ici = `thème ${theme}, ${p.nom} (${m.nom})`;
      const ligne = { theme, page: p.nom, moteur: m.nom };
      const { ctx, page } = await nouvellePage(m.nav, 'bureau', { theme });
      const { erreurs, requetes } = ecouterErreurs(page, BASE + p.chemin);
      try {
        await charger(page, BASE + p.chemin);
        const actif = await page.evaluate(() => document.documentElement.dataset.theme);
        if (actif !== theme) rouge(`${ici} : thème non appliqué (lu : ${actif})`);
        const nomCapture = `theme-${theme}-${p.nom}-${m.nom}.png`;
        const capture = await capturer(page, { path: join(DOSSIER_CAPTURES, nomCapture) });
        if (m.nom === 'chrome') ref = capture;
        else if (ref) ligne.comparaison = await comparer(nomCapture, ref, capture, ici, ECART_PIXELS_ATT.ecran);
        if (!RAPIDE) {
          const v = await lancerAxe(page, ['color-contrast']);
          ligne.contraste = v.length ? v[0].total : 0;
          for (const x of v) rouge(`${ici} : contraste insuffisant sur ${x.total} élément(s), ex. ${x.noeuds.join(' ; ')}`);
        }
      } catch (e) {
        rouge(`${ici} : contrôle interrompu : ${e.message.split('\n')[0]}`);
      }
      if (erreurs.length) rouge(`${ici} : erreur(s) console : ${[...new Set(erreurs)].join(' | ')}`);
      if (requetes.length) rouge(`${ici} : requête(s) en échec : ${[...new Set(requetes)].join(' | ')}`);
      res.themes.push(ligne);
      await ctx.close();
    }
  }
  process.stdout.write(`  · ${theme}\n`);
}

// ---------- 5. Fond animé dans Firefox et WebKit ----------
const themesFond = RAPIDE ? ['sombre'] : THEMES;
const moteursFond = actifs.filter((m) => m.nom !== 'chrome');
console.log(`5. Fond animé (${themesFond.length} thème(s) × ${moteursFond.map((m) => m.nom).join(', ')}, accueil bureau)`);
for (const m of moteursFond) {
  for (const theme of themesFond) {
    const ici = `fond ${theme} (${m.nom})`;
    const { ctx, page } = await nouvellePage(m.nav, 'bureau', { theme, mouvement: 'no-preference', animations: true });
    const { erreurs, requetes } = ecouterErreurs(page, BASE + '/');
    const ligne = { theme, moteur: m.nom };
    try {
      await charger(page, BASE + '/');
      await page.waitForTimeout(1200);
      ligne.canvas = await page.evaluate(() => {
        const c = (window.PortfolioFluide && window.PortfolioFluide.etat().actif ? document.getElementById('fond-fluide') : document.getElementById('fond-theme'));
        if (!c) return null;
        const r = c.getBoundingClientRect(), s = getComputedStyle(c);
        return { largeur: Math.round(r.width), hauteur: Math.round(r.height), visible: s.display !== 'none' && s.visibility !== 'hidden' && +s.opacity > 0 };
      });
      if (!ligne.canvas) rouge(`${ici} : pas de canvas #fond-theme`);
      else if (!ligne.canvas.visible || !ligne.canvas.largeur) rouge(`${ici} : canvas invisible ou vide`);
      else {
        const avec = await page.screenshot({ path: join(DOSSIER_CAPTURES, `fond-${theme}-${m.nom}.png`) });
        await page.waitForTimeout(2000);
        const avec2 = await page.screenshot();
        await page.evaluate(() => { (window.PortfolioFluide && window.PortfolioFluide.etat().actif ? document.getElementById('fond-fluide') : document.getElementById('fond-theme')).style.visibility = 'hidden'; });
        const sans = await page.screenshot();
        ligne.pixelsDuFond = (await comparerImages(pageComparaison, avec, sans)).n;
        ligne.pixelsQuiBougent = (await comparerImages(pageComparaison, avec, avec2)).n;
        if (!FONDS_UNIS.includes(theme)) {
          if (ligne.pixelsDuFond <= BRUIT_PIXELS) rouge(`${ici} : le canvas ne dessine rien`);
          else if (ligne.pixelsQuiBougent <= BRUIT_PIXELS) rouge(`${ici} : le fond ne bouge pas en 2 s`);
        }
      }
    } catch (e) {
      rouge(`${ici} : contrôle interrompu : ${e.message.split('\n')[0]}`);
    }
    if (erreurs.length) rouge(`${ici} : erreur(s) : ${[...new Set(erreurs)].join(' | ')}`);
    if (requetes.length) rouge(`${ici} : requête(s) en échec : ${[...new Set(requetes)].join(' | ')}`);
    ligne.erreurs = [...new Set(erreurs)];
    res.fonds.push(ligne);
    await ctx.close();
  }
}

for (const m of actifs) await m.nav.close();
serveur.close();
ecrireRapport();
process.exit(problemes.length ? 1 : 0);

function ecrireRapport() {
  writeFileSync(join(DOSSIER, 'resultats.json'), JSON.stringify({ ...res, problemes, attentions }, null, 2));
  const L = [`# Contrôle Firefox et WebKit comparés à Chrome — ${new Date(res.date).toLocaleString('fr-FR')}`, ''];
  L.push(`Moteurs : ${Object.entries(res.moteurs).map(([n, v]) => `${n} ${v}`).join(', ')}${RAPIDE ? ' (--rapide)' : ''}`, '');
  L.push(problemes.length ? `## Bilan : ROUGE (${problemes.length} problème(s))` : '## Bilan : TOUT EST VERT', '');
  if (problemes.length) { L.push('### Problèmes', ''); problemes.forEach((m) => L.push('- ' + m)); L.push(''); }
  if (attentions.length) { L.push('### À regarder (ne fait pas échouer)', ''); attentions.forEach((m) => L.push('- ' + m)); L.push(''); }
  if (res.pages.length) {
    L.push('## Pages', '', `| Page | Vue | Moteur | HTTP | Hauteur (écart / Chrome) | Pixels ≠ Chrome | Titre le plus décalé | Fenêtres | Erreurs |`, '|---|---|---|---|---|---|---|---|---|');
    for (const x of res.pages) L.push(`| ${x.page} | ${x.vue} | ${x.moteur} | ${x.statut ?? '—'} | ${x.hauteur ?? '—'}${x.ecartHauteur !== undefined ? ` (${x.ecartHauteur} %)` : ''} | ${x.comparaison ? x.comparaison.part + ' %' : '—'} | ${x.deriveTitres !== undefined ? x.deriveTitres + ' px' : '—'} | ${['palette', 'visionneuse', 'themes'].filter((k) => x[k]).join(', ') || '—'} | ${(x.erreurs?.length || 0) + (x.requetes?.length || 0)} |`);
    L.push('');
  }
  if (res.themes.length) {
    L.push('## Thèmes', '', '| Thème | Page | Moteur | Pixels ≠ Chrome | Contraste (éléments en défaut) |', '|---|---|---|---|---|');
    for (const x of res.themes) L.push(`| ${x.theme} | ${x.page} | ${x.moteur} | ${x.comparaison ? x.comparaison.part + ' %' : '—'} | ${x.contraste ?? '—'} |`);
    L.push('');
  }
  if (res.fonds.length) {
    L.push('## Fond animé', '', '| Thème | Moteur | Canvas | Pixels dessinés | Pixels qui bougent en 2 s | Erreurs |', '|---|---|---|---|---|---|');
    for (const x of res.fonds) L.push(`| ${x.theme} | ${x.moteur} | ${x.canvas ? x.canvas.largeur + '×' + x.canvas.hauteur : 'absent'} | ${x.pixelsDuFond ?? '—'} | ${x.pixelsQuiBougent ?? '—'} | ${x.erreurs.length} |`);
    L.push('');
  }
  writeFileSync(join(DOSSIER, 'rapport.md'), L.join('\n'));
  console.log(`\nRapport : ${join(DOSSIER, 'rapport.md')}`);
  console.log(problemes.length ? `BILAN : ROUGE (${problemes.length} problème(s))` : 'BILAN : TOUT EST VERT');
}
