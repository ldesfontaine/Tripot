"""
Table de roulette, objet vedette. `details()` construit le modèle détaillé, `leger(cran)` les modèles du jeu : mêmes profils,
moins de points, mêmes images. Trois images : `cylindre` (cuvette et plateau tournant), `plateau` (drap, accoudoir, jetons), `pied`.
"""

import math

import numpy as np
from usine import TAU, Matiere, bande, bouge, couronne, disperse, disque, grille, lettres, longueurs, maillage, pave, piece, polaire, profil, rayures, repere, reunit, tour, tour_bas, tourne, tube, tube_bas

ORDRE = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26]
ROUGES = {1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36}
DRAP = 0.775
SORTI = 17

# --- Profils (r, z, congé), du bas dehors vers le centre ---------------------------------------------------------------

STATOR = [(0.492, 0.774), (0.492, 0.785, 0.004), (0.479, 0.792, 0.005), (0.470, 0.812, 0.012), (0.467, 0.836, 0.008), (0.455, 0.850, 0.009), (0.437, 0.850, 0.007), (0.425, 0.843, 0.003),
          (0.419, 0.829, 0.003), (0.413, 0.818, 0.005), (0.398, 0.813, 0.003), (0.393, 0.816, 0.002), (0.388, 0.8135, 0.002), (0.286, 0.7885)]
ANNEAU = [(0.2825, 0.776), (0.2825, 0.7895, 0.0012), (0.2800, 0.7902, 0.0008), (0.2265, 0.7868, 0.0012), (0.2245, 0.7730, 0.0022), (0.1722, 0.7705, 0.0022), (0.1705, 0.7880, 0.0014), (0.1650, 0.7912, 0.0022), (0.1595, 0.7890, 0.0015), (0.1580, 0.7880)]
CONE = [(0.1580, 0.7880), (0.120, 0.8010, 0.03), (0.062, 0.8290, 0.02), (0.044, 0.8335)]
TOURELLE = [(0.050, 0.8310), (0.050, 0.8385, 0.002), (0.040, 0.8430, 0.003), (0.026, 0.8480, 0.006), (0.0195, 0.8580, 0.005), (0.0240, 0.8640, 0.003), (0.0240, 0.8755, 0.003), (0.0160, 0.8805, 0.003), (0.0115, 0.8880, 0.004), (0.0150, 0.8950, 0.004), (0.0100, 0.9040, 0.005), (0.0004, 0.9062)]
CUIR = [(1.180, 0.712), (1.195, 0.727, 0.012), (1.200, 0.760, 0.025), (1.182, 0.801, 0.03), (1.130, 0.824, 0.05), (1.080, 0.818, 0.04), (1.049, 0.797, 0.02), (1.039, 0.772)]
CEINTURE = [(1.095, 0.601), (1.126, 0.601, 0.003), (1.140, 0.609, 0.006), (1.140, 0.619, 0.004), (1.124, 0.627, 0.005), (1.119, 0.640, 0.003), (1.119, 0.686, 0.003), (1.134, 0.696, 0.006), (1.158, 0.702, 0.004), (1.176, 0.712)]
COLONNE = [(0.292, 0.046), (0.310, 0.056, 0.006), (0.310, 0.080, 0.007), (0.286, 0.092, 0.006), (0.270, 0.122, 0.015), (0.232, 0.150, 0.015), (0.224, 0.163, 0.004), (0.236, 0.174, 0.007), (0.224, 0.186, 0.004), (0.196, 0.202, 0.010), (0.170, 0.330, 0.05), (0.184, 0.462, 0.03),
           (0.206, 0.478, 0.004), (0.216, 0.489, 0.006), (0.206, 0.500, 0.004), (0.232, 0.524, 0.02), (0.330, 0.578, 0.05), (0.440, 0.599)]
PIED = [(0.200, 0.166), (0.330, 0.162), (0.480, 0.118), (0.600, 0.086), (0.690, 0.096), (0.752, 0.084), (0.778, 0.050), (0.764, 0.014), (0.735, 0.0), (0.668, 0.0), (0.640, 0.020), (0.590, 0.043), (0.470, 0.062), (0.340, 0.088), (0.200, 0.066)]
EP_PIED = 0.080

pente = lambda r: 0.7885 + (r - 0.286) * (0.8135 - 0.7885) / (0.388 - 0.286)
bord = lambda r: 0.7902 - (0.2800 - r) * (0.7902 - 0.7868) / (0.2800 - 0.2265)

# --- Matières ------------------------------------------------------------------------------------------------------------


