"""
Mobilier fixe et cloisons de la station de métro : remplace les blocs nus (bac, caisson, panneau) par des
formes crédibles tout en gardant exactement les volumes de collision et d'occlusion des règles.
Repère atelier : x avant (+Z jeu), y gauche (+X jeu), z haut (+Y jeu), origine au sol au centre.
"""

from tripot.couleurs import ACIER, ACIER_SOMBRE, BOIS, BOIS_SOMBRE, FONTE, PLASTIQUE_NOIR
from tripot.forme import Modele, Peinture

TRIANGLES = 900

# Matières existantes : bois (noyer), aciers/fontes (acier), peintures émaillées métro (peint)
LATTES = [BOIS, Peinture(0xA37040, usure=0.45), Peinture(0xBC8954, usure=0.45), Peinture(0xA97746, usure=0.45)]
BLEU_METRO = Peinture(0x2E5875, brille=0.3, usure=0.35)
BLEU_SOMBRE = Peinture(0x244760, brille=0.25, usure=0.3)
ARDOISE = Peinture(0x2A3640, brille=0.2, usure=0.2)
LIGNE_A = Peinture(0x2563A8, usure=0.1)
LIGNE_B = Peinture(0xD4622A, usure=0.1)
CREME_PT = Peinture(0xE8DCC2, usure=0.1)
TOLE = Peinture(0x5F706A, brille=0.3, usure=0.4)
TOLE_SOMBRE = Peinture(0x44504C, brille=0.25, usure=0.35)
JAUNE_DANGER = Peinture(0xE0AE2B, usure=0.2)
VOYANT_DOUX = Peinture(0x6FE07A, lueur=1.3, usure=0)
INOX_CLAIR = Peinture(0xCBD2D8, brille=0.75, usure=0.35)


def banc_plein(m):
    """Banc plein de métro (1,60 × 0,60 × 1,00 m) : caisson de socle, lattes bois, dossier plein haut, accoudoirs acier."""
    L, D = 1.60, 0.60
    # Plinthe en retrait (z = 0..0.10)
    m.boite(D - 0.08, L - 0.08, 0.10, FONTE, at=(0, 0, 0), b=0, pied=True)
    # Caisson d'assise plein (z = 0.10..0.415) — bloque la vue dessous
    m.boite(D - 0.04, L - 0.04, 0.315, BLEU_SOMBRE, at=(0, 0, 0.10), b=0.008, pied=True)
    # Nervures verticales de façade sous l'assise
    for y in (-0.52, 0.0, 0.52):
        m.boite(0.018, 0.042, 0.29, FONTE, at=(D / 2 - 0.016, y, 0.11), b=0, pied=True)
    # Quatre lattes d'assise en bois chaleureux (z = 0.42..0.46)
    for i in range(4):
        m.boite(0.092, L - 0.08, 0.032, LATTES[i % 4], at=(0.22 - i * 0.102, 0, 0.435 - i * 0.004), rot=(0, 2, 0), b=0.006)
    # Dossier plein jusqu'à 1,00 m (x = -0.30..-0.13) : garantit l'occlusion sur toute la hauteur de la collision
    m.boite(0.165, L - 0.04, 0.555, BLEU_METRO, at=(-0.215, 0, 0.415), b=0.008, pied=True)
    # Trois lattes bois en façade du dossier
    for i in range(3):
        m.boite(0.026, L - 0.09, 0.095, LATTES[(i + 1) % 4], at=(-0.122, 0, 0.555 + i * 0.125), b=0.005)
    # Chapeau supérieur en acier brossé clair (atteint z = 1.000 exact, lisible même en pénombre)
    m.boite(0.185, L, 0.040, INOX_CLAIR, at=(-0.208, 0, 0.960), b=0.008, pied=True)
    # Joues latérales pleines + accoudoirs d'extrémité et accoudoir central de métro
    for sy in (-1, 1):
        y = sy * (L / 2 - 0.025)
        m.boite(D - 0.02, 0.045, 0.52, FONTE, at=(0, y, 0.10), b=0.006, pied=True)
        m.boite(D - 0.01, 0.050, 0.032, INOX_CLAIR, at=(0, y, 0.620), b=0.006, pied=True)
    # Accoudoir central typique des bancs de métro
    m.boite(0.36, 0.034, 0.028, INOX_CLAIR, at=(0.06, 0, 0.615), b=0.005, pied=True)
    m.boite(0.036, 0.034, 0.165, FONTE, at=(0.22, 0, 0.455), b=0, pied=True)
    # Dos du dossier habillé : deux cadres moulurés + bande pare-chocs acier
    for sy in (-1, 1):
        m.boite(0.014, 0.66, 0.42, BLEU_SOMBRE, at=(-0.295, sy * 0.38, 0.68), b=0)
    m.boite(0.016, L - 0.06, 0.045, ACIER, at=(-0.296, 0, 0.43), b=0)


