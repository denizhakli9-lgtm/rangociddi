# Seslendirme (VO) — nasıl üretildi, nasıl yeniden üretilir

**Motor:** Chatterbox Multilingual (Resemble AI) — `chatterbox-tts==0.1.7`, HF `ResembleAI/chatterbox` @ `5bb1f6ee…`
(`t3_mtl23ls_v2.safetensors` + `s3gen.pt` + `ve.pt`), `language_id="tr"`, CPU. **Lisans: MIT.** Çıktıda Resemble'ın duyulmayan Perth filigranı vardır (paketin varsayılanı, kaldırılmadı).
**ASR/hizalama:** `Systran/faster-whisper-large-v3` (MIT), CPU int8, `language="tr"`, ipucu/prompt yok.
**Referans sesleri (klonlama istemleri):** gerçek insan kaydı yok. Bark (`suno/bark` @ `70a8a7d3…`, MIT) hazır Türkçe ön ayarlarıyla sıfırdan sentezlendi:

| ses | Bark ön ayarı / tohum | işlem (`referans_hazirla.py`) | Chatterbox ayarı |
|---|---|---|---|
| anlatici | `v2/tr_speaker_4` / 11 | tını: duraklar ≤ 0,30 s · prozodi istemi: duraklar ≤ 0,12 s + rubberband ×1,25 | exaggeration 0.8, cfg 0.5, temp 0.8 |
| egitmen | `v2/tr_speaker_5` / 11 | yalnız durak kısaltma (ses zaten tempolu) | exaggeration 0.6, cfg 0.5, temp 0.8 |
| fatura | `v2/tr_speaker_6` / 11 | WORLD: F0 ×0,74, formant ×0,95, ezgi daraltma 0,7 (daha pes ve düz) · prozodi ×1,10 | exaggeration 0.3, cfg 0.5, temp 0.7 |

Not: görevde önerilen Piper `tr_TR-dfki-medium` sesi KULLANILMADI — model kartına göre eğitim verisi CC BY-NC-SA (ticari kullanıma kapalı);
`fahrettin`/`fettah` sesleri `rhasspy/piper-voices` deposunda yok. T3 (ezgi/tempo) ve S3Gen (tını) istemleri ayrı dosyalardan verilir (`uret.py: kosullari_kur`).

**Akış:** `uret.py` replik başına birkaç tohumla çekim üretir (anlatıcı 4 tohum; anlatici_05/06 için 8) → `kalite.py cekimler` her çekimi
Whisper'dan geçirir, ölçer, puanlar (önce birebir döküm; sonra hedefe en yakın doğal tempo; sonra F0 yayılımı/ezgi; sonra temizlik — `puanla()`)
→ `kalite.py sec` en iyi çekimi kurgular: son kelimeden sonraki nefes/gürültü kuyruğunu keser (Chatterbox'ın tipik kusuru), baş/sonu 30 ms'e
kırpar, durakları sınırlar (cümle 0,26 · virgül 0,16 · diğer 0,10 s; anlatici_05'te 0,45/0,30/0,15), `<id>_dogal.wav` yazar; kalan farkı
ffmpeg `rubberband` ile en çok ×1,18 sıkıştırır (hiçbir klip yavaşlatılmaz), özel durakları (fatura cümle arası ~0,26 s; «yoksa»dan sonra
0,30–0,40 s) doğrular, sığdırılmış klibi yeniden Whisper'dan geçirir (döküm tutmazsa sıradaki çekime geçer) ve kelime zamanlarını enerjiye
oturtur → `vo.json`. Seviye: 70 Hz yüksek geçiren + yalnız kazanç; tüm klipler tepe ≤ −3 dBFS'yi aşmadan ulaşılabilen ORTAK yüksekliğe
getirilir (bu teslimde −22,2 LUFS; anlatici_01'in tepe değeri −20 LUFS'a izin vermiyor, limiter kullanılmadı).
Döküm karşılaştırması: Türkçe küçük harf, noktalama ve boşluklar yok sayılır («randevuların da» = «randevularında» aynı ses dizisi).
Anlatıcının altı repliği aynı referans + aynı ayar etiketiyle (`n8`) seçilir (tek kişi gibi duyulsun); benzerlik ölçümü `vo.json: _meta.speaker_similarity`.
Kullanılmayan seçenek: `uret.py --hiz` / `--yeniden-seslendir` (mel'i zaman ekseninde sıkıştıran kod çözücü hızı). Teslimde hız = 1.0.
Elle çekim seçmek için: `kalite.py sec --cekimler $TTS/takes --id <id> --cekim <id>=<çekim>.wav`.

**Yeniden çalıştırma** (`TTS=/tmp/.../scratchpad/tts`; iki ayrı sanal ortam: `venv-cb` = chatterbox-tts (+ `setuptools<81`), `venv-qa` = faster-whisper, pyworld, pyloudnorm, soundfile, soxr):

```bash
export HF_HOME=$TTS/hf HF_HUB_DISABLE_XET=1 PKUSEG_HOME=$TTS/pkuseg OMP_NUM_THREADS=3 TTS_TMP=$TTS/tmp
# (0) referanslar — depoda hazır (referans/); sıfırdan üretmek için:
$TTS/venv-cb/bin/python referans_uret.py --ses anlatici egitmen fatura --tohum 11 --cikti $TTS/ref/aday
$TTS/venv-qa/bin/python referans_hazirla.py --ses anlatici --aday $TTS/ref/aday/anlatici__tr_speaker_4__t11.wav --tempo 1.25 --durak 0.12
$TTS/venv-qa/bin/python referans_hazirla.py --ses egitmen  --aday $TTS/ref/aday/egitmen__tr_speaker_5__t11.wav --tempo 1.0 --durak 0.15
$TTS/venv-qa/bin/python referans_hazirla.py --ses fatura   --aday $TTS/ref/aday/fatura__tr_speaker_6__t11.wav --tempo 1.10 --durak 0.15 --f0-oran 0.74 --formant-oran 0.95 --f0-daralt 0.7
# (1) çekimler  (2) ASR + ölçüm + puan  (3) seçim + kurgu + vo.json
$TTS/venv-cb/bin/python uret.py --cikti $TTS/takes
$TTS/venv-qa/bin/python kalite.py cekimler --cekimler $TTS/takes
$TTS/venv-qa/bin/python kalite.py sec --cekimler $TTS/takes
# Klip değiştirme (ör. insan seslendirmesi): dosyayı ses/cikti/vo/<id>.wav olarak bırak, sonra yalnızca:
$TTS/venv-qa/bin/python kalite.py hizala            # süre, ölçümler, ASR eşleşmesi ve kelime zamanları vo.json'a yeniden yazılır
```
