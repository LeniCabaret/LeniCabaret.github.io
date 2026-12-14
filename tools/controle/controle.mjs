#!/usr/bin/env node
/* Contrôle du portfolio en une commande.

   Usage (depuis la racine du dépôt) :
     node tools/controle/controle.mjs [--rapide] [--sans-externes] [--comparer <dossier d'un rapport>]

   Étapes : build (py tools/build.py) → serveur local sur dist/ → pour chaque page :
   liens internes et ancres, liens externes, erreurs console et requêtes en échec,
   effets selon la case « Animations » (titre de l'accueil, titres décryptés, compteurs),
   axe (WCAG 2.2 A/AA) bureau 1366 px et téléphone 390 px, contraste des 17 thèmes,
   débordement horizontal à 390 px, captures pleine page (bureau, téléphone, états ouverts),
   validation HTML (règles du standard) et métadonnées, images pas plus lourdes que leur affichage,
   impression en PDF A4, Lighthouse bureau et téléphone. Écrit tools/controle/rapports/AAAA-MM-JJ_HHhMMmSS/rapport.md
   (+ resultats.json et captures/, dont une par thème). Code de sortie 0 si tout est vert, 1 sinon.

   --rapide        : sans Lighthouse ni contraste des 17 thèmes
   --sans-externes : ne vérifie pas les liens vers d'autres sites
   --comparer D    : compare les captures à celles du rapport D (pixel par pixel), images des écarts dans captures-ecarts/

   Tout tourne sans fenêtre (Chrome headless) : rien ne passe au premier plan. */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ICI, RACINE, DIST, PAGES, VUES, THEMES, FONDS_UNIS, ARGS_RENDU, HEURE_FIGEE, dependances, construire, demarrerServeur, horodatage as horodatageDe,
  nouvellePage as nouvellePageCommune, capturer, charger, ecouterErreurs, comparerImages } from './commun.mjs';

// ---------- Options ----------
const args = process.argv.slice(2);
const OPT = {
  rapide: args.includes('--rapide'),
  sansExternes: args.includes('--sans-externes'),
  comparer: args.includes('--comparer') ? resolve(args[args.indexOf('--comparer') + 1] || '') : null,
};
if (OPT.comparer && !existsSync(join(OPT.comparer, 'captures'))) {
  console.error(`ERREUR : pas de dossier captures/ dans ${OPT.comparer}`);
  process.exit(2);
}

// ---------- Dépendances (installées dans tools/controle/node_modules) ----------
if (!dependances()) { console.error('ERREUR : npm ci a échoué'); process.exit(2); }
const { chromium } = await import('playwright-core');
const axeSource = readFileSync(join(ICI, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');

// ---------- Réglages ----------
// Pages, vues, 17 thèmes, fonds unis : commun.mjs
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// Lighthouse : sous ce score → rouge ; perf entre SEUIL_PERF_ROUGE et 90 → attention seulement (mesure locale variable).
const SEUIL_LH = { accessibility: 100, 'best-practices': 90, seo: 90 };
const SEUIL_PERF_ROUGE = 80;
const BRUIT_PIXELS = 10; // comparaison des captures : écart toléré
const SITE = 'https://lenicabaret.github.io';
// Image téléchargée plus de IMAGE_TROP_LARGE fois plus large que sa place à l'écran (et d'au moins 200 px) : rouge (srcset/sizes à revoir)
const IMAGE_TROP_LARGE = 2;
// Poids transféré au chargement (gzip, comme GitHub Pages), images différées non comprises : au-delà, « à regarder »
const POIDS_A_REGARDER = 400 * 1024;
// Impression en PDF A4 : au-delà de ce nombre de pages, rouge (garde-fou contre une feuille d'impression cassée)
const PAGES_PDF_MAX = {
  index: 8, e5: 8, 'mini-si': 9,
  'e6-microtech': 5, 'analyse-sony': 5, 'domaine-windows-glpi': 5,
  pfsense: 5, 'superviseur-jer': 5, 'parsec-multiview': 5,
};

// ---------- Rapport ----------
const maintenant = new Date();
const horodatage = horodatageDe(maintenant);
const DOSSIER = join(ICI, 'rapports', horodatage);
const DOSSIER_CAPTURES = join(DOSSIER, 'captures');
mkdirSync(DOSSIER_CAPTURES, { recursive: true });

const problemes = [];   // rouge
const attentions = [];  // à regarder, ne fait pas échouer
const res = { date: maintenant.toISOString(), options: OPT, pages: {}, externes: [], fonds: [], lighthouse: {}, themes: {}, comparaison: [], validation: {}, impression: {} };
const rouge = (m) => { problemes.push(m); console.log('  ✗ ' + m); };
const attention = (m) => { attentions.push(m); console.log('  ! ' + m); };

// ---------- 1. Build ----------
console.log('1. Build (py tools/build.py)');
const erreurBuild = construire();
if (erreurBuild) {
  rouge('Le build a échoué : ' + erreurBuild);
  ecrireRapport();
  process.exit(1);
}
console.log('  ✓ build vert');

// ---------- 1 bis. Validation HTML et métadonnées (fichiers de dist/) ----------
// html-validate avec les seules règles du standard HTML : il relève les mêmes erreurs que le validateur du W3C (vnu),
// vérifié le 11/12/2026 sur 5 erreurs (aria-label sur un div sans rôle, autocomplete sur une case à cocher), sans Java.
console.log('1 bis. Validation HTML et métadonnées');
{
  const { HtmlValidate } = await import('html-validate');
  const hv = new HtmlValidate({ extends: ['html-validate:standard'] });
  const fichiers = readdirSync(DIST).filter((f) => f.endsWith('.html'));
  const titres = new Map(), descriptions = new Map();
  const attr = (html, re) => (html.match(re) || [])[1];
  for (const f of fichiers) {
    const v = await hv.validateFile(join(DIST, f));
    const messages = v.results.flatMap((r) => r.messages);
    res.validation[f] = messages.length;
    for (const m of messages) rouge(`${f}:${m.line}:${m.column} : HTML non valide [${m.ruleId}] ${m.message}`);
    // Métadonnées : titre et description uniques, Open Graph complet, adresse canonique, 404 non indexée
    const html = readFileSync(join(DIST, f), 'utf8');
    const p404 = f === '404.html';
    const adresse = SITE + (f === 'index.html' ? '/' : '/' + f);
    // Quel que soit l'ordre des attributs (name/property avant ou après content)
    const meta = (nom) => {
      for (const [balise] of html.matchAll(/<meta\b[^>]*>/g)) {
        if (new RegExp(`\\b(?:name|property)="${nom}"`).test(balise)) return attr(balise, /\bcontent="([^"]*)"/);
      }
      return undefined;
    };
    const titre = attr(html, /<title>([^<]*)<\/title>/);
    const description = meta('description');
    if (!/<html lang="fr"/.test(html)) rouge(`${f} : <html lang="fr"> absent`);
    if (!titre) rouge(`${f} : <title> absent ou vide`);
    else { if (titres.has(titre)) rouge(`${f} : même titre que ${titres.get(titre)}`); titres.set(titre, f); }
    if (!description) rouge(`${f} : meta description absente`);
    else {
      if (description.length < 50 || description.length > 160) attention(`${f} : description de ${description.length} caractères (50 à 160 conseillés)`);
      if (descriptions.has(description)) rouge(`${f} : même description que ${descriptions.get(description)}`);
      descriptions.set(description, f);
    }
    for (const nom of ['og:type', 'og:title', 'og:description', 'og:image', 'og:image:alt', 'twitter:card']) if (!meta(nom)) rouge(`${f} : meta ${nom} absente`);
    const image = meta('og:image');
    if (image && !(image.startsWith(SITE + '/') && existsSync(join(DIST, decodeURI(image.slice(SITE.length)))))) rouge(`${f} : og:image hors du site ou introuvable dans dist/ (${image})`);
    if (p404) {
      if (meta('robots') !== 'noindex') rouge(`${f} : meta robots « noindex » absente (page introuvable)`);
    } else {
      const canonique = attr(html, /<link rel="canonical" href="([^"]*)"/);
      if (canonique !== adresse) rouge(`${f} : adresse canonique ${canonique || 'absente'} au lieu de ${adresse}`);
      if (meta('og:url') !== adresse) rouge(`${f} : og:url ${meta('og:url') || 'absente'} au lieu de ${adresse}`);
    }
  }
  // robots.txt et sitemap.xml (build.py) : toutes les pages sauf la 404, adresses absolues
  const robots = existsSync(join(DIST, 'robots.txt')) ? readFileSync(join(DIST, 'robots.txt'), 'utf8') : '';
  if (!robots.includes(`Sitemap: ${SITE}/sitemap.xml`)) rouge('robots.txt absent ou sans ligne Sitemap');
  const plan = existsSync(join(DIST, 'sitemap.xml')) ? readFileSync(join(DIST, 'sitemap.xml'), 'utf8') : '';
  const dansPlan = [...plan.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).sort();
  const attendues = fichiers.filter((f) => f !== '404.html').map((f) => SITE + (f === 'index.html' ? '/' : '/' + f)).sort();
  if (JSON.stringify(dansPlan) !== JSON.stringify(attendues)) rouge(`sitemap.xml : ${dansPlan.join(', ') || 'vide'} au lieu de ${attendues.join(', ')}`);
  console.log(`  ${fichiers.length} page(s) validée(s), ${Object.values(res.validation).reduce((a, b) => a + b, 0)} erreur(s) HTML`);
}

