"""Métro : travée de voûte au-dessus des quais. Nervure d'acier, voussoirs clairs, rampes lumineuses, chemins de câbles.
Origine : au milieu de la travée, à la naissance de la voûte. La façade regarde le long des voies."""

import math

import bmesh
from tripot.forme import Peinture

TAILLE = (18.8, 5.48, 3.45)
TRIANGLES = 900
OMBRE = 1.2
DEMI, HAUT, PAS = 9.35, 3.4, 5.48


def construire(m):
    m.sol = False
    clair, gris = Peinture(0xDCE3E8, usure=0), Peinture(0xC9D2D8, usure=0)
    acier, sombre = Peinture(0x4A5662, usure=0.1), Peinture(0x3C4650, usure=0)
    n = 18

    def pt(i, d=0.0):
        """Anse de panier : plus haute sur les côtés qu'une ellipse, pour passer au-dessus de la passerelle."""
        c, s = math.cos(math.pi * i / n), math.sin(math.pi * i / n)
        return (DEMI + d) * math.copysign(abs(c) ** 0.55, c), (HAUT + d) * abs(s) ** 0.55

    def peau(i0, i1, p, d=0.0):
        """Voussoirs vus d'en dessous."""
        bm = bmesh.new()
        for i in range(i0, i1):
            (y0, z0), (y1, z1) = pt(i, d), pt(i + 1, d)
            bm.faces.new([bm.verts.new(q) for q in ((-PAS / 2, y0, z0), (PAS / 2, y0, z0), (PAS / 2, y1, z1), (-PAS / 2, y1, z1))][::-1])
        bm.normal_update()
        for f in list(bm.faces):
            c = f.calc_center_median()
            if f.normal.y * -c.y + f.normal.z * -c.z < 0:
                f.normal_flip()
        m.ajoute(bm, p, lisse=30, ouvert=True)

    # Pieds de voûte sombres, corps clair, bandeau central d'aération.
    peau(0, 1, acier), peau(n - 1, n, acier)
    for i in range(1, n - 1):
        peau(i, i + 1, sombre if i in (8, 9) else clair if i % 2 else gris)
    # Dos de la voûte, visible depuis la salle des billets, au-dessus du mur de carrelage.
    for s in (1, -1):
        m.boite(PAS, 0.10, 1.30, acier, at=(0, 9.30 * s, 0), b=0, pied=True, sans="x- x+ z-")
    # Nervure à une extrémité : la travée suivante apporte l'autre.
    bm = bmesh.new()
    r = [[bm.verts.new((x, *pt(i, d))) for x, d in ((-PAS / 2 - 0.0, 0.05), (-PAS / 2, -0.18), (-PAS / 2 + 0.34, -0.18), (-PAS / 2 + 0.34, 0.05))] for i in range(n + 1)]
    for a, b in zip(r, r[1:]):
        for j in range(3):
            bm.faces.new([a[j], b[j], b[j + 1], a[j + 1]])
    bm.normal_update()
    if sum(f.normal.z for f in bm.faces if abs(f.normal.x) < 0.5) > 0:
        bmesh.ops.reverse_faces(bm, faces=list(bm.faces))
    m.ajoute(bm, acier, lisse=30, ouvert=True)
    # Quatre rampes fluorescentes, deux chemins de câbles.
    for i, long in ((4.2, 3.6), (13.8, 3.6), (7.0, 2.4), (11.0, 2.4)):
        y, z = pt(i, -0.22)
        a = -y / DEMI * 20
        m.boite(long + 0.2, 0.34, 0.10, sombre, at=(0.15, y, z + 0.07), rot=(a, 0, 0), b=0)
        m.boite(long, 0.20, 0.07, Peinture(0xEAF6FF, lueur=2.4, usure=0), at=(0.15, y, z), rot=(a, 0, 0), b=0)
    for i in (2.6, 15.4):
        y, z = pt(i, -0.30)
        m.boite(PAS, 0.42, 0.06, sombre, at=(0, y, z), b=0, sans="x- x+")
        for k, c in enumerate((0x2A2F33, 0xA8432E, 0x2A2F33)):
            m.boite(PAS, 0.07, 0.07, Peinture(c, usure=0), at=(0, y - 0.12 + k * 0.12, z + 0.06), b=0, sans="x- x+ z-")
