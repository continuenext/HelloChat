#!/usr/bin/env bash
# 构建（如需要）并后台启动后端应用
set -euo pipefail
cd "$(dirname "$0")/.."

JAR="hellochat-app/target/hellochat-app.jar"
PID_FILE="logs/app.pid"
mkdir -p logs

# 本地密钥/模型配置，.env 已在 .gitignore 中
if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

if [ -f "$PID_FILE" ] && kill -0 "$(cat "$PID_FILE")" 2>/dev/null; then
  echo "应用已在运行，PID $(cat "$PID_FILE")"
  exit 0
fi

if [ ! -f "$JAR" ]; then
  echo "未找到 jar，先执行构建..."
  mvn -DskipTests package
fi

# 本地 MCP 工具服务依赖（仅首次/缺失时安装）
if [ ! -d mcp-server/node_modules ]; then
  echo "安装 MCP 工具服务依赖..."
  npm ci --prefix mcp-server --omit=dev
fi

JAVA_BIN="${JAVA_HOME:-/opt/jdk21}/bin/java"
nohup "$JAVA_BIN" -Xms128m -Xmx512m -jar "$JAR" > logs/app.log 2>&1 &
echo $! > "$PID_FILE"
echo "应用启动中，PID $(cat "$PID_FILE")，日志：logs/app.log"
echo "健康检查：curl http://127.0.0.1:8080/actuator/health"