// ---------- 2. Serveur local sur dist/ (répond comme GitHub Pages) ----------
const { serveur, BASE } = await demarrerServeur();
console.log(`2. Serveur local : ${BASE}`);

const navigateur = await chromium.launch({ channel: 'chrome', headless: true, args: ARGS_RENDU });
// Contexte au rendu reproductible (hasard rejoué, heure figée, thème et case « Animations » posés) : commun.mjs
const nouvellePage = (vue, options) => nouvellePageCommune(navigateur, vue, options);

async function lancerAxe(page, regles) {
  await page.addScriptTag({ content: axeSource });
  return page.evaluate(async ([tags, regles]) => {
    const opts = regles ? { runOnly: { type: 'rule', values: regles } } : { runOnly: { type: 'tag', values: tags } };
    const r = await window.axe.run(document, opts);
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, aide: v.help, noeuds: v.nodes.slice(0, 5).map((n) => n.target.join(' ')), total: v.nodes.length }));
  }, [AXE_TAGS, regles || null]);
}

// ---------- 3. Pages : liens, console, axe, débordements, captures ----------
console.log('3. Pages');
const liensExternes = new Map(); // url → [pages]
const ancresParPage = new Map(); // chemin → Set(id)
const liensInternes = [];        // { depuis, url }

for (const p of PAGES) {
  const rp = (res.pages[p.nom] = { vues: {} });
  for (const vue of Object.keys(VUES)) {
    console.log(`  · ${p.nom} (${vue})`);
    const { ctx, page } = await nouvellePage(vue);
    const { erreurs: erreursConsole, requetes: requetesEchouees } = ecouterErreurs(page, BASE + p.chemin);
    // Octets reçus (corps compressé + en-têtes) : l'API Resource Timing est vide ici (horloge figée, routage de Playwright)
    const tailles = [];
    page.on('requestfinished', (r) => tailles.push(r.sizes().then((t) => t.responseBodySize + t.responseHeadersSize, () => 0)));

    const reponse = await charger(page, BASE + p.chemin);
    const statut = reponse ? reponse.status() : 0;
    const v = (rp.vues[vue] = { statut });
    if (statut !== (p.statutAttendu || 200)) rouge(`${p.nom} (${vue}) : statut HTTP ${statut} au lieu de ${p.statutAttendu || 200}`);

    // Liens (une seule fois, vue bureau)
    if (vue === 'bureau') {
      const infos = await page.evaluate(() => {
        const ids = [...document.querySelectorAll('[id]')].map((e) => e.id).concat([...document.querySelectorAll('a[name]')].map((e) => e.name));
        const refs = [];
        document.querySelectorAll('a[href], link[href]').forEach((e) => refs.push(e.href));
        document.querySelectorAll('img[src], script[src], source[src], iframe[src]').forEach((e) => refs.push(e.src));
        document.querySelectorAll('img[srcset], source[srcset]').forEach((e) => e.srcset.split(',').forEach((s) => { const u = s.trim().split(/\s+/)[0]; if (u) refs.push(new URL(u, location.href).href); }));
        document.querySelectorAll('[data-gallery-src]').forEach((e) => refs.push(new URL(e.getAttribute('data-gallery-src'), location.href).href));
        return { ids, refs };
      });
      ancresParPage.set(new URL(page.url()).pathname.replace(/\/$/, '/index.html'), new Set(infos.ids));
      for (const u of new Set(infos.refs)) {
        if (/^(mailto|tel|javascript|data):/.test(u)) continue;
        // Lien vers la page elle-même : seule son ancre est à vérifier (la page introuvable n'a pas d'adresse vérifiable).
        if (u.startsWith(BASE)) { const x = new URL(u); if (x.pathname !== p.chemin || (x.hash.length > 1 && !p.statutAttendu)) liensInternes.push({ depuis: p.nom, url: u }); }
        else if (/^https?:/.test(u)) { if (!liensExternes.has(u)) liensExternes.set(u, []); liensExternes.get(u).push(p.nom); }
      }
      v.nbLiens = infos.refs.length;
    }

    // axe
    v.axe = await lancerAxe(page);
    for (const x of v.axe) rouge(`${p.nom} (${vue}) : axe ${x.id} [${x.impact}] ${x.aide} — ${x.total} élément(s), ex. ${x.noeuds[0]}`);

    // Débordement horizontal
    v.debordement = await page.evaluate(() => {
      const largeur = document.documentElement.clientWidth;
      const fautifs = [];
      for (const e of document.querySelectorAll('body *')) {
        const r = e.getBoundingClientRect();
        if (r.width && r.right > largeur + 1) {
          // seulement le plus haut fautif d'une branche, hors éléments masqués par un parent qui coupe
          let parent = e.parentElement, coupe = false, dejaVu = false;
          while (parent && parent !== document.body) {
            const s = getComputedStyle(parent);
            if (/(hidden|auto|scroll|clip)/.test(s.overflowX)) { coupe = true; break; }
            if (fautifs.some((f) => f.el === parent)) { dejaVu = true; break; }
            parent = parent.parentElement;
          }
          if (!coupe && !dejaVu) fautifs.push({ el: e, desc: e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).join('.') : '') + ` (droite ${Math.round(r.right)} px)` });
        }
      }
      return { largeur, scrollWidth: document.documentElement.scrollWidth, fautifs: fautifs.slice(0, 10).map((f) => f.desc) };
    });
    if (v.debordement.scrollWidth > v.debordement.largeur) rouge(`${p.nom} (${vue}) : débordement horizontal (${v.debordement.scrollWidth} px pour ${v.debordement.largeur}) : ${v.debordement.fautifs.join(', ')}`);
    // html et body coupent ce qui dépasse (overflow-x: clip) : un élément au-delà du bord est donc tronqué à l'écran.
    else if (v.debordement.fautifs.length) rouge(`${p.nom} (${vue}) : contenu coupé au bord droit (dépasse la largeur, masqué par html/body) : ${v.debordement.fautifs.join(', ')}`);

    // Poids transféré au chargement (images différées non comprises : elles ne viennent qu'au défilement)
    v.poids = (await Promise.all(tailles.splice(0))).reduce((a, b) => a + b, 0);
    if (v.poids > POIDS_A_REGARDER) attention(`${p.nom} (${vue}) : ${Math.round(v.poids / 1024)} Kio transférés au chargement (plus de ${POIDS_A_REGARDER / 1024} Kio)`);

    // Captures pleine page
    await capturer(page, {path: join(DOSSIER_CAPTURES, `${p.nom}-${vue}.png`), fullPage: true });


    // États ouverts (fenêtres et menus) : pour voir le CSS qui ne s'affiche qu'à l'ouverture
    try {
    if (p.nom !== 'index' && p.nom !== 'introuvable') {
      const bouton = page.locator('[data-gallery-src]').first();
      if (await bouton.count()) {
        await bouton.click();
        await page.waitForTimeout(400);
        await capturer(page, {path: join(DOSSIER_CAPTURES, `${p.nom}-${vue}-visionneuse.png`) });
        await page.keyboard.press('Escape');
        await page.waitForTimeout(200);
      }
    }
    if (p.nom === 'index') {
      await page.keyboard.press('Control+k');
      await page.waitForTimeout(300);
      if (await page.locator('dialog[open]').count()) await capturer(page, {path: join(DOSSIER_CAPTURES, `index-${vue}-palette.png`) });
      else attention(`index (${vue}) : la palette de commandes ne s'ouvre pas avec Ctrl+K`);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
      const cmd = page.locator('[data-cmd="whoami"]');
      if (await cmd.count()) {
        await cmd.click();
        await page.waitForTimeout(300);
        await page.locator('.fx-console-champ').evaluate((e) => e.closest('section') && e.closest('section').scrollIntoView());
        await page.waitForTimeout(400); // la barre de progression du défilement suit le défilement
        await capturer(page, {path: join(DOSSIER_CAPTURES, `index-${vue}-console.png`) });
      }
    }
    const theme = page.locator('#theme-toggle-btn');
    if (await theme.count()) {
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await theme.click();
      await page.waitForTimeout(400);
      await capturer(page, {path: join(DOSSIER_CAPTURES, `${p.nom}-${vue}-themes.png`) });
      await page.keyboard.press('Escape');
    }
    } catch (e) { rouge(`${p.nom} (${vue}) : ouverture des fenêtres et menus impossible : ${e.message.split('\n')[0]}`); }

    if (erreursConsole.length) rouge(`${p.nom} (${vue}) : erreur(s) console : ${[...new Set(erreursConsole)].join(' | ')}`);
    if (requetesEchouees.length) rouge(`${p.nom} (${vue}) : requête(s) en échec : ${[...new Set(requetesEchouees)].join(' | ')}`);
    v.erreursConsole = erreursConsole; v.requetesEchouees = requetesEchouees;
    await ctx.close();
  }
}

