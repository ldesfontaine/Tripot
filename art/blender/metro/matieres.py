"""
Les matières du métro : huit feuilles, avec les outils et le format de celles du casino (salle/matieres.py), et quatre qu'il lui emprunte.
    sh art/blender/metro.sh matieres [feuille…]
Écrit /atelier/images/<feuille>-<512|1024>.webp, <feuille>-g-<…>.webp et metro.json.
"""
import json
import math
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent.parent / "salle"))
from matieres import N, SORTIE, U, V, Bois, bruit, creux, ecrit, flou, hexa, marche, mele, profil  # noqa: E402

UN = np.ones((N, N, 1))


def faience():
    """Carreaux de faïence blanche biseautés, 15 × 7,5 cm, émail craquelé, joints gris. 1,2 × 0,9 m."""
    c = (1.2, 0.9)
    nx, ny = 8, 12
    j = np.floor(V * ny).astype(int)
    u = U * nx + (j % 2) * 0.5
    i = np.floor(u).astype(int) % nx
    x, y = (u % 1 - 0.5) * 0.15, (V * ny % 1 - 0.5) * 0.075
    r = np.random.default_rng(40).random((ny, nx, 4))[j, i]
    d = np.minimum(0.075 - np.abs(x), 0.0375 - np.abs(y))
    # Un biseau franc d'un centimètre, un plat au milieu, et chaque carreau un peu de travers.
    h = profil(d, [(-0.01, 0), (0.0012, 0), (0.0022, 0.0022), (0.0115, 0.0068), (0.0125, 0.0070), (0.05, 0.0070)])
    h = h + 0.010 * (x * (r[..., 0] - 0.5) + y * (r[..., 1] - 0.5)) * (d > 0.0016) + 0.00004 * bruit(20, 3, 1)
    joint = marche(0.0024, 0.0012, d)
    casse = (r[..., 3] > 0.965) * marche(-0.3, 0.3, bruit(9, 3, 2))
    couleur = mele(hexa(0xCFC8B6) * UN, hexa(0xEDE8DA) * UN, 0.3 + 0.7 * r[..., 2])
    craquele = np.exp(-np.abs(bruit(26, 2, 3)) / 0.03) * marche(0.2, 1.6, bruit(3, 3, 4))
    couleur = mele(couleur, hexa(0x7C7060) * UN, 0.30 * craquele)
    couleur = mele(couleur, hexa(0x8A6B50) * UN, 0.8 * casse)
    couleur = mele(couleur, hexa(0x5B554C) * UN, joint)
    # La suie des rames se pose dans les joints et coule.
    suie = marche(0.2, 2.2, bruit(3, 4, 5, (2.4, 0.5)))
    couleur = mele(couleur, hexa(0x3A332B) * UN, 0.32 * suie + 0.25 * joint)
    ao = creux(h, c, (0.002, 0.005, 0.012), 0.8)
    return couleur, h - 0.004 * casse, np.clip(0.10 + 0.55 * joint + 0.25 * suie + 0.5 * casse + 0.10 * craquele, 0.06, 1), ao, 0 * U, c


def tole():
    """Tôle rivetée, laquée puis repeinte : un panneau par feuille, une ligne de rivets au bord, rouille aux joints. Claire, à teinter. 1,2 × 0,9 m."""
    c = (1.2, 0.9)
    x, y = U * 1.2, V * 0.9
    d = np.minimum(np.minimum(x, 1.2 - x), np.minimum(y, 0.9 - y))
    h = -0.003 * marche(0.004, 0.0015, d) + 0.0006 * bruit(3, 3, 11)
    riv = np.zeros((N, N))
    pas = 0.06
    for axe, bord, long_ in ((x, y, 0.9), (y, x, 1.2)):
        for b in (0.022, long_ - 0.022):
            q = (axe / pas) % 1 - 0.5
            riv = np.maximum(riv, np.sqrt(np.clip(1 - ((q * pas) ** 2 + (bord - b) ** 2) / 0.0065 ** 2, 0, 1)))
    h = h + 0.0034 * riv
    ao = creux(h, c, (0.003, 0.008, 0.02), 1.0)
    e = marche(2.75, 2.95, bruit(18, 5, 12) + 1.1 * marche(0.03, 0.0, d) + 0.5 * marche(0.15, 0.0, V) + 0.6 * bruit(3, 3, 13))
    coul = marche(0.4, 2.2, bruit(5, 4, 14, (3.0, 0.35)))
    couleur = mele(hexa(0xD3CEC4) * UN, hexa(0xE8E4DC) * UN, np.clip(0.5 + 0.2 * bruit(4, 4, 15), 0, 1))
    couleur = mele(couleur, hexa(0x6E5B48) * UN, 0.28 * coul + 0.45 * np.clip(1 - ao, 0, 1))
    couleur = mele(couleur, hexa(0x5A3320) * (1 + 0.2 * bruit(60, 2, 16)[..., None]), e)
    return couleur, h - 0.0004 * e, np.clip(0.26 + 0.14 * coul + 0.5 * e + 0.04 * bruit(9, 3, 17), 0.1, 1), ao, 0 * U, c


