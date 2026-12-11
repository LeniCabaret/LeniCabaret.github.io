#!/usr/bin/env node
/* Contrôle du portfolio en une commande.

   Usage (depuis la racine du dépôt) :
     node tools/controle/controle.mjs [--rapide] [--sans-externes] [--comparer <dossier d'un rapport>]

   Étapes : build (py tools/build.py) → serveur local sur dist/ → pour chaque page :
   liens internes et ancres, liens externes, erreurs console et requêtes en échec,
   effets selon la case « Animations » (titre de l'accueil, titres décryptés, compteurs),
   axe (WCAG 2.2 A/AA) bureau 1366 px et téléphone 390 px, contraste des 17 thèmes,
   débordement horizontal à 390 px, captures pleine page (bureau, téléphone, états ouverts),
   Lighthouse bureau et téléphone. Écrit tools/controle/rapports/AAAA-MM-JJ_HHhMMmSS/rapport.md
   (+ resultats.json et captures/, dont une par thème). Code de sortie 0 si tout est vert, 1 sinon.

   --rapide        : sans Lighthouse ni contraste des 17 thèmes
   --sans-externes : ne vérifie pas les liens vers d'autres sites
   --comparer D    : compare les captures à celles du rapport D (pixel par pixel), images des écarts dans captures-ecarts/

   Tout tourne sans fenêtre (Chrome headless) : rien ne passe au premier plan. */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, extname, resolve, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ICI = dirname(fileURLToPath(import.meta.url));
