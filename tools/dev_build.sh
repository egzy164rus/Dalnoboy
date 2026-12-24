#!/bin/bash
# Пересборка всех модулей (src/all.js) с новой меткой версии, чтобы браузер не брал старый файл из кэша
cd "$(dirname "$0")/.." || exit 1
node tools/build.mjs | sed -n 1p
V=$(date +%s)
sed -i "s|src/all.js?v=[A-Za-z0-9]*\"|src/all.js?v=$V\"|" game/index.html
echo "version $V"
