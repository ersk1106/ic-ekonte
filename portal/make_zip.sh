#!/bin/sh
# サーバーにアップロードするZIPを作る（dist/icnavi-portal.zip）
# 使い方：cd portal && sh make_zip.sh
set -e
cd "$(dirname "$0")"
python3 build_assets.py
composer install --no-dev --optimize-autoloader --quiet
rm -rf dist && mkdir -p dist/icnavi
cp -r admin assets inc storage vendor vendor-js dist/icnavi/
cp .htaccess .user.ini ai.php api.php c.php file.php index.php install.php tool.php config.sample.php dist/icnavi/
rm -rf dist/icnavi/storage/* && cp storage/.htaccess dist/icnavi/storage/
# 動かすのに要らない部品（テスト・説明）を外して小さくする
find dist/icnavi/vendor -type d \( -name .git -o -name .github -o -name tests -o -name test -o -name examples -o -name docs -o -name scripts \) -prune -exec rm -rf {} +
find dist/icnavi/vendor -type f \( -name '*.md' -o -name 'phpunit*' -o -name '.git*' \) -delete
(cd dist && zip -qr icnavi-portal.zip icnavi)
# サーバーに上げる2つ（ZIP と展開用の unzip.php）をまとめる
mkdir -p dist/set && cp dist/icnavi-portal.zip unzip.php dist/set/
du -sh dist/icnavi dist/icnavi-portal.zip
