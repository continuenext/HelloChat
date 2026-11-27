#!/usr/bin/env bash
# 恢复 rag-backup.sh 生成的备份。会覆盖知识库管理表、pgvector 和 MinIO 数据。
# 默认要求应用已停止，并要求输入 RESTORE 确认；--yes 跳过交互，--force 忽略应用在线检查。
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
APP_HEALTH_URL="${APP_HEALTH_URL:-http://127.0.0.1:8080/actuator/health}"

YES=0
FORCE=0
DIR=""
for arg in "$@"; do
  case "$arg" in
    --yes|-y) YES=1 ;;
    --force) FORCE=1 ;;
    -*) echo "未知参数：$arg" >&2; exit 2 ;;
    *) DIR="$arg" ;;
  esac
done

if [ -z "$DIR" ] || [ ! -d "$DIR" ]; then
  echo "用法：$0 <备份目录> [--yes] [--force]" >&2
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

if [ "$FORCE" -ne 1 ] && curl -fsS --max-time 2 "$APP_HEALTH_URL" >/dev/null 2>&1; then
  echo "应用仍在运行（$APP_HEALTH_URL）。请先执行 scripts/stop-app.sh，或显式加 --force。" >&2
  exit 1
fi

if [ "$YES" -ne 1 ]; then
  echo "即将覆盖 MySQL($MYSQL_DATABASE)、pgvector($PGVECTOR_DATABASE) 和 MinIO 数据。"
  read -r -p "输入 RESTORE 继续：" answer
  if [ "$answer" != "RESTORE" ]; then
    echo "已取消" >&2
    exit 1
  fi
fi

MINIO_VOLUME="$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Source}}{{end}}{{end}}' "$MINIO_CONTAINER")"
if [ -z "$MINIO_VOLUME" ] || [ ! -d "$MINIO_VOLUME" ]; then
  echo "无法定位 MinIO 数据卷目录" >&2
  exit 1
fi

echo "[1/4] 恢复 MySQL 知识库管理表..."
docker exec -i -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" "$MYSQL_CONTAINER" \
  mysql -uroot "$MYSQL_DATABASE" < "$DIR/mysql-kb.sql"

echo "[2/4] 恢复 pgvector..."
docker exec -i -e PGPASSWORD="$PGVECTOR_PASSWORD" "$PGVECTOR_CONTAINER" \
  psql -v ON_ERROR_STOP=1 -U "$PGVECTOR_USER" -d "$PGVECTOR_DATABASE" < "$DIR/pgvector.sql"

echo "[3/4] 恢复 MinIO 数据（原数据保留为 .pre-restore 目录）..."
STAMP="$(date +%Y%m%d-%H%M%S)"
docker stop "$MINIO_CONTAINER" >/dev/null
if [ -e "$MINIO_VOLUME.pre-restore-$STAMP" ]; then
  echo "临时备份目录已存在：$MINIO_VOLUME.pre-restore-$STAMP" >&2
  docker start "$MINIO_CONTAINER" >/dev/null
  exit 1
fi
mv "$MINIO_VOLUME" "$MINIO_VOLUME.pre-restore-$STAMP"
mkdir -p "$MINIO_VOLUME"
rollback_minio() {
  rm -rf "$MINIO_VOLUME"
  mv "$MINIO_VOLUME.pre-restore-$STAMP" "$MINIO_VOLUME"
  docker start "$MINIO_CONTAINER" >/dev/null 2>&1 || true
  echo "MinIO 恢复失败，已回滚到原数据：$MINIO_VOLUME" >&2
}
# 兼容旧版本备份：旧归档根目录是 minio-data/，新归档根目录是桶目录本身
ARCHIVE_FIRST=$(tar -tzf "$DIR/minio-data.tar.gz" | sed -n '1p')
if printf '%s' "$ARCHIVE_FIRST" | grep -q '^minio-data/'; then
  tar -C "$MINIO_VOLUME" --strip-components=1 -xzf "$DIR/minio-data.tar.gz" || {
    rollback_minio
    exit 1
  }
else
  tar -C "$MINIO_VOLUME" -xzf "$DIR/minio-data.tar.gz" || {
    rollback_minio
    exit 1
  }
fi
docker start "$MINIO_CONTAINER" >/dev/null

echo "[4/4] 等待 MinIO 就绪..."
for i in $(seq 1 30); do
  if curl -fsS --max-time 2 http://127.0.0.1:9005/minio/health/live >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

echo "恢复完成。请执行 scripts/start-app.sh 启动应用；旧 MinIO 数据："
echo "  $MINIO_VOLUME.pre-restore-$STAMP"
