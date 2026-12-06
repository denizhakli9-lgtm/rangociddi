"""Slayt PNG'lerini Instagram'a hazır JPEG'e çevirir ve toplu önizlemeyi oluşturur.

Düz renkli ve geçişli alanlarda sıkıştırma bantlaşmasını önlemek için çok hafif,
tek renkli bir gren ekler; sonra yüksek kaliteli (4:4:4) sRGB JPEG olarak kaydeder.

    python3 son-islem.py <png-klasörü> <çıktı-klasörü> [--bitisik]

--bitisik: görselleri tek tuvalden kesilen (kesintisiz) gönderiler için; önizlemede görseller
aralıksız yan yana durur, böylece kaydırırken görünecek bütün resim görülür.
"""
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageCms

yollar = [a for a in sys.argv[1:] if not a.startswith('--')]
bitisik = '--bitisik' in sys.argv[1:]
src, dst = Path(yollar[0]), Path(yollar[1])
dst.mkdir(parents=True, exist_ok=True)
srgb = bytearray(ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB')).tobytes())
# Profilin oluşturulma tarihi sabitlenir; yoksa her çalıştırmada dosyalar bayt düzeyinde değişir.
srgb[24:36] = struct.pack('>6H', 2026, 12, 3, 11, 36, 7)
srgb = bytes(srgb)
rng = np.random.default_rng(20261203)  # sabit tohum: her çalıştırmada aynı çıktı

done = []
for png in sorted(src.glob('*.png')):
    im = Image.open(png).convert('RGB')
    w, h = im.size
    a = np.asarray(im, dtype=np.float32)
    dark = a.mean() < 110
    sigma = 2.3 if dark else 1.25
    # Gren 1080 px genişlikte üretilip büyütülür: Instagram küçülttüğünde de kaybolmaz.
    gw, gh = 1080, round(1080 * h / w)
    g = rng.normal(0.0, sigma, (gh, gw)).astype(np.float32)
    g = np.asarray(Image.fromarray(g, mode='F').resize((w, h), Image.BICUBIC), dtype=np.float32)
    out = Image.fromarray(np.clip(a + g[..., None], 0, 255).round().astype(np.uint8), 'RGB')
    out.save(dst / f'{png.stem}.jpg', quality=93, subsampling=0, optimize=True, icc_profile=srgb)
    done.append(out)
    print(f'{png.stem}.jpg  {w}x{h}  {"koyu" if dark else "açık"} zemin')

# Tümü tek bakışta: 5 sütunluk önizleme.
if done:
    tw, th, cols, gap = (864, 1080, 5, 0) if bitisik else (432, 540, 5, 14)
    rows = (len(done) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * tw + (cols + 1) * gap, rows * th + (rows + 1) * gap), (46, 46, 46))
    for i, im in enumerate(done):
        sheet.paste(im.resize((tw, th), Image.LANCZOS), (gap + (i % cols) * (tw + gap), gap + (i // cols) * (th + gap)))
    sheet.save(dst.parent / 'onizleme.jpg', quality=88)
    print(f'onizleme.jpg  {sheet.width}x{sheet.height}')
