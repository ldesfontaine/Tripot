"""Rame de métro creuse et traversable (16 × 2,60 × 3,00 m) : 3 doubles portes ouvertes des deux côtés, banquettes et barres."""

from tripot.couleurs import ACIER_SOMBRE, AMPOULE, CAOUTCHOUC, FONTE, JAUNE, PLASTIQUE_NOIR
from tripot.forme import Peinture

TAILLE = (16.00, 2.60, 3.00)
TRIANGLES = 3200
OMBRE = 0.35


def construire(m):
    alu = Peinture(0xC6CDD2, brille=0.45, usure=0.25)
    porte = Peinture(0xDCE2E6, brille=0.4, usure=0.2)
    interieur = Peinture(0xD4D8DA, usure=0.15)
    sol = Peinture(0x6D747A, usure=0.25)
    bleu = Peinture(0x2563A8, brille=0.35, usure=0.2)
    siege = Peinture(0x2E5875, usure=0.2)
    jaune = Peinture(0xE0AE2B, brille=0.3, usure=0.2)
    vitre_cab = Peinture(0x283642, brille=0.9, usure=0.1)
    plafonnier = Peinture(0xEAF6FF, lueur=1.8, usure=0)
    feu_ar = Peinture(0xE0483E, lueur=1.8, usure=0)

    # Axes : longueur = Y Blender (X jeu, -8.00 à +8.00) ; largeur = X Blender (Z jeu, -1.30 à +1.30) ; hauteur Z = 0 à 3.00.
    # 3 doubles portes OUVERTES symétriques sur LES DEUX CÔTÉS (x = ±1.30) :
    #   Porte 1 : y = -5.05..-3.35 (largeur 1.70 m)
    #   Porte 2 : y = -0.85..+0.85 (largeur 1.70 m)
    #   Porte 3 : y = +3.35..+5.05 (largeur 1.70 m)
    # Hauteur libre intérieure : plancher à z = 0.28, linteau de porte à z = 2.34 (passage libre 2.06 m).

    # --- 1. Bogies, roues et châssis bas (z = 0.000 à 0.280) ---
    for y_bogie in (-5.60, 5.60):
        m.boite(1.760, 2.300, 0.180, FONTE, at=(0, y_bogie, 0.095), b=0, pied=True)
        for y_essieu in (-0.82, 0.82):
            for sx in (-1, 1):
                m.cyl(0.220, 0.110, ACIER_SOMBRE, at=(0.820 * sx, y_bogie + y_essieu, 0.220), rot=(0, 90, 0), seg=10, b=0)
    # Longeron central sous caisse
    m.boite(1.500, 14.800, 0.140, FONTE, at=(0, 0, 0.130), b=0, pied=True)

    # --- 2. Plancher traversable continu (z = 0.22 à 0.28, largeur 2.58) ---
    m.boite(2.580, 15.200, 0.065, sol, at=(0, 0, 0.215), b=0, pied=True)
    # Bandes jaunes de seuil aux 6 ouvertures de portes
    for sx in (-1, 1):
        for y_p in (-4.20, 0.0, 4.20):
            m.boite(0.110, 1.700, 0.014, jaune, at=(1.235 * sx, y_p, 0.275), b=0, pied=True)

    # --- 3. Parois latérales (4 tronçons pleins entre les 3 portes, fenêtres OUVERTES pour voir l'intérieur) ---
    troncons = [(-7.50, -5.05), (-3.35, -0.85), (0.85, 3.35), (5.05, 7.50)]
    for sx in (-1, 1):
        xw = 1.240 * sx
        for y0, y1 in troncons:
            ym, yl = (y0 + y1) / 2, y1 - y0
            # Bas de caisse alu + bande bleu métro (z = 0.28 à 1.18)
            m.boite(0.110, yl, 0.900, alu, at=(xw, ym, 0.280), b=0, pied=True)
            m.boite(0.016, yl, 0.300, bleu, at=(1.294 * sx, ym, 0.620), b=0)
            m.boite(0.016, yl, 0.860, interieur, at=(1.182 * sx, ym, 0.720), b=0)
            # Piliers encadrant la baie vitrée (fenêtre ouverte de z = 1.18 à 2.26)
            for yp in (y0 + 0.14, y1 - 0.14):
                m.boite(0.110, 0.280, 1.140, alu, at=(xw, yp, 1.180), b=0, pied=True)
            # Encadrement noir de la baie vitrée + meneau central fin
            m.boite(0.045, 0.055, 1.080, PLASTIQUE_NOIR, at=(xw, ym, 1.720), b=0)
            # Vantaux de porte coulissante ouverts, rangés contre les tronçons adjacents
            if y0 > -7.0:
                m.boite(0.036, 0.440, 2.040, porte, at=(1.165 * sx, y0 + 0.24, 1.300), b=0)
            if y1 < 7.0:
                m.boite(0.036, 0.440, 2.040, porte, at=(1.165 * sx, y1 - 0.24, 1.300), b=0)

        # Bandeau continu supérieur au-dessus des portes et fenêtres (z = 2.32 à 2.66)
        m.boite(0.120, 15.200, 0.340, alu, at=(xw, 0, 2.320), b=0, pied=True)
        m.boite(0.018, 15.100, 0.110, bleu, at=(1.292 * sx, 0, 2.480), b=0)

        # --- 4. Banquettes longitudinales intérieures (sur les 4 tronçons, allée libre de 1.55 m !) ---
        for y0, y1 in troncons:
            ym, yl = (y0 + y1) / 2, (y1 - y0) - 0.34
            # Assise bleu-pétrole (x de ±0.78 à ±1.17, z = 0.66)
            m.boite(0.390, yl, 0.085, siege, at=(0.975 * sx, ym, 0.640), b=0)
            m.boite(0.340, yl - 0.10, 0.320, ACIER_SOMBRE, at=(1.000 * sx, ym, 0.280), b=0, pied=True)
            # Dossier incliné contre la paroi
            m.boite(0.075, yl, 0.440, siege, at=(1.140 * sx, ym, 0.900), b=0)

        # Barres verticales de maintien jaunes aux abords des 3 portes + main courante haute
        for y_bar in (-5.10, -3.30, -0.90, 0.90, 3.30, 5.10):
            m.cyl(0.022, 2.320, jaune, at=(0.760 * sx, y_bar, 0.280), seg=6, b=0)
        m.cyl(0.020, 14.400, jaune, at=(0.760 * sx, -7.200, 2.240), rot=(-90, 0, 0), seg=6, b=0)

    # --- 5. Toit profilé + 2 rampes lumineuses intérieures + 3 blocs clim (haut exact = 3.000) ---
    m.boite(2.540, 15.400, 0.160, alu, at=(0, 0, 2.640), b=0.040, haut=(0.88, 0.98), pied=True)
    m.boite(2.260, 15.000, 0.050, interieur, at=(0, 0, 2.590), b=0, pied=True)
    # Deux longues bandes lumineuses au plafond intérieur (éclairent la traversée)
    for sx in (-1, 1):
        m.boite(0.140, 13.800, 0.032, plafonnier, at=(0.420 * sx, 0, 2.575), b=0)
    # Trois blocs climatisation sur le toit (atteignent z = 3.000 exact, sans faces coplanaires)
    for y_ac in (-4.40, 0.0, 4.40):
        m.boite(1.560, 2.300, 0.178, ACIER_SOMBRE, at=(0, y_ac, 2.790), b=0.020, pied=True)
        m.boite(1.260, 1.900, 0.036, FONTE, at=(0, y_ac, 2.964), b=0, pied=True)

    # --- 6. Deux cabines d'extrémité (y = ±7.50 à ±8.00 exact -> longueur 16.00 m exacte !) ---
    for sy in (-1, 1):
        # Cloison cabine profilée
        m.boite(2.500, 0.500, 2.360, alu, at=(0, 7.670 * sy, 0.280), b=0.045, haut=(0.92, 0.72), pied=True)
        m.boite(2.540, 0.360, 0.340, bleu, at=(0, 7.720 * sy, 0.620), b=0)
        # Grand pare-brise frontal sombre
        m.boite(1.940, 0.090, 0.940, vitre_cab, at=(0, 7.860 * sy, 1.720), rot=(-7 * sy, 0, 0), b=0)
        # Bandeau girouette lumineux en haut du pare-brise
        m.boite(1.200, 0.060, 0.160, plafonnier, at=(0, 7.810 * sy, 2.360), b=0)
        # Phares blancs côté +Y, feux rouges côté -Y
        feu = AMPOULE if sy > 0 else feu_ar
        for sx in (-1, 1):
            m.boite(0.260, 0.070, 0.160, feu, at=(0.860 * sx, 7.905 * sy, 0.880), b=0)
        # Attelage / pare-chocs noir (atteint y = ±8.000 exact)
        m.boite(2.380, 0.160, 0.240, CAOUTCHOUC, at=(0, 7.920 * sy, 0.360), b=0.015)
        m.boite(0.360, 0.240, 0.180, FONTE, at=(0, 7.880 * sy, 0.190), b=0)
