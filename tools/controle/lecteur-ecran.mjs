#!/usr/bin/env node
/* Audit « lecteur d'écran simulé » du portfolio : ce qu'entend un visiteur non voyant, page par page.

   Usage (depuis la racine du dépôt) :
     node tools/controle/lecteur-ecran.mjs

   Pour les 4 pages, en bureau 1366 px et en téléphone 390 px (Chrome sans fenêtre) :
   1. arbre d'accessibilité de Playwright (ariaSnapshot) enregistré tel quel (arbre-*.yml) et en lecture linéaire
      en français (lecture-*.txt : « Titre de niveau 2 : … », « Lien : … », « Image : … ») pour le relire comme on l'écouterait ;
   2. règles vérifiées sur cet arbre : un seul titre de niveau 1, pas de niveau de titre sauté, titres, liens, boutons,
      champs et images tous nommés, repères (bannière, contenu principal, pied de page, navigation nommée),
      pas deux liens de même nom vers des adresses différentes, pas de lien au nom vague (« ici », « en savoir plus ») ;
   3. textes collés : deux éléments séparés à l'écran (marge, flex, grille) dont les mots se touchent pour un lecteur
      d'écran (« 28ans », « Projets7 projets ») ;
   4. parcours au clavier (Tab) : chaque arrêt est visible, nommé, hors d'un bloc aria-hidden, avec un indicateur de focus,
      et tout élément focalisable est atteint ;
   5. fenêtres : palette de commandes, visionneuse, paramètres d'affichage : nom, focus placé dedans, contrôles nommés,
      état aria-expanded du bouton des paramètres.

   Rapport : tools/controle/rapports/lecteur-ecran_AAAA-MM-JJ_HHhMMmSS/ (rapport.md, resultats.json, arbre-*.yml, lecture-*.txt).
   Code de sortie 0 si tout est vert, 1 sinon. */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ICI, PAGES, VUES, ARGS_RENDU, dependances, construire, demarrerServeur, horodatage, nouvellePage, charger, ecouterErreurs } from './commun.mjs';

if (!dependances()) { console.error('ERREUR : npm ci a échoué'); process.exit(2); }
const { chromium } = await import('playwright-core');

const DOSSIER = join(ICI, 'rapports', 'lecteur-ecran_' + horodatage());
mkdirSync(DOSSIER, { recursive: true });
const problemes = [], attentions = [];
const res = { date: new Date().toISOString(), pages: [] };
const rouge = (m) => { problemes.push(m); console.log('  ✗ ' + m); };
const attention = (m) => { attentions.push(m); console.log('  ! ' + m); };

console.log('1. Build (py tools/build.py)');
const erreurBuild = construire();
if (erreurBuild) { rouge('Le build a échoué : ' + erreurBuild); ecrireRapport(); process.exit(1); }
const { serveur, BASE } = await demarrerServeur();
console.log(`2. Serveur local : ${BASE}`);
const navigateur = await chromium.launch({ channel: 'chrome', headless: true, args: ARGS_RENDU });

// ---------- Lecture de l'arbre (YAML de ariaSnapshot) ----------
// Une ligne : « - role "nom" [attributs]: texte » ou « - text: … » ou « - /url: … », éventuellement entre apostrophes YAML.
function lireArbre(yml) {
  const noeuds = [];
  for (const brute of yml.split('\n')) {
    const m = brute.match(/^(\s*)- (.*)$/);
    if (!m) continue;
    const prof = m[1].length / 2;
    let corps = m[2];
    let enfants = false;
    // YAML : 'texte' (apostrophes doublées) ou "texte" (échappements JSON)
    const deguillemeter = (s) => {
      if (s.startsWith("'") && s.endsWith("'")) return s.slice(1, -1).replace(/''/g, "'");
      if (s.startsWith('"') && s.endsWith('"')) { try { return JSON.parse(s); } catch (e) { return s.slice(1, -1); } }
      return s;
    };
    if (/:$/.test(corps)) { enfants = true; corps = corps.slice(0, -1); }
    corps = deguillemeter(corps);
    let role, nom = '', attrs = '', texte = '';
    const p = corps.match(/^(\/?[a-z]+)(?: "((?:[^"\\]|\\.)*)")?((?: \[[^\]]*\])*)(?:: (.*))?$/);
    if (!p) { noeuds.push({ prof, role: '?', nom: corps, attrs: '', texte: '', enfants }); continue; }
    role = p[1];
    if (p[2] !== undefined) { try { nom = JSON.parse('"' + p[2] + '"'); } catch (e) { nom = p[2]; } }
    attrs = p[3] || '';
    texte = p[4] !== undefined ? deguillemeter(p[4]) : '';
    noeuds.push({ prof, role, nom, attrs, texte, enfants });
  }
  // Rattache l'adresse (/url) au lien parent
  noeuds.forEach((n, i) => { if (n.role === '/url') { for (let j = i - 1; j >= 0; j--) if (noeuds[j].prof < n.prof) { noeuds[j].url = n.texte; break; } } });
  return noeuds.filter((n) => !n.role.startsWith('/'));
}