def armoire_quai(m):
    """Armoire électrique basse de station (1,40 × 0,60 × 1,00 m) : double porte à ouïes, poignées, conduits, plaque danger."""
    L, D = 1.40, 0.60
    # Socle industriel en fonte (z = 0..0.10)
    m.boite(D - 0.06, L - 0.08, 0.10, FONTE, at=(0, 0, 0), b=0, pied=True)
    # Caisson acier peint gris-vert (z = 0.10..0.95)
    m.boite(D - 0.05, L - 0.06, 0.85, TOLE, at=(-0.008, 0, 0.10), b=0.012, pied=True)
    # Capot supérieur débordant (atteint z = 1.000 exact)
    m.boite(D, L, 0.055, TOLE_SOMBRE, at=(0, 0, 0.945), b=0.009, pied=True)
    # Double porte en façade (+X)
    for sy in (-1, 1):
        y = sy * 0.325
        m.boite(0.026, 0.625, 0.78, TOLE, at=(0.275, y, 0.525), b=0.007)
        for zc in (0.28, 0.77):
            m.boite(0.020, 0.024, 0.060, FONTE, at=(0.282, sy * 0.640, zc), b=0)
        # Ouïes d'aération haut et bas
        for zb in (0.20, 0.72):
            for k in range(3):
                m.boite(0.012, 0.40, 0.014, TOLE_SOMBRE, at=(0.289, y, zb + k * 0.034), b=0)
        # Poignée en T noire et chrome
        m.boite(0.020, 0.032, 0.095, PLASTIQUE_NOIR, at=(0.290, sy * 0.055, 0.53), b=0)
        m.boite(0.012, 0.022, 0.065, INOX_CLAIR, at=(0.296, sy * 0.055, 0.53), b=0)
    # Plaque triangle jaune haute tension + petit voyant vert
    m.plaque([(-0.070, -0.052), (0.070, -0.052), (0.0, 0.078)], 0.010, JAUNE_DANGER, at=(0.287, -0.325, 0.52), rot=(90, 0, 90), b=0)
    m.boite(0.010, 0.018, 0.058, PLASTIQUE_NOIR, at=(0.297, -0.325, 0.525), rot=(18, 0, 0), b=0)
    m.boite(0.016, 0.034, 0.024, VOYANT_DOUX, at=(0.290, 0.325, 0.86), b=0)
    # Gaine électrique latérale sur les flancs
    for sy in (-1, 1):
        m.cyl(0.022, 0.72, ACIER_SOMBRE, at=(-0.05, sy * (L / 2 - 0.022), 0.14), seg=8, b=0)
        for zc in (0.30, 0.68):
            m.boite(0.058, 0.048, 0.028, FONTE, at=(-0.05, sy * (L / 2 - 0.025), zc), b=0)
    # Dos habillé : trappe de maintenance + grille haute
    m.boite(0.016, L - 0.22, 0.72, TOLE_SOMBRE, at=(-0.285, 0, 0.525), b=0)
    for k in range(3):
        m.boite(0.012, 0.72, 0.016, FONTE, at=(-0.294, 0, 0.74 + k * 0.036), b=0)