def matieres():
    ray = rayures("rayures", n=420, longueur=(0.03, 0.20))
    fines = rayures("rayures_fines", n=260, longueur=(0.05, 0.30), graine=8)
    M = {}

    def bois(nom, photo, teinte, tourne90=False, vernis=0.11, usure=1.0, ech=1.0):
        m = Matiere(nom)
        uv, lieu = m.uv(), m.lieu()
        c = m.photo(photo, m.place(uv, (ech, ech, 1), math.pi / 2 if tourne90 else 0))
        c = m.mele(1.0, c, teinte, "MULTIPLY")
        nuage = m.bruit(lieu, 9.0, 5.0)
        c = m.mele(m.seuil(nuage, 0.35, 0.75), c, m.mele(1.0, c, 0x9A8C80, "MULTIPLY"))
        arete, creux = m.arete(0.0035), m.creux(0.022)
        # Quelques traits fins, là où l'on pose et reprend ; jamais partout.
        griffe = m.fois(m.gris(m.peinte(fines, m.place(lieu, (3.4, 3.4, 3.4)))), m.seuil(m.bruit(lieu, 5.0, 5.0), 0.50, 0.68))
        # Le vernis part d'abord sur les arêtes : le bois y pâlit et ne brille plus.
        use = m.fois(arete, m.seuil(m.bruit(lieu, 26.0, 6.0), 0.36, 0.62), usure)
        nu = m.mele(0.55, m.photo(photo, m.place(uv, (ech, ech, 1), math.pi / 2 if tourne90 else 0)), 0xB98A5C)
        c = m.mele(m.fois(use, 0.75), c, nu)
        c = m.mele(m.fois(griffe, 0.07), c, 0xCDB79A)
        sale = m.fois(m.seuil(creux, 0.42, 0.90), m.seuil(m.bruit(lieu, 40.0, 5.0), 0.25, 0.60))
        c = m.mele(m.fois(sale, 0.42), c, 0x8C8072)
        gras = m.seuil(m.bruit(lieu, 17.0, 6.0, 0.65), 0.46, 0.70)
        r = m.plus(vernis, m.plus(m.fois(gras, 0.10), m.fois(griffe, 0.17)))
        r = m.lerp(m.fois(use, 0.85), r, 0.55)
        r = m.lerp(m.fois(sale, 0.80), r, 0.82)
        b = m.bosses(m.plus(m.fois(griffe, -0.15), m.fois(use, m.bruit(lieu, 160.0, 3.0), -0.6)), 0.55, 0.0006)
        M[nom] = m.fin(c, r, 0.0, b)

    bois("palissandre", "palissandre.jpg", 0xC48A78, ech=1.35)
    bois("palissandre_bord", "palissandre.jpg", 0x9C6A60, ech=1.35)
    bois("noyer", "noyer.jpg", 0x8E5A42, tourne90=True, vernis=0.17, usure=1.25)

    def laiton(nom, clair, terne, poli=0.17, sale=1.0):
        m = Matiere(nom)
        lieu = m.lieu()
        nuage = m.seuil(m.bruit(lieu, 14.0, 7.0, 0.62), 0.36, 0.68)
        creux, arete = m.creux(0.014), m.arete(0.002)
        t = m.m("MAXIMUM", m.fois(nuage, 0.42), m.seuil(creux, 0.32, 0.80))
        t = m.fois(t, m.inv(m.fois(arete, 0.9)), sale)
        c = m.mele(t, clair, terne)
        griffe = m.fois(m.gris(m.peinte(ray, m.place(lieu, (7.0, 7.0, 7.0)))), m.seuil(m.bruit(lieu, 7.0), 0.36, 0.62))
        c = m.mele(m.fois(griffe, 0.25), c, 0xFFE9BE)
        r = m.plus(m.plus(poli, m.fois(t, 0.36)), m.fois(griffe, 0.16))
        r = m.plus(r, m.fois(m.seuil(m.bruit(lieu, 60.0, 4.0), 0.45, 0.72), 0.07))
        poudre = m.fois(m.seuil(creux, 0.62, 0.97), 0.7 * sale)
        c = m.mele(poudre, c, 0x6E5B40)
        r = m.lerp(poudre, r, 0.80)
        M[nom] = m.fin(c, r, m.inv(m.fois(poudre, 0.75)), m.bosses(m.plus(m.fois(griffe, -0.4), m.fois(t, m.bruit(lieu, 220.0, 3.0), 0.35)), 0.4, 0.0004))

    laiton("laiton", 0xE9BE6E, 0x6B4420)
    laiton("laiton_use", 0xF2CB80, 0x7A5128, poli=0.13, sale=0.7)
    laiton("acier", 0xD9D6CE, 0x6E6A62, poli=0.20, sale=0.8)

    # Drap de laine : relief du tissage, peluche, chemins clairs là où glissent les jetons, craie et brûlures anciennes.
    m = Matiere("drap")
    lieu, uv = m.lieu(), m.uv()
    v = m.place(lieu, (3.65, 3.65, 3.65))
    c = m.mele(m.seuil(m.bruit(lieu, 3.2, 5.0), 0.30, 0.72), 0x0B3D2B, 0x12523B)
    c = m.mele(m.fois(m.seuil(m.bruit(lieu, 420.0, 3.0), 0.40, 0.72), 0.26), c, 0x246B50)
    passage = m.fois(m.seuil(m.bruit(m.place(lieu, (1.0, 1.0, 1.0), 0, (3.1, 0.7, 0)), 5.5, 4.0), 0.50, 0.72), m.seuil(m.bruit(lieu, 90.0, 4.0), 0.30, 0.70))
    c = m.mele(m.fois(passage, 0.30), c, 0x5A8870)
    tache = m.seuil(m.bruit(m.place(lieu, (1, 1, 1), 0, (9.0, 4.0, 0)), 7.0, 6.0, 0.6), 0.66, 0.72)
    c = m.mele(m.fois(tache, 0.35), c, 0x0A2C22)
    creux = m.seuil(m.creux(0.03), 0.30, 0.85)
    c = m.mele(m.fois(creux, m.seuil(m.bruit(lieu, 60.0, 5.0), 0.3, 0.6), 0.45), c, 0x8A8474)
    r = m.lerp(m.fois(passage, 0.8), 0.96, 0.80)
    M["drap"] = m.fin(c, r, 0.0, m.bosses(m.bruit(lieu, 520.0, 3.0), 0.35, 0.0008, m.grain("laine_relief.jpg", v, 0.9)))

    def encre(nom, couleur, force=0.92):
        """Teinture dans la laine : elle garde son grain, et s'efface où l'on frotte."""
        m = Matiere(nom)
        lieu = m.lieu()
        frotte = m.fois(m.seuil(m.bruit(m.place(lieu, (1.0, 1.0, 1.0), 0, (3.1, 0.7, 0)), 5.5, 4.0), 0.48, 0.74), m.seuil(m.bruit(lieu, 150.0, 5.0), 0.38, 0.62))
        fil = m.seuil(m.bruit(lieu, 420.0, 3.0), 0.30, 0.42)
        c = m.mele(m.fois(m.lerp(frotte, force, 0.45), m.lerp(0.35, 1.0, fil)), 0x0F4634, couleur)
        M[nom] = m.fin(c, 0.93, 0.0, m.bosses(m.bruit(lieu, 520.0, 3.0), 0.30, 0.0008, m.grain("laine_relief.jpg", m.place(lieu, (3.65, 3.65, 3.65)), 0.7)))

    encre("encre_ivoire", 0xEADFC2)
    encre("encre_rouge", 0xA8231C)
    encre("encre_noire", 0x15161A)

    # Cuir : grain photographié, plis près des coutures, fleur lustrée et pâlie où l'on s'accoude.
    m = Matiere("cuir")
    lieu, uv = m.lieu(), m.uv()
    coude = m.seuil(m.bruit(m.place(lieu, (1, 1, 1), 0, (1.7, 5.3, 0)), 2.6, 4.0), 0.44, 0.68)
    creux = m.creux(0.018)
    c = m.mele(m.seuil(m.bruit(lieu, 11.0, 6.0), 0.32, 0.72), 0x4A1016, 0x6B1D22)
    c = m.mele(m.fois(coude, m.seuil(m.bruit(lieu, 34.0, 6.0), 0.34, 0.64), 0.55), c, 0x9A4A3C)
    arete = m.arete(0.004)
    c = m.mele(m.fois(arete, m.seuil(m.bruit(lieu, 48.0, 6.0), 0.35, 0.60), 0.70), c, 0xB07A5E)
    sale = m.fois(m.seuil(creux, 0.40, 0.85), 0.75)
    c = m.mele(sale, c, 0x2A1210)
    poudre = m.fois(m.seuil(creux, 0.66, 0.98), m.seuil(m.bruit(lieu, 70.0, 4.0), 0.35, 0.6), 0.45)
    c = m.mele(poudre, c, 0x8C7C6C)
    g = m.gris(m.photo("cuir_rugosite.jpg", uv, couleur=False))
    r = m.plus(0.18, m.fois(g, 0.62))
    r = m.lerp(m.fois(coude, 0.75), r, 0.27)
    r = m.lerp(sale, r, 0.68)
    pli = m.bruit(m.place(uv, (26.0, 5.0, 1.0)), 1.6, 5.0, 0.6)
    M["cuir"] = m.fin(c, r, 0.0, m.bosses(m.plus(m.fois(pli, 1.0), m.fois(m.bruit(lieu, 30.0, 4.0), 0.4)), 0.50, 0.0030, m.grain("cuir_relief.jpg", uv, 1.25)))

    def uni(nom, couleur, rug, sombre=None, grain=0.0, usee=None):
        m = Matiere(nom)
        lieu = m.lieu()
        c = m.mele(m.seuil(m.bruit(lieu, 60.0, 5.0), 0.35, 0.70), couleur, sombre or couleur)
        if usee is not None:
            c = m.mele(m.fois(m.arete(0.0012), m.seuil(m.bruit(lieu, 140.0, 5.0), 0.32, 0.60), 0.8), c, usee)
        sale = m.fois(m.seuil(m.creux(0.010), 0.45, 0.92), 0.55)
        c = m.mele(sale, c, 0x3A3228)
        griffe = m.fois(m.gris(m.peinte(ray, m.place(lieu, (9.0, 9.0, 9.0)))), m.seuil(m.bruit(lieu, 12.0), 0.38, 0.62))
        r = m.plus(m.plus(rug, m.fois(griffe, 0.22)), m.fois(m.seuil(m.bruit(lieu, 33.0, 5.0), 0.42, 0.70), 0.12))
        M[nom] = m.fin(m.mele(m.fois(griffe, 0.12), c, 0xE8E0D0), m.lerp(sale, r, 0.8), 0.0, m.bosses(m.plus(m.fois(griffe, -0.4), m.fois(m.bruit(lieu, 300.0, 3.0), grain)), 0.4, 0.0005))

    uni("fil", 0xD8C39A, 0.75, 0xB79B6C, 0.8)
    uni("laque_rouge", 0x9C1B16, 0.16, 0x7E1210, usee=0xC98A5A)
    uni("laque_noire", 0x121216, 0.15, 0x1B1B20, usee=0x8C7A60)
    uni("laque_verte", 0x0E5A38, 0.16, 0x0A4329, usee=0xA89A68)
    uni("email", 0xF1E8D2, 0.20, 0xE2D5B6)
    uni("ivoire", 0xF4EEDD, 0.13, 0xEADFC6)
    for n, c, s in (("rouge", 0xA82822, 0x8A1C18), ("noir", 0x1D1E22, 0x2A2A2E), ("vert", 0x1C6A48, 0x145038), ("bleu", 0x27508C, 0x1D3C6C)):
        uni(f"jeton_{n}", c, 0.42, s, 0.5, usee=0xD8C8B0)
    uni("jeton_clair", 0xEDE2C8, 0.42, 0xD9CBAA, 0.5)
    return M