const ROLES_FR = {
  banner: 'Bannière', navigation: 'Navigation', main: 'Contenu principal', contentinfo: 'Pied de page', region: 'Région',
  link: 'Lien', button: 'Bouton', img: 'Image', table: 'Tableau', row: 'Ligne', cell: 'Cellule', columnheader: 'En-tête de colonne',
  list: 'Liste', listitem: 'Élément de liste', textbox: 'Champ', searchbox: 'Recherche', checkbox: 'Case à cocher', dialog: 'Fenêtre',
  figure: 'Figure', article: 'Article', group: 'Groupe', log: 'Journal', status: 'État', term: 'Terme', definition: 'Définition',
  listbox: 'Liste de choix', option: 'Choix', paragraph: '', text: '', strong: '', superscript: '', emphasis: '', caption: 'Légende',
  rowgroup: null, separator: 'Séparateur', switch: 'Interrupteur',
};
function lectureLineaire(noeuds) {
  const L = [];
  for (const n of noeuds) {
    const marge = '  '.repeat(n.prof);
    if (n.role === 'heading') { L.push(`${marge}Titre de niveau ${(n.attrs.match(/level=(\d)/) || [])[1]} : ${n.nom}`); continue; }
    const fr = ROLES_FR[n.role];
    if (fr === null) continue;
    const etat = n.attrs.replace(/\[level=\d\]/, '').trim();
    const contenu = [n.nom, n.texte].filter(Boolean).join(' — ');
    if (fr === '' || fr === undefined) { if (contenu) L.push(marge + contenu + (fr === undefined ? `  (${n.role})` : '')); }
    else L.push(`${marge}${fr}${etat ? ' ' + etat : ''}${contenu ? ' : ' + contenu : ''}`);
  }
  return L.join('\n');
}

const NOMS_VAGUES = /^(ici|cliquez ici|clic|en savoir plus|lire la suite|la suite|lien|voir|plus|cliquer|>|→)$/i;
const ROLES_A_NOMMER = ['link', 'button', 'img', 'textbox', 'searchbox', 'checkbox', 'combobox', 'listbox', 'option', 'dialog', 'switch', 'radio', 'slider', 'heading'];

function verifierArbre(noeuds, ici) {
  const titres = noeuds.filter((n) => n.role === 'heading').map((n) => ({ niveau: +((n.attrs.match(/level=(\d)/) || [])[1] || 0), nom: n.nom }));
  const h1 = titres.filter((t) => t.niveau === 1);
  if (h1.length !== 1) rouge(`${ici} : ${h1.length} titre(s) de niveau 1 au lieu d'un seul`);
  let precedent = 0;
  for (const t of titres) {
    if (t.niveau > precedent + 1) rouge(`${ici} : niveau de titre sauté (${precedent} → ${t.niveau}) avant « ${t.nom} »`);
    precedent = t.niveau;
  }
  for (const n of noeuds) {
    if (ROLES_A_NOMMER.includes(n.role) && !n.nom.trim() && !(n.role === 'heading' && n.texte)) rouge(`${ici} : ${ROLES_FR[n.role] || n.role} sans nom`);
  }
  const compter = (r) => noeuds.filter((n) => n.role === r).length;
  for (const [r, nb] of [['main', 1], ['banner', 1], ['contentinfo', 1]]) if (compter(r) !== nb) rouge(`${ici} : ${compter(r)} repère(s) « ${ROLES_FR[r]} » au lieu de ${nb}`);
  const navs = noeuds.filter((n) => n.role === 'navigation');
  if (!navs.length) rouge(`${ici} : aucune navigation`);
  for (const n of navs) if (!n.nom) rouge(`${ici} : navigation sans nom`);
  // Liens : même nom, adresses différentes (liste des liens d'un lecteur d'écran ambiguë) ; noms vagues
  const parNom = new Map();
  for (const n of noeuds.filter((x) => x.role === 'link')) {
    if (NOMS_VAGUES.test(n.nom.trim())) rouge(`${ici} : lien au nom vague « ${n.nom} »`);
    const cle = n.nom.trim().toLowerCase();
    if (!parNom.has(cle)) parNom.set(cle, new Set());
    parNom.get(cle).add(n.url || '');
  }
  for (const [nom, urls] of parNom) if (urls.size > 1) rouge(`${ici} : ${urls.size} liens « ${nom} » mènent à des adresses différentes (${[...urls].join(', ')})`);
  return { titres: titres.length, liens: noeuds.filter((x) => x.role === 'link').length, boutons: compter('button'), images: compter('img') };
}

