/*
  # Google ve Apple ile müşteri girişi

  1. handle_new_user
     - Google/Apple ile ilk girişte oluşturulan hesap HER ZAMAN 'customer' rolündedir (sağlayıcıdan gelen
       metaveri ne olursa olsun). Ad, sağlayıcının `full_name` ya da `name` alanından alınır.
     - Apple "E-postamı Gizle" (…@privaterelay.appleid.com) adresi normal e-posta gibi saklanır.
     - E-posta/şifre ve telefonla kayıt davranışı DEĞİŞMEZ (eski uygulama aynı metaveriyi gönderir).
  2. Güvenli hesap bağlama (pre-account takeover koruması)
     - Projede "Confirm email" kapalı olduğundan e-posta/şifre hesapları e-posta sahipliği kanıtlanmadan
       onaylıdır. Supabase aynı e-postalı Google/Apple girişini bu hesaba OTOMATİK bağlar.
       Bu, başkasının e-postasıyla önceden şifreli hesap açan birinin, gerçek sahibin Google girişini
       kendi hesabına düşürmesine izin verirdi.
     - `auth.identities` üzerindeki tetikleyici, mevcut bir e-posta/şifre (veya telefon) hesabına Google/Apple
       kimliğinin bağlanmasını, hesabın sahibi E-POSTASINA GÖNDERİLEN KODLA giriş yapıp 10 dakika içinde
       begin_identity_link(p_provider) ile niyetini bildirmedikçe reddeder (VEYRA_IDENTITY_LINK_REQUIRED).
       Şifre bilmek yeterli DEĞİLDİR (e-posta onayı kapalıyken şifreyi hesabı açan kişi belirlemiştir):
       begin_identity_link, oturumun son 10 dakikada e-posta koduyla (JWT amr: otp) açılmış olmasını ister
       (VEYRA_EMAIL_PROOF_REQUIRED). Uygulama bu durumda "e-postanıza gelen kodu girin" akışını açar;
       bağlama supabase.auth.linkIdentity ile yapılır (Supabase'de "Manual linking" açık olmalı).
     - Yalnızca müşteri hesapları bağlanabilir; işletme/yönetici hesaplarına sosyal giriş bağlanamaz.
     - Yalnızca Google ve Apple kimliklerinden oluşan hesaplar arasında (ör. aynı Gmail ile önce Google,
       sonra Apple) otomatik bağlama serbesttir: iki sağlayıcı da e-postayı doğrulamıştır.
  3. Apple hesap silme (App Store 5.1.1(v))
     - `private.apple_refresh_tokens`: Apple girişinde alınan yetkilendirme kodu, `apple-token` Edge
       Function'ı tarafından refresh token'a çevrilip burada saklanır (API'ye açık değildir).
     - Müşteri hesabını silerken `apple-revoke` Edge Function'ı token'ı Apple'da iptal eder ve satırı siler.
       Hesap silindiğinde artakalan satır da silinir.

  Geri alma:
    DROP TRIGGER identities_guard_social_link ON auth.identities;
    DROP TRIGGER users_track_email_change ON auth.users;
    DROP FUNCTION private.track_auth_email_change(); DROP TABLE private.auth_email_changes;
    DROP TRIGGER profiles_erase_apple_token ON public.profiles;
    DROP FUNCTION public.begin_identity_link(text), private.begin_identity_link(text),
      private.guard_social_identity_link(), private.erase_apple_token(),
      public.apple_store_refresh_token(uuid,text,text), public.apple_take_refresh_token(uuid);
    DROP TABLE private.identity_link_intents, private.apple_refresh_tokens;
    handle_new_user'ı 20261126100000 dosyasındaki tanıma döndürün.
*/

