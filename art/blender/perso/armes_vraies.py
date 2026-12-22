"""
Les armes des personnages réalistes : mêmes silhouettes et mêmes points d'attache que les jouets, en acier, bois et cuir.
Repère d'une arme : x vers la bouche, y à gauche, z vers le haut, origine au milieu du poing droit.
"""

import math

import numpy as np
from mathutils import Euler, Matrix

import atours as A
import usine as U
from tripot.squelette import NOMS, POING, RANG, VERS_REPOS, ZERO

MAIN = np.array(VERS_REPOS["main_d"] @ Matrix.Translation(ZERO["main_d"] + POING["d"]) @ Matrix.Rotation(math.radians(90), 4, "Y"))


def place(at, rot=(0, 0, 0)):
    m = np.array(Matrix.Translation(at) @ Euler([math.radians(x) for x in rot]).to_matrix().to_4x4())
    return MAIN @ m


class Arme:
    def __init__(self, M):
        self.M, self.pieces = M, []
        self.w = np.zeros(len(NOMS))
        self.w[RANG["main_d"]] = 1

    def met(self, nom, hauts, bas, ecart=0.004, lueur=0.0, densite=1.0):
        n = len(bas["pos"])
        bas["w"], bas["teinte"], bas["lueur"], bas["densite"] = np.tile(self.w, (n, 1)), np.zeros(n), np.full(n, lueur), densite
        self.pieces.append(dict(nom=nom, hauts=hauts, bas=bas, ecart=ecart))

    def bloc(self, nom, d, mat, at, rot=(0, 0, 0), r=0.003, plus=(), faces="abcdef", **k):
        """Pavé aux arêtes rondes ; `plus` : ce qui se cuit dessus (vis, fentes)."""
        m = place(at, rot)
        self.met(nom, [A.boite(nom, m, *d, self.M[mat], r, 4), *plus], A.boite_bas(m, d[0] - 0.0008, d[1] - 0.0008, d[2] - 0.0008, faces=faces), **k)

    def tour(self, nom, profil, mat, at, rot=(0, 90, 0), seg=10, points=None, plus=(), **k):
        """Pièce tournée autour de x. `profil` : [(rayon, le long, congé)] ; `points` : ce qu'en garde la version légère."""
        m = place(at, rot)
        o = U.tour(nom, U.profil(profil, 0.0012), 56, self.M[mat], taille=0.1)
        o.data.transform(Matrix(m))
        p = np.array([q[:2] for q in (points or profil)], float)
        s = U.longueurs(p)
        b = U.tour_bas(p, seg, lambda a, q, S: (a / U.TAU * U.TAU * p[:, 0].max(), q))
        b = U.bouge(b, m)
        a = b["pos"][b["tri"]]
        plein = np.linalg.norm(np.cross(a[:, 1] - a[:, 0], a[:, 2] - a[:, 0]), axis=1) > 1e-9
        b["tri"] = b["tri"][plein]
        self.met(nom, [o, *plus], b, **k)

    def vis(self, *ats, r=0.0032):
        """Têtes de vis fendues, posées à plat sur les flancs : (x, z, côté, y)."""
        out = []
        for x, z, c, y in ats:
            m = place((x, c * y, z), (-90 * c, 0, 0))
            t = U.tour("vis", U.profil([(0, 0.0012), (r * 0.8, 0.0011, 0.0005), (r, 0.0003, 0.0003), (r, -0.001)], 0.0003), 20, self.M["acier"], sens=-1)
            out.append(U.disperse("vis", t, [m], self.M["acier"]))
            out.append(A.boite("fente", m @ np.array(Matrix.Translation((0, 0, 0.0010)) @ Matrix.Rotation(x * 40, 4, "Z")), r * 1.6, r * 0.32, 0.0008, self.M["creux"], 0.0001, 1))
        return out


