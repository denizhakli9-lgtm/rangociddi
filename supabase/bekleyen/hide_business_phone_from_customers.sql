/*
  # BEKLEYEN: İşletme telefon/e-postasını giriş yapmış müşterilere de kapatma

  NEDEN BEKLİYOR
  - Bugün ziyaretçiler (anon) `businesses.phone` ve `businesses.email` sütunlarını okuyamaz, ancak giriş
    yapmış HER kullanıcı (authenticated) tablo düzeyinde SELECT yetkisine sahip olduğu için REST API ile
    `select=phone` isteyebilir. Müşteri ekranları bu sütunları hiç istemez; sohbet, randevu ve bildirim
    yanıtlarında telefon yoktur (20261207120000 testleri).
  - Eski iOS sürümü işletme/yönetici/saha panellerinde `phone, email` sütunlarını doğrudan seçiyor.
    Bu dosya şimdi uygulanırsa eski sürümde bu paneller "permission denied" hatası verir.
  - Yeni sürüm bu bilgileri `business_private_contact(p_business)` RPC'si ile okur.

  NE ZAMAN UYGULANIR
  - Yeni iOS sürümü App Store'da yayınlandıktan ve kullanıcıların büyük kısmı güncelledikten sonra
    (ya da zorunlu güncelleme açıldıktan sonra). Uygulamadan önce `supabase/migrations/` altına
    tarihli bir adla taşıyın.

  GERİ ALMA
    GRANT SELECT ON public.businesses TO authenticated;
*/

DO $$
DECLARE
  v_cols text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position) INTO v_cols
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'businesses' AND column_name NOT IN ('phone', 'email');
  EXECUTE 'REVOKE SELECT ON public.businesses FROM authenticated';
  EXECUTE format('GRANT SELECT (%s) ON public.businesses TO authenticated', v_cols);
END $$;

NOTIFY pgrst, 'reload schema';