-- ---------------------------------------------------------------------------
-- 1. handle_new_user: OAuth accounts are customers
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_def text;
  v_type_old text := 'v_type text := coalesce(NEW.raw_user_meta_data->>''account_type'', ''customer'');';
  v_name_old text := 'left(coalesce(NEW.raw_user_meta_data->>''full_name'', ''''), 120),';
BEGIN
  v_def := pg_get_functiondef('public.handle_new_user()'::regprocedure);
  IF position('raw_app_meta_data' IN v_def) > 0 THEN RETURN; END IF;
  IF position(v_type_old IN v_def) = 0 OR position(v_name_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'handle_new_user has an unexpected shape; patch it by hand';
  END IF;
  v_def := replace(v_def, v_type_old,
    'v_type text := CASE WHEN coalesce(NEW.raw_app_meta_data->>''provider'', ''email'') IN (''google'', ''apple'') THEN ''customer'''
    || ' ELSE coalesce(NEW.raw_user_meta_data->>''account_type'', ''customer'') END;');
  v_def := replace(v_def, v_name_old,
    'left(coalesce(nullif(btrim(NEW.raw_user_meta_data->>''full_name''), ''''), nullif(btrim(NEW.raw_user_meta_data->>''name''), ''''), ''''), 120),');
  EXECUTE v_def;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Secure identity linking
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS private.identity_link_intents (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('google', 'apple')),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, provider)
);
-- The address that was proven: an intent is void once the account's e-mail is something else.
ALTER TABLE private.identity_link_intents ADD COLUMN IF NOT EXISTS email text;
REVOKE ALL ON private.identity_link_intents FROM PUBLIC, anon, authenticated;

-- Last e-mail change per account. With "Confirm email" off an address change is applied at once, so a code
-- proven for the OLD address must not open a link window for the NEW one.
CREATE TABLE IF NOT EXISTS private.auth_email_changes (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  changed_at timestamptz NOT NULL
);
REVOKE ALL ON private.auth_email_changes FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.track_auth_email_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public AS $$
BEGIN
  INSERT INTO private.auth_email_changes (user_id, changed_at) VALUES (NEW.id, now())
  ON CONFLICT (user_id) DO UPDATE SET changed_at = EXCLUDED.changed_at;
  DELETE FROM private.identity_link_intents WHERE user_id = NEW.id;
  RETURN NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.track_auth_email_change() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS users_track_email_change ON auth.users;
CREATE TRIGGER users_track_email_change AFTER UPDATE OF email ON auth.users
  FOR EACH ROW WHEN (lower(OLD.email) IS DISTINCT FROM lower(NEW.email))
  EXECUTE FUNCTION private.track_auth_email_change();

-- The signed-in owner of a password account announces "I am about to link my Google/Apple account".
CREATE OR REPLACE FUNCTION private.begin_identity_link(p_provider text)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public AS $$
DECLARE
  v_expires timestamptz := now() + interval '10 minutes';
  v_email text;
  v_changed timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF NOT private.has_role('customer') THEN RAISE EXCEPTION 'VEYRA_CUSTOMER_ONLY'; END IF;
  IF p_provider NOT IN ('google', 'apple') THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  -- Knowing the password is NOT proof: with "Confirm email" off, whoever registered the address chose it.
  -- The session must come from a code/link sent to the account's e-mail within the last 10 minutes
  -- (GoTrue records amr method 'otp' for verifyOtp; the others are e-mailed links as well).
  IF NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(auth.jwt() -> 'amr') = 'array'
                                            THEN auth.jwt() -> 'amr' ELSE '[]'::jsonb END) a
    WHERE a ->> 'method' IN ('otp', 'magiclink', 'recovery', 'invite', 'email/signup', 'email_change')
      AND (a ->> 'timestamp') ~ '^[0-9]+$'
      AND to_timestamp((a ->> 'timestamp')::bigint) > now() - interval '10 minutes'
      -- ...and the code was for the CURRENT address (made after its last change).
      AND to_timestamp((a ->> 'timestamp')::bigint) > coalesce(
            (SELECT ec.changed_at FROM private.auth_email_changes ec WHERE ec.user_id = auth.uid()), '-infinity')
  ) THEN
    RAISE EXCEPTION 'VEYRA_EMAIL_PROOF_REQUIRED';
  END IF;
  SELECT lower(u.email) INTO v_email FROM auth.users u WHERE u.id = auth.uid();
  IF coalesce(v_email, '') = '' THEN RAISE EXCEPTION 'VEYRA_EMAIL_PROOF_REQUIRED'; END IF;
  INSERT INTO identity_link_intents (user_id, provider, expires_at, email) VALUES (auth.uid(), p_provider, v_expires, v_email)
  ON CONFLICT (user_id, provider) DO UPDATE SET expires_at = EXCLUDED.expires_at, email = EXCLUDED.email;
  RETURN v_expires;
END;
$$;
CREATE OR REPLACE FUNCTION public.begin_identity_link(p_provider text)
RETURNS timestamptz LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT private.begin_identity_link(p_provider); $$;
REVOKE EXECUTE ON FUNCTION private.begin_identity_link(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.begin_identity_link(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.begin_identity_link(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.begin_identity_link(text) TO authenticated;

CREATE OR REPLACE FUNCTION private.guard_social_identity_link()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public, auth AS $$
DECLARE
  v_role text;
  v_intent boolean;
BEGIN
  IF NEW.provider NOT IN ('google', 'apple') THEN RETURN NEW; END IF;
  -- A brand-new user, or a user that only has Google/Apple identities: nothing to protect.
  IF NOT EXISTS (SELECT 1 FROM auth.identities i
                 WHERE i.user_id = NEW.user_id AND i.provider NOT IN ('google', 'apple')) THEN
    RETURN NEW;
  END IF;
  SELECT role INTO v_role FROM public.profiles WHERE id = NEW.user_id;
  IF v_role = 'customer' THEN
    -- One intent, used once.
    DELETE FROM private.identity_link_intents
    WHERE user_id = NEW.user_id AND provider = NEW.provider AND expires_at > now()
      AND email = (SELECT lower(u.email) FROM auth.users u WHERE u.id = NEW.user_id)
    RETURNING true INTO v_intent;
    IF v_intent THEN RETURN NEW; END IF;
  END IF;
  -- Supabase answers the sign-in with an error; the app explains the password-first linking step.
  RAISE EXCEPTION 'VEYRA_IDENTITY_LINK_REQUIRED';
END;
$$;
REVOKE EXECUTE ON FUNCTION private.guard_social_identity_link() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS identities_guard_social_link ON auth.identities;
CREATE TRIGGER identities_guard_social_link BEFORE INSERT OR UPDATE OF user_id ON auth.identities
  FOR EACH ROW EXECUTE FUNCTION private.guard_social_identity_link();

-- ---------------------------------------------------------------------------
-- 3. Apple refresh tokens (revoked when the account is deleted)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS private.apple_refresh_tokens (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  client_id text NOT NULL,
  refresh_token text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON private.apple_refresh_tokens FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.apple_store_refresh_token(p_user uuid, p_client_id text, p_token text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public, auth AS $$
BEGIN
  IF p_user IS NULL OR coalesce(p_token, '') = '' OR coalesce(p_client_id, '') = '' THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  -- Only for users that really signed in with Apple.
  IF NOT EXISTS (SELECT 1 FROM auth.identities WHERE user_id = p_user AND provider = 'apple') THEN
    RAISE EXCEPTION 'VEYRA_NOT_FOUND';
  END IF;
  INSERT INTO apple_refresh_tokens (user_id, client_id, refresh_token) VALUES (p_user, left(p_client_id, 200), p_token)
  ON CONFLICT (user_id) DO UPDATE SET client_id = EXCLUDED.client_id, refresh_token = EXCLUDED.refresh_token, created_at = now();
END;
$$;

CREATE OR REPLACE FUNCTION public.apple_take_refresh_token(p_user uuid)
RETURNS TABLE (client_id text, refresh_token text)
LANGUAGE sql SECURITY DEFINER SET search_path = private, public AS $$
  DELETE FROM private.apple_refresh_tokens t WHERE t.user_id = p_user RETURNING t.client_id, t.refresh_token;
$$;
REVOKE EXECUTE ON FUNCTION public.apple_store_refresh_token(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.apple_take_refresh_token(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apple_store_refresh_token(uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.apple_take_refresh_token(uuid) TO service_role;

CREATE OR REPLACE FUNCTION private.erase_apple_token()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public AS $$
BEGIN
  IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
    DELETE FROM private.apple_refresh_tokens WHERE user_id = NEW.id;
    DELETE FROM private.identity_link_intents WHERE user_id = NEW.id;
  END IF;
  RETURN NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.erase_apple_token() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS profiles_erase_apple_token ON public.profiles;
CREATE TRIGGER profiles_erase_apple_token AFTER UPDATE OF deleted_at ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION private.erase_apple_token();

NOTIFY pgrst, 'reload schema';
