#!/bin/sh
# 打包 Chrome Web Store 上传用的 zip：manifest.json 位于 zip 根目录
set -eu
cd "$(dirname "$0")/.."
exec python3 -I tools/package_extension.py
