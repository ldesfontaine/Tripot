"""Des cuissons au jeu : images WebP par qualité, et un GLB sans image, avec ses UV."""

import json
import struct
from pathlib import Path

import numpy as np

QUALITES = {"pc": {"cylindre": (2048, 2048, 1024), "plateau": (2048, 2048, 1024), "pied": (1024, 1024, 512)}, "laptop": {"cylindre": (1024, 1024, 512), "plateau": (1024, 1024, 512), "pied": (512, 512, 256)}}


def srgb(v):
    v = np.clip(v, 0, 1)
    return np.where(v <= 0.0031308, v * 12.92, 1.055 * np.maximum(v, 1e-9) ** (1 / 2.4) - 0.055)


def reduit(a, cote):
    while a.shape[0] > cote:
        a = (a[::2, ::2] + a[1::2, ::2] + a[::2, 1::2] + a[1::2, 1::2]) / 4
    return a


def webp(chemin, a, qualite):
    import OpenImageIO as oiio

    a = np.ascontiguousarray((np.clip(a[::-1], 0, 1) * 255 + 0.5).astype(np.uint8))
    o = oiio.ImageOutput.create(str(chemin))
    spec = oiio.ImageSpec(a.shape[1], a.shape[0], 3, "uint8")
    spec.attribute("compression", f"webp:{qualite}")
    if not o.open(str(chemin), spec) or not o.write_image(a):
        raise RuntimeError(o.geterror())
    o.close()
    return chemin.stat().st_size


def passe(source, image, nom):
    """Réunit les lots d'une passe, puis fait déborder les îlots."""
    from usine import deborde

    a = vu = None
    for f in sorted(source.glob(f"{image}-{nom}*.npz")):
        q = np.load(f)
        if a is None:
            a, vu = q["a"].astype(np.float32), q["vu"].copy()
            continue
        neuf = q["vu"] & ~vu
        a[neuf] = q["a"][neuf]
        vu |= neuf
    return deborde(a, vu, 16)


def tout(objet, source, dest, dit):
    dest.mkdir(parents=True, exist_ok=True)
    bilan = {}
    for image in ("cylindre", "plateau", "pied"):
        P = {p: passe(source, image, p) for p in ("couleur", "rm", "relief", "ombre")}
        n = P["relief"] * 2 - 1
        for q, tailles in QUALITES.items():
            c, r, o = tailles[image]
            x = {"couleur": webp(dest / f"roulette-{image}-couleur-{q}.webp", srgb(reduit(P["couleur"], c)), 88)}
            v = reduit(n, r)
            v = v / np.maximum(np.linalg.norm(v, axis=2, keepdims=True), 1e-6)
            x["relief"] = webp(dest / f"roulette-{image}-relief-{q}.webp", v * 0.5 + 0.5, 90)
            orm = np.stack([reduit(P["ombre"], o)[..., 0], reduit(P["rm"], o)[..., 1], reduit(P["rm"], o)[..., 2]], -1)
            x["orm"] = webp(dest / f"roulette-{image}-orm-{q}.webp", orm, 86)
            memoire = sum(t * t * 4 * 4 / 3 for t in tailles[image])
            bilan.setdefault(q, {})[image] = x | {"memoire": round(memoire)}
            dit(q, image, x, f"{memoire / 1e6:.1f} Mo en mémoire vidéo")
    for nom, photo in (("grain-drap", "laine_fine.jpg"), ("grain-cuir", "cuir_fin.jpg")):
        import OpenImageIO as oiio

        a = oiio.ImageBuf(str(Path(__file__).parent / "photos" / photo))
        a = oiio.ImageBufAlgo.resize(a, roi=oiio.ROI(0, 512, 0, 512, 0, 1, 0, 3)).get_pixels(oiio.FLOAT)[::-1]
        bilan.setdefault("communs", {})[nom] = webp(dest / f"{nom}.webp", a, 88)
    G = Glb()
    for cran in ("haut", "bas"):
        L = objet.leger(cran)
        G.noeud(cran, [(m, L[m]) for m in ("cylindre", "plateau", "pied")])
        G.noeud(f"{cran}_rotor", [("cylindre", L["rotor"])])
    b = G.octets()
    (dest / "roulette.glb").write_bytes(b)
    for q in QUALITES:
        bilan[q]["total"] = {"octets": sum(v for i in bilan[q].values() for k, v in i.items() if k != "memoire"), "memoire": sum(i["memoire"] for i in bilan[q].values())}
    bilan["glb"] = {"octets": len(b), "triangles": G.triangles}
    (dest / "roulette.json").write_text(json.dumps(bilan, indent=1))
    dit("GLB", len(b), "octets", G.triangles, bilan["pc"]["total"], bilan["laptop"]["total"])


