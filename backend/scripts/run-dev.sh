#!/usr/bin/env bash
# 本地构建并前台启动后端
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -f "hellochat-app/target/hellochat-app.jar" ]; then
  mvn -DskipTests package
fi

exec "${JAVA_HOME:-/opt/jdk21}/bin/java" -jar hellochat-app/target/hellochat-app.jar
