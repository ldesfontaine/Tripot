"""
Boîte à outils des objets vedettes : un modèle détaillé, des matières dont l'usure se calcule sur la forme, et la cuisson de
l'un vers des modèles légers. Repère de l'atelier : mètres, z en haut.

  tour, plaque, tube, disperse   formes du modèle détaillé, avec des UV en mètres pour poser les matières à l'échelle
  Matiere                        petit langage de nœuds : photos, bruit, arêtes, creux, rayures
  cuire                          une passe (couleur, rm, relief, ombre) d'un groupe de pièces vers une image
"""

import math
from pathlib import Path

import bmesh
import bpy
import numpy as np

TAU = math.tau
ICI = Path(__file__).parent
PHOTOS = ICI / "photos"


# --- Formes ----------------------------------------------------------------------------------------------------


def profil(points, pas=0.004, finesse=6):
    """Ligne brisée [(r, z[, congé])] : congés arrondis, longs segments découpés. Rend un tableau (n, 2)."""
    p = [np.array(q[:2], float) for q in points]
    c = [q[2] if len(q) > 2 else 0.0 for q in points]
    out = []
    for i, q in enumerate(p):
        if c[i] <= 0 or i in (0, len(p) - 1):
            out.append(q)
            continue
        a, b = p[i - 1] - q, p[i + 1] - q
        la, lb = np.linalg.norm(a), np.linalg.norm(b)
        k = min(c[i], la * 0.49, lb * 0.49)
        u, v = q + a / la * k, q + b / lb * k
        out += [(1 - t) ** 2 * u + 2 * t * (1 - t) * q + t * t * v for t in np.linspace(0, 1, finesse + 1)]
    fin = [out[0]]
    for a, b in zip(out, out[1:]):
        n = max(1, int(np.linalg.norm(b - a) / pas))
        fin += [a + (b - a) * (i + 1) / n for i in range(n)]
    return np.array(fin)


def longueurs(p):
    return np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])


def maillage(nom, pos, faces, uv=None, mat=None, lisse=True, col=None):
    """`faces` : tableau (n, 4) ou liste de listes ; `uv` : par coin de face."""
    me = bpy.data.meshes.new(nom)
    f = np.asarray(faces) if not isinstance(faces, list) else None
    if f is not None:
        k = f.shape[1]
        me.vertices.add(len(pos))
        me.vertices.foreach_set("co", np.asarray(pos, np.float32).ravel())
        me.loops.add(f.size)
        me.loops.foreach_set("vertex_index", f.ravel().astype(np.int32))
        me.polygons.add(len(f))
        me.polygons.foreach_set("loop_start", np.arange(0, f.size, k, dtype=np.int32))
        me.update(calc_edges=True)
    else:
        me.from_pydata([tuple(map(float, v)) for v in pos], [], faces)
    if uv is not None:
        me.uv_layers.new(name="uv").data.foreach_set("uv", np.asarray(uv, np.float32).ravel())
    me.validate(clean_customdata=False)
    if lisse:
        me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), bool))
    if col is not None:
        a = me.attributes.new("detail", "FLOAT_COLOR", "CORNER")
        a.data.foreach_set("color", np.asarray(col, np.float32).ravel())
    o = bpy.data.objects.new(nom, me)
    bpy.context.scene.collection.objects.link(o)
    if mat:
        me.materials.append(mat)
    return o


def grille(n, m, ferme=True):
    """Quads d'une grille de n rangs et m colonnes (m + 1 si ouverte)."""
    i, j = np.meshgrid(np.arange(n - 1), np.arange(m), indexing="ij")
    w = m if ferme else m + 1
    a, b = i * w + j, i * w + (j + 1) % w if ferme else i * w + j + 1
    return np.stack([a, b, b + w, a + w], -1).reshape(-1, 4), i.ravel(), j.ravel()