def fusil(M):
    """Un mètre de long : boîtier d'acier, bois au garde-main et à la crosse, canon à bobines de cuivre, lunette, lampe dessous."""
    a = Arme(M)
    b = lambda d, mat, at, rot=(0, 0, 0), r=0.001: A.boite("x", place(at, rot), *d, M[mat], r, 3)
    # Poignée gainée de cuir.
    dans = lambda at, rot, d, mat, l, r=0.0008: A.boite("x", place(at, rot) @ np.array(Matrix.Translation(l)), *d, M[mat], r, 3)
    spire = [dans((-0.004, 0, -0.010), (0, 14, 0), (0.0452, 0.0372, 0.0060), "cuir_noir", (0, 0, z), 0.0026) for z in np.linspace(-0.046, 0.048, 12)]
    a.bloc("poignee", (0.044, 0.036, 0.115), "cuir_noir", (-0.004, 0, -0.010), (0, 14, 0), 0.010, spire, faces="abcef")
    # Boîtier : deux coques vissées, fenêtre, sélecteur, gravure.
    d = [*a.vis((-0.045, 0.058, 1, 0.023), (0.215, 0.058, 1, 0.023), (0.215, 0.090, 1, 0.023), (-0.045, 0.058, -1, 0.023), (0.215, 0.058, -1, 0.023), (0.215, 0.090, -1, 0.023))]
    for c in (1, -1):
        d += [b((0.296, 0.0016, 0.0016), "creux", (0.085, c * 0.0229, 0.0755)), b((0.082, 0.0020, 0.020), "creux", (0.120, c * 0.0226, 0.089), r=0.0007), b((0.074, 0.0030, 0.013), "acier_clair", (0.118, c * 0.0222, 0.089), r=0.001)]
        for x in np.linspace(-0.030, 0.022, 8):
            d.append(b((0.0028, 0.0030, 0.020), "creux", (x, c * 0.0225, 0.090), (0, 18, 0), 0.0006))
    s = place((0.014, 0.0235, 0.056), (-90, 0, 0))
    d.append(U.disperse("selecteur", U.tour("s", U.profil([(0, 0.004), (0.0065, 0.004, 0.001), (0.0075, -0.001)], 0.0004), 24, M["acier"], sens=-1), [s], M["acier"]))
    d.append(b((0.020, 0.004, 0.005), "ambre", (0.022, 0.0262, 0.056), (0, 20, 0), 0.0015))
    v, t = U.lettres("N 07", 0.0085)
    P = np.stack([-v[:, 0] * -1, np.full(len(v), 0.0), v[:, 1]], 1)
    m = place((0.180, 0.0233, 0.0565))
    d.append(U.maillage("gravure", (np.stack([-P[:, 0], P[:, 1], P[:, 2]], 1)) @ m[:3, :3].T + m[:3, 3], t[:, ::-1], mat=M["creux"], lisse=False))
    a.bloc("boitier", (0.300, 0.046, 0.066), "acier_bleui", (0.085, 0, 0.072), r=0.006, plus=d, ecart=0.005)
    a.bloc("dessous", (0.120, 0.050, 0.030), "acier", (0.060, 0, 0.040), r=0.004, plus=a.vis((0.020, 0.040, 1, 0.025), (0.100, 0.040, 1, 0.025), (0.020, 0.040, -1, 0.025), (0.100, 0.040, -1, 0.025)), faces="abce")
    # Pontet et détente.
    u = np.linspace(math.radians(190), math.radians(360), 24)
    p = np.stack([0.038 + 0.030 * np.cos(u), 0 * u, 0.006 + 0.030 * np.sin(u)], 1)
    q = p @ MAIN[:3, :3].T + MAIN[:3, 3]
    o = U.tube("pontet", q, 0.0036, 10, M["acier"])
    o2 = U.tube("detente", np.array([(0.040, 0, 0.026), (0.043, 0, 0.012), (0.036, 0, -0.004), (0.041, 0, -0.012)]) @ MAIN[:3, :3].T + MAIN[:3, 3], 0.0026, 8, M["laiton"])
    a.met("pontet", [o], U.tube_bas(q[:: 4], 0.0040, 3, lambda t_, w_: (t_ * 0.10, w_ * 0.024)), 0.003)
    a.met("detente", [o2], U.tube_bas(np.array([(0.040, 0, 0.026), (0.040, 0, 0.005), (0.041, 0, -0.012)]) @ MAIN[:3, :3].T + MAIN[:3, 3], 0.0030, 3, lambda t_, w_: (t_ * 0.04, w_ * 0.018)), 0.003)
    # Crosse : deux tiges, un appui-joue de bois, une plaque de caoutchouc striée.
    a.tour("tige_haute", [(0.0085, -0.095), (0.0085, 0.095)], "acier", (-0.155, 0, 0.086), seg=6)
    a.tour("tige_basse", [(0.0070, -0.085), (0.0070, 0.085)], "acier", (-0.150, 0, 0.026), (0, 82, 0), seg=6)
    a.bloc("joue", (0.115, 0.032, 0.030), "bois", (-0.165, 0, 0.096), r=0.011, plus=a.vis((-0.200, 0.092, 1, 0.0165), (-0.130, 0.092, 1, 0.0165)))
    stries = [b((0.0016, 0.0240, 0.0026), "creux", (-0.2668, 0, z), r=0.0004) for z in np.linspace(0.000, 0.092, 13)]
    a.bloc("plaque", (0.034, 0.038, 0.120), "gomme", (-0.250, 0, 0.046), r=0.009, plus=[*stries, b((0.004, 0.0395, 0.122), "laiton", (-0.2345, 0, 0.046), r=0.001)])
    # Garde-main de noyer à ouïes, deux colliers de laiton.
    ouies = [b((0.030, 0.052, 0.009), "creux", (x, 0, 0.074), r=0.004) for x in np.linspace(0.258, 0.402, 4)]
    a.bloc("garde_main", (0.220, 0.048, 0.052), "bois", (0.330, 0, 0.066), r=0.013, plus=[*ouies, b((0.008, 0.0500, 0.054), "laiton", (0.229, 0, 0.066), r=0.013), b((0.008, 0.0500, 0.054), "laiton", (0.431, 0, 0.066), r=0.013)], ecart=0.005)
    # Canon, bobines de cuivre, bouche.
    a.tour("canon", [(0.0135, -0.010), (0.0135, 0.120, 0.002), (0.0120, 0.124, 0.002), (0.0120, 0.290)], "acier", (0.430, 0, 0.076), seg=8, points=[(0.0135, -0.010), (0.0122, 0.290)])
    fil = np.linspace(0, 1, 260)
    for i, x in enumerate((0.485, 0.550, 0.615)):
        h = np.stack([x - 0.0085 + 0.017 * fil, 0.0205 * np.cos(fil * U.TAU * 7), 0.076 + 0.0205 * np.sin(fil * U.TAU * 7)], 1)
        a.tour(f"bobine_{i}", [(0.0135, -0.0125), (0.0228, -0.0125, 0.0006), (0.0228, -0.0095, 0.0006), (0.0190, -0.0095), (0.0190, 0.0095), (0.0228, 0.0095, 0.0006), (0.0228, 0.0125, 0.0006), (0.0135, 0.0125)], "acier", (x, 0, 0.076), seg=9,
               points=[(0.0135, -0.0125), (0.0226, -0.0120), (0.0226, 0.0120), (0.0135, 0.0125)], plus=[U.tube("cuivre", h @ MAIN[:3, :3].T + MAIN[:3, 3], 0.0013, 7, M["cuivre"])])
    a.tour("bouche", [(0.0125, -0.028), (0.0205, -0.024, 0.002), (0.0215, 0.018, 0.002), (0.0195, 0.024, 0.001), (0.0130, 0.024, 0.001), (0.0120, 0.004), (0.0, 0.002)], "ambre", (0.720, 0, 0.076), seg=9,
           points=[(0.0125, -0.028), (0.0208, -0.022), (0.0210, 0.022), (0.0125, 0.024), (0.0, 0.004)])
    # Pile à impulsions : un chargeur courbe, une fenêtre ambrée qui luit.
    a.bloc("pile", (0.070, 0.036, 0.120), "acier", (0.135, 0, -0.005), (0, -12, 0), 0.006, [dans((0.135, 0, -0.005), (0, -12, 0), (0.054, 0.0366, 0.0022), "creux", (-0.003, 0, z), 0.0005) for z in (-0.040, -0.028, -0.016)] + [dans((0.135, 0, -0.005), (0, -12, 0), (0.0725, 0.0385, 0.012), "acier_bleui", (0, 0, -0.056), 0.003)], faces="abcef")
    a.bloc("fenetre", (0.008, 0.026, 0.056), "lueur", (0.1725, 0, -0.010), (0, -12, 0), 0.003, faces="abc", lueur=0.55, densite=0.6)
    # Lunette : tube, tourelles, verres.
    profil = [(0.0, -0.083), (0.0185, -0.083), (0.0212, -0.086, 0.001), (0.0212, -0.060, 0.004), (0.0152, -0.036, 0.005), (0.0152, 0.036, 0.005), (0.0238, 0.066, 0.005), (0.0244, 0.086, 0.001), (0.0212, 0.083), (0.0, 0.080)]
    tourelles = [U.disperse("tourelle", U.tour("t", U.profil([(0, 0.012), (0.0078, 0.012, 0.001), (0.0085, 0.004, 0.001), (0.010, 0.002), (0.010, -0.004)], 0.0005), 30, M["acier"], sens=-1), [place(p_, r_)], M["acier"]) for p_, r_ in (((0.090, 0, 0.158), (0, 0, 0)), ((0.090, 0.016, 0.142), (-90, 0, 0)))]
    a.tour("lunette", profil, "acier_bleui", (0.090, 0, 0.142), seg=10, points=[(0.0, -0.081), (0.0205, -0.084), (0.0205, -0.060), (0.0155, -0.034), (0.0155, 0.034), (0.0240, 0.066), (0.0235, 0.085), (0.0, 0.082)], plus=[*tourelles, *[U.tube("collier", (np.stack([np.full(40, x), 0.0166 * np.cos(np.linspace(0, U.TAU, 40, endpoint=False)), 0.142 + 0.0166 * np.sin(np.linspace(0, U.TAU, 40, endpoint=False))], 1)) @ MAIN[:3, :3].T + MAIN[:3, 3], 0.0034, 8, M["laiton"], ferme=True) for x in (0.050, 0.130)]], ecart=0.006)
    for i, x in enumerate((0.050, 0.130)):
        a.bloc(f"pied_{i}", (0.016, 0.020, 0.030), "acier", (x, 0, 0.114), r=0.002, faces="abcf")
    # La lampe, sous le canon : corps strié, bague, verre.
    stri = [b((0.0014, 0.0386, 0.0386), "creux", (x, 0, 0.026), r=0.0190) for x in np.linspace(0.462, 0.512, 9)]
    a.tour("lampe", [(0.0, -0.055), (0.0170, -0.055, 0.002), (0.0190, -0.050, 0.001), (0.0190, 0.030, 0.003), (0.0290, 0.056, 0.003), (0.0290, 0.075, 0.001), (0.0245, 0.0755), (0.0235, 0.066)], "acier_bleui", (0.500, 0, 0.026), seg=10,
           points=[(0.0, -0.055), (0.0188, -0.052), (0.0188, 0.030), (0.0288, 0.056), (0.0288, 0.075), (0.0235, 0.072)], plus=stri)
    a.tour("verre", [(0.0236, 0.0), (0.0, 0.0)], "lueur_claire", (0.570, 0, 0.026), seg=10, lueur=0.9, densite=0.5)
    a.bloc("collier_lampe", (0.050, 0.022, 0.034), "acier", (0.470, 0, 0.050), r=0.003, faces="abc")
    pts = {"bout_arme": (0.775, 0, 0.076), "bout_lampe": (0.582, 0, 0.026)}
    return a, {k: (np.array(MAIN) @ np.array([*p, 1.0]))[:3] for k, p in pts.items()}