# --- Modèle détaillé ----------------------------------------------------------------------------------------------------------

JETONS = ("rouge", "noir", "vert", "bleu")
RJ, HJ = 0.0195, 0.0033
# rayon, angle, nombre, couleur : les quatre premières piles, de dix, sont celles qu'on cuit.
PILES = [(0.672, 2.02, 10, 0), (0.842, 0.30, 10, 1), (0.940, 3.62, 10, 2), (0.584, 5.42, 10, 3), (0.628, 2.10, 4, 1), (0.690, 2.12, 6, 3), (0.852, 0.365, 5, 0), (0.930, 0.25, 3, 2), (0.760, 4.05, 7, 0), (0.745, 4.10, 2, 1), (0.955, 5.02, 8, 1), (0.915, 5.07, 5, 0), (0.584, 3.02, 3, 2), (0.76, 1.12, 6, 0), (0.775, 1.18, 3, 3)]


def decale(pile, i):
    g = np.random.default_rng(pile * 100 + i)
    return g.normal(0, 0.00045, 2), g.uniform(0, TAU)


def capiton(r, z, a, s, force=0.0085, n=16):
    """Seize coussins : le cuir plonge à chaque couture, et se tend entre deux."""
    p = np.abs(np.sin(a * n / 2)) ** 0.42
    S = s.max()
    k = np.clip(np.minimum(s, S - s) / 0.045, 0, 1)
    d = force * (p - 1) * k * k * (3 - 2 * k)
    cr, cz = r - 1.118, z - 0.765
    l = np.maximum(np.hypot(cr, cz), 1e-6)
    return r + cr / l * d, z + cz / l * d


def cannele(r, z, a, s, n=24, prof=0.0105):
    k = np.clip((z - 0.212) / 0.02, 0, 1) * np.clip((0.452 - z) / 0.02, 0, 1)
    c = np.abs(np.cos(a * n / 2))
    return r - prof * np.sqrt(k) * np.clip((c - 0.25) / 0.75, 0, 1) ** 0.6, z


def capsule(l, r, mat):
    """Point de couture : un grain de fil couché, le long de x."""
    t = np.linspace(-1, 1, 9)
    return tube("point", np.stack([t * l / 2, np.zeros(9), r * 0.9 * (1 - t**4)], -1), lambda u: r * (0.35 + 0.65 * math.sin(math.pi * min(max(u, 0.02), 0.98)) ** 0.5), 8, mat)


def coque(contour, ep, conge, mat, nom, taille=0.6):
    """Contour (x, z) extrudé en travers, arêtes arrondies."""
    import bmesh
    import bpy

    bm = bmesh.new()
    a = [bm.verts.new((x, -ep / 2, z)) for x, z in contour]
    f = bm.faces.new(a)
    r = bmesh.ops.extrude_face_region(bm, geom=[f])
    bmesh.ops.translate(bm, verts=[v for v in r["geom"] if isinstance(v, bmesh.types.BMVert)], vec=(0, ep, 0))
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bouts = [e for e in bm.edges if abs(e.verts[0].co.y - e.verts[1].co.y) < 1e-6]
    bmesh.ops.bevel(bm, geom=bouts, offset=conge, offset_type="OFFSET", segments=5, profile=0.6, affect="EDGES", clamp_overlap=True)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    uv = bm.loops.layers.uv.new("uv")
    for f in bm.faces:
        for l in f.loops:
            l[uv].uv = ((l.vert.co.z + l.vert.co.y) / taille, l.vert.co.x / taille)
    me = bpy.data.meshes.new(nom)
    bm.to_mesh(me)
    bm.free()
    me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), bool))
    me.set_sharp_from_angle(angle=math.radians(50))
    me.materials.append(mat)
    o = bpy.data.objects.new(nom, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def fin_contour(pts, n):
    """Contour lissé, n points."""
    p = np.array(pts, float)
    k = len(p)
    out = []
    for u in np.linspace(0, k, n, endpoint=False):
        i, t = int(u), u - int(u)
        a, b, c, d = (p[(i + j) % k] for j in (-1, 0, 1, 2))
        out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t**3))
    out = np.array(out)
    out[:, 1] = np.maximum(out[:, 1], 0)
    return out


def tournee(nom, o, a):
    """Range une copie tournée de la pièce."""
    import bpy

    c = o.copy()
    c.rotation_euler = (0, 0, a)
    bpy.context.scene.collection.objects.link(c)
    c.name = nom
    return c


