# Données de corps des personnages réalistes

Téléchargées par `sources.sh` dans `~/.cache/tripot-sources`, hors du dépôt. Le jeu ne reçoit que des modèles et des images
fabriqués à partir d'elles. Les visages sont des mélanges de morphologies : aucun ne représente une personne réelle.

| Données | Origine | Licence, lue à la source le 22/12/2026 |
|---|---|---|
| Corps de base, morphologies, poids, repères d'articulation | [MPFB2, MakeHuman Community](https://github.com/makehumancommunity/mpfb2), `src/mpfb/data`, commit `30c159e` | [CC0 1.0](https://github.com/makehumancommunity/mpfb2/blob/master/LICENSE.md) pour les données. Le code du même dépôt est en GPL v3 : rien n'en est repris, le lecteur (`corps.py`) est le nôtre. |
| Peau, iris, sourcils, cils, souliers | [MakeHuman system assets](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html) | CC0 1.0, rappelée dans chaque fichier |

Vêtements, plis, cuirs, casquette, cheveux et armes sont faits par `couture.py`, `atours.py` et le fichier de chaque classe.
