"""Morceaux communs aux personnages, dessinés dans la pose zéro (bras le long du corps) ; voir squelette.py."""

import math

from .forme import Peinture, Section as S, Volume, superellipse
from .squelette import colonne, membre

NOIR = Peinture(0x2C2C33, usure=0.2)
TISSU = Peinture(0x3B4252, usure=0.2)
SEMELLE = Peinture(0xF3E8DC, usure=0.1)
GANT = Peinture(0xF0E2D0, usure=0.1)
TEINTE = Peinture(0xF2F0F0, teinte=1, usure=0.0)
TEINTE_SOMBRE = Peinture(0x9A9A9A, teinte=1, usure=0.0)
CAGOULE = Peinture(0x26262E, usure=0)
BLANC = Peinture(0xFFFDF6, lueur=0.45, usure=0)
PUPILLE = Peinture(0x17111F, usure=0)
AMBRE = Peinture(0xFFD23F, usure=0)
METAL = Peinture(0xA9A4B8, brille=0.8)
PEAU = Peinture(0xE7AE86, usure=0)

TETE = Volume([
    S(1.375, 0.055, 0.060, 0.070, x=0.012), S(1.405, 0.112, 0.105, 0.098, x=0.008), S(1.455, 0.142, 0.134, 0.122), S(1.53, 0.152, 0.150, 0.150),
    S(1.60, 0.148, 0.150, 0.158), S(1.665, 0.122, 0.128, 0.138), S(1.708, 0.070, 0.075, 0.082), S(1.722, 0.012, 0.012, 0.012),
])


def jambes(m, tissu, r=1.0, ourlet=None):
    for c, s in (("g", 1), ("d", -1)):
        y = 0.092 * s
        v = Volume([S(0.82, 0.088 * r, 0.086 * r, 0.098 * r, y=y), S(0.70, 0.088 * r, 0.086 * r, 0.092 * r, y=y), S(0.56, 0.074 * r, 0.074 * r, 0.074 * r, y=y), S(0.44, 0.070 * r, 0.068 * r, 0.064 * r, y=y, x=0.004), S(0.30, 0.062 * r, 0.066 * r, 0.070 * r, y=y), S(0.17, 0.062 * r, 0.062 * r, 0.062 * r, y=y), S(0.135, 0.066 * r, 0.066 * r, 0.064 * r, y=y)])
        with m.lie(membre([(f"cuisse_{c}", 9), (f"tibia_{c}", 0.43)], 0.13)):
            m.volume(v, tissu, tranches=9, tour=12)
        if ourlet:
            with m.lie(f"tibia_{c}"):
                m.cyl(0.070 * r, 0.045, ourlet, at=(0, y, 0.118), seg=12, b=0.012)


def chaussures(m, dessus, semelle, detail, haut=0.0):
    for c, s in (("g", 1), ("d", -1)):
        y = 0.092 * s
        pied = lambda p, c=c: f"orteils_{c}" if p.x > 0.12 else f"pied_{c}"
        with m.lie(pied):
            forme = [(x + 0.05, y + z * (1.08 if x > 0.02 else 0.94)) for x, z in superellipse(0.138, 0.058, 2.7, 14 if m.fin else 10)]
            m.plaque(forme, 0.034, semelle, b=0.008)
            v = Volume([S(0.028, 0.132, 0.053, 0.082, y=y, x=0.048, n=2.6), S(0.062, 0.130, 0.056, 0.082, y=y, x=0.046, n=2.5), S(0.092, 0.088, 0.053, 0.076, y=y, x=0.030), S(0.122, 0.052, 0.050, 0.060, y=y, x=0.006), S(0.150 + haut, 0.054, 0.054, 0.056, y=y, x=-0.004)])
            m.volume(v, dessus, tranches=5, tour=12)
            if m.fin and detail:
                for i in range(2):
                    m.boite(0.014, 0.062, 0.010, detail, at=(0.092 - i * 0.026, y, 0.088 + i * 0.012), rot=(0, 28, 0), b=0.004)


def bras(m, tissu, gant, r=1.0, poignet=None):
    for c, s in (("g", 1), ("d", -1)):
        y = 0.175 * s
        v = Volume([S(1.262, 0.050 * r, 0.044 * r, y=y - 0.012 * s), S(1.225, 0.072 * r, 0.066 * r, y=y), S(1.12, 0.066 * r, 0.062 * r, y=y), S(0.985, 0.058 * r, 0.056 * r, y=y), S(0.88, 0.058 * r, 0.056 * r, y=y), S(0.79, 0.052 * r, 0.050 * r, y=y)])
        with m.lie(membre([(f"bras_{c}", 9), (f"avantbras_{c}", 0.98)], 0.11)):
            m.volume(v, tissu, tranches=8, tour=12)
        with m.lie(f"avantbras_{c}"):
            m.cyl(0.050 * r, 0.045, poignet or tissu, at=(0, y, 0.758), seg=12, b=0.012)
        with m.lie(f"main_{c}"):
            paume = Volume([S(0.765, 0.036, 0.030, y=y), S(0.735, 0.044, 0.030, y=y), S(0.695, 0.050, 0.029, y=y), S(0.665, 0.047, 0.026, y=y)])
            m.volume(paume, gant, tranches=3, tour=10, bouts=(0, 0.012))
            if m.fin:
                for x, l in ((0.031, 0.062), (0.0, 0.070), (-0.031, 0.060)):
                    m.tube([(x, y, 0.678), (x * 1.05, y - 0.004 * s, 0.678 - l * 0.6), (x * 1.0, y - 0.020 * s, 0.678 - l)], lambda t: 0.0185 - 0.005 * max(0, t - 0.6), gant, pas=2, rond=5)
            else:
                m.boite(0.092, 0.036, 0.075, gant, at=(0, y - 0.006 * s, 0.64), b=0.014)
            m.tube([(0.036, y - 0.004 * s, 0.728), (0.066, y - 0.016 * s, 0.700), (0.070, y - 0.022 * s, 0.668)], lambda t: 0.019 - 0.004 * t, gant, pas=2, rond=5)


def yeux(m, blanc, ecart=0.40, haut=1.548, rx=0.20, ry=0.040, regard=0.0):
    with m.lie("tete"):
        for s in (1, -1):
            m.applique(TETE, blanc, s * ecart - rx, s * ecart + rx, haut - ry, haut + ry, e=0.010, n=2.3, nu=6, nv=4)
            m.applique(TETE, PUPILLE, s * (ecart - 0.03) - 0.088, s * (ecart - 0.03) + 0.088, haut - 0.022 + regard, haut + 0.022 + regard, e=0.0145, n=2.1, nu=6, nv=4)