// ---------- 3 bis. Accueil : séquence de démarrage, titre en machine à écrire, curseur, titre pour lecteur d'écran ----------
// Les trois effets sont coupés (texte final d'emblée) si la case « Animations » est décochée ou si prefers-reduced-motion,
// présents sinon (première visite) ; décocher la case pendant les effets les arrête aussitôt.
// Le titre doit toujours avoir pour nom accessible le texte complet, jamais des lettres séparées.
console.log("3 bis. Accueil : démarrage, titre et curseur selon la case « Animations », titre pour lecteur d'écran");
{
  const html = await (await fetch(BASE + '/')).text();
  const attendu = (html.match(/id="hero-title"[^>]*>([^<]*)</) || [])[1]?.trim();
  if (!attendu) rouge("titre de l'accueil introuvable dans index.html (id=\"hero-title\")");
  const snapshotAttendu = `- heading "${attendu}" [level=1]`;
  // Espion armé quand l'analyse du HTML est finie (readyState « interactive »), juste avant les scripts différés :
  // note tout curseur ou voile de démarrage créé et toute retouche du titre par les scripts
  const espion = () => {
    window.__titre = { curseur: false, retouche: false, demarrage: false };
    document.addEventListener('readystatechange', () => {
      if (document.readyState !== 'interactive') return;
      new MutationObserver((ms) => {
        for (const m of ms) {
          if (m.target.id === 'hero-title' || (m.target.closest && m.target.closest('#hero-title'))) window.__titre.retouche = true;
          for (const n of m.addedNodes) {
            if (n.classList && n.classList.contains('terminal-cursor')) window.__titre.curseur = true;
            if (n.classList && n.classList.contains('fx-boot')) window.__titre.demarrage = true;
          }
        }
      }).observe(document, { childList: true, subtree: true, characterData: true });
    });
  };
  const lire = async (page) => {
    const etat = await page.evaluate(() => {
      const h = document.getElementById('hero-title');
      const lettres = h && h.querySelector('[aria-hidden="true"]');
      return {
        ...window.__titre,
        visible: h ? (lettres || h).textContent.trim() : null, // texte affiché (sans le texte réservé aux lecteurs d'écran)
        enfants: h ? h.children.length : -1,
        ariaLabel: h ? h.getAttribute('aria-label') : null,
        curseurPresent: !!document.querySelector('.terminal-cursor'),
        demarragePresent: !!document.querySelector('.fx-boot'),
        // Ce que donne un copier-coller du bloc du titre (le nom ne doit y être qu'une fois)
        copie: (() => {
          if (!h) return '';
          const r = document.createRange(); r.selectNodeContents(h.parentElement);
          const s = getSelection(); s.removeAllRanges(); s.addRange(r);
          const t = s.toString(); s.removeAllRanges(); return t;
        })(),
      };
    });
    etat.nomAccessible = (await page.locator('#hero-title').ariaSnapshot()).trim();
    return etat;
  };
  const cas = [
    { nom: 'case « Animations » décochée', mouvement: 'no-preference', animations: false, effet: false },
    { nom: 'prefers-reduced-motion', mouvement: 'reduce', animations: true, effet: false },
    { nom: 'animations permises', mouvement: 'no-preference', animations: true, effet: true },
    { nom: 'case décochée pendant les effets', mouvement: 'no-preference', animations: true, effet: true, decocher: true },
  ];
  res.titre = [];
  for (const c of cas) {
    // Première visite de la session : la séquence de démarrage est permise
    const { ctx, page } = await nouvellePage('bureau', { mouvement: c.mouvement, animations: c.animations, demarrage: true });
    const { erreurs } = ecouterErreurs(page, BASE + '/');
    await ctx.addInitScript(espion);
    await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(300);
    const debut = await lire(page);
    const err = (m) => rouge(`accueil (${c.nom}) : ${m}`);
    let fin;
    if (c.decocher) {
      await page.evaluate(() => window.PortfolioThemes.definirAnimations(false));
      fin = await lire(page); // aussitôt, sans attendre
      if (fin.enfants !== 0) err('lettres encore découpées juste après avoir décoché la case');
      if (fin.ariaLabel !== null) err('aria-label laissé sur le titre redevenu texte simple');
      if (fin.demarragePresent) err('séquence de démarrage encore affichée juste après avoir décoché la case');
      // Plus tard : aucune minuterie oubliée ne doit relancer un effet
      await page.evaluate(() => { window.__titre.retouche = false; window.__titre.curseur = false; window.__titre.demarrage = false; });
      await page.waitForTimeout(4200);
      const apres = await lire(page);
      if (apres.retouche || apres.curseur || apres.curseurPresent || apres.demarrage || apres.demarragePresent || apres.visible !== attendu) err("un effet reprend après l'arrêt");
    } else {
      await page.waitForTimeout(4200); // effets finis : démarrage ≈ 1,7 s, lettres 45 ms chacune, curseur 3 s + fondu 0,5 s
      fin = await lire(page);
    }
    res.titre.push({ cas: c.nom, debut, fin, erreurs: [...erreurs] });
    if (fin.visible !== attendu) err(`texte affiché à la fin « ${fin.visible} » au lieu de « ${attendu} »`);
    for (const [quand, e] of [['pendant', debut], ['à la fin', fin]])
      if (e.nomAccessible !== snapshotAttendu) err(`titre lu par un lecteur d'écran ${quand} : « ${e.nomAccessible.replace(/\n/g, ' ')} » au lieu de « ${snapshotAttendu} »`);
    for (const [quand, e] of [['pendant', debut], ['à la fin', fin]]) {
      const n = e.copie.split(attendu).length - 1;
      if (n !== 1) err(`copier-coller du titre ${quand} : le nom y figure ${n} fois`);
    }
    if (fin.curseurPresent) err('curseur encore présent à la fin');
    if (fin.demarragePresent) err('séquence de démarrage encore affichée à la fin');
    if (c.effet) {
      if (!debut.curseur) err('pas de curseur alors que les animations sont permises');
      if (!debut.retouche) err("pas d'effet machine à écrire alors que les animations sont permises");
      if (!debut.demarrage) err('pas de séquence de démarrage à la première visite alors que les animations sont permises');
    } else {
      if (debut.curseur || fin.curseur) err('un curseur a été créé');
      if (debut.retouche || fin.retouche) err('le titre a été retouché (effet machine à écrire)');
      if (debut.demarrage || fin.demarrage) err('la séquence de démarrage a été jouée');
      if (debut.visible !== attendu) err(`texte au chargement « ${debut.visible} » au lieu de « ${attendu} »`);
    }
    if (erreurs.length) err(`erreur(s) : ${[...new Set(erreurs)].join(' | ')}`);
    await ctx.close();
  }
}