def details():
    """Rend les pièces détaillées, par groupe de cuisson."""
    M = matieres()
    G = {}
    fin = lambda p, **k: profil(p, pas=0.003, finesse=8, **k)

    # --- Cuvette
    cuvette = [tour("cuvette", fin(STATOR), 720, M["palissandre"], tours=5, taille=0.55),
               tour("filet", fin([(0.4945, 0.7745), (0.4945, 0.7800, 0.0015), (0.4905, 0.7805)]), 720, M["laiton"], taille=0.1),
               tour("filet2", fin([(0.4452, 0.8490), (0.4452, 0.8512, 0.0007), (0.4418, 0.8512, 0.0007), (0.4418, 0.8490)]), 720, M["laiton_use"], taille=0.1),
               tour("levre", fin([(0.2895, 0.7860), (0.2895, 0.7905, 0.0012), (0.2850, 0.7900, 0.0010), (0.2845, 0.7770)]), 720, M["laiton"], taille=0.1)]
    los = losange(M["laiton"])
    poses = []
    for i in range(8):
        a, r = TAU * (i + 0.5) / 8, 0.340
        n = np.array([-0.238 * math.cos(a), -0.238 * math.sin(a), 0.971])
        x = np.array([math.cos(a), math.sin(a), 0]) if i % 2 else np.array([-math.sin(a), math.cos(a), 0])
        poses.append(repere((r * math.cos(a), r * math.sin(a), pente(r) - 0.0004), x, n))
    G["losanges"] = [disperse("losanges", los, poses)]
    G["cuvette"] = cuvette

    # --- Plateau tournant
    rotor = [tour("anneau", fin(ANNEAU), 740, M["laiton"], taille=0.1), tour("cone", fin(CONE), 360, M["palissandre_bord"], tours=6, taille=0.45),
             tour("collier", fin([(0.0560, 0.8300), (0.0560, 0.8335, 0.0012), (0.0500, 0.8345, 0.001), (0.0480, 0.8300)]), 240, M["laiton_use"], taille=0.1)]
    pas = TAU / 37
    for mat, garde in (("laque_rouge", lambda n: n in ROUGES), ("laque_noire", lambda n: n and n not in ROUGES), ("laque_verte", lambda n: n == 0)):
        cases, fonds = [], []
        for i, n in enumerate(ORDRE):
            if garde(n):
                v, t = pave(-0.2530 * (pas / 2 - 0.0042), 0.2530 * (pas / 2 - 0.0042), 0.2283 - 0.2530, 0.2782 - 0.2530, 6, 3)
                cases.append((v, t, 0.2530, i * pas, 1))
                v, t = pave(-0.198 * (pas / 2 - 0.006), 0.198 * (pas / 2 - 0.006), 0.1755 - 0.198, 0.2215 - 0.198, 6, 3)
                fonds.append((v, t, 0.198, i * pas, 1))
        rotor.append(couronne(mat + "_1", cases, M[mat], lambda r: bord(r) + 0.00035))
        rotor.append(couronne(mat + "_2", fonds, M[mat], lambda r: 0.7705 + (r - 0.1722) * 0.0478 + 0.0005))
    rotor.append(couronne("numeros", [(*lettres(str(n), 0.0235), 0.2535, i * pas, 1) for i, n in enumerate(ORDRE)], M["email"], lambda r: bord(r) + 0.0008))
    G["rotor"] = rotor
    ailette = coque(fin_contour([(0.1735, 0.7690), (0.1735, 0.7860), (0.1760, 0.7885), (0.2200, 0.7890), (0.2240, 0.7862), (0.2240, 0.7690)], 40), 0.0021, 0.0007, M["acier"], "ailette")
    G["ailettes"] = [disperse("ailettes", ailette, [tourne((i + 0.5) * pas) for i in range(37)])]
    G["tourelle"] = [tour("tourelle", fin(TOURELLE), 200, M["laiton_use"], taille=0.1)]
    t = np.linspace(0, 1, 90)
    bras = tube("bras", np.stack([0.018 + 0.094 * t, 0 * t, 0.8700 + 0 * t], -1), rayon_bras, 40, M["laiton_use"])
    G["bras"] = [disperse("bras", bras, [tourne(TAU * i / 4 + 0.35) for i in range(4)])]
    a = ORDRE.index(SORTI) * pas
    G["bille"] = [tour("bille", [(max(0.0002, 0.0095 * math.sin(x)), 0.0095 - 0.0095 * math.cos(x)) for x in np.linspace(0.01, math.pi - 0.01, 60)], 80, M["ivoire"], taille=0.05)]
    G["bille"][0].location = (0.207 * math.cos(a), 0.207 * math.sin(a), 0.7725)

    # --- Drap et accoudoir
    plat = [tour("drap", fin([(1.034, 0.768), (1.034, DRAP, 0.002), (0.484, DRAP)]), 900, M["drap"], taille=0.27)]
    plat += tapis(M)
    plat.append(tour("jonc", fin([(1.0405, 0.7700), (1.0405, 0.7785, 0.0015), (1.0335, 0.7785, 0.0015), (1.0335, 0.7700)]), 900, M["laiton_use"], taille=0.1))
    p = fin(CUIR)
    plat.append(tour("cuir", p, 1920, M["cuir"], tours=12, taille=0.6, forme=capiton))
    for r, z in ((1.0485, 0.8005), (1.1945, 0.7255)):
        c = np.linspace(0, TAU, 1200, endpoint=False)
        plat.append(tube("passepoil", np.stack([r * np.cos(c), r * np.sin(c), np.full_like(c, z)], -1), 0.0036, 14, M["cuir"], taille=0.6, ferme=True))
    # Coutures : deux rangs de points de part et d'autre de chaque pli, un rang le long de chaque passepoil.
    s = longueurs(p)
    poses = []

    def peau(a, x):
        """Point du cuir et sa normale, à l'angle a et à la distance x du bord."""
        q = lambda x: np.array([np.interp(x, s, p[:, 0]), np.interp(x, s, p[:, 1])])
        o, d = q(x), q(x + 0.001) - q(x - 0.001)
        S = s[-1]
        f = abs(math.sin(a * 8)) ** 0.42
        k = min(1, min(x, S - x) / 0.045)
        c = o - np.array([1.118, 0.765])
        o = o + c / np.linalg.norm(c) * 0.0085 * (f - 1) * k * k * (3 - 2 * k)
        n = np.array([d[1], -d[0]]) / np.linalg.norm(d)
        t = d / np.linalg.norm(d)
        u = np.array([math.cos(a), math.sin(a), 0])
        return o[0] * u + [0, 0, o[1]], n[0] * u + [0, 0, n[1]], t[0] * u + [0, 0, t[1]], np.array([-math.sin(a), math.cos(a), 0])

    for i in range(16):
        for cote in (-1, 1):
            for x in np.arange(0.022, s[-1] - 0.020, 0.0078):
                o, n, t, _ = peau(TAU * i / 16 + cote * 0.0098, x)
                poses.append(repere(o + n * 0.0002, t, n))
    for x in (0.0225, s[-1] - 0.0185):
        for a in np.linspace(0, TAU, 900, endpoint=False):
            o, n, _, t = peau(a, x)
            poses.append(repere(o + n * 0.0002, t, n))
    plat.append(disperse("coutures", capsule(0.0056, 0.00085, M["fil"]), poses))
    clou = tour("clou", fin([(0.0062, 0), (0.0060, 0.0012, 0.0006), (0.0048, 0.0032, 0.002), (0.0002, 0.0042)]), 24, M["laiton_use"], taille=0.1)
    G["clous"] = [disperse("clous", clou, [repere((1.1868 * math.cos(a), 1.1868 * math.sin(a), 0.7165), (0, 0, 1), (math.cos(a) * 0.72, math.sin(a) * 0.72, -0.69)) for a in np.linspace(0, TAU, 144, endpoint=False)])]
    G["plateau"] = plat + G["clous"]

    # --- Jetons : quatre piles de dix
    for i, nom in enumerate(JETONS):
        r, a, n, _ = PILES[i]
        G["pile_" + nom] = pile(M, i, nom, (r * math.cos(a), r * math.sin(a), DRAP), n)

    # --- Ceinture et pied
    ceint = [tour("ceinture", fin(CEINTURE), 1080, M["noyer"], tours=16, taille=0.45),
             tour("filet3", fin([(1.1185, 0.6605), (1.1210, 0.6615, 0.0006), (1.1210, 0.6645, 0.0006), (1.1185, 0.6655)]), 1080, M["laiton"], taille=0.1),
             disperse("perles", tour("perle", [(max(0.0002, 0.0042 * math.sin(x)), -0.0042 * math.cos(x)) for x in np.linspace(0.01, math.pi - 0.01, 14)], 18, M["laiton"], taille=0.1), [repere((1.1225 * math.cos(a), 1.1225 * math.sin(a), 0.6345), (0, 0, 1), (math.cos(a), math.sin(a), 0)) for a in np.linspace(0, TAU, 720, endpoint=False)])]
    # Rosaces et panneaux creusés : seize champs.
    for i in range(16):
        a = TAU * (i + 0.5) / 16
        ceint.append(tour(f"rosace{i}", fin([(0.0130, 0), (0.0130, 0.0030, 0.001), (0.0105, 0.0042, 0.001), (0.0080, 0.0026, 0.001), (0.0045, 0.0052, 0.002), (0.0002, 0.0060)]), 60, M["laiton_use"], taille=0.1, forme=lambda r, z, b, s: (r * (1 + 0.07 * np.cos(b * 8) * (r > 0.009)), z)))
        m = repere((1.1186 * math.cos(a), 1.1186 * math.sin(a), 0.674), (0, 0, 1), (math.cos(a), math.sin(a), 0))
        import mathutils

        ceint[-1].matrix_world = mathutils.Matrix(m.tolist())
    G["ceinture"] = ceint
    G["colonne"] = [tour("colonne", fin(COLONNE), 960, M["noyer"], tours=4, taille=0.45, forme=cannele),
                    tour("bague", fin([(0.2262, 0.1610), (0.2290, 0.1622, 0.0012), (0.2290, 0.1650, 0.0012), (0.2262, 0.1662)]), 480, M["laiton"], taille=0.1),
                    tour("bague2", fin([(0.1962, 0.4660), (0.2035, 0.4665, 0.0012), (0.2060, 0.4735, 0.0012), (0.2042, 0.4765)]), 480, M["laiton"], taille=0.1)]
    c = fin_contour(PIED, 200)
    pied = coque(c, EP_PIED, 0.013, M["noyer"], "pied")
    k = c[c[:, 0] > 0.700]
    sabot = coque(gonfle(k, 0.0022), EP_PIED + 0.005, 0.010, M["laiton"], "sabot", 0.1)
    G["pied"] = [pied, sabot]
    for i in range(1, 4):
        tournee(f"pied{i}", pied, TAU * i / 4)
        tournee(f"sabot{i}", sabot, TAU * i / 4)
    c = np.linspace(0, TAU, 900, endpoint=False)
    G["cercle"] = [tube("cercle", np.stack([0.700 * np.cos(c), 0.700 * np.sin(c), np.full_like(c, 0.212)], -1), 0.0145, 40, M["laiton_use"], ferme=True)]
    t = np.linspace(0, 1, 200)
    rayon = tube("rayon", np.stack([0.215 + 0.478 * t, 0 * t, 0.212 + 0 * t], -1), rayon_entretoise, 40, M["laiton"])
    G["rayon"] = [rayon]
    for i in range(1, 4):
        tournee(f"rayon{i}", rayon, TAU * i / 4)
    rayon.rotation_euler = (0, 0, 0)
    return G


