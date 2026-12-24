"""
Les matières de la rue : dix feuilles, avec les outils et le format de celles du casino (salle/matieres.py), et deux qu'elle lui emprunte.
    sh art/blender/rue.sh matieres [feuille…]
Écrit /atelier/images/<feuille>-<512|1024>.webp, <feuille>-g-<…>.webp et rue.json.
"""
import json
import math
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent.parent / "salle"))
from matieres import N, SORTIE, U, V, Bois, bruit, creux, ecrit, flou, hexa, marche, mele, profil, trait  # noqa: E402

UN = np.ones((N, N, 1))


def cases(nx, ny, decale=0.5, graine=0):
    """Appareil en quinconce : place dans la pierre (-0,5 à 0,5), numéro de rang, et trois hasards par pierre, qui bouclent."""
    j = np.floor(V * ny).astype(int)
    u = U * nx + (j % 2) * decale
    i = np.floor(u).astype(int) % nx
    r = np.random.default_rng(500 + graine).random((ny, nx, 3))
    return u % 1 - 0.5, V * ny % 1 - 0.5, r[j, i]


def pave():
    """Pavés de granit bombés, en rangs, joints creux et humides. 1,6 m."""
    c = (1.6, 1.6)
    nx, ny = 10, 14
    x, y, r = cases(nx, ny, 0.5, 1)
    # Chaque pierre a sa taille, son aplomb, ses coins usés.
    ond = 0.05 * bruit(9, 3, 1)
    a, b = np.abs(x + 0.05 * (r[..., 0] - 0.5)) * 2, np.abs(y + 0.06 * (r[..., 1] - 0.5)) * 2
    d = (a ** 4 + b ** 4) ** 0.25 + ond * 0.5
    dome = np.clip(1 - np.clip(d / 0.90, 0, None) ** 3.2, 0, 1) ** 0.55
    h = 0.016 * dome * (0.75 + 0.5 * r[..., 2]) + 0.0012 * bruit(60, 3, 2) * dome + 0.004 * dome * (x * (r[..., 0] - 0.5) + y * (r[..., 1] - 0.5))
    ao = creux(h, c, (0.006, 0.016, 0.04), 1.2)
    t = 0.35 + 0.5 * r[..., 2] + 0.10 * bruit(40, 3, 3)
    couleur = mele(hexa(0x4A4744) * UN, hexa(0x8E867C) * UN, np.clip(t, 0, 1))
    couleur = mele(couleur, hexa(0x7A5F4C) * UN, 0.5 * (r[..., 0] > 0.82))
    couleur = mele(couleur, hexa(0x1E1C1B) * UN, marche(0.35, 0.02, dome) * 0.9) * (0.45 + 0.55 * ao)[..., None]
    # L'eau reste dans les joints et sur les pierres basses.
    eau = marche(0.0, 1.4, bruit(2, 3, 4)) * marche(0.9, 0.35, dome)
    return couleur * (1 - 0.35 * eau)[..., None], h, np.clip(0.62 - 0.40 * eau - 0.16 * dome * r[..., 1], 0.12, 1), ao, 0 * U, c


def pierre():
    """Pierre de taille : grands blocs, joints fins, layage, coulures sous les joints. 2,4 m."""
    c = (2.4, 2.4)
    x, y, r = cases(3, 6, 0.5, 2)
    dx, dy = (0.5 - np.abs(x)) * 0.8, (0.5 - np.abs(y)) * 0.4
    d = np.minimum(dx, dy)
    h = 0.007 * marche(0.004, 0.016, d + 0.0015 * bruit(30, 3, 11)) + 0.0009 * bruit(90, 3, 12) + 0.0014 * marche(1.4, 2.6, bruit(14, 4, 13)) * -1
    ao = creux(h, c, (0.006, 0.014, 0.05), 1.0)
    t = 0.45 + 0.22 * (r[..., 0] - 0.5) * 2 + 0.12 * bruit(5, 5, 14)
    couleur = mele(hexa(0x9A8566) * UN, hexa(0xD6C5A2) * UN, np.clip(t, 0, 1))
    suie = marche(-0.2, 1.8, bruit(3, 4, 15, (2.2, 0.5))) * 0.55 + 0.4 * marche(0.02, 0.0, d)
    couleur = mele(couleur, hexa(0x3B332B) * UN, np.clip(suie, 0, 0.8))
    return couleur * (0.55 + 0.45 * ao)[..., None], h, 0.78 + 0.06 * bruit(40, 2, 16), ao, 0 * U, c


