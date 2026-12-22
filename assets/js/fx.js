/* ==========================================================================
   Portfolio de Léni Cabaret — effets « LC-01 »
   1. Séquence de démarrage (une fois par session)
   2. Barre de progression du défilement
   3. Titres de section « décryptés » à l'apparition
   4. Palette de commandes (Ctrl+K) : sections, pages, thèmes, actions
   5. Copie de l'adresse e-mail avec notification
   Autonome, sans dépendance. Tout mouvement est coupé en prefers-reduced-motion ;
   démarrage et titres décryptés le sont aussi quand la case « Animations » (themes.js) est décochée.
   ========================================================================== */
(function () {
  'use strict';

  var reduit = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var EMAIL = 'cabaret.leni@gmail.com';

  function animCoupees() {
    return !!(window.PortfolioThemes && typeof window.PortfolioThemes.animationsActives === 'function' && !window.PortfolioThemes.animationsActives());
  }
  function lireSession(cle) {
    try { return window.sessionStorage.getItem(cle); } catch (e) { return null; }
  }
  function ecrireSession(cle, val) {
    try { window.sessionStorage.setItem(cle, val); } catch (e) { /* stockage refusé : sans mémoire */ }
  }
  function el(tag, cls, texte) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (texte) n.textContent = texte;
    return n;
  }

  /* ---------- 1. Séquence de démarrage ---------- */
  function demarrage() {
    // Accueil seulement, et jamais quand on vise une section précise : un lien direct doit s'afficher tout de suite.
    // Jamais non plus quand la case « Animations » (themes.js) est décochée ; la décocher pendant la séquence l'arrête.
    if (reduit || animCoupees() || window.location.hash || !document.getElementById('hero-title') || lireSession('lc01-boot')) return;
    ecrireSession('lc01-boot', '1');
    var idTheme = document.documentElement.dataset.theme || 'sombre';
    var listeThemes = (window.PortfolioThemes && window.PortfolioThemes.liste) || [];
    var nomTheme = listeThemes.reduce(function (n, th) { return th.id === idTheme ? th.nom : n; }, idTheme);
    var lignes = [
      'Portfolio de Léni Cabaret',
      'Alternance · Projets · Tableau E5',
      'Thème «\u00a0' + nomTheme + '\u00a0»',
      'Bienvenue.'
    ];
    var voile = el('div', 'fx-boot');
    voile.setAttribute('aria-hidden', 'true');
    var pre = el('pre', 'fx-boot-texte');
    voile.appendChild(pre);
    document.body.appendChild(voile);

    var fini = false;
    function terminer() {
      if (fini) return;
      fini = true;
      voile.classList.add('fx-boot-fin');
      window.setTimeout(function () { voile.remove(); }, 450);
      document.removeEventListener('keydown', terminer, true);
      document.removeEventListener('portfolio-animations', siCoupees);
    }
    function siCoupees(e) {
      if (e.detail && e.detail.autorisees) return;
      terminer();
      voile.remove(); // tout de suite, sans fondu
    }
    voile.addEventListener('click', terminer);
    document.addEventListener('keydown', terminer, true);
    document.addEventListener('portfolio-animations', siCoupees);

    var i = 0;
    (function suivante() {
      if (fini) return;
      if (i >= lignes.length) { window.setTimeout(terminer, 350); return; }
      pre.textContent += (i ? '\n' : '') + '> ' + lignes[i];
      i += 1;
      window.setTimeout(suivante, 230);
    })();
  }

  /* ---------- 2. Barre de progression du défilement ---------- */
  function progression() {
    var barre = el('div', 'fx-progression');
    barre.setAttribute('aria-hidden', 'true');
    document.body.appendChild(barre);
    var attente = false;
    var hauteurMax = 0;
    function mesurerHauteur() {
      hauteurMax = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    }
    function maj() {
      attente = false;
      var ratio = hauteurMax > 0 ? Math.min(1, Math.max(0, window.scrollY / hauteurMax)) : 0;
      barre.style.transform = 'translate3d(0,0,0) scaleX(' + ratio + ')';
    }
    mesurerHauteur();
    window.addEventListener('resize', function () { mesurerHauteur(); maj(); }, { passive: true });
    window.addEventListener('load', function () { mesurerHauteur(); maj(); }, { passive: true });
    if (typeof ResizeObserver === 'function' && document.body) {
      new ResizeObserver(function () { mesurerHauteur(); }).observe(document.body);
    }
    window.addEventListener('scroll', function () {
      if (!attente) { attente = true; window.requestAnimationFrame(maj); }
    }, { passive: true });
    maj();
  }

  /* ---------- 3. Titres décryptés ---------- */
  // Case « Animations » décochée : aucun titre décrypté ; la décocher pendant un effet rend aussitôt le titre final.
  function decryptage() {
    if (reduit || animCoupees() || !('IntersectionObserver' in window)) return;
    var signes = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#/<>_';
    var obs = new IntersectionObserver(function (entrees) {
      entrees.forEach(function (e) {
        if (!e.isIntersecting) return;
        obs.unobserve(e.target);
        var t = e.target;
        if (t.children.length) return; // titres simples uniquement : ne pas casser le balisage
        var final = t.textContent;
        t.setAttribute('aria-label', final);
        var hauteur = t.offsetHeight;
        if (hauteur > 0) t.style.minHeight = hauteur + 'px';
        var debut = performance.now(), duree = 550, dernierPas = -100;
        function terminer() {
          t.textContent = final;
          t.removeAttribute('aria-label');
          t.style.minHeight = '';
        }
        (function pas(now) {
          if (animCoupees()) { terminer(); return; }
          var p = Math.min(1, (now - debut) / duree);
          if (p >= 1) { terminer(); return; }
          if (now - dernierPas >= 42) {
            dernierPas = now;
            var n = Math.floor(final.length * p), s = '';
            for (var k = 0; k < final.length; k += 1) {
              s += (k < n || /\s/.test(final[k])) ? final[k] : signes[Math.floor(Math.random() * signes.length)];
            }
            t.textContent = s;
          }
          window.requestAnimationFrame(pas);
        })(debut);
      });
    }, { threshold: 0.6 });
    document.querySelectorAll('main h2').forEach(function (t) { obs.observe(t); });
    document.addEventListener('portfolio-animations', function (e) {
      if (!(e.detail && e.detail.autorisees)) obs.disconnect(); // plus aucun titre à décrypter ensuite
    });
  }

  /* ---------- 5. Notification ---------- */
  var toastMinuterie = null;
  function toast(message) {
    var t = document.querySelector('.fx-toast');
    if (!t) {
      t = el('div', 'fx-toast');
      t.setAttribute('role', 'status');
      t.setAttribute('aria-live', 'polite');
      document.body.appendChild(t);
    }
    t.textContent = message;
    t.classList.add('fx-visible');
    window.clearTimeout(toastMinuterie);
    toastMinuterie = window.setTimeout(function () { t.classList.remove('fx-visible'); }, 2600);
  }
  function copierEmail() {
    if (!navigator.clipboard) { window.location.href = 'mailto:' + EMAIL; return; }
    navigator.clipboard.writeText(EMAIL).then(function () {
      toast('Adresse copiée\u00a0: ' + EMAIL);
    }, function (err) {
      console.warn('Copie de l\'adresse impossible :', err);
      window.location.href = 'mailto:' + EMAIL;
    });
  }

  /* ---------- 4. Palette de commandes ---------- */
  function palette() {
    var commandes = [], vus = {};
    function ajouter(groupe, libelle, action) {
      var cle = groupe + '|' + libelle;
      if (vus[cle]) return;
      vus[cle] = true;
      commandes.push({ groupe: groupe, libelle: libelle, action: action });
    }
    document.querySelectorAll('.topbar-nav a[href]').forEach(function (a) {
      var href = a.getAttribute('href');
      ajouter(href.charAt(0) === '#' ? 'Aller à' : 'Ouvrir', a.textContent.trim(), function () { window.location.href = href; });
    });
    ajouter('Ouvrir', 'Accueil', function () { window.location.href = 'index.html'; });
    ajouter('Ouvrir', 'Tableau de synthèse E5', function () { window.location.href = 'e5.html'; });
    ajouter('Ouvrir', 'Dossier Mini-SI Albatros', function () { window.location.href = 'mini-si-albatros.html'; });
    ajouter('Ouvrir', 'Projet E6 MicroTech (FortiGate)', function () { window.location.href = 'e6-microtech.html'; });
    ajouter('Ouvrir', 'Analyse cyberattaque Sony Pictures', function () { window.location.href = 'analyse-sony-pictures.html'; });
    ajouter('Ouvrir', 'Domaine Windows avec GLPI et LDAP', function () { window.location.href = 'domaine-windows-glpi.html'; });
    ajouter('Ouvrir', 'Routeur pfSense entre deux sous-réseaux', function () { window.location.href = 'pfsense-sous-reseaux.html'; });
    ajouter('Ouvrir', 'Superviseur JER', function () { window.location.href = 'superviseur-jer.html'; });
    ajouter('Ouvrir', 'Parsec Multiview (supplanté)', function () { window.location.href = 'parsec-multiview.html'; });
    ajouter('Action', 'Télécharger le tableau E5 (Excel)', function () { window.location.href = 'assets/docs/tableau-synthese-e5-leni-cabaret.xlsx'; });
    ajouter('Action', 'Copier mon adresse e-mail', copierEmail);
    ajouter('Action', 'Voir mon GitHub', function () { window.open('https://github.com/LeniCabaret', '_blank', 'noopener'); });
    if (window.PortfolioThemes && window.PortfolioThemes.liste) {
      window.PortfolioThemes.liste.forEach(function (th) {
        ajouter('Thème', th.nom, function () { window.PortfolioThemes.appliquer(th.id); toast('Thème «\u00a0' + th.nom + '\u00a0»'); });
      });
    }

    var dlg = el('dialog', 'fx-palette');
    dlg.setAttribute('aria-label', 'Palette de commandes');
    var champ = el('input', 'fx-palette-champ');
    champ.type = 'search';
    champ.placeholder = 'Rechercher une section, une page, un thème…';
    champ.setAttribute('role', 'combobox');
    champ.setAttribute('aria-expanded', 'true');
    champ.setAttribute('aria-autocomplete', 'list');
    champ.setAttribute('aria-label', 'Rechercher une commande');
    champ.setAttribute('aria-controls', 'fx-palette-liste');
    champ.setAttribute('autocomplete', 'off');
    var liste = el('ul', 'fx-palette-liste');
    liste.id = 'fx-palette-liste';
    // Hors tabulation : le focus reste dans le champ, les flèches choisissent (aria-activedescendant). Sans -1, Chrome
    // rend focalisable au clavier toute zone qui défile.
    liste.tabIndex = -1;
    liste.setAttribute('role', 'listbox');
    liste.setAttribute('aria-label', 'Commandes');
    dlg.appendChild(champ);
    dlg.appendChild(liste);
    // Toujours présent, vide : un lecteur d'écran n'annonce que les changements d'un statut déjà dans la page
    var vide = el('p', 'fx-palette-vide');
    vide.setAttribute('role', 'status');
    dlg.appendChild(vide);
    dlg.appendChild(el('p', 'fx-palette-aide', '↑ ↓ pour choisir · Entrée pour valider · Échap pour fermer'));
    document.body.appendChild(dlg);

    var filtrees = [], actif = 0, retourFocus = null;
    function normaliser(s) { return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }
    function majActif(defiler) {
      var items = liste.querySelectorAll('.fx-palette-item');
      if (!items.length) {
        champ.removeAttribute('aria-activedescendant');
        return;
      }
      items.forEach(function (li, i) {
        var estActif = i === actif;
        li.classList.toggle('fx-actif', estActif);
        li.setAttribute('aria-selected', estActif ? 'true' : 'false');
      });
      var courant = items[actif];
      if (courant) {
        champ.setAttribute('aria-activedescendant', courant.id);
        if (defiler !== false) courant.scrollIntoView({ block: 'nearest' });
      }
    }
    function rendre() {
      var q = normaliser(champ.value.trim());
      filtrees = commandes.filter(function (c) { return !q || normaliser(c.groupe + ' ' + c.libelle).indexOf(q) !== -1; });
      actif = Math.min(actif, Math.max(0, filtrees.length - 1));
      liste.textContent = '';
      liste.hidden = !filtrees.length;
      champ.setAttribute('aria-expanded', filtrees.length ? 'true' : 'false');
      vide.textContent = filtrees.length ? '' : 'Aucun résultat';
      if (!filtrees.length) {
        champ.removeAttribute('aria-activedescendant');
        return;
      }
      filtrees.forEach(function (c, i) {
        var li = el('li', 'fx-palette-item' + (i === actif ? ' fx-actif' : ''));
        li.id = 'fx-palette-opt-' + i;
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', i === actif ? 'true' : 'false');
        li.appendChild(el('span', 'fx-palette-groupe', c.groupe));
        li.appendChild(el('span', '', c.libelle));
        li.addEventListener('click', function () { executer(i); });
        li.addEventListener('mousemove', function () { if (actif !== i) { actif = i; majActif(false); } });
        liste.appendChild(li);
      });
      majActif(true);
    }
    function executer(i) {
      var c = filtrees[i];
      if (!c) return;
      dlg.close();
      try { c.action(); } catch (err) { console.error('Commande « ' + c.libelle + ' » en échec :', err); }
    }
    function ouvrir() {
      if (dlg.open) return;
      retourFocus = document.activeElement;
      champ.value = '';
      actif = 0;
      rendre();
      dlg.showModal();
      champ.focus();
    }
    champ.addEventListener('input', function () { actif = 0; rendre(); });
    champ.addEventListener('keydown', function (e) {
      var n = Math.max(1, filtrees.length);
      if (e.key === 'ArrowDown') { e.preventDefault(); actif = (actif + 1) % n; majActif(true); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); actif = (actif - 1 + n) % n; majActif(true); }
      else if (e.key === 'Enter') { e.preventDefault(); executer(actif); }
      // Sans cela, le premier Échap ne fait qu'effacer le champ de recherche
      else if (e.key === 'Escape') { e.preventDefault(); dlg.close(); }
    });
    // Cliquer dans une marge ou sur l'aide ne doit pas retirer le focus du champ : flèches et Entrée n'y feraient plus rien
    dlg.addEventListener('mousedown', function (e) { if (e.target !== champ) e.preventDefault(); });
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener('close', function () { if (retourFocus && retourFocus.focus) retourFocus.focus(); });

    document.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); ouvrir(); }
    });

    var nav = document.querySelector('.topbar-nav');
    if (nav) {
      // Le bouton est déjà dans le HTML (place réservée, invisible) : la barre ne saute plus quand il s'active
      var bouton = nav.querySelector('.fx-palette-bouton');
      if (!bouton) {
        bouton = el('button', 'fx-palette-bouton');
        bouton.type = 'button';
        bouton.title = 'Ouvrir la palette de commandes (Ctrl+K)';
        bouton.innerHTML = '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><span>Rechercher</span> <kbd>Ctrl K</kbd>';
        nav.appendChild(bouton);
      }
      bouton.addEventListener('click', ouvrir);
      bouton.removeAttribute('data-attente');
    }
  }

  /* ---------- Liens e-mail : le lien ouvre la messagerie, l'adresse est aussi copiée ---------- */
  function emails() {
    document.querySelectorAll('a[href^="mailto:"]').forEach(function (a) {
      a.addEventListener('click', function () {
        // Sans logiciel de messagerie, le visiteur garde ainsi l'adresse dans son presse-papiers
        if (!navigator.clipboard) return;
        navigator.clipboard.writeText(EMAIL).then(function () {
          toast('Adresse copiée\u00a0: ' + EMAIL);
        }, function (err) {
          console.warn('Copie de l’adresse impossible :', err);
        });
      });
    });
  }

  function init() {
    try { demarrage(); } catch (e) { console.error('Séquence de démarrage :', e); }
    try { progression(); } catch (e) { console.error('Barre de progression :', e); }
    try { decryptage(); } catch (e) { console.error('Titres décryptés :', e); }
    try { palette(); } catch (e) { console.error('Palette de commandes :', e); }
    try { emails(); } catch (e) { console.error('Liens e-mail :', e); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
