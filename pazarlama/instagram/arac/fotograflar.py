"""Slaytlarda kullanılan fotoğrafları public/ altındaki özgünlerinden hazırlar.

Görseller 2160 px genişlikte çizildiği için 1600 px'lik özgünler önce iki katına
büyütülür ve hafifçe keskinleştirilir. Çıktı klasörü depoya girmez (.gecici/).

    python3 fotograflar.py <çıktı-klasörü> <ad> [<ad> ...]

Ad, public/sector-<ad>.webp dosyasını gösterir (ör. barber-6). Yalnızca kaynağı depo
kökündeki GORSEL-KAYNAKLARI.md dosyasında yazılı gerçek fotoğraflar kullanılır; yapay
zekâ ile hazırlanmış sector-*.webp ve sector-*-2.webp görselleri kullanılmaz.
"""
import sys
from pathlib import Path

from PIL import Image, ImageFilter

PUBLIC = Path(__file__).resolve().parents[3] / 'public'

if len(sys.argv) < 3:
    sys.exit(__doc__)
out, names = Path(sys.argv[1]), sys.argv[2:]
out.mkdir(parents=True, exist_ok=True)
for name in names:
    im = Image.open(PUBLIC / f'sector-{name}.webp').convert('RGB')
    im = im.resize((im.width * 2, im.height * 2), Image.LANCZOS)
    im = im.filter(ImageFilter.UnsharpMask(radius=1.6, percent=45, threshold=2))
    im.save(out / f'{name}.jpg', quality=95, subsampling=0)
    print(f'{name}.jpg  {im.width}x{im.height}')