def caisse_chantier(m):
    """Caisse de chantier en planches (1,50 × 0,60 × 1,00 m) : patins palette, lattes bois, renforts acier, couvercle."""
    L, D = 1.50, 0.60
    # Base pleine en retrait + 3 patins de palette
    m.boite(D - 0.06, L - 0.06, 0.085, BOIS_SOMBRE, at=(0, 0, 0), b=0, pied=True)
    for y in (-0.64, 0.0, 0.64):
        m.boite(D - 0.02, 0.13, 0.085, LATTES[0], at=(0, y, 0), b=0, pied=True)
    # Corps interne plein (z = 0.085..0.935)
    m.boite(D - 0.06, L - 0.06, 0.85, BOIS_SOMBRE, at=(0, 0, 0.085), b=0, pied=True)
    # Planches horizontales sur les deux grandes faces (+X et -X)
    for sx in (-1, 1):
        for i in range(4):
            m.boite(0.022, L - 0.14, 0.185, LATTES[(i + (0 if sx > 0 else 2)) % 4], at=(sx * (D / 2 - 0.022), 0, 0.195 + i * 0.205), b=0)
        for y in (-L / 2 + 0.055, 0.0, L / 2 - 0.055):
            m.boite(0.034, 0.095, 0.85, LATTES[1], at=(sx * (D / 2 - 0.018), y, 0.085), b=0.006 if y != 0.0 else 0, pied=True)
        for z in (0.105, 0.875):
            m.boite(0.034, L - 0.02, 0.068, LATTES[0], at=(sx * (D / 2 - 0.018), 0, z), b=0)
    # Planches sur les deux petits bouts (+Y et -Y)
    for sy in (-1, 1):
        for i in range(4):
            m.boite(D - 0.12, 0.022, 0.185, LATTES[(i + 1) % 4], at=(0, sy * (L / 2 - 0.022), 0.195 + i * 0.205), b=0)
    # Cornières acier aux 4 angles + 2 grenouillères sur la face avant
    for sx in (-1, 1):
        for sy in (-1, 1):
            for z in (0.14, 0.86):
                m.boite(0.048, 0.075, 0.090, FONTE, at=(sx * (D / 2 - 0.020), sy * (L / 2 - 0.035), z), b=0)
    for y in (-0.36, 0.36):
        m.boite(0.022, 0.046, 0.12, INOX_CLAIR, at=(D / 2 - 0.008, y, 0.91), b=0)
    # Couvercle plein en 3 planches biseautées + 2 sangles d'acier (atteint z = 1.000 exact)
    for i in range(3):
        m.boite(0.188, L, 0.062, LATTES[(i + 2) % 4], at=(-0.200 + i * 0.200, 0, 0.938), b=0.007, pied=True)
    for y in (-0.42, 0.42):
        m.boite(D + 0.004, 0.042, 0.068, FONTE, at=(0, y, 0.934), b=0, pied=True)
    # Bandeau jaune de chantier discret sur la face avant (sans texte)
    m.boite(0.008, 0.30, 0.048, JAUNE_DANGER, at=(D / 2 - 0.003, 0, 0.51), b=0)


def etabli_tech(m):
    """Établi / meuble technique bas de local (3,00 × 1,20 × 1,20 m), dessus plat exact à 1,20 m."""
    L, D = 3.00, 1.20
    m.boite(D - 0.08, L - 0.08, 0.10, FONTE, at=(0, 0, 0), b=0, pied=True)
    m.boite(D - 0.05, L - 0.04, 1.03, TOLE, at=(-0.01, 0, 0.10), b=0.012, pied=True)
    # Plateau de travail épais gris acier / bois biseauté (dessus exact à z = 1.200)
    m.boite(D, L, 0.070, ACIER_SOMBRE, at=(0, 0, 1.130), b=0.008, pied=True)
    m.boite(D - 0.06, L - 0.06, 0.012, LATTES[1], at=(0, 0, 1.188), b=0, pied=True)
    # 4 portes de rangement sur la façade (+X)
    for k in range(4):
        y = -1.08 + k * 0.72
        m.boite(0.026, 0.66, 0.92, TOLE, at=(D / 2 - 0.018, y, 0.60), b=0.007)
        m.boite(0.020, 0.026, 0.16, INOX_CLAIR, at=(D / 2 - 0.002, y + (0.24 if k % 2 == 0 else -0.24), 0.76), b=0)
        for j in range(3):
            m.boite(0.012, 0.44, 0.016, TOLE_SOMBRE, at=(D / 2 - 0.004, y, 0.24 + j * 0.038), b=0)


