"""
Le tronc commun des personnages réalistes : tête, mains, vêtements simulés, bottes, ceintures, et les étapes de fabrication.
Un fichier par classe donne la morphologie, les patrons, les matières, et l'ordre dans lequel on s'habille.
"""

import math
from pathlib import Path

import bpy
import numpy as np

import atours as A
import couture as K
import usine as U
from corps import Corps
from tripot.squelette import NOMS, RANG, REPOS_MONDE, ZERO

BRAS = [RANG[f"{o}_{c}"] for o in ("bras", "avantbras", "main") for c in "gd"]
POIGNETS = [np.array(REPOS_MONDE[f"main_{c}"].translation) for c in "gd"]
AXES = [np.array(REPOS_MONDE[f"main_{c}"].to_3x3())[:, 2] for c in "gd"]
COTES = (("g", 1), ("d", -1))


def os_poids(**k):
    w = np.zeros(len(NOMS))
    for n, x in k.items():
        w[RANG[n]] = x
    return w


def endroit(o, bas):
    """Tourne les faces d'un objet détaillé vers le dehors : la cuisson lit le sens de ses normales."""
    if o.get("endroit"):
        return
    o["endroit"] = True
    v, t = U.lit(o)
    a = np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1)
    ferme = (np.unique(a, axis=0, return_counts=True)[1] == 2).all()
    n = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    if ferme:
        # Un volume clos : le signe de son volume suffit.
        c = v[t].mean(1) - v.mean(0)
        s = (n * c).sum()
    else:
        k = np.linspace(0, len(t) - 1, min(len(t), 700)).astype(int)
        c = v[t[k]].mean(1)
        j = np.argmin(((c[:, None] - bas["pos"][None]) ** 2).sum(2), 1)
        s = (n[k] * bas["nor"][j]).sum()
    if s < 0:
        o.data.flip_normals()


class Atelier:
    """Rassemble les pièces : ce qui est détaillé, ce qui est léger, et comment l'un se cuit sur l'autre."""

    def __init__(self):
        self.pieces = []

    def met(self, nom, hauts, bas, ecart=0.006, poids=None, surface=None, teinte=0.0, densite=1.0, crans="hmb", relief=1.0, avance=0.0, defaut=None):
        hauts = [o for h in hauts for o in (h if isinstance(h, list) else [h])]
        if bas is not None:
            n = len(bas["pos"])
            bas["w"] = np.tile(poids, (n, 1)) if poids is not None else surface.poids(bas["pos"]) if surface is not None else bas["w"]
            bas["teinte"] = np.full(n, teinte)
            bas["densite"] = densite
            for o in hauts:
                endroit(o, bas)
        self.pieces.append(dict(nom=nom, hauts=hauts, bas=bas, ecart=ecart, crans=crans, relief=relief, avance=avance, defaut=defaut))


def dans(m, p):
    """Des points du monde vers le repère d'un os."""
    return (p - np.array(m.translation)) @ np.array(m.to_3x3())


longues = lambda L, m=0.10: [l for l in L if U.longueurs(l)[-1] > m]
moyenne = lambda R, i, n: R[max(0, i - n) : i + n + 1].mean(0)


def cadre(P, marge):
    """Le tour d'une grille, à `marge` rangs du bord : pour une surpiqûre."""
    i0, i1, j0, j1 = marge, P.shape[0] - 1 - marge, marge, P.shape[1] - 1 - marge
    return lambda Q: np.concatenate([Q[i1, j0 : j1 + 1][::-1], Q[i0:i1, j0][::-1], Q[i0, j0 : j1 + 1], Q[i0:i1, j1]])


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


def travers(p, n, k, h):
    z = np.linspace(-h / 2, h / 2, 12)
    d = 0.0100 + 0.0 * z
    return np.array([p[k] + n[k] * e + (0, 0, x) for x, e in zip(z, d)]), np.repeat(n[k][None], 12, 0)


def arrondi(p, r, n=6):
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




