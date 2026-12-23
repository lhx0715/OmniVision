#!/bin/zsh
# 双击启动本地工作区，所有路径修改仅对当前进程生效。
set -eu
cd "${0:A:h}"
runtime=""
for dir in $path /opt/homebrew/bin /usr/local/bin "$HOME"/.nvm/versions/node/*/bin(NOn) "$HOME"/.workbuddy/binaries/node/versions/*/bin(NOn); do
  if [[ -x "$dir/npm" && -x "$dir/node" ]] && "$dir/node" -e 'const [major,minor] = process.versions.node.split(".").map(Number);process.exit(major===24 || major===22 && minor>=12 ? 0 : 1)'; then
    runtime="$dir"
    export PATH="$dir:$PATH"
    break
  fi
done
if [[ -z "$runtime" ]]; then
  echo "请先安装 Node.js 22.12+ 或 24 LTS（https://nodejs.org/），再双击启动。"
  exit 1
fi
if [[ ! -x node_modules/.bin/vite || ! -f node_modules/.prisma/client/index.js || package-lock.json -nt node_modules/.package-lock.json ]]; then
  npm ci --no-fund
fi
export OMNIVISION_OPEN="${OMNIVISION_OPEN:-1}"
exec npm run dev