def matieres(M):
    """Les matières propres aux armes, ajoutées à celles du personnage."""
    from usine import Matiere

    ray = U.rayures("rayures", 700)

    def metal(nom, a, b, use, rug, sale=0.8, force=1.0):
        m = Matiere(nom)
        lieu = m.lieu()
        c = m.mele(m.seuil(m.bruit(lieu, 26.0, 6.0), 0.30, 0.74), a, b)
        ar = m.fois(m.arete(0.0018, 6), m.seuil(m.bruit(lieu, 130.0, 6.0), 0.28, 0.58), force)
        g = m.fois(m.gris(m.peinte(ray, m.place(lieu, (9.0, 9.0, 9.0)))), m.seuil(m.bruit(lieu, 16.0), 0.38, 0.62))
        c = m.mele(m.fois(ar, 0.9), c, use)
        c = m.mele(m.fois(g, 0.45), c, use)
        cr = m.fois(m.seuil(m.creux(0.008), 0.42, 0.90), sale)
        c = m.mele(cr, c, 0x1A1613)
        r = m.plus(m.plus(rug, m.fois(m.seuil(m.bruit(lieu, 40.0, 6.0), 0.40, 0.72), 0.16)), m.fois(g, 0.14))
        M[nom] = m.fin(c, m.lerp(cr, r, 0.85), m.inv(m.fois(cr, 0.7)), m.bosses(m.plus(m.fois(g, -0.5), m.fois(m.bruit(lieu, 300.0, 3.0), 0.3)), 0.35, 0.0005))

    metal("acier_bleui", 0x2C3440, 0x3A4350, 0xA9ADB2, 0.34)
    metal("acier_clair", 0x9A9CA0, 0x7C7F85, 0xDCDCDA, 0.26)
    metal("cuivre", 0xB5683E, 0x8C4A2A, 0xF0B48A, 0.30)

    def simple(nom, c1, c2, rug, use=None, metal_=0.0):
        m = Matiere(nom)
        lieu = m.lieu()
        c = m.mele(m.seuil(m.bruit(lieu, 70.0, 5.0), 0.35, 0.7), c1, c2)
        if use is not None:
            c = m.mele(m.fois(m.arete(0.0016, 6), m.seuil(m.bruit(lieu, 150.0, 5.0), 0.3, 0.6), 0.9), c, use)
        M[nom] = m.fin(c, m.plus(rug, m.fois(m.bruit(lieu, 60.0, 5.0), 0.15)), metal_, m.bosses(m.bruit(lieu, 260.0, 3.0), 0.3, 0.0004))

    simple("creux", 0x0B0A0A, 0x14110F, 0.90)
    simple("ambre", 0xC4651F, 0xA85017, 0.48, 0xE8C9A0)
    simple("lueur", 0xF0A85A, 0xE08A3A, 0.35)
    simple("lueur_claire", 0xFFF0D0, 0xFFE8C0, 0.30)
    m = Matiere("bois")
    lieu = m.lieu()
    v = m.n("Mapping", {"Vector": lieu, "Rotation": tuple(Matrix(MAIN).to_3x3().inverted().to_euler())})
    v = m.n("Mapping", {"Vector": v, "Scale": (1.6, 11.0, 11.0)})
    c = m.mele(m.seuil(m.bruit(v, 9.0, 7.0, 0.62), 0.30, 0.72), 0x4A2A18, 0x8A5634)
    ar = m.fois(m.arete(0.004, 6), m.seuil(m.bruit(lieu, 80.0, 6.0), 0.34, 0.60))
    c = m.mele(m.fois(ar, 0.7), c, 0xC09468)
    c = m.mele(m.fois(m.seuil(m.creux(0.012), 0.40, 0.88), 0.8), c, 0x1A100A)
    M["bois"] = m.fin(c, m.plus(0.40, m.fois(m.bruit(lieu, 50.0, 5.0), 0.22)), 0.0, m.bosses(m.bruit(v, 20.0, 6.0), 0.25, 0.0008))
    return M