def armoire_tech(m):
    """Baie électrique / armoire technique double (1,80 × 0,80 × 1,70 m), dessus plat exact à 1,70 m."""
    L, D = 1.80, 0.80
    m.boite(D - 0.08, L - 0.08, 0.10, FONTE, at=(0, 0, 0), b=0, pied=True)
    m.boite(D - 0.05, L - 0.04, 1.54, TOLE, at=(0, 0, 0.10), b=0.012, pied=True)
    # Dessus plat exact à z = 1.700 pour les caisses/outils posés dessus
    m.boite(D, L, 0.060, TOLE_SOMBRE, at=(0, 0, 1.640), b=0.008, pied=True)
    # Deux baies sur chaque grande face (+X et -X, car l'armoire du local 2 est en îlot)
    for sx in (-1, 1):
        for sy in (-1, 1):
            y = sy * 0.43
            m.boite(0.026, 0.80, 1.44, TOLE, at=(sx * (D / 2 - 0.018), y, 0.86), b=0.007)
            m.boite(0.022, 0.030, 0.18, PLASTIQUE_NOIR, at=(sx * (D / 2 - 0.002), sy * 0.08, 0.96), b=0)
            for zb in (0.26, 1.38):
                for k in range(3):
                    m.boite(0.012, 0.56, 0.016, TOLE_SOMBRE, at=(sx * (D / 2 - 0.004), y, zb + k * 0.038), b=0)
    # Plaque danger + voyant en façade (+X)
    m.plaque([(-0.08, -0.06), (0.08, -0.06), (0.0, 0.09)], 0.010, JAUNE_DANGER, at=(D / 2 - 0.003, -0.43, 1.02), rot=(90, 0, 90), b=0)
    m.boite(0.016, 0.036, 0.028, VOYANT_DOUX, at=(D / 2 - 0.002, 0.43, 1.54), b=0)


def _panneau_metro(m, L, H, bays, bas_plein=True):
    """Cloison / panneau d'information de station de métro (épaisseur 0,16 m, 100 % opaque, double face)."""
    D = 0.16 if bas_plein else 0.152
    # Âme pleine continue : aucune transparence pour les règles
    m.boite(0.11, L - 0.04, H - 0.08, BLEU_SOMBRE if bas_plein else ARDOISE, at=(0, 0, 0.04), b=0, pied=True)
    # Montants verticaux en acier sombre (bouts + intermédiaire si 2 travées)
    xs_post = [-L / 2 + 0.038, L / 2 - 0.038] + ([0.0] if bays == 2 else [])
    for y in xs_post:
        m.boite(D, 0.076, H, FONTE, at=(0, y, 0), b=0.008, pied=True)
    # Bandeau haut / corniche acier brossé (atteint z = H exact)
    m.boite(D, L, 0.085, FONTE, at=(0, 0, H - 0.085), b=0.008, pied=True)
    m.boite(D + 0.004, L - 0.02, 0.022, INOX_CLAIR, at=(0, 0, H - 0.022), b=0, pied=True)

    if bas_plein:
        # Plinthe basse acier + soubassement émaillé bleu métro + cimaise inox à 0,88 m
        m.boite(D - 0.01, L - 0.02, 0.14, FONTE, at=(0, 0, 0), b=0.006, pied=True)
        m.boite(0.132, L - 0.08, 0.72, BLEU_METRO, at=(0, 0, 0.14), b=0, pied=True)
        m.boite(D, L - 0.02, 0.055, INOX_CLAIR, at=(0, 0, 0.86), b=0.006, pied=True)
        z_cadre_bas, z_cadre_haut = 0.94, H - 0.11
    else:
        # Panneau au-dessus de la cible : traverse basse inox + bandeau double face
        m.boite(D, L, 0.050, INOX_CLAIR, at=(0, 0, 0), b=0.006, pied=True)
        z_cadre_bas, z_cadre_haut = 0.07, H - 0.11

    zc = (z_cadre_bas + z_cadre_haut) * 0.5
    hc = z_cadre_haut - z_cadre_bas
    # Travées encadrées double face avec panneau ardoise et bandeaux abstraits de lignes A/B (zéro texte)
    bay_w = (L - 0.076 * (bays + 1)) / bays
    for bi in range(bays):
        by = -L / 2 + 0.076 * (bi + 1) + bay_w * (bi + 0.5)
        bw = bay_w - 0.06
        for sx in (-1, 1):
            m.boite(0.014, bw + 0.04, hc, ACIER_SOMBRE, at=(sx * 0.062, by, zc), b=0)
            m.boite(0.012, bw, hc - 0.05, ARDOISE, at=(sx * 0.067, by, zc), b=0)
            m.boite(0.006, bw * 0.80, 0.036, LIGNE_A, at=(sx * 0.072, by, zc + hc * 0.14), b=0)
            m.boite(0.006, bw * 0.80, 0.036, LIGNE_B, at=(sx * 0.072, by, zc - hc * 0.14), b=0)
            for k in (-1, 0, 1):
                m.boite(0.008, 0.044, 0.044, CREME_PT, at=(sx * 0.073, by + k * bw * 0.28, zc + hc * 0.14), b=0)
                m.boite(0.008, 0.044, 0.044, CREME_PT, at=(sx * 0.073, by + k * bw * 0.28, zc - hc * 0.14), b=0)


