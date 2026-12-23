"""
Fabrique un personnage réaliste, étape par étape (chacune tient en quelques minutes) :
  <classe> tissus [pièce]           simule les vêtements sur le corps et les range
  <classe> forme --vue=face,dos     construit le détail et en rend un aperçu Cycles
  <classe> cuire <passe> [--lot=]   couleur, rm, relief, ombre : du détail vers les modèles légers
  <classe> emballe                  images WebP et GLB (nœuds <classe>_haut, <classe>, <classe>_bas)
"""

import importlib
import sys
import time
from pathlib import Path

ICI = Path(__file__).parent
sys.path[:0] = [str(ICI), str(ICI.parent / "vedette"), str(ICI.parent)]
SORTIE = Path("/atelier/sortie/perso")
SORTIE.mkdir(parents=True, exist_ok=True)

import bpy  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1 :]
opt = dict((a[2:] + "=1").split("=")[:2] for a in args if a.startswith("--"))
ordre = [a for a in args if not a.startswith("--")]
t0 = time.time()


def dit(*a):
    print(f"[{time.time() - t0:6.1f} s]", *a, flush=True)


bpy.ops.wm.read_factory_settings(use_empty=True)
qui = importlib.import_module(ordre[0])
getattr(qui.CLASSE, ordre[1])(ordre[2:], opt, SORTIE, dit)