const RACINE = resolve(ICI, '..', '..');
const DIST = join(RACINE, 'dist');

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
if (!existsSync(join(ICI, 'node_modules', 'playwright-core'))) {
  console.log('Installation des dépendances du contrôle (npm ci, une seule fois)…');
  const r = spawnSync('npm ci --no-audit --no-fund', { cwd: ICI, stdio: 'inherit', shell: true });
  if (r.status !== 0) { console.error('ERREUR : npm ci a échoué'); process.exit(2); }
}
const { chromium } = await import('playwright-core');
const axeSource = readFileSync(join(ICI, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');

// ---------- Réglages ----------
const PAGES = [
  { nom: 'index', chemin: '/' },
  { nom: 'e5', chemin: '/e5.html' },
  { nom: 'mini-si', chemin: '/mini-si-albatros.html' },
  // La 404 est ouverte sur une adresse inconnue (statut 404, comme GitHub Pages) ; Lighthouse refuse un statut 404 et lit /404.html.
  { nom: 'introuvable', chemin: '/page-qui-n-existe-pas', statutAttendu: 404, cheminLighthouse: '/404.html' },
];
const VUES = {
  bureau: { viewport: { width: 1366, height: 900 }, deviceScaleFactor: 1 },
  telephone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true },
};
const THEMES = ['sombre', 'clair', 'contraste-eleve', 'acrylique', 'tons-de-gris', 'neon-arcade', 'terminal-retro',
  'aurore', 'carbone', 'papier', 'synthwave', 'bretagne', 'console-de-poche', 'volcan', 'abysses', 'halloween', 'noel'];
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// Lighthouse : sous ce score → rouge ; perf entre SEUIL_PERF_ROUGE et 90 → attention seulement (mesure locale variable).
const SEUIL_LH = { accessibility: 100, 'best-practices': 90, seo: 90 };
const SEUIL_PERF_ROUGE = 80;
// Fond voulu uni de la couleur de la page (fond-worker.js : contraste élevé = noir plein) : masquer le canvas n'y change rien.
const FONDS_UNIS = ['contraste-eleve'];
const BRUIT_PIXELS = 10; // comparaison des captures : écart toléré

// ---------- Rapport ----------
const maintenant = new Date();
const p2 = (n) => String(n).padStart(2, '0');
const horodatage = `${maintenant.getFullYear()}-${p2(maintenant.getMonth() + 1)}-${p2(maintenant.getDate())}_${p2(maintenant.getHours())}h${p2(maintenant.getMinutes())}m${p2(maintenant.getSeconds())}`;
const DOSSIER = join(ICI, 'rapports', horodatage);
const DOSSIER_CAPTURES = join(DOSSIER, 'captures');
mkdirSync(DOSSIER_CAPTURES, { recursive: true });

const problemes = [];   // rouge
const attentions = [];  // à regarder, ne fait pas échouer
const res = { date: maintenant.toISOString(), options: OPT, pages: {}, externes: [], fonds: [], lighthouse: {}, themes: {}, comparaison: [] };
const rouge = (m) => { problemes.push(m); console.log('  ✗ ' + m); };
const attention = (m) => { attentions.push(m); console.log('  ! ' + m); };

// ---------- 1. Build ----------
console.log('1. Build (py tools/build.py)');
const build = spawnSync('py', ['tools/build.py'], { cwd: RACINE, encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
if (build.status !== 0) {
  console.log(build.stdout, build.stderr);
  rouge('Le build a échoué : ' + (build.error ? build.error.message : ((build.stderr || '') + (build.stdout || '')).trim().split('\n').pop()));
  ecrireRapport();
  process.exit(1);
}
console.log('  ✓ build vert');

// ---------- 2. Serveur local sur dist/ ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.woff2': 'font/woff2', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8', '.pdf': 'application/pdf',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.ico': 'image/x-icon', '.json': 'application/json' };
const serveur = createServer((req, rep) => {
  let chemin;
  try { chemin = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { rep.writeHead(400); rep.end(); return; }
  if (chemin.endsWith('/')) chemin += 'index.html';
  const fichier = normalize(join(DIST, chemin));
  if (!fichier.startsWith(DIST + sep) || !existsSync(fichier) || !statSync(fichier).isFile()) {
    // Comme GitHub Pages : 404.html avec le statut 404
    rep.writeHead(404, { 'Content-Type': TYPES['.html'] });
    rep.end(readFileSync(join(DIST, '404.html')));
    return;
  }
  rep.writeHead(200, { 'Content-Type': TYPES[extname(fichier).toLowerCase()] || 'application/octet-stream' });
  rep.end(readFileSync(fichier));
});
await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
const BASE = `http://127.0.0.1:${serveur.address().port}`;
console.log(`2. Serveur local : ${BASE}`);

// Rendu figé pour des captures identiques d'une fois sur l'autre : sans GPU (le lissage des coins arrondis variait), couleurs sRGB, texte sans sous-pixels.
const ARGS_RENDU = ['--disable-gpu', '--force-color-profile=srgb', '--disable-lcd-text', '--font-render-hinting=none'];
const navigateur = await chromium.launch({ channel: 'chrome', headless: true, args: ARGS_RENDU });

const HEURE_FIGEE = new Date('2026-12-11T10:00:00'); // horloge du bandeau et calcul de l'âge (site.js)
const HASARD_FIXE = '(function(){var g=12345;Math.random=function(){g=(g*1103515245+12345)%2147483648;return g/2147483648;};})();';

async function nouvellePage(vue, { theme = 'sombre', mouvement = 'reduce', animations = false, demarrage = false } = {}) {
  const ctx = await navigateur.newContext({ ...VUES[vue], reducedMotion: mouvement, locale: 'fr-FR' });
  // Hasard rejoué à l'identique (fond en réseau de points tiré au hasard, dans la page et dans son worker) :
  // sans ça deux captures du même code diffèrent de quelques centaines de pixels.
  await ctx.addInitScript(HASARD_FIXE);
  await ctx.route('**/fond-worker.js', async (route) => {
    const r = await route.fetch();
    route.fulfill({ response: r, body: HASARD_FIXE + ';' + (await r.text()) });
  });
  await ctx.addInitScript(([t, anim, demarrage]) => {
    try {
      localStorage.setItem('portfolio-theme', t);
      localStorage.setItem('portfolio-animations', anim ? 'true' : 'false');
      // Séquence de démarrage de fx.js déjà vue dans la session, sauf si on veut la tester
      if (!demarrage) sessionStorage.setItem('lc01-boot', '1');
    } catch (e) { /* stockage refusé */ }
  }, [theme, animations, demarrage]);
  const page = await ctx.newPage();
  // Heure figée (l'horloge du bandeau change sinon d'une capture à l'autre) ; les minuteries continuent de tourner.
  await page.clock.setFixedTime(HEURE_FIGEE);
  return { ctx, page };
}

// Capture stable : animations CSS arrêtées (option de Playwright) et animations SVG (paquets du schéma Mini-SI) figées à 0 s.
// Le fond dessiné en canvas (points tirés au hasard, position selon l'instant du dessin) est masqué : il bouge d'une capture à l'autre.
// Les images différées (loading="lazy") sont chargées avant la capture pleine page.
async function capturer(page, opts) {
  await page.evaluate(async () => {
    document.querySelectorAll('svg').forEach((s) => { if (s.pauseAnimations) { s.pauseAnimations(); s.setCurrentTime(0); } });
    const fond = document.getElementById('fond-theme');
    if (fond) fond.style.visibility = 'hidden';
    const imgs = [...document.images];
    imgs.forEach((i) => { i.loading = 'eager'; });
    await Promise.all(imgs.map((i) => (i.complete ? null : new Promise((ok) => { i.onload = i.onerror = ok; }))));
    await Promise.all(imgs.map((i) => i.decode().catch(() => {})));
  });
  await page.screenshot({ animations: 'disabled', ...opts });
}

async function charger(page, url) {
  const r = await page.goto(url, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(400);
  return r;
}

// Erreurs de la page et de ses workers (fond-worker.js) : console.error, exceptions non rattrapées, ressources en échec.
// Une exception non rattrapée dans le worker remonte par workerFond.onerror (themes.js), qui l'écrit en console.error de la page.
function ecouterErreurs(page, baseExclue) {
  const erreurs = [], requetes = [];
  // « Failed to load resource » double les requêtes suivies ci-dessous (et la 404 voulue de la page 404) : ignoré ici.
  page.on('console', (m) => {
    if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) erreurs.push(m.text());
    // Repli du fond sur le fil principal quand le worker ne démarre pas (themes.js) : avertissement seulement, compté comme erreur
    else if (m.type() === 'warning' && /Web Worker/.test(m.text())) erreurs.push('Avertissement : ' + m.text());
  });
  page.on('pageerror', (e) => erreurs.push('Exception : ' + e.message));
  page.on('worker', (w) => w.on('console', (m) => { if (m.type() === 'error') erreurs.push(`Worker ${w.url().split('/').pop()} : ${m.text()}`); }));
  page.on('requestfailed', (r) => requetes.push(`${r.url()} (${r.failure()?.errorText})`));
  page.on('response', (r) => { if (r.status() >= 400 && r.url() !== baseExclue) requetes.push(`${r.url()} → ${r.status()}`); });
  return { erreurs, requetes };
}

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

    // Captures pleine page
    await capturer(page, {path: join(DOSSIER_CAPTURES, `${p.nom}-${vue}.png`), fullPage: true });

    // États ouverts (fenêtres et menus) : pour voir le CSS qui ne s'affiche qu'à l'ouverture
    try {
    if (p.nom === 'e5' || p.nom === 'mini-si') {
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
        if (!pendant.retouchesTitres) err("aucun titre en cours de décryptage avant de décocher la case (l'essai ne prouve rien)");
        await page.evaluate(() => window.PortfolioThemes.definirAnimations(false));
        await page.waitForTimeout(60); // une image au plus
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
        await page.evaluate(() => window.PortfolioThemes.definirAnimations(false));
        await page.waitForTimeout(60);
        const juste = await lire(page);
        for (const [a, v] of Object.entries(finals)) if (juste.compteurs[a] !== v) err(`${a} affiche « ${juste.compteurs[a]} » juste après avoir décoché la case au lieu de « ${v} »`);
        if (!intermediaires(juste).length) err("aucun compteur en train de monter avant de décocher la case (l'essai ne prouve rien)");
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

// ---------- 6 bis. Fond animé visible (canvas non masqué, animations permises) ----------
// Les captures comparées masquent le fond (il bouge) : ici on vérifie qu'il est bien dessiné, sans erreur, dans chaque thème.
// Preuve : la même vue avec et sans le canvas doit différer. Captures fond-*.png gardées pour l'œil, jamais comparées.
{
  const themesFond = OPT.rapide ? ['sombre'] : THEMES;
  console.log(`6 bis. Fond animé visible (${themesFond.length} thème(s), accueil bureau${OPT.rapide ? '' : ' ; toutes les pages en thème sombre'})`);
  const essais = themesFond.map((t) => ({ theme: t, page: PAGES[0] }));
  if (!OPT.rapide) for (const p of PAGES.slice(1)) essais.push({ theme: 'sombre', page: p });
  for (const { theme, page: p } of essais) {
    const { ctx, page } = await nouvellePage('bureau', { theme, mouvement: 'no-preference', animations: true });
    const { erreurs, requetes } = ecouterErreurs(page, BASE + p.chemin);
    await charger(page, BASE + p.chemin);
    await page.waitForTimeout(1200);
    const etat = await page.evaluate(() => {
      const c = document.getElementById('fond-theme');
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
      await page.evaluate(() => { document.getElementById('fond-theme').style.visibility = 'hidden'; });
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
      if (!FONDS_UNIS.includes(theme)) {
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
    const a = readFileSync(ancien).toString('base64');
    const b = readFileSync(join(DOSSIER_CAPTURES, f)).toString('base64');
    const r = await page.evaluate(async ([a, b]) => {
      const charge = (s) => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = 'data:image/png;base64,' + s; });
      const [ia, ib] = await Promise.all([charge(a), charge(b)]);
      const w = Math.max(ia.width, ib.width), h = Math.max(ia.height, ib.height);
      const lire = (img) => { const c = new OffscreenCanvas(w, h); const x = c.getContext('2d'); x.drawImage(img, 0, 0); return x.getImageData(0, 0, w, h).data; };
      const da = lire(ia), db = lire(ib);
      const sortie = new OffscreenCanvas(w, h); const sx = sortie.getContext('2d'); sx.drawImage(ib, 0, 0); sx.fillStyle = 'rgba(255,255,255,0.75)'; sx.fillRect(0, 0, w, h);
      const img = sx.getImageData(0, 0, w, h);
      let n = 0, x0 = w, y0 = h, x1 = -1, y1 = -1;
      for (let i = 0; i < da.length; i += 4) {
        if (Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2])) > 2) {
          n++; const p = i / 4, x = p % w, y = (p - x) / w;
          x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
          img.data[i] = 255; img.data[i + 1] = 0; img.data[i + 2] = 0; img.data[i + 3] = 255;
        }
      }
      let png = null;
      if (n) { sx.putImageData(img, 0, 0); const blob = await sortie.convertToBlob({ type: 'image/png' }); const t = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let i = 0; i < t.length; i += 0x8000) s += String.fromCharCode.apply(null, t.subarray(i, i + 0x8000)); png = btoa(s); }
      return { taille: [ia.width, ia.height, ib.width, ib.height], n, zone: n ? [x0, y0, x1, y1] : null, png };
    }, [a, b]);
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
    L.push('## Pages', '', '| Page | Vue | HTTP | axe | Largeur / défilement | Console | Requêtes en échec |', '|---|---|---|---|---|---|---|');
    for (const [nom, p] of Object.entries(res.pages)) for (const [vue, v] of Object.entries(p.vues))
      L.push(`| ${nom} | ${vue} | ${v.statut} | ${v.axe ? v.axe.length + ' violation(s)' : '—'} | ${v.debordement ? v.debordement.largeur + ' / ' + v.debordement.scrollWidth : '—'} | ${v.erreursConsole ? v.erreursConsole.length : '—'} | ${v.requetesEchouees ? v.requetesEchouees.length : '—'} |`);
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
