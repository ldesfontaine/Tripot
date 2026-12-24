"""Statue classique Art déco de casino : piédestal marbre et figure drapée porte-flambeau en bronze patiné."""

import math

from tripot.couleurs import BOIS_SOMBRE, LAITON
from tripot.forme import Peinture, Section as S, Volume

TAILLE = (0.70, 0.70, 1.90)
TRIANGLES = 1500


def construire(m):
    marbre = Peinture(0xDDD2BE, usure=0.2)
    marbre_sombre = Peinture(0xC2B49B, usure=0.2)
    bronze = Peinture(0x7A6850, brille=0.55, usure=0.45)
    bronze_clair = Peinture(0x9E8866, brille=0.65, usure=0.4)
    or_laiton = LAITON

    # --- Piédestal en marbre chaud (z = 0 à 0.76, emprise exacte 0.70 × 0.70) ---
    m.boite(0.700, 0.700, 0.085, BOIS_SOMBRE, at=(0, 0, 0.000), b=0.010, pied=True)
    m.boite(0.620, 0.620, 0.085, marbre, at=(0, 0, 0.082), b=0.012, pied=True)
    m.boite(0.490, 0.490, 0.490, marbre, at=(0, 0, 0.165), b=0.014, pied=True)
    # Sur chaque face un panneau creusé, serti de laiton ; devant, un cartouche. Une gorge dorée sous la corniche.
    for rot_z in (0, 90, 180, 270):
        with m.pose(rot=(0, 0, rot_z)):
            m.boite(0.010, 0.370, 0.370, or_laiton, at=(0.246, 0, 0.410), b=0, sans="x-")
            m.boite(0.016, 0.345, 0.345, marbre_sombre, at=(0.248, 0, 0.410), b=0.006, sans="x-")
    m.plaque([(-0.110, -0.030), (0.110, -0.030), (0.125, 0.0), (0.110, 0.030), (-0.110, 0.030), (-0.125, 0.0)], 0.010, or_laiton, at=(0.256, 0, 0.410), rot=(90, 0, 90), b=0)
    m.boite(0.512, 0.512, 0.018, or_laiton, at=(0, 0, 0.632), b=0, pied=True)
    m.boite(0.580, 0.580, 0.075, marbre, at=(0, 0, 0.650), b=0.012, pied=True)
    m.cyl(0.240, 0.058, bronze, at=(0, 0, 0.720), seg=16, b=0.008)

    # --- Figure classique porte-flambeau sans ailes, silhouette lisible de partout ---
    # Drapé colonne sculpté, taille marquée, buste et épaules dégagées
    corps = Volume(
        [
            S(0.775, 0.185, 0.205, 0.185, n=2.4),
            S(0.950, 0.148, 0.168, 0.155, n=2.4),
            S(1.140, 0.118, 0.132, 0.122, n=2.4),
            S(1.260, 0.100, 0.116, 0.104, n=2.4),
            S(1.420, 0.116, 0.168, 0.112, n=2.5),
            S(1.500, 0.088, 0.125, 0.084, n=2.4),
            S(1.545, 0.052, 0.056, 0.052, n=2.2),
        ]
    )
    m.volume(corps, bronze, tranches=6, tour=12, bouts=(0, 0.015))

    # Plis du drapé, tout autour, et ceinture dorée
    for i in range(7):
        a = math.radians(-108 + 36 * i)
        c, s = math.cos(a), math.sin(a)
        m.tube([(0.100 * c, 0.112 * s, 1.235), (0.128 * c, 0.142 * s, 1.060), (0.178 * c, 0.198 * s, 0.790)], lambda t: 0.009 + 0.010 * t, bronze_clair if i % 2 else bronze, pas=2, rond=3)
    m.cyl(0.122, 0.036, or_laiton, at=(0, 0, 1.245), seg=14, b=0)

    # Tête classique bien dégagée + couronne de laurier dorée (z = 1.56 à 1.74)
    m.boule(0.084, bronze_clair, at=(0.010, 0, 1.635), ech=(1.04, 0.92, 1.18), seg=10)
    m.boule(0.064, bronze, at=(-0.038, 0, 1.645), ech=(1.0, 0.95, 1.05), seg=8)  # chignon classique au dos
    m.tore(0.080, 0.013, or_laiton, at=(0.008, 0, 1.675), rot=(0, -14, 0), seg=14, rond=4)

    # Bras droit (-Y) levé fièrement vers le haut et l'extérieur portant un flambeau doré (atteint z = 1.900 exact !)
    m.tube(
        [(0.010, -0.155, 1.445), (0.045, -0.235, 1.545), (0.055, -0.255, 1.715)],
        lambda t: 0.042 - 0.010 * t,
        bronze,
        pas=4,
        rond=6,
    )
    # Flambeau doré tenu dans la main droite (manche + coupelle + flamme sculptée atteignant z = 1.900)
    m.cyl(0.018, 0.140, or_laiton, at=(0.055, -0.255, 1.660), r2=0.048, seg=10, b=0)
    m.tour(
        [(0, 1.790), (0.056, 1.795), (0.048, 1.835), (0.022, 1.878), (0, 1.900)],
        or_laiton,
        at=(0.055, -0.255, 0),
        seg=10,
    )

    # Bras gauche (+Y) nettement écarté du buste tenant une couronne dorée (lecture très nette sous tous les angles)
    m.tube(
        [(0.010, 0.155, 1.445), (0.040, 0.248, 1.320), (0.125, 0.195, 1.245)],
        lambda t: 0.042 - 0.010 * t,
        bronze,
        pas=4,
        rond=6,
    )
    m.tore(0.074, 0.015, or_laiton, at=(0.135, 0.195, 1.235), rot=(14, 72, 18), seg=12, rond=4)
