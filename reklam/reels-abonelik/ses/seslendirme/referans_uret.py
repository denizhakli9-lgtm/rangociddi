#!/usr/bin/env python3
"""Sentetik Türkçe referans (klonlama istemi) adayları üretir — Bark (suno/bark, MIT).

Gerçek bir insanın kaydı KULLANILMAZ: referanslar Bark'ın hazır `v2/tr_speaker_N`
ön ayarlarıyla sıfırdan sentezlenir. Çıkan adaylar `referans_hazirla.py` ile ölçülür,
kırpılır ve seçilen aday `referans/` klasörüne kopyalanır.

Çalıştırma (venv-cb, bkz. NOTLAR.md):
    python referans_uret.py --ses anlatici --tohum 11 12 --cikti $TTS/ref/aday
"""
from __future__ import annotations

import argparse
import json
import os
import time
from pathlib import Path

import numpy as np
import soundfile as sf
import torch

BURASI = Path(__file__).resolve().parent
IS_PARCACIGI = int(os.environ.get("TTS_THREADS", "3"))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--ses", nargs="+", required=True, help="metinler.json içindeki ses anahtarları")
    ap.add_argument("--tohum", nargs="+", type=int, required=True)
    ap.add_argument("--cikti", required=True)
    ap.add_argument("--metinler", default=str(BURASI / "metinler.json"))
    args = ap.parse_args()

    torch.set_num_threads(IS_PARCACIGI)
    from transformers import AutoProcessor, BarkModel

    cfg = json.loads(Path(args.metinler).read_text(encoding="utf-8"))
    out = Path(args.cikti)
    out.mkdir(parents=True, exist_ok=True)

    processor = AutoProcessor.from_pretrained("suno/bark")
    model = BarkModel.from_pretrained("suno/bark", torch_dtype=torch.float32).eval()
    sr = model.generation_config.sample_rate

    for ses in args.ses:
        tarif = cfg["sesler"][ses]["referans"]
        for tohum in args.tohum:
            hedef = out / f"{ses}__{tarif['bark_preset'].split('/')[-1]}__t{tohum}.wav"
            if hedef.exists():
                print("var:", hedef, flush=True)
                continue
            inputs = processor(tarif["metin"], voice_preset=tarif["bark_preset"], return_tensors="pt")
            torch.manual_seed(tohum)
            np.random.seed(tohum)
            t0 = time.time()
            with torch.inference_mode():
                audio = model.generate(
                    **inputs,
                    semantic_temperature=tarif.get("semantic_temperature", 0.7),
                    coarse_temperature=tarif.get("coarse_temperature", 0.6),
                    fine_temperature=tarif.get("fine_temperature", 0.5),
                )
            wav = audio.squeeze().cpu().numpy().astype(np.float32)
            sf.write(hedef, wav, sr, subtype="PCM_16")
            print(f"{hedef.name}: {len(wav) / sr:.2f} s ses, {time.time() - t0:.0f} s hesap", flush=True)


if __name__ == "__main__":
    main()
