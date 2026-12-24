"""
Aperçu de la salle dans Blender, sans passer par le jeu : mêmes places que scripts/theheist/salle.ts, mêmes feuilles. Sert à juger les formes ; la lumière du jeu, elle, est autre.
    blender --background --python vue.py -- <sortie.jpg> <vue,vue…> [--torche] [--jour] [--large=960] [--tirs=24]
"""
import json
import math
import sys
import time
from pathlib import Path

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
import kit  # noqa: E402
from matieres import MARGE, oiio  # noqa: E402
from outils import FEUILLES  # noqa: E402

opt = sys.argv[sys.argv.index("--") + 1:]
large = int(next((o[8:] for o in opt if o.startswith("--large=")), 800))
VUES = dict(ouest=(2.2, 9.4, 0, 62, -0.06), rangees=(5.4, 14.2, 0, 62, -0.22), bar=(37.4, 11.4, 0, 48, -0.05), salon=(39.6, 15.4, 0, 122, -0.14), couloir=(13.4, 29.4, 0, 6, 0), coffre=(23, 32.2, 0, 62, -0.04), hall=(20.0, 3.6, 0, 8, -0.06), portes=(23.0, 6.6, 0, -90, 0.0), reception=(16.2, 6.4, 0, -92, -0.10), vestiaire=(29.8, 6.2, 0, -88, -0.08), massif=(20.9, 5.0, 0, -18, -0.30), aile=(8.5, 4.2, 0, 4, 0.02), roulette=(14.3, 12.5, 0, 28, -0.16), scene=(20.4, 13.2, 0, 50, 0.02), est=(32.8, 11.6, 0, 122, -0.04), entree=(21.3, 8.6, 0, 60, -0.02), mur=(13, 21.8, 0, 118, -0.05), cartes=(23.4, 26.1, 0, -100, -0.22), machines=(30.2, 18.4, 0, -40, -0.05), balcon=(11.2, 15.4, 3.6, 8, -0.22),
            plafond=(19, 13, 0, 45, 0.75), lustre=(20.5, 13.0, 1.6, 40, 0.42), table=(22.9, 8.75, 0.15, 88, -0.62), ilot=(16.6, 16.6, 0, 165, -0.12), bac=(17.2, 9.9, 0, 95, -0.25), escalier=(19.5, 24.9, 0, 150, 0.05), colonne=(16.8, 21.4, 0, 135, 0.35), horloge=(20.4, 15.2, 0, 47, 0.42), tenture=(18, 14, 1.0, 180, 0.32), porte=(15.6, 12.4, 0, 180, 0.0), sol=(24.9, 12.2, 0, 160, -0.6))


def octets(f):
    b = oiio.ImageBuf(str(f))
    return np.flipud(np.asarray(b.get_pixels(oiio.FLOAT)))[..., :3]


def image(nom, a, couleur):
    h, w = a.shape[:2]
    im = bpy.data.images.new(nom, w, h, float_buffer=not couleur)
    im.colorspace_settings.name = "sRGB" if couleur else "Non-Color"
    v = np.ones((h, w, 4), np.float32)
    v[..., :3] = a
    im.pixels.foreach_set(v.ravel())
    return im


def matiere(f, d=Path("/atelier/images")):
    n = 1024
    c = octets(d / f"{f}-{n}.webp")
    g = octets(d / f"{f}-g-{n}.webp")[..., 0]
    m = g.shape[0] // 2
    t = lambda y, x: g[y + MARGE:y + m - MARGE, x + MARGE:x + m - MARGE]
    nx, ny, r, mix = t(m, 0), t(m, m), t(0, 0), t(0, m)
    nz = np.sqrt(np.clip(1 - (2 * nx - 1) ** 2 - (2 * ny - 1) ** 2, 0, 1)) * 0.5 + 0.5
    mat = bpy.data.materials.new(f)
    mat.use_nodes = True
    N, L = mat.node_tree.nodes, mat.node_tree.links
    b = N["Principled BSDF"]
    tex = lambda im: (x := N.new("ShaderNodeTexImage"), setattr(x, "image", im))[0]
    col, ink = tex(image(f, c, True)), N.new("ShaderNodeVertexColor")
    ink.layer_name = "encre"
    mul = N.new("ShaderNodeMix")
    mul.data_type, mul.blend_type = "RGBA", "MULTIPLY"
    mul.inputs[0].default_value = 1
    L.new(col.outputs[0], mul.inputs[6]), L.new(ink.outputs[0], mul.inputs[7]), L.new(mul.outputs[2], b.inputs["Base Color"])
    rm, sep = tex(image(f + "-rm", np.stack([r, (mix > 0.7) * 1.0, 0 * r], -1), False)), N.new("ShaderNodeSeparateColor")
    L.new(rm.outputs[0], sep.inputs[0]), L.new(sep.outputs[0], b.inputs["Roughness"]), L.new(sep.outputs[1], b.inputs["Metallic"])
    nor, nm = tex(image(f + "-n", np.stack([nx, ny, nz], -1), False)), N.new("ShaderNodeNormalMap")
    L.new(nor.outputs[0], nm.inputs["Color"]), L.new(nm.outputs[0], b.inputs["Normal"])
    lu = N.new("ShaderNodeAttribute")
    lu.attribute_name = "lueur"
    L.new(mul.outputs[2], b.inputs["Emission Color"])
    k = N.new("ShaderNodeMath")
    k.operation, k.inputs[1].default_value = "MULTIPLY", 1.0 if f == "vitrail" else 7.0
    L.new(lu.outputs["Fac"], k.inputs[0]), L.new(k.outputs[0], b.inputs["Emission Strength"])
    return mat