def tour(nom, p, seg, mat, tours=None, taille=1.0, forme=None, a0=0.0, a1=TAU, sens=1):
    """Pièce tournée. UV en unités de matière : v le long du profil, u autour, avec un nombre entier de motifs (`tours`).
    `forme(r, z, a, s)` déplace les points : cannelures, capitonnage. `sens` : 1 si le profil monte côté dehors."""
    p = np.asarray(p, float)
    ferme = abs(a1 - a0 - TAU) < 1e-6
    s = longueurs(p)
    a = np.linspace(a0, a1, seg + 1)[: seg if ferme else seg + 1]
    r, z = np.repeat(p[:, 0:1], len(a), 1), np.repeat(p[:, 1:2], len(a), 1)
    aa, ss = np.broadcast_to(a, r.shape), np.broadcast_to(s[:, None], r.shape)
    if forme:
        r, z = forme(r, z, aa, ss)
    pos = np.stack([r * np.cos(aa), r * np.sin(aa), z], -1).reshape(-1, 3)
    f, i, j = grille(len(p), seg, ferme)
    if sens < 0:
        f = f[:, ::-1]
    n = tours or max(1, round(p[:, 0].mean() * (a1 - a0) / taille))
    U = lambda jj: (a0 + (a1 - a0) * jj / seg) / TAU * n * (TAU / (a1 - a0) if not ferme else 1)
    q = np.stack([np.stack([U(j), s[i] / taille], -1), np.stack([U(j + 1), s[i] / taille], -1), np.stack([U(j + 1), s[i + 1] / taille], -1), np.stack([U(j), s[i + 1] / taille], -1)], 1)
    if sens < 0:
        q = q[:, ::-1]
    return maillage(nom, pos, f, q, mat)


def tube(nom, pts, rayon, seg, mat, taille=0.1, ferme=False):
    """Tube le long de points déjà fins. `rayon` : nombre ou fonction de 0..1."""
    c = np.asarray(pts, float)
    n = len(c)
    d = np.roll(c, -1, 0) - np.roll(c, 1, 0) if ferme else np.gradient(c, axis=0)
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    u = np.cross(d[0], [0, 0, 1.0] if abs(d[0][2]) < 0.9 else [1.0, 0, 0])
    u /= np.linalg.norm(u)
    s = longueurs(c)
    rangs = []
    for i in range(n):
        u = u - d[i] * u.dot(d[i])
        u /= np.linalg.norm(u)
        w = np.cross(d[i], u)
        r = rayon(i / max(1, n - 1)) if callable(rayon) else rayon
        t = np.linspace(0, TAU, seg, endpoint=False)
        rangs.append(c[i] + r * (np.cos(t)[:, None] * u + np.sin(t)[:, None] * w))
    if ferme:
        rangs.append(rangs[0])
    pos = np.concatenate(rangs)
    f, i, j = grille(len(rangs), seg)
    ss = np.concatenate([s, [s[-1] + np.linalg.norm(c[0] - c[-1])]])
    rm = rayon if not callable(rayon) else rayon(0.5)
    k = TAU * rm / seg / taille
    q = np.stack([np.stack([ss[i] / taille, j * k], -1), np.stack([ss[i] / taille, (j + 1) * k], -1), np.stack([ss[i + 1] / taille, (j + 1) * k], -1), np.stack([ss[i + 1] / taille, j * k], -1)], 1)
    o = maillage(nom, pos, f, q, mat)
    if not ferme:
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.to_mesh(o.data)
        bm.free()
    return o


def lit(o):
    """Sommets, triangles d'un objet."""
    me = o.data
    me.calc_loop_triangles()
    v = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("co", v)
    t = np.empty(len(me.loop_triangles) * 3, np.int32)
    me.loop_triangles.foreach_get("vertices", t)
    return v.reshape(-1, 3), t.reshape(-1, 3)


def disperse(nom, modele, poses, mat=None):
    """Copies d'un petit maillage, fondues en une : poses (n, 4, 4). Coutures, clous."""
    v, t = lit(modele)
    h = np.concatenate([v, np.ones((len(v), 1))], 1)
    P = np.asarray(poses, float)
    pos = np.einsum("nij,vj->nvi", P[:, :3], h).reshape(-1, 3)
    f = (t[None] + (np.arange(len(P)) * len(v))[:, None, None]).reshape(-1, 3)
    uv = pos[f.ravel()][:, :2] / 0.1
    o = maillage(nom, pos, f, uv, mat or (modele.data.materials[0] if modele.data.materials else None))
    bpy.data.objects.remove(modele)
    return o


