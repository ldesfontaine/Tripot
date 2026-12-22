"""Portique de métro : passage ouvert de 0,70 m entre deux bornes inox, valideurs et vantaux vitrés."""

from tripot.couleurs import ACIER, ACIER_SOMBRE, FONTE, PLASTIQUE_NOIR, VERRE, VOYANT
from tripot.forme import Peinture

TAILLE = (1.10, 1.20, 1.05)
TRIANGLES = 900


def construire(m):
    inox = Peinture(0xB5BDC2, brille=0.75, usure=0.35)
    bleu = Peinture(0x2563A8, brille=0.35, usure=0.25)
    rouge_led = Peinture(0xE0483E, lueur=2.0, usure=0)

    # Passage libre au centre : y de -0.35 à +0.35 (largeur 0.70 m).
    # Deux bornes latérales symétriques (y de ±0.35 à ±0.55 -> largeur totale exacte 1.10 m ; x de -0.60 à +0.60 -> 1.20 m).
    for sy in (-1, 1):
        yc = 0.450 * sy
        # Plinthe noire de sol
        m.boite(1.140, 0.185, 0.080, FONTE, at=(0, yc, 0.000), b=0, pied=True)
        # Corps principal en inox biseauté (z = 0.075 à 0.975)
        m.boite(1.180, 0.195, 0.900, inox, at=(0, yc, 0.075), b=0.020, pied=True)
        # Bande signalétique bleu métro sur la face intérieure et extérieure
        m.boite(1.060, 0.200, 0.130, bleu, at=(0, yc, 0.560), b=0)
        # Capot supérieur noir profilé + lecteur sans contact incliné côté entrée (+X, atteint z = 1.050 exact)
        m.boite(1.140, 0.185, 0.045, PLASTIQUE_NOIR, at=(0, yc, 0.972), b=0.010, pied=True)
        m.boite(0.240, 0.155, 0.048, PLASTIQUE_NOIR, at=(0.440, yc, 0.990), rot=(0, 16, 0), b=0.008)
        m.boite(0.145, 0.115, 0.012, bleu, at=(0.448, yc, 1.014), rot=(0, 16, 0), b=0)

        # Voyant vert flèche d'accès en façade avant (+X, atteint +0.600) et voyant rouge au dos (-X, atteint -0.600)
        m.boite(0.020, 0.125, 0.140, PLASTIQUE_NOIR, at=(0.584, yc, 0.815), b=0)
        m.boite(0.016, 0.072, 0.072, VOYANT, at=(0.592, yc, 0.815), b=0)
        m.boite(0.020, 0.125, 0.140, PLASTIQUE_NOIR, at=(-0.584, yc, 0.815), b=0)
        m.boite(0.016, 0.080, 0.024, rouge_led, at=(-0.592, yc, 0.815), b=0)

        # Vantaux rétractables mi-ouverts (laissent un vrai passage central libre tout en évoquant la barrière)
        m.boite(0.028, 0.145, 0.540, VERRE, at=(0.060, 0.285 * sy, 0.580), b=0)
        m.boite(0.036, 0.026, 0.545, ACIER_SOMBRE, at=(0.060, 0.215 * sy, 0.580), b=0)

    # Fine barre de guidage au sol (épaisseur 1.2 cm, traversable sans gêne)
    m.boite(0.460, 0.720, 0.014, ACIER_SOMBRE, at=(0, 0, 0.000), b=0, pied=True)