// ---------- 3 ter. Titres de section « décryptés » (fx.js) et compteurs de l'accueil (site.js) ----------
// Comme le titre de l'accueil : coupés (valeur ou texte final d'emblée) si la case « Animations » est décochée ou si
// prefers-reduced-motion, joués sinon ; décocher la case pendant l'effet rend aussitôt le texte final, et plus rien ne bouge ensuite.
// Titres testés sur la page Mini-SI (titres simples ; ceux de l'accueil et de l'E5 contiennent des badges et ne sont pas décryptés).
console.log('3 ter. Titres décryptés (Mini-SI) et compteurs (accueil) selon la case « Animations »');
{
  const htmlAccueil = await (await fetch(BASE + '/')).text();
  // Valeurs finales à l'heure figée de nouvellePage : âge depuis le 20/07/1998, années de bénévolat depuis 2016 (site.js)
  const h = HEURE_FIGEE;
  const age = h.getFullYear() - 1998 - ((h.getMonth() < 6 || (h.getMonth() === 6 && h.getDate() < 20)) ? 1 : 0);
  const finals = {
    'data-stat-uptime': String(age),
    'data-stat-benevolat': String(h.getFullYear() - 2016),
    'data-stat-e5': (htmlAccueil.match(/data-stat-e5[^>]*data-count="(\d+)"/) || [])[1] || '?',
  };
  // Espion armé à la fin de l'analyse du HTML, avant les scripts différés : textes d'origine des titres,
  // nombre de retouches des titres, valeurs successives affichées par chaque compteur
  const espion = () => {
    window.__fx = { originaux: [], retouchesTitres: 0, valeurs: {} };
    document.addEventListener('readystatechange', () => {
      if (document.readyState !== 'interactive') return;
      window.__fx.originaux = [...document.querySelectorAll('main h2')].map((t) => t.textContent);
      new MutationObserver((ms) => {
        for (const m of ms) {
          const e = m.target.nodeType === 1 ? m.target : m.target.parentElement;
          if (!e || !e.closest) continue;
          if (e.closest('main h2')) window.__fx.retouchesTitres++;
          const c = e.closest('[data-stat-uptime],[data-stat-benevolat],[data-stat-e5]');
          if (c) {
            const cle = ['data-stat-uptime', 'data-stat-benevolat', 'data-stat-e5'].find((a) => c.hasAttribute(a));
            const l = (window.__fx.valeurs[cle] = window.__fx.valeurs[cle] || []);
            if (l[l.length - 1] !== c.textContent) l.push(c.textContent);
          }
        }
      }).observe(document, { childList: true, subtree: true, characterData: true });
    });
  };
  const lire = (page) => page.evaluate(() => {
    const titres = [...document.querySelectorAll('main h2')];
    const compteurs = {};
    for (const a of ['data-stat-uptime', 'data-stat-benevolat', 'data-stat-e5']) {
      const c = document.querySelector(`[${a}]`);
      if (c) compteurs[a] = c.textContent;
    }
    return {
      ...window.__fx,
      valeurs: JSON.parse(JSON.stringify(window.__fx.valeurs)),
      titres: titres.map((t) => t.textContent),
      ariaLabels: titres.filter((t) => t.hasAttribute('aria-label')).length,
      compteurs,
    };
  });
  // Fait apparaître chaque titre (l'effet part à 60 % de visibilité) puis revient en haut
  const parcourir = (page) => page.evaluate(async () => {
    for (const t of document.querySelectorAll('main h2')) {
      t.scrollIntoView({ block: 'center' });
      await new Promise((ok) => setTimeout(ok, 120));
    }
    window.scrollTo(0, 0);
  });
  const cas = [
    { nom: 'case « Animations » décochée', mouvement: 'no-preference', animations: false, effet: false },
    { nom: 'prefers-reduced-motion', mouvement: 'reduce', animations: true, effet: false },
    { nom: 'animations permises', mouvement: 'no-preference', animations: true, effet: true },
    { nom: 'case décochée pendant les effets', mouvement: 'no-preference', animations: true, effet: true, decocher: true },
  ];
  res.animations = [];
  for (const c of cas) {
    const ligne = { cas: c.nom };
    // Titres décryptés : page Mini-SI
    {
      const { ctx, page } = await nouvellePage('bureau', { mouvement: c.mouvement, animations: c.animations });
      const { erreurs } = ecouterErreurs(page, BASE + '/mini-si-albatros.html');
      await ctx.addInitScript(espion);
      await page.goto(BASE + '/mini-si-albatros.html', { waitUntil: 'load' });
      const err = (m) => rouge(`titres Mini-SI (${c.nom}) : ${m}`);
      if (c.decocher) {
        // Un titre en cours de décryptage (effet de 550 ms), puis la case décochée
        await page.evaluate(() => document.querySelectorAll('main h2')[1].scrollIntoView({ block: 'center' }));
        await page.waitForTimeout(150);
        const pendant = await lire(page);
        // Un titre doit être encore brouillé à cet instant, sinon l'arrêt en cours d'effet n'est pas exercé
        if (pendant.titres.join('|') === pendant.originaux.join('|')) err("aucun titre en cours de décryptage avant de décocher la case (l'essai ne prouve rien)");
        await page.evaluate(() => window.PortfolioThemes.definirAnimations(false));
        // Trois images au plus (comptées en images, pas en millisecondes : sous charge, 60 ms pouvaient ne pas suffire)
        await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(ok)))));
        const juste = await lire(page);
        if (juste.titres.join('|') !== juste.originaux.join('|')) err(`titre encore brouillé juste après avoir décoché la case : ${juste.titres.filter((t, i) => t !== juste.originaux[i]).join(' ; ')}`);
        await page.evaluate(() => { window.__fx.retouchesTitres = 0; });
        await parcourir(page);
        await page.waitForTimeout(700);
        const apres = await lire(page);
        if (apres.retouchesTitres) err(`${apres.retouchesTitres} retouche(s) de titres après avoir décoché la case`);
        ligne.titres = { retouches: pendant.retouchesTitres, apres: apres.retouchesTitres };
      } else {
        await parcourir(page);
        await page.waitForTimeout(800); // dernier effet fini
        const fin = await lire(page);
        if (c.effet && !fin.retouchesTitres) err("aucun titre décrypté alors que les animations sont permises");
        if (!c.effet && fin.retouchesTitres) err(`${fin.retouchesTitres} retouche(s) des titres alors que l'effet doit être coupé`);
        ligne.titres = { retouches: fin.retouchesTitres };
      }
      const fin = await lire(page);
      if (!fin.originaux.length) err('aucun titre h2 dans main');
      if (fin.titres.join('|') !== fin.originaux.join('|')) err(`titres finaux différents du HTML : ${fin.titres.filter((t, i) => t !== fin.originaux[i]).join(' ; ')}`);
      if (fin.ariaLabels) err(`${fin.ariaLabels} aria-label laissé(s) sur les titres`);
      if (erreurs.length) err(`erreur(s) : ${[...new Set(erreurs)].join(' | ')}`);
      await ctx.close();
    }
    // Compteurs : accueil (tuiles en haut de page, montée de 0,8 à 0,9 s dès le chargement)
    {
      const { ctx, page } = await nouvellePage('bureau', { mouvement: c.mouvement, animations: c.animations });
      const { erreurs } = ecouterErreurs(page, BASE + '/');
      await ctx.addInitScript(espion);
      await page.goto(BASE + '/', { waitUntil: 'load' });
      const err = (m) => rouge(`compteurs de l'accueil (${c.nom}) : ${m}`);
      const intermediaires = (v) => Object.entries(v.valeurs).flatMap(([a, l]) => l.filter((x) => x !== finals[a]).map((x) => `${a}=${x}`));
      if (c.decocher) {
        await page.waitForTimeout(250);
        // Un compteur doit être encore en train de monter à cet instant, sinon l'arrêt en cours d'effet n'est pas exercé
        const avant = await lire(page);
        if (!Object.entries(finals).some(([a, v]) => avant.compteurs[a] !== v && avant.compteurs[a] !== '0')) err("compteurs déjà à leur valeur finale avant de décocher la case (l'essai ne prouve rien)");
        await page.evaluate(() => window.PortfolioThemes.definirAnimations(false));
        await page.waitForTimeout(60);
        const juste = await lire(page);
        for (const [a, v] of Object.entries(finals)) if (juste.compteurs[a] !== v) err(`${a} affiche « ${juste.compteurs[a]} » juste après avoir décoché la case au lieu de « ${v} »`);
        await page.evaluate(() => { window.__fx.valeurs = {}; });
        await page.waitForTimeout(1200);
        const apres = await lire(page);
        if (Object.keys(apres.valeurs).length) err(`un compteur bouge encore après avoir décoché la case : ${JSON.stringify(apres.valeurs)}`);
        ligne.compteurs = { intermediaires: intermediaires(juste).length };
      } else {
        await page.waitForTimeout(1500);
        const fin = await lire(page);
        const inter = intermediaires(fin);
        if (c.effet && !inter.length) err('aucune montée des compteurs alors que les animations sont permises');
        if (!c.effet && inter.length) err(`valeurs intermédiaires affichées alors que l'effet doit être coupé : ${inter.slice(0, 6).join(', ')}`);
        ligne.compteurs = { intermediaires: inter.length };
      }
      const fin = await lire(page);
      for (const [a, v] of Object.entries(finals)) if (fin.compteurs[a] !== v) err(`${a} affiche « ${fin.compteurs[a]} » à la fin au lieu de « ${v} »`);
      ligne.valeursFinales = fin.compteurs;
      if (erreurs.length) err(`erreur(s) : ${[...new Set(erreurs)].join(' | ')}`);
      await ctx.close();
    }
    res.animations.push(ligne);
  }
}

// Liens internes : fichier présent + ancre présente
console.log('4. Liens internes');
let nbInternes = 0;
for (const { depuis, url } of liensInternes) {
  const u = new URL(url);
  const chemin = u.pathname.endsWith('/') ? u.pathname + 'index.html' : u.pathname;
  nbInternes++;
  const r = await fetch(BASE + chemin);
  if (r.status !== 200) { rouge(`lien mort dans ${depuis} : ${u.pathname} → ${r.status}`); continue; }
  if (u.hash && u.hash.length > 1) {
    let ids = ancresParPage.get(chemin);
    if (!ids) {
      const html = await r.text();
      ids = new Set([...html.matchAll(/\sid=["']([^"']+)["']/g)].map((m) => m[1]));
      ancresParPage.set(chemin, ids);
    }
    const id = decodeURIComponent(u.hash.slice(1));
    if (!ids.has(id)) rouge(`ancre introuvable dans ${depuis} : ${u.pathname}${u.hash}`);
  }
}
console.log(`  ${nbInternes} lien(s) interne(s) vérifié(s)`);

