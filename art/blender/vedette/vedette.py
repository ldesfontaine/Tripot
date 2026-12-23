"""
Fabrique un objet vedette, étape par étape (chacune tient en quelques minutes) :
  forme                      construit, compte les triangles, et rend un aperçu Cycles du modèle détaillé
  cuire <image> <passe>      image : cylindre, plateau, pied ; passe : couleur, rm, relief, ombre
  emballe                    images WebP des deux qualités, et le GLB (nœuds « haut » et « bas »)
Options : --cote=2048 --essais=16 --vue=dessus,pres,table
"""

import math
import sys
import time
from pathlib import Path

ICI = Path(__file__).parent
sys.path.insert(0, str(ICI))
SORTIE = Path("/atelier/sortie/vedette")
SORTIE.mkdir(parents=True, exist_ok=True)

import bpy  # noqa: E402
import numpy as np  # noqa: E402

import emballage  # noqa: E402
import roulette  # noqa: E402
import usine  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1 :]
opt = dict(a[2:].split("=") for a in args if a.startswith("--"))
ordre = [a for a in args if not a.startswith("--")]
t0 = time.time()
dit = lambda *a: print(f"[{time.time() - t0:6.1f} s]", *a, flush=True)

bpy.ops.wm.read_factory_settings(use_empty=True)

# Pièce légère -> pièces détaillées qu'elle reçoit, et de combien on s'écarte pour les voir.
# Les pièces d'un même lot se cuisent ensemble : ([pièces légères], [pièces détaillées], écart).
CUISSON = {
    "cylindre": [([("cylindre", "cuvette"), ("cylindre", "losanges"), ("rotor", "ailettes"), ("rotor", "tourelle"), ("rotor", "bras"), ("rotor", "bille")], ["cuvette", "losanges", "ailettes", "tourelle", "bras", "bille"], 0.005), ([("rotor", "rotor")], ["rotor", "ailettes"], 0.0195)],
    "plateau": [([("plateau", "plateau")], ["plateau"], 0.012), ([("plateau", "clous")] + [("plateau", f"pile_{n}") for n in roulette.JETONS], ["clous"] + [f"pile_{n}" for n in roulette.JETONS], 0.0025)],
    "pied": [([("pied", n) for n in ("ceinture", "colonne", "pied", "cercle", "rayon")], ["ceinture", "colonne", "pied", "cercle", "rayon"], 0.009)],
}

if ordre[0] == "emballe":
    emballage.tout(roulette, SORTIE, Path("/atelier/models/vedette"), dit)
    sys.exit()

G = roulette.details()
tri = {}
for nom, os in G.items():
    n = 0
    for o in os:
        o.data.calc_loop_triangles()
        n += len(o.data.loop_triangles)
    tri[nom] = n
dit("modèle détaillé :", sum(tri.values()), "triangles", tri)
sol = usine.maillage("sol", [(-4, -4, 0), (4, -4, 0), (4, 4, 0), (-4, 4, 0)], [[0, 1, 2, 3]])

if ordre[0] == "forme":
    for cran in ("haut", "bas"):
        L = roulette.leger(cran)
        dit(cran, {k: sum(len(p["tri"]) for p in v.values()) for k, v in L.items()}, "total", sum(len(p["tri"]) for v in L.values() for p in v.values()))
    s = bpy.context.scene
    usine.regle(int(opt.get("essais", 24)))
    s.cycles.use_denoising = True
    s.cycles.max_bounces = 5
    w = s.world = bpy.data.worlds.new("monde")
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (0.10, 0.075, 0.055, 1)
    for loc, e, taille, c in (((0.5, -0.6, 2.3), 60, 0.55, (1, 0.80, 0.56)), ((-2.5, 1.8, 2.6), 60, 1.4, (1, 0.72, 0.45)), ((2.6, 2.2, 1.8), 26, 1.2, (0.62, 0.74, 1))):
        l = bpy.data.lights.new("l", "AREA")
        l.energy, l.size, l.color = e, taille, c
        o = bpy.data.objects.new("l", l)
        o.location = loc
        s.collection.objects.link(o)
        o.rotation_euler = (__import__("mathutils").Vector((0, 0, 0.6)) - o.location).to_track_quat("-Z", "Y").to_euler()
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    s.collection.objects.link(cam)
    s.camera = cam
    s.view_settings.view_transform = "AgX"
    VUES = {"table": ((1.9, -2.6, 1.9), (0, 0, 0.52), 38), "pres": ((0.42, -0.72, 1.18), (0.10, -0.12, 0.80), 40), "cuir": ((0.75, -1.45, 1.05), (0.62, -0.88, 0.78), 45), "dessus": ((0, -0.05, 3.6), (0, 0, 0.8), 45), "pied": ((1.4, -1.5, 0.75), (0.2, -0.2, 0.35), 40)}
    for v in opt.get("vue", "table,pres,cuir").split(","):
        loc, vers, focale = VUES[v]
        cam.location, cam.data.lens = loc, focale
        cam.rotation_euler = (__import__("mathutils").Vector(vers) - cam.location).to_track_quat("-Z", "Y").to_euler()
        s.render.resolution_x, s.render.resolution_y = 1280, 800
        s.render.resolution_percentage = int(opt.get("taille", 70))
        s.render.filepath = str(SORTIE / f"detail-{v}.png")
        bpy.ops.render.render(write_still=True)
        dit("vue", v)
    sys.exit()

def tranche(p):
    """`--part=0/3` : ne garde que les triangles de cette bande de l'image. Une passe longue se fait en plusieurs fois."""
    if "part" not in opt:
        return p
    i, n = map(int, opt["part"].split("/"))
    u = p["uv"][p["tri"], 0].mean(1)
    return p | {"tri": p["tri"][(u >= i / n) & (u < (i + 1) / n)]}


if ordre[0] == "cuire":
    image, passe = ordre[1:3]
    cote = int(opt.get("cote", 2048 if image != "pied" else 1024))
    essais = int(opt.get("essais", {"couleur": 9, "rm": 9, "relief": 5, "ombre": 32}[passe]))
    L = roulette.leger("haut", cuisson=True)
    lots = CUISSON[image] if "lot" not in opt else [CUISSON[image][int(opt["lot"])]]
    paires = [(usine.objet(f"bas_{i}", tranche(usine.reunit([L[z][n] for z, n in ps]))), [o for g in gs for o in G[g]], d) for i, (ps, gs, d) in enumerate(lots)]
    a, vu = usine.cuire(passe, paires, cote, essais)
    suffixe = "".join(f"-{k}{opt[k].replace('/', 's')}" for k in ("lot", "part") if k in opt)
    dit(image, passe, cote, f"{vu.mean() * 100:.0f} % de l'image occupée")
    np.savez(SORTIE / f"{image}-{passe}{suffixe}.npz", a=a[..., :3].astype(np.float16), vu=vu)
    dit("fini")
