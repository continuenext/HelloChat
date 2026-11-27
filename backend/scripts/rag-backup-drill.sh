#!/usr/bin/env bash
# 非破坏性恢复演练：把最近一次 RAG 备份恢复到临时 MySQL/pgvector 数据库，
# 并把 MinIO 归档解压到临时目录；不接触线上库和线上数据卷。
set -euo pipefail
cd "$(dirname "$0")/.."

MYSQL_CONTAINER="${MYSQL_CONTAINER:-hellochat-mysql}"
PGVECTOR_CONTAINER="${PGVECTOR_CONTAINER:-hellochat-pgvector}"
MYSQL_ROOT_PASSWORD="${MYSQL_ROOT_PASSWORD:-root123}"
PGVECTOR_USER="${PGVECTOR_USER:-hellochat}"
PGVECTOR_PASSWORD="${PGVECTOR_PASSWORD:-hellochat123}"

DIR="${1:-}"
if [ -z "$DIR" ]; then
  DIR="$(ls -d backups/rag-* 2>/dev/null | sort | tail -1 || true)"
fi
if [ -z "$DIR" ] || [ ! -d "$DIR" ]; then
  echo "用法：$0 [备份目录]；未指定时使用 backups/rag-* 中最新一份" >&2
  exit 2
fi
DIR="$(cd "$DIR" && pwd)"
for file in mysql-kb.sql pgvector.sql minio-data.tar.gz SHA256SUMS; do
  if [ ! -f "$DIR/$file" ]; then
    echo "备份不完整，缺少：$DIR/$file" >&2
    exit 1
  fi
done
(cd "$DIR" && sha256sum -c SHA256SUMS)

SUFFIX="$$"
MYSQL_DB="hellochat_restore_drill_$SUFFIX"
PG_DB="hellochat_ai_restore_drill_$SUFFIX"
TMP_DIR="$(mktemp -d /tmp/rag-restore-drill.XXXXXX)"

cleanup() {
  docker exec "$MYSQL_CONTAINER" mysql -uroot -p"$MYSQL_ROOT_PASSWORD" \
    -e "DROP DATABASE IF EXISTS \`$MYSQL_DB\`;" >/dev/null 2>&1 || true
  docker exec "$PGVECTOR_CONTAINER" psql -U "$PGVECTOR_USER" -d postgres \
    -c "DROP DATABASE IF EXISTS \"$PG_DB\";" >/dev/null 2>&1 || true
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

echo "[1/3] 恢复 MySQL 到临时库 $MYSQL_DB ..."
docker exec "$MYSQL_CONTAINER" mysql -uroot -p"$MYSQL_ROOT_PASSWORD" \
  -e "DROP DATABASE IF EXISTS \`$MYSQL_DB\`; CREATE DATABASE \`$MYSQL_DB\` CHARACTER SET utf8mb4;" \
  >/dev/null 2>&1
docker exec -i "$MYSQL_CONTAINER" mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DB" \
  < "$DIR/mysql-kb.sql" 2>/dev/null
MYSQL_TABLES=$(docker exec "$MYSQL_CONTAINER" mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -N \
  -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$MYSQL_DB';" 2>/dev/null)
MYSQL_DOCS=$(docker exec "$MYSQL_CONTAINER" mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -N \
  -e "SELECT COUNT(*) FROM \`$MYSQL_DB\`.hc_ai_kb_document;" 2>/dev/null)
echo "    表数=$MYSQL_TABLES 文档数=$MYSQL_DOCS"

echo "[2/3] 恢复 pgvector 到临时库 $PG_DB ..."
docker exec "$PGVECTOR_CONTAINER" psql -U "$PGVECTOR_USER" -d postgres \
  -c "DROP DATABASE IF EXISTS \"$PG_DB\";" >/dev/null 2>&1 || true
docker exec "$PGVECTOR_CONTAINER" psql -U "$PGVECTOR_USER" -d postgres \
  -c "CREATE DATABASE \"$PG_DB\";" >/dev/null
docker exec -i "$PGVECTOR_CONTAINER" psql -v ON_ERROR_STOP=1 -U "$PGVECTOR_USER" -d "$PG_DB" \
  < "$DIR/pgvector.sql" >/dev/null
PG_ROWS=$(docker exec "$PGVECTOR_CONTAINER" psql -U "$PGVECTOR_USER" -d "$PG_DB" -t -A \
  -c "SELECT COUNT(*) FROM hc_ai_embedding;" 2>/dev/null)
echo "    向量数=$PG_ROWS"

echo "[3/3] 解压 MinIO 归档到临时目录 ..."
ARCHIVE_FIRST=$(tar -tzf "$DIR/minio-data.tar.gz" | sed -n '1p')
if printf '%s' "$ARCHIVE_FIRST" | grep -q '^minio-data/'; then
  tar -C "$TMP_DIR" --strip-components=1 -xzf "$DIR/minio-data.tar.gz"
else
  tar -C "$TMP_DIR" -xzf "$DIR/minio-data.tar.gz"
fi
if [ ! -d "$TMP_DIR/hellochat-files" ]; then
  echo "MinIO 归档中没有 hellochat-files 桶" >&2
  exit 1
fi
MINIO_FILES=$(find "$TMP_DIR/hellochat-files" -type f | wc -l | tr -d ' ')
echo "    文件对象数=$MINIO_FILES"

echo "恢复演练通过：$DIR"
echo "  MySQL 临时库已清理，pgvector 临时库已清理，临时目录已清理。"
