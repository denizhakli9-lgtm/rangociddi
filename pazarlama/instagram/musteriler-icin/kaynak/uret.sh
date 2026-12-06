#!/usr/bin/env bash
# Instagram görsellerini baştan üretir: fotoğrafları hazırlar, slaytları çizer, JPEG'e çevirir.
# Uygulama ekran görüntüleri (ekranlar/) burada yenilenmez; onlar için: node ekran-al.mjs
# Gerekenler: Node 20+, Playwright (Chromium), Python 3 + Pillow + NumPy.
set -euo pipefail
cd "$(dirname "$0")"
ARAC=../../arac

python3 "$ARAC/fotograflar.py" .gecici/fotograflar hair-5 nails-7 beauty-7 barber-3 spa-8 hair-6
rm -rf .gecici/png
# Beş görsel tek tuvalde (5400×1350) yan yana durur; --width tuvalin genişliğidir.
node "$ARAC/render.mjs" slaytlar.html --scale=2 --out=.gecici/png --width=5400
# Görsel adı değişirse eskisi yükleme klasöründe kalmasın.
rm -f ../gorseller/*.jpg
python3 "$ARAC/son-islem.py" .gecici/png ../gorseller --bitisik
