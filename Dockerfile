# ---------- build ----------
FROM node:22-alpine AS build
WORKDIR /app

ARG VITE_SENTRY_DSN=""
ARG VITE_SENTRY_ENVIRONMENT="production"
ARG VITE_SENTRY_TRACES_SAMPLE_RATE="0"
ENV VITE_SENTRY_DSN=$VITE_SENTRY_DSN
ENV VITE_SENTRY_ENVIRONMENT=$VITE_SENTRY_ENVIRONMENT
ENV VITE_SENTRY_TRACES_SAMPLE_RATE=$VITE_SENTRY_TRACES_SAMPLE_RATE

COPY package*.json ./
RUN npm ci

COPY . .
RUN npx prisma generate
RUN npm run build

# ---------- migrations (one-off service in docker-compose) ----------
FROM build AS migrate
WORKDIR /app
CMD ["./node_modules/.bin/prisma", "migrate", "deploy"]

# ---------- runtime ----------
FROM node:22-alpine
WORKDIR /app

ENV NODE_ENV=production

COPY --chown=node:node package*.json ./
RUN npm ci --omit=dev && npm cache clean --force \
 && rm -rf node_modules/prisma node_modules/@prisma/engines node_modules/@prisma/config \
           node_modules/@prisma/fetch-engine node_modules/@prisma/get-platform \
           node_modules/effect node_modules/deepmerge-ts node_modules/fast-check \
           node_modules/typescript node_modules/three node_modules/react node_modules/react-dom \
           node_modules/react-router node_modules/react-router-dom node_modules/scheduler \
           node_modules/socket.io-client node_modules/engine.io-client \
           node_modules/@sentry/react node_modules/@sentry/browser \
           node_modules/rollup node_modules/@rollup node_modules/oxc-parser \
           node_modules/playwright node_modules/@playwright

COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/node_modules/.prisma ./node_modules/.prisma

USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/server/index.js"]
