#!/usr/bin/env bash
# HelloChat 前端原型部署脚本
# 用法：bash scripts/deploy-demo.sh
set -euo pipefail

SRC="/root/workspace/HelloChat/frontend"
DEST="/data/apps/hellochat"

if [ "$(id -u)" -ne 0 ]; then
  echo "请以 root 运行：sudo bash $0" >&2
  exit 1
fi

if [ ! -f "$SRC/index.html" ]; then
  echo "找不到前端源码：$SRC/index.html" >&2
  exit 1
fi

mkdir -p "$DEST"
cp -a "$SRC"/. "$DEST"/
chmod -R a+rX "$DEST"

nginx -t
systemctl reload nginx

echo "✅ 部署完成：http://<服务器公网IP>/hellochat/"
echo "   源码目录：$SRC"
echo "   站点目录：$DEST"
