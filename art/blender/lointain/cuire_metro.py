"""
Cuisson Blender 5.2 (Cycles CPU) d'une travée de tunnel de métro souterrain pour le lointain de TheHeist.
Génère trois textures WebP externes sans couture en U (répétables à l'infini par GL_REPEAT) :
  - tunnel_col.webp       (1024x512 RGB sRGB) : voûte en voussoirs de béton, arcs métalliques rivetés,
                                                chemins de câbles, carrelage bas souillé, niches, veilleuses froides
  - tunnel_nd.webp        (1024x512 RGB lin)  : R/G = normale tangente, B = relief (hauteur normalisée)
  - tunnel_basse_col.webp (512x256 RGB sRGB)  : version légère pour le cran bas

Convention UV :
  - U [0..1] : 12 m de longueur de tunnel (bouclage parfait en X sur [-6..+6])
  - V [0..1] : développé de l'arche, du bas gauche (0) → piédroit gauche → clé de voûte (0.5) → piédroit droit → bas droit (1)
"""
import math
import os
import random
import sys
import bpy
import bmesh

OUT_DIR = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else "/atelier/sortie/lointain"
os.makedirs(OUT_DIR, exist_ok=True)

TILE_LEN = 12.0   # X in [-6, +6] (bouclage parfait)
ARCH_H = 6.0      # Z in [0, 6] (développé de la paroi et voûte : 0=bas gauche, 3=clé de voûte, 6=bas droit)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, color, rough=0.82, metal=0.0, emit=0.0, emit_col=None, spec=0.45):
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


def add_box(bm, cx, cy, cz, sx, sy, sz, mat_idx=0):
    res = bmesh.ops.create_cube(bm, size=1.0)
    for v in res["verts"]:
        v.co.x = v.co.x * sx + cx
        v.co.y = v.co.y * sy + cy
        v.co.z = v.co.z * sz + cz
    for f in bm.faces:
        if all(v in res["verts"] for v in f.verts):
            f.material_index = mat_idx


def add_box_tiled(bm, cx, cy, cz, sx, sy, sz, mat_idx=0):
    """Pose un volume avec bouclage exact en X (-6..+6) pour garantir zéro couture."""
    add_box(bm, cx, cy, cz, sx, sy, sz, mat_idx)
    if cx - sx * 0.5 < -TILE_LEN * 0.5:
        add_box(bm, cx + TILE_LEN, cy, cz, sx, sy, sz, mat_idx)
    if cx + sx * 0.5 > TILE_LEN * 0.5:
        add_box(bm, cx - TILE_LEN, cy, cz, sx, sy, sz, mat_idx)


