"""
Étude 3D : réécrit des modèles de l'atelier sans les redessiner, en donnant à chaque sommet un numéro de matière et un
sens du fil. Les matières se lisent dans les peintures déjà choisies. Trois versions de chaque pièce : `bas`, `haut`, et `nu` (l'actuelle).

    blender --background --python pieces.py -- <dossier de sortie>
Format : entête JSON, puis des tableaux serrés, 16 octets par sommet (8 de plus avec un squelette).
"""
import importlib
import json
import struct
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, "/atelier/sources")
from tripot import forme  # noqa: E402
from tripot.forme import Modele, lineaire  # noqa: E402
from tripot.glb import jeu, poids  # noqa: E402

SORTIE = Path(sys.argv[sys.argv.index("--") + 1])
# Même ordre que `MATIERES` dans apps/client/src/art/etude/matiere.ts.
MATIERES = ["peint", "noyer", "lambris", "moquette", "marbre", "papier", "feutre", "velours", "cuir", "tissu", "laiton", "acier", "porcelaine", "peau", "cheveux", "lueur"]
# Couleur de peinture -> matière. C'est tout ce que l'atelier aurait à écrire : un mot par peinture.
CARTE = {
    0x6E4629: "noyer", 0xB07C4A: "noyer", 0xC79A4B: "laiton", 0x1F6B4E: "feutre", 0x4E1B20: "cuir", 0x8C232A: "velours", 0x6D1A20: "velours",
    0x243B52: "porcelaine", 0xE8DCC2: "porcelaine", 0x3E4248: "acier", 0xB4B8BE: "acier", 0x6B7078: "acier",
    0x4E6A86: "tissu", 0x333F52: "tissu", 0x3B4252: "tissu", 0x2F2D35: "cuir", 0x17161A: "cuir", 0xF6F0DE: "tissu", 0xF2F0F0: "tissu", 0xF0C19C: "peau", 0xE09A72: "peau", 0xB56B50: "peau", 0x5A3524: "cheveux", 0xE0A64A: "laiton",
    0x4A2E20: "noyer", 0x1F4B3E: "velours", 0xB3262A: "porcelaine", 0x2A6B4A: "porcelaine", 0x26211F: "porcelaine", 0xEFE4CC: "porcelaine",
}
CLE = {tuple(np.round(lineaire(c), 4)): MATIERES.index(n) for c, n in CARTE.items()}


class Fin(Modele):
    """Cran haut : silhouettes rondes et arêtes doublées. Le reste vient du relief."""

    def seg(self, n, mini=6):
        return super().seg(round(n * 1.7), mini)


def matiere(q):
    if q.fx[0, 0] > 0.3:
        return MATIERES.index("lueur")
    # Les arêtes usées sont plus claires que la peinture : on cherche parmi toutes les couleurs de la pièce.
    for v in np.unique(np.round(q.c, 4), axis=0):
        if tuple(v) in CLE:
            return CLE[tuple(v)]
    return 0


def ecrit(nom, noeuds):
    tete, corps = {}, bytearray()
    for id, (m, os) in noeuds.items():
        idm = np.concatenate([np.full(len(q.v), matiere(q)) for q in m.pieces])
        # Sens du fil : la plus grande longueur de la pièce.
        fil = np.concatenate([np.full(len(q.v), [2, 0, 1][int(np.ptp(q.v, 0).argmax())]) for q in m.pieces])
        couleur = [q.c.copy() for q in m.pieces]
        for q in m.pieces:
            q.c = np.ones_like(q.c)
        m.cuire()
        ao = np.concatenate([(q.c[:, 0] - 0.30) / 0.70 for q in m.pieces])
        tri = np.concatenate([q.tri + d for q, d in zip(m.pieces, np.cumsum([0] + [len(q.v) for q in m.pieces]))])
        pos, nor = jeu(np.concatenate([q.v for q in m.pieces])), jeu(np.concatenate([q.n for q in m.pieces]))
        col, fx = np.concatenate(couleur), np.concatenate([q.fx for q in m.pieces])
        lo, hi = pos.min(0), pos.max(0)
        ech, mil = float((hi - lo).max() / 2 / 32767), (hi + lo) / 2
        t = [np.round((pos - mil) / ech), np.round(fx[:, 1:2] * 100) * 256 + np.round(fx[:, :1] / 4 * 255), np.round(nor * 127), (idm * 4 + fil)[:, None], np.round(np.sqrt(np.clip(col, 0, 1)) * 255), np.round(np.clip(ao, 0, 1) * 255)[:, None]]
        if os:
            t += list(poids([x for q in m.pieces for x in q.w]))
        tout = np.concatenate(t, 1).astype(np.int32)
        uniq, inv = np.unique(tout[tri.reshape(-1)], axis=0, return_inverse=True)
        inv = inv.reshape(-1)
        n = len(uniq)
        while len(corps) % 4:
            corps.append(0)
        a = {"n": n, "i": len(inv), "ech": ech, "mil": mil.tolist(), "os": os, "o": len(corps)}
        for cols, dt in ((uniq[:, :4], np.int16), (uniq[:, 4:8], np.int8), (uniq[:, 8:12], np.uint8)) + (((uniq[:, 12:16], np.uint8), (uniq[:, 16:20], np.uint8)) if os else ()):
            corps += cols.astype(dt).tobytes()
        corps += inv.astype(np.uint16).tobytes()
        tete[id] = a
        print(f"{nom} {id}: {len(tri)} triangles, {n} sommets, matières {sorted({MATIERES[k] for k in set(idm.tolist())})}")
    j = json.dumps(tete, separators=(",", ":")).encode()
    j += b" " * (-len(j) % 4)
    (SORTIE / f"{nom}.bin").write_bytes(struct.pack("<I", len(j)) + j + bytes(corps))


SORTIE.mkdir(parents=True, exist_ok=True)
for nom in ("table_cartes", "chaise", "vase"):
    mod = importlib.import_module(f"modeles.theheist.{nom}")
    noeuds = {}
    for id, cls in (("bas", Modele), ("haut", Fin)):
        m = cls(ombre=0.45)
        mod.construire(m)
        # Un tracé de table est imprimé, une carte est fine : ce qui dépassait d'un centimètre, pour se voir sans texture, s'aplatit.
        for q in m.pieces if nom == "table_cartes" else ():
            if q.v[:, 2].min() > 0.777 and np.ptp(q.v[:, 2]) < 0.0115:
                q.v[:, 2] = 0.7783 + (q.v[:, 2] - q.v[:, 2].min()) * 0.05
        noeuds[id] = (m, False)
    ecrit(nom, noeuds)

sys.path.insert(0, str(Path(__file__).parent))
from coffret import coffret  # noqa: E402

noeuds = {}
for id, cls in (("bas", Modele), ("haut", Modele)):
    m = cls(q=1 if id == "bas" else 0, ombre=0.12)
    coffret(m, id == "haut")
    noeuds[id] = (m, False)
ecrit("coffret", noeuds)

mod = importlib.import_module("modeles.theheist.tireur")
brut = forme.Modele
corps_haut = mod.tireur(0)
corps_bas = mod.tireur(1)
ecrit("tireur", {"bas": (corps_bas, True), "haut": (corps_haut, True), "fusil": (mod.fusil(), True)})
