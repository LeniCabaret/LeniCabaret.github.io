#!/usr/bin/env python3
"""Ajoute une couche de texte invisible et balisée (PDF structuré) au PDF d'oral
sans modifier un seul pixel du rendu visuel, puis prouve l'identité pixel par pixel.

Usage (depuis la racine du dépôt) :
  py tools/baliser_pdf_oral.py <pdf_source_non_balise.pdf> <pdf_sortie.pdf>

À relancer après chaque nouvel export image du diaporama d'oral (en mettant à jour
SLIDES si le texte ou l'ordre des diapositives a changé).
"""

import re
import sys
from pathlib import Path
import pymupdf

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')

FONT_FILE = r'C:\Windows\Fonts\tahoma.ttf'

# Contenu fidèle aux 14 diapositives de assets/docs/Oral-BTS-SIO-10min-Leni-Cabaret.pdf.
# Chaque entrée : (tag, texte_ou_alt, x, y, fontsize, max_w_opt, lang_opt)
# - Pour tag == 'Figure', texte_ou_alt est placé dans /Alt du StructElem (pas de texte redondant).
# - Les 'LI' consécutifs sont regroupés dans un conteneur /L.
# - Les coordonnées (x, y, max_w) correspondent aux zones visuelles des diapositives (720 x 405 pt).
SLIDES = [
    # 01 / 11
    {
        'titre': 'Diapositive 1 : Couverture — Épreuve E5',
        'blocs': [
            ('P', 'BTS SIO SISR · SYSTÈMES ET RÉSEAUX · SESSION 2027', 48, 52, 9, 410),
            ('H1', 'Épreuve E5 — Services informatiques & veille technologique', 48, 108, 18, 410),
            ('Figure', 'Portrait photographique de Léni Cabaret.', 48, 190, 8, 90),
            ('P', 'Léni Cabaret — AFTEC Rennes · alternance chez Loste Tradi-France', 145, 222, 11, 315),
            ('H2', 'Plan', 480, 118, 11, 215),
            ('LI', '01 — Parcours & entreprise', 480, 148, 10, 215),
            ('LI', '02 — Réalisations E5', 480, 188, 10, 215),
            ('LI', '03 — Veille technologique', 480, 228, 10, 215),
            ('LI', '04 — Projet professionnel', 480, 268, 10, 215),
            ('H2', 'Repères clés', 48, 305, 9, 200),
            ('LI', '22 : réalisations documentées', 48, 334, 10, 200),
            ('LI', '10 ans : de bénévolat numérique', 260, 334, 10, 185),
            ('LI', 'C1 : niveau d\'anglais', 455, 334, 10, 230),
            ('P', 'ORAL · 10 MINUTES — Diapositive 01 / 11', 48, 384, 8, 640),
        ],
    },
    # 02 / 11
    {
        'titre': 'Diapositive 2 : Parcours personnel (2016 → 2027)',
        'blocs': [
            ('P', 'PARCOURS · PARCOURS PERSONNEL · 2016 → 2027', 48, 32, 9, 640),
            ('H1', 'Du terrain humain à l\'infrastructure', 48, 72, 18, 640),
            ('P', '10 ans de bénévolat · depuis 2016', 48, 145, 11, 205),
            ('P', 'Le fil rouge : le terrain et l\'humain.', 268, 145, 13, 420),
            ('P', 'Sang-froid, pédagogie : des réflexes que je retrouve aujourd\'hui en administration des systèmes.', 48, 206, 10, 640),
            ('H2', 'Chronologie du parcours', 48, 252, 9, 300),
            ('LI', 'Depuis 2016 — Bénévole à l\'EPN : Espace public numérique : animation de jeux en réseau', 48, 290, 9, 148),
            ('LI', '2018 → 2023 — Facteur · surveillant de nuit : Autonomie, sang-froid', 204, 290, 9, 148),
            ('LI', '2023 → 2024 — Fibre D3 · moniteur-éducateur : Pédagogie, accompagnement', 360, 290, 9, 148),
            ('LI', '2025 → 2027 — BTS SIO SISR en alternance : Systèmes & réseaux', 516, 290, 9, 175),
            ('P', 'LÉNI CABARET – ORAL BTS SIO SISR — Diapositive 02 / 11', 48, 384, 8, 640),
        ],
    },
    # 03 / 11
    {
        'titre': 'Diapositive 3 : Entreprise — Loste Tradi-France',
        'blocs': [
            ('P', 'ENTREPRISE · ENTREPRISE · LOSTE TRADI-FRANCE', 48, 32, 9, 640),
            ('H1', 'Du support utilisateur aux projets de sécurité', 48, 72, 18, 640),
            ('Figure', 'Photographie en noir et blanc du site Loste Tradi-France de Bédée.', 48, 118, 8, 135),
            ('P', 'Technicien support en alternance depuis septembre 2025 — Charcuterie industrielle à Bédée · fondée en 1866 · 1 700 collaborateurs', 195, 120, 10, 495),
            ('H2', '1re année : Automatiser et fiabiliser', 66, 194, 11, 305),
            ('LI', 'Déployer Office sur le parc (GPO, PowerShell)', 66, 224, 9, 305),
            ('LI', 'Rapprocher l\'inventaire GLPI du parc réel', 66, 244, 9, 305),
            ('LI', 'Suivre le renouvellement triennal des postes', 66, 264, 9, 305),
            ('H2', '2e année : Sécuriser et déployer', 388, 194, 11, 305),
            ('LI', 'Étudier la double authentification (Windows Hello)', 388, 224, 9, 305),
            ('LI', 'Configurer et déployer des terminaux mobiles (PDA)', 388, 244, 9, 305),
            ('LI', 'Préparer les postes et les comptes Active Directory', 388, 264, 9, 305),
            ('H2', 'Périmètre chiffré', 48, 314, 9, 300),
            ('LI', '10 + 5 : ateliers et sites de distribution dépannés à distance', 48, 340, 10, 310),
            ('LI', '≈ 2 000 : postes concernés par l\'étude de double authentification', 370, 340, 10, 320),
            ('P', 'LÉNI CABARET – ORAL BTS SIO SISR — Diapositive 03 / 11', 48, 384, 8, 640),
        ],
    },
    # 04 / 11
    {
        'titre': 'Diapositive 4 : Projet de formation — Mini-SI Albatros',
        'blocs': [
            ('P', 'FORMATION · PROJET DE FORMATION · MINI-SI ALBATROS', 48, 32, 9, 640),
            ('H1', 'Albatros : le système informatique d\'une PME', 48, 76, 18, 640),
            ('H2', 'Test de reprise · GLPI supprimé, restauré', 48, 144, 10, 295),
            ('P', '41 s — service GLPI rétabli · objectif (RTO) ≤ 30 min', 48, 215, 11, 295),
            ('LI', '14 s : 17 643 fichiers restaurés', 48, 318, 9, 120),
            ('LI', '≤ 24 h : perte de données maximale visée (RPO)', 175, 318, 9, 165),
            ('Figure', 'Schéma d\'architecture du Mini-SI Albatros sous VMware (domaine albatros.local) : SRV-LNX01 héberge 11 conteneurs (parc, supervision, journaux : GLPI, Zabbix 7, Grafana et Loki, Sauvegarde restic vers MinIO, Proxy Squid). Flux annuaire et agent Zabbix vers SRV-DC01 (Windows Server : annuaire, noms, stratégies), et flux proxy depuis WKS-01 (Windows 11, poste du domaine) vers SRV-LNX01.', 355, 82, 8, 335),
            ('P', 'VMware · Domaine albatros.local', 355, 92, 9, 300),
            ('P', 'SRV-LNX01 · 11 conteneurs : parc, supervision, journaux — GLPI, Zabbix 7, Grafana · Loki, Sauvegarde restic → MinIO, Proxy Squid', 368, 138, 8, 290),
            ('P', 'SRV-DC01 · Windows Server : annuaire, noms, stratégies (flux annuaire et agent Zabbix)', 368, 282, 8, 165),
            ('P', 'WKS-01 · Windows 11 : poste du domaine (flux proxy)', 545, 282, 8, 135),
            ('P', 'LÉNI CABARET – ORAL BTS SIO SISR — Diapositive 04 / 11', 48, 384, 8, 640),
        ],
    },
    # 05 / 11
    {
        'titre': 'Diapositive 5 : Projet d\'équipe E6 — MicroTech en mode projet',
        'blocs': [
            ('P', 'PROJET E6 · PROJET D\'ÉQUIPE E6 (EN COURS) · MICROTECH · 4 ÉTUDIANTS', 48, 30, 9, 640),
            ('H1', 'MicroTech en mode projet', 48, 62, 18, 285),
            ('P', '8 VLAN · Pare-feu FortiGate 100D · Tout bloqué par défaut', 340, 58, 9, 350),
            ('Figure', 'Diagramme de Gantt du projet MicroTech du 15-16/10 au 14-15/12 et à venir, avec 8 tâches, 5 jalons et un tableau Kanban en trois colonnes (À faire, En cours, Fait).', 48, 80, 8, 640),
            ('H2', 'Tâches et planning (avancement au 15/12)', 48, 92, 9, 640),
            ('LI', 'Conception et maquette réseau (CQ, LC, SN) : fait (15-16/10)', 48, 104, 8, 640),
            ('LI', 'Pare-feu : VLAN, DHCP, règles (LC, CQ, SN) : fait (15-16/10 ; 29-30/10 au 14-15/12)', 48, 116, 8, 640),
            ('LI', 'Commutateur : VLAN, SSH (ML, CQ, LC) : fait (15-16/10 ; 29-30/10 au 14-15/12)', 48, 128, 8, 640),
            ('LI', 'Wi-Fi : visiteurs et interne (SN, ML, CQ) : fait (29-30/10 au 26/11 ; 10/12 au 14-15/12)', 48, 140, 8, 640),
            ('LI', 'VPN SSL d\'administration (LC, CQ) : fait (10/12 au 14-15/12)', 48, 152, 8, 640),
            ('LI', 'Documentation technique et oral (Tous) : fait jusqu\'au 10/12, en cours (14-15/12)', 48, 164, 8, 640),
            ('LI', 'Serveurs : AD, DNS, GLPI (LC, SN, CQ) : prévu (à venir)', 48, 176, 8, 640),
            ('LI', 'Recette (tests), preuves, oral (Tous) : prévu (à venir)', 48, 188, 8, 640),
            ('H2', 'Jalons', 48, 206, 8, 65),
            ('P', '15-16/10 : Refus par défaut · 29-30/10 : Wi-Fi joignable · 26/11 : Wi-Fi visiteurs · 10/12 : VPN SSL en service · 14-15/12 : Switch restauré.', 120, 214, 8, 570),
            ('H2', 'À faire', 60, 250, 9, 200),
            ('LI', 'Tests sur place : Wi-Fi, postes (CQ)', 60, 272, 8, 200),
            ('LI', 'Test de restauration du pare-feu (CQ)', 60, 294, 8, 200),
            ('LI', 'Serveurs : AD, DNS, DHCP, GLPI (LC, SN)', 60, 316, 8, 200),
            ('H2', 'En cours', 274, 250, 9, 200),
            ('LI', 'Validation du réseau (15/12) (CQ)', 274, 272, 8, 200),
            ('LI', 'Documents de l\'oral (Tous)', 274, 294, 8, 200),
            ('H2', 'Fait', 484, 250, 9, 205),
            ('LI', 'Réseau simplifié à 8 VLAN (CQ)', 484, 272, 8, 205),
            ('LI', 'VPN SSL d\'administration (CQ, LC)', 484, 294, 8, 205),
            ('LI', 'Wi-Fi visiteurs et interne (CQ)', 484, 316, 8, 205),
            ('LI', 'Commutateur restauré (testé) (CQ)', 484, 338, 8, 205),
            ('P', 'Légende : Fait · En cours · Prévu · Jalon · Avancement au 15/12 — LC = moi · CQ, SN, ML = équipiers', 48, 366, 8, 640),
            ('P', 'LÉNI CABARET – ORAL BTS SIO SISR — Diapositive 05 / 11', 48, 384, 8, 640),
        ],
    },
    # 06 / 11
    {
        'titre': 'Diapositive 6 : Outillage & bénévolat — Superviseur JER & Parsec Multiview',
        'blocs': [
            ('P', 'BÉNÉVOLAT · OUTILLAGE & BÉNÉVOLAT · EPN', 48, 32, 9, 640),
            ('H1', 'Superviseur JER & Parsec Multiview', 48, 68, 18, 640),
            ('Figure', 'Capture d\'écran de l\'application Superviseur JER en mode essai montrant une mosaïque de 16 postes supervisés simultanément.', 48, 100, 8, 265),
            ('Figure', 'Photographie d\'une session de jeux en réseau dans un espace public numérique avec des participants installés devant des postes informatiques (visages floutés).', 325, 100, 8, 365),
            ('P', 'Superviseur JER · mode essai — Sessions de jeux en réseau · Espace public numérique', 48, 250, 9, 640),
            ('H2', 'Évolution de l\'outillage', 48, 274, 9, 300),
            ('LI', 'V1 · PowerShell — Parsec Multiview : 4 sessions Parsec dans une seule interface', 48, 298, 9, 640),
            ('LI', 'V2 · C# / .NET — Superviseur JER : tests automatisés · supervision des postes', 48, 344, 9, 640),
            ('P', 'LÉNI CABARET – ORAL BTS SIO SISR — Diapositive 06 / 11', 48, 384, 8, 640),
        ],
    },
    # 07 / 11 — Chaque titre H2 précède sa figure et sa description pour garder la bonne association en lecture linéaire
    {
        'titre': 'Diapositive 7 : Socle — Systèmes, réseaux, cybersécurité',
        'blocs': [
            ('P', 'SOCLE · AUTRES COMPÉTENCES ACQUISES EN FORMATION', 48, 32, 9, 640),
            ('H1', 'Systèmes, réseaux, cybersécurité', 48, 72, 18, 640),
            ('H2', '01 · Systèmes — Domaine Windows & GLPI', 64, 260, 10, 180),
            ('Figure', 'Capture d\'écran du tableau de bord web de GLPI.', 48, 120, 8, 196),
            ('P', 'Windows Server 2025 : comptes, DHCP, DNS', 64, 304, 9, 180),
            ('H2', '02 · Réseaux — Routage & filtrage pfSense', 278, 260, 10, 180),
            ('Figure', 'Capture d\'écran du tableau de bord WebGUI de pfSense.', 262, 120, 8, 196),
            ('P', '2 sous-réseaux reliés par le pare-feu, flux filtrés', 278, 304, 9, 180),
            ('H2', '03 · Cybersécurité — Analyse de l\'attaque Sony Pictures', 492, 260, 10, 195),
            ('Figure', 'Extrait du schéma de la chaîne d\'attaque Sony Pictures Entertainment (novembre 2014) en 6 étapes.', 476, 120, 8, 210),
            ('P', 'Les 6 étapes de la chaîne d\'attaque', 492, 304, 9, 195),
            ('P', 'LÉNI CABARET – ORAL BTS SIO SISR — Diapositive 07 / 11', 48, 384, 8, 640),
        ],
    },
    # 08 / 11
    {
        'titre': 'Diapositive 8 : Veille technologique — Problématique',
        'blocs': [
            ('P', 'VEILLE · VEILLE TECHNOLOGIQUE · B1.6 — 03 Veille technologique', 48, 32, 9, 640),
            ('P', 'Problématique', 48, 120, 9, 200),
            ('H1', 'Dans quelles conditions le jeu vidéo aide-t-il vraiment à apprendre ?', 48, 165, 18, 640),
            ('H2', 'Game-Based Learning', 48, 308, 11, 270, 'en'),
            ('P', 'détourner un jeu existant', 48, 334, 10, 270),
            ('H2', 'Serious Games', 338, 308, 11, 270, 'en'),
            ('P', 'des jeux conçus pour former', 338, 334, 10, 270),
            ('P', 'LÉNI CABARET – ORAL BTS SIO SISR — Diapositive 08 / 11', 48, 384, 8, 640),
        ],
    },
    # 09 / 11
    {
        'titre': 'Diapositive 9 : Veille technologique — Trois leviers, des exemples concrets',
        'blocs': [
            ('P', 'VEILLE · VEILLE TECHNOLOGIQUE · LEVIERS & EXEMPLES', 48, 32, 9, 640),
            ('H1', 'Trois leviers, des exemples concrets', 48, 72, 18, 640),
            ('H2', 'Les trois leviers', 48, 118, 9, 200),
            ('LI', '01 Comprendre', 48, 142, 12, 200),
            ('LI', '02 Pratiquer', 262, 142, 12, 200),
            ('LI', '03 Mémoriser', 475, 142, 12, 210),
            ('H2', 'Exemples par domaine', 48, 188, 9, 310),
            ('LI', 'Éducation : Kahoot · Minecraft · Kerbal Space Program', 48, 224, 10, 310),
            ('LI', 'Informatique & cybersécurité : CodeCombat · défis de cybersécurité (CTF)', 48, 286, 10, 310),
            ('LI', 'Monde professionnel : Serious games métiers', 48, 348, 10, 310),
            ('Figure', 'Capture d\'écran du jeu Kerbal Space Program montrant une fusée au décollage avec l\'interface de télémétrie et trois personnages.', 378, 200, 8, 310),
            ('P', 'LÉNI CABARET – ORAL BTS SIO SISR — Diapositive 09 / 11', 48, 384, 8, 640),
        ],
    },
    # 10 / 11
    {
        'titre': 'Diapositive 10 : Veille technologique — Recul critique',
        'blocs': [
            ('P', 'VEILLE · VEILLE TECHNOLOGIQUE · RECUL CRITIQUE', 48, 32, 9, 640),
            ('H1', 'Le jeu seul ne suffit pas.', 48, 110, 18, 640),
            ('H2', '3 limites', 68, 198, 11, 310),
            ('LI', 'Niveaux et besoins variés', 68, 228, 10, 310),
            ('LI', 'Risque de distraction', 68, 266, 10, 310),
            ('LI', 'Sessions trop longues', 68, 304, 10, 310),
            ('H2', '3 conditions', 402, 198, 11, 290),
            ('LI', 'Objectif clair', 402, 228, 10, 290),
            ('LI', 'Cadre structuré', 402, 266, 10, 290),
            ('LI', 'Temps maîtrisé', 402, 304, 10, 290),
            ('P', 'LÉNI CABARET – ORAL BTS SIO SISR — Diapositive 10 / 11', 48, 384, 8, 640),
        ],
    },
    # 11 / 11
    {
        'titre': 'Diapositive 11 : Conclusion & projet professionnel',
        'blocs': [
            ('P', 'CONCLUSION · CONCLUSION & PROJET PROFESSIONNEL', 48, 32, 9, 640),
            ('P', 'Mon projet professionnel', 48, 82, 9, 300),
            ('H1', 'Administrateur systèmes & réseaux', 48, 110, 18, 640),
            ('P', 'Concevoir des infrastructures fiables et sécurisées. — Mon portfolio : lenicabaret.github.io', 48, 144, 10, 640),
            ('P', 'Merci. Place à vos questions.', 48, 222, 14, 420),
            ('H2', 'Réalisations à approfondir', 48, 286, 9, 300),
            ('LI', '01 MicroTech : planification et suivi du travail en équipe', 48, 325, 9, 152),
            ('LI', '02 Plan de reprise : restauration de GLPI en 41 s', 208, 325, 9, 152),
            ('LI', '03 Superviseur JER : supervision des postes de jeux en réseau', 368, 325, 9, 152),
            ('LI', '04 Veille : le jeu vidéo en formation', 528, 325, 9, 165),
            ('P', 'LÉNI CABARET – ORAL BTS SIO SISR — Diapositive 11 / 11', 48, 384, 8, 640),
        ],
    },
    # 12 (Annexe 01)
    {
        'titre': 'Annexe 01 : Mini-SI Albatros — Zabbix / État des hôtes',
        'blocs': [
            ('P', 'ANNEXE / 01 · MINI-SI ALBATROS', 44, 32, 9, 640),
            ('H1', 'Zabbix / État des hôtes', 44, 68, 18, 640),
            ('Figure', 'Capture d\'écran de la page Hosts de l\'interface Zabbix montrant trois hôtes suivis dont deux indicateurs de disponibilité ZBX apparaissent en rouge avant correction.', 44, 140, 8, 632),
            ('P', 'Avant correction, deux indicateurs ZBX apparaissent en rouge sur les trois hôtes suivis.', 44, 346, 10, 632),
            ('P', 'LÉNI CABARET / BTS SIO SISR — QUESTIONS DU JURY', 44, 388, 8, 632),
        ],
    },
    # 13 (Annexe 02)
    {
        'titre': 'Annexe 02 : Mini-SI Albatros — Docker / Conteneurs en cours',
        'blocs': [
            ('P', 'ANNEXE / 02 · MINI-SI ALBATROS', 44, 32, 9, 640),
            ('H1', 'Docker / Conteneurs en cours', 44, 68, 18, 640),
            ('Figure', 'Capture d\'écran de la sortie terminal de la commande docker ps montrant cinq conteneurs actifs : bitnamilegacy/minio:latest (backup-minio-1, Up 17 hours healthy), sameersbn/squid:latest (squid, Up 17 hours), grafana/grafana:latest (logs-grafana-1, Up 18 hours), grafana/promtail:2.9.0 (logs-promtail-1, Up 18 hours) et grafana/loki:2.9.0 (logs-loki-1, Up 18 hours).', 44, 140, 8, 632),
            ('P', 'La commande docker ps montre les services actifs et leur durée de fonctionnement.', 44, 346, 10, 632),
            ('P', 'LÉNI CABARET / BTS SIO SISR — QUESTIONS DU JURY', 44, 388, 8, 632),
        ],
    },
    # 14 (Annexe 03)
    {
        'titre': 'Annexe 03 : MicroTech — Règles de filtrage',
        'blocs': [
            ('P', 'ANNEXE / 03 · MICROTECH', 44, 32, 9, 640),
            ('H1', 'MicroTech / Règles de filtrage', 44, 68, 18, 640),
            ('Figure', 'Capture d\'écran des politiques de filtrage du pare-feu FortiGate : dans la zone ZN-USERS vers ZN-USERS, deux règles temporaires autorisant le service PING (ID 100 TEST-LAB-PING-100-10 de net-itadm vers net-adm, ACCEPT ; ID 101 TEST-LAB-PING-10-100 de net-adm vers net-itadm, ACCEPT), suivies de la règle implicite ID 0 Implicit Deny (all vers all, service ALL, action DENY).', 44, 140, 8, 632),
            ('P', 'Deux règles temporaires autorisent le ping dans les deux sens. La dernière règle refuse le reste.', 44, 346, 10, 632),
            ('P', 'LÉNI CABARET / BTS SIO SISR — QUESTIONS DU JURY', 44, 388, 8, 632),
        ],
    },
]


