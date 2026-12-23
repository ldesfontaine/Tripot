"""
De quoi est faite chaque peinture. Le numéro voyage dans le quatrième octet de `_EFFET` (numéro × 4 + sens du fil) ; le jeu y trouve son relief
et ses reflets. Même liste, même ordre que apps/client/src/games/common/matter/kinds.ts. Une couleur absente d'ici est « peinte ».
"""

import numpy as np

MATIERES = ["peint", "noyer", "lambris", "moquette", "marbre", "papier", "feutre", "velours", "cuir", "tissu", "laiton", "acier", "porcelaine", "peau", "cheveux", "lueur", "platre", "pave", "brique", "enduit", "beton", "faience", "inox"]

COULEURS = {
    "noyer": (0x6E4629, 0xB07C4A, 0x4A2A1E, 0x4A3024, 0x5A3324, 0x5E4030, 0x63382A, 0x5A2F22, 0xA37040, 0xA97746, 0xBC8954, 0x662F24),
    "laiton": (0xC79A4B, 0xE0A64A, 0x785D32, 0x8A7A55, 0x7A6850, 0x9E8866, 0xF0BE4E),
    "acier": (0xB4B8BE, 0x6B7078, 0x3E4248, 0x3B414A, 0x525A64, 0xCBD2D8, 0x9AA3AB, 0xB0B6BC, 0xC2C8CE, 0xA9A4B8, 0x44504C, 0x6B7480),
    "feutre": (0x1F6B4E,),
    "velours": (0x8C232A, 0x6D1A20, 0x54191F, 0x6A2028, 0x7A2230),
    "cuir": (0x4E1B20, 0x2F2D35, 0x17161A, 0x2D2B2E, 0x7A5234, 0x925F3C, 0x9C3F31, 0xB5835A, 0x2A2A2E),
    "tissu": (0x4E6A86, 0x333F52, 0x3B4252, 0x5C5F6B, 0x3E414C, 0x26262E, 0x39425A, 0x3B3F4B, 0x565E72, 0x6A6E7A, 0x353C3E, 0x5C6652, 0x334256, 0x44566E, 0x4A4A52, 0xF6F0DE, 0xF2F0F0, 0x9A9A9A, 0xE8B04A),
    "porcelaine": (0x243B52, 0xE8DCC2, 0xE9E1CF, 0xDCE8EE, 0xC6DCE6),
    "marbre": (0xDDD1BC, 0xEAE0CE, 0xC2B49B, 0xDDD2BE),
    "peau": (0xF0C19C, 0xE09A72, 0xB56B50, 0xDDA07A, 0xE9B48E, 0xC98E66),
    "cheveux": (0x5A3524, 0x2E2422, 0x3A2A28, 0x241A12),
    "platre": (0xCBBBA0, 0xDDD0B8),
}


def _lineaire(c):
    v = np.array([(c >> 16) & 255, (c >> 8) & 255, c & 255]) / 255
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)


_CLE = {tuple(np.round(_lineaire(c), 4)): MATIERES.index(m) for m, cs in COULEURS.items() for c in cs}


def nature(couleurs, lueur):
    """Numéro de matière d'une pièce, d'après ses couleurs avant cuisson. Les arêtes usées sont plus claires que la peinture : on cherche parmi toutes."""
    if lueur > 0.3:
        return MATIERES.index("lueur")
    for v in np.unique(np.round(couleurs, 4), axis=0):
        if tuple(v) in _CLE:
            return _CLE[tuple(v)]
    return 0


def fil(points):
    """Le fil suit la plus grande longueur : 0 vers la gauche, 1 vers le haut, 2 vers l'avant, dans le repère du jeu."""
    return (2, 0, 1)[int(np.ptp(points, 0).argmax())]
