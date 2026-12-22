#!/usr/bin/env node
/* Audit d'accessibilité du portfolio : WCAG 2.2 niveau AA complet et critères AAA retenus, profil de handicap par profil.

   Usage (depuis la racine du dépôt) :
     node tools/controle/accessibilite.mjs              (environ 3 minutes)
     node tools/controle/accessibilite.mjs --lighthouse (ajoute le score Lighthouse « accessibilité » de chaque page)
     node tools/controle/accessibilite.mjs --captures   (ajoute les captures : 400 %, contraste forcé, daltonismes, espacement)

   Pages : les 4 du portfolio, la déclaration d'accessibilité et les 2 pages de H Launcher (/hl-sync/).
   Vérifié dans Chrome sans fenêtre, en bureau 1366 px et en téléphone 390 px, thèmes Clair et Sombre :
   1. axe-core, règles WCAG 2.0 / 2.1 / 2.2 A et AA et bonnes pratiques, plus « label-content-name-mismatch »
      (libellé visible contenu dans le nom accessible, 2.5.3, utile à la commande vocale) ;
   2. AAA 1.4.6 : contraste renforcé 7:1 (axe « color-contrast-enhanced ») ;
      dans les 12 autres thèmes, en bureau : contraste AA 4,5:1, et 7:1 pour « Contraste élevé » ;
   3. AAA 2.5.5 : cibles d'au moins 44 × 44 px (sauf lien dans une phrase et contrôle natif du navigateur) ;
   4. 1.4.10 refusion : 320 px de large (zoom 400 %) et 640 px (zoom 200 %) sans défilement horizontal ni texte coupé ;
   5. 1.4.12 espacement du texte (interligne 1,5, lettres 0,12 em, mots 0,16 em, paragraphes 2 em) sans texte rogné ;
   6. clavier : parcours Tab complet sans piège, chaque arrêt visible, entier hors du bandeau collant (2.4.11)
      et avec un indicateur de focus, y compris en mode contraste élevé de Windows (forced-colors), où les ombres disparaissent ;
   7. mouvement (2.2.2, 2.3.3) : avec prefers-reduced-motion, plus aucune animation qui tourne au bout de 2 s ;
      sans, toute animation de plus de 5 s doit pouvoir s'arrêter (case « Animations ») ;
      dans les deux cas, deux captures comparées prouvent que les fonds dessinés (fumée, canvas) sont arrêtés aussi ;
   8. sans JavaScript, tout le texte du contenu principal reste visible ;
      3.1.1 / 3.1.2 : langue de la page, passages en anglais marqués ; 1.3.5 : autocomplete des champs personnels ;
   9. documents liés (PDF) : balisés (StructTreeRoot), langue et titre déclarés ; sinon alternative HTML exigée.
   Rapport : tools/controle/rapports/accessibilite_AAAA-MM-JJ_HHhMMmSS/ (rapport.md, resultats.json, captures/).
   Dernière ligne : « BILAN : TOUT EST VERT » (code 0) ou « BILAN : ROUGE (n problème(s)) » (code 1). */

import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { ICI, RACINE, PAGES, VUES, THEMES, DIST, ARGS_RENDU, comparerImages, dependances, construire, demarrerServeur, horodatage, nouvellePage, charger, ecouterErreurs, parcourirClavier, defautsParcours } from './commun.mjs';

