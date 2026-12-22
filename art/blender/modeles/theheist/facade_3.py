"""Façade de boutique variante 3 (librairie bleu-gris, devanture bois, vitrines livres éclairées, mansarde, porte 1,60 m)."""

from tripot.couleurs import AMPOULE, BOIS, BOIS_SOMBRE, CREME, LAITON, ROUGE, TERRE_CUITE, VERT
from tripot.forme import Peinture

TAILLE = (4.00, 0.56, 4.00)
TRIANGLES = 1800


def construire(m):
    mur = Peinture(0x8BA0A8, usure=0.25)
    devanture = Peinture(0x355060, usure=0.35)
    ardoise = Peinture(0x3D4652, usure=0.35)
    bois = BOIS_SOMBRE
    pierre = CREME
    lueur_vitrine = Peinture(0xFFDEAD, lueur=0.72, usure=0)
    livres = [ROUGE, LAITON, VERT, TERRE_CUITE, CREME, Peinture(0x3A628A, usure=0.2)]

    # Porte centrale ouverte de 1.60 m (y de -0.80 à +0.80, z de 0 à 2.42).
    # Trumeaux arrêtés à y = ±0.83 et à z = 2.42 ; UN SEUL bloc continu de 4.00 m au-dessus de la porte !
    for s in (-1, 1):
        yc = 1.415 * s
        m.boite(0.420, 1.170, 2.420, devanture, at=(-0.030, yc, 0.000), b=0, pied=True)
        yv = 1.430 * s
        # Panneau bas mouluré sous vitrine
        m.boite(0.045, 0.840, 0.500, bois, at=(0.200, yv, 0.350), b=0.006)
        # Vitrine éclairée librairie : fond lumineux + 3 rayonnages de livres colorés
        m.boite(0.020, 0.780, 1.560, lueur_vitrine, at=(0.192, yv, 1.600), b=0)
        for dy_c in (-0.415, 0.415):
            m.boite(0.075, 0.052, 1.640, bois, at=(0.215, yv + dy_c, 1.600), b=0)
        for z_c in (0.805, 2.395):
            m.boite(0.075, 0.882, 0.052, bois, at=(0.215, yv, z_c), b=0)
        for r, z_et in enumerate((1.140, 1.560, 1.980)):
            m.boite(0.055, 0.760, 0.020, BOIS, at=(0.212, yv, z_et), b=0)
            for k in range(5):
                h_l = 0.19 + ((k + r) % 3) * 0.05
                m.boite(0.042, 0.110, h_l, livres[(k + r * 2) % len(livres)], at=(0.216, yv - 0.28 + k * 0.14, z_et + 0.01 + h_l / 2), b=0)

        # Encadrement bois de porte 1.60 m (y de ±0.80 à ±0.92, dépasse devant ET derrière)
        m.boite(0.490, 0.120, 2.460, bois, at=(-0.015, 0.860 * s, 0.000), b=0.010, pied=True)

        # Lucarne pierre + fenêtre lumineuse chaude sur la mansarde
        m.boite(0.110, 0.680, 0.560, pierre, at=(0.145, 1.400 * s, 3.360), b=0.008)
        m.boite(0.025, 0.500, 0.390, lueur_vitrine, at=(0.206, 1.400 * s, 3.360), b=0)
        m.boite(0.036, 0.032, 0.390, bois, at=(0.212, 1.400 * s, 3.360), b=0)

    # UN SEUL bloc de devanture de 4.00 m au-dessus de la porte (z = 2.42 à 2.79) + linteau + corniche bois
    m.boite(0.420, 4.000, 0.370, devanture, at=(-0.030, 0, 2.420), b=0, pied=True)
    m.boite(0.490, 1.840, 0.110, bois, at=(-0.015, 0, 2.420), b=0.008, pied=True)
    m.boite(0.550, 4.000, 0.150, bois, at=(0.005, 0, 2.790), b=0.012, pied=True)
    m.boite(0.024, 3.840, 0.028, LAITON, at=(0.278, 0, 2.865), b=0)

    # UN SEUL bloc mansardé continu de 4.00 m (z = 2.94 à 3.82) + fronton central d'enseigne (z = 2.94 à 4.00)
    m.boite(0.380, 4.000, 0.880, ardoise, at=(-0.050, 0, 2.940), b=0, haut=(0.74, 1.0), pied=True)
    m.boite(0.440, 1.540, 0.945, mur, at=(-0.010, 0, 2.940), b=0.012, pied=True)
    m.boite(0.500, 1.640, 0.120, pierre, at=(0.000, 0, 3.880), b=0.012, pied=True)
    m.boite(0.055, 1.180, 0.540, bois, at=(0.220, 0, 3.400), b=0.008)
    m.boite(0.024, 1.040, 0.400, BOIS, at=(0.252, 0, 3.400), b=0)
    for s in (-1, 1):
        m.boule(0.052, AMPOULE, at=(0.246, 0.86 * s, 2.240), seg=8)
