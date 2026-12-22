"""Tireur réaliste : casquette à longue visière, queue de cheval, col montant, brassard clair, bottes hautes. Visage inventé."""

import math

import bpy
import numpy as np

import couture as K
from corps import Corps
from tripot.squelette import NOMS, RANG, REPOS_MONDE, ZERO

F = "female-young"
MORPHO = {
    f"macrodetails/universal-{F}-averagemuscle-averageweight": 0.45, f"macrodetails/universal-{F}-maxmuscle-minweight": 0.15, f"macrodetails/universal-{F}-averagemuscle-minweight": 0.40,
    f"macrodetails/caucasian-{F}": 0.5, f"macrodetails/asian-{F}": 0.25, f"macrodetails/african-{F}": 0.25,
    "head/head-oval": 0.4, "cheek/*cheek-bones-incr": 0.35, "eyes/*eye-scale-incr": 0.15, "chin/chin-width-decr": 0.2, "mouth/mouth-angles-up": 0.15,
    "neck/neck-scale-horiz-decr": 0.3, "neck/neck-scale-depth-decr": 0.3, "nose/nose-hump-incr": 0.15,
}
CUISSES = [RANG[f"{o}_{c}"] for o in ("cuisse", "tibia", "pied", "orteils") for c in "gd"]
BRAS = [RANG[f"{o}_{c}"] for o in ("bras", "avantbras", "main") for c in "gd"]
POIGNETS = [np.array(REPOS_MONDE[f"main_{c}"].translation) for c in "gd"]
AXES = [np.array(REPOS_MONDE[f"main_{c}"].to_3x3())[:, 2] for c in "gd"]
TAILLE_Z = 1.040


def corps():
    return Corps(MORPHO, 1.70)


def patron(c, zone, plans, niveau, ecart):
    """Un vêtement tiré du collant : `zone(points au repos, poids)` garde les faces, `plans` coupe net, `ecart(points, poids)` gonfle."""
    repos = c.pose()
    ft = [c.f[i] for i in c.faces("helper-tights")]
    k = zone(repos, c.W)
    v, f, num = K.extrait(repos, ft, [np.mean(k[x]) > 0.5 for x in ft])
    _, f, a = K.coupe(v, f, np.concatenate([c.v[num], c.W[num]], 1), plans)
    n0 = len(a)
    _, f1, a1 = K.divise(a[:, :3], f, a, niveau)
    v1, w1 = a1[:, :3], a1[:, 3:]
    w1 = np.clip(w1, 0, None)
    w1 /= w1.sum(1, keepdims=True)
    n = K.normales(v1, f1)
    r1 = c.pose(points=v1, poids=w1)
    v1 = v1 + n * ecart(r1, w1)[:, None]
    return v1, f1, w1, f, n0


def tissus(args, opt, sortie, dit):
    c = corps()
    niveau = int(opt.get("niveau", 3))
    pose = lambda p, v, w: [c.pose(reglage=r, points=v, poids=w) for r in p]
    peau = c.groupe["body"].max() + 1
    fb = [c.f[i] for i in c.faces("body")]
    c.pose()
    for piece in args or ("pantalon", "veste"):
        if piece == "veste":
            poses = [K.leve(78, 70, 15, 12), K.leve(58, 45, 8, 4), {}]
            zone = lambda v, w: ((w[:, BRAS].sum(1) > 0.5) | (v[:, 2] > 0.88)) & (v[:, 2] < 1.56)
            haut = lambda p: abs(p[1]) < 0.16 and p[2] > 1.3
            plans = [((0, 0, 0.978), (0, 0, -1), lambda p: abs(p[1]) < 0.24), ((-0.01, 0, 1.462), (0.30, 0, 1), haut)]
            plans += [(tuple(at + ax * 0.030), tuple(-ax), lambda p, at=at: np.linalg.norm(p - at) < 0.12) for at, ax in zip(POIGNETS, AXES)]
            # Ample partout, serrée au poignet.
            pres = lambda v: np.min([np.where(np.linalg.norm(v - at, axis=1) < 0.2, (v - at) @ ax, 9.0) for at, ax in zip(POIGNETS, AXES)], 0)
            large = lambda v, w: 0.009 + 0.006 * w[:, BRAS].sum(1) * np.clip((pres(v) - 0.045) / 0.05, 0, 1) - 0.004 * (pres(v) < 0.06)
            v, f, w, f0, n0 = patron(c, zone, plans, niveau, large)
            P = pose(poses, v, w)
            r = P[-1]
            b = w[:, BRAS].sum(1)
            long = np.min([np.where(np.linalg.norm(r - at, axis=1) < 0.2, (r - at) @ ax, 9.0) for at, ax in zip(POIGNETS, AXES)], 0)
            tenu = np.zeros(len(r))
            tenu[(b < 0.3) & (np.abs(r[:, 2] - TAILLE_Z) < 0.013)] = 1
            tenu[(b < 0.3) & (r[:, 2] + 0.3 * r[:, 0] > 1.446)] = 1
            tenu[(b > 0.5) & (long < long[b > 0.5].min() + 0.016)] = 1
            dit('bout de manche', round(float(long[b > 0.5].min()), 3))
            # De l'ampleur au coude, sous le bras et au-dessus de la ceinture ; presque rien aux épaules.
            coude = np.min([np.linalg.norm(r - np.array(REPOS_MONDE[f"avantbras_{x}"].translation), axis=1) for x in "gd"], 0)
            ample = 0.45 + 0.55 * np.exp(-((coude / 0.13) ** 2)) + 0.35 * np.exp(-(((r[:, 2] - 1.12) / 0.07) ** 2)) * (b < 0.4)
            ample[(b < 0.3) & (r[:, 2] > 1.36)] = 0.15
            reglage = dict(ample=0.105, ample_carte=np.clip(ample, 0, 1), raide=22, plie=1.6, images=30, repos=14)
        else:
            poses = [K.leve(50, 40, 38), K.leve(50, 40, 18), {}]
            zone = lambda v, w: (w[:, BRAS].sum(1) < 0.5) & (v[:, 2] < 1.09) & (v[:, 2] > 0.18)
            plans = [((0, 0, 1.066), (0, 0, 1), None), ((0, 0, 0.300), (0, 0, -1), None)]
            v, f, w, f0, n0 = patron(c, zone, plans, niveau, lambda v, w: 0.002 + 0.006 * np.clip((v[:, 2] - 0.385) / 0.03, 0, 1))
            P = pose(poses, v, w)
            r = P[-1]
            tenu = np.where((r[:, 2] > 1.020) | (r[:, 2] < 0.392), 1.0, 0.0)
            genou = np.min([np.linalg.norm(r - np.array(REPOS_MONDE[f"tibia_{x}"].translation), axis=1) for x in "gd"], 0)
            aine = np.exp(-(((r[:, 2] - 0.86) / 0.07) ** 2))
            ample = 0.40 + 0.60 * np.exp(-((genou / 0.13) ** 2)) + 0.35 * aine
            reglage = dict(ample=0.085, ample_carte=np.clip(ample, 0, 1), raide=25, plie=2.0, images=30, repos=14)
        dit(piece, len(v), "points, tenus", int((tenu > 0).sum()))
        out = K.simule(([c.pose(reglage=p)[:peau] for p in poses], fb), P, f, tenu, reglage, dit)
        np.savez(sortie / f"tireur-{piece}.npz", v=out.astype(np.float32), f=np.array(f, np.int32), w=w.astype(np.float32), f0=np.array([(x[0], x[i], x[i + 1]) for x in f0 for i in range(1, len(x) - 1)], np.int32), n0=n0)
        dit(piece, "rangé")


# --- Matières ----------------------------------------------------------------------------------------------------------

from corps import PACK  # noqa: E402
import usine as U  # noqa: E402
import atours as A  # noqa: E402
from usine import Matiere, srgb  # noqa: E402

VESTE, SOMBRE, CLAIR = 0x3A4D63, 0x2A303A, 0xDDD3BC