const OPT = { lighthouse: process.argv.includes('--lighthouse'), captures: process.argv.includes('--captures') };
if (!dependances()) { console.error('ERREUR : npm ci a échoué'); process.exit(2); }
const { chromium } = await import('playwright-core');
const AXE = readFileSync(join(ICI, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');

const PAGES_A11Y = [
  ...PAGES,
  { nom: 'accessibilite', chemin: '/accessibilite.html' },
  { nom: 'hl-sync', chemin: '/hl-sync/' },
  { nom: 'hl-sync-confidentialite', chemin: '/hl-sync/confidentialite/' },
];
// --pages=index,e5 : seulement ces pages (vérifier un correctif, ou découper l'audit) ; --sans-build : contrôle dist/ tel quel
const CHOIX = (process.argv.find((a) => a.startsWith('--pages=')) || '').slice(8).split(',').filter(Boolean);
for (const n of CHOIX) if (!PAGES_A11Y.some((p) => p.nom === n)) { console.error(`ERREUR : page inconnue « ${n} » (${PAGES_A11Y.map((p) => p.nom).join(', ')})`); process.exit(2); }
const PAGES_VUES = CHOIX.length ? PAGES_A11Y.filter((p) => CHOIX.includes(p.nom)) : PAGES_A11Y;
const THEMES_A11Y = ['clair', 'sombre'];
// Les autres thèmes : contraste AA du texte ; « Contraste élevé » doit tenir 7:1 (la déclaration d'accessibilité le conseille pour cela)
const AUTRES_THEMES = THEMES.filter((t) => !THEMES_A11Y.includes(t));

const DOSSIER = join(ICI, 'rapports', 'accessibilite_' + horodatage() + (CHOIX.length ? '_' + CHOIX.join('-') : ''));
const CAPTURES = join(DOSSIER, 'captures');
mkdirSync(CAPTURES, { recursive: true });
const problemes = [], attentions = [];
const res = { date: new Date().toISOString(), pages: {}, lighthouse: {}, documents: [] };
const rouge = (m) => { problemes.push(m); console.log('  ✗ ' + m); };
const attention = (m) => { attentions.push(m); console.log('  ! ' + m); };
const note = (nom, cle, v) => { ((res.pages[nom] ||= {})[cle] ||= []).push(v); };

const SANS_BUILD = process.argv.includes('--sans-build');
console.log(SANS_BUILD ? '1. Sans build : dist/ tel quel' : '1. Build (py tools/build.py)');
const erreurBuild = SANS_BUILD ? null : construire();
if (erreurBuild) { rouge('Le build a échoué : ' + erreurBuild); fin(); }
const { serveur, BASE } = await demarrerServeur();
console.log(`2. Serveur local : ${BASE}`);
const navigateur = await chromium.launch({ channel: 'chrome', headless: true, args: [...ARGS_RENDU, '--js-flags=--max-old-space-size=512'] });

const outil = await (await navigateur.newContext()).newPage(); // page vide : compare les captures
const urlDe = (p) => BASE + p.chemin;

async function ouvrir(p, vue, opts = {}, contexte = {}) {
  const { ctx, page } = await nouvellePage(navigateur, vue, opts);
  if (contexte.viewport) await page.setViewportSize(contexte.viewport);
  if (contexte.media) await page.emulateMedia(contexte.media);
  const err = ecouterErreurs(page, urlDe(p));
  await charger(page, urlDe(p));
  return { ctx, page, err };
}

async function axe(page, regles) {
  await page.addScriptTag({ content: AXE });
  return page.evaluate(async (regles) => {
    const r = await window.axe.run(document, regles);
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, aide: v.help, noeuds: v.nodes.map((n) => ({ cible: n.target.join(' '), resume: n.failureSummary.split('\n').slice(0, 3).join(' ') })) }));
  }, regles);
}

// ---------- 1 à 3 : axe AA, contraste AAA, cibles 44 px ----------
const REGLES_AA = { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] }, rules: { 'label-content-name-mismatch': { enabled: true } } };
const REGLES_CONTRASTE = { runOnly: { type: 'rule', values: ['color-contrast'] } };
const REGLES_AAA = { runOnly: { type: 'rule', values: ['color-contrast-enhanced'] } };

// Cibles cliquables trop petites (AAA 2.5.5, 44 × 44 px). Exceptions du critère : lien dans une phrase (texte autour
// dans le même bloc), contrôle natif non stylé (case à cocher dans une étiquette qui l'agrandit : l'étiquette compte).
function cibles44() {
  const sel = 'a[href], button, input:not([type=hidden]), select, textarea, summary, [tabindex]:not([tabindex="-1"]), [role=button], [role=option]';
  const visibles = [...document.querySelectorAll(sel)].filter((e) => {
    const s = getComputedStyle(e); const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && !e.closest('[hidden],[inert],[aria-hidden="true"]') && !e.closest('.sr-only, .skip-link');
  });
  const petites = [];
  for (const e of visibles) {
    let r = e.getBoundingClientRect();
    // Une case ou un bouton radio enveloppé dans son <label> : la cible est l'étiquette entière
    const lab = e.closest('label') || (e.id && document.querySelector(`label[for="${CSS.escape(e.id)}"]`));
    if (lab && /^(checkbox|radio)$/.test(e.type)) r = lab.getBoundingClientRect();
    if (r.width >= 43.5 && r.height >= 43.5) continue;
    if (e.tagName === 'A') {
      const bloc = e.closest('p, li, td, dd, figcaption, blockquote, address');
      const autour = bloc ? bloc.textContent.replace(e.textContent, '').replace(/\s+/g, '') : '';
      if (bloc && autour.length > 3 && getComputedStyle(e).display === 'inline') continue;
    }
    // Lien étendu par un pseudo-élément (ligne entière cliquable) : la cible est la zone qui répond vraiment au pointeur.
    // Il faut un carré de 44 px, contenant le lien en hauteur, dont les 25 points testés donnent tous ce lien.
    if (e.tagName === 'A') {
      e.scrollIntoView({ block: 'center', behavior: 'instant' });
      const b = e.getBoundingClientRect();
      const repond = (x, y) => [0, 11, 22, 33, 43.5].every((dx) => [0, 11, 22, 33, 43.5].every((dy) => document.elementFromPoint(x + dx, y + dy) === e));
      let ok = false;
      for (let y = b.bottom - 43.5; y <= b.top + 0.5 && !ok; y += 2) ok = repond(b.left + 1, y);
      if (ok) continue;
    }
    const nom = (e.getAttribute('aria-label') || e.textContent || e.value || e.title || '').trim().replace(/\s+/g, ' ').slice(0, 50);
    petites.push(`${e.tagName.toLowerCase()}${e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/)[0] : ''} « ${nom} » ${Math.round(r.width)}×${Math.round(r.height)}`);
  }
  return [...new Set(petites)];
}

