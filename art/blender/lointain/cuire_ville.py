"""
Cuisson Blender 5.2 haute finesse (2048x512 / 1024x256) d'une ville nocturne européenne très détaillée
pour le lointain de TheHeist (rue de nuit).
Produit quatre textures WebP externes (sans blob: ni WASM, conformes CSP, budget ≤ 600 Ko haute / ≤ 150 Ko basse) :
  - ville_mid_col.webp   (2048x512 RGBA) : mi-distance très détaillée (corniches, volets, balcons, gouttières,
                                           antennes, linge, verrières, enseignes éteintes, reflets de lune sur toits)
  - ville_mid_nd.webp    (2048x512 RGB)  : R/G = normale écran, B = profondeur normalisée (parallaxe + relief lunaire)
  - ville_far_col.webp   (2048x512 RGBA) : horizon lointain (clocher à cadran vertical, grue treillis, usines, verrières)
  - ville_basse_col.webp (1024x256 RGBA) : version unifiée nette pour le cran bas (sans maquette 3D plate)
"""
import math
import os
import random
import sys
import bpy
import bmesh
from mathutils import Matrix

OUT_DIR = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else "/atelier/sortie/lointain"
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, color, rough=0.82, metal=0.0, emit=0.0, emit_col=None, spec=0.5):
    m = bpy.data.materials.new(name)
    nt = m.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = spec
    if emit > 0.0:
        ec = emit_col if emit_col is not None else color
        bsdf.inputs["Emission Color"].default_value = (*ec, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emit
    return m


def make_nd_material(y_min, y_max):
    """Passe sans bruit : R=NormalX, G=NormalZ(up), B=Profondeur normalisée [y_min..y_max]."""
    m = bpy.data.materials.new("MAT_ND")
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emit = nt.nodes.new("ShaderNodeEmission")
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    sep_n = nt.nodes.new("ShaderNodeSeparateXYZ")
    sep_p = nt.nodes.new("ShaderNodeSeparateXYZ")
    comb = nt.nodes.new("ShaderNodeCombineXYZ")

    nx = nt.nodes.new("ShaderNodeMapRange")
    nx.inputs["From Min"].default_value = -1.0
    nx.inputs["From Max"].default_value = 1.0
    nz = nt.nodes.new("ShaderNodeMapRange")
    nz.inputs["From Min"].default_value = -1.0
    nz.inputs["From Max"].default_value = 1.0
    dp = nt.nodes.new("ShaderNodeMapRange")
    dp.clamp = True
    dp.inputs["From Min"].default_value = y_min
    dp.inputs["From Max"].default_value = y_max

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

    def mat(self, key, color, rough=0.82, metal=0.0, emit=0.0, spec=0.5):
        if key not in self.mats:
            self.mats[key] = make_mat(f"{self.col.name}_{key}", color, rough, metal, emit, spec=spec)
        return key

    def bm(self, key):
        if key not in self.bms:
            self.bms[key] = bmesh.new()
        return self.bms[key]

    def box(self, key, cx, cy, cz, sx, sy, sz, rot_z=0.0, rot_x=0.0):
        m = Matrix.Translation((cx, cy, cz)) @ Matrix.Rotation(rot_z, 4, "Z") @ Matrix.Rotation(rot_x, 4, "X") @ Matrix.Diagonal((sx, sy, sz, 1.0))
        bmesh.ops.create_cube(self.bm(key), size=1.0, matrix=m)

    def prism(self, key, cx, cy, z0, sx, sy, h, gable_x=True):
        bm = self.bm(key)
        hx, hy = sx * 0.5, sy * 0.5
        if gable_x:
            v = [
                bm.verts.new((cx - hx, cy - hy, z0)), bm.verts.new((cx + hx, cy - hy, z0)),
                bm.verts.new((cx + hx, cy + hy, z0)), bm.verts.new((cx - hx, cy + hy, z0)),
                bm.verts.new((cx - hx, cy, z0 + h)), bm.verts.new((cx + hx, cy, z0 + h)),
            ]
            faces = [(0, 1, 5, 4), (2, 3, 4, 5), (0, 4, 3), (1, 2, 5), (0, 3, 2, 1)]
        else:
            v = [
                bm.verts.new((cx - hx, cy - hy, z0)), bm.verts.new((cx + hx, cy - hy, z0)),
                bm.verts.new((cx + hx, cy + hy, z0)), bm.verts.new((cx - hx, cy + hy, z0)),
                bm.verts.new((cx, cy - hy, z0 + h)), bm.verts.new((cx, cy + hy, z0 + h)),
            ]
            faces = [(0, 4, 5, 3), (1, 2, 5, 4), (0, 1, 4), (2, 3, 5), (0, 3, 2, 1)]
        for f in faces:
            bm.faces.new([v[i] for i in f])

    def mansard(self, key, cx, cy, z0, sx, sy, h, inset=0.95):
        bm = self.bm(key)
        hx, hy = sx * 0.5, sy * 0.5
        ix, iy = max(0.3, hx - inset), max(0.3, hy - inset)
        v = [
            bm.verts.new((cx - hx, cy - hy, z0)), bm.verts.new((cx + hx, cy - hy, z0)),
            bm.verts.new((cx + hx, cy + hy, z0)), bm.verts.new((cx - hx, cy + hy, z0)),
            bm.verts.new((cx - ix, cy - iy, z0 + h)), bm.verts.new((cx + ix, cy - iy, z0 + h)),
            bm.verts.new((cx + ix, cy + iy, z0 + h)), bm.verts.new((cx - ix, cy + iy, z0 + h)),
        ]
        for f in [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7), (0, 3, 2, 1)]:
            bm.faces.new([v[i] for i in f])

    def cone(self, key, cx, cy, z0, r0, r1, h, segs=10, rot_x=0.0):
        m = Matrix.Translation((cx, cy, z0 + h * 0.5)) @ Matrix.Rotation(rot_x, 4, "X")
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
    """28 immeubles très détaillés (période 160 m sans couture) : corniches, volets, balcons, gouttières, antennes, linge, verrières, enseignes éteintes, reflets de lune sur toits."""
    cb = CityBuilder("MidCity")
    wall_pal = [
        cb.mat("stone_cream", (0.31, 0.30, 0.29), 0.85),
        cb.mat("stone_warm", (0.36, 0.32, 0.27), 0.84),
        cb.mat("brick_red", (0.29, 0.17, 0.15), 0.88),
        cb.mat("brick_dark", (0.21, 0.16, 0.17), 0.88),
        cb.mat("plaster_blue", (0.24, 0.29, 0.34), 0.84),
        cb.mat("plaster_ochre", (0.34, 0.27, 0.21), 0.85),
    ]
    # Toitures avec rugosité basse pour accrocher les reflets bleutés de la lune !
    roof_pal = [
        cb.mat("zinc_moon", (0.16, 0.20, 0.27), rough=0.22, metal=0.68, spec=0.85),
        cb.mat("slate_wet", (0.11, 0.14, 0.20), rough=0.26, metal=0.18, spec=0.80),
        cb.mat("tile_night", (0.22, 0.13, 0.12), rough=0.58, metal=0.0, spec=0.45),
    ]
    shutter_pal = [
        cb.mat("sh_sage", (0.16, 0.24, 0.20), 0.78),
        cb.mat("sh_petrol", (0.11, 0.20, 0.28), 0.78),
        cb.mat("sh_slate", (0.17, 0.19, 0.23), 0.78),
        cb.mat("sh_rust", (0.26, 0.15, 0.13), 0.78),
    ]
    trim = cb.mat("trim", (0.40, 0.39, 0.37), 0.75)
    gutter = cb.mat("gutter", (0.24, 0.27, 0.33), rough=0.28, metal=0.75)
    iron = cb.mat("iron", (0.06, 0.07, 0.09), rough=0.35, metal=0.82)
    chim = cb.mat("chim", (0.25, 0.15, 0.13), 0.86)
    pot = cb.mat("pot", (0.34, 0.19, 0.14), 0.82)
    sign_off = cb.mat("sign_off", (0.09, 0.12, 0.16), rough=0.32, metal=0.45)
    sign_frame = cb.mat("sign_frame", (0.26, 0.22, 0.17), rough=0.4, metal=0.65)
    glass_roof = cb.mat("glass_roof", (0.14, 0.22, 0.32), rough=0.10, metal=0.25, spec=0.95)
    dark_win = cb.mat("win_off", (0.035, 0.055, 0.095), rough=0.12, metal=0.15, spec=0.9)
    # Fenêtres allumées : quelques-unes seulement (~18 %), nuances subtiles
    lit_wins = [
        cb.mat("win_w1", (0.95, 0.70, 0.38), 0.4, 0.0, emit=1.15),
        cb.mat("win_w2", (0.84, 0.56, 0.28), 0.4, 0.0, emit=0.75),
        cb.mat("win_p1", (0.78, 0.80, 0.82), 0.4, 0.0, emit=0.58),
        cb.mat("win_tv", (0.44, 0.62, 0.86), 0.4, 0.0, emit=0.65),
    ]
    cloth_pal = [
        cb.mat("cl1", (0.46, 0.45, 0.42), 0.92),
        cb.mat("cl2", (0.34, 0.40, 0.48), 0.92),
        cb.mat("cl3", (0.42, 0.26, 0.24), 0.92),
    ]

    widths = [rng.uniform(4.8, 7.8) for _ in range(26)]
    scale = 160.0 / sum(widths)
    widths = [w * scale for w in widths]

    x = -80.0
    prev_w = prev_r = -1
    for i, w in enumerate(widths):
        cx = x + w * 0.5
        wi = rng.choice([k for k in range(len(wall_pal)) if k != prev_w])
        ri = rng.choice([k for k in range(len(roof_pal)) if k != prev_r])
        prev_w, prev_r = wi, ri
        wmat, rmat = wall_pal[wi], roof_pal[ri]
        smat = shutter_pal[(i + wi) % len(shutter_pal)]

        h = rng.uniform(11.0, 21.5)
        depth = rng.uniform(6.2, 10.8)
        y_front = rng.uniform(1.4, 5.8)
        cy = y_front + depth * 0.5
        is_loft = (i % 5 == 3)

        # Corps principal + chaînages d'angle + corniches moulurées + gouttières & descentes zinc
        cb.box(wmat, cx, cy, h * 0.5, w - 0.1, depth, h)
        for s in (-1, 1):
            cb.box(trim, cx + s * (w * 0.5 - 0.2), y_front - 0.05, h * 0.5, 0.34, 0.14, h)
        # Corniche double débordante + chéneau zinc (accroche la lune)
        cb.box(trim, cx, y_front - 0.18, h - 0.16, w + 0.12, 0.42, 0.30)
        cb.box(gutter, cx, y_front - 0.40, h + 0.04, w + 0.16, 0.16, 0.14)
        cb.box(gutter, x + 0.18, y_front - 0.16, h * 0.5, 0.10, 0.10, h) # Descente d'eau verticale

        # Enseignes éteintes en façade basse (boutiques / hôtels / ateliers fermés la nuit)
        if i % 3 == 0:
            cb.box(sign_frame, cx, y_front - 0.16, 4.4, w * 0.62, 0.16, 0.92)
            cb.box(sign_off, cx, y_front - 0.25, 4.4, w * 0.56, 0.04, 0.74)
        elif i % 4 == 1:
            # Enseigne drapeau perpendiculaire en fer forgé
            cb.box(iron, x + w - 0.2, y_front - 0.45, 7.6, 0.05, 0.85, 0.05)
            cb.box(sign_off, x + w - 0.2, y_front - 0.55, 7.1, 0.06, 0.58, 0.72)

        floors = max(3, int(h // 3.0))
        for fl in range(1, floors):
            fz = fl * 3.0
            if fl == 1 or fl == floors - 1:
                cb.box(trim, cx, y_front - 0.10, fz, w + 0.04, 0.22, 0.16)

        if is_loft:
            # Atelier à grandes verrières métalliques divisées en petits carreaux
            for fl in range(1, floors):
                fz = fl * 3.0 + 1.5
                for side in (-0.26, 0.26):
                    wx = cx + side * w
                    vw = w * 0.38
                    cb.box(iron, wx, y_front - 0.06, fz, vw + 0.12, 0.16, 2.05)
                    wm = rng.choice(lit_wins) if rng.random() < 0.20 else dark_win
                    cb.box(wm, wx, y_front - 0.03, fz, vw, 0.06, 1.92)
                    for k in range(1, 4):
                        cb.box(iron, wx - vw * 0.5 + vw * k / 4, y_front - 0.09, fz, 0.04, 0.04, 1.92)
                    cb.box(iron, wx, y_front - 0.09, fz + 0.1, vw, 0.04, 0.04)
        else:
            cols = max(2, int((w - 1.1) // 1.65))
            for fl in range(1, floors):
                fz = fl * 3.0 + 1.5
                has_balc = (fl == floors - 1 or (fl == 2 and i % 2 == 0))
                if has_balc:
                    bw = w - 0.65
                    cb.box(trim, cx, y_front - 0.36, fl * 3.0 + 0.14, bw, 0.72, 0.14)
                    cb.box(iron, cx, y_front - 0.68, fl * 3.0 + 0.92, bw, 0.06, 0.06)
                    # Barreaux de garde-corps fer forgé
                    n_bars = max(6, int(bw / 0.38))
                    for b in range(n_bars + 1):
                        bx = cx - bw * 0.5 + bw * b / n_bars
                        cb.box(iron, bx, y_front - 0.68, fl * 3.0 + 0.54, 0.04, 0.04, 0.74)
                for c in range(cols):
                    wx = x + (c + 0.5) * (w / cols)
                    # Encadrement + linteau + appui + volets ouverts + vitre
                    cb.box(trim, wx, y_front - 0.06, fz - 0.80, 1.06, 0.22, 0.12)
                    cb.box(trim, wx, y_front - 0.05, fz + 0.82, 1.08, 0.16, 0.14)
                    wm = rng.choice(lit_wins) if rng.random() < 0.18 else dark_win
                    cb.box(wm, wx, y_front - 0.02, fz, 0.84, 0.06, 1.46)
                    cb.box(iron, wx, y_front - 0.07, fz, 0.05, 0.04, 1.46)
                    cb.box(iron, wx, y_front - 0.07, fz + 0.18, 0.84, 0.04, 0.05)
                    # Volets ouverts de chaque côté (sur ~70 % des fenêtres)
                    if (c + fl + i) % 3 != 0:
                        for s in (-1, 1):
                            cb.box(smat, wx + s * 0.58, y_front - 0.08, fz, 0.30, 0.07, 1.46)

        # Toiture riche : mansarde à lucarnes zinc, deux pans, pignon crénelé, verrière d'atelier
        style = 3 if is_loft else (i % 3)
        if style == 0:
            rh = rng.uniform(2.5, 3.6)
            cb.mansard(rmat, cx, cy, h, w - 0.08, depth, rh, inset=0.95)
            # Faîtage zinc brillant sous la lune
            cb.box(gutter, cx, cy - depth * 0.5 + 0.95, h + rh + 0.05, w - 1.9, 0.14, 0.14)
            dcols = max(1, int((w - 1.2) // 2.1))
            for c in range(dcols):
                dx = x + (c + 0.5) * (w / dcols)
                cb.box(trim, dx, y_front + 0.52, h + rh * 0.44, 0.98, 1.1, 1.50)
                cb.box(rmat, dx, y_front + 0.50, h + rh * 0.44 + 0.82, 1.18, 1.26, 0.18)
                dm = rng.choice(lit_wins) if rng.random() < 0.22 else dark_win
                cb.box(dm, dx, y_front - 0.03, h + rh * 0.42, 0.64, 0.06, 0.96)
            top_z = h + rh
        elif style == 1:
            rh = rng.uniform(2.6, 4.0)
            cb.prism(rmat, cx, cy, h, w - 0.08, depth, rh, gable_x=True)
            cb.box(gutter, cx, cy, h + rh + 0.05, w - 0.1, 0.16, 0.16)
            # Velux / verrière de toit vitrée qui reflète la lune
            cb.box(iron, cx + rng.uniform(-w * 0.2, w * 0.2), y_front + depth * 0.25, h + rh * 0.48, 1.4, 1.1, 0.16, rot_x=0.55)
            cb.box(glass_roof, cx + rng.uniform(-w * 0.2, w * 0.2), y_front + depth * 0.25, h + rh * 0.52, 1.25, 0.95, 0.08, rot_x=0.55)
            top_z = h + rh
        elif style == 2:
            rh = rng.uniform(2.8, 4.2)
            cb.prism(rmat, cx, cy, h, w - 0.08, depth, rh, gable_x=False)
            for st in range(4):
                cb.box(wmat, cx, y_front + 0.15, h + 0.45 + st * 0.85, (w - 0.35) * (1.0 - st * 0.22), 0.38, 0.92)
                cb.box(trim, cx, y_front + 0.12, h + 0.92 + st * 0.85, (w - 0.3) * (1.0 - st * 0.22), 0.44, 0.10)
            top_z = h + rh
        else:
            # Toit d'atelier avec grande verrière vitrée (lanterneau) + citerne bois sur pieds
            rh = 1.1
            cb.mansard(rmat, cx, cy, h, w - 0.08, depth, rh, inset=0.6)
            cb.box(trim, cx - w * 0.15, cy, h + rh + 0.45, w * 0.48, 2.2, 0.9)
            cb.prism(glass_roof, cx - w * 0.15, cy, h + rh + 0.9, w * 0.52, 2.4, 1.1, gable_x=True)
            # Citerne cylindrique sur pilotis
            cb.cone(chim, cx + w * 0.24, cy + 0.6, h + rh + 0.9, 0.78, 0.78, 1.4, 10)
            cb.cone(rmat, cx + w * 0.24, cy + 0.6, h + rh + 2.3, 0.88, 0.08, 0.55, 10)
            for dx in (-0.45, 0.45):
                cb.box(iron, cx + w * 0.24 + dx, cy + 0.6, h + rh + 0.45, 0.1, 0.1, 0.9)
            top_z = h + rh + 1.8

        # Cheminées brique + rangées de mitrons terre cuite
        for _ in range(rng.randint(1, 3)):
            chx = cx + rng.uniform(-w * 0.34, w * 0.34)
            chy = y_front + rng.uniform(1.1, depth * 0.65)
            chh = rng.uniform(1.4, 2.8)
            chw = rng.uniform(0.65, 1.25)
            cb.box(chim, chx, chy, top_z - 0.4 + chh * 0.5, chw, 0.55, chh)
            cb.box(trim, chx, chy, top_z - 0.4 + chh, chw + 0.12, 0.65, 0.10)
            n_pots = max(2, int(chw / 0.36))
            for pk in range(n_pots):
                px = chx - chw * 0.32 + (chw * 0.64) * (pk / max(1, n_pots - 1))
                cb.cone(pot, px, chy, top_z - 0.35 + chh, 0.11, 0.085, 0.44, 6)

        # Antennes TV râteaux + mâts radio
        if i % 2 == 0:
            ax = cx + rng.uniform(-w * 0.28, w * 0.28)
            ay = y_front + rng.uniform(1.2, 2.8)
            cb.box(iron, ax, ay, top_z + 1.7, 0.055, 0.055, 3.6)
            cb.box(iron, ax, ay, top_z + 3.0, 1.85, 0.045, 0.045)
            cb.box(iron, ax, ay, top_z + 2.5, 1.35, 0.045, 0.045)
            cb.box(iron, ax, ay, top_z + 2.0, 0.95, 0.045, 0.045)

        # Cordes à linge tendues entre toits/balcons voisins
        if i % 4 == 2 and i < len(widths) - 1:
            lx = x + w
            cb.box(iron, lx, y_front + 0.9, h + 0.55, 2.2, 0.03, 0.03)
            for k in range(5):
                cb.box(cloth_pal[(k + i) % 3], lx - 0.85 + k * 0.42, y_front + 0.9, h + 0.22 - abs(k - 2) * 0.04, 0.28, 0.05, 0.56)

        x += w

    # Deuxième rangée décalée derrière (Y = 10..17) : pignons, dômes, verrières, reflets lunaires
    for j in range(14):
        bx = -75.0 + j * 11.8 + rng.uniform(-1.2, 1.2)
        bw = rng.uniform(7.5, 11.2)
        bh = rng.uniform(16.5, 25.5)
        by = rng.uniform(10.8, 15.8)
        cb.box(wall_pal[(j * 2 + 1) % len(wall_pal)], bx, by, bh * 0.5, bw, 7.0, bh)
        rm = roof_pal[j % len(roof_pal)]
        if j % 3 == 0:
            cb.mansard(rm, bx, by, bh, bw, 7.0, rng.uniform(2.6, 3.8), inset=1.0)
        elif j % 3 == 1:
            cb.prism(rm, bx, by, bh, bw, 7.0, rng.uniform(2.8, 4.2), gable_x=True)
        else:
            cb.box(rm, bx, by, bh + 1.0, bw * 0.72, 5.2, 2.0)
            cb.prism(glass_roof, bx, by, bh + 2.0, bw * 0.60, 3.2, 1.4, gable_x=True)
        for _ in range(rng.randint(1, 2)):
            cb.box(chim, bx + rng.uniform(-bw * 0.3, bw * 0.3), by - 1.5, bh + 3.6, 0.75, 0.55, 2.2)

    return cb.finish()


def build_far_city(rng):
    """Horizon lointain (Y = 26..44) : clocher à cadran vertical, grue treillis détaillée, toits industriels & coupole."""
    cb = CityBuilder("FarCity")
    haze1 = cb.mat("haze1", (0.12, 0.16, 0.24), rough=0.88)
    haze2 = cb.mat("haze2", (0.09, 0.13, 0.20), rough=0.90)
    roof_glint = cb.mat("far_zinc", (0.14, 0.19, 0.28), rough=0.25, metal=0.60, spec=0.85)
    crane = cb.mat("crane", (0.14, 0.16, 0.20), rough=0.45, metal=0.65)
    beacon = cb.mat("beacon", (0.95, 0.22, 0.18), 0.2, 0.0, emit=2.6)
    clock = cb.mat("clock", (0.88, 0.74, 0.48), 0.3, 0.0, emit=1.0)
    spec = cb.mat("spec", (0.90, 0.68, 0.36), 0.4, 0.0, emit=0.65)

    x = -80.0
    for i in range(20):
        w = rng.uniform(6.2, 11.2)
        h = rng.uniform(14.0, 27.5)
        y = rng.uniform(28.0, 40.0)
        mat = haze1 if y < 34.0 else haze2
        cx = x + w * 0.5
        cb.box(mat, cx, y, h * 0.5, w, 6.0, h)
        if i % 4 == 0:
            for k in range(3):
                cb.prism(roof_glint, x + (k + 0.5) * (w / 3), y, h, w / 3, 6.0, 2.8, gable_x=False)
        elif i % 4 == 1:
            cb.mansard(roof_glint, cx, y, h, w, 6.0, rng.uniform(2.5, 4.0), inset=1.1)
        elif i % 4 == 2:
            cb.prism(roof_glint, cx, y, h, w, 6.0, rng.uniform(2.6, 4.2), gable_x=True)
        else:
            # Coupole / verrière lointaine
            cb.cone(roof_glint, cx, y, h, w * 0.36, w * 0.12, 3.6, 10)
        for _ in range(rng.randint(1, 3)):
            cb.box(spec, cx + rng.uniform(-w * 0.35, w * 0.35), y - 3.05, rng.uniform(9.0, h - 1.5), 0.6, 0.1, 0.95)
        x += w * 0.88

    # Repère 1 : Clocher d'église à flèche élancée & cadran VERTICAL bien face à la caméra (marge en haut)
    cb.box(haze1, 18.0, 31.0, 13.5, 6.0, 6.0, 27.0)
    cb.box(haze1, 18.0, 31.0, 29.2, 4.2, 4.2, 5.0)
    cb.cone(roof_glint, 18.0, 31.0, 31.7, 2.3, 0.14, 9.2, 8)
    cb.cone(clock, 18.0, 27.95, 22.8, 1.2, 1.2, 0.18, 16, rot_x=math.pi / 2)

    # Repère 2 : Grue de chantier en treillis détaillée (x ≈ -26)
    gx, gy = -26.0, 30.0
    cb.box(crane, gx - 0.55, gy, 17.5, 0.18, 0.18, 35.0)
    cb.box(crane, gx + 0.55, gy, 17.5, 0.18, 0.18, 35.0)
    for kz in range(8, 35, 2):
        cb.box(crane, gx, gy, kz, 1.25, 0.16, 0.12)
    cb.box(crane, gx + 5.5, gy, 34.2, 22.0, 0.55, 0.82)
    cb.box(crane, gx - 6.0, gy, 33.8, 3.2, 1.2, 1.35)
    cb.cone(crane, gx, gy, 34.5, 0.8, 0.1, 4.2, 4)
    cb.box(beacon, gx, gy - 0.3, 38.8, 0.42, 0.42, 0.42)
    cb.box(beacon, gx + 16.2, gy - 0.3, 34.8, 0.36, 0.36, 0.36)

    # Repère 3 : Château d'eau / grande cheminée industrielle (x ≈ +54)
    cb.box(haze2, 54.0, 34.0, 12.0, 2.4, 2.4, 24.0)
    cb.cone(roof_glint, 54.0, 34.0, 23.5, 3.3, 3.7, 4.4, 12)
    cb.cone(roof_glint, 54.0, 34.0, 27.9, 3.8, 0.25, 2.1, 12)

    return cb.finish()


def setup_lights_and_camera():
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 3
    scene.render.film_transparent = True
    scene.view_settings.view_transform = "Standard"

    world = bpy.data.worlds.new("NightWorld")
    scene.world = world
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.055, 0.088, 0.16, 1.0)
    bg.inputs["Strength"].default_value = 0.95

    # Lune bleutée directionnelle sculptant les pans de toits & reflets spéculaires sur le zinc
    moon_data = bpy.data.lights.new("Moon", "SUN")
    moon_data.color = (0.68, 0.80, 1.0)
    moon_data.energy = 3.2
    moon_data.angle = math.radians(2.0)
    moon = bpy.data.objects.new("Moon", moon_data)
    moon.rotation_euler = (math.radians(40), math.radians(-24), math.radians(-35))
    scene.collection.objects.link(moon)

    # Doux rebond chaud de la ville venant du bas
    fill_data = bpy.data.lights.new("CityBounce", "SUN")
    fill_data.color = (0.95, 0.68, 0.42)
    fill_data.energy = 0.55
    fill = bpy.data.objects.new("CityBounce", fill_data)
    fill.rotation_euler = (math.radians(118), 0.0, math.radians(15))
    scene.collection.objects.link(fill)

    # Caméra orthographique panoramique 4:1 (160 m × 40 m, marge en haut pour le clocher)
    cam_data = bpy.data.cameras.new("OrthoCam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = 160.0
    cam_data.clip_start = 0.1
    cam_data.clip_end = 200.0
    cam = bpy.data.objects.new("OrthoCam", cam_data)
    cam.location = (0.0, -12.0, 23.5)
    cam.rotation_euler = (math.radians(90.0), 0.0, 0.0)
    scene.collection.objects.link(cam)
    scene.camera = cam
    return scene


def render_webp(scene, filepath, w, h, rgba=True, samples=24, quality=86):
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

    # 1. Mi-distance haute définition (2048x512 RGBA)
    set_col_visible("MidCity", True)
    set_col_visible("FarCity", False)
    render_webp(scene, os.path.join(OUT_DIR, "ville_mid_col.webp"), 2048, 512, rgba=True, samples=24, quality=88)

    # 2. Horizon lointain haute définition (2048x512 RGBA)
    set_col_visible("MidCity", False)
    set_col_visible("FarCity", True)
    render_webp(scene, os.path.join(OUT_DIR, "ville_far_col.webp"), 2048, 512, rgba=True, samples=16, quality=86)

    # 3. Version unifiée cran bas (1024x256 RGBA — nette, zéro maquette 3D plate)
    set_col_visible("MidCity", True)
    set_col_visible("FarCity", True)
    render_webp(scene, os.path.join(OUT_DIR, "ville_basse_col.webp"), 1024, 256, rgba=True, samples=16, quality=84)

    # 4. Passe Normale écran + Profondeur (2048x512 RGB, sans bruit, 1 sample)
    set_col_visible("MidCity", True)
    set_col_visible("FarCity", False)
    nd_mat = make_nd_material(1.0, 17.5)
    bpy.context.view_layer.material_override = nd_mat
    scene.view_settings.view_transform = "Raw"
    scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.5, 0.5, 1.0, 1.0)
    scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0
    render_webp(scene, os.path.join(OUT_DIR, "ville_mid_nd.webp"), 2048, 512, rgba=False, samples=1, quality=86)

    total_high = 0
    for f in sorted(os.listdir(OUT_DIR)):
        p = os.path.join(OUT_DIR, f)
        sz = os.path.getsize(p)
        if f != "ville_basse_col.webp":
            total_high += sz
        print(f"BAKED {f}: {sz} bytes ({sz/1024:.1f} Ko)")
    print(f"TOTAL_HIGH_WEBP: {total_high} bytes ({total_high/1024:.1f} Ko)")


if __name__ == "__main__":
    main()