if __name__ == "__main__":
    t = time.time()
    m, un, autour = kit.construit(), kit.construit_lustre(), kit.construit_autour()[0]
    # Ici, un seul maillage : les six lustres reprennent leur place.
    for x, y, z, e in kit.LUSTRES:
        d = len(m["p"])
        m = {q: np.concatenate([m[q], un[q] * e + np.array([x, y, z]) if q == "p" else un[q] + d if q == "tri" else un[q]]) for q in m}
    m = {q: np.concatenate([m[q], autour[q] + len(m["p"]) if q == "tri" else autour[q]]) for q in m}
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine, s.cycles.device = "CYCLES", "CPU"
    s.world = bpy.data.worlds.new("w")
    s.world.use_nodes = True
    s.world.node_tree.nodes["Background"].inputs[0].default_value = (0.5, 0.55, 0.65, 1)
    s.world.node_tree.nodes["Background"].inputs[1].default_value = 0.8 if "--jour" in opt else 0.004
    me = bpy.data.meshes.new("salle")
    me.from_pydata(m["p"].tolist(), [], m["tri"].tolist())
    for f in FEUILLES:
        me.materials.append(matiere(f))
    me.polygons.foreach_set("material_index", m["lay"][m["tri"][:, 0]].astype(np.int32))
    boucle = np.empty(len(me.loops), np.int32)
    me.loops.foreach_get("vertex_index", boucle)
    me.uv_layers.new(name="uv").data.foreach_set("uv", m["uv"][boucle].astype(np.float32).ravel())
    me.color_attributes.new("encre", "FLOAT_COLOR", "POINT").data.foreach_set("color", np.concatenate([m["col"], np.ones((len(m["p"]), 1))], 1).astype(np.float32).ravel())
    me.attributes.new("lueur", "FLOAT", "POINT").data.foreach_set("value", m["eff"][:, 0].astype(np.float32))
    me.normals_split_custom_set_from_vertices(m["n"].tolist())
    s.collection.objects.link(bpy.data.objects.new("salle", me))

    def lampe(genre, ou, w, c, **k):
        l = bpy.data.lights.new("l", genre)
        l.energy, l.color = w, c
        for a, v in k.items():
            setattr(l, a, v)
        o = bpy.data.objects.new("l", l)
        o.location = ou
        s.collection.objects.link(o)
        return o
    if "--torche" not in opt:
        for x, y, z, e in kit.LUSTRES:
            lampe("POINT", (x, y, z + 0.6 * e), 170 * e ** 1.5, (1, 0.68, 0.36), shadow_soft_size=0.3 * e)
        for x, y in ((17.2, 14.2), (29.2, 20.8), (17.1, 21), (29.1, 14.8), (20, 5), (26, 5), (16, 4.6), (30, 4.6), (9.4, 4), (6.4, 14.2), (6.4, 22.8), (42.0, 16.5), (37.8, 19.6), (10, 29.6), (20, 29.6), (23, 33), (23, 37.4)):
            lampe("POINT", (x, y, 3.0), 60, (1, 0.72, 0.42), shadow_soft_size=0.15)
    cam = bpy.data.objects.new("c", bpy.data.cameras.new("c"))
    cam.data.angle = math.radians(92)
    s.collection.objects.link(cam)
    s.camera = cam
    torche = lampe("SPOT", (0, 0, 0), 700, (1, 0.93, 0.8), spot_size=math.radians(34), spot_blend=0.5, shadow_soft_size=0.02) if "--torche" in opt else None
    s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = large, large * 9 // 16, 100
    s.cycles.samples, s.cycles.use_denoising, s.cycles.max_bounces = int(next((o[7:] for o in opt if o.startswith("--tirs=")), 24)), True, 4
    s.render.use_persistent_data = True
    s.view_settings.view_transform, s.view_settings.exposure = "AgX", 0.6
    s.render.image_settings.file_format = "PNG"
    ims = []
    for v in opt[1].split(","):
        x, y, z, cap, pitch = VUES[v]
        a = math.radians(cap)
        cam.location, cam.rotation_euler = (x, y, z + 1.6), (math.pi / 2 + pitch, 0, a - math.pi / 2)
        if torche:
            torche.location, torche.rotation_euler = (x + 0.2 * math.sin(a), y - 0.2 * math.cos(a), z + 1.4), cam.rotation_euler
        s.render.filepath = f"/tmp/{v}.png"
        bpy.ops.render.render(write_still=True)
        ims.append(np.flipud(octets(s.render.filepath)))
        print(f"{v} : {time.time() - t:.0f} s", flush=True)
    cols = 1 if len(ims) == 1 else 2
    while len(ims) % cols:
        ims.append(np.zeros_like(ims[0]))
    g = np.concatenate([np.concatenate(ims[i:i + cols], 1) for i in range(0, len(ims), cols)], 0)
    sp = oiio.ImageSpec(g.shape[1], g.shape[0], 3, oiio.UINT8)
    sp.attribute("compression", "jpeg:88")
    o = oiio.ImageOutput.create(opt[0])
    o.open(opt[0], sp)
    o.write_image(np.ascontiguousarray(g.astype(np.float32)))
    o.close()
