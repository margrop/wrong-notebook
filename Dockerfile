ARG NODE_IMAGE=node:24-alpine
FROM ${NODE_IMAGE} AS base

# Install dependencies only when needed
FROM base AS deps
# Check https://github.com/nodejs/docker-node/tree/b4117f9333da4138b03a546ec926ef50a31506c3#nodealpine to understand why libc6-compat might be needed.
# 测试与构建需要的系统包放在复制源码之前，源码变化时不必重新下载
RUN apk add --no-cache libc6-compat python3 openssl bash
WORKDIR /app

# Install dependencies and generate Prisma Client once; cached until lockfile or schema changes
COPY package.json package-lock.json ./
COPY prisma/schema.prisma ./prisma/schema.prisma
RUN --mount=type=cache,target=/root/.npm \
    npm ci --no-audit --no-fund && npx prisma generate

# Pre-compile runtime scripts and initialize seed database in an isolated stage
# so code-only changes reuse the cached database layer and BuildKit can run it in parallel.
FROM deps AS db-builder
ENV DATABASE_URL="file:/app/prisma/dev.db"
COPY prisma ./prisma
COPY scripts/runtime-scripts.manifest.json scripts/rebuild-system-tags.ts scripts/seed-chinese-primary.ts scripts/seed-university-grades.ts scripts/seed-admin.js ./scripts/
COPY src/lib/tags/data ./src/lib/tags/data
COPY src/lib/tags/seed/seed-chinese-tags.ts src/lib/tags/seed/rebuild.ts src/lib/tags/seed/university-grades.ts ./src/lib/tags/seed/
COPY src/lib/error-message.ts src/lib/logger.ts src/lib/debug-log.ts ./src/lib/
RUN npx tsc scripts/rebuild-system-tags.ts scripts/seed-chinese-primary.ts scripts/seed-university-grades.ts --outDir dist-scripts --esModuleInterop --resolveJsonModule --skipLibCheck --module commonjs --target ES2022 \
    && npx prisma migrate deploy \
    && npx prisma db seed \
    && node ./dist-scripts/scripts/rebuild-system-tags.js

# CI uses the same Node version and native dependencies as production builds.
FROM deps AS ci
WORKDIR /app
# QEMU 模拟构建其他架构时测试会慢数倍，可调大单个测试和钩子的超时（毫秒）
ARG TEST_TIMEOUT_MS=5000
COPY . .
RUN npm test -- --testTimeout="${TEST_TIMEOUT_MS}" --hookTimeout="${TEST_TIMEOUT_MS}" \
    && sh -n docker-entrypoint.sh \
    && bash -n scripts/ci.sh scripts/build-image.sh

# Rebuild the source code only after the checks pass.
FROM ci AS builder

# Next.js collects completely anonymous telemetry data about general usage.
# Learn more here: https://nextjs.org/telemetry
# Uncomment the following line in case you want to disable telemetry during the build.
ENV NEXT_TELEMETRY_DISABLED=1
# 构建时替换 AI 账户实现（相对项目根目录的文件路径，见 doc/FORK_EXTENSION_POINTS.md），留空使用默认实现
ARG AI_ACCOUNT_EXTENSION=
ARG APP_SHELL_EXTENSION=

# 挂载 .next/cache 避免将构建缓存写入镜像层；清理 standalone 中被文件追踪带入的源码与重复的 Prisma 副本
RUN --mount=type=cache,target=/app/.next/cache \
    npm run build \
    && find .next/standalone -mindepth 1 -maxdepth 1 \
       ! -name 'server.js' ! -name 'package.json' ! -name '.next' ! -name 'node_modules' \
       -exec rm -rf {} + \
    && rm -rf .next/standalone/node_modules/.prisma .next/standalone/node_modules/@prisma

# Production image, copy all the files and run next
FROM base AS runner
WORKDIR /app

# Existing installations keep their accounts and tag IDs during deployment.
ENV PRESERVE_EXISTING_DATA=true
ENV NODE_ENV=production
# Uncomment the following line in case you want to disable telemetry during runtime.
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
# set hostname to localhost
ENV HOSTNAME="0.0.0.0"
# Point to the persistent data location
ENV DATABASE_URL="file:/app/data/dev.db"
ENV AUTH_TRUST_HOST=true
# 匿名遥测的部署形态
ENV WN_PLATFORM=docker

# Install dependencies, create user and persistent data directory before revision args so this layer stays cached
RUN apk add --no-cache su-exec openssl \
    && addgroup --system --gid 1001 nodejs \
    && adduser --system --uid 1001 nextjs \
    && mkdir -p /app/data /app/config \
    && chown -R nextjs:nodejs /app/data /app/config

# Copy Prisma CLI and engine files from deps, pruning duplicates in the same layer so removed
# engines do not stay in the image; keep one platform query engine plus schema engine for migrations.
COPY scripts/package/prune-prisma.mjs ./prune-prisma.mjs
RUN --mount=type=bind,from=deps,source=/app/node_modules,target=/tmp/deps \
    mkdir -p /app/node_modules \
    && cp -R /tmp/deps/.prisma /tmp/deps/prisma /tmp/deps/@prisma /app/node_modules/ \
    && node ./prune-prisma.mjs /app/node_modules \
    && rm -f ./prune-prisma.mjs \
    && chown -R nextjs:nodejs /app/node_modules/.prisma /app/node_modules/prisma /app/node_modules/@prisma

# Copy Prisma schema, migrations, pre-seeded database and runtime scripts from db-builder
COPY --from=db-builder --chown=nextjs:nodejs /app/prisma ./prisma
COPY --from=db-builder --chown=nextjs:nodejs /app/dist-scripts ./dist-scripts
COPY --from=db-builder --chown=nextjs:nodejs /app/scripts/seed-admin.js ./dist-scripts/scripts/seed-admin.js
COPY --from=db-builder --chown=nextjs:nodejs /app/scripts/runtime-scripts.manifest.json ./dist-scripts/scripts/runtime-scripts.manifest.json

# Copy static assets and entrypoint scripts; /app/config 由运行时挂载，构建时只留空目录
COPY public ./public
COPY --chown=nextjs:nodejs --chmod=755 docker-entrypoint.sh ./
COPY --chown=nextjs:nodejs https-server.js ./

# Automatically leverage output traces to reduce image size
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

ARG APP_REVISION=unknown
ENV APP_REVISION=${APP_REVISION}
# 由 Git 标签得出的版本号，留空时运行时回退到 package.json 的版本
ARG APP_VERSION=
ENV APP_VERSION=${APP_VERSION}
LABEL org.opencontainers.image.source="https://github.com/margrop/wrong-notebook" \
      org.opencontainers.image.revision="${APP_REVISION}" \
      org.opencontainers.image.version="${APP_VERSION}"

EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=45s --retries=4 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(async r=>{if(!r.ok||(await r.json()).status!=='ok')process.exit(1);process.exit(0)}).catch(()=>process.exit(1))"

# Use entrypoint script to handle DB initialization
ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["node", "server.js"]
