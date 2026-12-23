"""
Vêtements : une surface tirée du corps, agrandie, puis simulée sur le corps qui passe d'une pose large à sa pose de
repos. Les plis viennent de là. Le résultat est rangé, l'étape est longue.
"""

import math

import bpy
import numpy as np
from mathutils import Quaternion

X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)
R = math.radians


def objet(nom, v, f, collection=None):
    m = bpy.data.meshes.new(nom)
    m.from_pydata(np.asarray(v).tolist(), [], [list(map(int, x)) for x in f])
    m.shade_smooth()
    o = bpy.data.objects.new(nom, m)
    bpy.context.scene.collection.objects.link(o)
    return o


def extrait(v, f, garde):
    """Ne garde que les faces voulues, et leurs points : (points, faces, anciens numéros)."""
    f = [x for x, k in zip(f, garde) if k]
    n = np.unique(np.concatenate([np.asarray(x) for x in f]))
    r = np.full(len(v), -1)
    r[n] = np.arange(len(n))
    return v[n], [[int(r[i]) for i in x] for x in f], n


def divise(v, f, attrs, niveau):
    """Catmull-Clark, avec des valeurs portées par les points : (points, faces, valeurs)."""
    o = objet("divise", v, f)
    noms = []
    for k in range(attrs.shape[1]):
        a = o.data.attributes.new(f"a{k}", "FLOAT", "POINT")
        a.data.foreach_set("value", attrs[:, k].astype(np.float32))
        noms.append(a.name)
    m = o.modifiers.new("s", "SUBSURF")
    m.levels = niveau
    m.boundary_smooth = "ALL"
    d = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
    p, q = points(d), [list(x.vertices) for x in d.polygons]
    out = np.stack([np.fromiter((x.value for x in d.attributes[n].data), float) for n in noms], 1) if noms else np.zeros((len(p), 0))
    bpy.data.objects.remove(o)
    return p, q, out


def points(m):
    a = np.empty(len(m.vertices) * 3, np.float32)
    m.vertices.foreach_get("co", a)
    return a.reshape(-1, 3).astype(float)


def normales(v, f):
    n = np.zeros_like(v)
    for k in {len(x) for x in f}:
        q = np.array([x for x in f if len(x) == k])
        a = np.cross(v[q[:, 2]] - v[q[:, 0]], v[q[:, 3]] - v[q[:, 1]]) if k > 3 else np.cross(v[q[:, 1]] - v[q[:, 0]], v[q[:, 2]] - v[q[:, 0]])
        for c in range(k):
            np.add.at(n, q[:, c], a)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


def anime(o, poses, images):
    """Passe d'une pose à l'autre par des clés de forme absolues."""
    o.shape_key_add(name="base")
    for k, p in enumerate(poses[1:], 1):
        s = o.shape_key_add(name=str(k))
        s.data.foreach_set("co", np.asarray(p, np.float32).ravel())
    cles = o.data.shape_keys
    cles.use_relative = False
    for k, b in enumerate(cles.key_blocks):
        b.interpolation = "KEY_LINEAR"
    t = [b.frame for b in cles.key_blocks]
    for k, x in enumerate(t):
        cles.eval_time = x
        cles.keyframe_insert("eval_time", frame=1 + images * k / (len(t) - 1))