def repere(at, x, z):
    """Matrice d'un repère : x vers `x`, z vers `z`."""
    x, z = np.asarray(x, float), np.asarray(z, float)
    z = z / np.linalg.norm(z)
    x = x - z * x.dot(z)
    x /= np.linalg.norm(x)
    m = np.eye(4)
    m[:3, 0], m[:3, 1], m[:3, 2], m[:3, 3] = x, np.cross(z, x), z, at
    return m


_police = {}


def lettres(texte, taille, police="chiffres.ttf"):
    """Contours pleins d'un texte : points (n, 2) centrés, triangles. Hauteur de chiffre = `taille`."""
    if police not in _police:
        _police[police] = bpy.data.fonts.load(str(PHOTOS / police))
    c = bpy.data.curves.new("t", "FONT")
    c.body, c.font, c.size, c.align_x, c.align_y = texte, _police[police], 1.0, "CENTER", "CENTER"
    c.resolution_u = 6
    o = bpy.data.objects.new("t", c)
    bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.update()
    me = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    me.calc_loop_triangles()
    v = np.array([q.co[:2] for q in me.vertices])
    t = np.array([q.vertices[:] for q in me.loop_triangles])
    bpy.data.objects.remove(o)
    v -= (v.min(0) + v.max(0)) / 2
    return v * taille / np.ptp(v[:, 1]), t


def couronne(nom, formes, mat, dessus):
    """Encre posée sur une surface de révolution. `formes` : [(points 2D, triangles, rayon, angle, haut)] ; x tourne, y suit
    le rayon, vers le centre si `haut` vaut -1. `dessus(r)` : hauteur de la surface. Les grandes formes sont redécoupées."""
    pos, tri, k = [], [], 0
    for v, t, r0, a0, haut in formes:
        v = np.asarray(v, float)
        r = r0 + haut * v[:, 1]
        a = a0 - haut * v[:, 0] / r0
        pos.append(np.stack([r * np.cos(a), r * np.sin(a), dessus(r)], -1))
        tri.append(np.asarray(t) + k)
        k += len(v)
    pos, tri = np.concatenate(pos), np.concatenate(tri)
    # Toujours vers le haut.
    n = np.cross(pos[tri[:, 1]] - pos[tri[:, 0]], pos[tri[:, 2]] - pos[tri[:, 0]])[:, 2]
    tri[n < 0] = tri[n < 0][:, ::-1]
    return maillage(nom, pos, tri, pos[tri.ravel()][:, :2], mat, lisse=False)


def pave(x0, x1, y0, y1, n=1, m=1):
    """Rectangle 2D découpé, pour `couronne`."""
    x, y = np.meshgrid(np.linspace(x0, x1, n + 1), np.linspace(y0, y1, m + 1))
    q, _, _ = grille(m + 1, n, ferme=False)
    return np.stack([x.ravel(), y.ravel()], -1), np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])


def disque(rx, ry, n=48):
    a = np.linspace(0, TAU, n, endpoint=False)
    v = np.concatenate([[[0, 0]], np.stack([rx * np.cos(a), ry * np.sin(a)], -1)])
    return v, np.array([[0, i + 1, (i + 1) % n + 1] for i in range(n)])


# --- Matières ----------------------------------------------------------------------------------------------------


def srgb(c):
    v = np.array([(c >> 16) & 255, (c >> 8) & 255, c & 255]) / 255
    return tuple(np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)) + (1.0,)


