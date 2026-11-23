#!/usr/bin/env bash
# 停止后台运行的后端应用
set -euo pipefail
cd "$(dirname "$0")/.."

PID_FILE="logs/app.pid"
if [ ! -f "$PID_FILE" ]; then
  echo "未找到 logs/app.pid，应用可能未通过脚本启动"
  exit 0
fi

PID=$(cat "$PID_FILE")
if kill -0 "$PID" 2>/dev/null; then
  kill "$PID"
  for i in $(seq 1 15); do
    if ! kill -0 "$PID" 2>/dev/null; then break; fi
    sleep 1
  done
  if kill -0 "$PID" 2>/dev/null; then
    echo "进程未退出，强制结束"
    kill -9 "$PID" || true
  fi
  echo "已停止应用（PID $PID）"
else
  echo "进程不存在，清理 pid 文件"
fi
rm -f "$PID_FILE"
