/* Pièces communes aux scripts de contrôle du portfolio (controle.mjs, navigateurs.mjs, lecteur-ecran.mjs) :
   pages et vues contrôlées, build, serveur local qui répond comme GitHub Pages, contexte de navigateur au rendu figé,
   captures stables, écoute des erreurs, comparaison d'images. */

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';
import { dirname, join, extname, resolve, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ICI = dirname(fileURLToPath(import.meta.url));
export const RACINE = resolve(ICI, '..', '..');
export const DIST = join(RACINE, 'dist');

export const PAGES = [
  { nom: 'index', chemin: '/' },
  { nom: 'e5', chemin: '/e5.html' },
  { nom: 'mini-si', chemin: '/mini-si-albatros.html' },
  { nom: 'e6-microtech', chemin: '/e6-microtech.html' },
  { nom: 'analyse-sony', chemin: '/analyse-sony-pictures.html' },
  { nom: 'domaine-windows-glpi', chemin: '/domaine-windows-glpi.html' },
  { nom: 'pfsense', chemin: '/pfsense-sous-reseaux.html' },
  { nom: 'superviseur-jer', chemin: '/superviseur-jer.html' },
  { nom: 'parsec-multiview', chemin: '/parsec-multiview.html' },
  // La 404 est ouverte sur une adresse inconnue (statut 404, comme GitHub Pages) ; Lighthouse refuse un statut 404 et lit /404.html.
  { nom: 'introuvable', chemin: '/page-qui-n-existe-pas', statutAttendu: 404, cheminLighthouse: '/404.html' },
];
export const VUES = {
  bureau: { viewport: { width: 1366, height: 900 }, deviceScaleFactor: 1 },
  telephone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true },
};
export const THEMES = ['sombre', 'clair', 'contraste-eleve', 'acrylique', 'cafe', 'terminal-retro',
  'carbone', 'papier', 'synthwave', 'bretagne', 'console-de-poche', 'abysses', 'halloween', 'noel'];
// Fond voulu uni de la couleur de la page (fond-worker.js : contraste élevé = noir plein) : masquer le canvas n'y change rien.
export const FONDS_UNIS = ['contraste-eleve'];

// Rendu figé pour des captures identiques d'une fois sur l'autre : sans GPU (le lissage des coins arrondis variait), couleurs sRGB, texte sans sous-pixels.
export const ARGS_RENDU = ['--disable-gpu', '--force-color-profile=srgb', '--disable-lcd-text', '--font-render-hinting=none'];
export const HASARD_FIXE = '(function(){var g=12345;Math.random=function(){g=(g*1103515245+12345)%2147483648;return g/2147483648;};})();';
export const HEURE_FIGEE = new Date('2026-12-11T10:00:00'); // horloge du bandeau et calcul de l'âge (site.js)

export function horodatage(d = new Date()) {
  const p2 = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}_${p2(d.getHours())}h${p2(d.getMinutes())}m${p2(d.getSeconds())}`;
}

// Installe les dépendances npm du contrôle la première fois
export function dependances() {
  if (existsSync(join(ICI, 'node_modules', 'playwright-core'))) return true;
  console.log('Installation des dépendances du contrôle (npm ci, une seule fois)…');
  const r = spawnSync('npm ci --no-audit --no-fund', { cwd: ICI, stdio: 'inherit', shell: true });
  return r.status === 0;
}

// Build du site (py tools/build.py) : renvoie null si vert, le message d'erreur sinon
export function construire() {
  const b = spawnSync('py', ['tools/build.py'], { cwd: RACINE, encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  if (b.status === 0) return null;
  console.log(b.stdout, b.stderr);
  return b.error ? b.error.message : ((b.stderr || '') + (b.stdout || '')).trim().split('\n').pop();
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.woff2': 'font/woff2', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8', '.pdf': 'application/pdf',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.ico': 'image/x-icon', '.json': 'application/json' };

// Comme GitHub Pages (en-têtes relevés sur lenicabaret.github.io le 11/12/2026) : textes compressés en gzip, Cache-Control max-age=600.
// Sans ça, Lighthouse mesure des fichiers deux à quatre fois plus lourds que ceux que reçoit un visiteur.
const COMPRESSES = /^(text\/|application\/(json|xml)|image\/svg)/;
function repondre(req, rep, statut, type, corps) {
  const entetes = { 'Content-Type': type, 'Cache-Control': 'max-age=600' };
  if (COMPRESSES.test(type) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    corps = gzipSync(corps);
    entetes['Content-Encoding'] = 'gzip';
    entetes['Vary'] = 'Accept-Encoding';
  }
  rep.writeHead(statut, entetes);
  rep.end(corps);
}

// Serveur local sur dist/ ; renvoie { serveur, BASE }
export async function demarrerServeur() {
  const serveur = createServer((req, rep) => {
    let chemin;
    try { chemin = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { rep.writeHead(400); rep.end(); return; }
    if (chemin.endsWith('/')) chemin += 'index.html';
    const fichier = normalize(join(DIST, chemin));
    if (!fichier.startsWith(DIST + sep) || !existsSync(fichier) || !statSync(fichier).isFile()) {
      // Comme GitHub Pages : 404.html avec le statut 404
      repondre(req, rep, 404, TYPES['.html'], readFileSync(join(DIST, '404.html')));
      return;
    }
    repondre(req, rep, 200, TYPES[extname(fichier).toLowerCase()] || 'application/octet-stream', readFileSync(fichier));
  });
  await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
  return { serveur, BASE: `http://127.0.0.1:${serveur.address().port}` };
}

