/*
# Hata kodları – 2. adım: veritabanı fonksiyonları VEYRA_ → RANGO_

BU DOSYA HENÜZ UYGULANMADI. Bu klasör (`supabase/bekleyen`) bilerek `supabase/migrations` dışında
tutulur, böylece bekleyen dosyaların hepsini birden uygulayan bir araç (ör. `supabase db push`)
bu adımı erken çalıştıramaz. Uyguladıktan sonra dosyayı, çalıştırdığınız anın tarih-saatiyle
`supabase/migrations/<YYYYMMDDHHMMSS>_rango_error_codes_step2.sql` olarak taşıyın; böylece
migration'lardan sıfırdan kurulan bir veritabanı da RANGO_ kodlarıyla kurulur.

Ayrıntılı sıra: YAYINLAMA-REHBERI.md, "Hata kodları: VEYRA_ → RANGO_".

NE ZAMAN ÇALIŞTIRILIR
  Yalnızca şunların hepsi doğruysa:
  1. Kullanımdaki uygulamaların hepsi RANGO_ kodlarını tanıyor: web sitesi ve mağazalardaki sürümler
     1. adımı (src/lib/legacyNames.ts) içeriyor. Android 1.45 ve 3 Aralık 2026'da incelemede olan iOS
     sürümü yalnızca VEYRA_ tanır; bunlar hâlâ kullanılıyorsa o sürümlerde hata mesajları genel
     "beklenmeyen hata" mesajına döner.
  2. Üç PayTR Edge Function'ı (paytr-token, paytr-status, paytr-refund) bu depodaki sürümle yayında:
     veritabanından gelen kodu hem RANGO_ hem VEYRA_ olarak tanıyan sürüm. 3 Aralık 2026'da yayında olan
     eski sürüm yalnızca VEYRA_ tanır; bu dosya ona karşı çalışırsa ödeme ve iade sırasında veritabanının
     verdiği hatalar (ör. profil eksik, ödeme süresi doldu) genel ödeme hatası olarak görünür.

HEMEN ARDINDAN (ön koşul değil, bu dosya başarıyla bittikten SONRA)
  Üç PayTR Edge Function'ında CODE_PREFIX = 'RANGO_' yapılıp üçü yeniden yayınlanır; böylece
  fonksiyonların kendi gönderdiği kodlar da RANGO_ olur. Sıra: önce bu dosya, hemen ardından yeniden
  yayın (yukarıdaki 2. maddedeki sürüm iki öneki de tanır, arada kesinti olmaz). Yeniden yayın yanlışlıkla
  önce yapıldıysa bu dosyayı hemen ardından çalıştırın: CODE_PREFIX = 'RANGO_' olan sürüm, bu dosya
  çalışana kadar veritabanının gönderdiği VEYRA_ kodlarını tanımaz.

NASIL ÇALIŞTIRILIR
  Dosyanın TAMAMINI Supabase SQL Editor'e yapıştırıp bir kez çalıştırın. Dosya BEGIN ... COMMIT
  içindedir: ya tamamen uygulanır ya hiç uygulanmaz. Bir hata mesajı çıkarsa hiçbir şey değişmemiştir;
  mesajı olduğu gibi geliştiriciye iletin. Son sorgu 0 satır döndürmelidir (eski adı hâlâ içeren
  fonksiyon kalmadı). Tekrar çalıştırmak güvenlidir: VEYRA_ içeren fonksiyon kalmadıysa hiçbir şey
  değiştirmez.

SONRASI
  - Bu dosyadan ÖNCE uygulanmış migration'lardaki VEYRA_ kodları bu dosyayla dönüştürülür (migration
    dosyalarının kendisi değişmez, onlar geçmiş kaydıdır). Bu dosyadan SONRA yazılan migration'lar
    yalnızca RANGO_ kullanmalı.
  - VEYRA_ içeren bir dosya bundan sonra çalıştırılırsa (ör. 20261114200000_rango_security_hardening.sql
    yeniden çalıştırılırsa ya da supabase/bekleyen/require_sale_consent_for_payment.sql bu dosyadan
    sonra uygulanırsa) o dosyanın fonksiyonları yine VEYRA_ gönderir: hemen ardından bu dosyayı yeniden
    çalıştırın.
  - Bu dosya ve Edge Function'ların yeniden yayını tamamlandığında hiçbir yer VEYRA_ göndermez;
    uygulamadaki VEYRA_ uyumluluğu (src/lib/legacyNames.ts) sonraki bir sürümde kaldırılabilir.

GERİ ALMA
  Dosyanın sonundaki yorum bloğu (RANGO_ → VEYRA_). Önce üç PayTR Edge Function'ını
  CODE_PREFIX = 'VEYRA_' ile yeniden yayınlayın (o sürüm iki öneki de tanır), sonra bloğu çalıştırın.

WHAT IT DOES (English)
  Every function and procedure body in the schemas public and private (extension members excluded)
  is rewritten with VEYRA_ -> RANGO_. On 3 December 2026 that is 52 functions (more if later migrations add some): their RAISE EXCEPTION
  codes and the patterns a few of them use to read a code out of another error ('VEYRA_[A-Z0-9_]+'
  becomes 'RANGO_[A-Z0-9_]+'). The escaped form used in LIKE patterns (VEYRA\_) is rewritten too, so
  such a check keeps matching. All bodies change in one transaction, so a code and the pattern that
  reads it never disagree. No view, policy, constraint, column default, comment, cron job or table row
  contains a code (checked 3 December 2026), so nothing else needs to change. Matching is
  case-sensitive: the brand text "Rango" (e.g. in owner notifications) is never touched.

  How: like earlier migrations (20261127013938_harden_public_grants.sql), each definition is read with
  pg_get_functiondef and run again as CREATE OR REPLACE. CREATE OR REPLACE keeps the function's OID,
  owner, grants (proacl, set by the migrations with REVOKE/GRANT), comment and dependent triggers;
  LANGUAGE, SECURITY DEFINER, SET search_path and every other attribute are part of the definition
  that is replayed. Signatures do not change, so callers (apps, PostgREST, Edge Functions, triggers,
  cron) are unaffected apart from the code text.

  Why the generated CREATE OR REPLACE cannot be broken by the replace:
  - Only the body is edited. pg_get_functiondef ends with AS <tag><prosrc><tag>; the script checks
    that exact ending, keeps everything before it (name, parameter names, default values, result
    type, LANGUAGE, SECURITY DEFINER, SET values) character for character and replaces the body only.
    So a name, parameter name or default containing the old prefix would stay valid (none exists in
    the migrations; the final query would list one).
  - Inside a body the replace is only wrong if a VEYRA_ word is a reference rather than a message:
    the script stops before changing anything if such a word is also the name of a schema, table,
    column, type, function or parameter (unquoted names compared folded to lower case). None exists
    in the migrations.
  - It also stops before changing anything if the current role cannot act as a function's owner
    (the migrations create them as postgres, the SQL Editor's role).
  - check_function_bodies is on: every new definition is compiled before it is stored. A function
    that no longer compiles (e.g. %ROWTYPE of a dropped table) stops the file with its name and
    nothing changes.

  Checks before COMMIT (any failure raises an exception, which rolls back the whole file):
  - for every changed function: same OID, owner, grants (proacl), arguments with defaults, result,
    SECURITY DEFINER, SET options, volatility, strictness, leakproof, parallel safety, cost, rows,
    language and comment as in a snapshot taken before the change, and the new body equals the old
    body with exactly this replacement;
  - no function in public or private still contains VEYRA_.
  Other spellings of the old name (lower case, prose) are not codes: they are reported as a WARNING
  and listed by the final query instead of blocking the change.

  Idempotent: a second run finds nothing to change (NOTICE: 0) and passes the same checks.
  Rollback: the commented block at the end, the same mechanism in the other direction.
*/