def matieres():
    M = {}
    ray = U.rayures("rayures", 700)

    def image(m, chemin, coord=None, donnee=False):
        img = bpy.data.images.load(str(chemin), check_existing=True)
        if donnee:
            img.colorspace_settings.name = "Non-Color"
        n = m.t.nodes.new("ShaderNodeTexImage")
        n.image = img
        m.t.links.new(coord or m.uv(), n.inputs[0])
        return n.outputs[0], n.outputs[1]

    porte = lambda m, nom: m.n("Attribute", sortie=2, attribute_name=nom)

    # Peau : la photo CC0, un peu hâlée ; mate, à peine moins sur le nez et les lèvres. Le gant de cuir est peint sur la main.
    m = Matiere("peau")
    lieu = m.lieu()
    c, _ = image(m, PACK / "skins/young_caucasian_female2/young_lightskinned_female_diffuse2.png")
    c = m.mele(0.55, c, m.mele(1.0, c, 0xE0B08C, "MULTIPLY"))
    c = m.mele(m.fois(m.seuil(m.bruit(lieu, 90.0, 4.0), 0.35, 0.75), 0.10), c, 0xB07858)
    gant, bord = porte(m, "gant"), porte(m, "ourlet")
    cuir = m.mele(m.seuil(m.bruit(lieu, 60.0, 6.0), 0.35, 0.7), 0x3A2A22, 0x54402F)
    cuir = m.mele(m.fois(m.seuil(m.creux(0.012), 0.4, 0.9), 0.7), cuir, 0x1C1512)
    cuir = m.mele(m.fois(bord, 0.5), cuir, 0x8A6B4C)
    c = m.mele(gant, c, cuir)
    r = m.lerp(gant, m.plus(0.60, m.fois(m.bruit(lieu, 400.0, 2.0), 0.10)), m.plus(0.52, m.fois(m.bruit(lieu, 120.0, 4.0), 0.25)))
    pore = m.fois(m.bruit(lieu, 900.0, 2.0), 0.35)
    M["peau"] = m.fin(c, r, 0.0, m.bosses(m.lerp(gant, pore, m.bruit(lieu, 350.0, 5.0)), 0.35, 0.0006))

    m = Matiere("oeil")
    c, _ = image(m, PACK / "eyes/materials/brownlight_eye.png")
    M["oeil"] = m.fin(m.mele(1.0, c, 0xD8D2CC, "MULTIPLY"), 0.30)
    for nom, f in (("sourcil", "eyebrows/eyebrow001/eyebrow001.png"), ("cil", "eyelashes/eyelashes01/eyelashes01.png")):
        # Ces deux-là ne donnent que leur découpe : elle peint la peau, une fois cuite.
        m = Matiere(nom)
        _, a = image(m, PACK / f)
        M[nom] = m.fin(m.n("CombineColor", {0: a, 1: a, 2: a}), 0.8)
        p = [n for n in m.t.nodes if n.type == "BSDF_PRINCIPLED"][0]
        m.t.links.new(a, p.inputs["Alpha"])
        p.inputs["Base Color"].default_value = srgb(0x2A1B14)
        for l in list(p.inputs["Base Color"].links):
            m.t.links.remove(l)

    def tissu(nom, base, use, sombre, rug=0.86, trame=700.0, plis=1.0):
        """Toile serrée : foncée dans les creux, pâlie sur les arêtes et le long des coutures."""
        m = Matiere(nom)
        lieu = m.lieu()
        c = m.mele(m.seuil(m.bruit(lieu, 7.0, 6.0), 0.30, 0.75), base, use)
        c = m.mele(0.5, c, base)
        cou = porte(m, "couture")
        frotte = m.fois(m.plus(m.fois(cou, 0.9), m.fois(m.arete(0.006, 6), 0.8)), m.seuil(m.bruit(lieu, 120.0, 5.0), 0.30, 0.62))
        c = m.mele(m.fois(frotte, 0.55), c, use)
        creux = m.seuil(m.creux(0.030, 10), 0.35, 0.95)
        c = m.mele(m.fois(creux, 0.50), c, sombre)
        c = m.mele(m.fois(m.seuil(m.bruit(lieu, trame, 2.0), 0.42, 0.70), 0.16), c, use)
        terre = m.fois(m.seuil(m.bruit(lieu, 16.0, 6.0, 0.65), 0.52, 0.74), 0.22)
        c = m.mele(terre, c, 0x6E6250)
        h = m.plus(m.fois(m.bruit(lieu, trame, 2.0), 0.4), m.fois(m.bruit(m.place(lieu, (1, 1, 0.45)), 45.0, 5.0), plis))
        M[nom] = m.fin(c, m.lerp(m.fois(frotte, 0.6), rug, 0.70), 0.0, m.bosses(h, 0.40, 0.0025))

    tissu("veste", VESTE, 0x6F8296, 0x141C27)
    tissu("sombre", SOMBRE, 0x5B6675, 0x12161D, 0.90)
    tissu("clair", CLAIR, 0xF6F1E4, 0x8E826C, 0.88, 900.0, 0.4)
    tissu("teinte", 0xF2F2F2, 0xFFFFFF, 0xA8A8A8, 0.85, 900.0, 0.4)
    tissu("maille", 0x262C36, 0x4A5361, 0x0E1116, 0.95, 260.0)

    def cuir(nom, a, b, use, sombre, rug=0.42):
        m = Matiere(nom)
        lieu, uv = m.lieu(), m.uv()
        c = m.mele(m.seuil(m.bruit(lieu, 22.0, 6.0), 0.32, 0.72), a, b)
        arete = m.fois(m.arete(0.003, 6), m.seuil(m.bruit(lieu, 90.0, 6.0), 0.32, 0.60))
        c = m.mele(m.fois(arete, 0.75), c, use)
        sale = m.fois(m.seuil(m.creux(0.014), 0.40, 0.88), 0.75)
        c = m.mele(sale, c, sombre)
        g = m.fois(m.gris(m.peinte(ray, m.place(lieu, (8.0, 8.0, 8.0)))), m.seuil(m.bruit(lieu, 14.0), 0.40, 0.62))
        c = m.mele(m.fois(g, 0.35), c, use)
        r = m.lerp(sale, m.plus(rug, m.fois(m.bruit(lieu, 70.0, 5.0), 0.30)), 0.85)
        M[nom] = m.fin(c, r, 0.0, m.bosses(m.plus(m.bruit(lieu, 420.0, 5.0), m.plus(m.fois(g, -0.6), m.fois(m.bruit(m.place(lieu, (1, 1, 2.5)), 60.0, 4.0), 0.8))), 0.45, 0.0014))

    cuir("cuir", 0x3B2C24, 0x553F2E, 0xA07E58, 0x17110E)
    cuir("cuir_noir", 0x211F22, 0x302C2D, 0x7C7268, 0x0C0B0C)

    def simple(nom, a, b, rug, metal=0.0, use=None, grain=300.0, force=0.3):
        m = Matiere(nom)
        lieu = m.lieu()
        c = m.mele(m.seuil(m.bruit(lieu, 90.0, 5.0), 0.35, 0.70), a, b)
        if use is not None:
            c = m.mele(m.fois(m.arete(0.0015, 6), m.seuil(m.bruit(lieu, 160.0, 5.0), 0.30, 0.58), 0.85), c, use)
        sale = m.fois(m.seuil(m.creux(0.010), 0.45, 0.92), 0.65)
        c = m.mele(sale, c, 0x2A2520)
        r = m.lerp(sale, m.plus(rug, m.fois(m.bruit(lieu, 50.0, 6.0), 0.18)), 0.85)
        M[nom] = m.fin(c, r, m.fois(metal, m.inv(m.fois(sale, 0.8))), m.bosses(m.bruit(lieu, grain, 3.0), force, 0.0006))

    simple("laiton", 0xD9AE62, 0x9A7038, 0.24, 1.0, 0xF6DCA0)
    simple("acier", 0x7E8086, 0x6C6E74, 0.30, 1.0, 0xD8D8D6)
    simple("gomme", 0x1B1A1C, 0x2A2829, 0.86, 0.0, 0x5C5750, 500.0, 0.6)
    simple("fil", 0xB7AB92, 0x93866C, 0.85)
    simple("fil_sombre", 0x1B2230, 0x2A3344, 0.85)
    simple("fil_cuir", 0xC49A62, 0xA27A48, 0.80)

    m = Matiere("soulier")
    d = PACK / "clothes/shoes04"
    lieu = m.lieu()
    c, _ = image(m, d / "shoes04_diffuse.png")
    c = m.mele(1.0, m.mele(0.35, c, 0x4A3A30), 0xF0DCCB, "MULTIPLY")
    arete = m.fois(m.arete(0.003, 6), m.seuil(m.bruit(lieu, 110.0, 6.0), 0.32, 0.60))
    c = m.mele(m.fois(arete, 0.7), c, 0x8C7058)
    terre = m.fois(m.seuil(m.n("SeparateXYZ", {0: lieu}, sortie=2), 0.075, 0.0), m.seuil(m.bruit(lieu, 55.0, 6.0), 0.30, 0.62))
    c = m.mele(m.fois(terre, 0.55), c, 0x7A6B55)
    nn, _ = image(m, d / "shoes04_normal.png", None, True)
    M["soulier"] = m.fin(c, m.lerp(terre, m.plus(0.42, m.fois(m.bruit(lieu, 80.0, 5.0), 0.26)), 0.88), 0.0, m.bosses(m.bruit(lieu, 420.0, 5.0), 0.3, 0.0010, m.n("NormalMap", {"Strength": 1.0, "Color": nn}, uv_map="uv")))

    # Cheveux : une masse sculptée, des mèches de plusieurs bruns.
    m = Matiere("cheveux")
    lieu = m.lieu()
    k = porte(m, "meche")
    c = m.mele(k, 0x2C1A12, 0x7A4E31)
    c = m.mele(m.fois(m.seuil(m.creux(0.010), 0.35, 0.95), 0.8), c, 0x150C08)
    M["cheveux"] = m.fin(c, m.plus(0.50, m.fois(k, 0.10)), 0.0, m.bosses(m.bruit(lieu, 500.0, 3.0), 0.3, 0.0005))
    return M


# --- Le modèle détaillé, et ses versions légères --------------------------------------------------------------------------

INCL = math.radians(14)  # la casquette, un peu relevée devant
CASQUE = np.array([-0.010, 0.0, 1.648])
CH, CV = np.array([math.cos(INCL), 0, math.sin(INCL)]), np.array([-math.sin(INCL), 0, math.cos(INCL)])
NOEUD = np.array([-0.118, 0.0, 1.600])


def os_poids(**k):
    w = np.zeros(len(NOMS))
    for n, x in k.items():
        w[RANG[n]] = x
    return w


class Atelier:
    """Rassemble les pièces : ce qui est détaillé, ce qui est léger, et comment l'un se cuit sur l'autre."""

    def __init__(self):
        self.pieces = []

    def met(self, nom, hauts, bas, ecart=0.006, poids=None, surface=None, teinte=0.0, densite=1.0, crans="hmb"):
        hauts = [o for h in hauts for o in (h if isinstance(h, list) else [h])]
        if bas is not None:
            n = len(bas["pos"])
            bas["w"] = np.tile(poids, (n, 1)) if poids is not None else surface.poids(bas["pos"]) if surface is not None else bas["w"]
            bas["teinte"] = np.full(n, teinte)
            bas["densite"] = densite
        self.pieces.append(dict(nom=nom, hauts=hauts, bas=bas, ecart=ecart, crans=crans))


def lit_tissu(sortie, nom):
    d = np.load(sortie / f"tireur-{nom}.npz")
    return d["v"].astype(float), [list(x) for x in d["f"]], d["w"].astype(float), d["f0"], int(d["n0"])


def detaille_tissu(nom, v, f, w, lignes, mat, extra=None, niveau=1):
    """Le tissu simulé, subdivisé, avec ses coutures en creux et les fronces qui les bordent."""
    vals = np.zeros((len(v), 1))
    v2, f2, _ = K.divise(v, f, vals, niveau)
    n = K.normales(v2, f2)
    from mathutils.kdtree import KDTree

    pts = np.concatenate([A.reechantillonne(l, max(8, int(U.longueurs(l)[-1] / 0.002)))[0] for l in lignes])
    s = np.concatenate([np.linspace(0, U.longueurs(l)[-1], max(8, int(U.longueurs(l)[-1] / 0.002))) for l in lignes])
    k = KDTree(len(pts))
    for i, p in enumerate(pts):
        k.insert(p, i)
    k.balance()
    d, ou = np.full(len(v2), 1.0), np.zeros(len(v2))
    for i, p in enumerate(v2):
        _, j, x = k.find(p)
        d[i], ou[i] = x, s[j]
    fronce = np.sin(ou * 520 + 2.2 * np.sin(ou * 61)) * (0.6 + 0.4 * np.sin(ou * 37))
    v2 = v2 + n * (-0.0022 * np.exp(-((d / 0.0022) ** 2)) + 0.0011 * np.exp(-(((d - 0.006) / 0.004) ** 2)) + 0.0010 * fronce * np.exp(-(((d - 0.010) / 0.009) ** 2)))[:, None]
    o = K.objet(nom, v2, f2)
    A.attribut(o, "couture", np.exp(-((d / 0.007) ** 2)))
    o.data.materials.append(mat)
    return o, v2, f2


def fil_le_long(nom, lignes, surf, mat, ecart=0.0055, cotes=(1,), **k):
    """Une surpiqûre à côté de chaque couture, posée sur le tissu."""
    out = []
    for i, l in enumerate(lignes):
        p, L = A.reechantillonne(A.doux(l, 2, False), max(8, int(U.longueurs(l)[-1] / 0.004)))
        q = [surf.pres(x) for x in p]
        t, w, n = A.cadre_courbe(p, np.array([x[1] for x in q]), False)
        for c in cotes:
            r = [surf.pres(x) for x in p + w * ecart * c]
            out.append(A.points_de_couture(f"{nom}{i}", np.array([x[0] + x[1] * 0.0002 for x in r]), np.array([x[1] for x in r]), mat, **k))
    return out


