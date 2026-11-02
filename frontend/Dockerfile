# syntax=docker/dockerfile:1.7
# Контекст сборки — корень проекта (нужны frontend/ и simulator/)
# ---------- сборка тренажёра и оболочки ----------
FROM node:22-alpine AS build
WORKDIR /src
COPY simulator/package.json simulator/package-lock.json ./simulator/
RUN cd simulator && npm ci --no-audit --no-fund
COPY frontend/package.json frontend/package-lock.json ./frontend/
RUN cd frontend && npm ci --no-audit --no-fund
COPY simulator ./simulator
COPY frontend ./frontend
ARG SIM_VERSION=""
RUN cd simulator && SIM_VERSION="$SIM_VERSION" node build.mjs ../frontend/public/sim \
 && cd ../frontend && npm run build

# ---------- Nginx без прав root ----------
FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime
COPY --from=build /src/frontend/dist /usr/share/nginx/html
COPY infra/nginx/default.conf.template /etc/nginx/templates/default.conf.template
ENV BACKEND_UPSTREAM=backend:3000 \
    CSP_EXTRA="" \
    NGINX_ENTRYPOINT_QUIET_LOGS=1
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --retries=3 CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