class Matiere:
    """Une matière et ses trois sorties : l'aperçu, la couleur seule, et (rugosité, métal) seuls."""

    def __init__(self, nom):
        self.mat = bpy.data.materials.new(nom)
        self.mat.use_nodes = True
        self.t = self.mat.node_tree
        self.t.nodes.clear()
        self.vers = self.t.nodes.new("ShaderNodeOutputMaterial")

    def n(self, type_, entrees=None, sortie=0, **props):
        n = self.t.nodes.new("ShaderNode" + type_)
        for k, v in props.items():
            setattr(n, k, v)
        for k, v in (entrees or {}).items():
            e = n.inputs[k]
            if hasattr(v, "is_output"):
                self.t.links.new(v, e)
            else:
                e.default_value = v
        return n.outputs[sortie]

    def m(self, op, a, b=0.0, c=0.0, borne=False):
        return self.n("Math", {0: a, 1: b, 2: c}, operation=op, use_clamp=borne)

    def fois(self, *v):
        out = v[0]
        for x in v[1:]:
            out = self.m("MULTIPLY", out, x)
        return out

    def plus(self, a, b):
        return self.m("ADD", a, b)

    def inv(self, a):
        return self.m("SUBTRACT", 1.0, a)

    def seuil(self, x, a, b, c=0.0, d=1.0):
        """De c à d quand x va de a à b, en douceur."""
        return self.n("MapRange", {0: x, 1: a, 2: b, 3: c, 4: d}, interpolation_type="SMOOTHSTEP", clamp=True)

    def mele(self, k, a, b, mode="MIX"):
        """Couleurs."""
        f = lambda v: srgb(v) if isinstance(v, int) else v
        return self.n("Mix", {0: k, 6: f(a), 7: f(b)}, sortie=2, data_type="RGBA", blend_type=mode, clamp_factor=True)

    def lerp(self, k, a, b):
        return self.n("Mix", {0: k, 2: a, 3: b}, sortie=0, data_type="FLOAT", clamp_factor=True)

    def lieu(self):
        return self.n("NewGeometry")

    def uv(self):
        return self.n("UVMap", uv_map="uv")

    def place(self, v, ech=(1, 1, 1), rot=0.0, vers=(0, 0, 0)):
        return self.n("Mapping", {"Vector": v, "Location": vers, "Rotation": (0, 0, rot), "Scale": ech})

    def bruit(self, v, ech, detail=4.0, rude=0.55, w=None):
        return self.n("TexNoise", {"Vector": v, "Scale": ech, "Detail": detail, "Roughness": rude})

    def photo(self, nom, v, couleur=True):
        img = bpy.data.images.get(nom) or bpy.data.images.load(str(PHOTOS / nom))
        img.colorspace_settings.name = "sRGB" if couleur else "Non-Color"
        return self.n("TexImage", {"Vector": v}, image=img)

    def peinte(self, img, v):
        return self.n("TexImage", {"Vector": v}, image=img)

    def gris(self, c):
        return self.n("RGBToBW", {0: c})

    def creux(self, d, n=8, local=False):
        """0 à découvert, 1 au fond d'un creux de taille d."""
        return self.inv(self.n("AmbientOcclusion", {"Distance": d}, sortie=1, samples=n, only_local=local))

    def arete(self, r, n=4):
        """1 sur les arêtes vives de rayon r, seulement en bosse."""
        lisse = self.n("Bevel", {"Radius": r}, samples=n)
        k = self.n("VectorMath", {0: lisse, 1: self.n("NewGeometry", sortie=1)}, sortie=1, operation="DOT_PRODUCT")
        return self.fois(self.seuil(k, 0.985, 0.80, 0.0, 1.0), self.seuil(self.creux(r * 2.5, 6), 0.55, 0.25))

    def bosses(self, hauteur, force, d=0.001, normale=None):
        e = {"Strength": force, "Distance": d, "Height": hauteur}
        if normale is not None:
            e["Normal"] = normale
        return self.n("Bump", e)

    def grain(self, nom, v, force):
        return self.n("NormalMap", {"Strength": force, "Color": self.photo(nom, v, couleur=False)}, uv_map="uv")

    def fin(self, couleur, rugosite, metal=0.0, normale=None, vernis=0.0):
        couleur = srgb(couleur) if isinstance(couleur, int) else couleur
        p = self.t.nodes.new("ShaderNodeBsdfPrincipled")
        for k, v in (("Base Color", couleur), ("Roughness", rugosite), ("Metallic", metal), ("Normal", normale), ("Coat Weight", vernis)):
            if v is None:
                continue
            if hasattr(v, "is_output"):
                self.t.links.new(v, p.inputs[k])
            else:
                p.inputs[k].default_value = v
        rm = self.n("CombineColor", {0: 1.0, 1: rugosite, 2: metal})
        self.sorties = {"apercu": p.outputs[0], "relief": p.outputs[0], "ombre": self.n("BsdfDiffuse"), "couleur": self.n("Emission", {0: couleur}), "rm": self.n("Emission", {0: rm})}
        self.passe("apercu")
        # Une passe se lit par émission : sans cela, Cycles traite chaque triangle comme une lampe et n'en finit pas.
        self.mat.cycles.emission_sampling = "NONE"
        TOUTES.append(self)
        return self.mat

    def passe(self, nom):
        self.t.links.new(self.sorties[nom], self.vers.inputs[0])


