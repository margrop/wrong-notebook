#!/bin/sh
set -e

# Define paths
SOURCE_DB="/app/prisma/dev.db"
TARGET_DB="/app/data/dev.db"
SEED_MARKER="/app/data/.seed_completed"
export MEDIA_STORAGE_DRIVER="${MEDIA_STORAGE_DRIVER:-local}"
export MEDIA_LOCAL_DIR="${MEDIA_LOCAL_DIR:-/app/data/media}"
VERSION_FILE="/app/data/.app_version"
# Use local Prisma CLI from node_modules
PRISMA_BIN="node /app/node_modules/prisma/build/index.js"
# 最终镜像只保留本平台一份查询引擎（见 Dockerfile runner 阶段），迁移与运行时都指向它
PRISMA_CLIENT_DIR="/app/node_modules/.prisma/client"
if [ -z "${PRISMA_QUERY_ENGINE_LIBRARY:-}" ]; then
    for engine in "$PRISMA_CLIENT_DIR"/libquery_engine-*.node "$PRISMA_CLIENT_DIR"/query_engine-*.node; do
        if [ -f "$engine" ]; then
            export PRISMA_QUERY_ENGINE_LIBRARY="$engine"
            break
        fi
    done
fi
SEED_ADMIN_SCRIPT="/app/dist-scripts/scripts/seed-admin.js"
REBUILD_TAGS_SCRIPT="/app/dist-scripts/scripts/rebuild-system-tags.js"
SEED_CHINESE_TAGS_SCRIPT="/app/dist-scripts/scripts/seed-chinese-primary.js"
SEED_UNIVERSITY_GRADES_SCRIPT="/app/dist-scripts/scripts/seed-university-grades.js"

# 版本优先取构建时按 Git 标签注入的 APP_VERSION，为空时回退到 package.json
CURRENT_VERSION="${APP_VERSION:-$(node -p "require('./package.json').version" 2>/dev/null || echo "unknown")}"

# 配置目录默认 /app/config，可用 CONFIG_DIR 放到数据卷内
CONFIG_PATH="${CONFIG_DIR:-/app/config}"

# 以 root 启动时修正数据和配置目录的属主，并降权到 nextjs 运行；
# 以其他用户启动时（如群晖 docker-project 强制使用套件用户）无法也无需改属主，直接以当前用户运行。
if [ "$(id -u)" = "0" ]; then
    RUN_AS="su-exec nextjs:nodejs"
    mkdir -p "$CONFIG_PATH"
    chown -R nextjs:nodejs /app/data "$CONFIG_PATH"
else
    RUN_AS=""
    mkdir -p "$CONFIG_PATH"
fi

# 仅在 root 下有效：把文件属主交给运行用户
own() {
    if [ -n "$RUN_AS" ]; then
        chown nextjs:nodejs "$@"
    fi
}

# 迁移、种子脚本及数据目录写操作统一以运行用户执行：
# root 启动时经 su-exec 降权，避免新建 dev.db-wal/dev.db-shm 等文件属主为 root，
# 降权后 SQLite 写入报 SQLITE_READONLY；非 root 启动时直接执行。
as_user() {
    if [ -n "$RUN_AS" ]; then
        $RUN_AS "$@"
    else
        "$@"
    fi
}

# 以运行用户写入数据目录的标记文件（版本号等），避免 root 直接重定向创建文件
write_marker() {
    file="$1"
    value="$2"
    if [ -n "$RUN_AS" ]; then
        printf '%s\n' "$value" | $RUN_AS tee "$file" > /dev/null
    else
        printf '%s\n' "$value" > "$file"
    fi
}

# 未设置 NEXTAUTH_SECRET 时读取或生成密钥文件；NEXTAUTH_SECRET_FILE 供 NAS 套件避免命令行明文传密钥
SECRET_FILE="${NEXTAUTH_SECRET_FILE:-/app/data/.nextauth_secret}"
if [ -z "${NEXTAUTH_SECRET:-}" ]; then
    if [ ! -s "$SECRET_FILE" ]; then
        echo "[Entrypoint] NEXTAUTH_SECRET 未设置，生成并保存到 $SECRET_FILE"
        (umask 077 && openssl rand -base64 32 > "$SECRET_FILE")
        own "$SECRET_FILE"
    fi
    NEXTAUTH_SECRET="$(cat "$SECRET_FILE")"
    export NEXTAUTH_SECRET
fi

# Remember whether this is an existing installation before copying seed data.
DB_ALREADY_EXISTS=false
# Check if the persistent database exists
if [ ! -s "$TARGET_DB" ]; then
    echo "[Entrypoint] Initializing database..."
    if [ -f "$SOURCE_DB" ]; then
        echo "[Entrypoint] Copying pre-packaged database from $SOURCE_DB to $TARGET_DB"
        cp "$SOURCE_DB" "$TARGET_DB"
        # Ensure correct permissions
        own "$TARGET_DB"
        # Mark as seeded since pre-packaged DB includes seed data
        as_user touch "$SEED_MARKER"
        # Record initial version
        write_marker "$VERSION_FILE" "$CURRENT_VERSION"
    else
        echo "[Entrypoint] Source database not found at $SOURCE_DB. Initializing with migrations."
    fi
else
    DB_ALREADY_EXISTS=true
    echo "[Entrypoint] Database already exists at $TARGET_DB."
fi

# Check for version upgrade
PREVIOUS_VERSION=""
if [ -f "$VERSION_FILE" ]; then
    PREVIOUS_VERSION=$(cat "$VERSION_FILE")
