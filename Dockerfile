FROM node:lts-slim AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build
RUN npx tsc -p tsconfig.server.json
# better-sqlite3 13+ ships its N-API prebuilds; nothing to compile
RUN npm ci --omit=dev --ignore-scripts

FROM node:lts-slim
WORKDIR /app
COPY --from=builder /app/node_modules    ./node_modules
COPY --from=builder /app/dist            ./dist
COPY --from=builder /app/dist-server     ./dist-server
COPY package.json docker-entrypoint.sh LICENSE ./
COPY drizzle ./drizzle
RUN chmod +x docker-entrypoint.sh

EXPOSE 3000
ENV NODE_ENV=production \
    PORT=3000 \
    TORAH_HOST=0.0.0.0 \
    TORAH_DB_PATH=/data/torah.db

VOLUME ["/data"]
ENTRYPOINT ["./docker-entrypoint.sh"]