// Textes qui se touchent pour un lecteur d'écran alors qu'ils sont séparés à l'écran
const textesColles = () => {
  const lettre = /[\p{L}\p{N}]/u;
  const trouves = [];
  // Ignorés : blocs cachés, et dessins SVG nommés en entier par leur rôle img (leurs textes ne sont pas lus un par un)
  const visibleAuLecteur = (e) => !e.closest('[aria-hidden="true"], svg') && getComputedStyle(e).display !== 'none';
  // Contextes où les morceaux sont fondus en un seul nom (titre, lien, bouton, cellule, étiquette)
  const NOM_PAR_CONTENU = 'h1,h2,h3,h4,h5,h6,a,button,th,td,label,summary,[role="heading"],[role="button"],[role="link"]';
  const enLigne = (s) => /^inline/.test(s.display);
  const classe = (e) => (e.getAttribute('class') ? '.' + e.getAttribute('class').split(' ')[0] : '');
  for (const parent of document.querySelectorAll('body *')) {
    if (!visibleAuLecteur(parent) || ['SCRIPT', 'STYLE'].includes(parent.tagName)) continue;
    // Options d'une liste déroulante : annoncées une par une, même quand la liste est dans une étiquette (seul le choix actif entre dans le nom)
    if (parent.closest('select, datalist')) continue;
    const sp = getComputedStyle(parent);
    const conteneurSepare = /flex|grid/.test(sp.display);
    const enfants = [...parent.childNodes].filter((n) => n.nodeType === 1 || (n.nodeType === 3 && n.textContent.length));
    for (let i = 0; i + 1 < enfants.length; i++) {
      const a = enfants[i], b = enfants[i + 1];
      if (a.nodeType !== 1 && b.nodeType !== 1) continue;
      // Un nœud texte compte comme un morceau en ligne, sans marge, avec le style de son parent (« 41 » + <span>s</span>)
      const elem = (x) => (x.nodeType === 1 ? x : null);
      if ((elem(a) && /^(SUP|SUB)$/.test(a.tagName)) || (elem(b) && /^(SUP|SUB)$/.test(b.tagName))) continue;
      if ((elem(a) && !visibleAuLecteur(a)) || (elem(b) && !visibleAuLecteur(b))) continue;
      const ta = a.textContent, tb = b.textContent;
      if (!ta || !tb || !lettre.test(ta.slice(-1)) || !lettre.test(tb[0])) continue;
      const style = (x) => (elem(x) ? getComputedStyle(x) : { display: 'inline', marginLeft: '0', paddingLeft: '0', marginRight: '0', paddingRight: '0' });
      const sb = style(b), sa = style(a);
      // Séparés à l'écran (marge, retrait, flex, grille, bloc)…
      const separe = conteneurSepare || parseFloat(sb.marginLeft) > 0 || parseFloat(sb.paddingLeft) > 0 || parseFloat(sa.marginRight) > 0
        || parseFloat(sa.paddingRight) > 0 || !/^inline$/.test(sb.display) || !/^inline$/.test(sa.display);
      // …mais lus d'un seul tenant : sur la même ligne de lecture (deux morceaux en ligne) ou fondus dans un nom
      const lusEnsemble = (enLigne(sa) && enLigne(sb) && !conteneurSepare) || !!parent.closest(NOM_PAR_CONTENU);
      const decrire = (x) => (elem(x) ? x.tagName.toLowerCase() + classe(x) : 'texte');
      if (separe && lusEnsemble) trouves.push(`« ${ta.trim().slice(-25)}${tb.trim().slice(0, 25)} » (${decrire(a)} + ${decrire(b)})`);
    }
  }
  return trouves;
};

