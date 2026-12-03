# Headwaters Carbon Accounting: production image
# Build:  docker build -t headwaters .
# Run:    docker run -p 5000:5000 --env-file .env headwaters

FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=5000
COPY package.json package-lock.json ./
# Dev dependencies stay installed: `npm run db:push` (drizzle-kit + tsx) runs at startup.
RUN npm ci && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY data ./data
COPY shared ./shared
COPY server ./server
COPY scripts ./scripts
COPY drizzle.config.ts tsconfig.json ./
USER node
EXPOSE 5000
# Sync the database schema, then start the server.
CMD ["sh", "-c", "npm run db:push && node dist/index.cjs"]