def build_tunnel_strip():
    rng = random.Random(20261225)
    mats = [
        make_mat("concrete_dark", (0.14, 0.16, 0.18), rough=0.92),       # 0 fond béton sombre
        make_mat("concrete_mid", (0.21, 0.24, 0.27), rough=0.88),        # 1 voussoir béton
        make_mat("concrete_damp", (0.11, 0.13, 0.15), rough=0.55, spec=0.7),  # 2 zone humide / coulure
        make_mat("steel_rib", (0.15, 0.18, 0.21), rough=0.48, metal=0.65),    # 3 arc métallique riveté
        make_mat("tile_dirty", (0.30, 0.34, 0.37), rough=0.42, spec=0.65),    # 4 bande carrelage sale
        make_mat("cable_black", (0.07, 0.08, 0.09), rough=0.55, metal=0.2),   # 5 câbles haute tension
        make_mat("cable_orange", (0.48, 0.22, 0.09), rough=0.55, metal=0.1),  # 6 gaine technique orange terne
        make_mat("rust_bracket", (0.24, 0.15, 0.11), rough=0.72, metal=0.45), # 7 collier / support rouillé
        make_mat("lamp_cold", (0.72, 0.90, 1.00), rough=0.2, emit=4.8, emit_col=(0.68, 0.88, 1.00)),  # 8 hublot de secours froid
        make_mat("lamp_amber", (0.95, 0.68, 0.36), rough=0.2, emit=3.2, emit_col=(0.98, 0.64, 0.28)), # 9 balise technique ambre
        make_mat("joint_deep", (0.05, 0.06, 0.07), rough=0.95),          # 10 joint creux noir
    ]

    mesh = bpy.data.meshes.new("TunnelStrip")
    obj = bpy.data.objects.new("TunnelStrip", mesh)
    bpy.context.collection.objects.link(obj)
    for m in mats:
        obj.data.materials.append(m)

    bm = bmesh.new()

    # Fond de paroi (Y = +0.55 : plus grand Y = plus loin de la caméra ortho placée en Y = -2)
    add_box(bm, 0.0, 0.56, ARCH_H * 0.5, TILE_LEN + 2.0, 0.12, ARCH_H + 0.6, 10)

    # 1. Voussoirs de béton en quinconce (8 travées de 1.5 m sur 12 m × 10 rangs sur 6 m)
    n_u = 8
    n_v = 10
    du = TILE_LEN / n_u
    dv = ARCH_H / n_v
    for iu in range(n_u):
        for iv in range(n_v):
            stagger = 0.5 * du if (iv % 2 == 1) else 0.0
            cx = -TILE_LEN * 0.5 + (iu + 0.5) * du + stagger
            if cx > TILE_LEN * 0.5:
                cx -= TILE_LEN
            cz = (iv + 0.5) * dv
            # Bande basse des deux piédroits (0.3..1.4 et 4.6..5.7) : carrelage vieilli / béton humide
            is_lower_wall = (0.35 <= cz <= 1.35) or (4.65 <= cz <= 5.65)
            is_crown = 2.2 <= cz <= 3.8
            if is_lower_wall and rng.random() < 0.62:
                mi = 4 if rng.random() < 0.55 else 2
            elif is_crown and rng.random() < 0.4:
                mi = 0
            else:
                mi = 1 if rng.random() < 0.65 else (2 if rng.random() < 0.5 else 0)
            depth = 0.46 + (rng.random() - 0.5) * 0.05
            add_box_tiled(bm, cx, depth, cz, du - 0.05, 0.14, dv - 0.045, mi)

    # 2. Quatre arcs porteurs métalliques / béton saillants tous les 3.0 m (X = -4.5, -1.5, +1.5, +4.5)
    for rx in (-4.5, -1.5, 1.5, 4.5):
        add_box_tiled(bm, rx, 0.30, ARCH_H * 0.5, 0.32, 0.24, ARCH_H + 0.4, 3)
        add_box_tiled(bm, rx, 0.20, ARCH_H * 0.5, 0.16, 0.12, ARCH_H + 0.4, 1)
        # Rivets / boulons le long de l'arc
        for k in range(14):
            rz = 0.2 + k * (ARCH_H - 0.4) / 13.0
            add_box_tiled(bm, rx - 0.10, 0.16, rz, 0.04, 0.05, 0.05, 7)
            add_box_tiled(bm, rx + 0.10, 0.16, rz, 0.04, 0.05, 0.05, 7)

    # 3. Chemins de câbles haute tension sur les deux piédroits (Z = 0.65..1.45 et Z = 4.55..5.35)
    for base_z, sign in ((0.72, 1.0), (5.28, -1.0)):
        for k, (off, thick, mi) in enumerate(((0.0, 0.075, 5), (0.14, 0.06, 5), (0.28, 0.055, 6), (0.42, 0.07, 5))):
            cz = base_z + sign * off
            add_box(bm, 0.0, 0.24, cz, TILE_LEN + 2.0, 0.08, thick, mi)
        # Colliers de fixation tous les 1.5 m
        for ix in range(8):
            bx = -TILE_LEN * 0.5 + (ix + 0.25) * 1.5
            add_box_tiled(bm, bx, 0.22, base_z + sign * 0.21, 0.07, 0.14, 0.54, 7)

    # 4. Tuyau de drainage / canalisation en clé de voûte (Z = 2.90..3.10) + boîtiers électriques
    add_box(bm, 0.0, 0.28, 3.00, TILE_LEN + 2.0, 0.09, 0.11, 3)
    for ix in (-3.0, 3.0):
        add_box_tiled(bm, ix, 0.24, 3.00, 0.12, 0.14, 0.22, 7)

    # 5. Niches de refuge sombres & boîtiers techniques sur piédroits
    for nx, nz in ((-3.0, 1.65), (3.0, 4.35)):
        add_box_tiled(bm, nx, 0.36, nz, 0.82, 0.26, 0.68, 3)
        add_box_tiled(bm, nx, 0.44, nz, 0.66, 0.16, 0.52, 10)
        add_box_tiled(bm, nx + 0.55, 0.26, nz, 0.22, 0.14, 0.32, 7)

    # 6. Hublots de secours froids (2 par cycle de 12 m, en quinconce sur les épaules de la voûte : Z = 2.05 et Z = 3.95)
    for lx, lz, lmat in ((-3.0, 2.08, 8), (3.0, 3.92, 8), (0.0, 1.62, 9)):
        add_box_tiled(bm, lx, 0.26, lz, 0.42, 0.12, 0.18, 3)
        add_box_tiled(bm, lx, 0.20, lz, 0.32, 0.07, 0.11, lmat)
        # Grille protectrice du hublot
        for dx in (-0.09, 0.0, 0.09):
            add_box_tiled(bm, lx + dx, 0.16, lz, 0.018, 0.03, 0.13, 3)

    # 7. Coulures d'humidité verticales subtiles
    for sx, sz, sh in ((-5.1, 2.4, 1.4), (-0.4, 3.6, 1.6), (2.2, 2.2, 1.2), (5.4, 3.9, 1.5)):
        add_box_tiled(bm, sx, 0.37, sz, 0.18, 0.02, sh, 2)

    bm.to_mesh(mesh)
    bm.free()
    return obj


