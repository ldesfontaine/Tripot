"""Matières partagées, en couleurs naturelles. Chaque lieu a sa lumière : les modèles restent neutres."""

from .forme import Peinture as P

ACIER = P(0xB4B8BE, brille=0.7, usure=0.45)
ACIER_SOMBRE = P(0x6B7078, brille=0.5, usure=0.45)
FONTE = P(0x3E4248, brille=0.2, usure=0.5)
CAOUTCHOUC = P(0x2A2A2E, usure=0.35)
PLASTIQUE_NOIR = P(0x33343A, usure=0.4)
LAITON = P(0xC79A4B, brille=0.8, usure=0.5)
BOIS = P(0xB07C4A, usure=0.45)
BOIS_SOMBRE = P(0x6E4629, usure=0.45)
CARTON = P(0xC49A6C, usure=0.3)
BLANC = P(0xEDE9E1, usure=0.15)
CREME = P(0xE8DCC2, usure=0.2)
ROUGE = P(0xC23B2E, usure=0.4)
ORANGE = P(0xE8722B, usure=0.3)
JAUNE = P(0xE9B33A, usure=0.3)
VERT = P(0x4F7D4A, usure=0.3)
BLEU = P(0x3D6A9E, usure=0.35)
TERRE_CUITE = P(0xB5643F, usure=0.35)
FEUILLE = P(0x4E8A46, usure=0.0)
VERRE = P(0xA9C6D2, brille=1.0, usure=0.1)
# Vraies sources de lumière seulement.
VOYANT = P(0x6FE07A, lueur=2.0, usure=0)
ECRAN = P(0x9CC9E8, lueur=1.1, usure=0)
AMPOULE = P(0xFFE2B0, lueur=2.6, usure=0)
