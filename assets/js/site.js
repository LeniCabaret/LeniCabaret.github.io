/**
 * Portfolio Léni Cabaret · Dashboard de supervision
 * Scripts d'interaction, animations, calculs dynamiques et visionneuse
 */

(() => {
  'use strict';

  // 1. Détection JS et préférences d'accessibilité
  document.documentElement.classList.add('js');
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // 2. Calcul dynamique de l'âge et des années de bénévolat
  // RÈGLE ABSOLUE : l'âge est calculé depuis le 20/07/1998, jamais écrit en dur.
  function computeAge(birthDate) {
    const today = new Date();
    let age = today.getFullYear() - birthDate.getFullYear();
    const m = today.getMonth() - birthDate.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
      age--;
    }
    return age;
  }

  function computeYearsSince(startYear) {
    const today = new Date();
    return Math.max(0, today.getFullYear() - startYear);
  }

  const birthDate = new Date(1998, 6, 20); // 20 juillet 1998 (mois indexé à 0)
  const currentAge = computeAge(birthDate);
  const benevolatYears = computeYearsSince(2016);

  // Effets coupés (texte final d'emblée) si prefers-reduced-motion ou si la case « Animations » (themes.js) est décochée ;
  // décocher la case pendant un effet l'arrête aussitôt (compteurs, titre de l'accueil, inclinaison, onde, balayage, carte de chaleur).
  function animationsCoupees() {
    return prefersReducedMotion ||
      !!(window.PortfolioThemes && typeof window.PortfolioThemes.animationsActives === 'function' && !window.PortfolioThemes.animationsActives());
  }

  // 4. Animation des compteurs numériques (montée progressive)
  function animateValue(element, start, end, duration) {
    if (animationsCoupees() || duration <= 0) {
      element.textContent = String(end);
      return;
    }
    const startTime = performance.now();
    function update(now) {
      if (animationsCoupees()) { // case décochée pendant la montée
        element.textContent = String(end);
        return;
      }
      const progress = Math.min((now - startTime) / duration, 1);
      const easeOutQuad = 1 - (1 - progress) * (1 - progress);
      const current = Math.floor(start + (end - start) * easeOutQuad);
      element.textContent = String(current);
      if (progress < 1) {
        requestAnimationFrame(update);
      } else {
        element.textContent = String(end);
      }
    }
    requestAnimationFrame(update);
  }

  // 5. Initialisation des tuiles statistiques et compteurs
  const uptimeEl = document.querySelector('[data-stat-uptime]');
  const benevolatEl = document.querySelector('[data-stat-benevolat]');
  const e5El = document.querySelector('[data-stat-e5]');

  function initStatsTiles() {
    try {
      if (uptimeEl) {
        if (animationsCoupees()) {
          uptimeEl.textContent = String(currentAge);
        } else {
          uptimeEl.textContent = '0';
        }
      }
      if (benevolatEl) {
        if (animationsCoupees()) {
          benevolatEl.textContent = String(benevolatYears);
        } else {
          benevolatEl.textContent = '0';
        }
      }
      if (e5El) {
        const totalE5 = parseInt(e5El.getAttribute('data-count') || '22', 10);
        if (animationsCoupees()) {
          e5El.textContent = String(totalE5);
        } else {
          e5El.textContent = '0';
        }
      }
    } catch (err) {
      console.error('Erreur lors de l\'initialisation des tuiles statistiques :', err);
    }
  }
  initStatsTiles();

  // Valeurs finales des compteurs d'un coup (impression, case « Animations » décochée, navigateur sans IntersectionObserver)
  function afficherValeursFinales() {
    if (uptimeEl) uptimeEl.textContent = String(currentAge);
    if (benevolatEl) benevolatEl.textContent = String(benevolatYears);
    if (e5El) e5El.textContent = e5El.getAttribute('data-count') || '22';
  }
  // Case décochée : les compteurs encore à 0 (hors écran) prennent tout de suite leur valeur
  document.addEventListener('portfolio-animations', (e) => {
    if (!(e.detail && e.detail.autorisees)) afficherValeursFinales();
  });

  // 6. Titre « Léni Cabaret » : apparition lettre par lettre et curseur clignotant
  // Coupés (texte final d'emblée) par animationsCoupees() comme les compteurs ; décocher la case pendant l'effet l'arrête aussitôt.

  function initHeroTitleTypewriter() {
    try {
      const heroTitle = document.getElementById('hero-title');
      if (!heroTitle) return;
      const subtitle = document.querySelector('.hero-identity .subtitle');
      if (animationsCoupees()) return;

      const rawText = heroTitle.textContent.trim();
      if (!rawText) return;

      // Lecteurs d'écran : le titre complet dans un texte masqué à l'écran, les lettres animées en aria-hidden
      // (un aria-label sur un h1 n'est pas lu partout en lecture mot à mot, et les lettres seraient épelées)
      heroTitle.textContent = '';
      const texteAccessible = document.createElement('span');
      texteAccessible.className = 'sr-only';
      texteAccessible.textContent = rawText;
      const lettresVisibles = document.createElement('span');
      lettresVisibles.setAttribute('aria-hidden', 'true');
      // Non sélectionnables : un copier-coller du titre donne le nom une seule fois (celui du texte masqué)
      lettresVisibles.style.userSelect = 'none';
      heroTitle.append(texteAccessible, lettresVisibles);
      const minuteries = [];
      let cursor = null;

      const letters = Array.from(rawText);
      letters.forEach((ch, idx) => {
        const span = document.createElement('span');
        span.textContent = ch;
        span.style.opacity = '0';
        span.style.display = 'inline-block';
        span.style.transform = 'translateY(4px)';
        span.style.transition = 'opacity 0.25s ease, transform 0.25s ease';
        lettresVisibles.appendChild(span);

        minuteries.push(setTimeout(() => {
          span.style.opacity = '1';
          span.style.transform = 'none';
        }, idx * 45));
      });

      // Curseur de terminal qui clignote pendant 3 s après le sous-titre
      if (subtitle) {
        cursor = document.createElement('span');
        cursor.className = 'terminal-cursor';
        cursor.setAttribute('aria-hidden', 'true');
        cursor.textContent = ' █';
        cursor.style.display = 'inline-block';
        cursor.style.color = 'var(--accent)';
        cursor.style.animation = 'terminal-blink 0.6s infinite';
        subtitle.appendChild(cursor);

        minuteries.push(setTimeout(() => {
          // Le clignotement s'arrête (curseur allumé) avant le fondu : une animation en cours l'emporterait sur l'opacité posée ici
          cursor.style.animation = 'none';
          void cursor.offsetWidth; // applique l'arrêt avant de lancer le fondu
          cursor.style.transition = 'opacity 0.5s ease';
          cursor.style.opacity = '0';
          minuteries.push(setTimeout(() => {
            if (cursor.parentNode) cursor.parentNode.removeChild(cursor);
          }, 500));
        }, 3000));
      }

      // Case « Animations » décochée pendant l'effet : texte final tout de suite, curseur retiré
      function terminer(e) {
        if (e.detail && e.detail.autorisees) return;
        document.removeEventListener('portfolio-animations', terminer);
        minuteries.forEach(clearTimeout);
        heroTitle.textContent = rawText;
        if (cursor && cursor.parentNode) cursor.parentNode.removeChild(cursor);
      }
      document.addEventListener('portfolio-animations', terminer);
      minuteries.push(setTimeout(() => document.removeEventListener('portfolio-animations', terminer), 3600));
    } catch (err) {
      console.error('Erreur lors de l\'animation du titre hero :', err);
    }
  }
  initHeroTitleTypewriter();

  // 7. Inclinaison 3D (max 4°) des tuiles de chiffres clés suivant la souris
  // (la lueur sous la souris et l'inclinaison des panneaux ont été retirées du CSS : seules les tuiles .stat-tile s'inclinent)
  function initCardTilt() {
    try {
      if (prefersReducedMotion) return;

      const elements = document.querySelectorAll('.stat-tile');
      elements.forEach(el => {
        let rafTilt = null;
        let lastEvent = null;
        el.addEventListener('mousemove', (e) => {
          if (animationsCoupees()) return;
          lastEvent = e;
          if (rafTilt !== null) return;
          rafTilt = requestAnimationFrame(() => {
            rafTilt = null;
            if (!lastEvent || animationsCoupees()) return;
            const rect = el.getBoundingClientRect();
            const x = lastEvent.clientX - rect.left;
            const y = lastEvent.clientY - rect.top;
            const cx = rect.width / 2;
            const cy = rect.height / 2;
            const dx = (x - cx) / cx;
            const dy = (y - cy) / cy;
            const rx = (-dy * 4).toFixed(2);
            const ry = (dx * 4).toFixed(2);
            el.style.setProperty('--rx', `${rx}deg`);
            el.style.setProperty('--ry', `${ry}deg`);
          });
        }, { passive: true });

        el.addEventListener('mouseleave', () => {
          lastEvent = null;
          if (rafTilt !== null) { cancelAnimationFrame(rafTilt); rafTilt = null; }
          el.style.setProperty('--rx', '0deg');
          el.style.setProperty('--ry', '0deg');
        });
      });
    } catch (err) {
      console.error('Erreur lors de l\'initialisation de l\'inclinaison 3D :', err);
    }
  }
  initCardTilt();

  // 7 bis. Contour lumineux (spotlight) qui suit le curseur : toutes les cartes/tuiles à moins de PORTEE px de la souris
  // reçoivent --mx/--my (position du curseur dans la carte) et la classe is-spot ; la bordure s'éclaire autour du curseur.
  // La position est lissée (rattrapage progressif) pour un mouvement fluide. Coupé au défilement (zéro repaint pendant le scroll),
  // en prefers-reduced-motion, si la case Animations est décochée et en contraste élevé.
  function initCardBorderSpotlight() {
    try {
      if (prefersReducedMotion) return;
      if (window.matchMedia && window.matchMedia('(hover: none)').matches) return;
      const SELECTOR = '.stat-tile, .veille-card, .capture-card, .panel';
      const PORTEE = 220;
      let cartes = null;
      let allumees = new Set();
      let rafSpot = null;
      const cible = { x: 0, y: 0 };
      const courant = { x: 0, y: 0, init: false };

      function clearSpot() {
        allumees.forEach((c) => c.classList.remove('is-spot'));
        allumees.clear();
        courant.init = false;
      }

      function tick() {
        rafSpot = null;
        if (animationsCoupees() || document.documentElement.dataset.theme === 'contraste-eleve') {
          clearSpot();
          return;
        }
        if (!cartes) cartes = Array.from(document.querySelectorAll(SELECTOR));
        if (!courant.init) { courant.x = cible.x; courant.y = cible.y; courant.init = true; }
        courant.x += (cible.x - courant.x) * 0.35;
        courant.y += (cible.y - courant.y) * 0.35;
        const vh = window.innerHeight;
        const proches = new Set();
        for (let i = 0; i < cartes.length; i++) {
          const c = cartes[i];
          const r = c.getBoundingClientRect();
          if (r.bottom < -PORTEE || r.top > vh + PORTEE) continue;
          const dx = Math.max(r.left - courant.x, 0, courant.x - r.right);
          const dy = Math.max(r.top - courant.y, 0, courant.y - r.bottom);
          if (Math.hypot(dx, dy) > PORTEE) continue;
          c.style.setProperty('--mx', `${(courant.x - r.left).toFixed(1)}px`);
          c.style.setProperty('--my', `${(courant.y - r.top).toFixed(1)}px`);
          if (!allumees.has(c)) c.classList.add('is-spot');
          proches.add(c);
        }
        allumees.forEach((c) => { if (!proches.has(c)) c.classList.remove('is-spot'); });
        allumees = proches;
        if (Math.abs(cible.x - courant.x) > 0.4 || Math.abs(cible.y - courant.y) > 0.4) {
          rafSpot = requestAnimationFrame(tick);
        }
      }

      window.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'mouse' || animationsCoupees()) return;
        cible.x = e.clientX;
        cible.y = e.clientY;
        if (rafSpot === null) rafSpot = requestAnimationFrame(tick);
      }, { passive: true });

      document.addEventListener('mouseleave', () => {
        if (rafSpot !== null) { cancelAnimationFrame(rafSpot); rafSpot = null; }
        clearSpot();
      });
      window.addEventListener('scroll', () => {
        if (rafSpot !== null) { cancelAnimationFrame(rafSpot); rafSpot = null; }
        clearSpot();
      }, { passive: true });
      document.addEventListener('portfolio-animations', (e) => {
        if (!(e.detail && e.detail.autorisees)) clearSpot();
      });
    } catch (err) {
      console.error('Erreur lors de l\'initialisation du contour réactif :', err);
    }
  }
  initCardBorderSpotlight();

  // 8. Liens de navigation : section active surlignée au défilement
  function initNavScrollHighlight() {
    try {
      const navLinks = Array.from(document.querySelectorAll('.topbar-nav .nav-btn'));
      const anchorLinks = navLinks.filter(a => {
        const href = a.getAttribute('href') || '';
        return href.startsWith('#') && href.length > 1;
      });
      if (anchorLinks.length === 0) return;

      const sections = anchorLinks.map(a => {
        const targetId = a.getAttribute('href').slice(1);
        return document.getElementById(targetId);
      }).filter(Boolean);

      if ('IntersectionObserver' in window && sections.length > 0) {
        const navObserver = new IntersectionObserver((entries) => {
          entries.forEach(entry => {
            if (entry.isIntersecting) {
              const id = entry.target.id;
              anchorLinks.forEach(link => {
                if (link.getAttribute('href') === `#${id}`) {
                  link.classList.add('active');
                } else {
                  link.classList.remove('active');
                }
              });
            }
          });
        }, {
          rootMargin: '-20% 0px -65% 0px',
          threshold: 0
        });

        sections.forEach(sec => navObserver.observe(sec));
      }
    } catch (err) {
      console.error('Erreur lors du surlignage de la navigation au défilement :', err);
    }
  }
  initNavScrollHighlight();

  // 9. Effet d'onde (ripple) au clic sur les boutons
  function initButtonRipple() {
    try {
      if (prefersReducedMotion) return;

      document.addEventListener('click', (e) => {
        const btn = e.target.closest('.btn, .nav-btn, .theme-fab, .back-to-top');
        if (!btn || animationsCoupees()) return;

        const rect = btn.getBoundingClientRect();
        const ripple = document.createElement('span');
        ripple.className = 'btn-ripple';
        const diameter = Math.max(rect.width, rect.height) * 2;
        const radius = diameter / 2;

        ripple.style.width = ripple.style.height = `${diameter}px`;
        ripple.style.left = `${e.clientX - rect.left - radius}px`;
        ripple.style.top = `${e.clientY - rect.top - radius}px`;

        const existing = btn.querySelector('.btn-ripple');
        if (existing) existing.remove();

        btn.appendChild(ripple);
        setTimeout(() => {
          if (ripple.parentNode) ripple.parentNode.removeChild(ripple);
        }, 600);
      });
    } catch (err) {
      console.error('Erreur lors de l\'effet ripple sur les boutons :', err);
    }
  }
  initButtonRipple();

  // 10. Ligne de balayage radar sur carte de chaleur E5 et Gantt
  function initRadarSweeps() {
    try {
      if (animationsCoupees()) return;
      const targets = document.querySelectorAll('.heatmap-grid, .gantt-board');
      targets.forEach(target => {
        if (!target.querySelector('.radar-scan-line')) {
          const line = document.createElement('div');
          line.className = 'radar-scan-line';
          line.setAttribute('aria-hidden', 'true');
          target.appendChild(line);
        }
        // La ligne descend par transform (pas de recalcul de mise en page) : hauteur à parcourir
        target.style.setProperty('--radar-h', target.offsetHeight + 'px');
      });
    } catch (err) {
      console.error('Erreur lors de l\'initialisation du balayage radar :', err);
    }
  }
  initRadarSweeps();
  const minuteriesCascade = []; // cascade de la carte de chaleur (section 12)
  // Case « Animations » : lignes de balayage retirées quand on la décoche, remises quand on la recoche
  document.addEventListener('portfolio-animations', (e) => {
    if (e.detail && e.detail.autorisees) { initRadarSweeps(); return; }
    document.querySelectorAll('.radar-scan-line').forEach(l => l.remove());
    // Tuile inclinée sous la souris : remise à plat tout de suite
    document.querySelectorAll('.stat-tile').forEach(t => { t.style.setProperty('--rx', '0deg'); t.style.setProperty('--ry', '0deg'); });
    // Cascade de la carte de chaleur en cours : cellules affichées d'un coup
    minuteriesCascade.forEach(cancelAnimationFrame);
    minuteriesCascade.length = 0;
    document.querySelectorAll('.heatmap-cell.active').forEach(c => { c.style.opacity = '1'; c.style.transform = 'none'; });
  });

  // 11. Bouton « Retour en haut » flottant (apparaît après 600 px de défilement)
  function initBackToTop() {
    try {
      const btn = document.getElementById('back-to-top');
      if (!btn) return;

      let visible = false;
      let hideTimer = null;
      let rafCheck = null;

      function applyScroll() {
        rafCheck = null;
        const y = window.scrollY || window.pageYOffset || 0;
        const shouldShow = y > 600;
        if (shouldShow === visible) return;
        visible = shouldShow;
        if (hideTimer !== null) { clearTimeout(hideTimer); hideTimer = null; }
        if (visible) {
          btn.hidden = false;
          btn.classList.add('is-visible');
        } else {
          btn.classList.remove('is-visible');
          hideTimer = setTimeout(() => {
            hideTimer = null;
            if (!visible) btn.hidden = true;
          }, 200);
        }
      }

      function checkScroll() {
        if (rafCheck === null) {
          rafCheck = requestAnimationFrame(applyScroll);
        }
      }

      window.addEventListener('scroll', checkScroll, { passive: true });
      applyScroll();

      btn.addEventListener('click', () => {
        window.scrollTo({
          top: 0,
          behavior: animationsCoupees() ? 'auto' : 'smooth'
        });
        // Le bouton disparaît en haut de page : le focus part au début du contenu au lieu de retomber sur body
        const debut = document.querySelector('main[tabindex="-1"]');
        if (debut) debut.focus({ preventScroll: true });
      });
    } catch (err) {
      console.error('Erreur lors de l\'initialisation du bouton retour en haut :', err);
    }
  }
  initBackToTop();

  // 12. IntersectionObserver : Apparition au défilement et animations
  function triggerElementAnimations(target) {
    // Déclenchement spécifique sur la tuile Uptime
    if (target.contains(uptimeEl) && uptimeEl && uptimeEl.textContent === '0') {
      animateValue(uptimeEl, 0, currentAge, 900);
    }
    // Déclenchement sur le Bénévolat
    if (target.contains(benevolatEl) && benevolatEl && benevolatEl.textContent === '0') {
      animateValue(benevolatEl, 0, benevolatYears, 800);
    }
    // Déclenchement sur le total E5
    if (target.contains(e5El) && e5El && e5El.textContent === '0') {
      const total = parseInt(e5El.getAttribute('data-count') || '22', 10);
      animateValue(e5El, 0, total, 800);
    }

    // Déclenchement des barres d'histogramme
    const bars = target.querySelectorAll('.hist-bar');
    bars.forEach(bar => bar.classList.add('grown'));

    // Déclenchement des barres de Gantt
    const ganttBars = target.querySelectorAll('.gantt-bar');
    ganttBars.forEach(gb => gb.classList.add('grown'));

    // Déclenchement en cascade des cellules de la carte de chaleur E5 (regroupé sur rAF pour éviter 50+ timers)
    const heatmapCells = target.querySelectorAll('.heatmap-cell.active');
    if (heatmapCells.length > 0 && !animationsCoupees()) {
      const cells = Array.from(heatmapCells);
      cells.forEach((cell) => {
        cell.style.opacity = '0';
        cell.style.transform = 'scale(0.6)';
      });
      const startTime = performance.now();
      let revealed = 0;
      function stepCascade(now) {
        if (animationsCoupees()) {
          cells.forEach((c) => { c.style.opacity = '1'; c.style.transform = 'none'; });
          return;
        }
        const elapsed = now - startTime;
        const targetCount = Math.min(cells.length, Math.floor(elapsed / 18) + 1);
        while (revealed < targetCount) {
          cells[revealed].style.opacity = '1';
          cells[revealed].style.transform = 'none';
          revealed++;
        }
        if (revealed < cells.length) {
          minuteriesCascade.push(requestAnimationFrame(stepCascade));
        }
      }
      minuteriesCascade.push(requestAnimationFrame(stepCascade));
    }
  }

  // Impression : afficher directement les valeurs finales des compteurs
  window.addEventListener('beforeprint', afficherValeursFinales);

  if ('IntersectionObserver' in window) {
    try {
      // Déclenchement anticipé : rootMargin positif de 25% en bas pour anticiper le défilement
      const observer = new IntersectionObserver((entries, obs) => {
        entries.forEach(entry => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            triggerElementAnimations(entry.target);
            obs.unobserve(entry.target);
          }
        });
      }, {
        rootMargin: '0px 0px 25% 0px',
        threshold: 0
      });

      const windowHeight = window.innerHeight || (document.documentElement && document.documentElement.clientHeight) || 800;
      const initialThreshold = windowHeight * 1.25;

      document.querySelectorAll('.animate-on-scroll, .panel, .stat-tile').forEach(el => {
        const rect = el.getBoundingClientRect();
        // Si l'élément est déjà dans ou près de l'écran au chargement : visible tout de suite
        if (rect.top <= initialThreshold && rect.bottom >= 0) {
          el.classList.add('is-visible');
          triggerElementAnimations(el);
        } else {
          // Masquage progressif uniquement pour les éléments hors écran
          el.classList.add('animate-on-scroll');
          observer.observe(el);
        }
      });
    } catch (err) {
      console.error('Erreur lors de la configuration de l\'IntersectionObserver :', err);
      // Repli en cas d'erreur : afficher tous les éléments
      document.querySelectorAll('.animate-on-scroll, .panel, .stat-tile').forEach(el => {
        el.classList.add('is-visible');
        triggerElementAnimations(el);
      });
    }
  } else {
    // Repli pour navigateurs anciens ou sans IntersectionObserver
    afficherValeursFinales();
    document.querySelectorAll('.hist-bar, .gantt-bar').forEach(el => el.classList.add('grown'));
  }

  // 13. Visionneuse <dialog> accessible pour les captures d'écran
  const dialog = document.getElementById('image-viewer');
  const viewerImg = document.getElementById('viewer-img');
  const viewerCaption = document.getElementById('viewer-caption');
  const viewerCounter = document.getElementById('viewer-counter');
  const closeBtn = document.querySelector('[data-viewer-close]');
  const prevBtn = document.querySelector('[data-viewer-prev]');
  const nextBtn = document.querySelector('[data-viewer-next]');

  // Un même visuel peut avoir plusieurs déclencheurs (vignette et lien) : une entrée par image.
  const allTriggers = Array.from(document.querySelectorAll('[data-gallery-src]'));
  const galleryTriggers = allTriggers.filter((t, i) =>
    allTriggers.findIndex((u) => u.getAttribute('data-gallery-src') === t.getAttribute('data-gallery-src')) === i);
  let activeIndex = -1;
  let lastActiveElement = null;

  function showImage(index) {
    if (!dialog || galleryTriggers.length === 0) return;
    try {
      if (index < 0) index = galleryTriggers.length - 1;
      if (index >= galleryTriggers.length) index = 0;
      activeIndex = index;

      const trigger = galleryTriggers[activeIndex];
      const src = trigger.getAttribute('data-gallery-src');
      const alt = trigger.getAttribute('data-gallery-alt') || '';
      const caption = trigger.getAttribute('data-gallery-caption') || alt;

      if (viewerImg) {
        viewerImg.src = src;
        viewerImg.alt = alt;
      }
      if (viewerCaption) {
        viewerCaption.textContent = caption;
      }
      if (viewerCounter) {
        viewerCounter.textContent = `${activeIndex + 1} / ${galleryTriggers.length}`;
      }
    } catch (err) {
      console.error('Erreur lors de l\'affichage de l\'image dans la visionneuse :', err);
    }
  }

  if (dialog && galleryTriggers.length > 0) {
    // Annonce les changements d'image aux lecteurs d'écran
    if (viewerCaption) {
      viewerCaption.setAttribute('aria-live', 'polite');
      viewerCaption.setAttribute('aria-atomic', 'true');
    }
    if (viewerCounter) {
      viewerCounter.setAttribute('aria-live', 'polite');
      viewerCounter.setAttribute('aria-atomic', 'true');
    }
    if (galleryTriggers.length <= 1) {
      if (prevBtn) prevBtn.hidden = true;
      if (nextBtn) nextBtn.hidden = true;
    }

    allTriggers.forEach((trigger) => {
      trigger.addEventListener('click', (e) => {
        e.preventDefault();
        lastActiveElement = trigger;
        const src = trigger.getAttribute('data-gallery-src');
        showImage(galleryTriggers.findIndex((t) => t.getAttribute('data-gallery-src') === src));
        dialog.showModal();
      });
    });

    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        dialog.close();
      });
    }

    if (prevBtn) {
      prevBtn.addEventListener('click', () => {
        showImage(activeIndex - 1);
      });
    }

    if (nextBtn) {
      nextBtn.addEventListener('click', () => {
        showImage(activeIndex + 1);
      });
    }

    // Gestion au clavier (Échap ferme nativement ; flèches gauche/droite uniquement quand ouvert)
    window.addEventListener('keydown', (e) => {
      if (!dialog.open) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        showImage(activeIndex - 1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        showImage(activeIndex + 1);
      }
    });

    dialog.addEventListener('close', () => {
      if (lastActiveElement && typeof lastActiveElement.focus === 'function') {
        lastActiveElement.focus();
      }
    });

    // Clic sur le fond pour fermer
    dialog.addEventListener('click', (e) => {
      const rect = dialog.getBoundingClientRect();
      const isInDialog = (
        rect.top <= e.clientY && e.clientY <= rect.top + rect.height &&
        rect.left <= e.clientX && e.clientX <= rect.left + rect.width
      );
      if (!isInDialog) {
        dialog.close();
      }
    });
  }

  // 14. Formulaire de contact (Envoi via Web3Forms en JSON)
  // RÈGLE : Aucun vocabulaire de ticket.
  const contactForm = document.querySelector('form[data-form]');
  if (contactForm) {
    // Validation JS en français avec erreurs liées aux champs (repli HTML5 natif si JS est coupé)
    contactForm.noValidate = true;
    const emailEl = contactForm.querySelector('#c-email');
    const messageEl = contactForm.querySelector('#c-message');
    const emailErrEl = contactForm.querySelector('#c-email-erreur');
    const messageErrEl = contactForm.querySelector('#c-message-erreur');

    function majErreurChamp(champ, errEl, baseDesc, message) {
      if (!champ || !errEl) return;
      if (message) {
        champ.setAttribute('aria-invalid', 'true');
        errEl.textContent = message;
        errEl.hidden = false;
        champ.setAttribute('aria-describedby', baseDesc ? `${baseDesc} ${errEl.id}` : errEl.id);
      } else {
        champ.removeAttribute('aria-invalid');
        errEl.textContent = '';
        errEl.hidden = true;
        if (baseDesc) champ.setAttribute('aria-describedby', baseDesc);
        else champ.removeAttribute('aria-describedby');
      }
    }

    // Résumé de validation effacé quand plus aucun champ n'est signalé (les messages d'envoi, eux, restent)
    const RESUME_VALIDATION = 'Vérifiez les champs indiqués ci-dessus avant d\'envoyer.';
    function majResume() {
      const statusEl = contactForm.querySelector('[data-form-status]');
      if (!statusEl || statusEl.textContent !== RESUME_VALIDATION || contactForm.querySelector('[aria-invalid="true"]')) return;
      statusEl.textContent = '';
      statusEl.className = 'form-status';
    }

    if (emailEl) {
      emailEl.addEventListener('input', () => { majErreurChamp(emailEl, emailErrEl, '', ''); majResume(); });
    }
    if (messageEl) {
      messageEl.addEventListener('input', () => { majErreurChamp(messageEl, messageErrEl, 'c-message-aide', ''); majResume(); });
    }

    contactForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const statusEl = contactForm.querySelector('[data-form-status]');
      const submitBtn = contactForm.querySelector('button[type="submit"]');

      if (!statusEl || !submitBtn) return;

      // Contrôle accessible des champs avant envoi (WCAG 3.3.1 / 3.3.3)
      let premierInvalide = null;
      if (emailEl) {
        const valEmail = emailEl.value.trim();
        let errEmail = '';
        if (!valEmail) {
          errEmail = 'Veuillez renseigner votre adresse e-mail (exemple : nom@domaine.fr).';
        } else if (emailEl.validity && emailEl.validity.typeMismatch) {
          errEmail = 'Le format de l\'adresse e-mail n\'est pas valide (exemple : nom@domaine.fr).';
        }
        majErreurChamp(emailEl, emailErrEl, '', errEmail);
        if (errEmail && !premierInvalide) premierInvalide = emailEl;
      }
      if (messageEl) {
        const valMsg = messageEl.value.trim();
        let errMsg = '';
        if (!valMsg) {
          errMsg = 'Veuillez écrire votre message (10 caractères minimum).';
        } else if (valMsg.length < 10) {
          errMsg = 'Votre message est trop court : saisissez au moins 10 caractères.';
        }
        majErreurChamp(messageEl, messageErrEl, 'c-message-aide', errMsg);
        if (errMsg && !premierInvalide) premierInvalide = messageEl;
      }
      if (premierInvalide) {
        statusEl.textContent = RESUME_VALIDATION;
        statusEl.className = 'form-status error';
        premierInvalide.focus();
        return;
      }

      submitBtn.disabled = true;
      statusEl.textContent = 'Envoi…';
      statusEl.className = 'form-status';

      try {
        const formData = new FormData(contactForm);
        const res = await fetch(contactForm.action, {
          method: 'POST',
          headers: {
            'Accept': 'application/json'
          },
          body: formData
        });

        const data = await res.json();
        if (res.ok && data.success) {
          statusEl.textContent = 'Merci, votre message est bien parti.';
          statusEl.className = 'form-status success';
          contactForm.reset();
          majErreurChamp(emailEl, emailErrEl, '', '');
          majErreurChamp(messageEl, messageErrEl, 'c-message-aide', '');
        } else {
          // Le message de l'API est en anglais : il reste dans la console, le visiteur lit un texte en français.
          statusEl.textContent = 'Le message n\'a pas pu être envoyé. Réessayez ou écrivez-moi directement par e-mail.';
          statusEl.className = 'form-status error';
          console.error('Erreur API Web3Forms :', data);
        }
      } catch (err) {
        statusEl.textContent = 'Erreur de connexion. Veuillez réessayer ou m\'écrire directement par e-mail.';
        statusEl.className = 'form-status error';
        console.error('Erreur réseau lors de la transmission du message :', err);
      } finally {
        submitBtn.disabled = false;
      }
    });
  }
})();