def devanture():
    """Boiserie de boutique peinte et repeinte : panneau mouluré, filets écaillés, bois à nu en bas. Claire : le sommet la teinte. 1,2 × 0,9 m."""
    c = (1.2, 0.9)
    x, y = U * 1.2, V * 0.9
    dx, dy = np.minimum(x - 0.08, 1.12 - x), np.minimum(y - 0.09, 0.81 - y)
    d = np.minimum(dx, dy)
    h = profil(d, [(-0.02, 0), (0, 0), (0.004, 0.007), (0.012, 0.010), (0.020, 0.004), (0.030, -0.010), (0.060, -0.012), (0.064, -0.012), (0.090, -0.004), (0.13, -0.002), (0.5, -0.002)])
    fil = bruit(30, 4, 21, (0.25, 1.6))
    ao = creux(h, c)
    # Écailles : aux arêtes des moulures et dans les vingt premiers centimètres, par plaques. Le champ reste lisse.
    bord = marche(0.010, 0.002, np.abs(d - 0.010)) * marche(0.35, 1.3, bruit(5, 3, 26))
    pied = marche(0.24, 0.02, V) * marche(-0.2, 1.4, bruit(4, 3, 27))
    e = marche(0.62, 0.74, 0.55 * bord + 0.75 * pied + 0.13 * bruit(16, 5, 22))
    couleur = mele(hexa(0xC9C2B6) * UN, hexa(0xE2DCD0) * UN, np.clip(0.5 + 0.18 * bruit(4, 4, 23), 0, 1))
    couleur = mele(couleur, hexa(0x8F8272) * UN, 0.55 * np.clip(1 - ao, 0, 1) + 0.18 * marche(0, 2, bruit(6, 4, 24, (2, 0.6))))
    couleur = mele(couleur, hexa(0x7B6652) * (1 + 0.12 * fil[..., None]), e)
    return couleur, h - 0.0006 * e + 0.00008 * fil, 0.42 + 0.34 * e + 0.05 * bruit(8, 3, 25), ao, 0 * U, c


def carreaux():
    """Carreaux de ciment : étoiles et rinceaux, sang-de-bœuf, crème et ardoise ; polis au milieu du passage. 0,8 m, quatre carreaux de 20 cm."""
    c = (0.8, 0.8)
    x, y = (U * 4) % 1 - 0.5, (V * 4) % 1 - 0.5
    # Le motif se referme sur quatre carreaux : on travaille dans un quart, symétrique.
    X, Y = np.abs(((U * 2) % 1) - 0.5) * 2, np.abs(((V * 2) % 1) - 0.5) * 2
    r, a = np.hypot(X, Y), np.arctan2(Y, X)
    rouge, creme, ardoise, noir = hexa(0x7A2A24), hexa(0xD9CBAE), hexa(0x4B5057), hexa(0x24211F)
    etoile = marche(0.012, -0.012, r - 0.40 / (0.72 + 0.28 * np.abs(np.cos(4 * a)) ** 0.6))
    coeur = marche(0.012, -0.012, r - 0.15)
    anneau = trait(r - 0.60, 0.030, 0.012)
    coin = np.hypot(1 - X, 1 - Y)
    fleur = marche(0.012, -0.012, coin - (0.30 + 0.09 * np.cos(4 * np.arctan2(1 - Y, 1 - X))))
    losange = trait(X + Y - 1.0, 0.020, 0.012)
    couleur = creme * UN
    for m, k in ((losange, ardoise), (anneau, noir), (etoile, rouge), (coeur, creme), (fleur, ardoise), (marche(0.012, -0.012, coin - 0.12), rouge)):
        couleur = mele(couleur, k * UN, m)
    joint = np.maximum(np.abs(x), np.abs(y)) > 0.494
    i = np.floor(U * 4).astype(int) + 4 * np.floor(V * 4).astype(int)
    ton = np.random.default_rng(77).random(16)[i]
    use = marche(-0.4, 1.8, bruit(4, 4, 31))
    couleur = couleur * (0.86 + 0.20 * ton + 0.05 * bruit(60, 3, 32))[..., None]
    couleur = mele(couleur, hexa(0x8A7C68) * UN, 0.28 * use)
    couleur = mele(couleur, hexa(0x2A2622) * UN, joint * 0.8)
    h = -0.0008 * flou(joint * 1.0, 1.0) + 0.0004 * (ton - 0.5) + 0.00005 * bruit(70, 2, 33)
    return couleur, h, 0.34 + 0.22 * use + 0.3 * joint, 1 - 0.4 * flou(joint * 1.0, 2.0), 0 * U, c


