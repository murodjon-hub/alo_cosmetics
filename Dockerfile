# syntax=docker/dockerfile:1.7
# ---------- dependencies (incl. dev, for building) ----------
FROM node:22-alpine AS deps
WORKDIR /app
RUN apk add --no-cache openssl
COPY package.json package-lock.json ./
# embedded-postgres (dev-only local test database) is not needed inside the image
RUN npm ci --no-audit --no-fund --omit=optional

# ---------- build ----------
FROM deps AS build
COPY tsconfig.json tsconfig.build.json ./
COPY prisma ./prisma
COPY src ./src
RUN npx prisma generate \
 && npm run build \
 && npm prune --omit=dev --omit=optional

# ---------- runtime ----------
FROM node:22-alpine AS runtime
RUN apk add --no-cache openssl tini
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/prisma ./prisma
COPY --chown=node:node web ./web
COPY --chown=node:node scripts/mongo-rules.mjs ./scripts/mongo-rules.mjs
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/health" >/dev/null 2>&1 || exit 1
ENTRYPOINT ["/sbin/tini", "--"]
# Create the MongoDB indexes from the schema (idempotent), then start.
CMD ["sh", "-c", "./node_modules/.bin/prisma db push --skip-generate && node scripts/mongo-rules.mjs && exec node dist/src/main.js"]
