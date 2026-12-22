# Atelier 3D de Tripot : Blender officiel, sans écran. Sert à fabriquer les modèles, jamais à construire ni à
# lancer le jeu. Voir docs/MODELES.md.
FROM debian:13-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979 AS telechargement
# Version LTS. Changer les deux lignes ensemble ; la somme vient de blender-<version>.sha256, chez l'éditeur.
ARG BLENDER=5.2.6
ARG SOMME=cb46b4a3f2cb033e4a1813d024ca5b184bd8738194e5aca8e6d313cd8a4cde4e
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl xz-utils
RUN curl -fsSLo /tmp/blender.tar.xz "https://download.blender.org/release/Blender${BLENDER%.*}/blender-${BLENDER}-linux-x64.tar.xz" \
 && echo "${SOMME}  /tmp/blender.tar.xz" | sha256sum -c - \
 && mkdir /opt/blender && tar -xJf /tmp/blender.tar.xz -C /opt/blender --strip-components=1 && rm /tmp/blender.tar.xz

FROM debian:13-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979
RUN apt-get update \
 && apt-get install -y --no-install-recommends libx11-6 libxi6 libxxf86vm1 libxfixes3 libxrender1 libxkbcommon0 libsm6 libice6 libgl1 libegl1 libgomp1 \
 && rm -rf /var/lib/apt/lists/*
COPY --from=telechargement /opt/blender /opt/blender
RUN useradd --uid 1000 --create-home atelier
USER atelier
ENV HOME=/tmp PYTHONDONTWRITEBYTECODE=1
WORKDIR /atelier
ENTRYPOINT ["/opt/blender/blender", "--background", "--factory-startup", "--python-exit-code", "1"]
