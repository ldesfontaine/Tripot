"""
Palissade de chantier de la rue, 2,10 m de haut, 0,16 d'épaisseur : planches jointives, vraies affiches collées
(un coin décollé au plus), pieds lestés (qui débordent à ±0,23). Origine : au sol, au milieu ; la longueur va de
gauche à droite. Nœuds `l16`, `l20`, `l28` : 1,60, 2,00 et 2,80 m ; les autres longueurs du plan s'en tirent à 7 % près.
"""

import math
import random

import bmesh

from tripot.couleurs import ACIER_SOMBRE, BLANC, ROUGE
from tripot.forme import Modele, Peinture

TRIANGLES = 1800
BOIS = [Peinture(c, usure=0.55) for c in (0x8A6A45, 0x7A5B3B, 0x97764E, 0x6E5136)]
FOND = Peinture(0x2A2018, usure=0)
BETON = Peinture(0x8D8A84, usure=0.45)
SAC = Peinture(0x9B8B66, usure=0.2)
PAPIER = Peinture(0xE8DEC4, usure=0)
PAPIER_ALT = Peinture(0xDDD3BA, usure=0)
VERSO = Peinture(0xF3EDDD, usure=0)
ENCRES = [Peinture(c, usure=0) for c in (0xB84638, 0x2E587E, 0xD4A138, 0x2A2D32, 0x3D6E52)]
H = 2.10


def _rect(u0, v0, u1, v1):
    return [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]


def _disque(cu, cv, r, seg=12):
    return [(cu + r * math.cos(math.tau * i / seg), cv + r * math.sin(math.tau * i / seg)) for i in range(seg)]


def _coin_decolle(m, x0, y, z, l, h, cw, ch, s, face, e_p):
    """Petit coin supérieur replié sur lui-même le long de sa pliure, sans flotter ni baver."""
    rot = (90, 0, 90 if face > 0 else -90)
    cu, cv = s * l / 2, h / 2
    au, av = s * (l / 2 - cw), h / 2
    bu, bv = s * l / 2, h / 2 - ch
    du, dv = bu - au, bv - av
    t = ((cu - au) * du + (cv - av) * dv) / (du * du + dv * dv)
    hu, hv = au + t * du, av + t * dv
    # Pointe repliée vers l'intérieur de l'affiche et légèrement soulevée de 1,4 cm.
    tu, tv = hu + 0.92 * (hu - cu), hv + 0.92 * (hv - cv)
    w0 = e_p + 0.0005
    w1 = w0 + 0.0018
    lift = 0.014

    bm = bmesh.new()
    b0 = bm.verts.new((au, av, w0))
    b1 = bm.verts.new((bu, bv, w0))
    b2 = bm.verts.new((tu, tv, w0 + lift))
    f0 = bm.verts.new((au, av, w1))
    f1 = bm.verts.new((bu, bv, w1))
    f2 = bm.verts.new((tu, tv, w1 + lift))
    bm.faces.new([b0, b2, b1])
    bm.faces.new([f0, f1, f2])
    bm.faces.new([b0, b1, f1, f0])
    bm.faces.new([b1, b2, f2, f1])
    bm.faces.new([b2, b0, f0, f2])
    m.ajoute(bm, VERSO, at=(x0, y, z), rot=rot)