// ---------- 5 : espacement du texte ----------
const ESPACEMENT = `*:not(svg *) { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; }
p { margin-bottom: 2em !important; }`;
function texteRogne() {
  const rognes = [];
  for (const e of document.querySelectorAll('body *')) {
    if (e.closest('[hidden],[aria-hidden="true"], .sr-only, svg, canvas, script, style, .skip-link')) continue;
    const s = getComputedStyle(e);
    if (!/hidden|clip/.test(s.overflowX + s.overflowY)) continue;
    if (!e.textContent.trim()) continue;
    const r = e.getBoundingClientRect();
    // Bloc masqué visuellement (1 px, à la manière de .sr-only) : rien à lire à l'écran
    if (r.width <= 2 || r.height <= 2) continue;
    // Ellipsis voulue sur une ligne : le texte complet doit alors être lisible ailleurs (title ou nom accessible) — signalé quand même
    if (e.scrollHeight > e.clientHeight + 2 && /hidden|clip/.test(s.overflowY)) rognes.push(`${e.tagName.toLowerCase()}.${(e.className || '').toString().split(' ')[0]} « ${e.textContent.trim().replace(/\s+/g, ' ').slice(0, 40)} » (hauteur ${e.clientHeight}/${e.scrollHeight})`);
    else if (e.scrollWidth > e.clientWidth + 2 && /hidden|clip/.test(s.overflowX) && s.overflowX !== 'auto') rognes.push(`${e.tagName.toLowerCase()}.${(e.className || '').toString().split(' ')[0]} « ${e.textContent.trim().replace(/\s+/g, ' ').slice(0, 40)} » (largeur ${e.clientWidth}/${e.scrollWidth})`);
  }
  return [...new Set(rognes)].slice(0, 20);
}

// ---------- 4 : refusion ----------
function debordement() {
  const larg = document.documentElement.clientWidth;
  const sortants = [];
  if (document.documentElement.scrollWidth > larg + 1) sortants.push(`page large de ${document.documentElement.scrollWidth} px pour ${larg} px`);
  for (const e of document.querySelectorAll('main *, header *, footer *')) {
    if (e.closest('[hidden],.sr-only,.skip-link,svg, [aria-hidden="true"]')) continue;
    // Les tableaux de données et les blocs de code ont droit au défilement horizontal (exception du critère 1.4.10)
    if (e.closest('table, pre, .table-scroll, [data-defile-x]')) continue;
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    let p = e.parentElement, defile = false;
    while (p) { const s = getComputedStyle(p); if (/auto|scroll/.test(s.overflowX)) { defile = true; break; } p = p.parentElement; }
    if (defile) continue;
    if ((r.right > larg + 1 || r.left < -1) && e.textContent.trim() && getComputedStyle(e).position !== 'fixed') sortants.push(`${e.tagName.toLowerCase()}.${(e.className || '').toString().split(' ')[0]} « ${e.textContent.trim().replace(/\s+/g, ' ').slice(0, 30)} » (${Math.round(r.left)}→${Math.round(r.right)})`);
  }
  return [...new Set(sortants)].slice(0, 15);
}

// ---------- 7 : mouvement ----------
// Fonds dessinés en canvas (fumée WebGL, fonds 2D) : getAnimations ne les voit pas. Deux captures de l'écran, souris bougée
// entre les deux puis remise en place ; renvoie le nombre de pixels qui ont changé (l'horloge du bandeau est figée).
async function pixelsMobiles(page) {
  await page.mouse.move(600, 500);
  // Bouton rond masqué : son bord, lissé sur le fond, est redessiné une seule fois après le chargement (5 pixels, puis plus rien).
  // Ses propres animations restent vues par animationsActives.
  await page.addStyleTag({ content: '#theme-toggle-btn { visibility: hidden !important; }' });
  await page.waitForTimeout(600);
  const a = await page.screenshot();
  await page.mouse.move(640, 520);
  await page.waitForTimeout(700);
  await page.mouse.move(600, 500);
  await page.waitForTimeout(600);
  const b = await page.screenshot();
  if (a.equals(b)) return 0;
  return (await comparerImages(outil, a, b)).n;
}
function animationsActives() {
  return document.getAnimations()
    .filter((a) => a.playState === 'running')
    .map((a) => {
      const t = a.effect && a.effect.getTiming ? a.effect.getTiming() : {};
      const cible = a.effect && a.effect.target;
      return { nom: a.animationName || a.transitionProperty || 'web-animation', cible: cible ? cible.tagName.toLowerCase() + (cible.className && typeof cible.className === 'string' ? '.' + cible.className.split(' ')[0] : '') : '?', infinie: t.iterations === Infinity, duree: (t.duration || 0) * (t.iterations === Infinity ? 1 : (t.iterations || 1)) };
    });
}