def granito():
    """Granito poli par les pas : éclats de marbre dans un ciment sombre, baguettes de laiton. 1,6 m."""
    c = (1.6, 1.6)
    n = 46
    r = np.random.default_rng(60).random((n, n, 5))
    best, second, ident = np.full((N, N), 9.0), np.full((N, N), 9.0), np.zeros((N, N, 2), int)
    gu, gv = U * n, V * n
    for a in (-1, 0, 1):
        for b in (-1, 0, 1):
            i, j = np.floor(gu).astype(int) + a, np.floor(gv).astype(int) + b
            q = r[j % n, i % n]
            d = np.hypot(gu - i - q[..., 0], gv - j - q[..., 1])
            pres = d < best
            second = np.where(pres, best, np.minimum(second, d))
            ident = np.where(pres[..., None], np.stack([j % n, i % n], -1), ident)
            best = np.where(pres, d, best)
    q = r[ident[..., 0], ident[..., 1]]
    eclat = marche(0.10, 0.16, second - best) * (q[..., 2] > 0.18)
    tons = [0xB8A98E, 0x8A7D6B, 0x5E564E, 0xA8603F, 0xD8CDB6]
    couleur = np.stack([np.take([hexa(t)[k] for t in tons], (q[..., 3] * 5).astype(int)) for k in range(3)], -1) * (0.8 + 0.4 * q[..., 4:5])
    couleur = mele(hexa(0x4A443D) * UN, couleur, eclat)
    fil = np.minimum(np.minimum(U, 1 - U), np.minimum(V, 1 - V)) * 1.6 < 0.004
    couleur = mele(couleur, hexa(0xC79A4C) * UN, fil * 1.0)
    use = marche(-0.2, 1.8, bruit(3, 4, 21))
    couleur = couleur * (1 - 0.28 * use)[..., None]
    return couleur, 0.00004 * bruit(60, 2, 22), 0.24 + 0.30 * use, 0 * U + 1, fil * 1.0, c


def lattes():
    """Lattes de banquette, chêne verni, vis de laiton, intervalles noirs. 0,6 m, dix lattes couchées."""
    c = (0.6, 0.6)
    b = Bois("black_walnut_veneer_01", teinte=0x8A5A30, contraste=1.2)
    y = V * 10 % 1 - 0.5
    j = np.floor(V * 10).astype(int)
    d = (0.5 - np.abs(y)) * 0.06
    h = profil(d, [(-0.01, 0), (0.0035, 0), (0.006, 0.010), (0.011, 0.0135), (0.03, 0.0145)])
    dec = np.random.default_rng(70).random(10)[j]
    couleur = b(U * 0.6 + dec * 3, V * 0.6 + dec) * (0.82 + 0.36 * dec)[..., None]
    q = np.hypot((U - 0.5) * 0.6, y * 0.06)
    vis = q < 0.005
    couleur = mele(couleur, hexa(0x0E0B09) * UN, marche(0.006, 0.0035, d))
    couleur = mele(couleur, hexa(0xC79A4C) * UN, vis * 1.0)
    use = marche(0.0, 2.0, bruit(4, 4, 31, (2, 0.7)))
    couleur = mele(couleur, hexa(0xA98358) * UN, 0.35 * use * (d > 0.008))
    ao = creux(h, c, (0.003, 0.008, 0.016), 1.1)
    return couleur * (0.4 + 0.6 * ao)[..., None], h, 0.24 + 0.22 * use, ao, vis * 1.0, c


