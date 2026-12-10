# RECRUIT.AI website. Build from the repository root:
#   docker build -f frontend/Dockerfile -t recruit-ai-web .
# NEXT_PUBLIC_* values are baked into the browser bundle, so pass them as
# --build-arg; they are kept at runtime because next.config.mjs reads them too.
FROM node:22-alpine AS build
WORKDIR /srv/frontend
COPY THIRD_PARTY_NOTICES.md /srv/
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ .
ARG NEXT_PUBLIC_API_URL=http://localhost:8000
ARG NEXT_PUBLIC_APP_URL=http://localhost:3000
ARG NEXT_PUBLIC_SUPPORT_EMAIL=
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL \
    NEXT_PUBLIC_SUPPORT_EMAIL=$NEXT_PUBLIC_SUPPORT_EMAIL \
    NEXT_TELEMETRY_DISABLED=1
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine
WORKDIR /srv/frontend
ARG NEXT_PUBLIC_API_URL=http://localhost:8000
ARG NEXT_PUBLIC_APP_URL=http://localhost:3000
ARG NEXT_PUBLIC_SUPPORT_EMAIL=
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 \
    NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL \
    NEXT_PUBLIC_SUPPORT_EMAIL=$NEXT_PUBLIC_SUPPORT_EMAIL
COPY --from=build /srv/THIRD_PARTY_NOTICES.md /srv/
COPY --from=build /srv/frontend/package.json /srv/frontend/next.config.mjs ./
COPY --from=build /srv/frontend/node_modules ./node_modules
COPY --from=build /srv/frontend/public ./public
COPY --from=build --chown=node /srv/frontend/.next ./.next
USER node

EXPOSE 3000
CMD ["npx", "next", "start"]
