# One image recipe for every BloodLink microservice:
#   docker build --build-arg SERVICE=donor-service -t bloodlink/donor-service .
# Each image contains ONLY its service + the shared toolkit (no other service's code).

# --- build stage: has the tools to compile sqlite3 if its prebuilt binary cannot be downloaded
FROM node:22-trixie-slim AS build
# (before ARG SERVICE, so the 9 images share this layer)
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY shared ./shared
ARG SERVICE
COPY services/${SERVICE}/package.json ./services/${SERVICE}/package.json
WORKDIR /app/services/${SERVICE}
# --install-links: copy the shared toolkit (and its dependencies) into the service like a normal package
RUN --mount=type=cache,target=/root/.npm npm install --omit=dev --install-links --no-audit --no-fund

# --- runtime stage: small image, no compilers
FROM node:22-trixie-slim
ARG SERVICE
WORKDIR /app/services/${SERVICE}
COPY --from=build /app/services/${SERVICE}/node_modules ./node_modules
COPY services/${SERVICE} ./
ENV DATA_DIR=/data
RUN mkdir -p /data && chown node:node /data
VOLUME ["/data"]
USER node
CMD ["node", "src/server.js"]