def ballast():
    """Cailloux de la voie, noirs de graisse au milieu. 1,2 m."""
    c = (1.2, 1.2)
    n = 26
    r = np.random.default_rng(80).random((n, n, 5))
    gu, gv = U * n, V * n
    h, t = np.zeros((N, N)), np.zeros((N, N))
    for a in (-1, 0, 1):
        for b in (-1, 0, 1):
            i, j = np.floor(gu).astype(int) + a, np.floor(gv).astype(int) + b
            q = r[j % n, i % n]
            x, y = gu - i - q[..., 0], gv - j - q[..., 1]
            w = q[..., 2] * math.pi
            x, y = x * np.cos(w) + y * np.sin(w), y * np.cos(w) - x * np.sin(w)
            k = 0.022 + 0.018 * q[..., 3] - 0.05 * np.maximum(np.abs(x) + 0.35 * np.abs(y), 0.95 * np.abs(y)) + 0.008 * x * (q[..., 4] - 0.5)
            t = np.where(k > h, q[..., 4], t)
            h = np.maximum(h, k)
    ao = creux(h, c, (0.006, 0.014, 0.03), 1.3)
    couleur = mele(hexa(0x3A3530) * UN, hexa(0x877D70) * UN, t) * (0.25 + 0.75 * ao)[..., None]
    gras = marche(0.0, 1.6, bruit(2, 3, 41))
    return couleur * (1 - 0.55 * gras)[..., None], flou(h, 0.8), 0.85 - 0.35 * gras, ao, 0 * U, c


def gres():
    """Grès flammé, brun miel : des briques moulurées, l'émail s'amincit et blondit aux arêtes. 1,2 × 0,6 m."""
    c = (1.2, 0.6)
    nx, ny = 4, 4
    j = np.floor(V * ny).astype(int)
    u = U * nx + (j % 2) * 0.5
    i = np.floor(u).astype(int) % nx
    x, y = (u % 1 - 0.5) * 0.30, (V * ny % 1 - 0.5) * 0.15
    r = np.random.default_rng(90).random((ny, nx, 3))[j, i]
    d = np.minimum(0.15 - np.abs(x), 0.075 - np.abs(y))
    h = profil(d, [(-0.01, 0), (0.001, 0), (0.003, 0.004), (0.014, 0.010), (0.016, 0.0085), (0.022, 0.0085), (0.03, 0.0105), (0.2, 0.0115)]) + 0.0003 * bruit(8, 3, 91)
    joint = marche(0.0024, 0.001, d)
    ao = creux(h, c, (0.003, 0.007, 0.015), 1.0)
    vif = np.exp(-((d - 0.014) / 0.0025) ** 2)
    couleur = mele(hexa(0x5A3019) * UN, hexa(0x8A5228) * UN, np.clip(0.35 + 0.5 * r[..., 0] + 0.18 * bruit(5, 4, 92), 0, 1))
    couleur = mele(couleur, hexa(0xC08A4A) * UN, 0.55 * vif + 0.16 * marche(0.8, 2.0, bruit(14, 3, 93)))
    couleur = mele(couleur, hexa(0x2A1D14) * UN, 0.9 * joint)
    return couleur * (0.55 + 0.45 * ao)[..., None], h, np.clip(0.14 + 0.5 * joint + 0.06 * bruit(6, 3, 94), 0.08, 1), ao, 0 * U, c


def beton():
    """Béton brut de planches, claire pour être teintée : lits de 20 cm, trous de banche, salpêtre et coulures. 2,4 m."""
    c = (2.4, 2.4)
    j = np.floor(V * 12).astype(int)
    y = (V * 12 % 1 - 0.5) * 0.2
    r = np.random.default_rng(100).random((12, 3))[j]
    d = 0.1 - np.abs(y)
    fil = bruit(60, 3, 101, (0.12, 2.0))
    h = 0.004 * (r[..., 0] - 0.5) - 0.0022 * marche(0.004, 0.001, d) + 0.0005 * fil + 0.0008 * bruit(7, 3, 102)
    trous = np.zeros((N, N))
    for a in (0.25, 0.75):
        for b in (1.5 / 12, 7.5 / 12):
            trous = np.maximum(trous, marche(0.017, 0.013, np.hypot((U - a) * 2.4, (V - b) * 2.4)))
    h = h - 0.008 * trous
    ao = creux(h, c, (0.003, 0.010, 0.03), 1.1)
    coul = bruit(9, 4, 103, (2.6, 0.2))
    couleur = mele(hexa(0x9C978C) * UN, hexa(0xC9C4B8) * UN, np.clip(0.45 + 0.25 * bruit(3, 5, 104) + 0.25 * (r[..., 1] - 0.5) + 0.05 * fil, 0, 1))
    couleur = mele(couleur, hexa(0x5A5248) * UN, 0.45 * marche(0.5, 2.0, coul) + 0.35 * np.clip(1 - ao, 0, 1))
    couleur = mele(couleur, hexa(0xE4DFD2) * UN, 0.5 * marche(1.2, 2.4, bruit(4, 5, 105)))
    couleur = mele(couleur, hexa(0x2C2823) * UN, 0.8 * trous)
    return couleur, h, np.clip(0.78 + 0.06 * bruit(10, 3, 106) - 0.12 * marche(0.8, 2.0, coul), 0.4, 1), ao, 0 * U, c