class Perso(Atelier):
    """Un corps qu'on habille : chaque méthode pose une partie, et garde les surfaces où poser la suivante."""

    def __init__(self, classe, morpho, sortie, M, dit):
        super().__init__()
        self.classe, self.sortie, self.M, self.dit = classe, sortie, M, dit
        self.c = Corps(morpho, 1.70)
        self.v = self.c.pose()
        self.peau = self.c.groupe["body"].max() + 1

    # --- Le corps ---------------------------------------------------------------------------------------------------

    def mains(self, droite, gauche):
        """Ferme les doigts : ({doigt: angles}, pouce) par main."""
        self.avance = np.full(len(self.v), -1.0)
        for cote, (ang, pouce) in (("d", droite), ("g", gauche)):
            self.v, av = self.c.plie_doigts(self.v, cote, ang, pouce)
            self.avance = np.maximum(self.avance, av)
        c, W, n = self.c, self.c.W, self.peau
        fb = c.faces("body")
        self.corps = A.Surface(self.v[:n], [c.f[i] for i in fb], W[:n])
        self.crane = A.Surface(self.v[:n], [c.f[i] for i in fb if all(W[j, RANG["tete"]] > 0.5 for j in c.f[i])], W[:n])

    def chair(self, nom, garde, niveau, gant=None):
        c, W = self.c, self.c.W
        ff = [i for i in c.faces("body") if garde(np.array(c.f[i]))]
        v, f, num = K.extrait(self.v, [c.f[i] for i in ff], [True] * len(ff))
        # Les UV suivent la subdivision : on passe par un objet.
        o = K.objet(nom, v, f)
        o.data.uv_layers.new(name="uv").data.foreach_set("uv", np.array([c.vt[j] for i in ff for j in c.ft[i]], np.float32).ravel())
        A.attribut(o, "gant", np.zeros(len(num)) if gant is None else gant[num])
        o = fige(o, niveau)
        o.data.materials.append(self.M["peau"])
        t = np.concatenate([[(x[0], x[k], x[k + 1]) for k in range(1, len(x) - 1)] for x in f])
        tu = np.concatenate([[(c.ft[i][0], c.ft[i][k], c.ft[i][k + 1]) for k in range(1, len(c.ft[i]) - 1)] for i in ff])
        bas = legere(v, K.normales(v, f), t, c.vt, tu)
        bas["w"] = W[num][bas.pop("source")]
        return o, bas

    def jamais_vues(self):
        """L'intérieur de la bouche et des narines : des faces d'où aucun rayon ne sort."""
        c, v = self.c, self.v
        D = A.unit(np.random.default_rng(1).normal(size=(900, 3)))
        # La tête suit le tronc sans tourner : la bouche garde sa place, au décalage près.
        bouche = c.joint("mouth") + (-0.020, 0, 0.025)
        out = set()
        for i in c.faces("body"):
            q = c.f[i]
            m = v[q].mean(0)
            if (c.W[q, RANG["tete"]] > 0.5).all() and np.linalg.norm((m - bouche) * (1, 1.6, 1)) < 0.060:
                n = A.unit(np.cross(v[q[2]] - v[q[0]], v[q[-1]] - v[q[1]]))
                libre = lambda ds: any(self.crane.rayon(m + n * 3e-4, d, 0.6) is None for d in ds if d @ n > 0.02)
                if not libre(D[:60]) and not libre(D):
                    out.add(tuple(q))
        # Une face isolée n'est qu'un raté du calcul : une cavité, ce sont des faces voisines.
        pres = {}
        for q in out:
            for i in q:
                pres[i] = pres.get(i, 0) + 1
        return {q for q in out if sum(pres[i] for i in q) - len(q) >= 5}

    def tete(self, cache, densite=1.9, yeux="oeil"):
        """`cache(points)` : ce que la coiffe, le col ou le masque cachent ne se dessine pas."""
        c, W, n = self.c, self.c.W, self.peau
        tc = W[:, [RANG["tete"], RANG["cou"]]].sum(1)
        visible = np.ones(len(self.v), bool)
        k = np.nonzero(tc[:n] > 0.5)[0]
        visible[k] = ~cache(self.v[k])
        dedans = self.jamais_vues()
        o, bas = self.chair("tete", lambda q: visible[q].any() and (tc[q] > 0.5).all() and tuple(q) not in dedans, 2)
        self.met("tete", [o], bas, 0.004, densite=densite)
        for d, mat in (("eyes/low-poly", yeux), ("eyebrows/eyebrow001", "sourcil"), ("eyelashes/eyelashes01", "cil")):
            v, vt, f, ft, w = c.ajuste(d)
            v = c.pose(points=v, poids=c.nos_poids(w))
            o = K.objet(mat, v, f)
            o.data.uv_layers.new(name="uv").data.foreach_set("uv", np.array([vt[i] for x in ft for i in x], np.float32).ravel())
            o.data.materials.append(self.M[mat])
            if mat != yeux:
                self.met(mat, [o], None)
                continue
            m = o.modifiers.new("s", "SUBSURF")
            m.levels = m.render_levels = 2
            n = K.normales(v, f)
            for s in (1, -1):
                g = [i for i, x in enumerate(f) if (v[x][:, 1] * s > 0).all() and n[x][:, 0].mean() > 0.35]
                t = np.array([(f[i][0], f[i][k], f[i][k + 1]) for i in g for k in range(1, len(f[i]) - 1)])
                q, t2 = np.unique(t, return_inverse=True)
                self.met(f"oeil_{'g' if s > 0 else 'd'}", [o], A.a_l_echelle(U.piece(v[q], n[q], v[q][:, [1, 2]], t2.reshape(-1, 3))), 0.003, poids=os_poids(tete=1), densite=2.2)

    def gants(self, bord=0.62, densite=1.15):
        """`bord` : jusqu'où va le cuir le long des doigts ; 9 pour un gant plein, -9 pour une main nue."""
        W = self.c.W
        gant = np.where((self.avance < bord) & (W[:, [RANG["main_g"], RANG["main_d"]]].sum(1) > 0.35), 1.0, 0.0) if bord > -2 else np.zeros(len(self.v))
        for cote in "gd":
            r = RANG[f"main_{cote}"]
            o, bas = self.chair(f"main_{cote}", lambda q: (W[q][:, r] > 0.25).all(), 3, gant)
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
            self.met(f"main_{cote}", [o], bas, 0.004, densite=densite)

    # --- Les vêtements simulés ----------------------------------------------------------------------------------------

    def tissu(self, nom):
        d = np.load(self.sortie / f"{self.classe}-{nom}.npz")
        return d["v"].astype(float), [list(x) for x in d["f"]], d["w"].astype(float), d["f0"], int(d["n0"])

    def haut(self, nom="veste", mat="veste", fil="fil_sombre", ourlet=0.990, dos=True, manches=0.52):
        """Le vêtement du buste : coutures d'épaule, de côté et de dos. Rend (objets, version légère)."""
        v, f, w, f0, n0 = self.tissu(nom)
        M = self.M
        b = w[:, BRAS].sum(1)
        x_en = lambda z: np.interp(z, [0.95, 1.10, 1.30, 1.40, 1.47], [-0.002, 0.000, -0.004, -0.020, -0.030])
        cote = np.sign(v[:, 1])
        # Le long du bras : devant ou derrière, d'un repère qui passe du bras à l'avant-bras.
        xb = np.zeros(len(v))
        for s, sg in COTES:
            k = cote == sg
            u1, u2 = dans(REPOS_MONDE[f"bras_{s}"], v[k]), dans(REPOS_MONDE[f"avantbras_{s}"], v[k])
            t = np.clip((u2[:, 2] + 0.03) / -0.06, 0, 1)
            xb[k] = (u1[:, 0] + 0.006) * (1 - t) + (u2[:, 0] + 0.002) * t
        adoucit = lambda g, n: K.lisse(np.repeat(g[:, None], 3, 1), f, n)[:, 0]
        g_manche, g_cote = adoucit(b - manches, 10), adoucit(np.where(b < 0.5, v[:, 0] - x_en(v[:, 2]), xb), 4)
        L_manche, L_cote = longues(A.contour(v, f, g_manche)), longues(A.contour(v, f, g_cote))
        L_dos = longues(A.borne(A.contour(v, [x for x in f if b[x].max() < 0.54], v[:, 2] - 1.345), lambda p: p[:, 0] < x_en(p[:, 2])), 0.2) if dos else []
        o, v2, f2 = detaille_tissu(nom, v, f, w, L_manche + L_cote + L_dos, M[mat])
        self.veste, self.fin = A.Surface(v, f, w), A.Surface(v2, f2, None)
        self.buste = A.Surface(v, [x for x in f if b[x].max() < 0.55], w)
        fils = fil_le_long(f"fil_{nom}", L_manche + L_dos, self.veste, M[fil], cotes=(1, -1)) + fil_le_long(f"fil_{nom}", L_cote, self.veste, M[fil])
        bords = [A.reechantillonne(l, 200)[0] for l in longues(A.contour(v, [x for x in f if b[x].max() < 0.5], v[:, 2] - ourlet), 0.3)]
        fils += fil_le_long("ourlet", bords, self.veste, M[fil])
        self.dit("coutures", nom, len(L_manche), len(L_cote), len(L_dos), len(bords))
        zone = (b[:n0] > 0.52) * (1 + (cote[:n0] > 0)) * 2 + (g_cote[:n0] > 0)
        return [o, *fils], self.aplat(v, f, w, f0, n0, zone)

    def aplat(self, v, f, w, f0, n0, zone, garde=None):
        """La version légère : le maillage d'avant la subdivision, posé dans la moyenne des plis, mis à plat par zones."""
        vl = K.lisse(v, f, 5)
        nl = K.lisse(K.normales(vl, f), f, 3)
        zt = np.array([np.bincount(zone[t].astype(int), minlength=8).argmax() for t in f0])
        if garde is not None:
            f0, zt = f0[garde], zt[garde]
        plats, src = A.developpe(vl[:n0], f0, zt, nl[:n0])
        return U.reunit(*plats) | {"w": np.concatenate([w[:n0][i] for i in src])}

    def bas(self, nom="pantalon", mat="sombre", fil="fil_sombre", bottes=0.355, taille=0.995, genoux="sombre", poches=((0.03, 0.19, 0.735, 0.115, 0.150),)):
        v, f, w, f0, n0 = self.tissu(nom)
        M = self.M
        entier, f = f, [x for x in f if v[x][:, 2].max() < taille]
        jambe = np.zeros(len(v))
        for s, sg in COTES:
            k = np.sign(v[:, 1]) == sg
            u1, u2 = dans(REPOS_MONDE[f"cuisse_{s}"], v[k]), dans(REPOS_MONDE[f"tibia_{s}"], v[k])
            t = np.clip((0.04 - u2[:, 2]) / 0.08, 0, 1)
            jambe[k] = (u1[:, 0] + 0.004) * (1 - t) + (u2[:, 0] + 0.012) * t
        h = np.clip((v[:, 2] - 0.78) / 0.18, 0, 1)
        g = K.lisse(np.repeat((jambe * (1 - h) + (v[:, 0] - 0.004) * h)[:, None], 3, 1), f, 14)[:, 0]
        L_j = longues(A.contour(v, f, g), 0.15)
        L_m = longues(A.borne(A.contour(v, f, v[:, 1]), lambda p: p[:, 2] > 0.80), 0.08)
        o, v2, f2 = detaille_tissu(nom, v, f, w, L_j + L_m, M[mat])
        self.pant, fin = A.Surface(v, f, w), A.Surface(v2, f2, None)
        self.pant_fin = fin
        objs = [o, *fil_le_long(f"fil_{nom}", L_j, self.pant, M[fil], cotes=(1, -1))]
        for s, _ in COTES if genoux else ():
            # Genouillère : une pièce doublée, surpiquée de trois lignes.
            at = np.array(REPOS_MONDE[f"tibia_{s}"].translation) + (0.06, 0, 0.015)
            P, N = A.pose_sur(fin, at, (0, 1, 0), 0.118, 0.175, 40, 28)
            u_, h_ = np.linspace(-1, 1, P.shape[1])[None], np.linspace(-1, 1, P.shape[0])[:, None]
            bord = np.clip((1 - np.maximum(np.abs(u_), np.abs(h_))) / 0.05, 0, 1) ** 0.5
            H = bord * (0.0018 + 0.0030 * np.abs(np.sin(h_ * math.pi * 2.5)) ** 0.4)
            objs.append(A.nappe("genou", P + N * H[..., None], M[genoux], sens=1))
            q = cadre(P, 2)
            objs.append(A.points_de_couture("genou_fil", q(P + N * (H + 0.0002)[..., None]), q(N), M[fil], ferme=True))
        for x, y, z, l, h_ in poches:
            objs += A.poche("poche_cuisse", fin, (x, y, z), (1, 0, 0), l, h_, M[mat], M[fil], ventre=0.009)
        z = v[f0][:, :, 2]
        zone = (v[:n0, 1] > 0) * 2 + (g[:n0] > 0)
        return objs, self.aplat(v, entier, w, f0, n0, zone, (z.min(1) > bottes) & (z.max(1) < taille + 0.045))