BEGIN;

-- The settings the migrations ran with (Supabase defaults). pg_get_functiondef and EXECUTE run in this one
-- transaction, so type names printed in a definition are read back the same way.
SET LOCAL search_path = "$user", public, extensions;
SET LOCAL standard_conforming_strings = on;
SET LOCAL check_function_bodies = on;
-- Do not queue for long behind another session's DDL: on a timeout nothing is changed; run the file again.
SET LOCAL lock_timeout = '10s';

DO $step2$
DECLARE
  -- The old prefix, also with an escaped underscore (LIKE 'VEYRA\_%'); group 1 keeps the underscore as
  -- written. Case-sensitive.
  c_pattern constant text := 'VEYRA(\\*_)';
  c_replacement constant text := 'RANGO\1';
  r record;
  v_list text;
  v_def text;
  v_tail text;
  v_body text;
  v_quote text;
  v_count integer := 0;
BEGIN
  -- 1. The functions to change, with everything except the body as it is now.
  CREATE TEMP TABLE rango_step2_before ON COMMIT DROP AS
  SELECT p.oid,
         p.oid::regprocedure::text AS signature,
         p.prokind,
         p.prosrc,
         p.proowner,
         p.proacl::text AS acl,
         pg_get_function_arguments(p.oid) AS arguments,
         pg_get_function_result(p.oid) AS result,
         p.prosecdef,
         p.proconfig,
         p.provolatile,
         p.proisstrict,
         p.proleakproof,
         p.proparallel,
         p.procost,
         p.prorows,
         p.prolang,
         obj_description(p.oid, 'pg_proc') AS description
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname IN ('public', 'private')
    AND p.prokind IN ('f', 'p')
    AND p.prosrc ~ c_pattern
    AND NOT EXISTS (
      SELECT 1 FROM pg_depend d
      WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'
    );

  -- 2. Checks before anything changes.
  -- CREATE OR REPLACE needs the rights of the function's owner.
  SELECT string_agg(b.signature || ' (' || pg_get_userbyid(b.proowner) || ')', ', ' ORDER BY b.signature)
  INTO v_list
  FROM rango_step2_before b
  WHERE NOT pg_has_role(b.proowner, 'USAGE');
  IF v_list IS NOT NULL THEN
    RAISE EXCEPTION 'Bu fonksiyonları yalnızca sahibi olan rol değiştirebilir, hiçbir şey değişmedi: %', v_list;
  END IF;

  -- SQL-standard bodies (LANGUAGE sql ... BEGIN ATOMIC / RETURN) are stored parsed, not in prosrc, so
  -- this script cannot rewrite them. None exists in the migrations; stop rather than miss one.
  SELECT string_agg(p.oid::regprocedure::text, ', ' ORDER BY p.oid::regprocedure::text)
  INTO v_list
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname IN ('public', 'private')
    AND p.prokind IN ('f', 'p')
    AND p.prosqlbody IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM pg_depend d
      WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'
    )
    AND pg_get_functiondef(p.oid) ~ 'VEYRA';
  IF v_list IS NOT NULL THEN
    RAISE EXCEPTION 'Bu fonksiyonların gövdesi BEGIN ATOMIC biçiminde, bu dosya onları çeviremez; geliştiriciye iletin, hiçbir şey değişmedi: %', v_list;
  END IF;

  -- A VEYRA_ word in a body is a message only if nothing in the database has that name; otherwise the
  -- replace would break a reference (unquoted names are folded to lower case).
  WITH words AS (
    SELECT DISTINCT b.signature, m[1] AS word
    FROM rango_step2_before b
    CROSS JOIN LATERAL regexp_matches(b.prosrc, 'VEYRA_[A-Za-z0-9_]*', 'g') AS m
  ), names AS (
    SELECT nspname::text AS name FROM pg_namespace
    UNION SELECT relname::text FROM pg_class
    UNION SELECT attname::text FROM pg_attribute WHERE attnum > 0 AND NOT attisdropped
    UNION SELECT typname::text FROM pg_type
    UNION SELECT proname::text FROM pg_proc
    UNION SELECT unnest(proargnames) FROM pg_proc
  )
  SELECT string_agg(DISTINCT w.signature || ': ' || w.word, ', ')
  INTO v_list
  FROM words w
  JOIN names nm ON nm.name IN (w.word, lower(w.word));
  IF v_list IS NOT NULL THEN
    RAISE EXCEPTION 'Bu VEYRA_ sözcükleri bir nesnenin adı da, geliştiriciye iletin; hiçbir şey değişmedi: %', v_list;
  END IF;

  -- 3. Rewrite the bodies.
  FOR r IN SELECT * FROM rango_step2_before ORDER BY signature LOOP
    -- pg_get_functiondef ends with AS <tag><prosrc><tag> and a newline. The tag is $function$ ($procedure$
    -- for a procedure), lengthened with x until it does not occur in the body (ruleutils.c).
    v_quote := CASE r.prokind WHEN 'p' THEN '$procedure' ELSE '$function' END;
    WHILE strpos(r.prosrc, v_quote) > 0 LOOP
      v_quote := v_quote || 'x';
    END LOOP;
    v_quote := v_quote || '$';
    v_tail := 'AS ' || v_quote || r.prosrc || v_quote;
    v_def := rtrim(pg_get_functiondef(r.oid), E'\n');
    IF right(v_def, length(v_tail)) IS DISTINCT FROM v_tail
       OR left(v_def, length('CREATE OR REPLACE ')) IS DISTINCT FROM 'CREATE OR REPLACE ' THEN
      RAISE EXCEPTION 'Beklenmeyen tanım biçimi, geliştiriciye iletin; hiçbir şey değişmedi: %', r.signature;
    END IF;

    v_body := regexp_replace(r.prosrc, c_pattern, c_replacement, 'g');
    v_quote := CASE r.prokind WHEN 'p' THEN '$procedure' ELSE '$function' END;
    WHILE strpos(v_body, v_quote) > 0 LOOP
      v_quote := v_quote || 'x';
    END LOOP;
    v_quote := v_quote || '$';

    -- Everything before the body is reused exactly as printed. An error (e.g. a body that no longer
    -- compiles, or the lock timeout) names the function and rolls back the whole file.
    BEGIN
      EXECUTE left(v_def, length(v_def) - length(v_tail)) || 'AS ' || v_quote || v_body || v_quote;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION '% yeniden oluşturulamadı, hiçbir şey değişmedi: % (%)', r.signature, SQLERRM, SQLSTATE;
    END;
    v_count := v_count + 1;
  END LOOP;

  -- 4. Only the bodies changed, and exactly as intended. CREATE OR REPLACE keeps owner and grants; this
  -- proves it for every changed function.
  SELECT string_agg(b.signature, ', ' ORDER BY b.signature)
  INTO v_list
  FROM rango_step2_before b
  LEFT JOIN pg_proc p ON p.oid = b.oid
  WHERE p.oid IS NULL
     OR p.prosrc IS DISTINCT FROM regexp_replace(b.prosrc, c_pattern, c_replacement, 'g')
     OR p.proowner IS DISTINCT FROM b.proowner
     OR p.proacl::text IS DISTINCT FROM b.acl
     OR pg_get_function_arguments(p.oid) IS DISTINCT FROM b.arguments
     OR pg_get_function_result(p.oid) IS DISTINCT FROM b.result
     OR p.prosecdef IS DISTINCT FROM b.prosecdef
     OR p.proconfig IS DISTINCT FROM b.proconfig
     OR p.provolatile IS DISTINCT FROM b.provolatile
     OR p.proisstrict IS DISTINCT FROM b.proisstrict
     OR p.proleakproof IS DISTINCT FROM b.proleakproof
     OR p.proparallel IS DISTINCT FROM b.proparallel
     OR p.procost IS DISTINCT FROM b.procost
     OR p.prorows IS DISTINCT FROM b.prorows
     OR p.prolang IS DISTINCT FROM b.prolang
     OR obj_description(p.oid, 'pg_proc') IS DISTINCT FROM b.description;
  IF v_list IS NOT NULL THEN
    RAISE EXCEPTION 'Gövde dışında bir şey değişti, her şey geri alındı: %', v_list;
  END IF;

  -- No code is left behind (any kind of function, not only the ones changed above).
  SELECT string_agg(p.oid::regprocedure::text, ', ' ORDER BY p.oid::regprocedure::text)
  INTO v_list
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname IN ('public', 'private')
    AND p.prosrc ~ c_pattern
    AND NOT EXISTS (
      SELECT 1 FROM pg_depend d
      WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'
    );
  IF v_list IS NOT NULL THEN
    RAISE EXCEPTION 'Hâlâ VEYRA_ içeren fonksiyon var, her şey geri alındı: %', v_list;
  END IF;

  -- Other spellings of the old name are not codes: report them, do not block.
  SELECT string_agg(p.oid::regprocedure::text, ', ' ORDER BY p.oid::regprocedure::text)
  INTO v_list
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname IN ('public', 'private')
    AND NOT EXISTS (
      SELECT 1 FROM pg_depend d
      WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'
    )
    AND (p.prosrc ILIKE '%veyra%'
         OR p.proname ILIKE '%veyra%'
         OR pg_get_function_arguments(p.oid) ILIKE '%veyra%'
         OR array_to_string(p.proconfig, ' ') ILIKE '%veyra%');
  IF v_list IS NOT NULL THEN
    RAISE WARNING 'Kodlar dönüştürüldü, ama şu fonksiyonlarda eski ad başka biçimde geçiyor (geliştiriciye iletin): %', v_list;
  END IF;

  RAISE NOTICE '% fonksiyonda VEYRA_ kodları RANGO_ yapıldı.', v_count;
