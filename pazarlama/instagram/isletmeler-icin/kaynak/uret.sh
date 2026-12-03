#!/usr/bin/env bash
# Instagram görsellerini baştan üretir: fotoğrafları hazırlar, slaytları çizer, JPEG'e çevirir.
# Gerekenler: Node 20+, Playwright (Chromium), Python 3 + Pillow + NumPy.
set -euo pipefail
cd "$(dirname "$0")"

python3 fotograflar.py
node render.mjs --scale=2 --out=.gecici/png
python3 son-islem.py .gecici/png ../gorseller