def details(c, sortie, dit, M, crans=True):
    a = Atelier()
    repos = c.pose()
    peau = c.groupe["body"].max() + 1
    W = c.W

    # --- Le corps, tête et mains -----------------------------------------------------------------------------
    mains, avance = repos, np.full(len(repos), -1.0)
    for cote, ang, pouce in (("d", {2: (30, 42, 22), 3: (62, 74, 42), 4: (66, 76, 44), 5: (70, 74, 44)}, (18, 26, 22)), ("g", {2: (22, 26, 14), 3: (27, 31, 17), 4: (31, 34, 19), 5: (35, 36, 20)}, (8, 14, 12))):
        mains, av = c.plie_doigts(mains, cote, ang, pouce)
        avance = np.maximum(avance, av)
    peau_v = mains
    fb = c.faces("body")
    s_corps = A.Surface(peau_v[:peau], [c.f[i] for i in fb], W[:peau])
    crane = A.Surface(peau_v[:peau], [c.f[i] for i in fb if all(W[j, RANG["tete"]] > 0.5 for j in c.f[i])], W[:peau])

    def chair(nom, garde, niveau, gant=None):
        ff = [i for i in fb if garde(np.array(c.f[i]))]
        v, f, num = K.extrait(peau_v, [c.f[i] for i in ff], [True] * len(ff))
        attrs = np.stack([np.zeros(len(num)) if gant is None else gant[num]], 1)
        # Les UV suivent la subdivision : on passe par un objet.
        o = K.objet(nom, v, f)
        o.data.uv_layers.new(name="uv").data.foreach_set("uv", np.array([c.vt[j] for i in ff for j in c.ft[i]], np.float32).ravel())
        for k, n in enumerate(("gant",)):
            A.attribut(o, n, attrs[:, k])
        s = o.modifiers.new("s", "SUBSURF")
        s.levels = s.render_levels = niveau
        me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        bpy.data.objects.remove(o)
        o = bpy.data.objects.new(nom, me)
        bpy.context.scene.collection.objects.link(o)
        me.materials.append(M["peau"])
        t = np.concatenate([[(x[0], x[k], x[k + 1]) for k in range(1, len(x) - 1)] for x in f])
        tu = np.concatenate([[(c.ft[i][0], c.ft[i][k], c.ft[i][k + 1]) for k in range(1, len(c.ft[i]) - 1)] for i in ff])
        uniq, inv = np.unique(np.stack([t.ravel(), tu.ravel()], 1), axis=0, return_inverse=True)
        nor = K.normales(v, f)
        bas = A.a_l_echelle(U.piece(v[uniq[:, 0]], nor[uniq[:, 0]], c.vt[uniq[:, 1]], inv.reshape(-1, 3)))
        bas["w"] = W[num][uniq[:, 0]]
        return o, bas

    # Ce que la casquette, le col et la bouche fermée cachent ne se dessine pas.
    haut_casque = lambda v: (v - CASQUE) @ CV
    visible = np.ones(len(repos), bool)
    for i in np.nonzero(W[:peau, RANG["tete"]] + W[:peau, RANG["cou"]] > 0.5)[0]:
        p = peau_v[i]
        if haut_casque(p) > 0.016 or p[2] < 1.452:
            visible[i] = False
    garde_tete = lambda q: visible[q].any() and (W[q][:, [RANG["tete"], RANG["cou"]]].sum(1) > 0.5).all()
    o, bas = chair("tete", garde_tete, 2)
    a.met("tete", [o], bas, 0.004, densite=1.9)
    for d, mat, cib in (("eyes/low-poly", "oeil", None), ("eyebrows/eyebrow001", "sourcil", None), ("eyelashes/eyelashes01", "cil", None)):
        v, vt, f, ft, w = c.ajuste(d)
        v = c.pose(points=v, poids=c.nos_poids(w))
        o = K.objet(mat, v, f)
        o.data.uv_layers.new(name="uv").data.foreach_set("uv", np.array([vt[i] for x in ft for i in x], np.float32).ravel())
        o.data.materials.append(M[mat])
        if mat == "oeil":
            m_ = o.modifiers.new("s", "SUBSURF")
            m_.levels = m_.render_levels = 2
            n = K.normales(v, f)
            for s in (1, -1):
                g = [i for i, x in enumerate(f) if (v[x][:, 1] * s > 0).all() and n[x][:, 0].mean() > 0.35]
                t = np.array([(f[i][0], f[i][k], f[i][k + 1]) for i in g for k in range(1, len(f[i]) - 1)])
                q, t2 = np.unique(t, return_inverse=True)
                b = A.a_l_echelle(U.piece(v[q], n[q], v[q][:, [1, 2]], t2.reshape(-1, 3)))
                a.met(f"oeil_{'g' if s > 0 else 'd'}", [o], b, 0.003, poids=os_poids(tete=1), densite=2.2)
        else:
            a.met(mat, [o], None)

    gant = np.where((avance < 0.62) & (W[:, [RANG["main_g"], RANG["main_d"]]].sum(1) > 0.35), 1.0, 0.0)
    for cote in "gd":
        r = RANG[f"main_{cote}"]
        o, bas = chair(f"main_{cote}", lambda q: (W[q][:, r] > 0.25).all(), 3, gant)
        # Le cuir a une épaisseur : le doigt sort d'un bord net.
        v = K.points(o.data)
        g = np.empty(len(v), np.float32)
        o.data.attributes["gant"].data.foreach_get("value", g)
        net = np.clip((g - 0.42) / 0.16, 0, 1)
        n = K.normales(v, [list(p.vertices) for p in o.data.polygons])
        pli = 0.00022 * np.sin(v[:, 2] * 900 + 3 * np.sin(v[:, 0] * 300)) * net
        o.data.vertices.foreach_set("co", (v + n * (0.0016 * net + pli)[:, None]).astype(np.float32).ravel())
        o.data.attributes["gant"].data.foreach_set("value", net.astype(np.float32))
        A.attribut(o, "ourlet", np.exp(-(((g - 0.62) / 0.10) ** 2)))
        a.met(f"main_{cote}", [o], bas, 0.004, densite=1.15)

    # --- La veste ------------------------------------------------------------------------------------------------
    v, f, w, f0, n0 = lit_tissu(sortie, "veste")
    b = w[:, BRAS].sum(1)
    n = K.normales(v, f)
    x_dos = np.interp(v[:, 2], [0.95, 1.10, 1.30, 1.40, 1.47], [-0.002, 0.000, -0.004, -0.020, -0.030])
    cote = np.sign(v[:, 1])
    M_bras = {s: REPOS_MONDE[f"{o}_{s}"] for s in "gd" for o in ("bras",)}
    avb = {s: REPOS_MONDE[f"avantbras_{s}"] for s in "gd"}

    def dans(m, p):
        r = np.array(m.to_3x3())
        return (p - np.array(m.translation)) @ r

    # Le long du bras : devant ou derrière, d'un repère qui passe du bras à l'avant-bras.
    xb = np.zeros(len(v))
    for s, sg in (("g", 1), ("d", -1)):
        k = cote == sg
        u1, u2 = dans(M_bras[s], v[k]), dans(avb[s], v[k])
        t = np.clip((u2[:, 2] + 0.03) / -0.06, 0, 1)
        xb[k] = (u1[:, 0] + 0.006) * (1 - t) + (u2[:, 0] + 0.002) * t
    g_manche = b - 0.52
    g_cote = np.where(b < 0.5, v[:, 0] - x_dos, xb)
    lisse_ = lambda g, n_=6: K.lisse(np.repeat(g[:, None], 3, 1), f, n_)[:, 0]  # `f` : le vêtement en cours
    g_manche, g_cote = lisse_(g_manche, 10), lisse_(g_cote, 4)
    x_en = lambda p: np.interp(p[:, 2], [0.95, 1.10, 1.30, 1.40, 1.47], [-0.002, 0.000, -0.004, -0.020, -0.030])
    longues = lambda L, m=0.10: [l for l in L if U.longueurs(l)[-1] > m]
    L_manche, L_cote, L_yoke = longues(A.contour(v, f, g_manche)), longues(A.contour(v, f, g_cote)), longues(A.borne(A.contour(v, [x for x in f if b[x].max() < 0.54], v[:, 2] - 1.345), lambda p: p[:, 0] < x_en(p)), 0.2)
    dit("coutures de la veste", len(L_manche), len(L_cote), len(L_yoke))
    o, v2, f2 = detaille_tissu("veste", v, f, w, L_manche + L_cote + L_yoke, M["veste"])
    s_veste = A.Surface(v, f, w)
    s_fin = A.Surface(v2, f2, None)
    s_buste = A.Surface(v, [x for x in f if b[x].max() < 0.55], w)
    fils = fil_le_long("fil_veste", L_manche + L_yoke, s_veste, M["fil_sombre"], cotes=(1, -1)) + fil_le_long("fil_veste", L_cote, s_veste, M["fil_sombre"])
    ourlet = [A.reechantillonne(l, 200)[0] for l in longues(A.contour(v, [x for x in f if b[x].max() < 0.5], v[:, 2] - 0.990), 0.3)]
    fils += fil_le_long("ourlet", ourlet, s_veste, M["fil_sombre"])
    # Épaulière de cuir piquée, là où la crosse s'appuie ; poche de poitrine de l'autre côté.
    P, N = A.pose_sur(s_fin, (0.10, -0.098, 1.335), (0, 1, 0.25), 0.095, 0.120, 44, 36)
    u = np.linspace(-1, 1, P.shape[1])[None]
    h = np.linspace(-1, 1, P.shape[0])[:, None]
    los = np.abs(np.sin((u * 2.4 + h * 3.0) * math.pi / 2)) * np.abs(np.sin((u * 2.4 - h * 3.0) * math.pi / 2))
    bord = np.clip((1 - np.maximum(np.abs(u), np.abs(h))) / 0.06, 0, 1) ** 0.5
    H = bord * (0.0020 + 0.0036 * los**0.5)
    epaule = [A.nappe("epauliere", P + N * H[..., None], M["cuir"], sens=1)]
    S = P + N * (H + 0.0002)[..., None]
    i0, i1, j0, j1 = 3, P.shape[0] - 4, 3, P.shape[1] - 4
    tour = lambda Q: np.concatenate([Q[i1, j0 : j1 + 1][::-1], Q[i0:i1, j0][::-1], Q[i0, j0 : j1 + 1], Q[i0:i1, j1]])
    epaule.append(A.points_de_couture("epauliere_fil", tour(S), tour(N), M["fil_cuir"], ferme=True))
    poches = A.poche("poche", s_fin, (0.10, 0.092, 1.255), (0, 1, 0), 0.092, 0.105, M["veste"], M["fil_sombre"])
    # Fermeture éclair de biais.
    z = np.linspace(0.982, 1.468, 90)
    y = np.interp(z, [0.98, 1.20, 1.47], [0.030, 0.012, -0.002])
    q = [s_buste.rayon((0.5, yy, zz), (-1, 0, 0)) for yy, zz in zip(y, z)]
    L = A.doux(np.array([x[0] for x in q]), 2.5, False)
    Nz = A.doux(np.array([x[1] for x in q]), 6, False)
    ruban, _ = A.ruban("fermeture", L, Nz, 0.040, 0.0030, M["veste"], bas=8, fil=M["fil_sombre"])
    gorge, _ = A.ruban("fermeture_bande", L + A.unit(Nz) * 0.0022, Nz, 0.0125, 0.0014, M["maille"], bas=8)
    Ld, lon = A.reechantillonne(L, int(U.longueurs(L)[-1] / 0.0030))
    td, wd, nd = A.cadre_courbe(Ld, np.stack([np.interp(np.linspace(0, 1, len(Ld)), np.linspace(0, 1, len(Nz)), Nz[:, k]) for k in range(3)], 1), False)
    dent = A.boite("dent", np.eye(4), 0.0034, 0.0017, 0.0018, M["laiton"], 0.0004, 1)
    sg = np.where(np.arange(len(Ld)) % 2 == 0, 1, -1)[:, None]
    dents = U.disperse("dents", dent, [U.repere(p, x, m) for p, x, m in zip(Ld + nd * 0.0042 + wd * sg * 0.0011, wd, nd)], M["laiton"])
    kz = -7
    curseur = [A.boite("curseur", U.repere(Ld[kz] + nd[kz] * 0.0062, td[kz], nd[kz]), 0.013, 0.0095, 0.0045, M["laiton"], 0.0015, 3), A.boite("tirette", U.repere(Ld[kz] + nd[kz] * 0.0085 - td[kz] * 0.018, td[kz], nd[kz]), 0.024, 0.0055, 0.0018, M["laiton"], 0.0008, 2), A.anneau("anneau", Ld[kz] + nd[kz] * 0.0085 - td[kz] * 0.006, nd[kz], 0.0032, 0.0008, M["laiton"], 16, 6)]
    # La version légère : le maillage d'avant la subdivision, posé dans la moyenne des plis.
    vl = K.lisse(v, f, 5)
    nl = K.lisse(K.normales(vl, f), f, 3)
    zone = (b[:n0] > 0.52) * (1 + (cote[:n0] > 0)) * 2 + (g_cote[:n0] > 0)
    zt = np.array([np.bincount(zone[t].astype(int), minlength=8).argmax() for t in f0])
    plats, src = A.developpe(vl[:n0], f0, zt, nl[:n0])
    for p, i in zip(plats, src):
        p["w"] = w[:n0][i]
    bas = U.reunit(*plats) | {"w": np.concatenate([p["w"] for p in plats])}
    a.met("veste", [o, fils, epaule, poches, ruban, gorge, dents, curseur], bas, 0.013)
    dit("veste")

    # --- Le pantalon -----------------------------------------------------------------------------------------------
    v, f, w, f0, n0 = lit_tissu(sortie, "pantalon")
    f = [x for x in f if v[x][:, 2].max() < 0.995]
    jambe = np.zeros(len(v))
    for s, sg in (("g", 1), ("d", -1)):
        k = np.sign(v[:, 1]) == sg
        u1, u2 = dans(REPOS_MONDE[f"cuisse_{s}"], v[k]), dans(REPOS_MONDE[f"tibia_{s}"], v[k])
        t = np.clip((0.04 - u2[:, 2]) / 0.08, 0, 1)
        jambe[k] = (u1[:, 0] + 0.004) * (1 - t) + (u2[:, 0] + 0.012) * t
    haut = np.clip((v[:, 2] - 0.78) / 0.18, 0, 1)
    g_j = lisse_(jambe * (1 - haut) + (v[:, 0] - 0.004) * haut, 14)
    L_j = longues(A.contour(v, f, g_j), 0.15)
    L_m = longues(A.borne(A.contour(v, f, v[:, 1]), lambda p: p[:, 2] > 0.80), 0.08)
    o, v2, f2 = detaille_tissu("pantalon", v, f, w, L_j + L_m, M["sombre"])
    s_pant, s_pfin = A.Surface(v, f, w), A.Surface(v2, f2, None)
    fils = fil_le_long("fil_pantalon", L_j, s_pant, M["fil_sombre"], cotes=(1, -1))
    sus = []
    for s, sg in (("g", 1), ("d", -1)):
        # Genouillère : une pièce doublée, surpiquée de trois lignes.
        at = np.array(REPOS_MONDE[f"tibia_{s}"].translation) + (0.06, 0, 0.015)
        P, N = A.pose_sur(s_pfin, at, (0, 1, 0), 0.118, 0.175, 40, 28)
        u = np.linspace(-1, 1, P.shape[1])[None]
        h = np.linspace(-1, 1, P.shape[0])[:, None]
        bord = np.clip((1 - np.maximum(np.abs(u), np.abs(h))) / 0.05, 0, 1) ** 0.5
        cote_ = np.abs(np.sin(h * math.pi * 2.5)) ** 0.4
        H = bord * (0.0018 + 0.0030 * cote_)
        sus.append(A.nappe("genou", P + N * H[..., None], M["sombre"], sens=1))
        S = P + N * (H + 0.0002)[..., None]
        i0, i1, j0, j1 = 2, P.shape[0] - 3, 2, P.shape[1] - 3
        sus.append(A.points_de_couture("genou_fil", tour(S), tour(N), M["fil_sombre"], ferme=True))
    sus += A.poche("poche_cuisse", s_pfin, (0.03, 0.19, 0.735), (1, 0, 0), 0.115, 0.150, M["sombre"], M["fil_sombre"], ventre=0.009)
    vl = K.lisse(v, f, 5)
    nl = K.lisse(K.normales(vl, f), f, 3)
    zone = (v[:n0, 1] > 0) * 2 + (g_j[:n0] > 0)
    zt = np.array([np.bincount(zone[t].astype(int), minlength=4).argmax() for t in f0])
    garde = (v[f0][:, :, 2].min(1) > 0.355) & (v[f0][:, :, 2].max(1) < 1.0)
    plats, src = A.developpe(vl[:n0], f0[garde], zt[garde], nl[:n0])
    for p, i in zip(plats, src):
        p["w"] = w[:n0][i]
    bas = U.reunit(*plats) | {"w": np.concatenate([p["w"] for p in plats])}
    a.met("pantalon", [o, fils, sus], bas, 0.012, densite=0.85)
    dit("pantalon")

    # --- Bottes ------------------------------------------------------------------------------------------------------
    v0, vt, fs, fts, w0 = c.ajuste("clothes/shoes04")
    ws = c.nos_poids(w0)
    vs = c.pose(points=v0, poids=ws)
    for s, sg in (("g", 1), ("d", -1)):
        botte(a, c, M, s, sg, vs, fs, ws, s_corps, s_pant)
    dit("bottes, dessous des semelles à", round(float(min(K.points(o.data)[:, 2].min() for p in a.pieces if p["nom"].startswith("soulier") for o in p["hauts"])), 4))

    ceinture_et_sangle(a, M, s_buste, s_veste, s_pant, tour, dit)
    col_et_poignets(a, M, s_corps, s_veste, dans, dit)
    casquette(a, M, crane, dit)
    cheveux(a, M, crane, s_corps, dit)
    return a