// Nouveau contexte au rendu reproductible : hasard rejoué (page et worker du fond), thème et case « Animations » posés,
// séquence de démarrage déjà vue (sauf demarrage), heure figée. Firefox ne connaît pas isMobile : retiré pour lui.
export async function nouvellePage(navigateur, vue, { theme = 'sombre', mouvement = 'reduce', animations = false, demarrage = false } = {}) {
  const options = { ...VUES[vue], reducedMotion: mouvement, locale: 'fr-FR' };
  if (navigateur.browserType().name() === 'firefox') delete options.isMobile;
  const ctx = await navigateur.newContext(options);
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
export async function capturer(page, opts) {
  await page.evaluate(async () => {
    document.querySelectorAll('svg').forEach((s) => { if (s.pauseAnimations) { s.pauseAnimations(); s.setCurrentTime(0); } });
    for (const id of ['fond-theme', 'fond-fluide']) { const fond = document.getElementById(id); if (fond) fond.style.visibility = 'hidden'; }
    const imgs = [...document.images];
    imgs.forEach((i) => { i.loading = 'eager'; });
    await Promise.all(imgs.map((i) => (i.complete ? null : new Promise((ok) => { i.onload = i.onerror = ok; }))));
    await Promise.all(imgs.map((i) => i.decode().catch(() => {})));
  });
  return page.screenshot({ animations: 'disabled', ...opts });
}

export async function charger(page, url) {
  const r = await page.goto(url, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(400);
  return r;
}

// Erreurs de la page et de ses workers (fond-worker.js) : console.error, exceptions non rattrapées, ressources en échec.
// Une exception non rattrapée dans le worker remonte par workerFond.onerror (themes.js), qui l'écrit en console.error de la page.
export function ecouterErreurs(page, baseExclue) {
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

// Compare deux PNG (Buffer) dans une page Chromium : pixels dont un canal change de plus de `seuil` niveaux,
// zone englobante, et image des écarts (écarts en rouge sur l'image b pâlie) en PNG base64 si écart.
export async function comparerImages(page, a, b, seuil = 2) {
  return page.evaluate(async ([a, b, seuil]) => {
    const charge = (s) => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = 'data:image/png;base64,' + s; });
    const [ia, ib] = await Promise.all([charge(a), charge(b)]);
    const w = Math.max(ia.width, ib.width), h = Math.max(ia.height, ib.height);
    const lire = (img) => { const c = new OffscreenCanvas(w, h); const x = c.getContext('2d'); x.drawImage(img, 0, 0); return x.getImageData(0, 0, w, h).data; };
    const da = lire(ia), db = lire(ib);
    const sortie = new OffscreenCanvas(w, h); const sx = sortie.getContext('2d'); sx.drawImage(ib, 0, 0); sx.fillStyle = 'rgba(255,255,255,0.75)'; sx.fillRect(0, 0, w, h);
    const img = sx.getImageData(0, 0, w, h);
    let n = 0, x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let i = 0; i < da.length; i += 4) {
      if (Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2])) > seuil) {
        n++; const p = i / 4, x = p % w, y = (p - x) / w;
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
        img.data[i] = 255; img.data[i + 1] = 0; img.data[i + 2] = 0; img.data[i + 3] = 255;
      }
    }
    let png = null;
    if (n) { sx.putImageData(img, 0, 0); const blob = await sortie.convertToBlob({ type: 'image/png' }); const t = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let i = 0; i < t.length; i += 0x8000) s += String.fromCharCode.apply(null, t.subarray(i, i + 0x8000)); png = btoa(s); }
    return { taille: [ia.width, ia.height, ib.width, ib.height], n, total: w * h, zone: n ? [x0, y0, x1, y1] : null, png };
  }, [a.toString('base64'), b.toString('base64'), seuil]);
}

