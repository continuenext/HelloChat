#!/usr/bin/env bash
# 启动本地开发基础设施：MySQL / Redis / MinIO / pgvector
set -euo pipefail
cd "$(dirname "$0")/.."

docker compose up -d

echo "等待 MySQL 健康检查..."
for i in $(seq 1 40); do
  status=$(docker inspect --format '{{.State.Health.Status}}' hellochat-mysql 2>/dev/null || echo starting)
  if [ "$status" = "healthy" ]; then
    echo "MySQL 已就绪"
    break
  fi
  sleep 2
  if [ "$i" -eq 40 ]; then
    echo "MySQL 启动超时，请查看：docker logs hellochat-mysql" >&2
    exit 1
  fi
done

docker compose ps
echo
echo "MySQL   : 127.0.0.1:3307  (db=hellochat, user=hellochat, password=hellochat123)"
echo "Redis   : 127.0.0.1:6379"
echo "MinIO   : http://127.0.0.1:9005  (console http://127.0.0.1:9006, user=hellochat)"
echo "pgvector: 127.0.0.1:5433  (db=hellochat_ai, user=hellochat)"