def botte(a, c, M, s, sg, vs, fs, ws, corps, pant):
    """Le soulier du paquet CC0, et une tige de cuir lacée jusqu'au mollet, plissée à la cheville."""
    d = c.ajuste("clothes/shoes04")
    vt, fts = d[1], d[3]
    g = [i for i, x in enumerate(fs) if (vs[x][:, 1] * sg > 0).all() and vs[x][:, 2].mean() < 0.118]
    v, f, num = K.extrait(vs, [fs[i] for i in g], [True] * len(g))
    from tripot.squelette import CHEVILLE

    pied = np.array(REPOS_MONDE[f"pied_{s}"])
    l = (v - pied[:3, 3]) @ pied[:3, :3]
    l[:, 2] += CHEVILLE
    # Le dessous n'est pas droit : on mesure le talon et la pointe, puis on étire vers le sol ce qui est sous la cheville.
    x0, x1 = np.quantile(l[:, 0], (0.02, 0.98))
    talon, pointe = l[l[:, 0] < x0 + 0.05][:, 2].min(), l[l[:, 0] > x1 - 0.09][:, 2].min()
    fond = np.interp(l[:, 0], [x0 + 0.03, x1 - 0.05], [talon, pointe])
    l[:, 2] = np.where(l[:, 2] < 0.105, 0.0095 + (l[:, 2] - fond) * (0.105 - 0.0095) / (0.105 - fond), l[:, 2])
    if sg > 0:
        print(f"soulier : talon à {talon:.3f}, pointe à {pointe:.3f}")
    v = (l - (0, 0, CHEVILLE)) @ pied[:3, :3].T + pied[:3, 3]
    o = K.objet("soulier", v, f)
    o.data.uv_layers.new(name="uv").data.foreach_set("uv", np.array([vt[j] for i in g for j in fts[i]], np.float32).ravel())
    m = o.modifiers.new("s", "SUBSURF")
    m.levels = m.render_levels = 1
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(o)
    o = bpy.data.objects.new("soulier", me)
    bpy.context.scene.collection.objects.link(o)
    me.materials.append(M["soulier"])
    t = np.concatenate([[(x[0], x[k], x[k + 1]) for k in range(1, len(x) - 1)] for x in f])
    tu = np.concatenate([[(fts[i][0], fts[i][k], fts[i][k + 1]) for k in range(1, len(fts[i]) - 1)] for i in g])
    uniq, inv = np.unique(np.stack([t.ravel(), tu.ravel()], 1), axis=0, return_inverse=True)
    nor = K.normales(v, f)
    bas = A.a_l_echelle(U.piece(v[uniq[:, 0]], nor[uniq[:, 0]], vt[uniq[:, 1]], inv.reshape(-1, 3)))
    bas["w"] = ws[num][uniq[:, 0]]
    a.met(f"soulier_{'g' if sg > 0 else 'd'}", [o], bas, 0.005, densite=0.8)

    semelle(a, M, s, l, pied, CHEVILLE)
    ge, ch = np.array(REPOS_MONDE[f"tibia_{s}"].translation), np.array(REPOS_MONDE[f"pied_{s}"].translation)

    def anneau(z, n, flou):
        k = (z - ch[2]) / (ge[2] - ch[2])
        at = ch + (ge - ch) * k + (-0.004 - 0.016 * min(1, max(0, k)), 0, 0)
        # Seule cette jambe compte : l'autre est loin.
        return A.tour_de([corps], at, (1, 0, 0), (0, 1, 0), n, flou=flou, loin=0.095), at

    Z = np.linspace(0.082, 0.400, 90)
    n = 128
    th = np.linspace(0, U.TAU, n, endpoint=False)
    R, N = [], []
    for z in Z:
        p, at = anneau(z, n, 5)
        d_ = A.unit((p - at) * (1, 1, 0))
        k = (z - 0.082) / 0.318
        gros = 0.0085 + 0.0055 * k + 0.0025 * np.exp(-(((z - 0.150) / 0.05) ** 2))
        # Plis de marche, surtout devant et derrière la cheville, qui montent en s'effaçant.
        pli = 0.0042 * np.exp(-(((z - 0.150) / 0.045) ** 2)) + 0.0014
        h = np.sin(z * 330 + 1.6 * np.sin(th * 2 + 0.7) + 0.8 * np.sin(th * 5 + sg)) * pli * (0.55 + 0.45 * np.cos(2 * th))
        ouvert = 0.0016 * np.exp(-((np.minimum(th, U.TAU - th) / 0.16) ** 2))
        R.append(p + d_ * (gros + h - ouvert)[:, None])
        N.append(d_)
    R, N = np.array(R), np.array(N)
    objs = [A.nappe("tige", R, M["cuir"], ferme=True)]
    objs += A.ruban("tige_haut", R[-2], N[-2], 0.024, 0.0032, M["cuir"], ferme=True, fil=M["fil_cuir"])[0]
    # Lacets : deux garants piqués, des œillets de laiton, neuf croisillons.
    for c_ in (1, -1):
        j = int(round(c_ * 0.34 / U.TAU * n)) % n
        objs += A.ruban("garant", R[6:86, j], N[6:86, j], 0.021, 0.0026, M["cuir"], bas=6, fil=M["fil_cuir"])[0]
    cou = [i for i in range(12, 84, 8)]
    J = lambda c_, x: int(round(c_ * x / U.TAU * n)) % n
    for q, i in enumerate(cou):
        for c_ in (1, -1):
            j = J(c_, 0.34)
            objs.append(A.anneau("oeillet", R[i, j] + N[i, j] * 0.0030, N[i, j], 0.0036, 0.0011, M["laiton"], 16, 6))
        if q + 1 < len(cou):
            for c_ in (1, -1):
                b_, e = R[i, J(c_, 0.34)] + N[i, J(c_, 0.34)] * 0.0040, R[cou[q + 1], J(-c_, 0.34)] + N[cou[q + 1], J(-c_, 0.34)] * 0.0040
                m_ = (b_ + e) / 2 + N[i, 0] * (0.0075 + 0.0015 * c_)
                t_ = np.linspace(0, 1, 14)[:, None]
                objs.append(U.tube("lacet", (1 - t_) ** 2 * b_ + 2 * t_ * (1 - t_) * m_ + t_**2 * e, 0.0019, 7, M["fil_sombre"], 0.02))
    i = cou[-1]
    for c_ in (1, -1):
        b_ = R[i, 0] + N[i, 0] * 0.008
        lat = np.array([-N[i, 0][1], N[i, 0][0], 0]) * c_
        t_ = np.linspace(0, 1, 20)
        boucle = b_ + lat * 0.026 * np.sin(t_ * math.pi)[:, None] * (1, 1, 1) + np.array([0, 0, 1.0]) * (0.010 * np.sin(t_ * 2 * math.pi) - 0.010 * np.sin(t_ * math.pi))[:, None] + N[i, 0] * 0.004 * np.sin(t_ * math.pi)[:, None]
        objs.append(U.tube("noeud", boucle, 0.0018, 7, M["fil_sombre"], 0.02))
        objs.append(U.tube("bout", b_ + (lat * 0.014) * t_[:, None] + np.array([0, 0, -0.045]) * (t_**1.5)[:, None] + N[i, 0] * 0.002, 0.0018, 7, M["fil_sombre"], 0.02))
    ki, kj = [2, 14, 26, 44, 66, 89], np.linspace(0, n, 11).astype(int)[:-1]
    Rb = np.stack([K_moy(R, i, 5) for i in ki])[:, kj]
    b = A.bas_nappe(np.roll(Rb, 5, 1), np.roll(N[ki][:, kj], 5, 1), ferme=True)
    w = pant.poids(b["pos"])
    t = np.clip((0.150 - b["pos"][:, 2]) / 0.07, 0, 1)[:, None]
    b["w"] = (os_poids(**{f"tibia_{s}": 1})[None] * (1 - t) + os_poids(**{f"pied_{s}": 1})[None] * t)
    a.met(f"tige_{s}", objs, b, 0.011, densite=0.9)
    # Le bord du haut, vu de dessus : un revers sombre, sans quoi la botte serait creuse.
    q = np.stack([R[-1][kj] , R[-1][kj] - N[-1][kj] * 0.016 - (0, 0, 0.012)])
    h_ = A.nappe("revers", np.stack([R[-1] + (0, 0, 0.001), R[-1] - N[-1] * 0.016 - (0, 0, 0.012)]), M["cuir"], ferme=True)
    a.met(f"revers_{s}", [h_], A.bas_nappe(q, np.repeat(np.array([[[0, 0, 1.0]]]), 2, 0).repeat(len(kj), 1), ferme=True), 0.004, poids=os_poids(**{f"tibia_{s}": 1}), densite=0.5)