def papier():
    """Papier peint de l'HÔTEL : rayures crème et ardoise pâle, une tige d'olivier dans chaque raie claire. 0,64 m."""
    c = (0.64, 0.64)
    t = (U * 4) % 1
    large = marche(0.0, 0.012, np.minimum(t, 1 - t) - 0.20)
    creme, ardoise, trait_ = hexa(0xD9CDB2), hexa(0x7F8B99), hexa(0x4C5A6B)
    couleur = mele(ardoise * UN, creme * UN, large)
    for q in (0.17, 0.83):
        couleur = mele(couleur, trait_ * UN, 0.8 * marche(0.010, 0.006, np.abs(t - q)))
    m, brun = np.zeros((N, N)), np.zeros((N, N))
    for i in range(4):
        v0 = 0.0 if i % 2 else 0.5
        x0 = ((U * 4 - i) % 4 - 0.5) * 0.16
        y = V * 0.64
        tige = 0.010 * np.sin(2 * math.pi * (V + v0))
        dans = np.abs(x0) < 0.08
        m = np.maximum(m, marche(0.0014, 0.0007, np.abs(x0 - tige)) * dans)
        for k in range(8):
            cy = ((k + 0.5) / 8 + v0 / 8) % 1
            s = 1 if k % 2 else -1
            dy = ((V - cy + 0.5) % 1 - 0.5) * 0.64
            ox = x0 - 0.010 * math.sin(2 * math.pi * (cy + v0)) - s * 0.016
            a = 0.85 * s
            fx, fy = ox * math.cos(a) + (dy - 0.012) * math.sin(a), -ox * math.sin(a) + (dy - 0.012) * math.cos(a)
            # Une feuille : deux arcs qui se rejoignent, une nervure claire.
            f = marche(0.0006, -0.0006, np.abs(fx) - 0.0052 * np.sqrt(np.clip(1 - (fy / 0.019) ** 2, 0, 1))) * (np.abs(fy) < 0.019) * dans
            m = np.maximum(m, f * (1 - 0.6 * marche(0.0009, 0.0004, np.abs(fx))))
            if k % 3 == 0:
                brun = np.maximum(brun, marche(0.0045, 0.0038, np.hypot(ox + s * 0.022, dy + 0.004)) * dans)
    couleur = mele(couleur, trait_ * UN, 0.85 * m)
    couleur = mele(couleur, hexa(0x8A6A48) * UN, brun)
    age = marche(0.2, 2.2, bruit(2, 4, 41))
    couleur = mele(couleur, hexa(0x8C7A5C) * UN, 0.30 * age) * (1 + 0.03 * bruit(90, 2, 42))[..., None]
    le = np.minimum(U, 1 - U) * 0.64
    h = 0.00020 * flou(m, 1.2) + 0.00010 * bruit(120, 2, 43) + 0.0008 * marche(0.004, 0.0, le) * marche(0.4, 1.6, bruit(3, 2, 44))
    return couleur, h, 0.74 - 0.06 * m + 0.03 * bruit(50, 2, 45), 1 - 0.25 * marche(0.003, 0, le), 0 * U, c


