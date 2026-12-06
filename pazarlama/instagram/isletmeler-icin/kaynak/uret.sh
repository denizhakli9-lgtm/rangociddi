#!/usr/bin/env bash
# Instagram görsellerini baştan üretir: fotoğrafları hazırlar, slaytları çizer, JPEG'e çevirir.
# Gerekenler: Node 20+, Playwright (Chromium), Python 3 + Pillow + NumPy.
set -euo pipefail
cd "$(dirname "$0")"
ARAC=../../arac

python3 "$ARAC/fotograflar.py" .gecici/fotograflar barber-3 barber-6 hair-3 hair-7 nails-7 spa-8
rm -rf .gecici/png
node "$ARAC/render.mjs" slaytlar.html --scale=2 --out=.gecici/png
python3 "$ARAC/son-islem.py" .gecici/png ../gorseller
