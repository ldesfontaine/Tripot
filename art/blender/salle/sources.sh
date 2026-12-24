#!/bin/sh
# Photos libres dont partent les matières de la grande salle : hors du dépôt, dans ~/.cache/tripot-sources/salle. Ni dans le dépôt, ni dans le jeu :
# seules les feuilles fabriquées par matieres.py y vont. Origines et licences : SOURCES.md ; sommes : sources.sha256.
set -eu
ici=$(cd "$(dirname "$0")" && pwd)
vers="${TRIPOT_SOURCES:-$HOME/.cache/tripot-sources}/salle"
mkdir -p "$vers" && cd "$vers"
P=https://dl.polyhaven.org/file/ph-assets/Textures/jpg
prend() { mkdir -p "$1"; [ -s "$1/$2.jpg" ] || curl -fsSL -m 120 -A "Mozilla/5.0" -o "$1/$2.jpg" "$P/$3/$1/${1}_$2_$3.jpg"; }
prend black_walnut_veneer_01 diff 2k; prend black_walnut_veneer_02 diff 2k; prend rosewood_veneer1 diff 2k
prend velour_velvet diff 1k; prend dirty_carpet disp 1k; prend leather_red_02 rough 1k
for m in Marble012 Marble016; do
  mkdir -p "$m"
  [ -s "$m/diff.jpg" ] && continue
  curl -fsSL -m 120 -A "Mozilla/5.0" -o "$m/a.zip" "https://ambientcg.com/get?file=${m}_2K-JPG.zip"
  # Une seule image sort de l'archive, sous un nom choisi ici.
  python3 -I -c "import sys, zipfile; z = zipfile.ZipFile(sys.argv[1]); open(sys.argv[2], 'wb').write(z.read(sys.argv[3]))" "$m/a.zip" "$m/diff.jpg" "${m}_2K-JPG_Color.jpg"
  rm "$m/a.zip"
done
sha256sum -c "$ici/sources.sha256"