TOUTES = []


def rayures(nom, n=900, cote=1024, longueur=(0.04, 0.35), graine=3):
    """Image de fines rayures, raccordable : arcs presque droits, forces inégales."""
    if nom in bpy.data.images:
        return bpy.data.images[nom]
    g = np.random.default_rng(graine)
    a = np.zeros((cote, cote), np.float32)
    for _ in range(n):
        l = g.uniform(*longueur) * cote
        k = int(l * 1.5) + 2
        t = np.linspace(-0.5, 0.5, k)
        ang, courbe, f = g.uniform(0, TAU), g.normal(0, 0.25), g.uniform(0.15, 1.0) ** 2
        x = g.uniform(0, cote) + l * (t * math.cos(ang) - courbe * t * t * math.sin(ang))
        y = g.uniform(0, cote) + l * (t * math.sin(ang) + courbe * t * t * math.cos(ang))
        w = f * np.sin((t + 0.5) * math.pi) ** 0.6
        i, j = x.astype(int) % cote, y.astype(int) % cote
        np.maximum.at(a, (j, i), w)
    img = bpy.data.images.new(nom, cote, cote, float_buffer=True, is_data=True)
    img.pixels.foreach_set(np.stack([a, a, a, np.ones_like(a)], -1).ravel())
    img.pack()
    return img


# --- Cuisson -------------------------------------------------------------------------------------------------------


def regle(essais, coeurs=0):
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.device = "CPU"
    s.cycles.samples = essais
    s.cycles.use_adaptive_sampling = False
    s.cycles.use_denoising = False
    s.cycles.max_bounces = 2
    s.cycles.use_light_tree = False
    if coeurs:
        s.render.threads_mode, s.render.threads = "FIXED", coeurs