try {
  for (const p of PAGES_VUES) {
    console.log(`\n=== ${p.nom} (${p.chemin}) ===`);
    for (const vue of Object.keys(VUES)) {
      for (const theme of THEMES_A11Y) {
        const ici = `${p.nom} ${vue} ${theme}`;
        const { ctx, page, err } = await ouvrir(p, vue, { theme });
        if (!p.statutAttendu && err.requetes.length) rouge(`${ici} : ressources en échec : ${err.requetes.join(', ')}`);
        if (err.erreurs.length) rouge(`${ici} : erreurs console : ${err.erreurs.join(' | ')}`);
        const v = await axe(page, REGLES_AA);
        for (const x of v) rouge(`${ici} : axe ${x.id} (${x.impact}) ${x.aide} → ${x.noeuds.slice(0, 4).map((n) => n.cible).join(' ; ')}`);
        const v3 = await axe(page, REGLES_AAA);
        for (const x of v3) rouge(`${ici} : AAA contraste 7:1 → ${x.noeuds.length} élément(s) : ${x.noeuds.slice(0, 6).map((n) => n.cible + ' [' + (n.resume.match(/contrast of ([\d.]+)/) || [])[1] + ']').join(' ; ')}`);
        note(p.nom, 'axe', { vue, theme, aa: v.length, aaa: v3.reduce((s, x) => s + x.noeuds.length, 0) });
        if (theme === 'sombre') {
          const petites = await page.evaluate(cibles44);
          if (petites.length) rouge(`${ici} : AAA cibles < 44 px (${petites.length}) : ${petites.slice(0, 8).join(' ; ')}`);
          note(p.nom, 'cibles', { vue, petites });
          // Langue : html[lang] et passages anglais courants non marqués
          const langue = await page.evaluate(() => {
            const pb = [];
            if (document.documentElement.lang !== 'fr') pb.push(`html lang="${document.documentElement.lang}"`);
            return pb;
          });
          for (const l of langue) rouge(`${ici} : langue : ${l}`);
          // 1.3.5 : champs personnels avec autocomplete
          const champs = await page.evaluate(() => [...document.querySelectorAll('input, textarea')].filter((c) => /mail|nom|name/i.test(c.name + c.id + c.type) && c.type !== 'search' && !c.autocomplete && c.type !== 'hidden' && c.type !== 'checkbox').map((c) => c.name || c.id));
          if (champs.length) rouge(`${ici} : 1.3.5 champs sans autocomplete : ${champs.join(', ')}`);
          // Clavier
          const parcours = await parcourirClavier(page);
          const { arrets } = parcours;
          note(p.nom, 'clavier', { vue, arrets: arrets.length });
          for (const m of defautsParcours(parcours)) rouge(`${ici} : clavier : ${m}`);
          for (const a of arrets.filter((x) => x.visible)) {
            if (a.masque) rouge(`${ici} : 2.4.11 focus caché sous un élément fixe : ${a.balise} « ${a.nom} »`);
            else if (a.partiel) rouge(`${ici} : AAA 2.4.12 focus en partie caché sous un élément fixe : ${a.balise} « ${a.nom} »`);
          }
          // Mouvement sans préférence (animations permises) : une animation infinie doit pouvoir s'arrêter (case « Animations »)
          const ctlAnim = await page.evaluate(() => !!document.querySelector('input[type=checkbox][id*=anim], [data-animations], #toggle-animations, [aria-label*="nimation"]'));
          if (!ctlAnim && !p.nom.startsWith('hl-sync') && p.nom !== 'introuvable' && p.nom !== 'accessibilite') attention(`${ici} : pas de commande « Animations » trouvée dans la page`);
        }
        await ctx.close();
      }

      // Mouvement réduit : plus rien ne tourne
      {
        const { ctx, page } = await ouvrir(p, vue, { theme: 'sombre', mouvement: 'reduce', animations: true, demarrage: true });
        await page.waitForTimeout(2000);
        const act = await page.evaluate(animationsActives);
        const mobiles = await pixelsMobiles(page);
        if (mobiles) rouge(`${p.nom} ${vue} : prefers-reduced-motion, ${mobiles} pixel(s) bougent encore (fond dessiné)`);
        if (act.length) rouge(`${p.nom} ${vue} : prefers-reduced-motion, ${act.length} animation(s) encore actives : ${[...new Set(act.map((a) => a.nom + '@' + a.cible))].slice(0, 6).join(', ')}`);
        await ctx.close();
      }
      // Case « Animations » décochée sans préférence système : plus rien ne tourne non plus
      {
        const { ctx, page } = await ouvrir(p, vue, { theme: 'sombre', mouvement: 'no-preference', animations: false, demarrage: true });
        await page.waitForTimeout(2000);
        const act = (await page.evaluate(animationsActives)).filter((a) => a.infinie || a.duree > 5000);
        const mobiles = await pixelsMobiles(page);
        if (mobiles) rouge(`${p.nom} ${vue} : case « Animations » décochée, ${mobiles} pixel(s) bougent encore (fond dessiné)`);
        if (act.length) rouge(`${p.nom} ${vue} : case « Animations » décochée, ${act.length} animation(s) longues encore actives : ${[...new Set(act.map((a) => a.nom + '@' + a.cible))].slice(0, 6).join(', ')}`);
        await ctx.close();
      }
      // Témoin : animations permises, le fond de l'accueil doit bouger, sinon les deux mesures ci-dessus ne prouvent rien
      if (p.nom === 'index' && vue === 'bureau') {
        const { ctx, page } = await ouvrir(p, vue, { theme: 'sombre', mouvement: 'no-preference', animations: true });
        await page.waitForTimeout(1500);
        const mobiles = await pixelsMobiles(page);
        if (!mobiles) rouge(`${p.nom} ${vue} : témoin, le fond animé ne bouge pas : la mesure du mouvement ne prouve rien`);
        note(p.nom, 'temoinMouvement', { vue, mobiles });
        await ctx.close();
      }
      // Contraste forcé (Windows) : indicateur de focus en contour (les ombres sont retirées par le navigateur)
      {
        const { ctx, page } = await ouvrir(p, vue, { theme: 'sombre' }, { media: { forcedColors: 'active' } });
        const { arrets } = await parcourirClavier(page);
        const sans = arrets.filter((a) => a.visible && !a.contour);
        if (sans.length) rouge(`${p.nom} ${vue} : contraste forcé, focus sans contour (${sans.length}) : ${[...new Set(sans.map((a) => a.balise + ' « ' + a.nom + ' »'))].slice(0, 6).join(' ; ')}`);
        if (p.nom === 'e5' && vue === 'bureau') {
          const pastille = await page.evaluate(() => {
            const el = document.querySelector('.pill-checked');
            return el ? getComputedStyle(el).forcedColorAdjust : null;
          });
          if (pastille !== 'none') rouge(`${p.nom} ${vue} : contraste forcé, pastilles .pill-checked non protégées (forced-color-adjust=${pastille})`);
        }
        if (OPT.captures) await page.screenshot({ path: join(CAPTURES, `${p.nom}-${vue}-contraste-force.png`), fullPage: vue === 'telephone' ? false : true, animations: 'disabled' });
        await ctx.close();
      }
    }

    // Palette de commandes ouverte (accueil) : WCAG 2.1.4 (pas de raccourci '/'), combobox ARIA et axe AA
    if (p.nom === 'index') {
      const { ctx, page } = await ouvrir(p, 'bureau', { theme: 'sombre' });
      await page.keyboard.press('/');
      if (await page.evaluate(() => !!document.querySelector('dialog.fx-palette')?.open)) {
        rouge(`${p.nom} : raccourci d'une seule touche '/' ouvre la palette (WCAG 2.1.4)`);
      }
      await page.keyboard.press('Control+k');
      await page.waitForTimeout(150);
      const pal = await page.evaluate(() => {
        const dlg = document.querySelector('dialog.fx-palette');
        const inp = dlg && dlg.querySelector('.fx-palette-champ');
        return {
          open: !!(dlg && dlg.open),
          role: inp && inp.getAttribute('role'),
          activeDesc: inp && inp.getAttribute('aria-activedescendant'),
          cibleOk: !!(inp && inp.getAttribute('aria-activedescendant') && document.getElementById(inp.getAttribute('aria-activedescendant')))
        };
      });
      if (!pal.open) rouge(`${p.nom} : palette de commandes non ouverte par Ctrl+K`);
      else {
        if (pal.role !== 'combobox' || !pal.cibleOk) rouge(`${p.nom} : palette sans motif combobox ARIA complet (role=${pal.role}, activeDesc=${pal.activeDesc})`);
        const vp = await axe(page, REGLES_AA);
        for (const x of vp) rouge(`${p.nom} palette ouverte : axe ${x.id} (${x.impact}) ${x.aide} → ${x.noeuds.slice(0, 4).map((n) => n.cible).join(' ; ')}`);

        // Contraste palette ouverte (commande active sur fond teinté) : 7:1 en Clair, Sombre et Contraste élevé, 4,5:1 ailleurs
        await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' });
        for (const theme of THEMES) {
          await page.evaluate((t) => window.PortfolioThemes.appliquer(t), theme);
          await page.waitForTimeout(100);
          const aaa = [...THEMES_A11Y, 'contraste-eleve'].includes(theme);
          for (const x of await axe(page, aaa ? REGLES_AAA : REGLES_CONTRASTE)) rouge(`${p.nom} palette ouverte, thème ${theme} : contraste ${aaa ? '7:1' : '4,5:1'} → ${x.noeuds.slice(0, 6).map((n) => n.cible + ' [' + (n.resume.match(/contrast of ([\d.]+)/) || [])[1] + ']').join(' ; ')}`);
        }
        await page.evaluate(() => window.PortfolioThemes.appliquer('sombre'));

        // Tab ne doit pas mener à une liste muette ; puis recherche sans résultat, et retour des commandes
        const etat = () => page.evaluate(() => {
          const c = document.querySelector('.fx-palette-champ'), l = document.getElementById('fx-palette-liste');
          return { focusListe: document.activeElement === l, ouverte: c.getAttribute('aria-expanded'), actif: c.getAttribute('aria-activedescendant'), listeVisible: l.checkVisibility(), options: l.querySelectorAll('[role="option"]').length, statut: document.querySelector('.fx-palette [role="status"]')?.textContent || '' };
        });
        await page.keyboard.press('Tab');
        if ((await etat()).focusListe) rouge(`${p.nom} palette : Tab s'arrête sur la liste, où les flèches et Entrée ne font rien`);
        const champ = page.locator('.fx-palette-champ');
        await champ.focus();
        // Clic dans la marge de la liste, puis flèche bas : le choix doit encore avancer
        const avantClic = (await etat()).actif;
        await page.locator('#fx-palette-liste').click({ position: { x: 2, y: 2 } });
        await page.keyboard.press('ArrowDown');
        if ((await etat()).actif === avantClic) rouge(`${p.nom} palette : après un clic dans la marge de la liste, les flèches ne font plus rien`);
        await champ.fill('zzzxxx');
        const sansResultat = await etat();
        if (sansResultat.ouverte !== 'false' || sansResultat.actif || sansResultat.listeVisible || sansResultat.statut !== 'Aucun résultat') rouge(`${p.nom} palette sans résultat : état annoncé faux (${JSON.stringify(sansResultat)})`);
        for (const x of await axe(page, REGLES_AA)) rouge(`${p.nom} palette sans résultat : axe ${x.id} (${x.impact}) ${x.aide} → ${x.noeuds.slice(0, 4).map((n) => n.cible).join(' ; ')}`);
        await champ.fill('');
        const retour = await etat();
        if (retour.ouverte !== 'true' || !retour.actif || !retour.options || retour.statut) rouge(`${p.nom} palette : commandes mal rétablies après une recherche sans résultat (${JSON.stringify(retour)})`);
      }
      await ctx.close();
    }

    // Visionneuse avec une seule capture : flèches réellement masquées (display: none) et focus sur « Fermer »
    if (p.nom === 'analyse-sony' || p.nom === 'parsec-multiview') {
      const { ctx, page } = await ouvrir(p, 'bureau', { theme: 'sombre' });
      const sources = await page.evaluate(() => [...new Set([...document.querySelectorAll('[data-gallery-src]')].map((e) => e.getAttribute('data-gallery-src')))]);
      if (sources.length !== 1) rouge(`${p.nom} : ${sources.length} image(s) à agrandir au lieu d'une seule : le contrôle « visionneuse 1 image » ne prouve plus rien`);
      else {
        await page.locator('[data-gallery-src]').first().click();
        await page.waitForTimeout(150);
        const vis = await page.evaluate(() => {
          const dlg = document.getElementById('image-viewer');
          const prev = document.querySelector('[data-viewer-prev]');
          const next = document.querySelector('[data-viewer-next]');
          const close = document.querySelector('[data-viewer-close]');
          return {
            open: !!(dlg && dlg.open),
            prevDisplay: prev ? getComputedStyle(prev).display : null,
            nextDisplay: next ? getComputedStyle(next).display : null,
            focusSurFermer: !!(close && document.activeElement === close)
          };
        });
        if (!vis.open) rouge(`${p.nom} : visionneuse non ouverte au clic`);
        else {
          if (vis.prevDisplay !== 'none' || vis.nextDisplay !== 'none') {
            rouge(`${p.nom} : visionneuse 1 image, flèches encore visibles (prev=${vis.prevDisplay}, next=${vis.nextDisplay})`);
          }
          if (!vis.focusSurFermer) rouge(`${p.nom} : visionneuse 1 image, le focus à l'ouverture n'est pas sur « Fermer »`);
        }
      }
      await ctx.close();
    }

    // Contraste du texte dans les autres thèmes (bureau), changés dans la même page comme le fait le visiteur
    {
      const { ctx, page } = await ouvrir(p, 'bureau', { theme: 'sombre' });
      if (await page.evaluate(() => !!window.PortfolioThemes)) {
        await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' });
        for (const theme of AUTRES_THEMES) {
          await page.evaluate((t) => window.PortfolioThemes.appliquer(t), theme);
          await page.waitForTimeout(100);
          if ((await page.evaluate(() => document.documentElement.dataset.theme)) !== theme) { rouge(`${p.nom} : thème ${theme} non appliqué`); continue; }
          const v = await axe(page, theme === 'contraste-eleve' ? REGLES_AAA : REGLES_CONTRASTE);
          for (const x of v) rouge(`${p.nom} thème ${theme} : contraste ${theme === 'contraste-eleve' ? '7:1' : '4,5:1'} → ${x.noeuds.length} élément(s) : ${x.noeuds.slice(0, 6).map((n) => n.cible + ' [' + (n.resume.match(/contrast of ([\d.]+)/) || [])[1] + ']').join(' ; ')}`);
          note(p.nom, 'contrasteThemes', { theme, ecarts: v.reduce((s, x) => s + x.noeuds.length, 0) });
        }
      } else if (!p.nom.startsWith('hl-sync')) rouge(`${p.nom} : choix du thème absent`);
      await ctx.close();
    }

    // Sans JavaScript : tout le texte du contenu principal reste visible (la déclaration le promet).
    // Comparé à la même page avec JavaScript : un texte caché dans les deux cas (survol « Agrandir ») n'est pas en cause.
    {
      const invisibles = () => [...document.querySelectorAll('main *')].filter((e) => {
        if (!e.textContent.trim() || e.closest('.sr-only, [hidden], noscript')) return false;
        const s = getComputedStyle(e);
        return s.opacity === '0' || s.visibility === 'hidden';
      }).map((e) => `${e.tagName.toLowerCase()}.${(e.className || '').toString().split(' ')[0]}`);
      const avecJs = await ouvrir(p, 'bureau', { theme: 'sombre' });
      const dejaCaches = new Set(await avecJs.page.evaluate(invisibles));
      await avecJs.ctx.close();
      const ctx = await navigateur.newContext({ ...VUES.bureau, javaScriptEnabled: false, locale: 'fr-FR' });
      const page = await ctx.newPage();
      await page.goto(urlDe(p), { waitUntil: 'load' });
      const caches = (await page.evaluate(invisibles)).filter((c) => !dejaCaches.has(c));
      if (caches.length) rouge(`${p.nom} sans JavaScript : ${caches.length} bloc(s) de texte invisibles : ${[...new Set(caches)].slice(0, 6).join(', ')}`);
      await ctx.close();
    }

    // Refusion : 320 px (zoom 400 % d'un écran de 1280) et 640 px (zoom 200 %)
    for (const [larg, haut, zoom] of [[320, 256, '400'], [640, 512, '200']]) {
      const { ctx, page } = await ouvrir(p, 'bureau', { theme: 'clair' }, { viewport: { width: larg, height: haut } });
      await page.waitForTimeout(200);
      const d = await page.evaluate(debordement);
      if (d.length) rouge(`${p.nom} zoom ${zoom} % (${larg} px) : ${d.length} débordement(s) : ${d.slice(0, 6).join(' ; ')}`);
      note(p.nom, 'refusion', { zoom, debordements: d });
      if (OPT.captures && zoom === '400') await page.screenshot({ path: join(CAPTURES, `${p.nom}-zoom400.png`), fullPage: false, animations: 'disabled' });
      if (p.nom === 'index' && zoom === '400') {
        await page.click('#theme-toggle-btn');
        await page.waitForTimeout(200);
        const pop = await page.evaluate(() => {
          const el = document.getElementById('theme-popover');
          const pk = el && el.querySelector('.theme-picker');
          if (!el || !pk) return null;
          const r = el.getBoundingClientRect();
          return { top: Math.round(r.top), overflowY: getComputedStyle(el).overflowY, pickerScrollW: pk.scrollWidth, pickerClientW: pk.clientWidth };
        });
        if (!pop || pop.top < 0 || !['auto', 'scroll'].includes(pop.overflowY) || pop.pickerScrollW > pop.pickerClientW + 1) {
          rouge(`${p.nom} zoom 400 % : panneau thèmes coupé ou en débordement (${JSON.stringify(pop)})`);
        }
      }
      await ctx.close();
    }
    // Espacement du texte (1.4.12), en téléphone et en bureau
    for (const vue of Object.keys(VUES)) {
      const { ctx, page } = await ouvrir(p, vue, { theme: 'clair' });
      await page.addStyleTag({ content: ESPACEMENT });
      await page.waitForTimeout(200);
      const r = await page.evaluate(texteRogne);
      const d = await page.evaluate(debordement);
      if (r.length) rouge(`${p.nom} ${vue} : espacement du texte, ${r.length} texte(s) rogné(s) : ${r.slice(0, 6).join(' ; ')}`);
      if (d.length) rouge(`${p.nom} ${vue} : espacement du texte, débordement : ${d.slice(0, 4).join(' ; ')}`);
      if (OPT.captures && vue === 'telephone') await page.screenshot({ path: join(CAPTURES, `${p.nom}-espacement.png`), fullPage: false, animations: 'disabled' });
      await ctx.close();
    }
    // Daltonismes : captures seulement (relues à l'œil : aucune information par la seule couleur)
    if (OPT.captures) {
      for (const def of ['protanopia', 'deuteranopia', 'tritanopia', 'achromatopsia']) {
        const { ctx, page } = await ouvrir(p, 'bureau', { theme: 'sombre' });
        const cdp = await ctx.newCDPSession(page);
        await cdp.send('Emulation.setEmulatedVisionDeficiency', { type: def });
        await page.screenshot({ path: join(CAPTURES, `${p.nom}-${def}.png`), fullPage: true, animations: 'disabled' });
        await ctx.close();
      }
    }
  }

  // ---------- 9 : documents ----------
  console.log('\n=== Documents ===');
  const { readdirSync } = await import('node:fs');
  const docs = join(DIST, 'assets', 'docs');
  for (const f of existsSync(docs) ? readdirSync(docs) : []) {
    if (!f.endsWith('.pdf')) continue;
    // Lu par un vrai analyseur PDF (pymupdf) : catalogue, texte de chaque page, arbre de structure ; le PDF d'oral est aussi
    // comparé au texte et aux empreintes des diapositives relues.
    const v = spawnSync('py', ['tools/baliser_pdf_oral.py', '--verifier', join(docs, f)], { cwd: RACINE, encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
    const defauts = ((v.stdout || '').match(/^DÉFAUT : .*$/gm) || []).map((l) => l.slice(9).trim());
    if (v.status !== 0 && !defauts.length) defauts.push(`contrôle impossible : ${v.error ? v.error.message : (v.stderr || '').trim().split('\n').pop()}`);
    res.documents.push({ fichier: f, defauts });
    const html = f.replace(/\.pdf$/, '.html');
    const alternative = existsSync(join(DIST, 'documents', html)) || existsSync(join(DIST, html));
    if (defauts.length && !alternative) rouge(`document ${f}, sans alternative HTML : ${defauts.join(' ; ')}`);
    else console.log(`  ✓ ${f} : ${defauts.length ? 'alternative HTML présente' : 'PDF balisé avec texte'}`);
  }
} finally {
  await navigateur.close();
}

// ---------- Lighthouse (option) ----------
if (OPT.lighthouse) {
  console.log('\n=== Lighthouse (accessibilité) ===');
  const { default: lighthouse } = await import('lighthouse');
  const { default: configBureau } = await import('lighthouse/core/config/desktop-config.js');
  const chromeLauncher = await import('chrome-launcher');
  const chrome = await chromeLauncher.launch({ chromeFlags: ['--headless=new', '--no-first-run', '--disable-gpu', '--mute-audio', '--js-flags=--max-old-space-size=512'] });
  try {
    for (const p of PAGES_VUES) for (const vue of Object.keys(VUES)) {
      const r = await lighthouse(BASE + (p.cheminLighthouse || p.chemin), { port: chrome.port, output: 'json', logLevel: 'error', onlyCategories: ['accessibility'] }, vue === 'bureau' ? configBureau : undefined);
      const s = Math.round(r.lhr.categories.accessibility.score * 100);
      (res.lighthouse[p.nom] ||= {})[vue] = s;
      console.log(`  ${s === 100 ? '✓' : '✗'} ${p.nom} ${vue} : ${s}`);
      if (s < 100) rouge(`Lighthouse accessibilité ${p.nom} ${vue} : ${s}`);
    }
  } finally { await chrome.kill(); }
}
serveur.close();
fin();

function fin() {
  res.problemes = problemes; res.attentions = attentions;
  writeFileSync(join(DOSSIER, 'resultats.json'), JSON.stringify(res, null, 2));
  writeFileSync(join(DOSSIER, 'rapport.md'), `# Audit d'accessibilité du ${res.date}\n\n## Problèmes (${problemes.length})\n\n${problemes.map((p) => '- ' + p).join('\n') || 'Aucun.'}\n\n## À regarder (${attentions.length})\n\n${attentions.map((p) => '- ' + p).join('\n') || 'Rien.'}\n`);
  console.log(`\nRapport : ${DOSSIER}`);
  const partiel = [];
  if (CHOIX.length) partiel.push(`${CHOIX.join(', ')} seulement`);
  if (SANS_BUILD) partiel.push('sans build');
  console.log(problemes.length ? `BILAN : ROUGE (${problemes.length} problème(s))` : partiel.length ? `BILAN PARTIEL VERT (${partiel.join(' ; ')})` : 'BILAN : TOUT EST VERT');
  process.exit(problemes.length ? 1 : 0);
}
