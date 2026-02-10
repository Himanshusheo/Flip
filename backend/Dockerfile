# Build stage
FROM node:20-slim AS builder
WORKDIR /app
COPY package*.json tsconfig.json ./
COPY src ./src
RUN npm ci && npm run build

# Runtime: Node + Helm (for store provisioning)
FROM node:20-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl ca-certificates \
    && curl -fsSL https://raw.githubusercontent.com/helm/helm/main/scripts/get-helm-3 | bash \
    && apt-get clean && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY package*.json ./

# Chart is copied from context when building (docker build -f backend/Dockerfile . with charts in context)
COPY charts/store-woocommerce /app/charts/store-woocommerce

ENV CHARTS_PATH=/app/charts/store-woocommerce
ENV NODE_ENV=production
USER 1000
EXPOSE 8080
CMD ["node", "dist/index.js"]
