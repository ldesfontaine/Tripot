"""
Cuisson Blender 5.2 d'une ville nocturne européenne détaillée pour le lointain de TheHeist (rue de nuit).
Produit quatre textures WebP externes (sans blob: ni WASM, conformes CSP) dans
apps/client/public/textures/theheist/lointain/ :
  - ville_mid_col.webp   (1024x256 RGBA) : mi-distance détaillée, ciel transparent
  - ville_mid_nd.webp    (1024x256 RGB)  : R/G = normale écran, B = profondeur normalisée (parallaxe + relief)
  - ville_far_col.webp   (1024x256 RGBA) : horizon lointain (clocher, grue, toits industriels, brume nocturne)
  - ville_basse_col.webp (512x128  RGBA) : version légère unifiée pour le cran bas

Aucune copie visible : 24 immeubles distincts (largeur, hauteur, toit, lucarnes, cheminées, balcons, fenêtres).
"""
import math
import os
import random
import sys
import bpy
import bmesh
from mathutils import Vector, Matrix

OUT_DIR = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else "/atelier/sortie/lointain"
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, color, rough=0.82, metal=0.0, emit=0.0, emit_col=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if emit > 0.0:
        ec = emit_col if emit_col is not None else color
        bsdf.inputs["Emission Color"].default_value = (*ec, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emit
    return m


def make_nd_material(y_min, y_max):
    """Matériau d'override sans bruit : R=NormalX, G=NormalZ(up), B=Profondeur normalisée dans [y_min..y_max]."""
    m = bpy.data.materials.new("MAT_ND")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emit = nt.nodes.new("ShaderNodeEmission")
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    sep_n = nt.nodes.new("ShaderNodeSeparateXYZ")
    sep_p = nt.nodes.new("ShaderNodeSeparateXYZ")
    comb = nt.nodes.new("ShaderNodeCombineXYZ")

    # R = Normal.X * 0.5 + 0.5
    nx = nt.nodes.new("ShaderNodeMapRange")
    nx.inputs["From Min"].default_value = -1.0
    nx.inputs["From Max"].default_value = 1.0
    nx.inputs["To Min"].default_value = 0.0
    nx.inputs["To Max"].default_value = 1.0
    # G = Normal.Z * 0.5 + 0.5 (verticale monde = axe Y de l'image ortho regardant +Y)
    nz = nt.nodes.new("ShaderNodeMapRange")
    nz.inputs["From Min"].default_value = -1.0
    nz.inputs["From Max"].default_value = 1.0
    nz.inputs["To Min"].default_value = 0.0
    nz.inputs["To Max"].default_value = 1.0
    # B = Profondeur (Y monde normalisé : 0 = proche, 1 = loin)
    dp = nt.nodes.new("ShaderNodeMapRange")
    dp.clamp = True
    dp.inputs["From Min"].default_value = y_min
    dp.inputs["From Max"].default_value = y_max
    dp.inputs["To Min"].default_value = 0.0
    dp.inputs["To Max"].default_value = 1.0

    nt.links.new(geo.outputs["Normal"], sep_n.inputs["Vector"])
    nt.links.new(geo.outputs["Position"], sep_p.inputs["Vector"])
    nt.links.new(sep_n.outputs["X"], nx.inputs["Value"])
    nt.links.new(sep_n.outputs["Z"], nz.inputs["Value"])
    nt.links.new(sep_p.outputs["Y"], dp.inputs["Value"])
    nt.links.new(nx.outputs["Result"], comb.inputs["X"])
    nt.links.new(nz.outputs["Result"], comb.inputs["Y"])
    nt.links.new(dp.outputs["Result"], comb.inputs["Z"])
    nt.links.new(comb.outputs["Vector"], emit.inputs["Color"])
    nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])
    return m