def simule(corps, tissu, faces, tenu, r, dit):
    """`corps` : [(points par pose), faces] ; `tissu` : points par pose ; `tenu` : poids d'attache, 0 à 1. Rend les points."""
    s = bpy.context.scene
    images, repos = r.get("images", 34), r.get("repos", 16)
    s.frame_start, s.frame_end = 1, 1 + images + repos
    c = objet("corps", corps[0][0], corps[1])
    anime(c, corps[0], images)
    col = c.modifiers.new("collision", "COLLISION")
    c.collision.thickness_outer = r.get("ecart", 0.003)
    c.collision.thickness_inner = 0.02
    c.collision.cloth_friction = r.get("frotte", 12)
    o = objet("tissu", tissu[0], faces)
    anime(o, tissu, images)
    g = o.vertex_groups.new(name="tenu")
    for i in np.nonzero(tenu > 0.001)[0]:
        g.add([int(i)], float(tenu[i]), "REPLACE")
    m = o.modifiers.new("drap", "CLOTH")
    d = m.settings
    d.quality = r.get("qualite", 6)
    d.mass = r.get("masse", 0.3)
    d.tension_stiffness = d.compression_stiffness = r.get("raide", 20)
    d.shear_stiffness = r.get("cisaille", 8)
    d.bending_stiffness = r.get("plie", 0.8)
    d.tension_damping = d.compression_damping = 8
    d.shear_damping = 5
    d.bending_damping = 0.6
    d.air_damping = 1.5
    d.shrink_min = d.shrink_max = -r.get("ample", 0.05)
    if r.get("ample_carte") is not None:
        h = o.vertex_groups.new(name="ample")
        for i in np.nonzero(r["ample_carte"] > 0.001)[0]:
            h.add([int(i)], float(r["ample_carte"][i]), "REPLACE")
        d.vertex_group_shrink = "ample"
        d.shrink_min, d.shrink_max = 0.0, -r.get("ample", 0.05)
    d.vertex_group_mass = "tenu"
    d.pin_stiffness = r.get("attache", 4)
    k = m.collision_settings
    k.collision_quality = r.get("chocs", 3)
    k.distance_min = r.get("ecart", 0.003)
    k.use_self_collision = r.get("soi", False)
    k.self_distance_min = 0.003
    m.point_cache.frame_start, m.point_cache.frame_end = 1, s.frame_end
    for i in range(1, s.frame_end + 1):
        s.frame_set(i)
        if i % 10 == 0:
            dit("image", i, "/", s.frame_end)
    e = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
    out = points(e)
    bpy.data.objects.remove(o)
    bpy.data.objects.remove(c)
    return out


def leve(bras, coude, jambe=0, avant=0):
    """Rotations locales d'une pose large : bras écartés de `bras`°, coudes pliés de `coude`°, jambes de `jambe`°."""
    out = {}
    for c, s in (("g", 1), ("d", -1)):
        out[f"bras_{c}"] = Quaternion(Y, -R(avant)) @ Quaternion(X, s * R(bras))
        out[f"avantbras_{c}"] = Quaternion(Y, -R(coude))
        out[f"cuisse_{c}"] = Quaternion(Y, -R(jambe)) @ Quaternion(X, s * R(5 + jambe * 0.4))
        out[f"tibia_{c}"] = Quaternion(Y, R(jambe * 1.4))
    return out


def coupe(v, f, attrs, plans):
    """Coupe net une surface par des plans (point, normale) : ce qui est du côté de la normale s'en va. Les valeurs suivent."""
    import bmesh

    o = objet("coupe", v, f)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bpy.data.objects.remove(o)
    L = [bm.verts.layers.float.new(f"a{k}") for k in range(attrs.shape[1])]
    bm.verts.ensure_lookup_table()
    for i, x in enumerate(bm.verts):
        for k, l in enumerate(L):
            x[l] = attrs[i, k]
    for at, n, zone in plans:
        g = [e for e in list(bm.faces) if zone is None or all(zone(np.array(x.co)) for x in e.verts)]
        g += list({e for q in g for e in q.edges}) + list({e for q in g for e in q.verts})
        bmesh.ops.bisect_plane(bm, geom=g, plane_co=at, plane_no=n, clear_outer=True, dist=1e-5)
    # Pas de miettes au bord : les points trop proches se rejoignent.
    bmesh.ops.dissolve_degenerate(bm, dist=0.002, edges=list(bm.edges))
    bm.verts.index_update()
    p = np.array([x.co[:] for x in bm.verts])
    a = np.array([[x[l] for l in L] for x in bm.verts])
    q = [[x.index for x in e.verts] for e in bm.faces]
    bm.free()
    return p, q, a


def lisse(v, f, n, k=0.5):
    """Moyenne avec les voisins, n fois : la forme sans ses plis."""
    a = np.concatenate([np.stack([np.asarray(x), np.roll(x, -1)], 1) for x in f])
    a = np.concatenate([a, a[:, ::-1]])
    d = np.bincount(a[:, 0], minlength=len(v))[:, None]
    for _ in range(n):
        s = np.stack([np.bincount(a[:, 0], v[a[:, 1], c], len(v)) for c in range(3)], 1)
        v = v * (1 - k) + k * s / np.maximum(d, 1)
    return v
