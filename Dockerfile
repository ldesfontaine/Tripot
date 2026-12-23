# Image de production de Tripot : le serveur assemblé, le client construit, rien d'autre.
FROM node:24-bookworm-slim AS build
WORKDIR /src
RUN corepack enable pnpm
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/client/package.json apps/client/
COPY apps/server/package.json apps/server/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile
COPY apps apps
COPY packages packages
RUN pnpm build && pnpm --filter @tripot/server deploy --prod /out && rm -rf /out/src /out/dist/*.map && mkdir /data-vide

FROM gcr.io/distroless/nodejs24-debian13:nonroot
WORKDIR /tripot
COPY --from=build --chown=nonroot:nonroot /out/dist apps/server/dist
COPY --from=build --chown=nonroot:nonroot /out/node_modules/ws node_modules/ws
COPY --from=build --chown=nonroot:nonroot /src/apps/client/dist apps/client/dist
# Un volume neuf reprend le propriétaire de ce dossier. Sans lui, il appartient à root et le serveur ne peut rien y écrire.
COPY --from=build --chown=nonroot:nonroot /data-vide /data
# Dans le conteneur on écoute partout ; c'est la publication du port (127.0.0.1) qui protège.
ENV NODE_ENV=production NODE_OPTIONS=--max-old-space-size=96 TRIPOT_HOST=0.0.0.0 TRIPOT_ALLOW_INSECURE_PUBLIC=1 TRIPOT_PORT=8787 TRIPOT_DATA_DIR=/data
VOLUME /data
EXPOSE 8787
CMD ["apps/server/dist/index.js"]