// Parcours au clavier, commun à accessibilite.mjs et lecteur-ecran.mjs : un arrêt par Tab jusqu'à la sortie de la page (body).
// Renvoie { arrets, fin, manques } ; fin = 'sortie' (normal), 'piege' (un élément revient avant la sortie, même après un tour
// complet : Tab ne quitte jamais la page), 'limite' (400 Tab) ou 'vide' (Tab n'atteint rien).
// manques : commandes utilisables à un moment du parcours (affichées, actives) et jamais atteintes. Un tabindex="-1" sur une
// commande compte comme un manque, sauf dans un composant à navigation interne (un bouton radio par groupe, liste de choix).
export async function parcourirClavier(page, max = 400) {
  await page.evaluate(() => {
    const COMMANDES = 'a[href], area[href], button, input:not([type="hidden"]), textarea, select, summary, iframe, audio[controls], video[controls], [contenteditable=""], [contenteditable="true"], [tabindex]:not([tabindex="-1"])';
    const suivi = window.__clavier = { vus: new Set(), attendus: new Set() };
    suivi.inventaire = () => {
      for (const e of document.querySelectorAll(COMMANDES)) {
        if (e.disabled || e.closest('[inert], dialog:not([open]), [role="listbox"]') || !e.getClientRects().length || !e.checkVisibility({ visibilityProperty: true })) continue;
        // Boutons radio : Tab n'atteint que le choix coché, ou un seul du groupe si rien n'est coché
        if (e.type === 'radio' && e.name) {
          const groupe = [...document.querySelectorAll(`input[type="radio"][name="${CSS.escape(e.name)}"]`)].filter((x) => x.form === e.form && !x.disabled);
          if (e !== (groupe.find((x) => x.checked) || groupe[0])) continue;
        }
        suivi.attendus.add(e);
      }
    };
    // Ce qui est réellement peint : un contour de largeur nulle, sans style ou transparent ne compte pas
    suivi.peint = (x) => {
      const c = getComputedStyle(x), opaque = (v) => !/^transparent$|, 0\)$|\/ 0\)$/.test(v);
      const contour = c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) > 0 && opaque(c.outlineColor);
      const bords = ['Top', 'Right', 'Bottom', 'Left'].map((k) => (c[`border${k}Style`] !== 'none' && parseFloat(c[`border${k}Width`]) > 0 ? c[`border${k}Color`] : '')).join();
      return { contour, signature: [contour ? [c.outlineStyle, c.outlineWidth, c.outlineColor].join() : '', c.boxShadow, bords, c.backgroundColor].join('|') };
    };
    window.scrollTo(0, 0);
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    suivi.inventaire();
  });
  const arrets = [];
  let fin = 'limite';
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    // Laisser la page réagir au défilement avant le Tab suivant, comme avec un visiteur : « Retour en haut » n'apparaît
    // qu'après défilement (site.js, requestAnimationFrame) et était sauté une fois sur quatre environ
    await page.evaluate(() => new Promise((ok) => { let n = 4; const image = () => (n-- ? requestAnimationFrame(image) : ok()); image(); }));
    const a = await page.evaluate(() => {
      const suivi = window.__clavier, e = document.activeElement;
      suivi.inventaire();
      if (!e || e === document.body || e === document.documentElement) return null;
      const r = e.getBoundingClientRect(), s = getComputedStyle(e);
      const nom = (e.getAttribute('aria-label') || (e.getAttribute('aria-labelledby') || '').split(' ').map((id) => document.getElementById(id)?.textContent || '').join(' ')
        || (e.labels && e.labels[0] && e.labels[0].textContent) || e.innerText || e.getAttribute('title') || e.getAttribute('alt')
        || (e.querySelector('img[alt]') && e.querySelector('img[alt]').alt) || '').trim().replace(/\s+/g, ' ');
      const deja = suivi.vus.has(e);
      suivi.vus.add(e);
      // Bandeau collant ou bouton fixe : l'élément est-il entièrement caché derrière (2.4.11) ?
      const pts = [[r.left + r.width / 2, r.top + r.height / 2], [r.left + 2, r.top + 2], [r.right - 2, r.bottom - 2]];
      const devant = pts.map(([x, y]) => (x >= 0 && y >= 0 && x < innerWidth && y < innerHeight) ? document.elementFromPoint(x, y) : null);
      // Couvert par un élément collant ou fixe (barre du haut, boutons ronds) : chercher un ancêtre fixed/sticky
      const fixe = (d) => { for (let x = d; x && x !== document.body; x = x.parentElement) { const p = getComputedStyle(x).position; if (p === 'fixed' || p === 'sticky') return true; } return false; };
      const masque = devant.every((d) => d && d !== e && !e.contains(d) && !d.contains(e) && fixe(d));
      // AAA 2.4.12 : aucune partie cachée (les quatre coins aussi)
      const coins = [[r.left + 2, r.top + 2], [r.right - 2, r.top + 2], [r.left + 2, r.bottom - 2], [r.right - 2, r.bottom - 2], [r.left + r.width / 2, r.top + r.height / 2]];
      // Élément plus haut que l'écran (moins la barre du haut et les boutons du bas) : il ne peut pas tenir entier, exception
      const partiel = !masque && r.height < innerHeight - 160 && coins.some(([x, y]) => { if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false; const d = document.elementFromPoint(x, y); return d && d !== e && !e.contains(d) && !d.contains(e) && fixe(d); });
      const visible = r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth && s.visibility !== 'hidden' && +s.opacity > 0;
      const cache = !!e.closest('[aria-hidden="true"]');
      // Indicateur de focus : contour, ombre, bordure ou fond peints qui changent sur l'élément ou son parent (focus-within).
      // Même relevé sans le focus, puis focus remis sur le même élément pour que le Tab suivant avance proprement
      // (Shift+Tab depuis body après blur() ramenait parfois sur le dernier élément #theme-toggle-btn en faux piège)
      const releve = () => [e, e.parentElement].filter(Boolean).map(suivi.peint);
      const avec = releve();
      e.blur();
      const sans = releve();
      e.focus({ preventScroll: true });
      return { nom, deja, balise: e.tagName.toLowerCase(), visible, cache, masque, partiel, contour: avec[0].contour, indicateur: avec.some((v, k) => v.signature !== sans[k].signature) };
    });
    if (!a) { if (arrets.length) { fin = 'sortie'; break; } if (i >= 3) { fin = 'vide'; break; } continue; }
    if (a.deja) { fin = 'piege'; arrets.piege = a.nom; break; }
    arrets.push(a);
  }
  const manques = await page.evaluate(() => [...window.__clavier.attendus].filter((e) => !window.__clavier.vus.has(e))
    .map((e) => `${e.tagName.toLowerCase()} « ${(e.getAttribute('aria-label') || e.innerText || e.id || '').trim().replace(/\s+/g, ' ').slice(0, 40)} »`));
  return { arrets, fin, manques };
}

// Défauts du parcours lui-même, en phrases ; mêmes règles dans les deux contrôles
export function defautsParcours({ arrets, fin, manques }) {
  const d = [];
  if (fin === 'piege') d.push(`piège au clavier : Tab revient sur « ${arrets.piege} » sans sortir de la page`);
  if (fin === 'limite') d.push('parcours au clavier sans fin après 400 Tab (piège ou boucle)');
  if (manques.length) d.push(`${manques.length} commande(s) jamais atteinte(s) avec Tab (${arrets.length} arrêt(s)) : ${manques.slice(0, 5).join(', ')}`);
  for (const a of arrets) {
    const quoi = `${a.balise} « ${a.nom.slice(0, 60)} »`;
    if (!a.nom) d.push(`arrêt au clavier sans nom (${a.balise})`);
    if (a.cache) d.push(`arrêt au clavier dans un bloc aria-hidden : ${quoi}`);
    if (!a.visible) d.push(`arrêt au clavier invisible ou hors de l'écran : ${quoi}`);
    if (!a.indicateur) d.push(`pas d'indicateur de focus visible sur ${quoi}`);
  }
  return d;
}