class CityBuilder:
    def __init__(self, col_name):
        self.col = bpy.data.collections.new(col_name)
        bpy.context.scene.collection.children.link(self.col)
        self.mats = {}
        self.bms = {}

    def mat(self, key, color, rough=0.82, metal=0.0, emit=0.0):
        if key not in self.mats:
            self.mats[key] = make_mat(f"{self.col.name}_{key}", color, rough, metal, emit)
        return key

    def bm(self, key):
        if key not in self.bms:
            self.bms[key] = bmesh.new()
        return self.bms[key]

    def box(self, key, cx, cy, cz, sx, sy, sz, rot_z=0.0):
        m = Matrix.Translation((cx, cy, cz)) @ Matrix.Rotation(rot_z, 4, "Z") @ Matrix.Diagonal((sx, sy, sz, 1.0))
        bmesh.ops.create_cube(self.bm(key), size=1.0, matrix=m)

    def prism(self, key, cx, cy, z0, sx, sy, h, gable_x=True):
        """Toit à deux pans (pignon sur X ou sur Y)."""
        bm = self.bm(key)
        hx, hy = sx * 0.5, sy * 0.5
        if gable_x:
            v = [
                bm.verts.new((cx - hx, cy - hy, z0)),
                bm.verts.new((cx + hx, cy - hy, z0)),
                bm.verts.new((cx + hx, cy + hy, z0)),
                bm.verts.new((cx - hx, cy + hy, z0)),
                bm.verts.new((cx - hx, cy, z0 + h)),
                bm.verts.new((cx + hx, cy, z0 + h)),
            ]
            faces = [(0, 1, 5, 4), (2, 3, 4, 5), (0, 4, 3), (1, 2, 5), (0, 3, 2, 1)]
        else:
            v = [
                bm.verts.new((cx - hx, cy - hy, z0)),
                bm.verts.new((cx + hx, cy - hy, z0)),
                bm.verts.new((cx + hx, cy + hy, z0)),
                bm.verts.new((cx - hx, cy + hy, z0)),
                bm.verts.new((cx, cy - hy, z0 + h)),
                bm.verts.new((cx, cy + hy, z0 + h)),
            ]
            faces = [(0, 4, 5, 3), (1, 2, 5, 4), (0, 1, 4), (2, 3, 5), (0, 3, 2, 1)]
        for f in faces:
            bm.faces.new([v[i] for i in f])

    def mansard(self, key, cx, cy, z0, sx, sy, h, inset=0.9):
        """Toit mansardé biseauté (style parisien / européen)."""
        bm = self.bm(key)
        hx, hy = sx * 0.5, sy * 0.5
        ix, iy = max(0.3, hx - inset), max(0.3, hy - inset)
        v = [
            bm.verts.new((cx - hx, cy - hy, z0)),
            bm.verts.new((cx + hx, cy - hy, z0)),
            bm.verts.new((cx + hx, cy + hy, z0)),
            bm.verts.new((cx - hx, cy + hy, z0)),
            bm.verts.new((cx - ix, cy - iy, z0 + h)),
            bm.verts.new((cx + ix, cy - iy, z0 + h)),
            bm.verts.new((cx + ix, cy + iy, z0 + h)),
            bm.verts.new((cx - ix, cy + iy, z0 + h)),
        ]
        for f in [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7), (0, 3, 2, 1)]:
            bm.faces.new([v[i] for i in f])

    def cone(self, key, cx, cy, z0, r0, r1, h, segs=10):
        m = Matrix.Translation((cx, cy, z0 + h * 0.5))
        bmesh.ops.create_cone(self.bm(key), cap_ends=True, cap_tris=False, segments=segs, radius1=r0, radius2=r1, depth=h, matrix=m)

    def finish(self):
        objs = []
        for key, bm in self.bms.items():
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            mesh = bpy.data.meshes.new(f"{self.col.name}_{key}")
            bm.to_mesh(mesh)
            bm.free()
            obj = bpy.data.objects.new(mesh.name, mesh)
            obj.data.materials.append(self.mats[key])
            self.col.objects.link(obj)
            objs.append(obj)
        return objs


