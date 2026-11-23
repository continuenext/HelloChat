#!/usr/bin/env bash
# 停止本地开发基础设施（保留数据卷）
set -euo pipefail
cd "$(dirname "$0")/.."
docker compose down
echo "已停止。数据卷保留；如需清空数据请执行：docker compose down -v"
