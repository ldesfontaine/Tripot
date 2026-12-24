"""
Point d'entrée de l'atelier, lancé par atelier.sh dans Blender.

Un modèle = un fichier modeles/<jeu>/<id>.py, trouvé tout seul, qui donne <jeu>/<id>.glb. Il contient :
  construire(m)   dessine dans un Modele vide ;          ou
  noeuds()        rend {nom: Modele} s'il y a plusieurs nœuds ;   ou   fichier(g) écrit tout lui-même
  TAILLE          (largeur, profondeur, hauteur) en mètres : vérifiée à 2 cm près, posé au sol ; ou par maillage, {nom: …}
  TAILLE_MAX      (largeur, hauteur) à ne pas dépasser, pour les pièces murales
  TRIANGLES       plafond, vérifié ; {"": 5000, "_bas": 1200} s'il dépend du cran
  HAUTEUR, RAYON  (min, max) et rayon au sol, pour les pièces de plateau
"""

import gzip
import importlib
import sys
import time
from pathlib import Path

ICI = Path(__file__).parent
sys.path.insert(0, str(ICI))
MODELS = Path("/atelier/models")

from tripot.forme import Modele  # noqa: E402
from tripot.glb import Glb  # noqa: E402
from tripot.squelette import VRAI  # noqa: E402

voulu = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
tous = sorted(p.relative_to(ICI / "modeles").with_suffix("") for p in (ICI / "modeles").glob("*/*.py") if p.stem != "__init__")
choix = [p for p in tous if not voulu or any(v in (str(p), p.stem, p.parts[0]) for v in voulu)]
if not choix:
    sys.exit(f"Aucun modèle ne s'appelle {' '.join(voulu)}. Connus : {', '.join(map(str, tous))}")

debut, ecarts = time.time(), 0
for p in choix:
    mod = importlib.import_module("modeles." + ".".join(p.parts))
    g = Glb(p.stem)
    if hasattr(mod, "fichier"):
        mod.fichier(g)
    else:
        os = getattr(mod, "SQUELETTE", False)
        if hasattr(mod, "noeuds"):
            pieces = mod.noeuds()
        else:
            m = Modele(ombre=getattr(mod, "OMBRE", 0.45))
            mod.construire(m)
            pieces = {p.stem: m}
        for nom, m in pieces.items():
            g.maillage(nom, m.cuire(), os=os)
            for point, (attache, at, vers) in m.points.items():
                g.point(point, attache, at, vers)
    octets = g.octets()
    (MODELS / p.parent).mkdir(parents=True, exist_ok=True)
    (MODELS / p.parent / f"{p.stem}{'_vrai' if VRAI else ''}.glb").write_bytes(octets)
    notes = []
    for nom, s in g.stats.items():
        l, h, d = s["taille"]
        t, plafond = getattr(mod, "TAILLE", None), getattr(mod, "TRIANGLES", None)
        if isinstance(t, dict):
            t = t.get(nom)
        faux = []
        if t and (abs(l - t[0]) > 0.02 or abs(d - t[1]) > 0.02 or abs(h - t[2]) > 0.02 or abs(s["bas"]) > 0.01):
            faux.append(f"ÉCART taille {l:.2f} × {d:.2f} × {h:.2f}, bas {s['bas']:.2f}, voulu {t}")
        if hasattr(mod, "TAILLE_MAX") and (l > mod.TAILLE_MAX[0] + 0.005 or h + s["bas"] > mod.TAILLE_MAX[1] + 0.005):
            faux.append(f"ÉCART {l:.2f} × {h + s['bas']:.2f}, au plus {mod.TAILLE_MAX}")
        if isinstance(plafond, dict):
            plafond = plafond.get(nom) or plafond["_bas" if nom.endswith("_bas") else ""]
        if hasattr(mod, "HAUTEUR") and not (mod.HAUTEUR[0] <= h + s["bas"] <= mod.HAUTEUR[1] and abs(s["bas"]) < 0.01):
            faux.append(f"ÉCART hauteur {h:.3f}, bas {s['bas']:.3f}, voulu {mod.HAUTEUR}")
        if hasattr(mod, "RAYON") and s["rayon"] > mod.RAYON + 0.003:
            faux.append(f"ÉCART rayon {s['rayon']:.3f}, voulu {mod.RAYON}")
        if plafond and s["triangles"] > plafond:
            faux.append(f"ÉCART triangles, plafond {plafond}")
        ecarts += len(faux)
        notes.append(f"{nom} {s['triangles']} tri" + "".join(f" !! {f}" for f in faux))
    print(f"{p}.glb  {len(octets) / 1024:.0f} Ko ({len(gzip.compress(octets)) / 1024:.0f} compressé)  {', '.join(notes)}")
print(f"{len(choix)} modèle(s) en {time.time() - debut:.0f} s, {ecarts} écart(s)")
sys.exit(1 if ecarts else 0)