// Liens externes
if (!OPT.sansExternes) {
  console.log(`5. Liens externes (${liensExternes.size})`);
  for (const [url, depuis] of liensExternes) {
    // canonique et og:url pointent vers le site en ligne : vérifiés comme les autres
    let statut = 0, erreur = '';
    for (const methode of ['HEAD', 'GET']) {
      try {
        const r = await fetch(url, { method: methode, redirect: 'follow', signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'Mozilla/5.0 (controle-portfolio)' } });
        statut = r.status; erreur = '';
        if (statut < 400) break;
      } catch (e) { erreur = e.cause?.code || e.name; }
    }
    res.externes.push({ url, depuis: [...new Set(depuis)], statut, erreur });
    if (statut === 404 || statut === 410) rouge(`lien externe mort (${statut}) : ${url} (dans ${[...new Set(depuis)].join(', ')})`);
    else if (!statut || statut >= 400) attention(`lien externe à vérifier (${statut || erreur}) : ${url} — certains sites refusent les robots`);
  }
} else console.log('5. Liens externes : ignorés (--sans-externes)');

// ---------- 6. Contraste des 17 thèmes ----------
if (!OPT.rapide) {
  console.log('6. Contraste des 17 thèmes (axe color-contrast, bureau)');
  for (const theme of THEMES) {
    const t = (res.themes[theme] = {});
    for (const p of PAGES) {
      const { ctx, page } = await nouvellePage('bureau', { theme });
      await charger(page, BASE + p.chemin);
      const actif = await page.evaluate(() => document.documentElement.dataset.theme);
      if (actif !== theme) rouge(`thème ${theme} non appliqué sur ${p.nom} (lu : ${actif})`);
      // Capture par thème (accueil en entier, haut de page ailleurs) : sert à la comparaison avant/après
      await capturer(page, {path: join(DOSSIER_CAPTURES, `theme-${theme}-${p.nom}.png`), fullPage: p.nom === 'index' });
      const v = await lancerAxe(page, ['color-contrast']);
      t[p.nom] = v.length ? v[0].total : 0;
      for (const x of v) rouge(`thème ${theme}, ${p.nom} : contraste insuffisant sur ${x.total} élément(s), ex. ${x.noeuds.join(' ; ')}`);
      await ctx.close();
    }
  }
}

const STYLES_FOND_CHOIX = ['fumee', 'plasma', 'caustiques', 'encre', 'nimbra', 'theme', 'orbes', 'constellation', 'ondes', 'points', 'aucun'];

// ---------- 6 bis. Fond animé visible (canvas non masqué, animations permises) ----------
// Les captures comparées masquent le fond (il bouge) : ici on vérifie qu'il est bien dessiné, sans erreur, dans chaque thème.
// Preuve : la même vue avec et sans le canvas doit différer. Captures fond-*.png gardées pour l'œil, jamais comparées.
{
  const themesFond = OPT.rapide ? ['sombre'] : THEMES;
  console.log(`6 bis. Fond animé visible (${themesFond.length} thème(s), accueil bureau${OPT.rapide ? '' : ' ; toutes les pages en thème sombre'})`);
  const essais = themesFond.map((t) => ({ theme: t, page: PAGES[0] }));
  if (!OPT.rapide) for (const p of PAGES.slice(1)) essais.push({ theme: 'sombre', page: p });
  // Fonds au choix (réglage « Fond animé », themes.js → fond-worker.js), sur l'accueil en thème sombre
  for (const style of STYLES_FOND_CHOIX) essais.push({ theme: 'sombre', page: PAGES[0], style });
  for (const { theme: themeBase, page: p, style } of essais) {
    const theme = style ? `${themeBase}+${style}` : themeBase;
    const { ctx, page } = await nouvellePage('bureau', { theme: themeBase, mouvement: 'no-preference', animations: true });
    if (style) await ctx.addInitScript((v) => { try { localStorage.setItem('portfolio-fond', v); } catch (e) { /* ignoré */ } }, style);
    const { erreurs, requetes } = ecouterErreurs(page, BASE + p.chemin);
    await charger(page, BASE + p.chemin);
    await page.waitForTimeout(1200);
    const etat = await page.evaluate(() => {
      const c = (window.PortfolioFluide && window.PortfolioFluide.etat().actif ? document.getElementById('fond-fluide') : document.getElementById('fond-theme'));
      if (!c) return null;
      const r = c.getBoundingClientRect(), s = getComputedStyle(c);
      return { largeur: Math.round(r.width), hauteur: Math.round(r.height), visible: s.display !== 'none' && s.visibility !== 'hidden' && +s.opacity > 0 };
    });
    const nom = `fond-${theme}-${p.nom}.png`;
    let ecart = 0, mouvement = 0;
    if (!etat) rouge(`fond ${theme}, ${p.nom} : pas de canvas #fond-theme`);
    else if (!etat.visible || !etat.largeur || !etat.hauteur) rouge(`fond ${theme}, ${p.nom} : canvas invisible ou vide (${JSON.stringify(etat)})`);
    else {
      const avec = await page.screenshot({ path: join(DOSSIER_CAPTURES, nom) });
      // 2 s : le plus lent (Synthwave, dégradé sur 20 s) change trop peu en 0,6 s
      await page.waitForTimeout(2000);
      const avec2 = await page.screenshot();
      await page.evaluate(() => { (window.PortfolioFluide && window.PortfolioFluide.etat().actif ? document.getElementById('fond-fluide') : document.getElementById('fond-theme')).style.visibility = 'hidden'; });
      const sans = await page.screenshot();
      const compter = (a, b) => page.evaluate(async ([a, b]) => {
        const charge = (s) => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = 'data:image/png;base64,' + s; });
        const [ia, ib] = await Promise.all([charge(a), charge(b)]);
        const lire = (img) => { const c = new OffscreenCanvas(img.width, img.height); const x = c.getContext('2d'); x.drawImage(img, 0, 0); return x.getImageData(0, 0, img.width, img.height).data; };
        const da = lire(ia), db = lire(ib);
        let n = 0;
        for (let i = 0; i < da.length; i += 4) if (Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2])) > 2) n++;
        return n;
      }, [a.toString('base64'), b.toString('base64')]);
      ecart = await compter(avec, sans);
      mouvement = await compter(avec, avec2);
      // Seuil au-dessus du bruit : un worker qui ne dessine rien laisse quelques pixels d'écart (lissage)
      if (!FONDS_UNIS.includes(themeBase) && style !== 'aucun') {
        if (ecart <= BRUIT_PIXELS) rouge(`fond ${theme}, ${p.nom} : le canvas ne dessine rien (${ecart} pixel(s) changent quand on le masque)`);
        else if (mouvement <= BRUIT_PIXELS) rouge(`fond ${theme}, ${p.nom} : le fond ne bouge pas (${mouvement} pixel(s) changent en 2 s, animations permises)`);
      }
    }
    res.fonds.push({ theme, page: p.nom, canvas: etat, pixelsDuFond: ecart, pixelsQuiBougent: mouvement, erreurs: [...erreurs], requetes: [...requetes] });
    if (erreurs.length) rouge(`fond ${theme}, ${p.nom} : erreur(s) : ${[...new Set(erreurs)].join(' | ')}`);
    if (requetes.length) rouge(`fond ${theme}, ${p.nom} : requête(s) en échec : ${[...new Set(requetes)].join(' | ')}`);
    await ctx.close();
  }
}

// ---------- 6 bis b. Fonds au choix immobiles quand les animations sont coupées ----------
// Case « Animations » décochée ou prefers-reduced-motion : deux captures à 1,5 s d'écart doivent être identiques.
console.log('6 bis b. Fonds au choix : immobiles sans animations');
for (const style of STYLES_FOND_CHOIX.filter((x) => x !== 'aucun')) {
  for (const cas of [{ nom: 'case « Animations » décochée', mouvement: 'no-preference', animations: false }, { nom: 'prefers-reduced-motion', mouvement: 'reduce', animations: true }]) {
    const { ctx, page } = await nouvellePage('bureau', { theme: 'sombre', mouvement: cas.mouvement, animations: cas.animations });
    await ctx.addInitScript((v) => { try { localStorage.setItem('portfolio-fond', v); } catch (e) { /* ignoré */ } }, style);
    const { erreurs } = ecouterErreurs(page, BASE + PAGES[0].chemin);
    await charger(page, BASE + PAGES[0].chemin);
    // 2,5 s : les fondus d'apparition du bas de page finissent plus tard quand le rendu WebGL logiciel occupe le processeur
    await page.waitForTimeout(2500);
    const a = await page.screenshot();
    await page.waitForTimeout(1500);
    const b = await page.screenshot();
    const ecartImmobile = (await comparerImages(page, a, b, 2)).n;
    if (ecartImmobile > BRUIT_PIXELS) rouge(`fond « ${style} » (${cas.nom}) : le fond bouge alors que les animations sont coupées`);
    if (erreurs.length) rouge(`fond « ${style} » (${cas.nom}) : erreur(s) : ${[...new Set(erreurs)].join(' | ')}`);
    await ctx.close();
  }
}

