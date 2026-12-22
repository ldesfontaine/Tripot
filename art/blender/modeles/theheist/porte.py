"""
Porte à deux vantaux : ouverture de 1,60 × 2,40 m, mur de 0,30 m. Origine : au sol, au milieu de l'ouverture ; l'avant
(+x) est le dehors, les vantaux s'ouvrent vers l'intérieur. Nœuds `fermee`, `ouverte`, `verrouillee` (barre, cadenas,
voyant rouge des deux côtés), `enfoncee` (un vantail arraché et couché dans l'embrasure, gâche éclatée, débris).

Les vantaux sont teintés : la couleur d'instance du jeu donne celle du lieu (sans elle, peinture blanc cassé).
"""

from tripot.couleurs import ACIER, ACIER_SOMBRE, LAITON
from tripot.forme import Modele, Peinture

TRIANGLES = 1800
VANTAIL = Peinture(0xD9D4CA, teinte=1.0, usure=0.25)
CADRE = Peinture(0x3B3F45, usure=0.45)
ECHARDE = Peinture(0xD2A36C, usure=0.2)
ROUGE = Peinture(0xE8402F, lueur=2.6, usure=0)

MO, H = 0.80, 2.40
D, DH = 0.07, 0.10  # montants et linteau
VL = MO - D - 0.004
VH = H - DH - 0.03
E = 0.056


def dormant(m, eclate=False):
    for s in (1, -1):
        casse = eclate and s > 0
        for z0, z1 in (((0, 0.92), (1.22, H - DH)) if casse else ((0, H - DH),)):
            m.boite(0.30, D, z1 - z0, CADRE, at=(0, s * (MO - D / 2), z0), b=0.012, pied=True)
        if casse:
            # La gâche arrachée : le montant ouvert jusqu'au bois clair, en esquilles.
            m.boite(0.20, D * 0.45, 0.32, ECHARDE, at=(-0.02, MO - D * 0.22, 0.91), b=0, pied=True)
            for z, x, h, a in ((0.92, 0.10, 0.20, 16), (0.93, -0.06, 0.13, -12), (1.21, 0.06, -0.18, -14), (1.20, -0.09, -0.11, 18)):
                m.plaque([(-0.03, 0), (0.03, 0), (0.005, abs(h))], 0.02, ECHARDE, at=(x, MO - D, z), rot=(90 if h > 0 else -90, a, 90), b=0)
    m.boite(0.30, 2 * (MO - D), DH, CADRE, at=(0, 0, H - DH), b=0.012, pied=True)
    m.boite(0.26, 2 * (MO - D), 0.014, ACIER_SOMBRE, at=(0, 0, 0), b=0.004, pied=True)


def paumelles(m, s):
    for z in (0.24, 1.18, 2.02):
        m.cyl(0.018, 0.13, ACIER, at=(-E / 2 - 0.006, s * (MO - D - 0.004), z), seg=8, b=0)


def vantail(m, s, poignee=True):
    """Gond à y = 0, z = 0 ; le vantail va vers -s · y."""
    y = lambda d: -s * d
    m.boite(E, VL, VH, VANTAIL, at=(0, y(VL / 2), 0), b=0.008, pied=True)
    for x in (E / 2 + 0.006, -E / 2 - 0.006):
        for z, h in ((0.32, 0.62), (1.22, 0.86)):
            m.boite(0.014, VL - 0.22, h, VANTAIL, at=(x, y(VL / 2), z), b=0.006, pied=True)
        m.boite(0.008, VL - 0.04, 0.20, ACIER_SOMBRE, at=(x * 0.92, y(VL / 2), 0.04), b=0, pied=True)
        if poignee:
            m.boite(0.012, 0.07, 0.26, ACIER, at=(x, y(VL - 0.07), 0.95), b=0.004, pied=True)
            m.boite(0.045, 0.03, 0.03, ACIER, at=(x * 1.9, y(VL - 0.07), 1.08), b=0.006)
            m.boite(0.026, 0.14, 0.028, ACIER, at=(x * 2.6, y(VL - 0.125), 1.08), b=0.006)


def monte(m, s, angle=0.0, **k):
    """Vantail posé dans son dormant, ouvert de `angle` degrés vers l'intérieur."""
    with m.pose((-E / 2 if angle else 0, s * (MO - D - 0.002), 0.018), (0, 0, -s * angle)):
        vantail(m, s, **k)