def gonfle(c, d):
    m = c.mean(0)
    return c + (c - m) / np.linalg.norm(c - m, axis=1, keepdims=True) * d


def rayon_bras(t):
    boule = lambda c, r, w: r * math.sqrt(max(0, 1 - ((t - c) / w) ** 2))
    return max(0.0004, 0.0052 - 0.0014 * t if t < 0.985 else 0, 0.0075 if 0.03 < t < 0.07 else 0, 0.0058 if 0.70 < t < 0.73 else 0, boule(0.90, 0.0098, 0.10))


def rayon_entretoise(t):
    return 0.0088 + (0.0052 if 0.02 < t < 0.05 or 0.95 < t < 0.985 else 0) + 0.0075 * math.exp(-(((t - 0.5) / 0.045) ** 2)) + (0.0025 if 0.38 < t < 0.40 or 0.60 < t < 0.62 else 0)


def losange(mat, l=0.046, w=0.0165, h=0.0085):
    """Obstacle de laiton : diamant à quatre pans, socle, arêtes douces."""
    import bmesh
    import bpy

    bm = bmesh.new()
    b = [bm.verts.new(p) for p in ((l / 2, 0, 0), (0, w / 2, 0), (-l / 2, 0, 0), (0, -w / 2, 0))]
    m = [bm.verts.new((v.co.x, v.co.y, 0.0022)) for v in b]
    s = [bm.verts.new((x, 0, h)) for x in (l * 0.16, -l * 0.16)]
    for i in range(4):
        bm.faces.new([b[i], b[(i + 1) % 4], m[(i + 1) % 4], m[i]])
    bm.faces.new([m[0], m[1], s[0]]), bm.faces.new([m[1], m[2], s[1]]), bm.faces.new([m[2], m[3], s[1]]), bm.faces.new([m[3], m[0], s[0]])
    bm.faces.new([m[1], s[1], s[0]]), bm.faces.new([m[3], s[0], s[1]])
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bmesh.ops.bevel(bm, geom=[e for e in bm.edges if not e.is_boundary], offset=0.0011, offset_type="OFFSET", segments=4, profile=0.6, affect="EDGES", clamp_overlap=True)
    me = bpy.data.meshes.new("losange")
    bm.to_mesh(me)
    bm.free()
    me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), bool))
    me.materials.append(mat)
    o = bpy.data.objects.new("losange", me)
    bpy.context.scene.collection.objects.link(o)
    return o