def semelle(a, M, s, v, pied, cheville):
    """Semelle de gomme à talon, sous le soulier : le contour de l'empreinte, débordant un peu, et ses crans."""
    from mathutils import Vector
    from mathutils.geometry import convex_hull_2d

    bas = v[v[:, 2] < 0.040][:, :2]
    h = bas[[int(i) for i in convex_hull_2d([Vector(x) for x in bas])]]
    # Cambrure : l'empreinte se resserre au milieu.
    q = A.reechantillonne(np.concatenate([h, np.zeros((len(h), 1))], 1), 140, ferme=True)[0][:, :2]
    q = A.doux(q, 3)
    av, lat = np.array([1.0, 0]), np.array([0, 1.0])
    m = q.mean(0)
    x, y = (q - m) @ av, (q - m) @ lat
    L = np.ptp(x)
    t = (x - x.min()) / L
    y = y * (1 - 0.16 * np.exp(-(((t - 0.42) / 0.14) ** 2)))
    n2 = A.unit(np.stack([np.gradient(np.append(y, y[0]))[:-1], -np.gradient(np.append(x, x[0]))[:-1]], 1))
    if (n2 * np.stack([x, y], 1)).sum() < 0:
        n2 = -n2
    monde = lambda p: (p - (0, 0, cheville)) @ pied[:3, :3].T + pied[:3, 3]
    P = lambda e, z: monde(np.concatenate([m + (x + n2[:, 0] * e)[:, None] * av + (y + n2[:, 1] * e)[:, None] * lat, np.broadcast_to(z, x.shape)[:, None]], 1))
    # Talon et avant touchent le sol, la voûte non ; la pointe se relève à peine.
    sol = 0.006 * np.exp(-(((t - 0.40) / 0.085) ** 4)) + 0.005 * np.clip((t - 0.86) / 0.14, 0, 1) ** 2
    cran = 0.0016 * (np.sin(np.arange(140) / 140 * U.TAU * 46) > 0.2) * (sol < 0.003)
    haut = 0.0150 + 0.003 * np.clip((t - 0.80) / 0.2, 0, 1) ** 2
    R = [P(-0.012, haut), P(0.0015, haut), P(0.0034, haut - 0.0015), P(0.0036, haut - 0.004), P(0.0022, haut - 0.005), P(0.0032, haut - 0.006), P(0.0034 - cran, sol + 0.003), P(0.0020 - cran, sol), P(-0.012, sol + 0.0004), P(-0.028, sol + 0.0004)]
    o = [A.nappe("semelle", np.array(R), M["gomme"], ferme=True), A.points_de_couture("trepointe", P(0.0006, haut + 0.0004), pied[:3, 2], M["fil_cuir"], long=0.006, vide=0.0025, r=0.0008, ferme=True)]
    kj = np.linspace(0, 140, 15).astype(int)[:-1]
    n3 = np.concatenate([n2[:, :1] * av + n2[:, 1:] * lat, np.zeros((140, 1))], 1) @ pied[:3, :3].T
    hz = pied[:3, 2]
    B, N = np.array([P(-0.008, haut), P(0.0036, haut - 0.001), P(0.0034, sol), P(-0.030, sol)])[:, kj], np.stack([n3 * 0.2 + hz, n3 + hz * 0.3, n3 - hz * 0.5, np.broadcast_to(-hz, n3.shape)])[:, kj]
    b = A.bas_nappe(B, A.unit(N), ferme=True)
    loc = (b["pos"] - pied[:3, 3]) @ pied[:3, :3]
    f = np.clip((loc[:, 0] - m[0] - x.min() - 0.66 * L) / (0.10 * L) + 0.5, 0, 1)[:, None]
    b["w"] = os_poids(**{f"pied_{s}": 1})[None] * (1 - f) + os_poids(**{f"orteils_{s}": 1})[None] * f
    a.met(f"semelle_{s}", o, b, 0.004, densite=0.6)


def K_moy(R, i, n):
    return R[max(0, i - n) : i + n + 1].mean(0)


def ceinture_et_sangle(a, M, buste, veste, pant, tour, dit):
    c0 = np.array([-0.004, 0, TAILLE_Z])
    p = A.tour_de([buste, pant], c0, (1, 0, 0), (0, 1, 0), 240, flou=6)
    n = A.unit((p - c0) * (1, 1, 0))
    objs, b = A.ruban("ceinture", p + n * 0.0055, n, 0.044, 0.0045, M["cuir"], ferme=True, bas=26, fil=M["fil_cuir"])
    # Boucle, passant, trous.
    i = 4
    m = U.repere(p[i] + n[i] * 0.0130, np.roll(p, -1, 0)[i] - p[i], n[i])
    X, Z = m[:3, 0], np.cross(m[:3, 2], m[:3, 0])
    coin = np.array([(x, y) for x, y in ((-0.026, -0.027), (0.026, -0.027), (0.026, 0.027), (-0.026, 0.027))])
    cadre = np.array([m[:3, 3] + X * x + Z * y for x, y in _arrondi(coin, 0.010)])
    objs.append(U.tube("boucle", cadre, 0.0034, 10, M["laiton"], 0.05, ferme=True))
    objs.append(U.tube("ardillon", np.array([m[:3, 3] + X * x + n[i] * z for x, z in ((-0.024, 0.0035), (-0.01, 0.004), (0.01, 0.0035), (0.028, 0.003))]), 0.0022, 8, M["laiton"], 0.05))
    objs += A.ruban("passant", *_travers(p, n, 14, 0.052), 0.013, 0.0035, M["cuir"], bas=4)[0]
    for k in range(18, 40, 4):
        objs.append(A.anneau("trou", p[k] + n[k] * 0.0107, n[k], 0.0022, 0.0007, M["laiton"], 12, 5))
    a.met("ceinture", objs, b, 0.010, poids=os_poids(bassin=0.75, dos=0.25))
    # Trois étuis de cuir : deux à gauche, un dans le dos à droite.
    for q, (deg, l, h, e) in enumerate(((52, 0.066, 0.112, 0.030), (82, 0.066, 0.112, 0.030), (-128, 0.092, 0.100, 0.036))):
        k = int(round(math.radians(deg) % U.TAU / U.TAU * 240)) % 240
        t = A.unit(np.roll(p, -1, 0)[k] - p[k])
        m = np.eye(4)
        m[:3, 0], m[:3, 1], m[:3, 2] = -t, n[k], (0, 0, 1)
        m[:3, 3] = p[k] + n[k] * (e / 2 + 0.0105) - (0, 0, 0.022)
        sac = [A.boite("etui", m, l, e, h, M["cuir"], 0.007, 5)]
        r = m.copy()
        r[:3, 3] = m[:3, 3] + n[k] * 0.0022 + np.array([0, 0, h * 0.5 - h * 0.19])
        sac.append(A.boite("rabat", r, l + 0.005, e + 0.005, h * 0.42, M["cuir"], 0.007, 5))
        fa = r[:3, 3] + n[k] * (e / 2 + 0.0027)
        u, z = -t, np.array([0, 0, 1.0])
        s = _arrondi(np.array([(-l / 2 + 0.005, -h * 0.21 + 0.005), (l / 2 - 0.005, -h * 0.21 + 0.005), (l / 2 - 0.005, h * 0.19 - 0.005), (-l / 2 + 0.005, h * 0.19 - 0.005)]), 0.006)
        sac.append(A.points_de_couture("etui_fil", np.array([fa + u * x + z * y for x, y in s]), n[k], M["fil_cuir"], ferme=True))
        at = fa - z * h * 0.13
        clou = U.tour("bouton", U.profil([(0, 0.0036), (0.004, 0.0034, 0.0015), (0.0068, 0.0012, 0.001), (0.0070, -0.001)], 0.0004), 24, M["laiton"], sens=-1)
        sac.append(U.disperse("bouton", clou, [U.repere(at, u, n[k])], M["laiton"]))
        b = A.boite_bas(m, l + 0.004, e + 0.004, h + 0.002, faces="abcde")
        a.met(f"etui_{q}", sac, b, 0.007, poids=os_poids(bassin=0.8, dos=0.2), densite=0.9)

    # La bretelle du fusil : de l'épaule gauche à la hanche droite, tendue sur le buste.
    ax = A.unit(np.array([0.0, 0.592, 0.806]))  # la direction de la sangle vue de face
    c1 = np.array([-0.010, -0.022, 1.262])
    p = A.tour_de([buste], c1, (1, 0, 0), ax, 260, flou=5)
    n = A.unit(p - c1)
    n = A.unit(np.array([buste.pres(x)[1] for x in p]) + n * 0.8)
    n = A.doux(n, 8)
    objs, b = A.ruban("bretelle", p + A.unit(n) * 0.0075, n, 0.036, 0.0030, M["cuir"], ferme=True, bas=26, fil=M["fil_cuir"])
    k = int(260 * 0.055)
    m = U.repere(p[k] + A.unit(n[k]) * 0.0125, np.roll(p, -1, 0)[k] - p[k], n[k])
    X, Z = m[:3, 0], np.cross(m[:3, 2], m[:3, 0])
    for x0 in (-0.009, 0.009):
        objs.append(U.tube("coulant", np.array([m[:3, 3] + X * (x + x0) + Z * y for x, y in _arrondi(np.array([(-0.007, -0.022), (0.007, -0.022), (0.007, 0.022), (-0.007, 0.022)]), 0.005)]), 0.0021, 8, M["laiton"], 0.05, ferme=True))
    a.met("bretelle", objs, b, 0.009, surface=buste)
    dit("ceinture et bretelle")