END
$step2$;

-- Function signatures are unchanged; the reload only keeps PostgREST's schema cache in step.
NOTIFY pgrst, 'reload schema';

COMMIT;

-- Check: must return 0 rows (no function in public or private names the old prefix or name any more).
-- Grants and owners are already compared inside the transaction above.
SELECT p.oid::regprocedure AS remaining_old_name
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname IN ('public', 'private')
  AND NOT EXISTS (
    SELECT 1 FROM pg_depend d
    WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'
  )
  AND (p.prosrc ILIKE '%veyra%'
       OR p.proname ILIKE '%veyra%'
       OR pg_get_function_arguments(p.oid) ILIKE '%veyra%'
       OR array_to_string(p.proconfig, ' ') ILIKE '%veyra%'
       -- SQL-standard (BEGIN ATOMIC) bodies are not in prosrc.
       OR CASE WHEN p.prokind IN ('f', 'p') AND p.prosqlbody IS NOT NULL
               THEN pg_get_functiondef(p.oid) ILIKE '%veyra%' ELSE false END)
ORDER BY 1;

-- Optional: how many functions now send RANGO_ codes (at least 52; equals the NOTICE count of the first run).
--   SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--   WHERE n.nspname IN ('public', 'private') AND strpos(p.prosrc, 'RANGO_') > 0;


