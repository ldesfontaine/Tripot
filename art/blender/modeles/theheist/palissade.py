"""
Palissade de chantier de la rue, 2,10 m de haut, 0,16 d'épaisseur : planches jointives, affiches déchirées, pieds
lestés (qui débordent à ±0,23). Origine : au sol, au milieu ; la longueur va de gauche à droite. Nœuds `l16`, `l20`,
`l28` : 1,60, 2,00 et 2,80 m ; les autres longueurs du plan s'en tirent à 7 % près.
"""

import math
import random

from tripot.couleurs import ACIER_SOMBRE, BLANC, ROUGE
from tripot.forme import Modele, Peinture

TRIANGLES = 1800
BOIS = [Peinture(c, usure=0.55) for c in (0x8A6A45, 0x7A5B3B, 0x97764E, 0x6E5136)]
FOND = Peinture(0x2A2018, usure=0)
BETON = Peinture(0x8D8A84, usure=0.45)
SAC = Peinture(0x9B8B66, usure=0.2)
PAPIER = Peinture(0xE4D9BF, usure=0)
VERSO = Peinture(0xF2ECDD, usure=0)
COLLE = Peinture(0x6B5A40, usure=0)
ENCRES = [Peinture(c, usure=0) for c in (0xC4473A, 0x2F5D86, 0xD9A62E, 0x2E2B2A, 0x4C7A58)]
H = 2.10


def affiche(m, y, z, l, h, face, graine, couche=0):
    """Papier déchiré collé sur la face `face` (+1 devant, -1 derrière), imprimé de blocs de couleur."""
    r = random.Random(graine)
    j = lambda: r.uniform(-0.035, 0.035)
    bord = [(-l / 2, -h / 2 + j()), (-l * 0.15, -h / 2 + j()), (l * 0.2, -h / 2 + 0.07 + j()), (l / 2, -h / 2 + j()), (l / 2 + j(), h * 0.1), (l / 2, h / 2), (l * 0.1, h / 2 + j()), (-l * 0.12, h / 2 - 0.11 + j()), (-l / 2, h / 2 + j()), (-l / 2 + 0.02 + j(), 0.0)]
    x = face * (0.0262 + couche * 0.004)
    rot = (90, 0, 90 if face > 0 else -90)
    m.plaque(bord, 0.0016, PAPIER, at=(x, y, z), rot=rot, b=0)
    a, b = r.sample(ENCRES, 2)
    X = x + face * 0.0017
    m.plaque([(-l * 0.40, h * 0.16), (l * 0.38, h * 0.18), (l * 0.37, h * 0.38), (-l * 0.39, h * 0.36)], 0.0012, a, at=(X, y, z), rot=rot, b=0)
    k = min(l, h) * 0.20
    n = r.choice((3, 4, 6, 10))
    a0 = r.uniform(0, math.tau)
    forme = [((1.0 if n < 10 or i % 2 == 0 else 0.5) * math.cos(a0 + math.tau * i / n), (1.0 if n < 10 or i % 2 == 0 else 0.5) * math.sin(a0 + math.tau * i / n)) for i in range(n)]
    m.plaque([(k * 1.15 * u, k * 1.15 * v - h * 0.08) for u, v in forme], 0.0012, b, at=(X, y, z), rot=rot, b=0)
    for i, w in enumerate((0.34, 0.24)):
        m.plaque([(-l * w, -h * 0.30 - i * h * 0.09), (l * w, -h * 0.30 - i * h * 0.09), (l * w, -h * 0.26 - i * h * 0.09), (-l * w, -h * 0.26 - i * h * 0.09)], 0.0012, ENCRES[3], at=(X, y, z), rot=rot, b=0)


def lambeau(m, y, z, l, h, face, graine, couche=0):
    """Le coin arraché qui pend : on voit le dos du papier et, dessous, la colle sale."""
    r = random.Random(graine + 50)
    s = r.choice((-1, 1))
    x = face * (0.0300 + couche * 0.004)
    rot = (90, 0, 90 if face > 0 else -90)
    m.plaque([(0, 0), (-s * l * 0.42, 0), (-s * l * 0.20, -h * 0.13), (0, -h * 0.36)], 0.0012, COLLE, at=(x, y + s * l / 2 * face, z + h / 2), rot=rot, b=0)
    m.plaque([(-s * l * 0.42, 0), (-s * l * 0.30, -h * 0.34), (-s * l * 0.20, -h * 0.13)], 0.0016, VERSO, at=(x + face * 0.008, y + s * l / 2 * face, z + h / 2), rot=(90, 7 * s, 90 if face > 0 else -90), b=0)


def pied(m, y):
    m.boite(0.46, 0.13, 0.11, BETON, at=(0, y, 0), b=0.020, pied=True)
    m.boite(0.17, 0.30, 0.11, SAC, at=(-0.13, y, 0.10), b=0.045, pied=True)
    m.boite(0.15, 0.26, 0.09, SAC, at=(0.13, y * 0.985, 0.11), rot=(0, 0, 9), b=0.040, pied=True)


def palissade(m, L, graine):
    r = random.Random(graine)
    n = round(L / 0.20)
    w = L / n
    for i in range(n):
        y = -L / 2 + w * (i + 0.5)
        h = H - r.uniform(0.0, 0.09) if 0 < i < n - 1 else H
        m.boite(0.034, w - 0.006, h - 0.05, BOIS[r.randrange(4)], at=(0.008, y, 0.05), b=0.006, pied=True)
    # Un voile derrière les joints : on ne voit pas au travers.
    m.boite(0.006, L - 0.04, H - 0.20, FOND, at=(-0.011, 0, 0.08), b=0, pied=True)
    for z in (0.30, 1.05, 1.80):
        m.boite(0.040, L - 0.02, 0.085, BOIS[3], at=(-0.032, 0, z), b=0.008, pied=True)
    for s in (1, -1):
        m.boite(0.070, 0.070, H - 0.02, ACIER_SOMBRE, at=(-0.045, s * (L / 2 - 0.09), 0), b=0.008, pied=True)
        pied(m, s * (L / 2 - 0.09))


def noeuds():
    out = {}
    for nom, L, graine in (("l16", 1.6, 4), ("l20", 2.0, 9), ("l28", 2.8, 2)):
        m = out[nom] = Modele(ombre=0.3)
        palissade(m, L, graine)
        affiche(m, -L * 0.20, 1.30, 0.62, 0.88, 1, graine)
        affiche(m, L * 0.18, 1.14, 0.50, 0.70, 1, graine + 1, couche=1)
        lambeau(m, -L * 0.20, 1.30, 0.62, 0.88, 1, graine)
        if L > 1.8:
            affiche(m, L * 0.33, 1.52, 0.36, 0.46, 1, graine + 2, couche=2)
        # Ruban de chantier, en haut, côté rue.
        k = int(L / 0.22)
        for i in range(k):
            m.boite(0.004, L / k * 0.98, 0.075, ROUGE if i % 2 else BLANC, at=(0.028, -L / 2 + L / k * (i + 0.5), 1.86), b=0, pied=True)
    return out