def fige(o, niveau):
    """Applique une subdivision, UV et valeurs comprises."""
    s = o.modifiers.new("s", "SUBSURF")
    s.levels = s.render_levels = niveau
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    nom = o.name
    bpy.data.objects.remove(o)
    o = bpy.data.objects.new(nom, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def legere(v, nor, t, vt, tu):
    """Pièce légère d'un maillage dont les UV sont par coin : les sommets se dédoublent aux coutures."""
    uniq, inv = np.unique(np.stack([t.ravel(), tu.ravel()], 1), axis=0, return_inverse=True)
    p = A.a_l_echelle(U.piece(v[uniq[:, 0]], nor[uniq[:, 0]], vt[uniq[:, 1]], inv.reshape(-1, 3)))
    return p | {"source": uniq[:, 0]}


# --- Chaussures ------------------------------------------------------------------------------------------------------------


def botte(a, M, s, sg, soulier, vs, corps, haut=0.400, lacets=True, cuir="cuir", fil="fil_cuir", empeigne="soulier", droit=False):
    """Un soulier du paquet CC0, et une tige de cuir jusqu'à la hauteur `haut`, plissée à la cheville, lacée ou non."""
    _, vt, fs, fts, ws = soulier
    g = [i for i, x in enumerate(fs) if (vs[x][:, 1] * sg > 0).all() and vs[x][:, 2].mean() < 0.118]
    v, f, num = K.extrait(vs, [fs[i] for i in g], [True] * len(g))
    from tripot.squelette import CHEVILLE

    pied = np.array(REPOS_MONDE[f"pied_{s}"])
    l = (v - pied[:3, 3]) @ pied[:3, :3]
    l[:, 2] += CHEVILLE
    if droit:
        # Le pied d'un autre corps peut arriver penché : on redresse d'après les points les plus bas de l'empreinte.
        bas_ = l[l[:, 2] < np.quantile(l[:, 2], 0.45)]
        cx, cy = (np.clip(((bas_[:, i] - bas_[:, i].min()) / np.ptp(bas_[:, i]) * n_).astype(int), 0, n_ - 1) for i, n_ in ((0, 6), (1, 3)))
        creux = np.array([bas_[(cx == i) & (cy == j)][np.argmin(bas_[(cx == i) & (cy == j)][:, 2])] for i in (0, 1, 4, 5) for j in range(3) if ((cx == i) & (cy == j)).sum() > 3])
        X = np.c_[creux[:, :2], np.ones(len(creux))]
        k_ = np.linalg.lstsq(X, creux[:, 2], rcond=None)[0]
        l[:, 2] -= np.c_[l[:, :2], np.ones(len(l))] @ k_ * np.clip((0.12 - l[:, 2]) / 0.05, 0, 1) - 0.028 * np.clip((0.12 - l[:, 2]) / 0.05, 0, 1)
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
    o = fige(o, 1)
    o.data.materials.append(M[empeigne])
    t = np.concatenate([[(x[0], x[k], x[k + 1]) for k in range(1, len(x) - 1)] for x in f])
    tu = np.concatenate([[(fts[i][0], fts[i][k], fts[i][k + 1]) for k in range(1, len(fts[i]) - 1)] for i in g])
    bas = legere(v, K.normales(v, f), t, vt, tu)
    bas["w"] = ws[num][bas.pop("source")]
    a.met(f"soulier_{'g' if sg > 0 else 'd'}", [o], bas, 0.005, densite=0.8)

    semelle(a, M, s, l, pied, CHEVILLE)
    ge, ch = np.array(REPOS_MONDE[f"tibia_{s}"].translation), np.array(REPOS_MONDE[f"pied_{s}"].translation)

    def anneau(z, n, flou):
        k = (z - ch[2]) / (ge[2] - ch[2])
        at = ch + (ge - ch) * k + (-0.004 - 0.016 * min(1, max(0, k)), 0, 0)
        # Seule cette jambe compte : l'autre est loin.
        return A.tour_de([corps], at, (1, 0, 0), (0, 1, 0), n, flou=flou, loin=0.095), at

    Z = np.linspace(0.064, haut, 90)
    n = 128
    th = np.linspace(0, U.TAU, n, endpoint=False)
    R, N = [], []
    for z in Z:
        p, at = anneau(z, n, 5)
        d_ = A.unit((p - at) * (1, 1, 0))
        k = (z - 0.082) / 0.318
        gros = 0.0085 + 0.0055 * k + 0.0025 * np.exp(-(((z - 0.150) / 0.05) ** 2)) + (0.007 * np.exp(-(((z - 0.085) / 0.035) ** 2)) if droit else 0)
        # Plis de marche, surtout devant et derrière la cheville, qui montent en s'effaçant.
        pli = 0.0042 * np.exp(-(((z - 0.150) / 0.045) ** 2)) + 0.0014
        h = np.sin(z * 330 + 1.6 * np.sin(th * 2 + 0.7) + 0.8 * np.sin(th * 5 + sg)) * pli * (0.55 + 0.45 * np.cos(2 * th))
        ouvert = 0.0016 * np.exp(-((np.minimum(th, U.TAU - th) / 0.16) ** 2))
        R.append(p + d_ * (gros + h - ouvert)[:, None])
        N.append(d_)
    R, N = np.array(R), np.array(N)
    objs = [A.nappe("tige", R, M[cuir], ferme=True)]
    objs += A.ruban("tige_haut", R[-2], N[-2], 0.024, 0.0032, M[cuir], ferme=True, fil=M[fil])[0]
    if lacets:
        objs += lacer(R, N, n, M, cuir, fil)
    ki, kj = [2, 14, 26, 44, 66, 89], np.linspace(0, n, 11).astype(int)[:-1]
    Rb = np.stack([moyenne(R, i, 5) for i in ki])[:, kj]
    Rb[0] += N[0][kj] * 0.004
    b = A.bas_nappe(np.roll(Rb, 5, 1), np.roll(N[ki][:, kj], 5, 1), ferme=True)
    t = np.clip((0.150 - b["pos"][:, 2]) / 0.07, 0, 1)[:, None]
    b["w"] = (os_poids(**{f"tibia_{s}": 1})[None] * (1 - t) + os_poids(**{f"pied_{s}": 1})[None] * t)
    a.met(f"tige_{s}", objs, b, 0.011, densite=0.9)
    # Le bord du haut, vu de dessus : un revers sombre, sans quoi la botte serait creuse.
    q = np.stack([R[-1][kj], R[-1][kj] - N[-1][kj] * 0.046 - (0, 0, 0.004)])
    h_ = A.nappe("revers", np.stack([R[-1] + (0, 0, 0.001), R[-1] - N[-1] * 0.046 - (0, 0, 0.004)]), M[cuir], ferme=True)
    a.met(f"revers_{s}", [h_], A.bas_nappe(q, np.repeat(np.array([[[0, 0, 1.0]]]), 2, 0).repeat(len(kj), 1), ferme=True), 0.004, poids=os_poids(**{f"tibia_{s}": 1}), densite=0.5, crans="hm")


def lacer(R, N, n, M, cuir, fil):
    """Deux garants piqués, des œillets de laiton, neuf croisillons et un nœud."""
    objs = []
    for c_ in (1, -1):
        j = int(round(c_ * 0.34 / U.TAU * n)) % n
        objs += A.ruban("garant", R[6:86, j], N[6:86, j], 0.021, 0.0026, M[cuir], bas=6, fil=M[fil])[0]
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
    return objs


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
    B, N = np.array([P(-0.006, haut + 0.013), P(0.0036, haut + 0.004), P(0.0034, sol), P(-0.030, sol)])[:, kj], np.stack([n3 * 0.2 + hz, n3 + hz * 0.3, n3 - hz * 0.5, np.broadcast_to(-hz, n3.shape)])[:, kj]
    b = A.bas_nappe(B, A.unit(N), ferme=True)
    loc = (b["pos"] - pied[:3, 3]) @ pied[:3, :3]
    f = np.clip((loc[:, 0] - m[0] - x.min() - 0.66 * L) / (0.10 * L) + 0.5, 0, 1)[:, None]
    b["w"] = os_poids(**{f"pied_{s}": 1})[None] * (1 - f) + os_poids(**{f"orteils_{s}": 1})[None] * f
    a.met(f"semelle_{s}", o, b, 0.004, densite=0.6, crans="hm")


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
        s.render.filepath = str(sortie / f"{opt['classe']}-{opt.get('nom', 'detail')}-{v}.png")
        bpy.ops.render.render(write_still=True)
        dit("vue", v)


VUES = {
    "face": ((4.6, -1.9, 1.35), (0, 0, 0.90), 85, (620, 900)), "dos": ((-4.4, -2.3, 1.45), (0, 0, 0.90), 85, (620, 900)),
    "visage": ((1.15, -0.55, 1.62), (0.0, 0, 1.585), 85, (760, 760)), "buste": ((2.2, -0.9, 1.45), (0, 0, 1.28), 85, (800, 860)),
    "hanche": ((1.9, 1.0, 1.15), (0, 0.02, 1.02), 85, (820, 760)), "bottes": ((1.9, -1.1, 0.65), (0.03, 0, 0.22), 85, (820, 700)),
    "nuque": ((-1.3, 0.75, 1.68), (-0.05, 0, 1.52), 85, (760, 760)), "main": ((0.9, -1.25, 1.05), (0.10, -0.42, 0.98), 85, (700, 620)),
}


# --- Cuirs et sangles --------------------------------------------------------------------------------------------------------


def ceinture(a, M, surfaces, z=1.040, large=0.044, cuir="cuir", fil="fil_cuir", metal="laiton", dehors=0.0055):
    """Une ceinture de cuir à boucle, serrée sur ce qu'elle recouvre. Rend (contour, dehors) pour y accrocher des étuis."""
    c0 = np.array([-0.004, 0, z])
    p = A.tour_de(surfaces, c0, (1, 0, 0), (0, 1, 0), 240, flou=6)
    n = A.unit((p - c0) * (1, 1, 0))
    objs, b = A.ruban("ceinture", p + n * dehors, n, large, 0.0045, M[cuir], ferme=True, bas=26, fil=M[fil])
    # Boucle, passant, trous.
    i = 4
    m = U.repere(p[i] + n[i] * 0.0130, np.roll(p, -1, 0)[i] - p[i], n[i])
    X, Z = m[:3, 0], np.cross(m[:3, 2], m[:3, 0])
    coin = np.array([(x, y) for x, y in ((-0.026, -0.027), (0.026, -0.027), (0.026, 0.027), (-0.026, 0.027))])
    cadre = np.array([m[:3, 3] + X * x + Z * y for x, y in arrondi(coin, 0.010)])
    objs.append(U.tube("boucle", cadre, 0.0034, 10, M[metal], 0.05, ferme=True))
    objs.append(U.tube("ardillon", np.array([m[:3, 3] + X * x + n[i] * z for x, z in ((-0.024, 0.0035), (-0.01, 0.004), (0.01, 0.0035), (0.028, 0.003))]), 0.0022, 8, M[metal], 0.05))
    objs += A.ruban("passant", *travers(p, n, 14, large + 0.008), 0.013, 0.0035, M[cuir], bas=4)[0]
    for k in range(18, 40, 4):
        objs.append(A.anneau("trou", p[k] + n[k] * 0.0107, n[k], 0.0022, 0.0007, M[metal], 12, 5))
    a.met("ceinture", objs, b, 0.010, surface=surfaces[0])
    return p, n


def etui(a, M, q, p, n, deg, l, h, e, cuir="cuir", fil="fil_cuir", metal="laiton", poids=None):
    """Un étui à rabat accroché à la ceinture, à l'angle `deg` (0 devant, 90 à gauche)."""
    k = int(round(math.radians(deg) % U.TAU / U.TAU * 240)) % 240
    t = A.unit(np.roll(p, -1, 0)[k] - p[k])
    m = np.eye(4)
    m[:3, 0], m[:3, 1], m[:3, 2] = -t, n[k], (0, 0, 1)
    m[:3, 3] = p[k] + n[k] * (e / 2 + 0.0105) - (0, 0, 0.022)
    sac = [A.boite("etui", m, l, e, h, M[cuir], 0.007, 5)]
    r = m.copy()
    r[:3, 3] = m[:3, 3] + n[k] * 0.0022 + np.array([0, 0, h * 0.5 - h * 0.19])
    sac.append(A.boite("rabat", r, l + 0.005, e + 0.005, h * 0.42, M[cuir], 0.007, 5))
    fa = r[:3, 3] + n[k] * (e / 2 + 0.0027)
    u, z = -t, np.array([0, 0, 1.0])
    s = arrondi(np.array([(-l / 2 + 0.005, -h * 0.21 + 0.005), (l / 2 - 0.005, -h * 0.21 + 0.005), (l / 2 - 0.005, h * 0.19 - 0.005), (-l / 2 + 0.005, h * 0.19 - 0.005)]), 0.006)
    sac.append(A.points_de_couture("etui_fil", np.array([fa + u * x + z * y for x, y in s]), n[k], M[fil], ferme=True))
    at = fa - z * h * 0.13
    clou = U.tour("bouton", U.profil([(0, 0.0036), (0.004, 0.0034, 0.0015), (0.0068, 0.0012, 0.001), (0.0070, -0.001)], 0.0004), 24, M[metal], sens=-1)
    sac.append(U.disperse("bouton", clou, [U.repere(at, u, n[k])], M[metal]))
    b = A.boite_bas(m, l + 0.004, e + 0.004, h + 0.002, faces="abcde")
    a.met(f"etui_{q}", sac, b, 0.007, poids=os_poids(bassin=0.8, dos=0.2) if poids is None else poids, densite=0.9)


def bretelle(a, M, buste, axe=(0.0, 0.592, 0.806), centre=(-0.010, -0.022, 1.262), large=0.036, coulant=0.055, cuir="cuir", fil="fil_cuir", metal="laiton", nom="bretelle", dehors=0.0075):
    """Une sangle fermée, tendue sur le buste dans le plan de `axe` (vu de face) et de l'avant."""
    ax = A.unit(np.array(axe))
    c1 = np.array(centre)
    p = A.tour_de([buste], c1, (1, 0, 0), ax, 260, flou=5)
    n = A.unit(p - c1)
    n = A.unit(np.array([buste.pres(x)[1] for x in p]) + n * 0.8)
    n = A.doux(n, 8)
    objs, b = A.ruban(nom, p + A.unit(n) * dehors, n, large, 0.0030, M[cuir], ferme=True, bas=36, fil=M[fil])
    k = int(260 * coulant)
    m = U.repere(p[k] + A.unit(n[k]) * (dehors + 0.005), np.roll(p, -1, 0)[k] - p[k], n[k])
    X, Z = m[:3, 0], np.cross(m[:3, 2], m[:3, 0])
    for x0 in (-0.009, 0.009):
        objs.append(U.tube("coulant", np.array([m[:3, 3] + X * (x + x0) + Z * y for x, y in arrondi(np.array([(-0.007, -0.022), (0.007, -0.022), (0.007, 0.022), (-0.007, 0.022)]), 0.005)]), 0.0021, 8, M[metal], 0.05, ferme=True))
    a.met(nom, objs, b, 0.009, surface=buste)


# --- Coiffes ----------------------------------------------------------------------------------------------------------------


def dome(crane, centre, x, z, H, marge=0.0085, droit=2.9, rond=2.25, garde=0.006, n=180, rangs=60):
    """Une calotte posée sur la tête : droite au départ, puis ronde, jamais dans le crâne. `x`, `z` : l'avant et le haut de
    la coiffe. Rend les angles, le contour du bord, les hauteurs (0 à 1), les points (rangs, n, 3) et les normales."""
    th = np.linspace(0, U.TAU, n, endpoint=False)
    ring = A.tour_de([crane], centre, x, (0, 1, 0), n, flou=5, loin=0.25)
    r0 = np.linalg.norm(ring - centre, axis=1) + marge
    D = np.cos(th)[:, None] * x + np.sin(th)[:, None] * np.array([0, 1.0, 0])
    S = np.linspace(0, 1, rangs)
    R = np.array([centre + D * (r0 * (1 - s**droit) ** (1 / rond))[:, None] + z * np.asarray(H * s**0.96 * (1 + 0.05 * np.cos(th) * (1 - s)))[:, None] for s in S])
    ct = centre + z * 0.030
    for i in range(len(R)):
        for j in range(0, n):
            d = A.unit(R[i, j] - ct)
            h = crane.rayon(ct + d * 0.25, -d, 0.25)
            if h:
                m = (h[0] - ct) @ d + garde
                l = (R[i, j] - ct) @ d
                if m > l:
                    R[i, j] = ct + d * m
    for _ in range(3):
        R[1:-1] = (R[1:-1] * 2 + R[:-2] + R[2:]) / 4
        R[1:-1] = (R[1:-1] * 2 + np.roll(R[1:-1], 1, 1) + np.roll(R[1:-1], -1, 1)) / 4
    N = A.unit(np.cross(np.roll(R, -1, 1) - np.roll(R, 1, 1), np.gradient(R, axis=0)))
    N[-1] = z
    if (N[5] * D).sum() < 0:
        N = -N
    return th, ring, S, R, N


def dome_bas(R, N, rangs, colonnes, dehors=0.0006):
    """La version légère d'un dôme, mise à plat en rosace, sans étirer le sommet."""
    kj = np.linspace(0, R.shape[1], colonnes + 1).astype(int)[:-1]
    b = A.bas_nappe(R[rangs][:, kj] + N[rangs][:, kj] * dehors, N[rangs][:, kj], ferme=True)
    rho = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(R[rangs][::-1], axis=0), axis=2).mean(1))])[::-1]
    t = np.linspace(0, U.TAU, colonnes + 1)
    b["uv"] = np.stack([rho[:, None] * np.cos(t), rho[:, None] * np.sin(t)], -1).reshape(-1, 2) + rho[0]
    return b