def _travers(p, n, k, h):
    z = np.linspace(-h / 2, h / 2, 12)
    d = 0.0100 + 0.0 * z
    return np.array([p[k] + n[k] * e + (0, 0, x) for x, e in zip(z, d)]), np.repeat(n[k][None], 12, 0)


def _arrondi(p, r, n=6):
    """Contour fermé aux coins ronds."""
    out = []
    for a, b, c in zip(np.roll(p, 1, 0), p, np.roll(p, -1, 0)):
        u, v = b + A.unit(a - b) * r, b + A.unit(c - b) * r
        out += [(1 - t) ** 2 * u + 2 * t * (1 - t) * b + t * t * v for t in np.linspace(0, 1, n)]
    q = np.array(out)
    fin = []
    for a, b in zip(q, np.roll(q, -1, 0)):
        k = max(1, int(np.linalg.norm(b - a) / 0.003))
        fin += [a + (b - a) * i / k for i in range(k)]
    return np.array(fin)


def col_et_poignets(a, M, corps, veste, dans, dit):
    # Col montant, ouvert devant, doublé.
    n, ouv = 120, 0.20
    Z = np.linspace(0, 1, 16)
    ext, nor = [], []
    for k in Z:
        at = np.array([-0.022 + 0.018 * k, 0, 1.448 + 0.074 * k])
        d1, d2 = A.unit(np.array([1, 0, -0.24])), np.array([0, 1.0, 0])
        th = np.linspace(ouv, U.TAU - ouv, n)
        p = A.tour_de([corps], at, d1, d2, n, ouv, U.TAU - ouv, flou=3, loin=0.11)
        r = np.linalg.norm(p - at, axis=1)
        r = np.minimum(r, 0.078)
        d_ = np.cos(th)[:, None] * d1 + np.sin(th)[:, None] * d2
        coin = 0.020 * (np.clip(1 - np.minimum(th - ouv, U.TAU - ouv - th) / 0.22, 0, 1) ** 2) * k
        q = at + d_ * (r + 0.013 + 0.007 * k + 0.0012 * np.sin(th * 9 + 3 * k) * k)[:, None] - np.array([0, 0, 1.0]) * coin[:, None]
        ext.append(q)
        nor.append(d_)
    ext, nor = np.array(ext), np.array(nor)
    e = 0.0045
    dedans = ext - nor * e
    haut = [ext[-1] + (0, 0, 0.0018) - nor[-1] * e * k for k in (0.2, 0.5, 0.8)]
    R = np.concatenate([ext, np.array(haut), dedans[::-1]])
    objs = [A.nappe("col", R, M["veste"])]
    for i in (1, -2):
        j = 3 if i > 0 else n - 4
        objs.append(A.points_de_couture("col_fil", ext[2:, j] + nor[2:, j] * 0.0002, nor[2:, j], M["fil_sombre"]))
    objs.append(A.points_de_couture("col_fil_haut", ext[-3, 3:-3] + nor[-3, 3:-3] * 0.0002, nor[-3, 3:-3], M["fil_sombre"]))
    kj = np.linspace(0, n - 1, 15).astype(int)
    Rb = np.stack([ext[0], ext[8], ext[-1] + (0, 0, 0.001), dedans[-1], dedans[7]])[:, kj]
    Nb = np.stack([nor[0], nor[8], nor[-1] + (0, 0, 0.8), -nor[-1] + (0, 0, 0.8), -nor[7]])[:, kj]
    b = A.bas_nappe(Rb, Nb)
    a.met("col", objs, b, 0.006, poids=os_poids(torse=0.45, cou=0.55))
    # Sous le col, un maillot de maille sombre, collé au cou.
    at = np.array([-0.014, 0, 1.462])
    p = A.tour_de([corps], at, A.unit(np.array([1, 0, -0.42])), (0, 1, 0), 90, flou=3, loin=0.10)
    nn = A.unit(p - at)
    rg = [p + nn * 0.0015 + (0, 0, 0.016), p + nn * 0.0050 + (0, 0, 0.017), p + nn * 0.0058 + (0, 0, 0.010), p + nn * 0.0070 - (0, 0, 0.012), p + nn * 0.020 - (0, 0, 0.040)]
    kj = np.linspace(0, 90, 13).astype(int)[:-1]
    a.met("maillot", [A.nappe("maillot", np.array(rg), M["maille"], ferme=True)], A.bas_nappe(np.array([rg[0], rg[2], rg[4]])[:, kj], np.stack([nn + (0, 0, 0.8), nn, nn + (0, 0, 0.5)])[:, kj], ferme=True), 0.005, poids=os_poids(cou=0.6, torse=0.4), densite=0.7)
    for s, sg in (("g", 1), ("d", -1)):
        m = np.array(REPOS_MONDE[f"main_{s}"])
        ax, xx, yy = m[:3, 2], m[:3, 0], m[:3, 1]
        at = m[:3, 3] + ax * 0.040
        p = A.tour_de([corps, veste], at, xx, yy, 120, flou=4, loin=0.09)
        nn = A.unit(p - at)
        objs, b = A.ruban("poignet", p + nn * 0.0025, nn, 0.092, 0.0042, M["cuir"], ferme=True, bas=12, fil=M["fil_cuir"], largeur=None)
        o2, _ = A.ruban("patte", p + nn * 0.0062 - ax * 0.014, nn, 0.019, 0.0028, M["cuir_noir"], ferme=True, bas=12, fil=M["fil_cuir"], marge=0.0028)
        k = 60 if sg < 0 else 60
        mm = U.repere(p[k] + nn[k] * 0.0108 - ax * 0.014, np.roll(p, -1, 0)[k] - p[k], nn[k])
        X, Z_ = mm[:3, 0], np.cross(mm[:3, 2], mm[:3, 0])
        o3 = U.tube("boucle_poignet", np.array([mm[:3, 3] + X * x + Z_ * y for x, y in _arrondi(np.array([(-0.008, -0.013), (0.008, -0.013), (0.008, 0.013), (-0.008, 0.013)]), 0.004)]), 0.0018, 8, M["laiton"], 0.05, ferme=True)
        a.met(f"poignet_{s}", [objs, o2, o3], b, 0.009, poids=os_poids(**{f"avantbras_{s}": 0.8, f"main_{s}": 0.2}))
    # Le brassard, large et clair ; au milieu, la bande à la couleur du joueur.
    m = np.array(REPOS_MONDE["bras_g"])
    ax, xx, yy = m[:3, 2], m[:3, 0], m[:3, 1]
    at = m[:3, 3] - ax * 0.128
    p = A.tour_de([veste], at, xx, yy, 160, flou=9, loin=0.12)
    nn = A.unit(p - at)
    objs, b = A.ruban("brassard", p + nn * 0.0045, nn, 0.082, 0.0026, M["clair"], ferme=True, bas=16, fil=M["fil"], bombe=0.0015)
    a.met("brassard", objs, b, 0.008, surface=veste)
    objs, b = A.ruban("bande", p + nn * 0.0074, nn, 0.030, 0.0014, M["teinte"], ferme=True, bas=16, fil=M["fil"], marge=0.0025)
    a.met("bande", objs, b, 0.004, surface=veste, teinte=1.0)
    dit("col, poignets et brassard")