def tapis(M):
    """Le tapis à la française, mis en couronne : trois rangs de douze numéros, les douzaines, les chances simples."""
    R = [0.535, 0.625, 0.715, 0.805, 0.887, 0.985]
    A0, D = math.radians(-90 + 15), math.radians(27.5)
    e, ivoire, rouge, noir = 0.0030, [], [], []
    plat = lambda r: DRAP + 0.0003 + 0 * r

    def arc(r, a0, a1):
        l = r * (a1 - a0)
        v, t = pave(-l / 2, l / 2, -e / 2, e / 2, max(2, int(l / 0.012)))
        ivoire.append((v, t, r, (a0 + a1) / 2, 1))

    def trait(a, r0, r1):
        m = (r0 + r1) / 2
        v, t = pave(-e / 2, e / 2, r0 - m, r1 - m, 1, 8)
        ivoire.append((v, t, m, a, 1))

    fin = A0 + 12 * D
    for r in R:
        arc(r, A0 - math.radians(30), fin) if r <= R[3] else arc(r, A0, fin)
    arc(R[-1] + 0.008, A0, fin), arc(R[0] - 0.008, 0, TAU)
    for i in range(13):
        trait(A0 + i * D, R[0], R[3] if i % 4 else R[5])
        if i % 2 == 0 and i % 4:
            trait(A0 + i * D, R[4], R[5])
    for i in range(12):
        for k in range(3):
            n = i * 3 + k + 1
            r, a = (R[k] + R[k + 1]) / 2, A0 + (i + 0.5) * D
            v, t = disque(0.047, 0.0345)
            (rouge if n in ROUGES else noir).append((v, t, r, a, -1))
            v, t = lettres(str(n), 0.043)
            ivoire.append((v, t, r, a, -1))
    v, t = lettres("0", 0.110)
    ivoire.append((v, t, 0.67, A0 - math.radians(15), -1))
    for i, mot in enumerate(("12 P", "12 M", "12 D")):
        ivoire.append((*lettres(mot, 0.044), (R[3] + R[4]) / 2, A0 + (4 * i + 2) * D, -1))
    for i, mot in enumerate(("MANQUE", "PAIR", None, 0, "IMPAIR", "PASSE")):
        a, r = A0 + (2 * i + 1) * D, (R[4] + R[5]) / 2
        if mot:
            ivoire.append((*lettres(mot, 0.042), r, a, -1))
            continue
        los = lambda k: (np.array([[0, 0.034 * k], [-0.088 * k, 0], [0, -0.034 * k], [0.088 * k, 0]]), np.array([[0, 1, 2], [0, 2, 3]]))
        ivoire.append((*los(1.12), r, a, -1))
        (rouge if mot is None else noir).append((*los(1.0), r, a, -1))
    dessous = [f for f in ivoire if len(f[0]) == 4]
    ivoire = [f for f in ivoire if len(f[0]) != 4]
    return [couronne("pastilles_rouges", rouge, M["encre_rouge"], lambda r: plat(r) + 0.0003), couronne("pastilles_noires", noir, M["encre_noire"], lambda r: plat(r) + 0.0003),
            couronne("fonds", dessous, M["encre_ivoire"], plat), couronne("traits", ivoire, M["encre_ivoire"], lambda r: plat(r) + 0.0006)]


def pile(M, no, nom, at, n):
    """Jetons d'argile : six pavés clairs sur la tranche, gorge, pastille imprimée sur celui du dessus."""
    out = []
    corps = profil([(0.0155, 0), (RJ, 0, 0.0005), (RJ, HJ, 0.0005), (0.0165, HJ, 0.0003), (0.0162, HJ - 0.0003, 0.0002), (0.0155, HJ - 0.0003, 0.0002), (0.0152, HJ, 0.0003), (0.0002, HJ)], pas=0.0008, finesse=4)
    for i in range(n):
        (dx, dy), a = decale(no, i)
        q = (at[0] + dx, at[1] + dy, at[2] + i * HJ)
        o = tour(f"jeton{no}_{i}", corps, 96, M["jeton_" + nom], taille=0.05)
        o.location, o.rotation_euler = q, (0, 0, a)
        out.append(o)
        for k in range(6):
            p = tour(f"insert{no}_{i}_{k}", profil([(RJ - 0.0030, HJ * 0.0 + 0.0001), (RJ + 0.0001, 0.0001, 0.0005), (RJ + 0.0001, HJ + 0.0001, 0.0005), (RJ - 0.0030, HJ + 0.0001)], pas=0.0008, finesse=4), 10, M["jeton_clair"], tours=1, taille=0.05, a0=TAU * k / 6 - 0.17, a1=TAU * k / 6 + 0.17)
            p.location, p.rotation_euler = q, (0, 0, a)
            out.append(p)
        if i == n - 1:
            for mat, rr, z in (("jeton_clair", 0.0132, 0.00015), ("jeton_" + nom, 0.0118, 0.00025), ("jeton_clair", 0.0111, 0.00035)):
                v, t = disque(rr, rr)
                d = maillage(f"past{no}{rr}", np.concatenate([v, np.full((len(v), 1), HJ + z)], 1), t, v[t.ravel()], M[mat], lisse=False)
                d.location, d.rotation_euler = q, (0, 0, a)
                out.append(d)
            v, t = lettres(("5", "100", "25", "50")[no], 0.0092 if no != 1 else 0.0075)
            d = maillage(f"valeur{no}", np.concatenate([v, np.full((len(v), 1), HJ + 0.00045)], 1), t, v[t.ravel()], M["jeton_" + nom], lisse=False)
            d.location, d.rotation_euler = q, (0, 0, a)
            out.append(d)
    return out


# --- Modèles du jeu -----------------------------------------------------------------------------------------------------------------

KC = 0.5 * 0.985 / 0.652  # image du cylindre : unités par mètre
FIN = lambda p: profil(p, pas=0.003, finesse=8)
CUIR_FIN = FIN(CUIR)
PLATEAU_FIN = np.concatenate([CUIR_FIN, FIN([(1.0405, 0.7785), (1.0335, 0.7785), (1.0335, DRAP), (0.484, DRAP)])])
RHO_DRAP = 0.462
KP = 0.5 * 0.990 / (RHO_DRAP + longueurs(PLATEAU_FIN)[-1])  # image du plateau
BOIS, FIBRE, PEAU = (0, 0, 1), (1, 0, 0), (0, 1, 0)