class Glb:
    """glTF 2.0 ordinaire (KHR_mesh_quantization) : POSITION, NORMAL, TEXCOORD_0, COLOR_0 (part de drap, cuir, vernis)."""

    def __init__(self):
        self.bin, self.vues, self.acces, self.meshes, self.nodes, self.mats, self.triangles = bytearray(), [], [], [], [], [], {}

    def bloc(self, a, comp, genre, norm=False, cible=34962, **k):
        while len(self.bin) % 4:
            self.bin.append(0)
        v = {"buffer": 0, "byteOffset": len(self.bin), "byteLength": a.nbytes, "target": cible}
        if cible == 34962:
            v["byteStride"] = a.nbytes // len(a)
        self.bin += a.tobytes()
        self.vues.append(v)
        self.acces.append({"bufferView": len(self.vues) - 1, "componentType": comp, "count": a.size if genre == "SCALAR" else len(a), "type": genre} | ({"normalized": True} if norm else {}) | k)
        return len(self.acces) - 1

    def noeud(self, nom, lots):
        from usine import reunit

        lots = [(m, reunit(list(ps.values()))) for m, ps in lots]
        jeu = lambda v: np.stack([v[:, 1], v[:, 2], v[:, 0]], -1)
        tout = np.concatenate([jeu(p["pos"]) for _, p in lots])
        lo, hi = tout.min(0), tout.max(0)
        ech, mil = float((hi - lo).max() / 2 / 32767), (hi + lo) / 2
        prims = []
        self.triangles[nom] = 0
        for m, p in lots:
            if m not in self.mats:
                self.mats.append(m)
            pos = np.zeros((len(p["pos"]), 4), np.int16)
            pos[:, :3] = np.round((jeu(p["pos"]) - mil) / ech)
            nor = np.zeros((len(pos), 4), np.int8)
            nor[:, :3] = np.round(jeu(p["nor"]) * 127)
            # L'image commence en haut dans glTF.
            uv = np.round(np.clip(np.stack([p["uv"][:, 0], 1 - p["uv"][:, 1]], -1), 0, 1) * 65535).astype(np.uint16)
            det = np.full((len(pos), 4), 255, np.uint8)
            det[:, :3] = np.round(p["det"] * 255)
            tout = np.concatenate([pos.view(np.uint8).reshape(len(pos), -1), nor.view(np.uint8).reshape(len(pos), -1), uv.view(np.uint8).reshape(len(pos), -1), det], 1)
            _, un, inv = np.unique(tout, axis=0, return_index=True, return_inverse=True)
            tri = inv.reshape(-1)[p["tri"]]
            tri = tri[(tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])]
            # Sommets dans l'ordre d'usage.
            vus, premier = np.unique(tri, return_index=True)
            rang = np.zeros(len(un), int)
            ordre = vus[np.argsort(premier)]
            rang[ordre] = np.arange(len(ordre))
            un, tri = un[ordre], rang[tri]
            self.triangles[nom] += len(tri)
            pp = pos[un]
            prims.append({"attributes": {"POSITION": self.bloc(pp, 5122, "VEC3", min=pp[:, :3].min(0).tolist(), max=pp[:, :3].max(0).tolist()), "NORMAL": self.bloc(nor[un], 5120, "VEC3", True), "TEXCOORD_0": self.bloc(uv[un], 5123, "VEC2", True), "COLOR_0": self.bloc(det[un], 5121, "VEC4", True)},
                          "indices": self.bloc(tri.astype(np.uint16 if len(un) < 65536 else np.uint32).ravel(), 5123 if len(un) < 65536 else 5125, "SCALAR", cible=34963), "material": self.mats.index(m)})
        self.meshes.append({"name": nom, "primitives": prims})
        self.nodes.append({"name": nom, "mesh": len(self.meshes) - 1, "translation": [round(float(x), 6) for x in mil], "scale": [ech] * 3})

    def octets(self):
        while len(self.bin) % 4:
            self.bin.append(0)
        g = {"asset": {"version": "2.0", "generator": "Atelier Tripot, vedette"}, "extensionsUsed": ["KHR_mesh_quantization"], "extensionsRequired": ["KHR_mesh_quantization"], "scene": 0, "scenes": [{"nodes": list(range(len(self.nodes)))}], "nodes": self.nodes, "meshes": self.meshes,
             "materials": [{"name": m, "pbrMetallicRoughness": {}} for m in self.mats], "accessors": self.acces, "bufferViews": self.vues, "buffers": [{"byteLength": len(self.bin)}]}
        j = json.dumps(g, separators=(",", ":")).encode()
        j += b" " * (-len(j) % 4)
        return struct.pack("<III", 0x46546C67, 2, 28 + len(j) + len(self.bin)) + struct.pack("<II", len(j), 0x4E4F534A) + j + struct.pack("<II", len(self.bin), 0x004E4942) + bytes(self.bin)