def build_mid_city(rng):
    """24 immeubles distincts sur X=[-80..+80], Y=[1..17] (période 160 m sans couture)."""
    cb = CityBuilder("MidCity")
    wall_pal = [
        cb.mat("stone1", (0.28, 0.27, 0.29), 0.88),
        cb.mat("stone2", (0.33, 0.30, 0.28), 0.86),
        cb.mat("brick1", (0.27, 0.17, 0.15), 0.90),
        cb.mat("brick2", (0.22, 0.16, 0.17), 0.90),
        cb.mat("plaster1", (0.24, 0.28, 0.32), 0.85),
        cb.mat("plaster2", (0.30, 0.25, 0.22), 0.85),
    ]
    roof_pal = [
        cb.mat("zinc", (0.13, 0.16, 0.21), 0.48, 0.45),
        cb.mat("slate", (0.10, 0.12, 0.16), 0.65, 0.15),
        cb.mat("tile", (0.20, 0.12, 0.11), 0.80, 0.0),
    ]
    trim = cb.mat("trim", (0.36, 0.35, 0.36), 0.78)
    iron = cb.mat("iron", (0.06, 0.07, 0.09), 0.42, 0.75)
    chim = cb.mat("chim", (0.22, 0.14, 0.13), 0.88)
    dark_win = cb.mat("win_off", (0.03, 0.04, 0.07), 0.18, 0.2)
    # Fenêtres allumées : nuances discrètes (jamais criardes ni néon)
    lit_wins = [
        cb.mat("win_warm1", (0.95, 0.72, 0.40), 0.4, 0.0, emit=1.1),
        cb.mat("win_warm2", (0.85, 0.56, 0.28), 0.4, 0.0, emit=0.75),
        cb.mat("win_pale", (0.76, 0.78, 0.82), 0.4, 0.0, emit=0.55),
        cb.mat("win_tv", (0.45, 0.64, 0.88), 0.4, 0.0, emit=0.65),
    ]
    laundry_cols = [
        cb.mat("cloth1", (0.45, 0.44, 0.42), 0.92),
        cb.mat("cloth2", (0.32, 0.38, 0.46), 0.92),
    ]

    # Répartition de 22 bâtiments de largeurs variées qui bouclent exactement sur 160 m
    widths = [rng.uniform(5.2, 8.8) for _ in range(22)]
    scale = 160.0 / sum(widths)
    widths = [w * scale for w in widths]

    x = -80.0
    prev_wall = -1
    prev_roof = -1
    for i, w in enumerate(widths):
        cx = x + w * 0.5
        # Évite deux immeubles voisins de même teinte ou même toit
        wi = rng.choice([k for k in range(len(wall_pal)) if k != prev_wall])
        ri = rng.choice([k for k in range(len(roof_pal)) if k != prev_roof])
        prev_wall, prev_roof = wi, ri
        wmat = wall_pal[wi]
        rmat = roof_pal[ri]

        h = rng.uniform(11.5, 22.5)
        depth = rng.uniform(6.5, 11.5)
        y_front = rng.uniform(1.5, 6.2)
        cy = y_front + depth * 0.5

        # Corps principal + soubassement + corniches d'étages
        cb.box(wmat, cx, cy, h * 0.5, w - 0.12, depth, h)
        cb.box(trim, cx, y_front - 0.14, h - 0.15, w + 0.08, 0.32, 0.34)
        floors = max(3, int(h // 3.1))
        for fl in range(1, floors):
            fz = fl * 3.1
            if fl == 1 or fl == floors - 1:
                cb.box(trim, cx, y_front - 0.08, fz, w, 0.18, 0.16)

        # Fenêtres découpées en relief + volets + balcons fer forgé
        cols = max(2, int((w - 1.2) // 1.7))
        for fl in range(1, floors):
            fz = fl * 3.1 + 1.55
            has_balc = (fl == floors - 1 or (fl == 2 and i % 3 == 0))
            if has_balc:
                cb.box(trim, cx, y_front - 0.34, fl * 3.1 + 0.15, w - 0.8, 0.68, 0.14)
                cb.box(iron, cx, y_front - 0.64, fl * 3.1 + 0.62, w - 0.82, 0.06, 0.82)
            for c in range(cols):
                wx = x + (c + 0.5) * (w / cols)
                # Cadre en retrait + vitre allumée ou éteinte
                cb.box(trim, wx, y_front - 0.04, fz - 0.82, 1.05, 0.18, 0.12)
                w_pick = rng.choice(lit_wins) if rng.random() < 0.24 else dark_win
                cb.box(w_pick, wx, y_front - 0.02, fz, 0.86, 0.08, 1.48)
                # Meneaux fins
                cb.box(iron, wx, y_front - 0.07, fz, 0.05, 0.04, 1.48)
                cb.box(iron, wx, y_front - 0.07, fz + 0.15, 0.86, 0.04, 0.05)

        # Toiture variée (mansarde + lucarnes, deux pans, pignon crénelé, toit-terrasse + édicule)
        style = i % 4
        if style == 0:
            rh = rng.uniform(2.6, 3.8)
            cb.mansard(rmat, cx, cy, h, w - 0.1, depth, rh, inset=1.0)
            for c in range(max(1, cols - 1)):
                dx = x + (c + 0.5) * (w / max(1, cols - 1))
                cb.box(rmat, dx, y_front + 0.55, h + rh * 0.45, 1.0, 1.1, 1.55)
                dm = rng.choice(lit_wins) if rng.random() < 0.28 else dark_win
                cb.box(dm, dx, y_front - 0.02, h + rh * 0.42, 0.65, 0.08, 0.95)
            top_z = h + rh
        elif style == 1:
            rh = rng.uniform(2.8, 4.2)
            cb.prism(rmat, cx, cy, h, w - 0.1, depth, rh, gable_x=True)
            top_z = h + rh
        elif style == 2:
            rh = rng.uniform(3.0, 4.4)
            cb.prism(rmat, cx, cy, h, w - 0.1, depth, rh, gable_x=False)
            # Pignon en gradins sur la façade
            for st in range(3):
                cb.box(wmat, cx, y_front + 0.15, h + 0.6 + st * 1.0, (w - 0.4) * (1.0 - st * 0.25), 0.35, 1.1)
            top_z = h + rh
        else:
            # Toit-terrasse Art déco avec retrait supérieur
            rh = rng.uniform(2.0, 3.2)
            cb.box(wmat, cx, cy + 0.8, h + rh * 0.5, w * 0.66, depth * 0.72, rh)
            cb.box(trim, cx, cy + 0.8 - depth * 0.36, h + rh - 0.1, w * 0.68, 0.22, 0.24)
            top_z = h + rh

        # Cheminées groupées avec mitrons + antennes TV + cordes à linge
        for _ in range(rng.randint(1, 3)):
            chx = cx + rng.uniform(-w * 0.35, w * 0.35)
            chy = y_front + rng.uniform(1.2, depth * 0.65)
            chh = rng.uniform(1.4, 2.8)
            cb.box(chim, chx, chy, top_z - 0.4 + chh * 0.5, rng.uniform(0.55, 1.05), 0.55, chh)
            for p in (-0.2, 0.2):
                cb.cone(chim, chx + p, chy, top_z - 0.4 + chh, 0.11, 0.08, 0.42, 6)
        if i % 3 == 1:
            ax = cx + rng.uniform(-w * 0.25, w * 0.25)
            cb.box(iron, ax, y_front + 1.8, top_z + 1.6, 0.06, 0.06, 3.4)
            cb.box(iron, ax, y_front + 1.8, top_z + 2.7, 1.6, 0.05, 0.05)
            cb.box(iron, ax, y_front + 1.8, top_z + 2.2, 1.1, 0.05, 0.05)
        if i % 5 == 2 and i < len(widths) - 1:
            # Fil à linge discret entre deux toits voisins
            lx = x + w
            cb.box(iron, lx, y_front + 1.2, h + 0.6, 1.8, 0.03, 0.03)
            for k in range(4):
                cb.box(laundry_cols[k % 2], lx - 0.65 + k * 0.42, y_front + 1.2, h + 0.28, 0.26, 0.05, 0.52)

        x += w

    # Deuxième rangée décalée derrière (Y = 10..17) pour donner vraie profondeur dans le baking
    for j in range(12):
        bx = -74.0 + j * 13.5 + rng.uniform(-1.5, 1.5)
        bw = rng.uniform(8.0, 12.5)
        bh = rng.uniform(17.0, 27.0)
        by = rng.uniform(11.0, 15.5)
        cb.box(wall_pal[(j * 2 + 1) % len(wall_pal)], bx, by, bh * 0.5, bw, 7.0, bh)
        cb.mansard(roof_pal[j % len(roof_pal)], bx, by, bh, bw, 7.0, rng.uniform(2.5, 4.0), inset=1.0)

    return cb.finish()


def build_far_city(rng):
    """Horizon lointain (Y = 26..44) : clocher, grue en treillis, toits industriels, silhouettes variées."""
    cb = CityBuilder("FarCity")
    haze1 = cb.mat("haze1", (0.11, 0.15, 0.22), 0.92)
    haze2 = cb.mat("haze2", (0.08, 0.11, 0.18), 0.94)
    crane = cb.mat("crane", (0.14, 0.15, 0.18), 0.55, 0.5)
    beacon = cb.mat("beacon", (0.95, 0.22, 0.18), 0.2, 0.0, emit=2.6)
    clock = cb.mat("clock", (0.85, 0.72, 0.48), 0.4, 0.0, emit=0.95)
    spec = cb.mat("spec", (0.90, 0.68, 0.36), 0.4, 0.0, emit=0.7)

    # Silhouettes urbaines lointaines irrégulières (pas de tours copiées !)
    x = -80.0
    for i in range(18):
        w = rng.uniform(6.5, 12.0)
        h = rng.uniform(15.0, 29.0)
        y = rng.uniform(28.0, 40.0)
        mat = haze1 if y < 34.0 else haze2
        cx = x + w * 0.5
        cb.box(mat, cx, y, h * 0.5, w, 6.0, h)
        if i % 3 == 0:
            # Toit en dents de scie (atelier industriel)
            for k in range(3):
                cb.prism(mat, x + (k + 0.5) * (w / 3), y, h, w / 3, 6.0, 2.8, gable_x=False)
        elif i % 3 == 1:
            cb.mansard(mat, cx, y, h, w, 6.0, rng.uniform(2.5, 4.2), inset=1.1)
        else:
            cb.prism(mat, cx, y, h, w, 6.0, rng.uniform(2.5, 4.5), gable_x=True)
        # Quelques points de fenêtres très discrets au loin
        for _ in range(rng.randint(1, 4)):
            cb.box(spec, cx + rng.uniform(-w * 0.35, w * 0.35), y - 3.05, rng.uniform(9.0, h - 1.5), 0.65, 0.1, 1.0)
        x += w * 0.92

    # Repère 1 : Grand clocher d'église à flèche élancée & cadran lumineux discret (x ≈ +18)
    cb.box(haze1, 18.0, 31.0, 15.0, 6.2, 6.2, 30.0)
    cb.box(haze1, 18.0, 31.0, 32.0, 4.4, 4.4, 5.5)
    cb.cone(haze1, 18.0, 31.0, 34.6, 2.4, 0.15, 10.5, 8)
    cb.cone(clock, 18.0, 27.8, 25.5, 1.15, 1.15, 0.2, 14)

    # Repère 2 : Grue de chantier en treillis (x ≈ -26)
    gx, gy = -26.0, 30.0
    cb.box(crane, gx - 0.55, gy, 18.5, 0.18, 0.18, 37.0)
    cb.box(crane, gx + 0.55, gy, 18.5, 0.18, 0.18, 37.0)
    for kz in range(8, 36, 3):
        cb.box(crane, gx, gy, kz, 1.25, 0.16, 0.14)
    # Flèche horizontale + contrepoids + hauban + balise rouge
    cb.box(crane, gx + 5.5, gy, 35.5, 22.0, 0.55, 0.85)
    cb.box(crane, gx - 6.0, gy, 35.0, 3.2, 1.2, 1.4)
    cb.cone(crane, gx, gy, 35.8, 0.8, 0.1, 4.5, 4)
    cb.box(beacon, gx, gy - 0.3, 40.4, 0.45, 0.45, 0.45)
    cb.box(beacon, gx + 16.2, gy - 0.3, 36.1, 0.38, 0.38, 0.38)

    # Repère 3 : Château d'eau / coupole industrielle (x ≈ +54)
    cb.box(haze2, 54.0, 34.0, 12.0, 2.6, 2.6, 24.0)
    cb.cone(haze2, 54.0, 34.0, 23.5, 3.4, 3.8, 4.6, 12)
    cb.cone(haze2, 54.0, 34.0, 28.1, 3.9, 0.3, 2.2, 12)

    return cb.finish()


def setup_lights_and_camera():
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 16
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 3
    scene.render.film_transparent = True
    scene.view_settings.view_transform = "Standard"

    # Ciel nuit bleu ardoise très discret pour l'éclairage ambiant
    world = bpy.data.worlds.new("NightWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.045, 0.075, 0.14, 1.0)
    bg.inputs["Strength"].default_value = 0.85

    # Lune bleutée directionnelle (alignée avec AMBIANCES.rue.night.moon : [0.5, 0.42, 0.76])
    moon_data = bpy.data.lights.new("Moon", "SUN")
    moon_data.color = (0.66, 0.78, 1.0)
    moon_data.energy = 2.6
    moon_data.angle = math.radians(2.5)
    moon = bpy.data.objects.new("Moon", moon_data)
    moon.rotation_euler = (math.radians(42), math.radians(-22), math.radians(-35))
    scene.collection.objects.link(moon)

    # Doux rebond urbain chaud venant du bas (halo de la ville)
    fill_data = bpy.data.lights.new("CityBounce", "SUN")
    fill_data.color = (0.95, 0.68, 0.42)
    fill_data.energy = 0.42
    fill = bpy.data.objects.new("CityBounce", fill_data)
    fill.rotation_euler = (math.radians(118), 0.0, math.radians(15))
    scene.collection.objects.link(fill)

    # Caméra orthographique panoramique 4:1 (160 m de large × 40 m de haut)
    cam_data = bpy.data.cameras.new("OrthoCam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = 160.0
    cam_data.clip_start = 0.1
    cam_data.clip_end = 200.0
    cam = bpy.data.objects.new("OrthoCam", cam_data)
    cam.location = (0.0, -12.0, 23.0)
    cam.rotation_euler = (math.radians(90.0), 0.0, 0.0)
    scene.collection.objects.link(cam)
    scene.camera = cam
    return scene


def render_webp(scene, filepath, w, h, rgba=True, samples=16, quality=82):
    scene.render.resolution_x = w
    scene.render.resolution_y = h
    scene.render.resolution_percentage = 100
    scene.cycles.samples = samples
    scene.render.film_transparent = rgba
    scene.render.image_settings.file_format = "WEBP"
    scene.render.image_settings.color_mode = "RGBA" if rgba else "RGB"
    scene.render.image_settings.quality = quality
    scene.render.filepath = filepath
    bpy.ops.render.render(write_still=True)


def set_col_visible(name, visible):
    col = bpy.data.collections[name]
    col.hide_render = not visible
    for obj in col.objects:
        obj.hide_render = not visible


def main():
    clear_scene()
    rng = random.Random(202612)
    build_mid_city(rng)
    build_far_city(rng)
    scene = setup_lights_and_camera()

    # 1. Mi-distance couleur (1024x256 RGBA)
    set_col_visible("MidCity", True)
    set_col_visible("FarCity", False)
    render_webp(scene, os.path.join(OUT_DIR, "ville_mid_col.webp"), 1024, 256, rgba=True, samples=16, quality=82)

    # 2. Horizon lointain couleur (1024x256 RGBA)
    set_col_visible("MidCity", False)
    set_col_visible("FarCity", True)
    render_webp(scene, os.path.join(OUT_DIR, "ville_far_col.webp"), 1024, 256, rgba=True, samples=12, quality=80)

    # 3. Version unifiée cran bas (512x128 RGBA)
    set_col_visible("MidCity", True)
    set_col_visible("FarCity", True)
    render_webp(scene, os.path.join(OUT_DIR, "ville_basse_col.webp"), 512, 128, rgba=True, samples=12, quality=78)

    # 4. Passe Normale écran + Profondeur (RGB, sans bruit, 1 sample) pour la mi-distance
    set_col_visible("MidCity", True)
    set_col_visible("FarCity", False)
    nd_mat = make_nd_material(1.0, 17.5)
    bpy.context.view_layer.material_override = nd_mat
    scene.view_settings.view_transform = "Raw"
    # Fond neutre (normal=(0,0,1), depth=1) pour éviter tout frangeage sur les bords alpha
    scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.5, 0.5, 1.0, 1.0)
    scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0
    render_webp(scene, os.path.join(OUT_DIR, "ville_mid_nd.webp"), 1024, 256, rgba=False, samples=1, quality=84)

    for f in sorted(os.listdir(OUT_DIR)):
        p = os.path.join(OUT_DIR, f)
        print(f"BAKED {f}: {os.path.getsize(p)} bytes")


if __name__ == "__main__":
    main()
