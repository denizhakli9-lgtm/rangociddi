# Veritabanı testleri (SQL)

İşletme paneli migration'larının (işletme randevuları, müşteri kartları, Gelir & Gider, Rango aktarımları)
yerel PostgreSQL 16 üzerinde, Supabase benzeri bir ortamda sınanması.

## Çalıştırma

```bash
scripts/db-tests/run.sh                                   # veritabanını sıfırdan kurar, tüm test_*.sql dosyalarını çalıştırır
scripts/db-tests/run.sh test_scenario5_overlap.sql        # yalnızca seçilen testler
DB=rango_test2 scripts/db-tests/run.sh                    # başka bir geçici veritabanı adı (varsayılan: rango_test)
scripts/db-tests/verbatim_diff.sh                         # yeniden tanımlanan fonksiyonların eski tanımla farkı
```

`run.sh` sırasıyla:
1. Yerel kümeyi gerekirse başlatır (`/tmp/rango-pgdata`, soket `/tmp/rango-pg`, port 54329, kullanıcı `postgres`).
2. `$DB` veritabanını silip yeniden oluşturur.
3. `supabase-stubs.sql` dosyasını uygular (auth/storage/cron taklitleri, Supabase rolleri ve varsayılan yetkiler).
4. `supabase/migrations/*.sql` dosyalarını sırayla uygular; `20261129120000`'dan hemen önce `legacy_seed.sql`
   (migration öncesinden kalan örnek kayıtlar, backfill testi için) yüklenir.
5. `helpers.sql` (şema `dbt`: kullanıcı değiştirme, doğrulama yardımcıları) yüklenir ve her `test_*.sql`
   çalıştırılır; dosya başına PASS/FAIL yazılır. Her test kendi verisini kurar ve tek bir işlem içinde çalışıp
   sonunda `ROLLBACK` yapar, testler birbirini etkilemez.

## Güvenlik

- Hiçbir Supabase projesine (canlı veritabanına) bağlanmaz; yalnızca yerel soket üzerinden yerel kümeyle çalışır.
- Arayüz önizlemesinin kullandığı `rango` veritabanını reddeder; yalnızca geçici bir veritabanını (`rango_test`)
  siler ve yeniden kurar.

## Testler

| Dosya | Konu |
|---|---|
| `test_scenario1_same_card_two_channels.sql` | Aynı müşteri, Rango + WhatsApp, tek kart; `VEYRA_CUSTOMER_MATCH`; önce elle kart, sonra Rango: randevuları karta taşıma |
| `test_scenario2_rango_paid_in_salon.sql` | Rango randevusu salonda ödendi; istek anahtarı tekrarı, fazla tahsilat; 30 günden eski anahtarların silinmesi |
| `test_scenario3_platform_deposit_transfer.sql` | PayTR kaporası, tekrar eden bildirim, aktarım, kesinti, iptal |
| `test_scenario4_cancel_refund_expense.sql` | Ön ödemeli iptal, iade, silme, gider; nakit satırları = net |
| `test_scenario5_overlap.sql` | Ortak takvim: çakışma, çalışma saatleri, mola, kapatma, erken "Tamamlandı"; "Saati değiştir" boş saatleri |
| `test_scenario6_isolation.sql` | İşletmeler arası izolasyon, anon/anonim oturum, müşteri ve admin erişimi |
| `test_visibility_kvkk.sql` | KVKK görünürlük kuralı, hesap silme, kart silme (notlar, iptal nedenleri, iade/silme notları, istek anahtarları) |
| `test_legacy_and_dates.sql` | Eski kayıtların aktarımı (kaynak, kart, "Kayıt yok"), İstanbul tarih sınırları |
| `test_existing_flows.sql` | Mevcut müşteri akışı (randevu, kapora, onay/tamamlama, iptal, mesaj) bozulmadı |
| `test_money_rules.sql` | Eski (takip öncesi) kaporalar, incelemedeki kapora, kısmi ödeme/iade ve indirim, iptalde alıkonan ödeme, gelmeyen müşteri, komisyon durumu, yalnız özet, 100 satır sınırı |
