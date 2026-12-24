"""
Aperçu de la rue dans Blender, sans le jeu : mêmes places que scripts/theheist/salle.ts --lieu=rue, et les lampes de maps.ts.
    sh art/blender/rue.sh vue <sortie.jpg> <hall,hotel,…> [--large=800] [--tirs=12] [--jour]
"""
import importlib.util
import math
import sys
import time
from pathlib import Path

import bpy
import numpy as np

fiche = importlib.util.spec_from_file_location("rue", Path(__file__).parent / "kit.py")
rue = importlib.util.module_from_spec(fiche)
fiche.loader.exec_module(rue)
import outils  # noqa: E402
import vue as V  # noqa: E402
from matieres import oiio  # noqa: E402

opt = sys.argv[sys.argv.index("--") + 1:]
nombre = lambda nom, d: int(next((o.split("=")[1] for o in opt if o.startswith(f"--{nom}=")), d))
LAMPES = [[13.4,6.4,3.4,0.95],[21,10.6,3.4,0.62],[27.4,6,3.4,0.95],[34.6,6.4,3.4,0.95],[10.3,8.5,2.9,0.65],[36.9,8.5,2.9,0.65],[18.5,2.9,3,0.8],[24.2,2.8,2.9,0.38],[31.4,2.8,2.9,0.38],[6.2,12.4,2.9,0.85],[7.5,19.2,2.9,0.7],[19.8,12.4,2.9,0.45],[18.8,18.2,2.9,0.72],[28.8,12.4,2.9,0.82],[29.8,18.2,2.9,0.78],[40.5,18.2,2.9,0.72],[29.2,17.5,5.2,0.65],[4.2,25.2,3.1,0.58],[18.7,25.2,3.1,0.42],[38.5,25.2,3.1,0.55],[10.5,30.2,3.4,0.45],[20.6,32,2.8,0.38],[33,30.2,3.4,0.62],[44.8,29.4,3,0.42],[18.6,13.02,6.1,1],[6.4,1.9,2.8,0.62],[11.8,2,2.8,0.42],[13.65,13.8,2.7,0.62],[11.6,1.47,2.7,0.62],[21.85,16.8,2.7,0.62],[13.4,25.33,2.7,0.62],[16.3,2.65,2.7,0.62],[25.8,26.65,2.7,0.62],[39.05,16.3,2.7,0.62],[19,9.65,2.7,0.62]]
VUES = dict(hotel=(9.8, 10.6, 0, -86, 0.1), hall=(9.2, 1.35, 0, 172, -0.04), hall2=(2.4, 2.9, 0, -8, -0.03), rueouest=(2.4, 8.6, 0, 6, 0.04), rueest=(45.4, 9.4, 0, 178, 0.04), bijoux=(7.4, 9.6, 0, 92, 0.08),
            bijouxint=(4.2, 14.2, 0, 52, -0.06), disques=(18.8, 7.4, 0, 92, 0.12), barrue=(29.6, 8.2, 0, 92, 0.1), bar=(26.6, 14, 0, 58, -0.05), occasion=(41.4, 8.4, 0, 92, 0.1), galerie=(32.2, 2.9, 0, 180, 0.02),
            ruelle=(12.6, 25, 0, 2, 0), cour=(20.8, 32.4, 0, 12, 0.02), toits=(8.4, 21.4, 3.4, 12, -0.04), hotel2=(5.2, 9.4, 0, -62, 0.12), carre=(19.6, 7.6, 0, 14, -0.06))

if __name__ == "__main__":
    t = time.time()
    m = rue.construit()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine, s.cycles.device = "CYCLES", "CPU"
    s.world = bpy.data.worlds.new("w")
    s.world.use_nodes = True
    f = s.world.node_tree.nodes["Background"].inputs
    f[0].default_value, f[1].default_value = (0.05, 0.09, 0.22, 1), 3.0 if "--jour" in opt else 0.22
    me = bpy.data.meshes.new("rue")
    me.from_pydata(m["p"].tolist(), [], m["tri"].tolist())
    for q in outils.FEUILLES:
        me.materials.append(V.matiere(q, Path("/atelier/salle" if q in ("moulures", "ivoire") else "/atelier/images")))
    me.polygons.foreach_set("material_index", m["lay"][m["tri"][:, 0]].astype(np.int32))
    boucle = np.empty(len(me.loops), np.int32)
    me.loops.foreach_get("vertex_index", boucle)
    me.uv_layers.new(name="uv").data.foreach_set("uv", m["uv"][boucle].astype(np.float32).ravel())
    me.color_attributes.new("encre", "FLOAT_COLOR", "POINT").data.foreach_set("color", np.concatenate([m["col"], np.ones((len(m["p"]), 1))], 1).astype(np.float32).ravel())
    me.attributes.new("lueur", "FLOAT", "POINT").data.foreach_set("value", m["eff"][:, 0].astype(np.float32))
    me.normals_split_custom_set_from_vertices(m["n"].tolist())
    s.collection.objects.link(bpy.data.objects.new("rue", me))
    for x, y, z, w in LAMPES:
        l = bpy.data.lights.new("l", "POINT")
        l.energy, l.color, l.shadow_soft_size = 130 * w, (1, 0.70, 0.40), 0.12
        o = bpy.data.objects.new("l", l)
        o.location = (x, y, z - 0.12)
        s.collection.objects.link(o)
    cam = bpy.data.objects.new("c", bpy.data.cameras.new("c"))
    cam.data.angle = math.radians(92)
    s.collection.objects.link(cam)
    s.camera = cam
    s.render.resolution_x = nombre("large", 640)
    s.render.resolution_y, s.render.resolution_percentage = s.render.resolution_x * 9 // 16, 100
    s.cycles.samples, s.cycles.use_denoising, s.cycles.max_bounces = nombre("tirs", 8), True, 3
    s.render.use_persistent_data = True
    s.view_settings.view_transform, s.view_settings.exposure = "AgX", 0.7
    s.render.image_settings.file_format = "PNG"
    ims = []
    for v in opt[1].split(","):
        x, y, z, cap, pitch = VUES[v]
        cam.location, cam.rotation_euler = (x, y, z + 1.6), (math.pi / 2 + pitch, 0, math.radians(cap) - math.pi / 2)
        s.render.filepath = f"/tmp/{v}.png"
        bpy.ops.render.render(write_still=True)
        ims.append(np.flipud(V.octets(s.render.filepath)))
        print(f"{v} : {time.time() - t:.0f} s", flush=True)
    while len(ims) % 2:
        ims.append(np.zeros_like(ims[0]))
    g = np.concatenate([np.concatenate(ims[i:i + 2], 1) for i in range(0, len(ims), 2)], 0)
    sp = oiio.ImageSpec(g.shape[1], g.shape[0], 3, oiio.UINT8)
    sp.attribute("compression", "jpeg:88")
    o = oiio.ImageOutput.create(opt[0])
    o.open(opt[0], sp)
    o.write_image(np.ascontiguousarray(g.astype(np.float32)))
    o.close()