def affiche(m, y, z, l, h, face, graine, couche=0, coin=False):
    """Vraie affiche rectangulaire collée sur la face `face` (+1 devant, -1 derrière), au plus un coin décollé."""
    r = random.Random(graine)
    e_p = 0.0020
    e_i = 0.0014
    x = face * (0.0275 + couche * 0.0062)
    rot = (90, 0, 90 if face > 0 else -90)
    papier = PAPIER if graine % 2 == 0 else PAPIER_ALT

    s = 1 if graine % 2 == 0 else -1
    cw = min(l * 0.22, 0.115)
    ch = min(h * 0.16, 0.125)
    if coin:
        if s > 0:
            bord = [(-l / 2, -h / 2), (l / 2, -h / 2), (l / 2, h / 2 - ch), (l / 2 - cw, h / 2), (-l / 2, h / 2)]
        else:
            bord = [(-l / 2, -h / 2), (l / 2, -h / 2), (l / 2, h / 2), (-l / 2 + cw, h / 2), (-l / 2, h / 2 - ch)]
    else:
        bord = _rect(-l / 2, -h / 2, l / 2, h / 2)

    m.plaque(bord, e_p, papier, at=(x, y, z), rot=rot, b=0)
    if coin:
        _coin_decolle(m, x, y, z, l, h, cw, ch, s, face, e_p)

    # Motifs graphiques d'affiche (sans texte ni marque, sans triangle parasite), nettement décalés du papier.
    X = x + face * (e_p + 0.0005)
    v_max = (h / 2 - ch - 0.015) if coin else (h * 0.42)
    a, b = r.sample([ENCRES[0], ENCRES[1], ENCRES[2], ENCRES[4]], 2)
    encre = ENCRES[3]
    style = graine % 4

    if style == 0:
        # Affiche exposition : bandeau haut, cadre central + soleil rond, deux filets en bas.
        m.plaque(_rect(-l * 0.40, v_max - h * 0.15, l * 0.40, v_max), e_i, a, at=(X, y, z), rot=rot, b=0)
        m.plaque(_rect(-l * 0.38, -h * 0.18, l * 0.38, v_max - h * 0.19), e_i, b, at=(X, y, z), rot=rot, b=0)
        rad = min(l * 0.17, h * 0.11)
        m.plaque(_disque(l * 0.08, (v_max - h * 0.19 - h * 0.18) * 0.5, rad, 12), e_i, PAPIER, at=(X + face * 0.0016, y, z), rot=rot, b=0)
        for i, w in enumerate((0.36, 0.24)):
            m.plaque(_rect(-l * w, -h * (0.31 + i * 0.08), l * w, -h * (0.275 + i * 0.08)), e_i, encre, at=(X, y, z), rot=rot, b=0)
    elif style == 1:
        # Affiche concert : grand aplat coloré, deux barres contrastées, pied crème avec filets.
        m.plaque(_rect(-l * 0.41, -h * 0.14, l * 0.41, v_max), e_i, a, at=(X, y, z), rot=rot, b=0)
        m.plaque(_rect(-l * 0.32, v_max - h * 0.14, l * 0.32, v_max - h * 0.06), e_i, b, at=(X + face * 0.0016, y, z), rot=rot, b=0)
        m.plaque(_rect(-l * 0.24, -h * 0.04, l * 0.24, h * 0.04), e_i, PAPIER, at=(X + face * 0.0016, y, z), rot=rot, b=0)
        for i, w in enumerate((0.35, 0.22)):
            m.plaque(_rect(-l * w, -h * (0.28 + i * 0.09), l * w, -h * (0.245 + i * 0.09)), e_i, encre, at=(X, y, z), rot=rot, b=0)
    elif style == 2:
        # Affiche cinéma / soirée : fond sombre encadré, disque lumineux, bandeau bas coloré.
        m.plaque(_rect(-l * 0.40, -h * 0.20, l * 0.40, v_max), e_i, encre, at=(X, y, z), rot=rot, b=0)
        rad = min(l * 0.20, h * 0.13)
        m.plaque(_disque(-l * 0.06, (v_max - h * 0.20) * 0.52, rad, 12), e_i, b, at=(X + face * 0.0016, y, z), rot=rot, b=0)
        m.plaque(_rect(-l * 0.40, -h * 0.38, l * 0.40, -h * 0.25), e_i, a, at=(X, y, z), rot=rot, b=0)
    else:
        # Affiche municipale / galerie : deux panneaux colorés côte à côte entre deux filets sombres.
        m.plaque(_rect(-l * 0.40, v_max - h * 0.05, l * 0.40, v_max), e_i, encre, at=(X, y, z), rot=rot, b=0)
        m.plaque(_rect(-l * 0.40, -h * 0.18, -l * 0.04, v_max - h * 0.09), e_i, a, at=(X, y, z), rot=rot, b=0)
        m.plaque(_rect(l * 0.04, -h * 0.18, l * 0.40, v_max - h * 0.09), e_i, b, at=(X, y, z), rot=rot, b=0)
        for i, w in enumerate((0.38, 0.26)):
            m.plaque(_rect(-l * w, -h * (0.30 + i * 0.08), l * w, -h * (0.265 + i * 0.08)), e_i, encre, at=(X, y, z), rot=rot, b=0)


def lambeau(m, y, z, l, h, face, graine, couche=0):
    """Compatibilité : le coin décollé est désormais porté directement par `affiche(..., coin=True)`."""
    return None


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
        if L < 1.8:
            affiche(m, -0.30, 1.24, 0.58, 0.80, 1, graine, couche=0, coin=True)
            affiche(m, 0.28, 1.12, 0.50, 0.68, 1, graine + 1, couche=1, coin=False)
        elif L < 2.3:
            affiche(m, -0.44, 1.24, 0.60, 0.82, 1, graine, couche=0, coin=True)
            affiche(m, 0.18, 1.12, 0.52, 0.70, 1, graine + 1, couche=1, coin=False)
            affiche(m, 0.60, 1.38, 0.42, 0.56, 1, graine + 2, couche=2, coin=False)
        else:
            affiche(m, -0.78, 1.24, 0.64, 0.84, 1, graine, couche=0, coin=True)
            affiche(m, -0.04, 1.14, 0.58, 0.76, 1, graine + 1, couche=1, coin=False)
            affiche(m, 0.74, 1.26, 0.56, 0.78, 1, graine + 2, couche=0, coin=False)
        # Ruban de chantier, en haut, côté rue.
        k = int(L / 0.22)
        for i in range(k):
            m.boite(0.004, L / k * 0.98, 0.075, ROUGE if i % 2 else BLANC, at=(0.028, -L / 2 + L / k * (i + 0.5), 1.86), b=0, pied=True)
    return out
