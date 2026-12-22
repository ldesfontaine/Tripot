"""Distributeur de billets de métro : borne bleu métro et inox, écran tactile lumineux, clavier et fente."""

from tripot.couleurs import ACIER, ACIER_SOMBRE, AMPOULE, BLANC, ECRAN, FONTE, JAUNE, PLASTIQUE_NOIR, VOYANT
from tripot.forme import Peinture

TAILLE = (0.80, 0.60, 1.90)
TRIANGLES = 1800


def construire(m):
    bleu = Peinture(0x2563A8, brille=0.35, usure=0.25)
    bleu_sombre = Peinture(0x1B4A7E, brille=0.3, usure=0.3)
    inox = Peinture(0xB5BDC2, brille=0.75, usure=0.35)
    bandeau = Peinture(0xEAF6FF, lueur=1.5, usure=0)

    # Socle anthracite en retrait (z = 0 à 0.12)
    m.boite(0.540, 0.760, 0.120, FONTE, at=(-0.010, 0, 0.000), b=0, pied=True)

    # Corps principal de la borne (x de -0.282 à +0.258, y de -0.400 à +0.400, z de 0.115 à 1.880)
    m.boite(0.540, 0.800, 1.765, bleu, at=(-0.012, 0, 0.115), b=0.020, pied=True)

    # Casquette de protection anti-reflet en haut (atteint x = +0.300 et z = 1.900 exact)
    m.boite(0.600, 0.800, 0.068, bleu_sombre, at=(0.000, 0, 1.832), b=0.012, pied=True)
    # Bandeau supérieur lumineux signalétique en façade (+X)
    m.boite(0.030, 0.700, 0.130, bleu_sombre, at=(0.262, 0, 1.725), b=0)
    m.boite(0.018, 0.620, 0.075, bandeau, at=(0.274, 0, 1.725), b=0)

    # Grande façade technique en acier inoxydable (z = 0.56 à 1.60)
    m.boite(0.036, 0.720, 1.040, inox, at=(0.256, 0, 1.080), b=0.008)

    # Écran tactile lumineux encadré de noir (z = 1.15 à 1.50)
    m.boite(0.024, 0.440, 0.340, PLASTIQUE_NOIR, at=(0.272, 0.080, 1.335), b=0.006)
    m.boite(0.016, 0.380, 0.280, ECRAN, at=(0.280, 0.080, 1.335), b=0)
    # Quatre boutons de sélection latéraux le long de l'écran
    for k in range(4):
        m.boite(0.018, 0.036, 0.036, JAUNE if k == 3 else BLANC, at=(0.278, -0.185, 1.435 - k * 0.065), b=0)

    # Lecteur de carte sans contact, fente billets et pavé numérique (z = 0.82 à 1.10)
    m.boite(0.034, 0.160, 0.170, PLASTIQUE_NOIR, at=(0.278, -0.220, 0.990), b=0.006)
    m.boite(0.018, 0.024, 0.024, VOYANT, at=(0.292, -0.220, 1.045), b=0)
    # Pavé de touches et fente pièces
    m.boite(0.028, 0.175, 0.165, ACIER_SOMBRE, at=(0.276, 0.080, 0.985), b=0.004)
    for r in range(3):
        for c in range(3):
            m.boite(0.014, 0.030, 0.030, ACIER, at=(0.291, 0.035 + c * 0.045, 1.030 - r * 0.045), b=0)
    # Fente carte bancaire avec voyant jaune
    m.boite(0.036, 0.130, 0.055, FONTE, at=(0.280, 0.265, 1.020), b=0.004)
    m.boite(0.014, 0.095, 0.014, JAUNE, at=(0.295, 0.265, 1.020), b=0)

    # Réceptacle bas pour tickets et monnaie (renfoncé sombre + lèvre acier)
    m.boite(0.036, 0.560, 0.180, FONTE, at=(0.266, 0, 0.695), b=0.006)
    m.boite(0.022, 0.480, 0.120, PLASTIQUE_NOIR, at=(0.278, 0, 0.695), b=0)
    m.boite(0.042, 0.560, 0.024, inox, at=(0.278, 0, 0.595), b=0)

    # Panneau bas bleu sombre + bande jaune signalisation discrète
    m.boite(0.022, 0.720, 0.340, bleu_sombre, at=(0.260, 0, 0.340), b=0)
    m.boite(0.016, 0.720, 0.045, JAUNE, at=(0.268, 0, 0.520), b=0)

    # Dos technique : trappe de maintenance en relief franc (+1.2 cm) et grille d'aération (-X, atteint -0.300)
    m.boite(0.022, 0.620, 1.440, bleu_sombre, at=(-0.283, 0, 0.960), b=0)
    for k in range(5):
        m.boite(0.014, 0.440, 0.024, FONTE, at=(-0.295, 0, 1.340 + k * 0.055), b=0)