// ---------- 6 bis c. Sans WebGL, couches d'effet inertes, liens cliquables ----------
// a) Navigateur sans WebGL (--disable-3d-apis, cas d'un poste sans GPU) : le fond WebGL ne démarre pas, le fond 2D de repli prend le relais, aucune erreur.
// b) Les couches d'effet (fonds, halo de la souris) ne captent jamais le clic et restent derrière le contenu.
// c) Tous les liens de chaque page reçoivent le clic (le point central du lien désigne bien le lien), puis quelques vrais clics.
console.log('6 bis c. Sans WebGL (repli), couches d\'effet sans clic, liens cliquables');
{
  const navSans = await chromium.launch({ channel: 'chrome', headless: true, args: [...ARGS_RENDU, '--disable-3d-apis', '--disable-webgl'] });
  for (const style of ['fumee', 'plasma', 'caustiques', 'encre']) {
    const { ctx, page } = await nouvellePageCommune(navSans, 'bureau', { theme: 'sombre', mouvement: 'no-preference', animations: true });
    await ctx.addInitScript((v) => { try { localStorage.setItem('portfolio-fond', v); } catch (e) { /* ignoré */ } }, style);
    const { erreurs, requetes } = ecouterErreurs(page, BASE + '/');
    await charger(page, BASE + '/');
    await page.waitForTimeout(900);
    const etat = await page.evaluate(() => ({
      fluide: window.PortfolioFluide ? window.PortfolioFluide.etat() : null,
      canvas2d: (() => { const c = document.getElementById('fond-theme'); if (!c) return null; const r = c.getBoundingClientRect(); return { l: Math.round(r.width), h: Math.round(r.height), visible: getComputedStyle(c).display !== 'none' }; })(),
    }));
    if (etat.fluide && etat.fluide.actif) rouge(`sans WebGL, fond « ${style} » : le fond WebGL s'est lancé alors que WebGL est coupé`);
    if (!etat.canvas2d || !etat.canvas2d.visible || !etat.canvas2d.l) rouge(`sans WebGL, fond « ${style} » : pas de fond 2D de repli (${JSON.stringify(etat.canvas2d)})`);
    if (erreurs.length) rouge(`sans WebGL, fond « ${style} » : erreur(s) : ${[...new Set(erreurs)].join(' | ')}`);
    if (requetes.length) rouge(`sans WebGL, fond « ${style} » : requête(s) en échec : ${[...new Set(requetes)].join(' | ')}`);
    await ctx.close();
  }
  await navSans.close();

  const sondes = [];
  for (const p of PAGES.filter((x) => !x.statutAttendu)) {
    const { ctx, page } = await nouvellePage('bureau', { theme: 'sombre', mouvement: 'no-preference', animations: true });
    const { erreurs } = ecouterErreurs(page, BASE + p.chemin);
    await charger(page, BASE + p.chemin);
    await page.waitForTimeout(600);
    if (p.nom === 'index') {
      const couches = await page.evaluate(() => ['fond-theme', 'fond-fluide', 'fx-cursor-halo'].map((id) => {
        const e = document.getElementById(id);
        if (!e) return { id, absent: true };
        const s = getComputedStyle(e);
        return { id, evenements: s.pointerEvents, z: s.zIndex, position: s.position };
      }));
      for (const c of couches) {
        if (c.absent) continue;
        if (c.evenements !== 'none') rouge(`couche #${c.id} : pointer-events ${c.evenements} au lieu de none`);
        if (!(parseInt(c.z, 10) < 0)) rouge(`couche #${c.id} : z-index ${c.z}, pas derrière le contenu`);
      }
      sondes.push(JSON.stringify(couches));
      // Souris au-dessus d'un lien après avoir remué la souris : le halo et le fluide n'interceptent rien
      await page.mouse.move(400, 300, { steps: 6 });
    }
    const bad = await page.evaluate(() => {
      const mauvais = [];
      const liens = [...document.querySelectorAll('a[href]')].filter((a) => { const r = a.getBoundingClientRect(); const s = getComputedStyle(a); return r.width > 2 && r.height > 2 && s.visibility !== 'hidden' && s.display !== 'none' && !a.closest('[hidden], .sr-only') && !a.classList.contains('sr-only') && !a.closest('[aria-hidden="true"]'); });
      for (const a of liens) {
        a.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
        const r = a.getClientRects()[0];
        if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue; // hors écran (lien d'évitement) : rien à viser
        const x = r.left + r.width / 2, y = r.top + r.height / 2;
        const e = document.elementFromPoint(x, y);
        if (!e || e.closest('a') !== a) mauvais.push((a.getAttribute('href') || '') + ' ← ' + (e ? e.tagName + (e.id ? '#' + e.id : '') + (e.className && e.className.baseVal === undefined ? '.' + e.className : '') : 'rien'));
      }
      window.scrollTo(0, 0);
      return { total: liens.length, mauvais };
    });
    if (bad.mauvais.length) rouge(`${p.nom} : ${bad.mauvais.length} lien(s) non cliquables au point central : ${bad.mauvais.slice(0, 4).join(' ; ')}`);
    if (erreurs.length) rouge(`${p.nom} (liens) : erreur(s) : ${[...new Set(erreurs)].join(' | ')}`);
    console.log(`  · ${p.nom} : ${bad.total} lien(s) testés, ${bad.mauvais.length} bloqué(s)`);
    await ctx.close();
  }

  // Vrais clics : barre de navigation (ancre), bouton du hero (page E5 puis retour), ligne du tableau Projets, lien de retour, pied de page
  {
    const { ctx, page } = await nouvellePage('bureau', { theme: 'sombre', mouvement: 'no-preference', animations: true });
    await charger(page, BASE + '/');
    await page.mouse.move(300, 200, { steps: 5 });
    await page.click('.topbar-nav a[href="#projets"]');
    await page.waitForFunction(() => location.hash === '#projets', null, { timeout: 4000 }).catch(() => rouge('clic réel : lien « Projets » de la navigation sans effet'));
    await page.click('.btn-group a[href="e5.html"]');
    await page.waitForURL('**/e5.html', { timeout: 6000 }).catch(() => rouge('clic réel : bouton « Tableau de synthèse E5 » du hero sans effet'));
    await page.goBack();
    await page.waitForLoadState('load');
    const lienProjet = page.locator('#projets a[href$=".html"]').first();
    const cible = await lienProjet.getAttribute('href');
    // Toute la ligne est cliquable : clic sur la cellule « Contexte » (pas sur le titre)
    const celluleContexte = lienProjet.locator('xpath=ancestor::tr[1]/td[3]');
    await celluleContexte.evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
    // Souris réelle (le lien étendu recouvre la cellule : Playwright refuse un clic « sur » la cellule, un visiteur non)
    const boite = await celluleContexte.boundingBox();
    await page.mouse.click(boite.x + boite.width / 2, boite.y + boite.height / 2);
    await page.waitForURL('**/' + cible, { timeout: 6000 }).catch(() => rouge(`clic réel : lien du tableau Projets (${cible}) sans effet`));
    const retour = page.locator('a.btn-back-home, a[href="index.html"], a[href="./"], a[href="/"]').first();
    if (await retour.count()) {
      await retour.scrollIntoViewIfNeeded();
      await retour.click();
      await page.waitForURL((u) => /\/(index\.html)?(#.*)?$/.test(u.pathname + u.hash), { timeout: 6000 }).catch(() => rouge('clic réel : lien de retour sans effet'));
    } else rouge('clic réel : pas de lien de retour sur la sous-page');
    await ctx.close();
  }
}

// ---------- 6 ter. Images à la taille de leur place ----------
// Page neuve parcourue en défilant, comme un visiteur : les images différées se chargent d'elles-mêmes et srcset choisit
// selon sizes (forcer le chargement fait télécharger l'image de la visionneuse, que Chrome réutilise ensuite pour la vignette).
console.log('6 ter. Images à la taille de leur place');
for (const p of PAGES) for (const vue of Object.keys(VUES)) {
  const { ctx, page } = await nouvellePage(vue);
  await charger(page, BASE + p.chemin);
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight / 2) { scrollTo(0, y); await new Promise((ok) => setTimeout(ok, 60)); }
    // Images affichées seulement (celle de la visionneuse fermée, différée, ne se charge jamais), 5 s au plus
    const attente = [...document.images].filter((i) => !i.complete && i.getClientRects().length).map((i) => new Promise((ok) => { i.onload = i.onerror = ok; }));
    await Promise.race([Promise.all(attente), new Promise((ok) => setTimeout(ok, 5000))]);
  });
  // naturalWidth d'une image à srcset est corrigé par la densité choisie : la vraie largeur du fichier se relit à part (cache).
  const images = await page.evaluate(() => Promise.all([...document.images].filter((i) => i.currentSrc && i.getBoundingClientRect().width > 0).map(async (i) => {
    const f = new Image(); f.src = i.currentSrc; await f.decode().catch(() => {});
    return { src: i.currentSrc.split('/').slice(-2).join('/'), naturelle: f.naturalWidth, affichee: Math.round(i.getBoundingClientRect().width * devicePixelRatio) };
  })));
  res.pages[p.nom].vues[vue].images = images;
  for (const i of images) if (!i.naturelle) rouge(`${p.nom} (${vue}) : image ${i.src} illisible`);
  else if (i.affichee > 1.25 * i.naturelle && i.affichee - i.naturelle >= 100)
    attention(`${p.nom} (${vue}) : image ${i.src} de ${i.naturelle} px agrandie à ${i.affichee} px (floue ? fichier plus grand à prévoir)`);
  else if (i.naturelle > IMAGE_TROP_LARGE * i.affichee && i.naturelle - i.affichee >= 200)
    rouge(`${p.nom} (${vue}) : image ${i.src} de ${i.naturelle} px pour ${i.affichee} px affichés (srcset/sizes à revoir)`);
  await ctx.close();
}

