"""Table de cartes de casino : double pied noyer, rebord capitonné, feutre émeraude, sabot et jetons."""

from tripot.couleurs import BLEU, BOIS, BOIS_SOMBRE, CREME, FONTE, LAITON, ROUGE
from tripot.forme import Peinture

TAILLE = (2.00, 1.10, 0.85)
TRIANGLES = 1800


def construire(m):
    noyer = BOIS_SOMBRE
    feutre = Peinture(0x1F6B4E, usure=0.1)
    cuir = Peinture(0x4E1B20, usure=0.2)
    laiton = LAITON

    # Deux pieds colonnes en noyer (à y = ±0.56) reliés par une traverse et un repose-pieds laiton
    for sy in (-1, 1):
        yc = 0.560 * sy
        m.boite(0.760, 0.280, 0.068, noyer, at=(0, yc, 0.000), b=0.012, pied=True)
        m.boite(0.540, 0.210, 0.055, noyer, at=(0, yc, 0.065), b=0.008, pied=True)
        m.cyl(0.115, 0.600, noyer, at=(0, yc, 0.115), seg=12, b=0)
        m.cyl(0.125, 0.024, laiton, at=(0, yc, 0.145), seg=12, b=0)
        m.cyl(0.125, 0.024, laiton, at=(0, yc, 0.655), seg=12, b=0)
    m.boite(0.120, 1.120, 0.085, noyer, at=(0, 0, 0.165), b=0.008)
    m.cyl(0.020, 1.320, laiton, at=(0.310, -0.660, 0.165), rot=(-90, 0, 0), seg=8, b=0)

    # Ceinture sous plateau + bordure capitonnée bordeaux (2.00 × 1.10 exact, haut de bord à 0.810)
    m.boite(0.980, 1.880, 0.090, noyer, at=(0, 0, 0.665), b=0.014, pied=True)
    # Quatre bords capitonnés formant un cadre autour du feutre
    for sx in (-1, 1):
        m.boite(0.125, 1.980, 0.072, cuir, at=(0.4875 * sx, 0, 0.742), b=0.024, pied=True)
    for sy in (-1, 1):
        m.boite(1.080, 0.125, 0.072, cuir, at=(0, 0.9375 * sy, 0.742), b=0.024, pied=True)
    # Filet laiton sur le flanc extérieur du plateau
    m.boite(1.040, 1.940, 0.016, laiton, at=(0, 0, 0.738), b=0)

    # Grand plateau de feutre vert émeraude (dessus à z = 0.778)
    m.boite(0.920, 1.820, 0.036, feutre, at=(0, 0, 0.742), b=0, pied=True)

    # Cinq emplacements de mise joueurs côté +X (cadres laiton en 4 barrettes, aucune face superposée)
    for k in range(5):
        yp = -0.640 + k * 0.320
        for dx in (-0.068, 0.068):
            m.boite(0.014, 0.154, 0.010, laiton, at=(0.240 + dx, yp, 0.783), b=0)
        for dy in (-0.070, 0.070):
            m.boite(0.122, 0.014, 0.010, laiton, at=(0.240, yp + dy, 0.783), b=0)

    # Ligne de banque crème côté croupier (-X, nettement en relief au-dessus du feutre)
    m.boite(0.018, 1.480, 0.010, CREME, at=(-0.030, 0, 0.783), b=0)

    # Rack à jetons du croupier (-X) rempli de piles colorées (haut à 0.82)
    m.boite(0.185, 0.560, 0.044, FONTE, at=(-0.295, 0, 0.778), b=0.006, pied=True)
    for k, c in enumerate((ROUGE, BLEU, LAITON, CREME, ROUGE, BLEU)):
        m.cyl(0.024, 0.038, c, at=(-0.295, -0.200 + k * 0.080, 0.794), seg=8, b=0)

    # Sabot distributeur de cartes côté croupier droit (-Y, haut exact = 0.850)
    m.boite(0.210, 0.115, 0.072, BOIS, at=(-0.265, -0.510, 0.778), rot=(0, 0, -24), b=0.006, pied=True)
    # Quelques cartes distribuées au centre (épaisseur franche 1 cm au-dessus du feutre)
    for dx, dy, rot_z in ((0.06, -0.18, 12), (0.09, -0.14, -8), (0.07, 0.24, 20), (0.10, 0.28, -5)):
        m.boite(0.088, 0.062, 0.010, CREME, at=(dx, dy, 0.784), rot=(0, 0, rot_z), b=0)
    # Deux petites piles de jetons devant les joueurs
    for yp, c in ((-0.320, ROUGE), (0.320, LAITON)):
        m.cyl(0.022, 0.032, c, at=(0.235, yp, 0.781), seg=8, b=0)