def boite_bas(x0, x1, y, z0, z1, uv, det=(0, 0, 0)):
    """Lame verticale le long de x, d'épaisseur 2 y : deux faces et le dessus. `uv` : (u0, v0, l, h)."""
    u, v, l, h = uv
    ps = []
    for s in (1, -1):
        q = [(x0, s * y, z0), (x1, s * y, z0), (x1, s * y, z1), (x0, s * y, z1)]
        ps.append(piece(q, [(0, s, 0)] * 4, [(u, v), (u + l, v), (u + l, v + h * 0.42), (u, v + h * 0.42)], [[0, 1, 2], [0, 2, 3]] if s < 0 else [[0, 2, 1], [0, 3, 2]], det))
    ps.append(piece([(x0, -y, z1), (x1, -y, z1), (x1, y, z1), (x0, y, z1)], [(0, 0, 1)] * 4, [(u, v + h * 0.46), (u + l, v + h * 0.46), (u + l, v + h * 0.60), (u, v + h * 0.60)], [[0, 1, 2], [0, 2, 3]], det))
    return reunit(ps)


def plaque_bas(c, ep, uv_face, uv_tranche, det=(0, 0, 0)):
    """Contour (x, z) extrudé : deux flancs qui partagent la même image, et la tranche."""
    from mathutils.geometry import tessellate_polygon
    from mathutils import Vector

    lo, hi = c.min(0), c.max(0)
    t = np.array(tessellate_polygon([[Vector((x, z, 0)) for x, z in c]]))
    aire = np.sum(c[:, 0] * np.roll(c[:, 1], -1) - np.roll(c[:, 0], -1) * c[:, 1])
    sens = 1 if aire > 0 else -1
    ps = []
    u, v, l, h = uv_face
    q = np.stack([u + l * (c[:, 0] - lo[0]) / (hi[0] - lo[0]), v + h * (c[:, 1] - lo[1]) / (hi[1] - lo[1])], -1)
    for s in (1, -1):
        pos = np.stack([c[:, 0], np.full(len(c), s * ep / 2), c[:, 1]], -1)
        n = np.cross(pos[t[:, 1]] - pos[t[:, 0]], pos[t[:, 2]] - pos[t[:, 0]])[:, 1]
        tt = t.copy()
        tt[n * s < 0] = tt[n * s < 0][:, ::-1]
        ps.append(piece(pos, [(0, s, 0)] * len(c), q, tt, det))
    k = np.concatenate([c, c[:1]])
    S = longueurs(k) / longueurs(k)[-1]
    d = np.roll(c, -1, 0) - np.roll(c, 1, 0)
    n = np.stack([d[:, 1], -d[:, 0]], -1) * sens
    n = np.concatenate([n, n[:1]])
    u, v, l, h = uv_tranche
    pos = np.concatenate([np.stack([k[:, 0], np.full(len(k), s * ep / 2), k[:, 1]], -1) for s in (-1, 1)])
    nor = np.concatenate([np.stack([n[:, 0], 0 * n[:, 0], n[:, 1]], -1)] * 2)
    uv = np.concatenate([np.stack([u + l * S, np.full(len(k), v + h * j)], -1) for j in (0, 1)])
    m = len(k)
    tri = [x for i in range(m - 1) for x in ((i, i + 1, m + i + 1), (i, m + i + 1, m + i))]
    tri = np.array(tri)
    g = np.cross(pos[tri[:, 1]] - pos[tri[:, 0]], pos[tri[:, 2]] - pos[tri[:, 0]])
    mal = np.einsum("ij,ij->i", g, nor[tri[:, 0]]) < 0
    tri[mal] = tri[mal][:, ::-1]
    ps.append(piece(pos, nor, uv, tri, det))
    return reunit(ps)


def pile_bas(no, x, seg, separes, n=10):
    """Une pile : la tranche tient dix jetons en hauteur dans l'image ; le dessus est une rosace. `separes` : chaque jeton à sa place."""
    cx, cy = 0.411 + 0.0593 * no, 0.588
    y0 = 0.386 + 0.0405 * no
    ps = []
    dessus = lambda r, c, z: piece(np.concatenate([[[*c, z]], np.stack([c[0] + r * np.cos(w), c[1] + r * np.sin(w), np.full(seg, z)], -1)]), [(0, 0, 1)] * (seg + 1), np.concatenate([[[cx, cy]], np.stack([cx + 0.0275 * np.cos(w), cy + 0.0275 * np.sin(w)], -1)]), [[0, i + 1, (i + 1) % seg + 1] for i in range(seg)])
    w = np.linspace(0, TAU, seg, endpoint=False)
    base = 10 - n
    if separes:
        for i in range(n):
            (dx, dy), _ = decale(no if x is None else x, i)
            c = np.array([dx, dy])
            k = tour_bas([(RJ, i * HJ), (RJ, (i + 1) * HJ)], seg, lambda a, s, S, i=i: (0.386 + 0.228 * a / TAU, y0 + 0.0365 * (base + i + s / S) / 10))
            ps += [bouge(k, tourne(0, (*c, 0)))]
            if i == n - 1 or True:
                ps.append(dessus(RJ, c, (i + 1) * HJ))
    else:
        ps.append(tour_bas([(RJ, 0), (RJ, n * HJ)], seg, lambda a, s, S: (0.386 + 0.228 * a / TAU, y0 + 0.0365 * (base + n * s / S) / 10)))
        ps.append(dessus(RJ, np.zeros(2), n * HJ))
    return reunit(ps)