def lunettes(P, M, anneau, dehors, avant, ecart=0.36, sangle="cuir_noir", metal="laiton", monture="cuir_noir", taille=1.0):
    """Lunettes de protection relevées : deux verres dans une monture souple, une sangle posée sur le contour `anneau`."""
    n = len(anneau)
    objs, b = A.ruban("sangle_lunettes", anneau + dehors * 0.0015, dehors, 0.020, 0.0026, M[sangle], ferme=True, bas=14)
    P.met("sangle_lunettes", objs, b, 0.005, poids=os_poids(tete=1), crans="hm", densite=0.8)
    objs, L = [], []
    for s in (1, -1):
        j = int((s * ecart % U.TAU) / U.TAU * n)
        m = U.repere(anneau[j] + dehors[j] * 0.012, (0, s, 0), dehors[j] + avant * 0.35)
        X, Y, Z = m[:3, 0], m[:3, 1], m[:3, 2]
        for r, h, mat in ((0.035 * taille, 0.0, monture), (0.0315 * taille, 0.012, metal)):
            a = np.linspace(0, U.TAU, 60, endpoint=False)
            objs.append(U.tube("monture", m[:3, 3] + Z * h + X * (np.cos(a) * r * 1.10)[:, None] + Y * (np.sin(a) * r * 0.84)[:, None], 0.0085 * taille if h == 0.0 else 0.0040, 10, M[mat], 0.05, ferme=True))
        a = np.linspace(0, U.TAU, 40, endpoint=False)
        disc = np.array([m[:3, 3] + Z * (0.012 + 0.005 * (1 - k * k)) + X * (np.cos(a) * 0.0315 * taille * k * 1.10)[:, None] + Y * (np.sin(a) * 0.0315 * taille * k * 0.84)[:, None] for k in np.linspace(1, 0.02, 10)])
        objs.append(A.nappe("verre_lunettes", disc, M["verre"], ferme=True, sens=1))
        q = np.linspace(0, U.TAU, 11)[:-1]
        pr = [(0.041, -0.012), (0.042, 0.004), (0.0315, 0.017), (0.002, 0.017)]
        B = np.array([m[:3, 3] + Z * h + X * (np.cos(q) * r * 1.10)[:, None] + Y * (np.sin(q) * r * 0.84)[:, None] for r, h in ((r_ * taille, h_) for r_, h_ in pr)])
        ray = A.unit(X * np.cos(q)[:, None] * 1.1 + Y * np.sin(q)[:, None] * 0.84)
        NB = np.array([ray - Z * 0.2, ray + Z * 0.2, ray * 0.6 + Z, np.repeat(Z[None], 10, 0)])
        L.append(A.bas_nappe(B, A.unit(NB), ferme=True))
    P.met("lunettes", objs, U.reunit(*[l | {"uv": l["uv"] + (0, i * (np.ptp(l["uv"][:, 1]) + 0.01))} for i, l in enumerate(L)]), 0.007, poids=os_poids(tete=1), densite=0.9)


