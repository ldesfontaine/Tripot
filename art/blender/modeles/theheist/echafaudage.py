"""
Échafaudage de 3,00 × 1,20 m au sol, plateau à 2,00 m (dessus), bâche sur le long côté arrière (-x). Origine : au
sol, au milieu. `simple` (garde-corps à 3,00 m), `double` (second plateau à 4,00 m, garde-corps à 5,00 m).
`rue` : l'escalier de la ruelle, 3,95 × 1,30 m, paliers à 1,84, 2,76 et 3,12 m qui montent vers la gauche du
modèle, bâche à l'avant (+x) ; ce sont les boîtes du plan de la rue (x de 16,2 à 20,15).
"""

import math

import bmesh

from tripot.couleurs import ACIER, ACIER_SOMBRE, BOIS, BOIS_SOMBRE, JAUNE
from tripot.forme import Modele, Peinture

TRIANGLES = 1800
BACHE = Peinture(0x5E7F86, usure=0.1)
X, Y = 0.575, 1.475
R = 0.024


def tube(m, a, b, p=ACIER, r=R, seg=6):
    """Tube droit de a à b."""
    dx, dy, dz = (b[i] - a[i] for i in range(3))
    l = math.sqrt(dx * dx + dy * dy + dz * dz)
    m.cyl(r, l, p, at=a, rot=(0, math.degrees(math.acos(dz / l)), math.degrees(math.atan2(dy, dx))), seg=seg, b=0)


def nappe(m, x, y0, y1, z0, z1, plis=12, e=0.008):
    """Bâche tendue entre deux lisses, qui fait des vagues et pend un peu plus au milieu en bas."""
    bm = bmesh.new()
    rangs = []
    for d in (0, e):
        g = []
        for i in range(plis * 2 + 1):
            t = i / (plis * 2)
            y = y0 + (y1 - y0) * t
            g.append([bm.verts.new((x + d + (0.028 if i % 2 else -0.012) * k + 0.012 * math.sin(t * 9) * k, y, z + (0 if j else -0.05 * math.sin(t * math.pi * 3) ** 2)))
                      for j, (z, k) in enumerate(((z0, 1.0), ((z0 + z1) / 2, 0.7), (z1, 0.15)))])
        rangs.append(g)
    a, b = rangs
    for i in range(plis * 2):
        for j in range(2):
            bm.faces.new([a[i][j], a[i][j + 1], a[i + 1][j + 1], a[i + 1][j]])
            bm.faces.new([b[i][j], b[i + 1][j], b[i + 1][j + 1], b[i][j + 1]])
        for j in (0, 2):
            q = [a[i][j], a[i + 1][j], b[i + 1][j], b[i][j]]
            bm.faces.new(q if j == 0 else q[::-1])
    for i in (0, plis * 2):
        for j in range(2):
            q = [a[i][j], b[i][j], b[i][j + 1], a[i][j + 1]]
            bm.faces.new(q if i == 0 else q[::-1])
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    m.ajoute(bm, BACHE, lisse=30, ouvert=True)


def etage(m, z, dernier):
    """Un niveau : plateau dont le dessus est à z + 2, sa structure, son garde-corps."""
    h = z + 2.0
    for y in (-Y, Y):
        for zz in (z + 0.30, h - 0.11):
            tube(m, (-X, y, zz), (X, y, zz), ACIER_SOMBRE)
    for x in (-X, X):
        tube(m, (x, -Y, h - 0.09), (x, Y, h - 0.09))
    # Contreventement en croix à l'avant : on passe dessous et au travers.
    tube(m, (X + 0.026, -Y, z + 0.25), (X + 0.026, Y, h - 0.25), ACIER_SOMBRE, 0.014, 5)
    # Trois madriers, plinthe jaune à l'avant.
    for k in (-1, 0, 1):
        m.boite(0.372, 2.94 - 0.02 * abs(k), 0.052, BOIS if k else BOIS_SOMBRE, at=(k * 0.378, 0.008 * k, h - 0.052), b=0.008, pied=True)
    m.boite(0.022, 2.90, 0.11, JAUNE, at=(X - 0.04, 0, h + 0.001), b=0, pied=True)
    for zz in (h + 0.52, h + 0.975):
        tube(m, (X, -Y, zz), (X, Y, zz))
        for y in (-Y, Y):
            tube(m, (-X, y, zz), (X, y, zz))
    if dernier:
        tube(m, (-X, -Y, h + 0.975), (-X, Y, h + 0.975))


def escalier(m):
    xs = 0.62
    bornes = (-1.975, -0.475, 1.025, 1.975)
    hauts = (1.84, 2.76, 3.12)
    montants = (-1.95, -0.475, 1.025, 1.95)
    for i, y in enumerate(montants):
        h = hauts[min(i, 2)]
        for x in (-xs, xs):
            tube(m, (x, y, 0.012), (x, y, h + (1.0 if x > 0 else 0.0) - 0.05), ACIER, R, 8)
            m.boite(0.06, 0.05, 0.016, ACIER_SOMBRE, at=(x * 0.99, y, 0), b=0, pied=True)
    for (y0, y1), (ya, yb), h in zip(zip(bornes, bornes[1:]), zip(montants, montants[1:]), hauts):
        milieu, large = (y0 + y1) / 2, y1 - y0 - 0.012
        for y in (ya, yb):
            tube(m, (-xs, y, h - 0.11), (xs, y, h - 0.11), ACIER_SOMBRE)
        for x in (-xs, xs):
            tube(m, (x, ya, h - 0.09), (x, yb, h - 0.09))
        for k in (-1, 0, 1):
            m.boite(0.405 - 0.004 * abs(k), large, 0.052, BOIS if k else BOIS_SOMBRE, at=(k * 0.41, milieu, h - 0.052), b=0.008, pied=True)
        m.boite(0.022, large - 0.05, 0.10, JAUNE, at=(xs - 0.04, milieu, h + 0.001), b=0, pied=True)
        # Garde-corps du seul côté de la ruelle : de l'autre, on monte d'un palier au suivant.
        for z in (h + 0.50, h + 0.95):
            tube(m, (xs, ya, z), (xs, yb, z))
        tube(m, (-xs - 0.005, ya, 0.20), (-xs - 0.005, yb, h - 0.20), ACIER_SOMBRE, 0.014, 5)
        nappe(m, xs + 0.012, y0 + 0.04, y1 - 0.04, 0.14, h - 0.14, plis=6)


def noeuds():
    out = {}
    for nom, n in (("simple", 1), ("double", 2)):
        m = out[nom] = Modele(ombre=0.4)
        haut = 2.0 * n + 1.0
        for x in (-X, X):
            for y in (-Y, Y):
                tube(m, (x, y, 0.012), (x, y, haut), ACIER, R, 8)
                m.boite(0.05 * 2.0, 0.05, 0.016, ACIER_SOMBRE, at=(x * 0.956, y * 0.983, 0), b=0, pied=True)
        for i in range(n):
            etage(m, 2.0 * i, i == n - 1)
            nappe(m, -X - 0.036, -Y, Y, 2.0 * i + 0.14, 2.0 * i + 1.90)
    m = out["rue"] = Modele(ombre=0.4)
    escalier(m)
    return out
