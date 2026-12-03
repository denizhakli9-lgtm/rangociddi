/*
  # The platform's name in owner notifications is Rango

  `admin_set_business_status` still told owners "... artık VEYRA'da yayında" and "Detaylar için VEYRA
  destek ekibiyle ..." (the project's former working name). The texts now say Rango; the function is
  otherwise unchanged (same checks, same error codes, same notification type, title and link).

  The notifications already sent with the old name are corrected in place (13 rows on 3 December 2026),
  and the four early migration history entries named create_veyra_* get the name create_rango_* (the
  files in supabase/migrations were renamed the same way; the version numbers are unchanged).

  The internal error codes (the VEYRA_ prefix) are changed separately, in two steps: see
  YAYINLAMA-REHBERI.md ("Hata kodları: VEYRA_ → RANGO_").
*/

CREATE OR REPLACE FUNCTION private.admin_set_business_status(p_business uuid, p_status text, p_verified boolean, p_featured boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'private', 'public'
AS $function$
DECLARE
v_b businesses%ROWTYPE;
BEGIN
IF NOT is_admin() THEN RAISE EXCEPTION 'VEYRA_FORBIDDEN'; END IF;
IF p_status NOT IN ('pending','approved','rejected','suspended') THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
SELECT * INTO v_b FROM businesses WHERE id = p_business;
IF NOT FOUND THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
UPDATE businesses SET status = p_status, is_verified = coalesce(p_verified, is_verified), is_featured = coalesce(p_featured, is_featured)
WHERE id = p_business;
IF v_b.status <> p_status THEN
PERFORM notify(v_b.owner_id, 'business_status',
CASE p_status WHEN 'approved' THEN 'İşletmeniz onaylandı'
WHEN 'rejected' THEN 'İşletme başvurunuz reddedildi'
WHEN 'suspended' THEN 'İşletmeniz askıya alındı'
ELSE 'İşletmeniz incelemeye alındı' END,
CASE p_status WHEN 'approved' THEN v_b.name || ' artık Rango''da yayında ve randevu alabilir.'
ELSE 'Detaylar için Rango destek ekibiyle iletişime geçebilirsiniz.' END,
'/isletme');
END IF;
END;
$function$;

-- CREATE OR REPLACE keeps the existing grants; restated so this file is complete on its own.
REVOKE ALL ON FUNCTION private.admin_set_business_status(uuid, text, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.admin_set_business_status(uuid, text, boolean, boolean) TO authenticated, service_role;

-- Notifications already delivered with the old name.
UPDATE public.notifications
SET body = replace(replace(body, 'VEYRA''da yayında', 'Rango''da yayında'), 'VEYRA destek ekibiyle', 'Rango destek ekibiyle')
WHERE type = 'business_status' AND body LIKE '%VEYRA%';

-- Migration history: the first four entries were named after the former working name.
UPDATE supabase_migrations.schema_migrations
SET name = replace(name, 'veyra', 'rango')
WHERE name LIKE '%veyra%';