#: Une case d'affiche : 0,60 de large sur 0,80. Quatre par rangée, deux rangées.
def affiches():
    """Huit affiches de papier marouflé, sans un mot : soleil, voile, montagne, phare, éventail, oiseau, lune, arbre. 2,4 × 1,6 m."""
    c = (2.4, 1.6)
    i, j = np.floor(U * 4).astype(int) % 4, np.floor(V * 2).astype(int) % 2
    x, y = (U * 4 % 1 - 0.5) * 0.60, (V * 2 % 1 - 0.5) * 0.80
    n = i + 4 * j
    p = lambda h_: hexa(h_) * UN
    doux = lambda d: marche(0.0012, -0.0012, d)
    disque = lambda a, b, q: doux(np.hypot(x - a, y - b) - q)
    ENCRE, CREME, ROUGE, OCRE, BLEU, BRUN, ROSE = 0x1D1B22, 0xE9DCBE, 0xA8341F, 0xD39A3C, 0x2E4A68, 0x6B4226, 0xC97F63
    fonds = [OCRE, CREME, ROSE, BLEU, CREME, ROUGE, ENCRE, OCRE]
    couleur = np.stack([np.take([hexa(q)[k] for q in fonds], n) for k in range(3)], -1)
    angle = np.arctan2(y + 0.10, x)

    def pose(k, m, teinte):
        nonlocal couleur
        couleur = mele(couleur, p(teinte), m * (n == k))
    # 0 : un soleil levant et ses rayons.
    pose(0, doux(-(np.cos(angle * 18))) * (y > -0.10), 0xE7BE6A)
    pose(0, disque(0, -0.10, 0.155), ROUGE)
    pose(0, doux(y + 0.10), BRUN)
    pose(0, doux(np.abs(y + 0.20 + 0.014 * np.sin(x * 26)) - 0.012) + doux(np.abs(y + 0.28 + 0.014 * np.sin(x * 26 + 2)) - 0.010), OCRE)
    # 1 : une voile sur trois vagues.
    pose(1, doux(np.maximum(np.maximum(-(x + 0.02), y - 0.24 + 1.7 * (x + 0.02)), -(y + 0.10))), ROUGE)
    pose(1, doux(np.maximum(np.maximum(x + 0.035, y - 0.16 - 2.0 * (x + 0.035)), -(y + 0.10))), OCRE)
    pose(1, doux(np.maximum(np.abs(x) - 0.17 - 0.4 * (y + 0.13), np.abs(y + 0.135) - 0.022)), ENCRE)
    for q in range(3):
        pose(1, doux(y + 0.17 + 0.07 * q + 0.018 * np.sin(x * 21 + q * 2)), [0x4C6C88, BLEU, 0x1F3448][q])
    # 2 : deux montagnes.
    pose(2, disque(0.12, 0.17, 0.07), CREME)
    pose(2, doux(y + 0.02 - 0.24 + 1.1 * np.abs(x + 0.08)), BRUN)
    pose(2, doux(np.maximum(y + 0.02 - 0.24 + 1.1 * np.abs(x + 0.08), -(y - 0.13 - 0.02 * np.abs((x * 40) % 2 - 1)))), CREME)
    pose(2, doux(y + 0.17 - 0.20 + 0.8 * np.abs(x - 0.14)), ENCRE)
    # 3 : un phare et son faisceau.
    pose(3, doux(np.abs(y - 0.17) - 0.02 - 0.22 * np.abs(x)) * (x < 0.0), 0xE7C878)
    pose(3, doux(np.maximum(np.abs(x) - 0.045 + 0.05 * (y + 0.05), np.abs(y + 0.08) - 0.22)), CREME)
    pose(3, doux(np.maximum(np.abs(x) - 0.045 + 0.05 * (y + 0.05), np.abs((y + 0.30) % 0.147 - 0.073) - 0.036)) * (np.abs(y + 0.08) < 0.22), ROUGE)
    pose(3, doux(np.maximum(np.abs(x) - 0.05, np.abs(y - 0.17) - 0.032)), OCRE)
    pose(3, doux(y + 0.27 - 0.05 * np.cos(x * 9)), ENCRE)
    # 4 : un éventail.
    q, w = np.hypot(x, y + 0.20), np.arctan2(y + 0.20, x)
    pose(4, doux(np.abs(q - 0.27) - 0.13) * (np.abs(w - math.pi / 2) < 1.15), BLEU)
    pose(4, doux(np.abs(q - 0.27) - 0.13) * (np.abs(w - math.pi / 2) < 1.15) * (np.cos(w * 22) > 0.2), ROSE)
    pose(4, doux(np.abs(q - 0.385) - 0.012) * (np.abs(w - math.pi / 2) < 1.15), OCRE)
    pose(4, disque(0, -0.20, 0.03), ENCRE)
    # 5 : un oiseau, deux ailes.
    aile = lambda s: np.maximum(np.hypot(x - s * 0.15, y + 0.10) - 0.21, -(np.hypot(x - s * 0.15, y + 0.19) - 0.215))
    pose(5, doux(np.minimum(aile(1), aile(-1))), CREME)
    pose(5, doux(np.hypot(x / 0.5, y - 0.06) - 0.07), CREME)
    pose(5, doux(np.abs(np.hypot(x, y - 0.02) - 0.27) - 0.006), OCRE)
    # 6 : la lune sur des toits.
    pose(6, disque(0.05, 0.12, 0.13), CREME)
    pose(6, disque(0.10, 0.15, 0.115), ENCRE)
    toits = -0.17 + 0.06 * np.abs((x * 6.7) % 2 - 1) + 0.05 * (np.floor(x * 6.7 / 2) % 2)
    pose(6, doux(y - toits), 0x4A3540)
    pose(6, doux(np.maximum(np.abs((x * 10) % 1 - 0.5) - 0.16, np.abs(y + 0.27) - 0.02) * 0.1), OCRE)
    # 7 : un arbre rond.
    pose(7, doux(np.abs(x) - 0.018) * (y < 0.05) * (y > -0.27), ENCRE)
    for a, b, g, t in ((0, 0.12, 0.13, BRUN), (-0.10, 0.03, 0.09, ROUGE), (0.10, 0.02, 0.10, 0x7D3322), (0.02, 0.20, 0.07, ROSE)):
        pose(7, disque(a, b, g), t)
    pose(7, doux(y + 0.27), BRUN)
    marge = np.minimum(0.30 - np.abs(x), 0.40 - np.abs(y))
    couleur = mele(couleur, p(CREME), marche(0.026, 0.024, marge))
    couleur = mele(couleur, p(ENCRE), marche(0.0015, 0.0, np.abs(marge - 0.030)))
    # Collée depuis des années : plis, coins jaunis, déchirures qui laissent voir le papier d'avant.
    pli = np.exp(-np.abs(bruit(5, 3, 111, (0.4, 2.0))) / 0.012) * marche(0.3, 1.4, bruit(3, 3, 112))
    dech = marche(1.75, 1.85, bruit(6, 5, 113) + 1.1 * marche(0.06, 0.0, marge))
    couleur = mele(couleur, hexa(0x8C744E) * UN, 0.22 + 0.20 * marche(0.5, 2.0, bruit(3, 4, 114)) + 0.25 * marche(0.08, 0.0, marge))
    couleur = mele(couleur, hexa(0xB9A98A) * UN, 0.9 * dech)
    h = -0.0006 * dech + 0.0008 * pli + 0.0002 * bruit(30, 2, 115)
    ao = creux(h, c, (0.002, 0.005, 0.012), 0.8)
    return couleur * (0.86 + 0.14 * ao)[..., None], h, 0.72 + 0.10 * dech - 0.08 * pli, ao, 0 * U, c


FEUILLES = [faience, gres, granito, beton, ballast, tole, lattes, affiches]
#: Prises telles quelles au casino : le bois des boiseries, les moulures de laiton, le soubassement et le marbre clair, qui sert aussi d'émail et d'opaline.
EMPRUNTS = ["noyer", "moulures", "boiserie", "ivoire"]

if __name__ == "__main__":
    voulu = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    table = SORTIE / "metro.json"
    infos = json.loads(table.read_text()) if table.exists() else {}
    for f in FEUILLES:
        if not voulu or f.__name__ in voulu:
            infos[f.__name__] = ecrit(f)
    casino = json.loads(Path("/atelier/salle/salle.json").read_text())
    infos |= {q: casino[q] for q in EMPRUNTS}
    # L'ordre est celui des couches, dans kit.py comme dans le jeu.
    ordre = [f.__name__ for f in FEUILLES] + EMPRUNTS
    table.write_text(json.dumps({q: infos[q] for q in ordre if q in infos}, indent=1) + "\n")