// ---------- 6 quater. Impression en PDF A4 (ce que voit un jury qui imprime la page) ----------
// Le PDF de Chrome (comme « Enregistrer au format PDF ») est rangé dans le rapport ; la page est aussi capturée en média
// « print » sur la largeur utile d'une feuille A4 (210 mm moins 2 × 12 mm de marges = 703 px), capture comparable d'une fois sur l'autre.
console.log('6 quater. Impression (PDF A4)');
for (const p of PAGES.filter((x) => PAGES_PDF_MAX[x.nom])) {
  const { ctx, page } = await nouvellePage('bureau');
  const { erreurs } = ecouterErreurs(page, BASE + p.chemin);
  await charger(page, BASE + p.chemin);
  await page.evaluate(async () => {
    const imgs = [...document.images];
    imgs.forEach((i) => { i.loading = 'eager'; });
    await Promise.all(imgs.map((i) => (i.complete ? null : new Promise((ok) => { i.onload = i.onerror = ok; }))));
  });
  const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true });
  writeFileSync(join(DOSSIER, `impression-${p.nom}.pdf`), pdf);
  const nbPages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
  await page.setViewportSize({ width: 703, height: 1000 });
  await page.emulateMedia({ media: 'print' });
  const etat = await page.evaluate(() => {
    const vus = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.checkVisibility()).length;
    const barres = [...document.querySelectorAll('.stat-histogram .hist-bar')];
    const cartes = [...document.querySelectorAll('.capture-card')];
    return {
      largeur: document.documentElement.clientWidth, defilement: document.documentElement.scrollWidth,
      // Barre du haut, boutons de thème et de retour en haut, palette, console, formulaire : rien à imprimer
      ecran: ['.topbar', '#theme-toggle-btn', '.theme-popover', '.back-to-top', '.skip-link', '.fx-palette-bouton', 'form', 'canvas'].filter((s) => vus(s)),
      barres: barres.filter((b) => b.getBoundingClientRect().height < 2 || getComputedStyle(b).backgroundColor === 'rgba(0, 0, 0, 0)').length,
      cartesCoupables: cartes.filter((c) => getComputedStyle(c).breakInside !== 'avoid').length,
    };
  });
  await capturer(page, { path: join(DOSSIER_CAPTURES, `impression-${p.nom}.png`), fullPage: true });
  res.impression[p.nom] = { pagesPdf: nbPages, ...etat };
  console.log(`  · ${p.nom} : ${nbPages} page(s) A4`);
  if (!nbPages) rouge(`impression ${p.nom} : PDF vide ou illisible`);
  else if (nbPages > PAGES_PDF_MAX[p.nom]) rouge(`impression ${p.nom} : ${nbPages} pages A4 (au plus ${PAGES_PDF_MAX[p.nom]} attendues)`);
  if (etat.defilement > etat.largeur) rouge(`impression ${p.nom} : contenu plus large que la feuille (${etat.defilement} px pour ${etat.largeur})`);
  if (etat.ecran.length) rouge(`impression ${p.nom} : éléments d'écran imprimés : ${etat.ecran.join(', ')}`);
  if (etat.barres) rouge(`impression ${p.nom} : ${etat.barres} barre(s) de l'histogramme invisible(s) à l'impression`);
  if (etat.cartesCoupables) rouge(`impression ${p.nom} : ${etat.cartesCoupables} capture(s) peuvent être coupées entre deux pages`);
  if (erreurs.length) rouge(`impression ${p.nom} : erreur(s) console : ${[...new Set(erreurs)].join(' | ')}`);
  await ctx.close();
}

await navigateur.close();