def casquette(a, M, crane, dit):
    n = 180
    th = np.linspace(0, U.TAU, n, endpoint=False)
    ring = A.tour_de([crane], CASQUE, CH, (0, 1, 0), n, flou=5, loin=0.25)
    r0 = np.linalg.norm(ring - CASQUE, axis=1) + 0.0085
    D = np.cos(th)[:, None] * CH + np.sin(th)[:, None] * np.array([0, 1.0, 0])
    H = 0.096
    S = np.linspace(0, 1, 60)

    def calotte(s, plus=0.0):
        """Le dôme : droit au départ, surtout devant, puis rond ; jamais dans le crâne."""
        k = (1 - s**2.9) ** (1 / 2.25)
        h = H * s ** 0.96 * (1 + 0.05 * np.cos(th) * (1 - s))
        p = CASQUE + D * (r0 * k)[:, None] + CV * np.asarray(h)[:, None]
        return p

    R = np.array([calotte(s) for s in S])
    ct = CASQUE + CV * 0.030
    for i in range(len(R)):
        for j in range(0, n):
            d = A.unit(R[i, j] - ct)
            h = crane.rayon(ct + d * 0.25, -d, 0.25)
            if h:
                m = (h[0] - ct) @ d + 0.006
                l = (R[i, j] - ct) @ d
                if m > l:
                    R[i, j] = ct + d * m
    for _ in range(3):
        R[1:-1] = (R[1:-1] * 2 + R[:-2] + R[2:]) / 4
        R[1:-1] = (R[1:-1] * 2 + np.roll(R[1:-1], 1, 1) + np.roll(R[1:-1], -1, 1)) / 4
    N = np.zeros_like(R)
    du, dv = np.roll(R, -1, 1) - np.roll(R, 1, 1), np.gradient(R, axis=0)
    N = A.unit(np.cross(du, dv))
    N[-1] = CV
    if (N[5] * D).sum() < 0:
        N = -N
    # Six panneaux : une couture en creux, bombée de part et d'autre, et l'étoffe un peu molle.
    ph = (th + math.radians(30)) % math.radians(60)
    dist = np.minimum(ph, math.radians(60) - ph)
    P = R.copy()
    for i, s in enumerate(S):
        rr = np.linalg.norm(R[i] - CASQUE - CV * ((R[i] - CASQUE) @ CV)[:, None], axis=1)
        d = dist * rr
        P[i] += N[i] * (-0.0020 * np.exp(-((d / 0.0016) ** 2)) + 0.0009 * np.exp(-(((d - 0.005) / 0.003) ** 2)) + 0.0011 * np.sin(th * 7 + s * 9) * s * (1 - s) * 2)[:, None]
    o = A.nappe("calotte", P, M["veste"], ferme=True)
    objs = [o]
    for q in range(6):
        t0 = math.radians(30 + 60 * q)
        for c_ in (1, -1):
            L, NL = [], []
            for i, s in enumerate(S[:-4]):
                rr = max(0.02, np.linalg.norm(R[i, 0] - CASQUE - CV * ((R[i, 0] - CASQUE) @ CV)))
                x = ((t0 + c_ * 0.0052 / rr) / U.TAU * n) % n
                j, k = int(x) % n, x - int(x)
                L.append(P[i, j] * (1 - k) + P[i, (j + 1) % n] * k)
                NL.append(N[i, j])
            objs.append(A.points_de_couture("casquette_fil", np.array(L) + np.array(NL) * 0.0002, np.array(NL), M["fil_sombre"]))
        t1 = math.radians(60 * q)
        j = int(t1 / U.TAU * n) % n
        objs.append(A.anneau("oeillet", P[36, j] + N[36, j] * 0.0004, N[36, j], 0.0034, 0.0012, M["fil_sombre"], 18, 8))
    b_ = U.tour("bouton", U.profil([(0, 0.0065), (0.005, 0.0060, 0.003), (0.0085, 0.0022, 0.002), (0.0086, -0.002)], 0.0005), 28, M["veste"], sens=-1)
    objs.append(U.disperse("bouton", b_, [U.repere(P[-1].mean(0), CH, CV)], M["veste"]))
    ki, kj = [0, 14, 28, 40, 50, 59], np.linspace(0, n, 19).astype(int)[:-1]
    b = A.bas_nappe(R[ki][:, kj] + N[ki][:, kj] * 0.0006, N[ki][:, kj], ferme=True)
    # Le dôme se met à plat en rosace, sans étirer le sommet.
    k = len(kj) + 1
    rho = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(R[ki][::-1], axis=0), axis=2).mean(1))])[::-1]
    t_ = np.linspace(0, U.TAU, k)
    b["uv"] = np.stack([rho[:, None] * np.cos(t_), rho[:, None] * np.sin(t_)], -1).reshape(-1, 2) + rho[0]
    a.met("calotte", objs, b, 0.006, poids=os_poids(tete=1), densite=0.9)
    # Bandeau à la couleur du joueur.
    base = R[3] + N[3] * 0.0006
    objs, b = A.ruban("bandeau", base, N[3], 0.020, 0.0016, M["teinte"], ferme=True, bas=18, fil=M["fil"], marge=0.0025)
    a.met("bandeau", objs, b, 0.004, poids=os_poids(tete=1), teinte=1.0)

    # Visière : longue, creusée, piquée de huit lignes.
    m, q = 97, 40
    A0 = math.radians(66)
    t = np.linspace(-A0, A0, m)
    inner = np.stack([np.interp(t, np.concatenate([th - U.TAU, th]), np.concatenate([base[:, c]] * 2)) for c in range(3)], 1)
    loc = np.stack([(inner - CASQUE) @ CH, inner[:, 1], (inner - CASQUE) @ CV], 1)
    ym, av = np.abs(loc[:, 1]).max(), loc[:, 0].max()
    yy = np.sin(t / A0 * math.pi / 2)
    out = np.stack([av + 0.092 * (1 - np.abs(yy) ** 2.7) ** (1 / 1.35) + (loc[:, 0] - av) * np.abs(yy) ** 3, yy * (ym + 0.006 * (1 - yy**4)), 0 * t], 1)

    def visiere(v, dessus):
        p = loc * (1 - v) + out * v
        z = loc[:, 2] * (1 - v) + 0.0 * v - 0.010 - 0.020 * v - 4.6 * p[:, 1] ** 2 * (0.35 + 0.65 * v) + 0.004 * (1 - v)
        q_ = CASQUE + CH * p[:, :1] + np.array([0, 1.0, 0]) * p[:, 1:2] + CV * z[:, None]
        return q_ + CV * dessus

    Vv = np.linspace(-0.04, 1, q)
    piqure = lambda v: 0.0007 * (1 - np.exp(-(((v * 8.5) % 1 - 0.5) / 0.09) ** 2))
    ep = lambda v: 0.0021 * np.clip((1 - v) / 0.03, 0, 1) ** 0.5
    dessus = [visiere(v, ep(v) + piqure(v)) for v in Vv]
    dessous = [visiere(v, -ep(v) - piqure(v)) for v in Vv[::-1]]
    objs = [A.nappe("visiere", np.array(dessus + dessous), M["sombre"], sens=1)]
    for x in range(8):
        v = (x + 0.5) / 8.5
        if v < 0.97:
            objs.append(A.points_de_couture("visiere_fil", visiere(v, ep(v) + 0.0002)[3:-3], CV, M["fil_sombre"]))
    kj = np.linspace(0, m - 1, 11).astype(int)
    vb = [-0.03, 0.5, 1.0]
    Rb = np.array([visiere(v, ep(v) + 0.0006)[kj] for v in vb] + [visiere(v, -ep(v) - 0.0006)[kj] for v in (1.0, 0.5, -0.03)])
    Nb = np.array([np.repeat((CV * 1.0 + CH * x)[None], len(kj), 0) for x in (0, 0, 0.9)] + [np.repeat((-CV + CH * x)[None], len(kj), 0) for x in (0.9, 0, 0)])
    Rb = np.delete(Rb, 3, 0)
    Nb = np.delete(Nb, 3, 0)
    b = A.bas_nappe(Rb, A.unit(Nb))
    a.met("visiere", objs, b, 0.004, poids=os_poids(tete=1))
    dit("casquette")


def cheveux(a, M, crane, corps, dit):
    g = np.random.default_rng(5)
    ct = np.array([-0.010, 0, 1.628])

    def coule(p, q, n, haut):
        """Une mèche plaquée : de p à q en suivant le crâne, à la hauteur `haut`."""
        t = np.linspace(0, 1, n)[:, None]
        l = p * (1 - t) + q * t
        out = []
        for i, x in enumerate(l):
            d = A.unit(x - ct)
            h = crane.rayon(ct + d * 0.25, -d, 0.25)
            r = ((h[0] - ct) @ d if h else np.linalg.norm(x - ct)) + haut * math.sin(math.pi * min(1, 0.12 + 0.88 * t[i, 0]) * 0.5) * (1 if t[i, 0] < 0.85 else 1)
            out.append(ct + d * max(r, 0.0))
        out = np.array(out)
        # La fin rejoint le nœud, un peu à l'écart de la tête.
        k = np.clip((t - 0.72) / 0.28, 0, 1) ** 1.5
        return out * (1 - k) + (q * np.ones_like(out)) * k

    # Naissance des cheveux : de la tempe à la nuque, en passant derrière l'oreille.
    naissance = np.array([(0.066, 0.066, 1.655), (0.050, 0.074, 1.634), (0.032, 0.078, 1.624), (0.010, 0.079, 1.630), (-0.012, 0.078, 1.620), (-0.030, 0.074, 1.590), (-0.046, 0.066, 1.560), (-0.062, 0.050, 1.538), (-0.074, 0.028, 1.526), (-0.078, 0.0, 1.523)])
    N_ = lambda x, s: np.array([np.interp(x, np.linspace(0, 1, len(naissance)), naissance[:, c]) for c in range(3)]) * (1, s, 1)
    brins, mec = [], []

    def brin(c, r, seg=6):
        o = U.tube("meche", c, r, seg, None, 0.05)
        v, t = U.lit(o)
        bpy.data.objects.remove(o)
        brins.append((v, t))
        mec.append(np.full(len(v), g.uniform(0.1, 1.0)))

    for s in (1, -1):
        for k in range(230):
            x = g.uniform(0, 1)
            racine = N_(x, s)
            # Vers le haut, sous le bord de la casquette, il y a des racines aussi.
            racine = racine + np.array([-0.004, 0, 0.030]) * g.uniform(0, 1) ** 1.5 * (1 if x < 0.75 else 0.8)
            fin = NOEUD + np.array([0, g.normal(0, 0.006) + 0.006 * s, g.normal(0, 0.007)])
            c = coule(racine, fin, 18, g.uniform(0.0020, 0.0085))
            c += (np.sin(np.linspace(0, 9, 18) + g.uniform(0, 6)) * 0.0006)[:, None] * g.normal(size=3)
            r = g.uniform(0.0013, 0.0026)
            brin(c, lambda t, r=r: r * (0.25 + 0.75 * math.sin(math.pi * min(1, 0.08 + t * 0.92)) ** 0.5))
    axe = np.array([(-0.116, 0, 1.600), (-0.150, 0, 1.604), (-0.184, 0, 1.584), (-0.204, 0.003, 1.535), (-0.210, 0.006, 1.470), (-0.203, 0.008, 1.400), (-0.190, 0.006, 1.335), (-0.182, 0.004, 1.290)])
    fin_axe, long = A.reechantillonne(axe, 60)
    fin_axe = A.doux(fin_axe, 3, False)
    tt = np.linspace(0, 1, 60)
    T = A.cadre_courbe(fin_axe, np.array([0, 1.0, 0]), False)[0]
    Y = np.repeat(np.array([[0, 1.0, 0]]), 60, 0)
    X = A.unit(np.cross(T, Y))
    rayon = lambda t: 0.0085 + 0.0215 * np.sin(np.pi * np.clip(t * 0.98 + 0.02, 0, 1) ** 0.62) ** 0.9 * (1 - 0.35 * t)
    for k in range(330):
        ang, rho = g.uniform(0, U.TAU), math.sqrt(g.uniform(0.02, 1))
        bout = g.uniform(0.80, 1.0)
        t = np.linspace(0, bout, 26)
        a_ = ang + 0.5 * t * g.normal(0, 1) + 0.25 * np.sin(t * 6 + ang)
        rr = rayon(t) * rho * (1 + 0.10 * np.sin(t * 9 + k))
        c = np.stack([np.interp(t, tt, fin_axe[:, i]) for i in range(3)], 1)
        xx = np.stack([np.interp(t, tt, X[:, i]) for i in range(3)], 1)
        c = c + xx * (np.cos(a_) * rr)[:, None] + np.array([0, 1.0, 0]) * (np.sin(a_) * rr * 0.82)[:, None]
        r = g.uniform(0.0014, 0.0030)
        brin(c, lambda t, r=r: r * (0.35 + 0.65 * math.sin(math.pi * min(1, 0.15 + t * 0.85)) ** 0.6))
    k = np.cumsum([0] + [len(v) for v, _ in brins])
    o = U.maillage("cheveux", np.concatenate([v for v, _ in brins]), np.concatenate([t + d for (_, t), d in zip(brins, k)]), mat=M["cheveux"])
    A.attribut(o, "meche", np.concatenate(mec))
    # Légers : deux nappes sur les côtés, et la queue.
    haut_, bas_ = 0.0070, []
    for s in (1, -1):
        rangs = np.array([coule(N_(x, s) - np.array([0.002, 0, 0.004]) * (0 if x < 0.02 else 1), NOEUD + np.array([-0.002, 0.005 * s, (0.5 - x) * 0.010]), 7, haut_) for x in np.linspace(0, 1, 8)])
        rangs[:, 0] = np.array([crane.pres(p)[0] for p in rangs[:, 0]])
        sommet = np.array([coule(N_(x, s) + np.array([-0.010, 0, 0.040]), NOEUD + np.array([-0.002, 0.004 * s, 0.010]), 7, haut_) for x in (0.0,)])
        R = np.concatenate([sommet, rangs])
        b = A.bas_nappe(R, A.unit(R - ct))
        a.met(f"cheveux_{'g' if s > 0 else 'd'}", [o], b, 0.007, poids=os_poids(tete=1))
    i = np.linspace(0, 59, 9).astype(int)
    q = np.linspace(0, U.TAU, 9)[:-1]
    r = rayon(tt[i])
    r[-1] = 0.004
    P = fin_axe[i][:, None] + X[i][:, None] * (np.cos(q)[None, :, None] * r[:, None, None]) + Y[i][:, None] * (np.sin(q)[None, :, None] * r[:, None, None] * 0.82)
    b = A.bas_nappe(P, A.unit(P - fin_axe[i][:, None]), ferme=True)
    t = np.clip(np.linalg.norm(b["pos"] - NOEUD, axis=1) / 0.12, 0, 1)[:, None]
    b["w"] = os_poids(tete=1)[None] * (1 - 0.45 * t) + os_poids(sac=1)[None] * 0.45 * t
    a.met("queue", [o], b, 0.010)
    o, b = A.anneau("noeud", NOEUD + np.array([-0.010, 0, 0.001]), T[2], 0.0115, 0.0050, M["teinte"], 32, 12, bas=(9, 5))
    a.met("elastique", [o], b, 0.003, poids=os_poids(tete=1), teinte=1.0)
    dit("cheveux")