// Parcours au clavier : un arrêt par Tab jusqu'au retour au début
async function parcoursClavier(page, ici) {
  const arrets = [];
  let fin = 'limite';
  await page.evaluate(() => { window.scrollTo(0, 0); document.activeElement && document.activeElement.blur && document.activeElement.blur(); window.__arretsClavier = new Set(); });
  for (let i = 0; i < 400; i++) {
    await page.keyboard.press('Tab');
    // Laisser la page réagir au défilement avant le Tab suivant, comme avec un visiteur : « Retour en haut » n'apparaît
    // qu'après défilement (site.js, requestAnimationFrame) et était sauté une fois sur quatre environ
    await page.evaluate(() => new Promise((ok) => { let n = 4; const image = () => (n-- ? requestAnimationFrame(image) : ok()); image(); }));
    const a = await page.evaluate(() => {
      const e = document.activeElement;
      if (!e || e === document.body) return null;
      window.__arretsClavier.add(e);
      const r = e.getBoundingClientRect();
      const s = getComputedStyle(e);
      const nom = (e.getAttribute('aria-label') || (e.getAttribute('aria-labelledby') || '').split(' ').map((id) => document.getElementById(id)?.textContent || '').join(' ')
        || (e.labels && e.labels[0] && e.labels[0].textContent) || e.innerText || e.getAttribute('title') || e.getAttribute('alt')
        || (e.querySelector('img[alt]') && e.querySelector('img[alt]').alt) || '').trim().replace(/\s+/g, ' ');
      return {
        cle: e.tagName + '#' + (e.id || '') + '|' + (e.getAttribute('href') || '') + '|' + nom + '|' + Math.round(r.top + window.scrollY) + '|' + Math.round(r.left),
        balise: e.tagName.toLowerCase(), nom,
        visible: r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth && s.visibility !== 'hidden' && +s.opacity > 0,
        cache: !!e.closest('[aria-hidden="true"]'),
        // Indicateur de focus : contour, ombre, bordure ou fond qui changent sur l'élément ou son parent (focus-within)
        avecFocus: [e, e.parentElement].map((x) => { const c = getComputedStyle(x); return [c.outlineStyle, c.outlineWidth, c.outlineColor, c.boxShadow, c.borderColor, c.backgroundColor].join('|'); }),
      };
    });
    if (a) {
      // Même relevé sans le focus, puis focus remis sur le même élément pour que le Tab suivant avance proprement
      // (Shift+Tab depuis body après blur() ramenait parfois sur le dernier élément #theme-toggle-btn en faux piège)
      const sans = await page.evaluate(() => {
        const e = document.activeElement;
        e.blur();
        const r = [e, e.parentElement].map((x) => { const c = getComputedStyle(x); return [c.outlineStyle, c.outlineWidth, c.outlineColor, c.boxShadow, c.borderColor, c.backgroundColor].join('|'); });
        e.focus({ preventScroll: true });
        return r;
      });
      a.indicateur = a.avecFocus.some((v, k) => v !== sans[k]);
      delete a.avecFocus;
    }
    if (!a) {
      // Focus retombé sur body : normal seulement en fin de tour (après le dernier élément, avant de revenir au premier)
      if (!arrets.length) continue;
      fin = 'body'; break;
    }
    if (arrets.length && a.cle === arrets[0].cle) { fin = 'boucle'; break; } // retour au premier arrêt
    if (arrets.length > 3 && arrets.slice(-3).some((x) => x.cle === a.cle)) { rouge(`${ici} : piège au clavier près de « ${a.nom} »`); fin = 'piege'; break; }
    arrets.push(a);
  }
  if (fin === 'limite') rouge(`${ici} : parcours au clavier sans fin après 400 Tab (piège ou boucle)`);
  // Fin du tour (body, ou retour au premier arrêt) : tout élément focalisable doit avoir été atteint. Un retour au premier arrêt
  // sans avoir tout parcouru est aussi un piège (Tab bloqué sur le tout premier élément, par exemple).
  if (fin === 'body' || fin === 'boucle') {
    const manques = await page.evaluate(() => [...document.querySelectorAll('a[href], button, input, textarea, select, [tabindex]:not([tabindex="-1"])')]
      .filter((e) => !e.disabled && e.tabIndex >= 0 && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[inert], dialog:not([open])') && !window.__arretsClavier.has(e))
      .map((e) => `${e.tagName.toLowerCase()} « ${(e.getAttribute('aria-label') || e.innerText || e.id || '').trim().replace(/\s+/g, ' ').slice(0, 40)} »`));
    if (manques.length) rouge(`${ici} : ${manques.length} élément(s) jamais atteint(s) avec Tab (${arrets.length} arrêt(s)) : ${manques.slice(0, 5).join(', ')}`);
  }
  for (const a of arrets) {
    const quoi = `${a.balise} « ${a.nom.slice(0, 60)} »`;
    if (!a.nom) rouge(`${ici} : arrêt au clavier sans nom (${a.balise})`);
    if (a.cache) rouge(`${ici} : arrêt au clavier dans un bloc aria-hidden : ${quoi}`);
    if (!a.visible) rouge(`${ici} : arrêt au clavier invisible à l'écran : ${quoi}`);
    if (!a.indicateur) rouge(`${ici} : pas d'indicateur de focus visible sur ${quoi}`);
  }
  return arrets;
}

// Fenêtre ouverte : nom, focus dedans, contrôles nommés ; arbre de la fenêtre ajouté à la lecture
async function verifierFenetre(page, ici, nom, selecteur) {
  const d = page.locator(selecteur).first();
  if (!(await d.count()) || !(await d.isVisible())) { rouge(`${ici} : ${nom} ne s'ouvre pas`); return ''; }
  const yml = await d.ariaSnapshot();
  const noeuds = lireArbre(yml);
  if (!noeuds.length || !['dialog'].includes(noeuds[0].role) || !noeuds[0].nom) rouge(`${ici} : ${nom} n'est pas annoncé(e) comme une fenêtre nommée (${noeuds[0] ? noeuds[0].role + ' « ' + noeuds[0].nom + ' »' : 'vide'})`);
  for (const n of noeuds.slice(1)) if (ROLES_A_NOMMER.includes(n.role) && !n.nom.trim() && n.role !== 'heading') rouge(`${ici} : ${nom} : ${ROLES_FR[n.role] || n.role} sans nom`);
  const focusDedans = await d.evaluate((e) => e.contains(document.activeElement));
  if (!focusDedans) rouge(`${ici} : ${nom} ouvert(e) sans y mettre le focus`);
  return `\n--- ${nom} ---\n` + lectureLineaire(noeuds);
}

// ---------- 3. Pages ----------
console.log('3. Pages');
for (const p of PAGES) {
  for (const vue of Object.keys(VUES)) {
    const ici = `${p.nom} (${vue})`;
    console.log(`  · ${ici}`);
    const ligne = { page: p.nom, vue };
    const { ctx, page } = await nouvellePage(navigateur, vue);
    const { erreurs } = ecouterErreurs(page, BASE + p.chemin);
    try {
      await charger(page, BASE + p.chemin);
      const yml = await page.locator('body').ariaSnapshot();
      writeFileSync(join(DOSSIER, `arbre-${p.nom}-${vue}.yml`), yml);
      const noeuds = lireArbre(yml);
      Object.assign(ligne, verifierArbre(noeuds, ici));
      let lecture = lectureLineaire(noeuds);

      const colles = await page.evaluate(textesColles);
      ligne.textesColles = colles.length;
      for (const c of colles) rouge(`${ici} : textes collés pour un lecteur d'écran : ${c}`);

      const arrets = await parcoursClavier(page, ici);
      ligne.arretsClavier = arrets.length;
      lecture += '\n\n=== Parcours au clavier (Tab) ===\n' + arrets.map((a, i) => `${i + 1}. ${a.balise} : ${a.nom}`).join('\n');

      // Fenêtres
      await page.keyboard.press('Escape');
      if (p.nom === 'index' || p.nom === 'introuvable') {
        await page.keyboard.press('Control+k');
        await page.waitForTimeout(300);
        lecture += await verifierFenetre(page, ici, 'palette de commandes', 'dialog.fx-palette[open]');
        const options = await page.locator('dialog.fx-palette [role="option"]').count();
        if (!options) rouge(`${ici} : palette sans choix annoncés (role=option)`);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(200);
      }
      if (p.nom === 'e5' || p.nom === 'mini-si') {
        const b = page.locator('[data-gallery-src]').first();
        await b.focus();
        await page.keyboard.press('Enter');
        await page.waitForTimeout(400);
        lecture += await verifierFenetre(page, ici, 'visionneuse', '#image-viewer[open]');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(200);
        if (!(await page.evaluate(() => document.activeElement && document.activeElement.hasAttribute('data-gallery-src')))) rouge(`${ici} : le focus ne revient pas sur l'image après la visionneuse`);
      }
      const bouton = page.locator('#theme-toggle-btn');
      if (await bouton.count()) {
        await bouton.focus();
        await page.keyboard.press('Enter');
        await page.waitForTimeout(300);
        if ((await bouton.getAttribute('aria-expanded')) !== 'true') rouge(`${ici} : bouton des paramètres d'affichage ouvert sans aria-expanded="true"`);
        lecture += await verifierFenetre(page, ici, "paramètres d'affichage", '#theme-popover');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(200);
        if ((await bouton.getAttribute('aria-expanded')) !== 'false') rouge(`${ici} : paramètres d'affichage fermés sans aria-expanded="false"`);
        if (!(await page.evaluate(() => document.activeElement && document.activeElement.id === 'theme-toggle-btn'))) rouge(`${ici} : le focus ne revient pas sur le bouton après les paramètres d'affichage`);
      } else rouge(`${ici} : bouton des paramètres d'affichage absent`);
      writeFileSync(join(DOSSIER, `lecture-${p.nom}-${vue}.txt`), lecture);
    } catch (e) {
      rouge(`${ici} : audit interrompu : ${e.message.split('\n')[0]}`);
    }
    if (erreurs.length) rouge(`${ici} : erreur(s) console : ${[...new Set(erreurs)].join(' | ')}`);
    res.pages.push(ligne);
    await ctx.close();
  }
}

await navigateur.close();
serveur.close();
ecrireRapport();
process.exit(problemes.length ? 1 : 0);

function ecrireRapport() {
  writeFileSync(join(DOSSIER, 'resultats.json'), JSON.stringify({ ...res, problemes, attentions }, null, 2));
  const L = [`# Audit lecteur d'écran simulé — ${new Date(res.date).toLocaleString('fr-FR')}`, ''];
  L.push(problemes.length ? `## Bilan : ROUGE (${problemes.length} problème(s))` : '## Bilan : TOUT EST VERT', '');
  if (problemes.length) { L.push('### Problèmes', ''); problemes.forEach((m) => L.push('- ' + m)); L.push(''); }
  if (attentions.length) { L.push('### À regarder', ''); attentions.forEach((m) => L.push('- ' + m)); L.push(''); }
  L.push('## Pages', '', '| Page | Vue | Titres | Liens | Boutons | Images | Arrêts au clavier | Textes collés |', '|---|---|---|---|---|---|---|---|');
  for (const x of res.pages) L.push(`| ${x.page} | ${x.vue} | ${x.titres ?? '—'} | ${x.liens ?? '—'} | ${x.boutons ?? '—'} | ${x.images ?? '—'} | ${x.arretsClavier ?? '—'} | ${x.textesColles ?? '—'} |`);
  L.push('', 'Lecture linéaire de chaque page : lecture-<page>-<vue>.txt ; arbre brut : arbre-<page>-<vue>.yml.');
  writeFileSync(join(DOSSIER, 'rapport.md'), L.join('\n'));
  console.log(`\nRapport : ${join(DOSSIER, 'rapport.md')}`);
  console.log(problemes.length ? `BILAN : ROUGE (${problemes.length} problème(s))` : 'BILAN : TOUT EST VERT');
}