// ---------- 7. Lighthouse bureau et téléphone ----------
if (!OPT.rapide) {
  console.log('7. Lighthouse');
  const { default: lighthouse } = await import('lighthouse');
  const { default: configBureau } = await import('lighthouse/core/config/desktop-config.js');
  const chromeLauncher = await import('chrome-launcher');
  const chrome = await chromeLauncher.launch({ chromeFlags: ['--headless=new', '--no-first-run', '--disable-gpu', '--mute-audio'] });
  try {
    for (const p of PAGES) {
      for (const vue of ['bureau', 'telephone']) {
        const r = await lighthouse(BASE + (p.cheminLighthouse || p.chemin), { port: chrome.port, output: 'json', logLevel: 'error', onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'] }, vue === 'bureau' ? configBureau : undefined);
        if (r.lhr.runtimeError) { rouge(`Lighthouse ${p.nom} (${vue}) : ${r.lhr.runtimeError.code} ${r.lhr.runtimeError.message}`); continue; }
        const c = r.lhr.categories;
        const s = Object.fromEntries(Object.entries(c).map(([k, v]) => [k, Math.round(v.score * 100)]));
        s.cls = r.lhr.audits['cumulative-layout-shift']?.numericValue;
        s.lcp = Math.round(r.lhr.audits['largest-contentful-paint']?.numericValue || 0);
        (res.lighthouse[p.nom] ||= {})[vue] = s;
        console.log(`  · ${p.nom} (${vue}) : perf ${s.performance}, accessibilité ${s.accessibility}, bonnes pratiques ${s['best-practices']}, SEO ${s.seo}, CLS ${s.cls?.toFixed(3)}`);
        for (const [cat, seuil] of Object.entries(SEUIL_LH)) {
          // La 404 est en noindex par choix : le SEO n'y compte pas.
          if (p.nom === 'introuvable' && cat === 'seo') continue;
          if (s[cat] < seuil) rouge(`Lighthouse ${p.nom} (${vue}) : ${cat} ${s[cat]} < ${seuil}`);
        }
        if (s.performance < SEUIL_PERF_ROUGE) rouge(`Lighthouse ${p.nom} (${vue}) : performance ${s.performance} < ${SEUIL_PERF_ROUGE}`);
        else if (s.performance < 90) attention(`Lighthouse ${p.nom} (${vue}) : performance ${s.performance} (mesure locale, à confirmer)`);
        if (s.cls > 0.1) rouge(`Lighthouse ${p.nom} (${vue}) : CLS ${s.cls.toFixed(3)} > 0,1`);
      }
    }
  } finally {
    await chrome.kill();
  }
}

serveur.close();

// ---------- 8. Comparaison des captures avec un rapport précédent ----------
if (OPT.comparer) {
  console.log(`8. Comparaison avec ${OPT.comparer}`);
  const nav = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await nav.newPage();
  const DOSSIER_ECARTS = join(DOSSIER, 'captures-ecarts');
  for (const f of readdirSync(DOSSIER_CAPTURES).filter((x) => x.endsWith('.png') && !x.startsWith('fond-'))) {
    const ancien = join(OPT.comparer, 'captures', f);
    if (!existsSync(ancien)) { rouge(`comparaison : ${f} absente de la référence`); continue; }
    const r = await comparerImages(page, readFileSync(ancien), readFileSync(join(DOSSIER_CAPTURES, f)));
    const memeTaille = r.taille[0] === r.taille[2] && r.taille[1] === r.taille[3];
    res.comparaison.push({ capture: f, pixels: r.n, zone: r.zone, memeTaille, tailles: r.taille });
    // Jusqu'à 10 pixels isolés : bruit de rendu (lissage des polices), compté comme identique mais noté dans resultats.json.
    if ((r.n > BRUIT_PIXELS) || !memeTaille) {
      mkdirSync(DOSSIER_ECARTS, { recursive: true });
      if (r.png) writeFileSync(join(DOSSIER_ECARTS, f), Buffer.from(r.png, 'base64'));
      rouge(`capture différente : ${f} — ${r.n} pixel(s)${r.zone ? ` dans la zone ${r.zone.join(',')}` : ''}${memeTaille ? '' : ` ; taille ${r.taille[0]}×${r.taille[1]} → ${r.taille[2]}×${r.taille[3]}`}`);
    } else console.log(`  = ${f}${r.n ? ` (${r.n} pixel(s) de bruit)` : ''}`);
  }
  // Capture de la référence absente du nouveau rapport
  for (const f of readdirSync(join(OPT.comparer, 'captures')).filter((x) => x.endsWith('.png') && !x.startsWith('fond-')))
    if (!existsSync(join(DOSSIER_CAPTURES, f)) && !(OPT.rapide && f.startsWith('theme-'))) rouge(`comparaison : ${f} présente dans la référence, absente de ce rapport`);
  await nav.close();
}

// ---------- 9. Accessibilité complète (accessibilite.mjs : WCAG 2.2 AA et critères AAA retenus) ----------
// Lancé après la fermeture du serveur : il refait le build et sert dist/ lui-même. Sauté avec --rapide.
if (!OPT.rapide) {
  console.log('9. Accessibilité (node tools/controle/accessibilite.mjs)');
  const a = spawnSync(process.execPath, [join(ICI, 'accessibilite.mjs')], { cwd: RACINE, encoding: 'utf8' });
  const lignes = ((a.stdout || '') + (a.stderr || '')).trim().split(/\r?\n/);
  const bilan = lignes.filter((l) => l.startsWith('BILAN')).pop() || 'pas de bilan';
  const rapport = lignes.filter((l) => l.startsWith('Rapport :')).pop() || '';
  if (a.status === 0) console.log(`  ✓ ${bilan} ${rapport}`);
  else rouge(`accessibilité : ${bilan} — ${rapport}`);
}

ecrireRapport();
process.exit(problemes.length ? 1 : 0);

// ---------- Rapport ----------
function ecrireRapport() {
  writeFileSync(join(DOSSIER, 'resultats.json'), JSON.stringify({ ...res, problemes, attentions }, null, 2));
  const L = [];
  L.push(`# Contrôle du portfolio — ${horodatage.replace('_', ' ')}`, '');
  L.push(`Commit : ${spawnSync('git', ['log', '-1', '--format=%h %s'], { cwd: RACINE, encoding: 'utf8' }).stdout.trim()}`);
  const sale = spawnSync('git', ['status', '--porcelain'], { cwd: RACINE, encoding: 'utf8' }).stdout.trim();
  if (sale) L.push(`Copie de travail modifiée (${sale.split('\n').length} fichier(s)) : le contrôle porte sur l'état non commité.`);
  L.push(`Options : ${args.join(' ') || 'aucune'}`, '');
  L.push(problemes.length ? `## Bilan : ROUGE (${problemes.length} problème(s))` : '## Bilan : TOUT EST VERT', '');
  if (problemes.length) { L.push('### Problèmes', ''); problemes.forEach((m) => L.push('- ' + m)); L.push(''); }
  if (attentions.length) { L.push('### À regarder (ne fait pas échouer)', ''); attentions.forEach((m) => L.push('- ' + m)); L.push(''); }
  if (Object.keys(res.pages).length) {
    L.push('## Pages', '', '| Page | Vue | HTTP | axe | Largeur / défilement | Console | Requêtes en échec | Poids au chargement (Kio, gzip) |', '|---|---|---|---|---|---|---|---|');
    for (const [nom, p] of Object.entries(res.pages)) for (const [vue, v] of Object.entries(p.vues))
      L.push(`| ${nom} | ${vue} | ${v.statut} | ${v.axe ? v.axe.length + ' violation(s)' : '—'} | ${v.debordement ? v.debordement.largeur + ' / ' + v.debordement.scrollWidth : '—'} | ${v.erreursConsole ? v.erreursConsole.length : '—'} | ${v.requetesEchouees ? v.requetesEchouees.length : '—'} | ${v.poids !== undefined ? Math.round(v.poids / 1024) : '—'} |`);
    L.push('');
  }
  if (Object.keys(res.validation).length) {
    L.push('## Validation HTML (règles du standard)', '', Object.entries(res.validation).map(([f, n]) => `${f} : ${n} erreur(s)`).join(' · '), '');
  }
  if (Object.keys(res.impression).length) {
    L.push('## Impression (PDF A4)', '', '| Page | Pages A4 | PDF |', '|---|---|---|');
    for (const [nom, i] of Object.entries(res.impression)) L.push(`| ${nom} | ${i.pagesPdf} | impression-${nom}.pdf |`);
    L.push('');
  }
  if (Object.keys(res.lighthouse).length) {
    L.push('## Lighthouse', '', '| Page | Vue | Performance | Accessibilité | Bonnes pratiques | SEO | CLS | LCP (ms) |', '|---|---|---|---|---|---|---|---|');
    for (const [nom, p] of Object.entries(res.lighthouse)) for (const [vue, s] of Object.entries(p))
      L.push(`| ${nom} | ${vue} | ${s.performance} | ${s.accessibility} | ${s['best-practices']} | ${s.seo} | ${s.cls?.toFixed(3)} | ${s.lcp} |`);
    L.push('');
  }
  if (Object.keys(res.themes).length) {
    L.push('## Contraste des 17 thèmes (éléments en défaut par page)', '', '| Thème | ' + PAGES.map((p) => p.nom).join(' | ') + ' |', '|---|' + PAGES.map(() => '---|').join(''));
    for (const [t, v] of Object.entries(res.themes)) L.push(`| ${t} | ${PAGES.map((p) => v[p.nom] ?? '—').join(' | ')} |`);
    L.push('');
  }
  if (res.titre && res.titre.length) {
    L.push("## Accueil : démarrage, titre, curseur", '', '| Cas | Démarrage joué | Curseur créé | Titre retouché | Texte affiché à la fin | Lu par un lecteur d\'écran (pendant) | Erreurs |', '|---|---|---|---|---|---|---|');
    for (const t of res.titre) L.push(`| ${t.cas} | ${t.debut.demarrage || t.fin.demarrage ? 'oui' : 'non'} | ${t.debut.curseur || t.fin.curseur ? 'oui' : 'non'} | ${t.debut.retouche || t.fin.retouche ? 'oui' : 'non'} | ${t.fin.visible} | ${t.debut.nomAccessible} | ${t.erreurs.length} |`);
    L.push('');
  }
  if (res.animations && res.animations.length) {
    L.push('## Titres décryptés (Mini-SI) et compteurs (accueil)', '', '| Cas | Retouches des titres | Valeurs intermédiaires des compteurs | Valeurs finales |', '|---|---|---|---|');
    for (const a of res.animations) L.push(`| ${a.cas} | ${a.titres ? a.titres.retouches + (a.titres.apres !== undefined ? ' (puis ' + a.titres.apres + ')' : '') : '—'} | ${a.compteurs ? a.compteurs.intermediaires : '—'} | ${a.valeursFinales ? Object.values(a.valeursFinales).join(' / ') : '—'} |`);
    L.push('');
  }
  if (res.fonds.length) {
    L.push('## Fond animé (canvas visible)', '', '| Thème | Page | Canvas | Pixels dessinés par le fond | Pixels qui bougent en 2 s | Erreurs |', '|---|---|---|---|---|---|');
    for (const f of res.fonds) L.push(`| ${f.theme} | ${f.page} | ${f.canvas ? f.canvas.largeur + '×' + f.canvas.hauteur : 'absent'} | ${f.pixelsDuFond} | ${f.pixelsQuiBougent} | ${f.erreurs.length + f.requetes.length} |`);
    L.push('');
  }
  if (res.externes.length) {
    L.push('## Liens externes', '', '| Statut | Lien | Pages |', '|---|---|---|');
    for (const e of res.externes) L.push(`| ${e.statut || e.erreur} | ${e.url} | ${e.depuis.join(', ')} |`);
    L.push('');
  }
  if (res.comparaison.length) {
    const diff = res.comparaison.filter((c) => c.pixels > BRUIT_PIXELS || !c.memeTaille);
    L.push(`## Comparaison des captures avec ${OPT.comparer}`, '', `${res.comparaison.length - diff.length} / ${res.comparaison.length} identique(s) (au plus ${BRUIT_PIXELS} pixels isolés d'écart).`, '');
    diff.forEach((c) => L.push(`- ${c.capture} : ${c.pixels} pixel(s) différent(s)${c.zone ? ', zone ' + c.zone.join(',') : ''}${c.memeTaille ? '' : ', taille changée'} (image : captures-ecarts/${c.capture})`));
    L.push('');
  }
  if (existsSync(DOSSIER_CAPTURES)) {
    L.push('## Captures', '', readdirSync(DOSSIER_CAPTURES).map((f) => `captures/${f}`).join(', '), '');
  }
  writeFileSync(join(DOSSIER, 'rapport.md'), L.join('\n'));
  console.log(`\nRapport : ${join(DOSSIER, 'rapport.md')}`);
  console.log(problemes.length ? `BILAN : ROUGE (${problemes.length} problème(s))` : 'BILAN : TOUT EST VERT');
}