def noeuds():
    out = {n: Modele(ombre=0.2, sol=n == "enfoncee") for n in ("fermee", "ouverte", "verrouillee", "enfoncee")}

    f = out["fermee"]
    dormant(f)
    for s in (1, -1):
        paumelles(f, s)
        monte(f, s, poignee=s > 0)

    o = out["ouverte"]
    dormant(o)
    for s, a in ((1, 100), (-1, 86)):
        paumelles(o, s)
        monte(o, s, a, poignee=s > 0)

    v = out["verrouillee"]
    dormant(v)
    for s in (1, -1):
        paumelles(v, s)
        monte(v, s, poignee=False)
    for x in (1, -1):
        # Barre en travers sur ses étriers, cadenas au milieu, boîtier à voyant au linteau.
        v.boite(0.040, 1.52, 0.11, ACIER_SOMBRE, at=(x * 0.095, 0, 1.11), b=0.012)
        for y in (-0.66, -0.20, 0.20, 0.66):
            v.boite(0.085, 0.055, 0.16, ACIER, at=(x * 0.072, y, 1.11), b=0.008)
        v.boite(0.055, 0.15, 0.12, LAITON, at=(x * 0.14, 0, 0.93), b=0.016)
        v.tore(0.048, 0.013, ACIER, at=(x * 0.14, 0, 0.99), rot=(90, 0, 90), arc=(0, 180), seg=12, rond=4)
        v.boite(0.045, 0.40, 0.17, CADRE, at=(x * 0.125, 0, H - 0.18), b=0.012)
        v.boite(0.014, 0.28, 0.075, ROUGE, at=(x * 0.152, 0, H - 0.18), b=0)

    e = out["enfoncee"]
    dormant(e, eclate=True)
    paumelles(e, -1)
    monte(e, -1, 68, poignee=False)
    # Le vantail de gauche a sauté de ses paumelles : il est resté en travers, vrillé, le coin au sol.
    for z in (0.24, 1.18):
        e.cyl(0.018, 0.07, ACIER, at=(-E / 2 - 0.006, MO - D - 0.004, z), rot=(14, -20, 0), seg=8, b=0)
    with e.pose((-0.17, 0.62, 0.33), (27, -9, -24)):
        vantail(e, 1)
        # La trace du bélier : le bois mis à nu autour de la serrure, et les fentes qui en partent.
        for k, x in enumerate((E / 2 + 0.016, -E / 2 - 0.016)):
            e.plaque([(-0.045, -0.10), (0.01, -0.05), (0.05, -0.085), (0.035, 0.01), (0.075, 0.05), (0.015, 0.055), (0.01, 0.13), (-0.02, 0.05), (-0.05, 0.02)], 0.004, ECHARDE, at=(x - 0.002, -VL + 0.12, 1.12), rot=(90, 0, 90), b=0)
            # Le fil du bois a cédé de haut en bas : de longues esquilles claires, pas des traits.
            for y0, z0, h, w, a in ((-VL + 0.11, 1.20, 0.36, 0.022, 4), (-VL + 0.17, 1.13, -0.34, 0.018, -6), (-VL + 0.07, 1.06, -0.22, 0.014, 7), (-VL + 0.19, 1.15, 0.20, 0.012, -11)):
                e.plaque([(-w, 0), (w, 0), (w * 0.3, abs(h) * 0.55), (w * 0.9, abs(h))], 0.003 + 0.0006 * k, ECHARDE, at=(x - 0.0015, y0, z0), rot=(90 if h > 0 else -90, a if h > 0 else -a, 90), b=0)
    for x, y, a, l in ((0.02, 0.30, 25, 0.34), (-0.30, 0.55, 110, 0.22), (0.26, 0.10, 70, 0.16), (-0.42, -0.12, 160, 0.28), (0.18, 0.62, 140, 0.12), (-0.55, 0.20, 40, 0.14)):
        e.plaque([(-l / 2, -0.022), (l / 2, 0), (-l / 2 + 0.05, 0.026)], 0.016, ECHARDE, at=(x, y, 0), rot=(0, 0, a), b=0)
    e.boite(0.10, 0.07, 0.035, ACIER, at=(-0.22, 0.34, 0.018), rot=(0, 0, 35), b=0.006)
    return out
