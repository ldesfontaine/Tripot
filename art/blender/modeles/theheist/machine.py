"""Machine à sous de casino : vert anglais, bois noyer, laiton, 3 rouleaux éclairés et levier latéral."""

from tripot.couleurs import ACIER, AMPOULE, BOIS_SOMBRE, CREME, FONTE, LAITON, ROUGE
from tripot.forme import Peinture

TAILLE = (0.70, 0.70, 1.70)
TRIANGLES = 1800


def construire(m):
    vert = Peinture(0x2A4D3E, brille=0.35, usure=0.3)
    emeraude = Peinture(0x4EC28E, lueur=1.2, usure=0)
    jackpot = Peinture(0xF29F38, lueur=2.0, usure=0)
    ecran_rouleau = Peinture(0xFFF3C8, lueur=0.95, usure=0)
    rouge = ROUGE

    # Socle sombre et bac à pièces bas (z = 0 à 0.72, largeur 0.56 centrée à y=+0.05 pour laisser place au levier à -Y)
    # Attends : gardons le corps centré en Y (y de -0.28 à +0.28, largeur 0.56) et levier à y = -0.350, équilibré par une plaque/embase à +0.35 ?
    # Encore mieux : embase + corps 0.60 de large (-0.30 à +0.30), levier à y = -0.30..-0.35 (poignée), et un léger décroché/appliques symétriques ou corps décalé à +0.025 (y de -0.275 à +0.325) pour un vrai centrage optique !
    yc = 0.025
    # Socle bas (z = 0 à 0.68, x de -0.34 à +0.28)
    m.boite(0.620, 0.600, 0.080, FONTE, at=(-0.030, yc, 0.000), b=0, pied=True)
    m.boite(0.600, 0.580, 0.600, BOIS_SOMBRE, at=(-0.030, yc, 0.078), b=0.014, pied=True)
    # Bac récupérateur de pièces en acier brillant en façade (+X)
    m.boite(0.110, 0.440, 0.145, ACIER, at=(0.285, yc, 0.480), b=0.010)
    m.boite(0.080, 0.390, 0.085, FONTE, at=(0.305, yc, 0.515), b=0)

    # Console de boutons saillante vers +X (atteint x = +0.350 -> profondeur 0.70 exacte)
    m.boite(0.220, 0.610, 0.125, vert, at=(0.240, yc, 0.725), b=0.014)
    m.boite(0.200, 0.560, 0.024, LAITON, at=(0.245, yc, 0.790), b=0)
    # Cinq boutons de commande sur la console
    for k in range(5):
        by = yc - 0.180 + k * 0.090
        c = rouge if k == 4 else (emeraude if k == 0 else CREME)
        m.boite(0.045, 0.056, 0.024, c, at=(0.280, by, 0.808), b=0)

    # Corps supérieur (z = 0.68 à 1.50, x de -0.336 à +0.220 -> laisse 1.4 cm de relief franc pour la trappe arrière)
    m.boite(0.556, 0.590, 0.820, vert, at=(-0.058, yc, 0.680), b=0.024, pied=True)
    # Joues latérales en bois noyer + baguettes laiton (dépasse franchement d'au moins 1 cm)
    for sy in (-1, 1):
        m.boite(0.490, 0.032, 0.760, BOIS_SOMBRE, at=(-0.058, yc + 0.296 * sy, 1.090), b=0)
        m.boite(0.036, 0.038, 0.780, LAITON, at=(0.215, yc + 0.292 * sy, 1.090), b=0)

    # Cadre laiton de la fenêtre des rouleaux + 3 tambours de rouleaux éclairés
    m.boite(0.055, 0.520, 0.380, LAITON, at=(0.225, yc, 1.090), b=0.008)
    m.boite(0.035, 0.450, 0.310, FONTE, at=(0.240, yc, 1.090), b=0)
    for k in (-1, 0, 1):
        ry = yc + k * 0.138
        m.cyl(0.095, 0.112, ecran_rouleau, at=(0.185, ry - 0.056, 1.090), rot=(-90, 0, 0), seg=12, b=0)
        # Bandeau symbole sur chaque rouleau
        c_sym = rouge if k == 0 else (emeraude if k < 0 else LAITON)
        m.boite(0.018, 0.072, 0.052, c_sym, at=(0.275, ry, 1.090), b=0)
    # Ligne de gain horizontale
    m.boite(0.012, 0.455, 0.012, rouge, at=(0.280, yc, 1.090), b=0)

    # Fronton lumineux supérieur (z = 1.32 à 1.52) + dôme jackpot (haut exact = 1.700)
    m.boite(0.065, 0.500, 0.180, LAITON, at=(0.220, yc, 1.395), b=0.008)
    m.boite(0.025, 0.440, 0.125, AMPOULE, at=(0.245, yc, 1.395), b=0)
    m.boite(0.460, 0.520, 0.120, vert, at=(-0.050, yc, 1.500), b=0.020, haut=(0.78, 0.82), pied=True)
    m.cyl(0.068, 0.080, jackpot, at=(0.040, yc, 1.615), r2=0.052, seg=10, b=0.008)
    m.cyl(0.078, 0.022, LAITON, at=(0.040, yc, 1.605), seg=10, b=0)

    # Fente à pièces en laiton sur la droite de la façade
    m.boite(0.028, 0.048, 0.072, LAITON, at=(0.235, yc - 0.225, 0.890), b=0)

    # Levier latéral (bras du bandit manchot, côté -Y, boule centrée sur la tige atteignant y = -0.350)
    m.cyl(0.062, 0.045, LAITON, at=(0.020, yc - 0.305, 0.960), rot=(90, 0, 0), seg=10, b=0)
    m.tube(
        [(0.020, yc - 0.325, 0.960), (0.040, -0.312, 0.985), (0.105, -0.312, 1.160), (0.135, -0.312, 1.335)],
        0.014,
        ACIER,
        pas=5,
        rond=6,
    )
    m.boule(0.038, rouge, at=(0.138, -0.312, 1.360), seg=10)
    # Contre-applique laiton côté +Y pour atteindre +0.350 (symétrie d'emprise exacte ±0.350)
    m.boite(0.140, 0.032, 0.220, LAITON, at=(0.000, 0.334, 0.960), b=0)

    # Plaque technique arrière en relief franc (-0.350 à -0.330, aucune surface confondue avec le corps à -0.336)
    m.boite(0.022, 0.430, 0.560, FONTE, at=(-0.339, yc, 1.060), b=0)
