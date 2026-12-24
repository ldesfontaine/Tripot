"""
Une vue rapide d'un modèle bâti, sans lumière ni cuisson : chaque matière en aplat. Pour juger d'un plan avant de l'écrire dans maps.ts.
    VOLUMES=essai.json sh art/blender/<salle|rue|metro>.sh kit --sans-cuisson --maquette=/atelier/sortie/essai.jpg --oeil=x,y,z --vers=x,y,z
"""
import json
import math
from pathlib import Path

import numpy as np


def rend(m, infos, fichier, oeil, vers, large=1000, haut=620):
    import bpy
    from mathutils import Vector

    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    noms = list(infos)
    me = bpy.data.meshes.new("m")
    me.from_pydata(m["p"].tolist(), [], m["tri"].tolist())
    moyen = np.array([infos[n]["moyen"] for n in noms])
    c = np.clip(moyen[m["lay"]] * m["col"], 0, 1) ** (1 / 2.2)
    a = me.color_attributes.new("c", "FLOAT_COLOR", "POINT")
    a.data.foreach_set("color", np.concatenate([c, np.ones((len(c), 1))], 1).ravel())
    me.color_attributes.active_color = a
    s.collection.objects.link(bpy.data.objects.new("m", me))
    cam = bpy.data.cameras.new("c")
    cam.angle, cam.clip_start = math.radians(78), 0.05
    o = bpy.data.objects.new("c", cam)
    o.location = oeil
    o.rotation_euler = (Vector(vers) - Vector(oeil)).to_track_quat("-Z", "Y").to_euler()
    s.collection.objects.link(o)
    s.camera = o
    s.render.engine = "CYCLES"
    s.cycles.device, s.cycles.samples = "CPU", 24
    mat = bpy.data.materials.new("m")
    mat.use_nodes = True
    n = mat.node_tree
    col = n.nodes.new("ShaderNodeVertexColor")
    col.layer_name = "c"
    n.links.new(col.outputs["Color"], n.nodes["Principled BSDF"].inputs["Base Color"])
    n.nodes["Principled BSDF"].inputs["Roughness"].default_value = 1
    me.materials.append(mat)
    lampe = bpy.data.objects.new("l", bpy.data.lights.new("l", "POINT"))
    lampe.data.energy, lampe.data.shadow_soft_size = 500, 0.4
    lampe.location = Vector(oeil) + Vector((0, 0, 0.4))
    s.collection.objects.link(lampe)
    s.world = bpy.data.worlds.new("w")
    s.world.use_nodes = True
    s.world.node_tree.nodes["Background"].inputs[1].default_value = 0.6
    s.render.resolution_x, s.render.resolution_y = large, haut
    s.render.image_settings.file_format = "JPEG"
    s.render.filepath = fichier
    bpy.ops.render.render(write_still=True)


def demande(opt, m, infos):
    """Rend la maquette si on l'a demandée."""
    lit = lambda q: next((o.split("=", 1)[1] for o in opt if o.startswith(f"--{q}=")), None)
    if lit("maquette"):
        rend(m, json.loads(Path(infos).read_text()), lit("maquette"), *[tuple(map(float, lit(q).split(","))) for q in ("oeil", "vers")])