def panneau_couloir(m):
    """Cloison technique du couloir de service et locaux (1,50 × 0,16 × 2,10 m) : tôle nervurée, cadre acier, bande sécurité."""
    L, D, H = 1.50, 0.16, 2.10
    m.boite(0.10, L - 0.04, H - 0.04, TOLE_SOMBRE, at=(0, 0, 0.02), b=0, pied=True)
    # Cadre acier périphérique
    for y in (-L / 2 + 0.04, L / 2 - 0.04):
        m.boite(D, 0.08, H, FONTE, at=(0, y, 0), b=0.008, pied=True)
    m.boite(D, L, 0.12, FONTE, at=(0, 0, 0), b=0.006, pied=True)
    m.boite(D, L, 0.08, FONTE, at=(0, 0, H - 0.08), b=0.006, pied=True)
    # Panneaux tôle + nervures horizontales double face + bandeau de sécurité jaune bas
    for sx in (-1, 1):
        m.boite(0.018, L - 0.18, 1.80, TOLE, at=(sx * 0.056, 0, 0.14), b=0, pied=True)
        for z in (0.58, 1.05, 1.52):
            m.boite(0.014, L - 0.16, 0.036, ACIER_SOMBRE, at=(sx * 0.068, 0, z), b=0)
        m.boite(0.010, L - 0.18, 0.075, JAUNE_DANGER, at=(sx * 0.069, 0, 0.22), b=0)
        for k in (-0.42, -0.14, 0.14, 0.42):
            m.boite(0.012, 0.11, 0.078, FONTE, at=(sx * 0.070, k, 0.22), b=0)


def noeuds():
    out = {}
    for nom, fn in (
        ("banc_plein", banc_plein),
        ("armoire_quai", armoire_quai),
        ("caisse_chantier", caisse_chantier),
        ("etabli_tech", etabli_tech),
        ("armoire_tech", armoire_tech),
        ("panneau_quai", lambda m: _panneau_metro(m, 2.80, 2.10, 2, True)),
        ("panneau_quai_s", lambda m: _panneau_metro(m, 1.78, 2.10, 1, True)),
        ("panneau_cible", lambda m: _panneau_metro(m, 1.32, 0.98, 1, False)),
        ("panneau_couloir", panneau_couloir),
    ):
        m = out[nom] = Modele(ombre=0.35)
        fn(m)
    return out
