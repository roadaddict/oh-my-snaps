#!/usr/bin/env bash
# Stage the Vite-built dist/ web app into www/ for Capacitor Android packaging.
# www/ is generated — never edit files inside it directly.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -f dist/index.html ]; then
  npm run build
fi

rm -rf www
cp -R dist www

echo "www/ staged: $(du -sh www | cut -f1)"