def apercu(opt, sortie, dit, vues):
    from mathutils import Vector

    s = bpy.context.scene
    U.regle(int(opt.get("essais", 20)))
    s.cycles.use_denoising = True
    s.cycles.max_bounces = 4
    w = s.world = bpy.data.worlds.new("monde")
    w.node_tree.nodes["Background"].inputs[0].default_value = (0.20, 0.21, 0.25, 1)
    for loc, e, taille, col in (((2.2, -1.6, 2.8), 130, 0.9, (1, 0.86, 0.70)), ((1.0, 2.6, 1.8), 45, 1.4, (0.65, 0.76, 1)), ((-2.6, -0.8, 2.4), 90, 0.8, (1, 0.90, 0.80))):
        l = bpy.data.lights.new("l", "AREA")
        l.energy, l.size, l.color = e, taille, col
        o = bpy.data.objects.new("l", l)
        o.location = loc
        o.rotation_euler = (Vector((0, 0, 1.1)) - o.location).to_track_quat("-Z", "Y").to_euler()
        s.collection.objects.link(o)
    sol = U.maillage("sol", [(-4, -4, 0), (4, -4, 0), (4, 4, 0), (-4, 4, 0)], [[0, 1, 2, 3]])
    m = bpy.data.materials.new("sol")
    m.diffuse_color = (0.3, 0.3, 0.3, 1)
    sol.data.materials.append(m)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    s.collection.objects.link(cam)
    s.camera = cam
    s.view_settings.view_transform = "AgX"
    for v in opt.get("vue", "face").split(","):
        loc, vers, focale, taille = vues[v]
        cam.location, cam.data.lens = loc, focale
        cam.rotation_euler = (Vector(vers) - cam.location).to_track_quat("-Z", "Y").to_euler()
        s.render.resolution_x, s.render.resolution_y = taille
        s.render.resolution_percentage = int(opt.get("taille", 100))
        s.render.filepath = str(sortie / f"tireur-{opt.get('nom', 'detail')}-{v}.png")
        bpy.ops.render.render(write_still=True)
        dit("vue", v)


VUES = {
    "face": ((4.6, -1.9, 1.35), (0, 0, 0.90), 85, (620, 900)), "dos": ((-4.4, -2.3, 1.45), (0, 0, 0.90), 85, (620, 900)),
    "visage": ((1.15, -0.55, 1.62), (0.0, 0, 1.585), 85, (760, 760)), "buste": ((2.2, -0.9, 1.45), (0, 0, 1.28), 85, (800, 860)),
    "hanche": ((1.9, 1.0, 1.15), (0, 0.02, 1.02), 85, (820, 760)), "bottes": ((1.9, -1.1, 0.65), (0.03, 0, 0.22), 85, (820, 700)),
    "nuque": ((-1.3, 0.75, 1.68), (-0.05, 0, 1.52), 85, (760, 760)), "main": ((0.9, -1.25, 1.05), (0.10, -0.42, 0.98), 85, (700, 620)),
}


def forme(args, opt, sortie, dit):
    c = corps()
    M = matieres()
    dit("matières")
    a = details(c, sortie, dit, M)
    vus = {o for p in a.pieces for o in p["hauts"]}
    # Le reste du corps n'est jamais vu : seules la tête et les mains sont dessinées.
    n = 0
    for o in vus:
        o.data.calc_loop_triangles()
        n += len(o.data.loop_triangles)
    dit("détail :", n, "triangles ; léger :", {p["nom"]: len(p["bas"]["tri"]) for p in a.pieces if p["bas"]}, "total", sum(len(p["bas"]["tri"]) for p in a.pieces if p["bas"]))
    apercu(opt, sortie, dit, VUES)


def pieces(opt, sortie, dit):
    """Le personnage, ou son arme avec --arme."""
    M = matieres()
    if "arme" in opt:
        import armes_vraies as V

        return "fusil", V.fusil(V.matieres(M))[0].pieces, 1024
    return "tireur", details(corps(), sortie, dit, M).pieces, 2048


def cuire(args, opt, sortie, dit):
    import cuisson

    nom, p, cote = pieces(opt, sortie, dit)
    for passe in args:
        (cuisson.masque(nom, p, sortie, dit) if passe == "masques" else cuisson.cuire(nom, p, passe, opt, sortie, dit, cote))
        dit(passe, "rangé")


def maquille(c, m):
    """Sourcils et cils peints sur la peau cuite."""
    for nom, teinte, force in (("sourcil", 0x2A1A12, 0.85), ("cil", 0x17100C, 0.9)):
        k = np.clip(m[nom].astype(np.float32) * 1.15, 0, 1)[..., None] * force
        c = c * (1 - k) + np.array(srgb(teinte)[:3], np.float32) * k
    return c


def emballe(args, opt, sortie, dit):
    from pathlib import Path

    import armes_vraies as V
    import cuisson
    from tripot.glb import Glb
    from tripot.squelette import VERS_REPOS

    dest = Path("/atelier/models/theheist")
    M = matieres()
    a = details(corps(), sortie, dit, M)
    f, points = V.fusil(V.matieres(M))
    L, d = cuisson.legers(a.pieces)
    Lf, df = cuisson.legers(f.pieces, 1024)
    dit("densité", round(d / 2), "points par mètre à 1024 ; arme", round(df / 2), "à 512")
    if "sans-images" not in opt:
        cuisson.images("tireur", sortie, dest, dit, maquille)
        cuisson.images("fusil", sortie, dest, dit, tailles={"haut": 512, "bas": 256})
    g = Glb("tireur_vrai")
    petits = {"revers_g": 0, "revers_d": 0, "elastique": 0}
    for nom, but, parts in (("tireur_haut", 10500, {"tete": 2400, "main_g": 680, "main_d": 680, "soulier_g": 420, "soulier_d": 420}), ("tireur", 4500, petits | {"tete": 900, "main_g": 260, "main_d": 260, "soulier_g": 170, "soulier_d": 170, "oeil_g": 12, "oeil_d": 12}), ("tireur_bas", 2100, petits | {"tete": 380, "main_g": 90, "main_d": 90, "soulier_g": 70, "soulier_d": 70, "oeil_g": 4, "oeil_d": 4, "poignet_g": 0, "poignet_d": 0, "bandeau": 30, "bande": 24})):
        m = cuisson.modele(L, parts, but)
        g.maillage_image(nom, m)
        dit(nom, len(m["tri"]), "triangles")
    for nom, but, parts in (("fusil_haut", 1500, {}), ("fusil", 500, {"detente": 0, "pontet": 0}), ("fusil_bas", 400, {"detente": 0, "pontet": 0, "bobine_0": 0, "bobine_2": 0})):
        m = cuisson.modele(Lf, parts, but)
        g.maillage_image(nom, m)
        dit(nom, len(m["tri"]), "triangles")
    inv = np.array(VERS_REPOS["main_d"].inverted())
    for nom, p in points.items():
        q = (inv @ np.array([*p, 1.0]))[:3] - np.array(ZERO["main_d"])
        g.point(nom, "main_d", q, (0, 0, -1))
    b = g.octets()
    (dest / "tireur_vrai.glb").write_bytes(b)
    dit("GLB", len(b) // 1024, "Ko")


VUES_ARME = {"cote": ((0.35, -1.0, 0.18), (0.24, 0, 0.05), 50, (1200, 520)), "biais": ((-0.65, -0.75, 0.55), (0.20, 0, 0.05), 50, (1000, 620))}


def arme(args, opt, sortie, dit):
    """L'aperçu de l'arme seule."""
    import armes_vraies as V
    from mathutils import Matrix

    V.MAIN = np.eye(4)
    M = V.matieres(matieres())
    a, _ = V.fusil(M)
    for p in a.pieces:
        for o in p["hauts"]:
            o.data.transform(Matrix.Translation((0, 0, 1.0)))
    dit("léger :", {p["nom"]: len(p["bas"]["tri"]) for p in a.pieces}, sum(len(p["bas"]["tri"]) for p in a.pieces))
    v = {k: ((x[0], x[1], x[2] + 1), (y[0], y[1], y[2] + 1), f, t) for k, (x, y, f, t) in VUES_ARME.items()}
    apercu(opt | {"nom": "arme", "vue": opt.get("vue", "cote")}, sortie, dit, v)