def cuire(passe, paires, cote, essais, gonfle=0.012, vide=True):
    """`paires` : [(pièce légère, [pièces détaillées], gonflement ou None)]. Rend un tableau (cote, cote, 4) linéaire."""
    regle(essais)
    for m in TOUTES:
        m.passe(passe)
    img = bpy.data.images.new("cuisson", cote, cote, alpha=True, float_buffer=True, is_data=True)
    img.generated_color = (0, 0, 0, 0)
    bpy.context.scene.world = bpy.context.scene.world or bpy.data.worlds.new("monde")
    if passe == "ombre":
        bpy.context.scene.world.light_settings.distance = 0.35
    legers = {p[0] for p in paires}
    for o in bpy.data.objects:
        if o.get("leger"):
            o.hide_render = o not in legers
    if passe != "ombre" and vide:
        # Seule l'ombre regarde le reste de l'objet : une scène plus petite va plus vite et tient en mémoire.
        utiles = {h for p in paires for h in p[1]} | legers
        for o in [o for o in bpy.data.objects if o not in utiles]:
            bpy.data.objects.remove(o)
        for me in [me for me in bpy.data.meshes if not me.users]:
            bpy.data.meshes.remove(me)
    vu = np.zeros((cote, cote), bool)
    total = np.zeros((cote, cote, 4), np.float32)
    for bas, hauts, g in paires:
        mat = bpy.data.materials.new("cible")
        mat.use_nodes = True
        t = mat.node_tree.nodes.new("ShaderNodeTexImage")
        t.image = img
        mat.node_tree.nodes.active = t
        bas.data.materials.clear()
        bas.data.materials.append(mat)
        for o in bpy.data.objects:
            if o.get("leger"):
                o.hide_render = o is not bas
        # Le relief ne regarde que ses propres pièces : une scène plus petite va bien plus vite.
        for o in bpy.data.objects:
            if passe == "relief" and not o.get("leger") and o.type == "MESH":
                o.hide_render = o not in hauts
        img.pixels.foreach_set(np.zeros(cote * cote * 4, np.float32))
        bpy.ops.object.select_all(action="DESELECT")
        for h in hauts:
            h.select_set(True)
        bas.select_set(True)
        bpy.context.view_layer.objects.active = bas
        genre = {"couleur": "EMIT", "rm": "EMIT", "relief": "NORMAL", "ombre": "AO"}[passe]
        k = g or gonfle
        bpy.ops.object.bake(type=genre, use_selected_to_active=True, cage_extrusion=k, max_ray_distance=k * 2.2, margin=0, use_clear=False, normal_space="TANGENT")
        a = np.empty(cote * cote * 4, np.float32)
        img.pixels.foreach_get(a)
        a = a.reshape(cote, cote, 4)
        plein = a[..., 3] > 0
        neuf = plein & ~vu
        total[neuf] = a[neuf]
        vu |= plein
    bpy.data.images.remove(img)
    return total, vu


def deborde(a, vu, n=12):
    """Étale les bords de chaque îlot, pour que les tailles réduites ne bavent pas."""
    a, vu = a.copy(), vu.copy()
    for _ in range(n):
        s, k = np.zeros_like(a), np.zeros(vu.shape, np.float32)
        for d, x in ((1, 0), (-1, 0), (1, 1), (-1, 1)):
            q = np.roll(vu, d, x)
            s += np.roll(a, d, x) * q[..., None]
            k += q
        neuf = ~vu & (k > 0)
        a[neuf] = s[neuf] / k[neuf][:, None]
        vu |= neuf
    return a


# --- Modèles légers ----------------------------------------------------------------------------------------------------
# Une pièce légère : pos, nor, uv, det (part de fibre, cuir et vernis du grain fin) par sommet, et des triangles.


def piece(pos, nor, uv, tri, det=(0, 0, 0)):
    pos, nor, uv = (np.asarray(x, float).reshape(-1, n) for x, n in ((pos, 3), (nor, 3), (uv, 2)))
    nor = nor / np.maximum(np.linalg.norm(nor, axis=1, keepdims=True), 1e-9)
    return {"pos": pos, "nor": nor, "uv": uv, "tri": np.asarray(tri, int).reshape(-1, 3), "det": np.tile(np.array(det, float), (len(pos), 1))}


def reunit(*ps):
    ps = [q for p in ps for q in (p if isinstance(p, (list, tuple)) else [p])]
    k = np.cumsum([0] + [len(p["pos"]) for p in ps])
    return {c: np.concatenate([p[c] for p in ps]) for c in ("pos", "nor", "uv", "det")} | {"tri": np.concatenate([p["tri"] + d for p, d in zip(ps, k)])}


def bouge(p, m):
    m = np.asarray(m, float)
    return p | {"pos": p["pos"] @ m[:3, :3].T + m[:3, 3], "nor": p["nor"] @ m[:3, :3].T}


def tourne(a, at=(0, 0, 0)):
    m = np.eye(4)
    m[:2, :2] = [[math.cos(a), -math.sin(a)], [math.sin(a), math.cos(a)]]
    m[:3, 3] = at
    return m