fi

# Run migrations to ensure DB schema is available and up to date.
echo "[Entrypoint] Running database migrations to sync schema..."
cd /app
if ! as_user $PRISMA_BIN migrate deploy --schema=./prisma/schema.prisma; then
    echo "[Entrypoint] Database migration failed; refusing to start." >&2
    exit 1
fi
echo "[Entrypoint] Migrations completed successfully."

# Bootstrap new installations; deployments preserve existing account state.
if [ "$DB_ALREADY_EXISTS" = "true" ] && [ "${PRESERVE_EXISTING_DATA:-false}" = "true" ]; then
    echo "[Entrypoint] Preserving existing accounts; skipping admin seed."
else
    echo "[Entrypoint] Restoring admin role for the existing default admin, if any..."
    as_user node "$SEED_ADMIN_SCRIPT"
fi
as_user touch "$SEED_MARKER" 2>/dev/null

# Check if version changed - rebuild system tags automatically
if [ "$PREVIOUS_VERSION" != "$CURRENT_VERSION" ]; then
    echo "[Entrypoint] Version upgrade detected: $PREVIOUS_VERSION -> $CURRENT_VERSION"
    if [ "$DB_ALREADY_EXISTS" = "true" ] && [ "${PRESERVE_EXISTING_DATA:-false}" = "true" ]; then
        echo "[Entrypoint] Preserving existing system tags and associations."
    else
        echo "[Entrypoint] Rebuilding system tags to sync with new version..."
        as_user node "$REBUILD_TAGS_SCRIPT"
    fi
    # Update version marker
    write_marker "$VERSION_FILE" "$CURRENT_VERSION"
fi

# 旧安装保留标签时也增量补齐语文课程，不重建已有标签或修改题目关联。
as_user node "$SEED_CHINESE_TAGS_SCRIPT"

# 同样增量补齐大学年级根节点，供大学错题本挂载 AI 生成的标签。
as_user node "$SEED_UNIVERSITY_GRADES_SCRIPT"

# HTTPS Setup
# 非 root 运行时默认 8443，compose 将宿主 443 映射到该端口
HTTPS_PORT="${HTTPS_PORT:-8443}"
export HTTPS_PORT
CERT_DIR="${CERT_DIR:-/app/certs}"
CERT_FILE="$CERT_DIR/cert.pem"
KEY_FILE="$CERT_DIR/key.pem"

if [ "$HTTPS_ENABLED" = "true" ]; then
    echo "[Entrypoint] HTTPS enabled"

    # 非 root 启动（如群晖套件用户）时 /app 只读，无法在 /app/certs 建证书；回退到可写的配置目录
    if ! mkdir -p "$CERT_DIR" 2>/dev/null || [ ! -w "$CERT_DIR" ]; then
        CERT_DIR="${CONFIG_PATH}/certs"
        CERT_FILE="$CERT_DIR/cert.pem"
        KEY_FILE="$CERT_DIR/key.pem"
        mkdir -p "$CERT_DIR"
        echo "[Entrypoint] 默认证书目录不可写，改用 $CERT_DIR"
    fi
    own "$CERT_DIR"
    
    # 检查证书是否存在
    if [ ! -f "$CERT_FILE" ] || [ ! -f "$KEY_FILE" ]; then
        echo "[Entrypoint] 证书不存在，自动生成自签名证书..."
        
        # 获取证书 CN（优先使用环境变量，否则使用 localhost）
        CERT_CN="${CERT_DOMAIN:-localhost}"
        # 有效期默认 825 天，兼容 Apple 设备对受信任证书的有效期上限；可用 CERT_DAYS 覆盖
        CERT_DAYS="${CERT_DAYS:-825}"
        # SAN 必须覆盖实际访问地址：IP 用 IP:，域名用 DNS:，并固定附带 localhost/127.0.0.1
        case "$CERT_CN" in
            *[!0-9a-fA-F:.]*) CERT_SAN="DNS:$CERT_CN" ;;
            *) CERT_SAN="IP:$CERT_CN" ;;
        esac
        CERT_SAN="$CERT_SAN,DNS:localhost,IP:127.0.0.1"

        # 生成自签名证书；if 判断让 openssl 失败时仍能打印降级警告，不会被 set -e 提前中止
        if openssl req -x509 -newkey rsa:2048 \
            -keyout "$KEY_FILE" \
            -out "$CERT_FILE" \
            -days "$CERT_DAYS" \
            -nodes \
            -subj "/CN=$CERT_CN" \
            -addext "subjectAltName=$CERT_SAN" \
            2>/dev/null; then
            echo "[Entrypoint] 自签名证书生成成功: CN=$CERT_CN, SAN=$CERT_SAN, 有效期 ${CERT_DAYS} 天"
            own "$CERT_FILE" "$KEY_FILE"
        else
            echo "[Entrypoint] 警告: 证书生成失败，HTTPS 将不可用"
        fi
    else
        echo "[Entrypoint] 使用已有证书: $CERT_FILE"
    fi
    
    # 启动 HTTPS 代理
    if [ -f "$CERT_FILE" ] && [ -f "$KEY_FILE" ]; then
        echo "[Entrypoint] 启动 HTTPS 代理 (端口 $HTTPS_PORT)..."
        $RUN_AS node /app/https-server.js &
    fi
fi

# 以 root 启动时降权到 nextjs，否则以当前用户执行主命令
exec $RUN_AS "$@"
