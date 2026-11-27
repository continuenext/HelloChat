#!/usr/bin/env bash
# RAG 一致性备份：MySQL 管理表 + pgvector 向量 + MinIO 原始文档。
# 备份目录默认在 backend/backups/rag-<时间>，已在 .gitignore 中排除。
set -euo pipefail
cd "$(dirname "$0")/.."

MYSQL_CONTAINER="${MYSQL_CONTAINER:-hellochat-mysql}"
PGVECTOR_CONTAINER="${PGVECTOR_CONTAINER:-hellochat-pgvector}"
MINIO_CONTAINER="${MINIO_CONTAINER:-hellochat-minio}"
MYSQL_ROOT_PASSWORD="${MYSQL_ROOT_PASSWORD:-root123}"
MYSQL_DATABASE="${MYSQL_DATABASE:-hellochat}"
PGVECTOR_USER="${PGVECTOR_USER:-hellochat}"
PGVECTOR_DATABASE="${PGVECTOR_DATABASE:-hellochat_ai}"
PGVECTOR_PASSWORD="${PGVECTOR_PASSWORD:-hellochat123}"

STAMP="$(date +%Y%m%d-%H%M%S)"
DEST="${BACKUP_DIR:-backups/rag-$STAMP}"
if [ -e "$DEST" ]; then
  echo "备份目录已存在：$DEST" >&2
  exit 1
fi
mkdir -p "$DEST"
chmod 700 "$DEST"

for container in "$MYSQL_CONTAINER" "$PGVECTOR_CONTAINER" "$MINIO_CONTAINER"; do
  if ! docker inspect "$container" >/dev/null 2>&1; then
    echo "容器不存在：$container" >&2
    exit 1
  fi
  if [ "$(docker inspect -f '{{.State.Running}}' "$container")" != "true" ]; then
    echo "容器未运行：$container" >&2
    exit 1
  fi
done

echo "[1/4] 备份 MySQL 知识库管理表..."
docker exec -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" "$MYSQL_CONTAINER" \
  mysqldump -uroot --single-transaction --no-tablespaces --add-drop-table \
  "$MYSQL_DATABASE" \
  hc_ai_kb hc_ai_kb_folder hc_ai_kb_document hc_ai_kb_document_version hc_ai_kb_chunk \
  hc_ai_kb_job hc_ai_kb_acl hc_ai_chat_scope hc_ai_conversation hc_ai_message \
  hc_ai_usage_daily \
  > "$DEST/mysql-kb.sql"

echo "[2/4] 备份 pgvector..."
docker exec -e PGPASSWORD="$PGVECTOR_PASSWORD" "$PGVECTOR_CONTAINER" \
  pg_dump -U "$PGVECTOR_USER" -d "$PGVECTOR_DATABASE" \
  --clean --if-exists --no-owner --no-privileges \
  > "$DEST/pgvector.sql"

echo "[3/4] 备份 MinIO 对象..."
if docker exec "$MINIO_CONTAINER" sh -c 'command -v tar >/dev/null 2>&1'; then
  docker exec "$MINIO_CONTAINER" tar -C /data -czf - . > "$DEST/minio-data.tar.gz"
else
  mkdir -p "$DEST/minio-data"
  docker cp "$MINIO_CONTAINER:/data/." "$DEST/minio-data/"
  # 统一归档根目录：解压后直接得到桶目录，不额外套一层 minio-data/
  tar -C "$DEST/minio-data" -czf "$DEST/minio-data.tar.gz" .
  rm -rf "$DEST/minio-data"
fi

echo "[4/4] 写入清单与校验和..."
MINIO_VOLUME="$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Source}}{{end}}{{end}}' "$MINIO_CONTAINER")"
cat > "$DEST/manifest.txt" <<EOF
created_at=$(date -Iseconds)
mysql_database=$MYSQL_DATABASE
mysql_container=$MYSQL_CONTAINER
pgvector_database=$PGVECTOR_DATABASE
pgvector_container=$PGVECTOR_CONTAINER
minio_container=$MINIO_CONTAINER
minio_volume=$MINIO_VOLUME
app_version=$(git rev-parse --short HEAD 2>/dev/null || echo unknown)
EOF
chmod 600 "$DEST"/*.sql "$DEST"/*.tar.gz "$DEST/manifest.txt"
(cd "$DEST" && sha256sum mysql-kb.sql pgvector.sql minio-data.tar.gz > SHA256SUMS)
chmod 600 "$DEST/SHA256SUMS"

echo "备份完成：$DEST"
du -sh "$DEST"
