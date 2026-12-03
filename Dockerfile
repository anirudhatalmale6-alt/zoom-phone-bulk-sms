# Hosted build (Render, any Docker host). Data goes to Postgres via DATABASE_URL.
FROM node:22-slim AS build
WORKDIR /app
COPY client/package*.json client/
RUN npm --prefix client ci --no-audit --no-fund
COPY client client
COPY VERSION .
RUN npm --prefix client run build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=10000 COOKIE_SECURE=true
COPY server/package*.json server/
RUN npm --prefix server ci --omit=dev --no-audit --no-fund
COPY server server
COPY --from=build /app/client/dist client/dist
EXPOSE 10000
CMD ["node", "server/src/index.js"]
