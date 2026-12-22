#!/bin/sh
# Télécharge les données de corps dont partent les personnages réalistes, dans ~/.cache/tripot-sources (hors du dépôt).
# Seules des données CC0 sont lues ; aucun fichier n'est exécuté. Origines et licences : SOURCES.md.
set -eu
base=${TRIPOT_SOURCES:-$HOME/.cache/tripot-sources}
commit=30c159e4632ce72a6c0c6ec9650987cf432608cc
somme=b542127a8e25547c7c29c19f2d1d2adb9a664c80396ecd694095dbc8028a0107
mkdir -p "$base/mpfb"
if [ ! -d "$base/mpfb/depot" ]; then
  git clone --filter=blob:none --no-checkout https://github.com/makehumancommunity/mpfb2 "$base/mpfb/depot"
  git -C "$base/mpfb/depot" sparse-checkout set src/mpfb/data/3dobjs src/mpfb/data/targets src/mpfb/data/mesh_metadata src/mpfb/data/rigs src/mpfb/data/textures
  git -C "$base/mpfb/depot" checkout "$commit"
fi
if [ ! -d "$base/mh-pack" ]; then
  z=$(mktemp -p "$base" paquet.XXXXXX)
  curl -fsSL -m 600 -A "Mozilla/5.0" -o "$z" https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip
  echo "$somme  $z" | sha256sum -c -
  mkdir "$base/mh-pack"
  unzip -q "$z" 'skins/young_*' 'hair/ponytail01/*' 'hair/short0[12]/*' 'eyebrows/*' 'eyelashes/*' 'eyes/*' 'clothes/shoes0*' 'clothes/male_*' 'clothes/female_*' -d "$base/mh-pack"
  rm "$z"
fi
