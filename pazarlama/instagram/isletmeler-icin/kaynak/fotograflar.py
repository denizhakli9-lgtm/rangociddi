"""Slaytlarda kullanılan fotoğrafları public/ altındaki özgünlerinden hazırlar.

Görseller 2160 px genişlikte çizildiği için 1600 px'lik özgünler önce iki katına
büyütülür ve hafifçe keskinleştirilir. Çıktı .gecici/fotograflar/ klasörüne yazılır
(depoya girmez). Kaynakları: depo kökündeki GORSEL-KAYNAKLARI.md.

    python3 fotograflar.py
"""
from pathlib import Path

from PIL import Image, ImageFilter

HERE = Path(__file__).resolve().parent
PUBLIC = HERE.parents[3] / 'public'
OUT = HERE / '.gecici' / 'fotograflar'

# Yalnızca gerçek (Unsplash) fotoğraflar; yapay zekâ üretimi sector-*.webp ve -2 görselleri kullanılmaz.
PHOTOS = ['barber-3', 'barber-6', 'hair-3', 'hair-7', 'nails-7', 'spa-8']

OUT.mkdir(parents=True, exist_ok=True)
for name in PHOTOS:
    im = Image.open(PUBLIC / f'sector-{name}.webp').convert('RGB')
    im = im.resize((im.width * 2, im.height * 2), Image.LANCZOS)
    im = im.filter(ImageFilter.UnsharpMask(radius=1.6, percent=45, threshold=2))
    im.save(OUT / f'{name}.jpg', quality=95, subsampling=0)
    print(f'{name}.jpg  {im.width}x{im.height}')
