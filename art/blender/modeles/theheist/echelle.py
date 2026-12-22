"""
Échelle murale de 0,50 m de large. Origine : au pied, contre le mur (le mur est le plan x = 0). `h240`, `h360` :
2,40 et 3,60 m, pattes de scellement, pieds caoutchoutés et crosses en haut des montants.
Barreaux tous les 30 cm à partir de 30 cm (les prises de l'animation), à 11,5 cm du mur : l'axe du corps est à 35,5 cm.
"""

from tripot.couleurs import ACIER, ACIER_SOMBRE, CAOUTCHOUC, FONTE, JAUNE
from tripot.forme import Modele

TRIANGLES = 900
X = 0.115  # axe des montants


def echelle(m, h):
    for s in (1, -1):
        y = s * 0.228
        m.boite(0.050, 0.044, h - 0.045, ACIER, at=(X, y, 0.035), b=0.008, pied=True)
        m.boite(0.066, 0.052, 0.045, CAOUTCHOUC, at=(X, y, 0), b=0.008, pied=True)
        m.boite(0.058, 0.050, 0.14, JAUNE, at=(X, y, h - 0.14), b=0.008, pied=True)
        n = 3 if h > 3 else 2
        for k in range(n):
            z = 0.40 + (h - 0.75) * k / (n - 1)
            m.boite(X - 0.02, 0.030, 0.040, ACIER_SOMBRE, at=((X - 0.02) / 2 + 0.006, y, z), b=0)
            m.boite(0.012, 0.050, 0.11, FONTE, at=(0.006, y, z), b=0)
    for i in range(1, round(h / 0.30)):
        m.cyl(0.019, 0.43, ACIER_SOMBRE, at=(X, -0.215, 0.30 * i), rot=(-90, 0, 0), seg=8, b=0)


def noeuds():
    out = {}
    for nom, h in (("h240", 2.40), ("h360", 3.60)):
        m = out[nom] = Modele(ombre=0.25)
        echelle(m, h)
    return out