def plaque(nom, surf, at, x, l, h, e, mat, fil=None, bombe=0.0, motif=None, n=30, bas=(4, 4), dehors=0.0, marge=2):
    """Une plaque épaisse cousue ou sanglée sur une surface, qui en épouse la courbe. `motif(u, v)` ajoute du relief (−1 à 1)."""
    P, N = A.pose_sur(surf, at, x, l, h, n, max(8, int(n * l / h)), dehors=dehors)
    u, v = np.linspace(-1, 1, P.shape[1])[None], np.linspace(-1, 1, P.shape[0])[:, None]
    # Bords arrondis, à la même cote sur les quatre côtés.
    q = np.clip(np.minimum((1 - np.abs(u)) * l, (1 - np.abs(v)) * h) / 2 / (e * 0.8), 0, 1)
    H = e * np.sqrt(np.clip(1 - (1 - q) ** 2, 0, 1)) + bombe * (1 - u**2) * (1 - v**2)
    if motif is not None:
        H = H + motif(u, v) * q
    objs = [A.nappe(nom, P + N * H[..., None], mat, sens=1)]
    if fil is not None:
        t = cadre(P, marge)
        objs.append(A.points_de_couture(f"{nom}_fil", t(P + N * (H + 0.0002)[..., None]), t(N), fil, ferme=True))
    # Léger : le dessus, et un rang de côtés qui descend dans le vêtement.
    i, j = np.linspace(0, P.shape[0] - 1, bas[0]).astype(int), np.linspace(0, P.shape[1] - 1, bas[1]).astype(int)
    g = lambda k, m: np.concatenate([[k[0]], k, [k[-1]]]) if m else k
    ii, jj = g(i, 1), g(j, 1)
    bord = np.ones((len(ii), len(jj)), bool)
    bord[1:-1, 1:-1] = False
    B, NB = P[ii][:, jj].copy(), N[ii][:, jj].copy()
    Hb = np.where(bord, -0.002, np.maximum(H[ii][:, jj], e * 0.96))
    dehors_ = A.unit(B - P[P.shape[0] // 2, P.shape[1] // 2])
    B = B + NB * Hb[..., None]
    NB = np.where(bord[..., None], A.unit(NB * 0.4 + dehors_), NB)
    return objs, A.bas_nappe(B, NB)


def coque(nom, surfaces, centre, z0, z1, ouvre, e, mat, bombe=0.0, motif=None, jeu=0.004, loin=0.16, avant=(1, 0, 0), n=48, rangs=36, bas=(5, 5), fil=None):
    """Une coque rigide qui enveloppe le devant d'un membre à peu près vertical, sur ±`ouvre` radians : genouillère, plastron."""
    centre, av = np.asarray(centre, float), A.unit(np.asarray(avant, float))
    lat = np.cross((0, 0, 1.0), av)
    H, t = np.linspace(z0, z1, rangs), np.linspace(-ouvre, ouvre, n)
    D = np.cos(t)[:, None] * av + np.sin(t)[:, None] * lat
    r = np.array([[max([(h[0] - centre - (0, 0, z)) @ d for h in (s.rayon(centre + (0, 0, z) + d * loin, -d, loin) for s in surfaces) if h] or [0.05]) for d in D] for z in H])
    # Rigide : elle passe au-dessus des plis.
    for _ in range(14):
        g = np.pad(r, 1, mode="edge")
        r = np.maximum(r - 0.0004, (g[:-2, 1:-1] + g[2:, 1:-1] + g[1:-1, :-2] + g[1:-1, 2:]) / 4)
    u, v = t[None] / ouvre, np.linspace(-1, 1, rangs)[:, None]
    q = np.clip(np.minimum((1 - np.abs(u)) * n / 8, (1 - np.abs(v)) * rangs / 8), 0, 1)
    h = e * np.sqrt(1 - (1 - q) ** 2) + bombe * (1 - u**2) * (1 - v**2) + (motif(u, v) * q if motif else 0)
    base = centre + np.stack([0 * H, 0 * H, H], 1)[:, None]
    S = base + D[None] * (r + jeu + h)[..., None]
    pied = base + D[None] * (r - 0.003)[..., None]
    N = A.unit(np.cross(np.gradient(S, axis=1), np.gradient(S, axis=0)))
    N = N if (N * D[None]).sum() > 0 else -N
    G = np.concatenate([pied[:1], S, pied[-1:]])
    G = np.concatenate([np.concatenate([pied[:1, :1], pied[:, :1], pied[-1:, :1]]), G, np.concatenate([pied[:1, -1:], pied[:, -1:], pied[-1:, -1:]])], 1)
    objs = [A.nappe(nom, G, mat)]
    if fil is not None:
        c = cadre(S, 4)
        objs.append(A.points_de_couture(f"{nom}_fil", c(S + N * 0.0002), c(N), fil, ferme=True))
    i, j = np.linspace(2, rangs - 3, bas[0]).astype(int), np.linspace(2, n - 3, bas[1]).astype(int)
    B, NB = S[i][:, j], N[i][:, j]
    haut_ = np.array([0, 0, 1.0])
    tour = lambda k, w: (np.concatenate([pied[[0]][:, j], B, pied[[-1]][:, j]]) if w else np.concatenate([(NB[:1] - haut_ * 1.5), NB, (NB[-1:] + haut_ * 1.5)]))
    B, NB = tour(0, True), tour(0, False)
    ii = np.concatenate([[0], i, [rangs - 1]])
    B = np.concatenate([pied[ii][:, :1], B, pied[ii][:, -1:]], 1)
    NB = np.concatenate([NB[:, :1] - lat * 1.5, NB, NB[:, -1:] + lat * 1.5], 1)
    return objs, A.bas_nappe(B, A.unit(NB))


# --- Étapes -----------------------------------------------------------------------------------------------------------------


class Classe:
    """Ce que chaque fichier de classe fournit, et les étapes qui en découlent (voir perso.py)."""

    def __init__(self, nom, arme, morpho, patrons, matieres, habille, fait_arme, poils, vues=None, peau=None, clarte=1.0, bandes=()):
        self.nom, self.nom_arme, self.morpho, self.patrons, self.matieres, self.habille, self.fait_arme, self.poils = nom, arme, morpho, patrons, matieres, habille, fait_arme, poils
        self.peau, self.clarte, self.bandes = peau, clarte, bandes
        self.vues = VUES | (vues or {})

    def tissus(self, args, opt, sortie, dit):
        """Simule chaque vêtement et range : points, faces, poids, et le maillage léger d'origine."""
        c = Corps(self.morpho, 1.70)
        c.pose()
        n = c.groupe["body"].max() + 1
        fb = [c.f[i] for i in c.faces("body")]
        for piece in args or self.patrons:
            (v, f, w, f0, n0), poses, tenu, reglage = self.patrons[piece](c, int(opt.get("niveau", 2)))
            dit(piece, len(v), "points, tenus", int((tenu > 0).sum()))
            out = K.simule(([c.pose(reglage=p)[:n] for p in poses], fb), [c.pose(reglage=p, points=v, poids=w) for p in poses], f, tenu, reglage, dit)
            tri = np.array([(x[0], x[i], x[i + 1]) for x in f0 for i in range(1, len(x) - 1)], np.int32)
            np.savez(sortie / f"{self.nom}-{piece}.npz", v=out.astype(np.float32), f=np.array(f, np.int32), w=w.astype(np.float32), f0=tri, n0=n0)
            dit(piece, "rangé")

    def monte(self, sortie, dit):
        M = self.matieres()
        P = Perso(self.nom, self.morpho, sortie, M, dit)
        self.habille(P, M, dit)
        return P

    def arme(self, args, opt, sortie, dit):
        """L'aperçu de l'arme seule, tenue à plat."""
        from mathutils import Matrix

        a, _ = self.fait_arme(self.matieres())
        import armes_vraies

        inv = Matrix.Translation((0, 0, 1.0)) @ Matrix(armes_vraies.MAIN).inverted()
        for o in {o for p in a.pieces for o in p["hauts"]}:
            o.data.transform(inv)
        dit("léger :", {p["nom"]: len(p["bas"]["tri"]) for p in a.pieces}, sum(len(p["bas"]["tri"]) for p in a.pieces))
        apercu({"vue": "biais"} | opt | {"classe": self.nom, "nom": "arme"}, sortie, dit, {"cote": ((0.35, -1.0, 1.18), (0.24, 0, 1.05), 50, (1200, 520)), "biais": ((-0.65, -0.75, 1.55), (0.20, 0, 1.05), 50, (1000, 620)), "avant": ((0.95, -0.55, 1.35), (0.18, 0, 1.05), 50, (1000, 620))})

    def forme(self, args, opt, sortie, dit):
        P = self.monte(sortie, dit)
        n = 0
        for o in {o for p in P.pieces for o in p["hauts"]}:
            o.data.calc_loop_triangles()
            n += len(o.data.loop_triangles)
        for p in P.pieces:
            b = p["bas"]
            if b and (not np.isfinite(b["pos"]).all() or not np.isfinite(b["nor"]).all() or (np.linalg.norm(b["nor"], axis=1) < 0.5).any() or not np.isfinite(b["w"]).all() or (b["w"].sum(1) < 0.5).any()):
                dit("À REVOIR", p["nom"], "normales", int((np.linalg.norm(b["nor"], axis=1) < 0.5).sum()), "poids", int((~(b["w"].sum(1) >= 0.5)).sum()))
        L = {p["nom"]: len(p["bas"]["tri"]) for p in P.pieces if p["bas"]}
        dit("détail :", n, "triangles ; léger :", L, "total", sum(L.values()))
        apercu(opt | {"classe": self.nom}, sortie, dit, self.vues)

    def pieces(self, opt, sortie, dit):
        """Le personnage, ou son arme avec --arme."""
        if "arme" in opt:
            return self.nom_arme, self.fait_arme(self.matieres())[0].pieces, 1024
        return self.nom, self.monte(sortie, dit).pieces, 2048

    def cuire(self, args, opt, sortie, dit):
        import cuisson

        nom, p, cote = self.pieces(opt, sortie, dit)
        for passe in args:
            cuisson.masque(nom, p, sortie, dit) if passe == "masques" else cuisson.cuire(nom, p, passe, opt, sortie, dit, cote, "arme" not in opt)
            dit(passe, "rangé")

    def maquille(self, c, m):
        """Sourcils et cils peints sur la peau cuite."""
        for nom, teinte, force in (("sourcil", self.poils, 0.85), ("cil", 0x17100C, 0.9)):
            k = np.clip(m[nom].astype(np.float32) * 1.15, 0, 1)[..., None] * force
            c = c * (1 - k) + np.array(U.srgb(teinte)[:3], np.float32) * k
        return c

    def emballe(self, args, opt, sortie, dit):
        import cuisson
        from tripot.glb import Glb
        from tripot.squelette import VERS_REPOS

        dest = Path("/atelier/models/theheist")
        P = self.monte(sortie, dit)
        f, points = self.fait_arme(P.M)
        L, d = cuisson.legers(P.pieces)
        Lf, df = cuisson.legers(f.pieces, 1024, serre=False)
        dit("densité", round(d / 2), "points par mètre à 1024 ; arme", round(df / 2), "à 512")
        if "sans-images" not in opt:
            cuisson.images(self.nom, sortie, dest, dit, L, self.maquille, peau=self.peau, clarte=self.clarte, bandes=self.bandes)
            cuisson.images(self.nom_arme, sortie, dest, dit, Lf, tailles={"haut": 512, "moyen": 256, "bas": 256})
        g = Glb(f"{self.nom}_vrai")
        for p in L:
            # Une bande posée sur une autre s'en écarte un peu : à cette finesse, elles se traverseraient.
            p["bas"]["pos"] = p["bas"]["pos"] + p["bas"]["nor"] * p["avance"]
        dit("dessous retirés :", cuisson.sans_dessous(L, getattr(P, "dessous", {})))
        gros = {p["nom"] for p in L if len(p["bas"]["tri"]) > 1000}
        for suite, cran, but, but_arme, chair in (("_haut", "h", 11000, 2600, (2400, 680, 420, 1.0)), ("", "m", 4500, 900, (780, 190, 125, 0.35)), ("_bas", "b", 2100, 640, (330, 70, 50, 0.16))):
            # Le visage, les mains et les souliers ont leur part ; les grands vêtements, une fraction ; les petites pièces restent entières.
            parts = {}
            for p in L:
                n, t = p["nom"], len(p["bas"]["tri"])
                if cran not in p["crans"]:
                    parts[n] = 0
                elif n == "tete":
                    parts[n] = chair[0]
                elif n.startswith("main_") or n.startswith("soulier_"):
                    parts[n] = chair[1 if n[0] == "m" else 2]
                elif n in gros:
                    parts[n] = int(t * chair[3])
                elif n.startswith("oeil_"):
                    parts[n] = {"h": t, "m": 12, "b": 4}[cran]
                elif cran == "b" and t > 90 and "milieu" not in p["bas"]:
                    parts[n] = t // 2
                else:
                    parts[n] = t
            # Au-dessus du plafond, les vêtements cèdent d'abord, puis les pièces un peu riches.
            trop = sum(parts.values()) - {"h": 11900, "m": 4970, "b": 2560}[cran]
            for lot in (gros - {"tete"}, {n for n, t in parts.items() if t > 70} - gros):
                lot = {n for n in lot if parts[n] > 0 and not n.startswith(("main_", "soulier_"))}
                somme = sum(parts[n] for n in lot)
                if trop > 0 and somme:
                    k = max(0.6, 1 - trop / somme)
                    trop -= somme - sum(int(parts[n] * k) for n in lot)
                    parts |= {n: int(parts[n] * k) for n in lot}
            m = cuisson.modele(L, parts, but, bandes=cran == "b")
            g.maillage_image(self.nom + suite, m)
            a = cuisson.modele(Lf, {p["nom"]: 0 for p in Lf if cran not in p.get("crans", "hmb")}, but_arme)
            g.maillage_image(self.nom_arme + suite, a)
            dit(self.nom + suite, len(m["tri"]), "triangles,", self.nom_arme + suite, len(a["tri"]))
        o = cuisson.silhouette([(L, 0.07), (Lf, 0.09)], 760)
        g.maillage_image(f"{self.nom}_ombre", o)
        dit("ombre", len(o["tri"]), "triangles")
        inv = np.array(VERS_REPOS["main_d"].inverted())
        for nom, (p, vers) in points.items():
            q = (inv @ np.array([*p, 1.0]))[:3] - np.array(ZERO["main_d"])
            g.point(nom, "main_d", q, inv[:3, :3] @ np.array(vers))
        for nom, (os, p, vers) in getattr(P, "points", {}).items():
            inv = np.array(VERS_REPOS[os].inverted())
            g.point(nom, os, (inv @ np.array([*p, 1.0]))[:3] - np.array(ZERO[os]), inv[:3, :3] @ np.array(vers))
        b = g.octets()
        (dest / f"{self.nom}_vrai.glb").write_bytes(b)
        dit("GLB", len(b) // 1024, "Ko")