def pdf_utf16(s: str) -> str:
    """Encode une chaîne Python en hexadécimal UTF-16BE avec BOM (/Alt, /T, /Title)."""
    return '<FEFF' + s.encode('utf-16-be').hex().upper() + '>'


def tag_pdf(src_path: Path, dst_path: Path):
    raw_src = src_path.read_bytes().decode('latin1')
    if '/StructTreeRoot' in raw_src:
        raise SystemExit(
            f'ERREUR : {src_path} est déjà balisé (/StructTreeRoot présent). '
            'Partir du PDF brut non balisé pour éviter un double balisage.'
        )

    # 0. Captures de référence avant modification (150 DPI)
    doc_before = pymupdf.open(src_path)
    assert len(doc_before) == len(SLIDES), f'Attendu {len(SLIDES)} pages, trouvé {len(doc_before)}'
    refs = [p.get_pixmap(dpi=150).samples for p in doc_before]
    doc_before.close()

    # Police pour mesurer la largeur réelle de chaque ligne et l'ajuster à sa zone visuelle
    font_mesure = pymupdf.Font(fontfile=FONT_FILE)

    # 1. Insertion des flux de texte invisibles (render_mode=3)
    doc = pymupdf.open(src_path)
    page_mcids = []

    for page_idx, slide in enumerate(SLIDES):
        page = doc[page_idx]
        orig_xrefs = list(page.get_contents())
        # Envelopper le flux d'origine (images raster) dans /Artifact
        for ox in orig_xrefs:
            orig_bytes = doc.xref_stream(ox)
            doc.update_stream(ox, b'/Artifact <</Type /Layout>> BDC\n' + orig_bytes + b'\nEMC\n')

        mcids = []
        mcid = 0
        for bloc in slide['blocs']:
            tag = bloc[0]
            text = bloc[1]
            x, y, fs = bloc[2], bloc[3], bloc[4]
            max_w = bloc[5] if len(bloc) > 5 and bloc[5] else (page.rect.width - x - 24)
            lang = bloc[6] if len(bloc) > 6 else None

            if tag == 'Figure':
                new_xref = doc.get_new_xref()
                doc.update_object(new_xref, '<<>>')
                doc.update_stream(new_xref, f'/Figure <</MCID {mcid}>> BDC\nEMC\n'.encode('ascii'))
                cur_c = doc.xref_get_key(page.xref, 'Contents')
                if cur_c[0] == 'array':
                    inner = cur_c[1].strip()[1:-1].strip()
                    doc.xref_set_key(page.xref, 'Contents', f'[{inner} {new_xref} 0 R]')
                else:
                    doc.xref_set_key(page.xref, 'Contents', f'[{cur_c[1]} {new_xref} 0 R]')
                mcids.append(('Figure', mcid, text, lang))
                mcid += 1
            else:
                before_c = set(page.get_contents())
                # Ajuster la taille de police pour tenir dans la zone visuelle [x, x + max_w] sans déborder
                w_dispo = min(max_w, page.rect.width - x - 16)
                w_texte = font_mesure.text_length(text, fontsize=fs)
                tfs = fs if w_texte <= w_dispo else max(2.5, fs * (w_dispo / w_texte) * 0.96)
                page.insert_text((x, y), text, fontname='fa11y', fontfile=FONT_FILE, fontsize=tfs, render_mode=3, overlay=True)
                after_c = [cx for cx in page.get_contents() if cx not in before_c]
                assert len(after_c) >= 1, 'Aucun flux ajouté'
                sx = after_c[-1]
                s_bytes = doc.xref_stream(sx)
                assert b'BT' in s_bytes, f'Flux inattendu : {s_bytes[:60]}'
                wrapped = f'/{tag} <</MCID {mcid}>> BDC\n'.encode('ascii') + s_bytes + b'\nEMC\n'
                doc.update_stream(sx, wrapped)
                mcids.append((tag, mcid, None, lang))
                mcid += 1

        page_mcids.append(mcids)

    # Réduire la police intégrée aux seuls glyphes employés
    doc.subset_fonts()

    # Corriger les 3 cibles Unicode atypiques de Tahoma dans beginbfchar..endbfchar
    def fix_bfchar(match):
        blk = match.group(0)
        blk = re.sub(rb'(^<[0-9a-fA-F]+>\s+)<00a0>(\s*$)', rb'\1<0020>\2', blk, flags=re.I | re.M)
        blk = re.sub(rb'(^<[0-9a-fA-F]+>\s+)<00ad>(\s*$)', rb'\1<002d>\2', blk, flags=re.I | re.M)
        blk = re.sub(rb'(^<[0-9a-fA-F]+>\s+)<037e>(\s*$)', rb'\1<003b>\2', blk, flags=re.I | re.M)
        return blk

    for xref in range(1, doc.xref_length()):
        if doc.xref_is_stream(xref):
            try:
                raw = doc.xref_stream(xref)
                if b'begincmap' in raw:
                    fixed = re.sub(rb'beginbfchar.*?endbfchar', fix_bfchar, raw, flags=re.S)
                    if fixed != raw:
                        doc.update_stream(xref, fixed)
            except Exception:
                pass

    # 2. Arbre de structure (/StructTreeRoot, /ParentTree, /MarkInfo, /Lang, /ViewerPreferences)
    cat_xref = doc.pdf_catalog()
    st_root_xref = doc.get_new_xref()
    doc_elem_xref = doc.get_new_xref()
    parent_tree_xref = doc.get_new_xref()

    sect_xrefs = []
    parent_nums = []

    for page_idx, (slide, mcids) in enumerate(zip(SLIDES, page_mcids)):
        page = doc[page_idx]
        page_xref = page.xref
        doc.xref_set_key(page_xref, 'StructParents', str(page_idx))
        doc.xref_set_key(page_xref, 'Tabs', '/S')

        sect_xref = doc.get_new_xref()
        sect_xrefs.append(sect_xref)
        sect_children = []
        page_elems_by_mcid = {}

        i = 0
        while i < len(mcids):
            tag, mcid, alt, lang = mcids[i]
            if tag == 'LI':
                list_xref = doc.get_new_xref()
                li_xrefs = []
                while i < len(mcids) and mcids[i][0] == 'LI':
                    _, l_mcid, _, l_lang = mcids[i]
                    li_xref = doc.get_new_xref()
                    lang_part = f' /Lang ({l_lang})' if l_lang else ''
                    doc.update_object(
                        li_xref,
                        f'<</Type /StructElem /S /LI /P {list_xref} 0 R /Pg {page_xref} 0 R /K {l_mcid}{lang_part}>>'
                    )
                    li_xrefs.append(li_xref)
                    page_elems_by_mcid[l_mcid] = li_xref
                    i += 1
                k_list = ' '.join(f'{x} 0 R' for x in li_xrefs)
                doc.update_object(
                    list_xref,
                    f'<</Type /StructElem /S /L /P {sect_xref} 0 R /K [{k_list}]>>'
                )
                sect_children.append(list_xref)
            else:
                elem_xref = doc.get_new_xref()
                extra = ''
                if alt:
                    extra += f' /Alt {pdf_utf16(alt)}'
                if lang:
                    extra += f' /Lang ({lang})'
                doc.update_object(
                    elem_xref,
                    f'<</Type /StructElem /S /{tag} /P {sect_xref} 0 R /Pg {page_xref} 0 R /K {mcid}{extra}>>'
                )
                sect_children.append(elem_xref)
                page_elems_by_mcid[mcid] = elem_xref
                i += 1

        k_sect = ' '.join(f'{x} 0 R' for x in sect_children)
        doc.update_object(
            sect_xref,
            f'<</Type /StructElem /S /Sect /T {pdf_utf16(slide["titre"])} /P {doc_elem_xref} 0 R /K [{k_sect}]>>'
        )
        arr = ' '.join(f'{page_elems_by_mcid[m]} 0 R' for m in range(len(mcids)))
        parent_nums.append(f'{page_idx} [{arr}]')

    k_doc = ' '.join(f'{x} 0 R' for x in sect_xrefs)
    doc.update_object(
        doc_elem_xref,
        f'<</Type /StructElem /S /Document /P {st_root_xref} 0 R /K [{k_doc}]>>'
    )
    doc.update_object(
        parent_tree_xref,
        f'<</Nums [{" ".join(parent_nums)}]>>'
    )
    doc.update_object(
        st_root_xref,
        f'<</Type /StructTreeRoot /K {doc_elem_xref} 0 R /ParentTree {parent_tree_xref} 0 R /ParentTreeNextKey {len(SLIDES)}>>'
    )

    doc.xref_set_key(cat_xref, 'StructTreeRoot', f'{st_root_xref} 0 R')
    doc.xref_set_key(cat_xref, 'MarkInfo', '<</Marked true>>')
    doc.xref_set_key(cat_xref, 'Lang', '(fr-FR)')
    doc.xref_set_key(cat_xref, 'ViewerPreferences', '<</DisplayDocTitle true>>')
    doc.set_metadata({
        'title': 'Oral BTS SIO 10 min - Léni Cabaret',
        'author': 'Léni Cabaret',
        'subject': 'Épreuve E5, réalisations professionnelles et veille technologique — BTS SIO SISR',
    })

    doc.save(dst_path, garbage=4, deflate=True)
    doc.close()

    # 3. Preuve : 0 pixel changé (150 DPI) + extraction texte fidèle + emprise horizontale + structure
    doc_after = pymupdf.open(dst_path)
    total_diff = 0
    bad_chars = []
    missing_texts = []
    for i, p in enumerate(doc_after):
        samples = p.get_pixmap(dpi=150).samples
        diff = sum(1 for a, b in zip(refs[i], samples) if a != b)
        total_diff += diff
        txt = p.get_text('text')
        txt_norm = re.sub(r'\s+', ' ', txt).strip()
        for ch in ('\u00a0', '\u00ad', '\u037e'):
            if ch in txt:
                bad_chars.append((i + 1, hex(ord(ch))))
        for bloc in SLIDES[i]['blocs']:
            if bloc[0] != 'Figure':
                expected = re.sub(r'\s+', ' ', bloc[1]).strip()
                if expected not in txt_norm:
                    missing_texts.append((i + 1, expected[:70]))
        words = p.get_text('words')
        x0 = min((w[0] for w in words), default=0)
        x1 = max((w[2] for w in words), default=0)
        print(f'Page {i+1:02d}: pixel_diff={diff}, text_chars={len(txt.strip())}, span_x=[{x0:.0f}..{x1:.0f}]/{p.rect.width:.0f}')
    doc_after.close()

    raw_bytes = dst_path.read_bytes().decode('latin1')
    checks = {
        'StructTreeRoot': bool(re.search(r'/StructTreeRoot', raw_bytes)),
        'Marked': bool(re.search(r'/Marked\s*true', raw_bytes)),
        'Lang': (re.search(r'/Lang\s*\(([^)]*)\)', raw_bytes) or [None, None])[1],
        'DisplayDocTitle': bool(re.search(r'/DisplayDocTitle\s*true', raw_bytes)),
        'Figures_with_Alt': len(re.findall(r'/S\s*/Figure[^>]*/Alt\s*<FEFF', raw_bytes)),
    }
    print('CHECKS:', checks)
    print(f'TOTAL_PIXEL_DIFF={total_diff}, SIZE_BEFORE={src_path.stat().st_size/1024:.1f} KiB, SIZE_AFTER={dst_path.stat().st_size/1024:.1f} KiB')
    print(f'BAD_CHARS={bad_chars}, MISSING_TEXTS={missing_texts}')
    assert total_diff == 0, f'Rendu visuel modifié : {total_diff} octets différents'
    assert not bad_chars, f'Caractères parasites détectés : {bad_chars}'
    assert not missing_texts, f'Textes manquants ou tronqués : {missing_texts}'
    assert checks['StructTreeRoot'] and checks['Marked'] and checks['Lang'] == 'fr-FR' and checks['DisplayDocTitle']
    assert checks['Figures_with_Alt'] == 13, f'Attendu 13 figures avec /Alt, trouvé {checks["Figures_with_Alt"]}'


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit('Usage : py tools/baliser_pdf_oral.py <source.pdf> <destination.pdf>')
    tag_pdf(Path(sys.argv[1]), Path(sys.argv[2]))