def setup_lights():
    # Lumière ambiante froide très douce + spots doux près des hublots pour cuire un vrai relief de tunnel
    w = bpy.data.worlds.new("MetroWorld")
    bpy.context.scene.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.06, 0.09, 0.12, 1.0)
    bg.inputs["Strength"].default_value = 0.55

    # Lumière rasante bleutée venant du côté de la station pour sculpter les arcs et câbles
    ld = bpy.data.lights.new("Grazing", type="SUN")
    ld.energy = 1.45
    ld.color = (0.68, 0.84, 0.96)
    lo = bpy.data.objects.new("Grazing", ld)
    lo.rotation_euler = (math.radians(52), math.radians(-18), math.radians(-35))
    bpy.context.collection.objects.link(lo)

    for i, (lx, lz, col, en) in enumerate((
        (-3.0, 2.08, (0.65, 0.88, 1.0), 42.0),
        (3.0, 3.92, (0.65, 0.88, 1.0), 42.0),
        (0.0, 1.62, (1.0, 0.68, 0.34), 22.0),
    )):
        pl = bpy.data.lights.new(f"Bulkhead_{i}", type="POINT")
        pl.energy = en
        pl.color = col
        pl.shadow_soft_size = 0.25
        po = bpy.data.objects.new(f"Bulkhead_{i}", pl)
        po.location = (lx, -0.45, lz)
        bpy.context.collection.objects.link(po)


def setup_camera():
    cam_d = bpy.data.cameras.new("OrthoCam")
    cam_d.type = "ORTHO"
    cam_d.ortho_scale = TILE_LEN
    cam_o = bpy.data.objects.new("OrthoCam", cam_d)
    cam_o.location = (0.0, -3.0, ARCH_H * 0.5)
    cam_o.rotation_euler = (math.radians(90), 0.0, 0.0)
    bpy.context.collection.objects.link(cam_o)
    bpy.context.scene.camera = cam_o


def render_to(path, w, h, samples, color_mode="RGB", quality=84, linear=False):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = samples
    sc.cycles.use_denoising = (samples >= 16)
    sc.render.resolution_x = w
    sc.render.resolution_y = h
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = False
    sc.render.image_settings.file_format = "WEBP"
    sc.render.image_settings.color_mode = color_mode
    sc.render.image_settings.quality = quality
    sc.view_settings.view_transform = "Raw" if linear else "Standard"
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


def main():
    clear_scene()
    obj = build_tunnel_strip()
    setup_lights()
    setup_camera()

    render_to(os.path.join(OUT_DIR, "tunnel_col.webp"), 1024, 512, samples=24, quality=84, linear=False)
    render_to(os.path.join(OUT_DIR, "tunnel_basse_col.webp"), 512, 256, samples=16, quality=78, linear=False)

    # Passe normale + relief (sans bruit, 1 sample)
    nd_mat = make_nd_material(0.14, 0.56)
    obj.data.materials.clear()
    obj.data.materials.append(nd_mat)
    for f in obj.data.polygons:
        f.material_index = 0
    render_to(os.path.join(OUT_DIR, "tunnel_nd.webp"), 1024, 512, samples=1, quality=86, linear=True)
    print("OK tunnel baked to", OUT_DIR)


if __name__ == "__main__":
    main()