def noyer():
    """Le bois clair de la rue, sous le nom que le `Kit` donne à son bois : du chêne ciré, fil couché. 1 m."""
    b = Bois("black_walnut_veneer_01", teinte=0x8F7456, contraste=1.2)
    couleur = b(U, V)
    use = marche(0.3, 2.2, bruit(3, 4, 61))
    g = couleur.mean(-1) / couleur.mean()
    return couleur * (1 - 0.18 * use)[..., None], 0.00006 * (g - 1), 0.36 + 0.18 * use + 0.03 * np.abs(bruit(12, 3, 62)), 0 * U + 1, 0 * U, (1.0, 1.0)


def brique():
    """Brique pleine, joints de chaux creusés, quelques-unes brûlées ou refaites. 1,32 × 0,96 m."""
    c = (1.32, 0.96)
    nx, ny = 6, 16
    x, y, r = cases(nx, ny, 0.5, 5)
    dx, dy = (0.5 - np.abs(x)) * 0.22, (0.5 - np.abs(y)) * 0.06
    d = np.minimum(dx, dy) + 0.0012 * bruit(34, 3, 51)
    h = 0.0075 * marche(0.003, 0.009, d) + 0.0010 * bruit(80, 3, 52) * marche(0.004, 0.009, d) + 0.002 * (r[..., 0] - 0.5)
    ao = creux(h, c, (0.004, 0.010, 0.03), 1.0)
    t = np.clip(r[..., 2] + 0.12 * bruit(24, 4, 53), 0, 1)
    couleur = np.stack([np.interp(t, [0, 0.35, 0.7, 1], [hexa(q)[k] for q in (0x5B2E22, 0x7E4230, 0x96543B, 0xAD6E4E)]) for k in range(3)], -1)
    couleur = mele(couleur, hexa(0x33241F) * UN, 0.8 * (r[..., 1] > 0.90))
    couleur = mele(couleur, hexa(0x9A8E7A) * (1 + 0.10 * bruit(60, 2, 54)[..., None]), marche(0.0075, 0.0035, d))
    suie = marche(0.0, 2.0, bruit(3, 4, 55, (2.0, 0.6)))
    couleur = mele(couleur, hexa(0x2C2622) * UN, 0.42 * suie) * (0.5 + 0.5 * ao)[..., None]
    return couleur, h, 0.82 + 0.05 * bruit(40, 2, 56), ao, 0 * U, c


def enduit():
    """Vieil enduit à la chaux, claire pour être teintée : reprises à la taloche, fissures, coulures. 3 m."""
    c = (3.0, 3.0)
    tal = bruit(7, 4, 61, (1.6, 0.8))
    fis = np.exp(-np.abs(bruit(4, 4, 62)) / 0.012) * marche(0.5, 1.5, bruit(2, 3, 63))
    h = 0.0016 * tal - 0.002 * fis + 0.0006 * bruit(120, 2, 65)
    ao = creux(h, c, (0.008, 0.02, 0.06), 1.0)
    couleur = mele(hexa(0xC4B69C) * UN, hexa(0xE3D8C2) * UN, np.clip(0.5 + 0.16 * tal + 0.12 * bruit(2, 4, 66), 0, 1))
    coul = marche(0.1, 2.0, bruit(4, 4, 67, (3.2, 0.3)))
    couleur = mele(couleur, hexa(0x6B5F50) * UN, 0.34 * coul + 0.5 * fis)
    return couleur * (0.55 + 0.45 * ao)[..., None], h, 0.86 + 0.04 * bruit(30, 2, 68), ao, 0 * U, c