/*
GERİ ALMA / ROLLBACK (RANGO_ -> VEYRA_)

Only if the database has to send VEYRA_ again (e.g. too many people still use a store build that only
knows VEYRA_). First set CODE_PREFIX back to 'VEYRA_' in the three PayTR Edge Functions and redeploy them
(that version reads both prefixes from the database), then copy the SQL between the two dashed lines into
the SQL Editor and run it. It uses the same mechanism (only the body is replaced) and checks every changed
function's owner, grants, arguments and settings before COMMIT. It is case-sensitive, so the brand text
"Rango" (e.g. in owner notifications) is not touched; it also turns RANGO_ codes added by later migrations
into VEYRA_, which is what a rollback needs. Afterwards this must return 0 rows:
  SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname IN ('public', 'private') AND p.prosrc ~ 'RANGO\\*_';

------------------------------------------------------------------------------------------------------------
BEGIN;
SET LOCAL search_path = "$user", public, extensions;
SET LOCAL standard_conforming_strings = on;
SET LOCAL check_function_bodies = on;
SET LOCAL lock_timeout = '10s';

DO $rollback$
DECLARE
  r record;
  v_def text;
  v_tail text;
  v_body text;
  v_quote text;
  v_count integer := 0;
BEGIN
  FOR r IN
    SELECT p.oid, p.oid::regprocedure::text AS signature, p.prokind, p.prosrc, p.proowner,
           p.proacl::text AS acl, pg_get_function_arguments(p.oid) AS arguments, p.prosecdef, p.proconfig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname IN ('public', 'private')
      AND p.prokind IN ('f', 'p')
      AND p.prosrc ~ 'RANGO\\*_'
      AND NOT EXISTS (
        SELECT 1 FROM pg_depend d
        WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'
      )
    ORDER BY 2
  LOOP
    v_quote := CASE r.prokind WHEN 'p' THEN '$procedure' ELSE '$function' END;
    WHILE strpos(r.prosrc, v_quote) > 0 LOOP
      v_quote := v_quote || 'x';
    END LOOP;
    v_quote := v_quote || '$';
    v_tail := 'AS ' || v_quote || r.prosrc || v_quote;
    v_def := rtrim(pg_get_functiondef(r.oid), E'\n');
    IF right(v_def, length(v_tail)) IS DISTINCT FROM v_tail THEN
      RAISE EXCEPTION 'Beklenmeyen tanım biçimi, hiçbir şey değişmedi: %', r.signature;
    END IF;

    v_body := regexp_replace(r.prosrc, 'RANGO(\\*_)', 'VEYRA\1', 'g');
    v_quote := CASE r.prokind WHEN 'p' THEN '$procedure' ELSE '$function' END;
    WHILE strpos(v_body, v_quote) > 0 LOOP
      v_quote := v_quote || 'x';
    END LOOP;
    v_quote := v_quote || '$';
    EXECUTE left(v_def, length(v_def) - length(v_tail)) || 'AS ' || v_quote || v_body || v_quote;

    IF NOT EXISTS (
      SELECT 1 FROM pg_proc p
      WHERE p.oid = r.oid
        AND p.prosrc = v_body
        AND p.proowner = r.proowner
        AND p.proacl::text IS NOT DISTINCT FROM r.acl
        AND pg_get_function_arguments(p.oid) = r.arguments
        AND p.prosecdef = r.prosecdef
        AND p.proconfig IS NOT DISTINCT FROM r.proconfig
    ) THEN
      RAISE EXCEPTION 'Gövde dışında bir şey değişti, her şey geri alındı: %', r.signature;
    END IF;
    v_count := v_count + 1;
  END LOOP;
  RAISE NOTICE '% fonksiyonda RANGO_ kodları VEYRA_ yapıldı.', v_count;
END
$rollback$;

NOTIFY pgrst, 'reload schema';
COMMIT;
------------------------------------------------------------------------------------------------------------
*/
