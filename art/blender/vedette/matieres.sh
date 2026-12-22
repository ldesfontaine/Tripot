#!/bin/sh
# Télécharge les photos de matières dont partent les objets vedettes. Elles ne vont ni dans le dépôt ni dans le jeu : seules
# les images cuites y vont. Sources, licences et sommes : SOURCES.md et matieres.sha256.
set -eu
cd "$(dirname "$0")"
mkdir -p photos
prend() { [ -s "photos/$1" ] || curl -fsSL -m 120 -A "Mozilla/5.0" -o "photos/$1" "$2"; }
P=https://dl.polyhaven.org/file/ph-assets/Textures/jpg/2k
prend palissandre.jpg "$P/rosewood_veneer1/rosewood_veneer1_diff_2k.jpg"
prend noyer.jpg "$P/smoked_walnut_veneer/smoked_walnut_veneer_diff_2k.jpg"
prend cuir_relief.jpg "$P/leather_red_02/leather_red_02_nor_gl_2k.jpg"
prend cuir_rugosite.jpg "$P/leather_red_02/leather_red_02_rough_2k.jpg"
prend cuir_fin.jpg "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/leather_red_02/leather_red_02_nor_gl_1k.jpg"
prend laine_fine.jpg "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/caban/caban_nor_gl_1k.jpg"
prend laine_relief.jpg "$P/caban/caban_nor_gl_2k.jpg"
prend chiffres.ttf https://raw.githubusercontent.com/google/fonts/main/ofl/abrilfatface/AbrilFatface-Regular.ttf
if [ -s matieres.sha256 ]; then (cd photos && sha256sum -c ../matieres.sha256); else (cd photos && sha256sum ./* > ../matieres.sha256); fi
