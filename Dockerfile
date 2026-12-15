# ==============================================================================
# Multi-Stage Dockerfile for GDG On Campus Pamukkale Web Platform
# ==============================================================================

# ------------------------------------------------------------------------------
# 1. Base Development Runtime (used by compose.yaml for local development)
# ------------------------------------------------------------------------------
FROM node:24-bookworm-slim AS base
WORKDIR /app
# npm workspaces: one root lockfile; every workspace manifest must be present for `npm ci -w`.
# Workspaces are selected by package name (a path like `frontend` would also match frontend/hackaton).
COPY package.json package-lock.json ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/
COPY frontend/hackaton/package.json ./frontend/hackaton/
COPY frontend/site/package.json ./frontend/site/

FROM base AS backend
RUN MONGOMS_DISABLE_POSTINSTALL=1 npm ci --workspace backend --no-audit --no-fund
COPY backend/src ./backend/src
COPY shared ./shared
WORKDIR /app/backend
EXPOSE 5000
CMD ["/app/node_modules/.bin/nodemon", "--watch", "src", "--watch", "/app/shared", "--ext", "js,mjs,json", "src/server.js"]

FROM base AS panel
RUN npm ci --workspace gdg-pau-panel --no-audit --no-fund
WORKDIR /app/frontend
COPY frontend/index.html frontend/vite.config.js ./
COPY frontend/src ./src
COPY frontend/public ./public
EXPOSE 5174
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]

FROM base AS hackaton
RUN npm ci --workspace gdg-pau-hackathon --no-audit --no-fund
WORKDIR /app/frontend/hackaton
COPY frontend/hackaton/index.html frontend/hackaton/vite.config.js frontend/hackaton/maintenance-plugin.js ./
COPY frontend/hackaton/src ./src
COPY frontend/hackaton/public ./public
COPY shared /app/shared
EXPOSE 5173
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]

FROM base AS site
RUN npm ci --workspace gdg-pau-site --no-audit --no-fund
WORKDIR /app/frontend/site
COPY frontend/site/index.html frontend/site/vite.config.js ./
COPY frontend/site/src ./src
COPY frontend/site/public ./public
EXPOSE 5175
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]

# ------------------------------------------------------------------------------
# 2. Stage 1: Production Frontend Builder (Builds panel, hackaton and homepage site)
# ------------------------------------------------------------------------------
FROM node:24-bookworm-slim AS frontend-builder
WORKDIR /app
# Vite inlines VITE_* at build time, so the Google client ID must be a build arg, not runtime env.
ARG VITE_GOOGLE_CLIENT_ID=""
ENV VITE_GOOGLE_CLIENT_ID=${VITE_GOOGLE_CLIENT_ID}

# Vite embeds VITE_* values at build time; runtime env cannot change them.
# Empty VITE_API_URL = same-origin /api/v1 through Nginx.
ARG VITE_API_URL=""
ARG VITE_GOOGLE_CLIENT_ID=""
ENV VITE_API_URL=${VITE_API_URL}
ENV VITE_GOOGLE_CLIENT_ID=${VITE_GOOGLE_CLIENT_ID}
# The homepage defaults to mock data; a production image must call the real API (fixed, not a build arg).
ENV VITE_USE_MOCK=false

# Shared content models required during build
COPY shared ./shared

# Install the three frontends from the root workspace lockfile
COPY package.json package-lock.json ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/
COPY frontend/hackaton/package.json ./frontend/hackaton/
COPY frontend/site/package.json ./frontend/site/
RUN npm ci --workspace gdg-pau-panel --workspace gdg-pau-hackathon --workspace gdg-pau-site --no-audit --no-fund

# Build Admin Panel, Hackathon Showcase Site and Homepage
COPY frontend ./frontend
RUN npm run build --workspace gdg-pau-panel --workspace gdg-pau-hackathon --workspace gdg-pau-site

# ------------------------------------------------------------------------------
# 3. Production Reverse Proxy & Static Web Serving (Nginx)
# ------------------------------------------------------------------------------
FROM nginx:alpine AS reverse-proxy
COPY nginx/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=frontend-builder /app/frontend/dist /usr/share/nginx/html/panel
# Homepage at /, hackathon (built with base /hackathon/) in its subfolder.
COPY --from=frontend-builder /app/frontend/site/dist /usr/share/nginx/html/site
COPY --from=frontend-builder /app/frontend/hackaton/dist /usr/share/nginx/html/site/hackathon
EXPOSE 80 443 8080
CMD ["nginx", "-g", "daemon off;"]

# ------------------------------------------------------------------------------
# 4. Stage 2: Production Node.js Runtime for Backend API
# ------------------------------------------------------------------------------
FROM node:24-bookworm-slim AS production
WORKDIR /app
ENV NODE_ENV=production

# Install only the backend's production dependencies from the workspace lockfile
COPY package.json package-lock.json ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/
COPY frontend/hackaton/package.json ./frontend/hackaton/
COPY frontend/site/package.json ./frontend/site/
RUN MONGOMS_DISABLE_POSTINSTALL=1 npm ci --workspace backend --omit=dev --no-audit --no-fund
WORKDIR /app/backend

# Copy backend source code and shared models
COPY backend/src ./src
COPY shared /app/shared

# Static frontends are served by the reverse-proxy image only; the API image
# does not depend on frontend-builder (and its build args).

# Expose backend API port
EXPOSE 5000

# Healthcheck configuration
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:5000/ready').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

# Start production server
CMD ["node", "src/server.js"]
