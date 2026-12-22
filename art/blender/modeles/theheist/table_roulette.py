"""Table de roulette de casino : piètement noyer, bordure capitonnée, feutre émeraude et cylindre laiton."""

import math

from tripot.couleurs import BOIS, BOIS_SOMBRE, CREME, FONTE, LAITON, ROUGE
from tripot.forme import Peinture

TAILLE = (2.40, 2.40, 0.85)
TRIANGLES = 1800


def construire(m):
    noyer = BOIS_SOMBRE
    acajou = Peinture(0x662F24, brille=0.35, usure=0.3)
    feutre = Peinture(0x1F6B4E, usure=0.1)
    cuir = Peinture(0x4E1B20, usure=0.2)
    laiton = LAITON

    # Piètement central tourné massif + 4 consoles radiales au sol (z = 0 à 0.68)
    m.tour(
        [
            (0, 0.000),
            (0.620, 0.000),
            (0.620, 0.065),
            (0.420, 0.140),
            (0.290, 0.240),
            (0.265, 0.560),
            (0.460, 0.680),
            (0, 0.690),
        ],
        noyer,
        seg=16,
    )
    for a in (0, 90):
        m.boite(1.620, 0.145, 0.085, noyer, at=(0, 0, 0.000), rot=(0, 0, a), b=0.012, pied=True)
    # Repose-pieds circulaire en laiton
    m.tore(0.860, 0.022, laiton, at=(0, 0, 0.165), seg=20, rond=4)
    for i in range(4):
        rad = math.radians(i * 90 + 45)
        m.boite(0.560, 0.036, 0.036, laiton, at=(0.560 * math.cos(rad), 0.560 * math.sin(rad), 0.165), rot=(0, 0, i * 90 + 45), b=0)

    # Tablier sous plateau + grand plateau rond r = 1.200 (seg=24 multiple de 4 -> 2.40 × 2.40 exact)
    m.cyl(1.135, 0.085, noyer, at=(0, 0, 0.640), seg=24, b=0)
    # Bordure extérieure capitonnée bordeaux sombre (r = 1.200, haut à 0.805)
    m.tour(
        [
            (0, 0.720),
            (1.190, 0.720),
            (1.200, 0.755),
            (1.190, 0.798),
            (1.060, 0.805),
            (1.045, 0.768),
            (0, 0.768),
        ],
        cuir,
        seg=24,
    )
    # Tapis de jeu en feutre vert émeraude encastré dans le bord
    m.cyl(1.055, 0.022, feutre, at=(0, 0, 0.756), seg=24, b=0)
    # Filets dorés de mise autour du cylindre
    m.tore(0.965, 0.008, laiton, at=(0, 0, 0.780), seg=16, rond=4)
    m.tore(0.680, 0.008, laiton, at=(0, 0, 0.780), seg=16, rond=4)
    for i in range(12):
        a = i * 30
        rad = math.radians(a)
        m.boite(0.280, 0.012, 0.006, CREME, at=(0.822 * math.cos(rad), 0.822 * math.sin(rad), 0.780), rot=(0, 0, a), b=0)

    # Grand cylindre de roulette au centre (cuvette acajou, couronne rouge/noir, tourelle laiton -> z = 0.850)
    m.tour(
        [
            (0, 0.775),
            (0.490, 0.775),
            (0.495, 0.825),
            (0.445, 0.832),
            (0.390, 0.788),
            (0, 0.788),
        ],
        acajou,
        seg=20,
    )
    # Couronne des cases alternées rouge et noir
    for i in range(12):
        a = i * 30
        rad = math.radians(a)
        m.boite(0.110, 0.130, 0.016, ROUGE if i % 2 == 0 else FONTE, at=(0.310 * math.cos(rad), 0.310 * math.sin(rad), 0.794), rot=(0, 0, a), b=0)
    # Cône central bois et tourelle croix en laiton (haut exact = 0.850)
    m.tour([(0, 0.785), (0.245, 0.788), (0.055, 0.838), (0, 0.840)], BOIS, seg=12)
    m.cyl(0.036, 0.035, laiton, at=(0, 0, 0.815), seg=8, b=0)
    for a in (0, 90):
        m.boite(0.280, 0.018, 0.016, laiton, at=(0, 0, 0.842), rot=(0, 0, a), b=0)
