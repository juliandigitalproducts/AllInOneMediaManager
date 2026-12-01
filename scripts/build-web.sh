#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Julian Digital Products
# Builds the STRATO/static-webspace package in ../builds/web:
#   index.html (landing), .htaccess, app/ (web app). Installers are the assets
#   of the Forgejo release for the same version (published by
#   .forgejo/workflows/release.yml), not files on the webspace.
set -euo pipefail
cd "$(dirname "$0")/.."
out=../builds/web
V=$(node -p "require('./package.json').version")
npm run build:web
rm -rf "$out/app"
mkdir -p "$out/app"
sed "s/{{VERSION}}/$V/g" web/site/index.html > "$out/index.html"
cp web/site/.htaccess "$out/.htaccess"
cp -R dist-web/. "$out/app/"
[ -f web/site/app.htaccess ] && cp web/site/app.htaccess "$out/app/.htaccess"   # optional: not part of the public source
[ -f web/site/app-index.php ] && cp web/site/app-index.php "$out/app/index.php"   # optional: entry behind the AIO gate (/gate/)
echo "Upload the content of $out to your webspace (e.g. via SFTP)."