def tour_bas(p, seg, uv, a0=0.0, a1=TAU, det=(0, 0, 0), forme=None, ref=None):
    """Pièce tournée légère. `uv(a, s, S)` : place dans l'image, selon l'angle, la distance le long du profil et sa longueur.
    `ref` : le profil détaillé, qui donne ces distances ; tous les crans tombent alors au même endroit de l'image."""
    p = np.asarray(p, float)
    s = longueurs(p)
    S = s[-1]
    if ref is not None:
        t = longueurs(ref)
        S = t[-1]
        s = np.maximum.accumulate([t[np.argmin(np.hypot(*(ref - q).T))] for q in p])
    a = np.linspace(a0, a1, seg + 1)
    d = np.diff(p, axis=0)
    n = np.stack([d[:, 1], -d[:, 0]], -1)
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    np_ = np.concatenate([n[:1], n[:-1] + n[1:], n[-1:]])
    aa, ss = np.meshgrid(a, s)
    r, z = np.repeat(p[:, :1], len(a), 1), np.repeat(p[:, 1:], len(a), 1)
    if forme:
        r, z = forme(r, z, aa, ss)
    pos = np.stack([r * np.cos(aa), r * np.sin(aa), z], -1)
    nor = np.stack([np_[:, :1] * np.cos(aa), np_[:, :1] * np.sin(aa), np.repeat(np_[:, 1:], len(a), 1)], -1)
    f, _, _ = grille(len(p), seg, ferme=False)
    return piece(pos, nor, np.stack(np.broadcast_arrays(*uv(aa, ss, S)), -1), np.concatenate([f[:, [0, 1, 2]], f[:, [0, 2, 3]]]), det)


def polaire(k, rho0, centre=(0.5, 0.5)):
    """Développé en rosace : la fin du profil (vers l'axe) est à la distance rho0 du centre."""
    return lambda a, s, S: (centre[0] + k * (rho0 + S - s) * np.cos(a), centre[1] + k * (rho0 + S - s) * np.sin(a))


def bande(x0, y0, l, h, a0=0.0, a1=TAU):
    """Développé en bande : l'angle en travers, le profil en hauteur."""
    return lambda a, s, S: (x0 + l * (a - a0) / (a1 - a0), y0 + h * s / S)


def tube_bas(pts, rayon, seg, uv, det=(0, 0, 0)):
    """`uv(t, u)` : t le long (0..1), u autour (0..1)."""
    c = np.asarray(pts, float)
    d = np.gradient(c, axis=0)
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    v = np.cross(d[0], [0, 0, 1.0] if abs(d[0][2]) < 0.9 else [1.0, 0, 0])
    s = longueurs(c) / longueurs(c)[-1]
    pos, nor, q = [], [], []
    for i in range(len(c)):
        v = v - d[i] * v.dot(d[i])
        v /= np.linalg.norm(v)
        w = np.cross(d[i], v)
        t = np.linspace(0, 1, seg + 1)
        n = np.cos(TAU * t)[:, None] * v + np.sin(TAU * t)[:, None] * w
        pos.append(c[i] + n * (rayon(s[i]) if callable(rayon) else rayon))
        nor.append(n)
        q.append(np.stack(np.broadcast_arrays(*uv(s[i], t)), -1))
    f, _, _ = grille(len(c), seg, ferme=False)
    return piece(np.concatenate(pos), np.concatenate(nor), np.concatenate(q), np.concatenate([f[:, [0, 1, 2]], f[:, [0, 2, 3]]]), det)


def objet(nom, p):
    """Pièce légère dans Blender, avec ses normales exactes, prête à recevoir la cuisson."""
    me = bpy.data.meshes.new(nom)
    me.from_pydata(p["pos"].tolist(), [], p["tri"].tolist())
    v = np.empty(len(me.loops), np.int32)
    me.loops.foreach_get("vertex_index", v)
    me.uv_layers.new(name="uv").data.foreach_set("uv", p["uv"][v].astype(np.float32).ravel())
    me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), bool))
    me.normals_split_custom_set_from_vertices(p["nor"].tolist())
    o = bpy.data.objects.new(nom, me)
    bpy.context.scene.collection.objects.link(o)
    o["leger"] = True
    o.hide_render = True
    return o