def zinc():
    """Toit de zinc : bacs de 60 cm, joints debout le long de v, soudures, coulures de pluie. 1,2 × 1,8 m."""
    c = (1.2, 1.8)
    x = (U * 2 % 1 - 0.5) * 0.6
    bac = np.floor(U * 2).astype(int)
    joint = 0.3 - np.abs(x)
    h = 0.020 * marche(0.014, 0.009, joint) + 0.0010 * bruit(5, 3, 71)
    y = (V + 0.5 * bac) % 1
    couture = marche(0.010, 0.006, np.abs(y - 0.5) * 1.8)
    h = h + 0.0025 * couture * (joint > 0.014)
    ao = creux(h, c, (0.006, 0.014, 0.04), 1.0)
    coul = bruit(12, 4, 72, (2.5, 0.18))
    couleur = mele(hexa(0x5F666D) * UN, hexa(0x8F979E) * UN, np.clip(0.45 + 0.20 * bruit(3, 4, 73) + 0.10 * coul, 0, 1))
    couleur = mele(couleur, hexa(0x3B3D40) * UN, 0.35 * marche(0.6, 2.0, coul) + 0.5 * np.clip(1 - ao, 0, 1))
    couleur = mele(couleur, hexa(0x7A5A40) * UN, 0.4 * couture * marche(0.4, 1.6, bruit(9, 3, 74)))
    return couleur, h, 0.42 + 0.10 * np.abs(bruit(6, 3, 75)) + 0.05 * coul, ao, 0 * U, c


def planche():
    """Planches de chantier, debout, grisées par la pluie : nœuds, fentes, clous. 1,2 m, huit planches."""
    c = (1.2, 1.2)
    b = Bois("black_walnut_veneer_01", teinte=0x7C6E5C, contraste=1.35)
    j = np.floor(U * 8).astype(int)
    r = np.random.default_rng(80).random((8, 4))[j]
    x = (U * 8 % 1 - 0.5) * 0.15
    d = 0.075 - np.abs(x) + 0.0010 * bruit(10, 3, 81, (0.3, 1.5))
    couleur = b(V * 1.2 + r[..., 0] * 5, U * 1.2 + r[..., 1] * 3) * (0.68 + 0.60 * r[..., 2])[..., None]
    couleur = mele(couleur, hexa(0x8E6A44) * UN, 0.30 * (r[..., 3] > 0.7))
    fente = np.exp(-np.abs(bruit(20, 2, 82, (3.0, 0.06))) / 0.02) * marche(0.9, 1.9, bruit(3, 3, 83))
    h = 0.012 * marche(0.002, 0.007, d) + 0.003 * (r[..., 2] - 0.5) - 0.003 * fente + 0.0006 * bruit(90, 2, 84, (2.2, 0.1))
    clou = np.zeros((N, N))
    for v in (0.12, 0.88):
        for s in (-0.035, 0.035):
            clou = np.maximum(clou, marche(0.0055, 0.0045, np.hypot(x - s, (V - v) * 1.2)))
    ao = creux(h, c, (0.004, 0.010, 0.02), 1.1)
    couleur = mele(couleur, hexa(0x15110E) * UN, np.maximum(marche(0.004, 0.0015, d), 0.8 * fente))
    couleur = mele(couleur, hexa(0x4A3A2E) * UN, clou)
    return couleur * (0.45 + 0.55 * ao)[..., None], h, 0.80 + 0.05 * bruit(20, 2, 85) - 0.25 * clou, ao, 0 * U, c


FEUILLES = [pave, pierre, enduit, brique, zinc, planche, devanture, noyer, papier, carreaux]
#: Prises telles quelles au casino : les moulures dorées et le marbre clair, qui sert aussi de plâtre et d'opaline.
EMPRUNTS = ["moulures", "ivoire"]

if __name__ == "__main__":
    voulu = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    table = SORTIE / "rue.json"
    infos = json.loads(table.read_text()) if table.exists() else {}
    for f in FEUILLES:
        if not voulu or f.__name__ in voulu:
            infos[f.__name__] = ecrit(f)
    casino = json.loads(Path("/atelier/salle/salle.json").read_text())
    infos |= {q: casino[q] for q in EMPRUNTS}
    # L'ordre est celui des couches, dans kit.py comme dans le jeu.
    ordre = [f.__name__ for f in FEUILLES] + EMPRUNTS
    table.write_text(json.dumps({q: infos[q] for q in ordre if q in infos}, indent=1) + "\n")