def leger(cran, cuisson=False):
    """`cran` : « haut » ou « bas ». `cuisson` : un seul exemplaire de ce qui se répète. Rend {image: {groupe: pièce}}."""
    h = cran == "haut"
    P = lambda p, pas=0.05, f=2: profil(p, pas=pas if h else 0.4, finesse=f if h else 1)
    pas = TAU / 37
    out = {"cylindre": {}, "rotor": {}, "plateau": {}, "pied": {}}

    # Cylindre
    c = out["cylindre"]
    c["cuvette"] = tour_bas(P(STATOR), 96 if h else 40, polaire(KC, 0.345), det=BOIS, ref=FIN(STATOR))
    L = losange_bas((0.862, 0.012, 0.062, 0.062))
    poses = []
    for i in range(8):
        a, r = TAU * (i + 0.5) / 8, 0.340
        x = np.array([math.cos(a), math.sin(a), 0]) if i % 2 else np.array([-math.sin(a), math.cos(a), 0])
        poses.append(repere((r * math.cos(a), r * math.sin(a), pente(r) - 0.0004), x, (-0.238 * math.cos(a), -0.238 * math.sin(a), 0.971)))
    c["losanges"] = reunit([bouge(L, m) for m in (poses[:1] if cuisson else poses)])
    r = out["rotor"]
    fond = ANNEAU + CONE[1:]
    r["rotor"] = tour_bas(P(fond, f=1), 111 if h else 37, polaire(KC, 0.034), det=(0, 0, 0.6), ref=FIN(fond))
    if h:
        A = boite_bas(0.1735, 0.2240, 0.00105, 0.7715, 0.7888, (0.862, 0.080, 0.062, 0.050))
        r["ailettes"] = reunit([bouge(A, tourne((i + 0.5) * pas)) for i in (range(1) if cuisson else range(37))])
    r["tourelle"] = tour_bas(P(TOURELLE, f=1), 28 if h else 12, bande(0.010, 0.010, 0.128, 0.128), ref=FIN(TOURELLE))
    t = np.array([0, 0.03, 0.031, 0.07, 0.071, 0.70, 0.79, 0.82, 0.86, 0.90, 0.94, 0.98, 1.0]) if h else np.array([0, 0.79, 0.84, 0.90, 0.96, 1.0])
    B = tube_bas(np.stack([0.018 + 0.094 * t, 0 * t, 0.8700 + 0 * t], -1), rayon_bras, 10 if h else 6, lambda s, u: (0.010 + 0.128 * u, 0.862 + 0.128 * s))
    r["bras"] = reunit([bouge(B, tourne(TAU * i / 4 + 0.35)) for i in (range(1) if cuisson else range(4))])
    x = np.linspace(0.02, math.pi - 0.02, 11 if h else 7)
    a = ORDRE.index(SORTI) * pas
    r["bille"] = bouge(tour_bas(np.stack([0.0095 * np.sin(x), 0.0095 - 0.0095 * np.cos(x)], -1), 16 if h else 10, bande(0.862, 0.926, 0.062, 0.062)), tourne(0, (0.207 * math.cos(a), 0.207 * math.sin(a), 0.7725)))

    # Plateau
    q = out["plateau"]
    n = 128 if h else 48
    prof = np.concatenate([P(CUIR, 0.05, 2), [[1.0405, 0.7785], [1.0335, 0.7785], [1.0335, DRAP]], [[0.80, DRAP], [0.484, DRAP]] if h else [[0.484, DRAP]]])
    bout = tour_bas(prof, n, polaire(KP, RHO_DRAP), forme=(lambda r, z, a, s: capiton_bas(r, z, a, s, longueurs(CUIR_FIN)[-1])) if h else None, ref=PLATEAU_FIN)
    d = np.where(np.hypot(bout["pos"][:, 0], bout["pos"][:, 1]) > 1.037, 1, 0)
    bout["det"] = np.stack([1 - d, d, 0 * d], -1).astype(float)
    q["plateau"] = bout
    if h:
        clou = tour_bas([(0.0062, 0), (0.0052, 0.0028), (0.0004, 0.0042)], 7, lambda a, s, S: (0.0745 + 0.060 * (1 - s / S) * np.cos(a), 0.0745 + 0.060 * (1 - s / S) * np.sin(a)))
        q["clous"] = reunit([bouge(clou, repere((1.1868 * math.cos(a), 1.1868 * math.sin(a), 0.7165), (0, 0, 1), (math.cos(a) * 0.72, math.sin(a) * 0.72, -0.69))) for a in (np.linspace(0, TAU, 144, endpoint=False)[:1] if cuisson else np.linspace(0, TAU, 144, endpoint=False))])
    for i, (rr, a, nb, no) in enumerate(PILES):
        if cuisson and i > 3:
            break
        p = pile_bas(no, i, 20 if h else 10, h and not cuisson, nb)
        q["pile_" + JETONS[i] if cuisson else f"pile{i}"] = bouge(p, tourne(decale(no, 9)[1] if not cuisson else 0, (rr * math.cos(a), rr * math.sin(a), DRAP)))

    # Pied : tout ce qui se répète partage la même bande d'image.
    w = out["pied"]
    huit = 1 if cuisson else 8
    m = 12 if h else 5
    X = tour_bas(P(CEINTURE, f=1), m, bande(0.010, 0.880, 0.980, 0.110, 0, TAU / 8), 0, TAU / 8, det=BOIS, ref=FIN(CEINTURE))
    w["ceinture"] = reunit([bouge(X, tourne(TAU * i / 8)) for i in range(huit)])
    quart = 1 if cuisson else 4
    X = tour_bas(P(COLONNE, f=1), 24 if h else 7, bande(0.010, 0.010, 0.440, 0.855, 0, TAU / 4), 0, TAU / 4, det=BOIS, forme=(lambda r, z, a, s: cannele(r, z, a, s, 24, 0.008)) if h else None, ref=FIN(COLONNE))
    w["colonne"] = reunit([bouge(X, tourne(TAU * i / 4)) for i in range(quart)])
    X = plaque_bas(fin_contour(PIED, 40 if h else 17), EP_PIED + 0.003, (0.465, 0.640, 0.525, 0.220), (0.465, 0.560, 0.525, 0.070), det=BOIS)
    w["pied"] = reunit([bouge(X, tourne(TAU * i / 4)) for i in range(quart)])
    b = np.linspace(0, TAU / 8, 10 if h else 5)
    X = tube_bas(np.stack([0.700 * np.cos(b), 0.700 * np.sin(b), np.full_like(b, 0.212)], -1), 0.0145, 10 if h else 6, lambda s, u: (0.465 + 0.525 * s, 0.470 + 0.080 * u))
    w["cercle"] = reunit([bouge(X, tourne(TAU * i / 8)) for i in range(huit)])
    t = np.array([0, 0.02, 0.021, 0.05, 0.051, 0.38, 0.44, 0.47, 0.50, 0.53, 0.56, 0.62, 0.95, 0.951, 0.985, 1]) if h else np.array([0, 0.42, 0.5, 0.58, 1])
    X = tube_bas(np.stack([0.215 + 0.478 * t, 0 * t, 0.212 + 0 * t], -1), rayon_entretoise, 10 if h else 6, lambda s, u: (0.465 + 0.525 * s, 0.390 + 0.070 * u))
    w["rayon"] = reunit([bouge(X, tourne(TAU * i / 4)) for i in range(quart)])
    return out


def capiton_bas(r, z, a, s, S):
    """Le même capitonnage, sur la seule part de cuir."""
    k = np.clip(np.minimum(s, S - s) / 0.045, 0, 1)
    d = 0.0075 * (np.abs(np.sin(a * 8)) ** 0.42 - 1) * k * k * (3 - 2 * k)
    cr, cz = r - 1.118, z - 0.765
    l = np.maximum(np.hypot(cr, cz), 1e-6)
    return r + cr / l * d, z + cz / l * d


def losange_bas(uv, l=0.046, w=0.0165, h=0.0085):
    u, v, a, b = uv
    m = [(l / 2, 0, 0), (0, w / 2, 0), (-l / 2, 0, 0), (0, -w / 2, 0)]
    s = [(l * 0.16, 0, h), (-l * 0.16, 0, h)]
    q = lambda p: (u + a * (p[0] / l + 0.5), v + b * (p[1] / w + 0.5))
    ps = []
    for f in ([m[0], m[1], s[0]], [m[1], m[2], s[1]], [m[2], m[3], s[1]], [m[3], m[0], s[0]], [m[1], s[1], s[0]], [m[3], s[0], s[1]]):
        n = np.cross(np.subtract(f[1], f[0]), np.subtract(f[2], f[0]))
        ps.append(piece(f, [n] * 3, [q(p) for p in f], [[0, 1, 2]]))
    return reunit(ps)
