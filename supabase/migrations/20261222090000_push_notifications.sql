/*
  # Phone (push) notifications and announcements to customers

  Until now a notification was only a row in `notifications`, seen when the app was open. Every new row is
  now also delivered to the phones its owner is signed in on.

  How a notification travels:
    INSERT INTO notifications -> trigger queues one `private.push_queue` row per phone of that user and calls
    the `push-send` Edge Function through pg_net -> the function claims the queue (`push_claim`), sends to
    Apple (APNs) or Google (FCM) and reports back (`push_finish`).

  - `public.push_devices`: one row per phone (its APNs / FCM token). A token belongs to one account at a time:
    signing in with another account on the same phone moves it. Users can read their own rows, without the
    token; writes only go through `register_push_device` / `unregister_push_device`.
  - `unregister_push_device` is open to signed-out callers on purpose: the app calls it after the session is
    gone (sign-out, expired session), and only the phone itself knows its token.
  - `private.push_config`: address of the Edge Function and the shared secret it is called with. The secret is
    generated here and never leaves the database except in that call; the function hands it back to
    `push_claim`, so there is nothing to copy into the function's settings.
  - A failed push never blocks the action that caused the notification. Unsent rows are retried every minute
    (cron job `rango-push-retry`) and dropped after an hour: a late phone alert is worse than none, and the
    notification is still in the app.
  - `admin_notify_customers(...)`: admin-only announcement to all customers or a hand-picked list, the
    counterpart of `admin_notify_businesses`. Recorded in `admin_broadcasts` with the new audiences
    'customers' and 'customers_selected'.
*/

-- ===========================================================================
-- 1. Phones
-- ===========================================================================
CREATE TABLE IF NOT EXISTS public.push_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  platform text NOT NULL CHECK (platform IN ('ios', 'android')),
  token text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_devices_user_idx ON public.push_devices (user_id, last_seen_at DESC);

ALTER TABLE public.push_devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.push_devices FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, user_id, platform, created_at, last_seen_at) ON public.push_devices TO authenticated;

DROP POLICY IF EXISTS "push_devices_select_own" ON public.push_devices;
CREATE POLICY "push_devices_select_own" ON public.push_devices
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) AND (((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE));

CREATE TABLE IF NOT EXISTS private.push_queue (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  notification_id uuid NOT NULL REFERENCES public.notifications(id) ON DELETE CASCADE,
  device_id uuid NOT NULL REFERENCES public.push_devices(id) ON DELETE CASCADE,
  attempts integer NOT NULL DEFAULT 0,
  claimed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (notification_id, device_id)
);
CREATE INDEX IF NOT EXISTS push_queue_device_idx ON private.push_queue (device_id);
ALTER TABLE private.push_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.push_queue FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS private.push_config (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  function_url text NOT NULL,
  secret text NOT NULL
);
ALTER TABLE private.push_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.push_config FROM PUBLIC, anon, authenticated, service_role;
INSERT INTO private.push_config (function_url, secret)
VALUES ('https://lvpmtvixzfhyndfnyyvn.supabase.co/functions/v1/push-send',
        replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION private.register_push_device(p_token text, p_platform text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_token text := btrim(coalesce(p_token, ''));
  v_device uuid;
BEGIN
  IF v_uid IS NULL OR ((auth.jwt() ->> 'is_anonymous')::boolean IS TRUE)
     OR NOT EXISTS (SELECT 1 FROM profiles WHERE id = v_uid AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED';
  END IF;
  -- The APNs token becomes part of a URL, so only its real alphabet is accepted.
  IF p_platform IS NULL OR NOT (
       (p_platform = 'ios' AND v_token ~ '^[0-9a-fA-F]{64,200}$')
    OR (p_platform = 'android' AND char_length(v_token) BETWEEN 20 AND 1000 AND v_token ~ '^[A-Za-z0-9_:.-]+$')) THEN
    RAISE EXCEPTION 'VEYRA_INVALID_INPUT';
  END IF;

  INSERT INTO push_devices AS d (user_id, platform, token) VALUES (v_uid, p_platform, v_token)
  ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id, platform = EXCLUDED.platform, last_seen_at = now()
  RETURNING d.id INTO v_device;

  -- The phone changed hands: nothing still queued for the previous account may reach it.
  DELETE FROM push_queue q USING notifications n
  WHERE q.device_id = v_device AND n.id = q.notification_id AND n.user_id <> v_uid;

  -- Old phones that never signed out: the ten most recently used ones are kept.
  DELETE FROM push_devices WHERE id IN (
    SELECT id FROM push_devices WHERE user_id = v_uid ORDER BY last_seen_at DESC, id OFFSET 10);
END;
$$;

CREATE OR REPLACE FUNCTION public.register_push_device(p_token text, p_platform text)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$ SELECT private.register_push_device(p_token, p_platform); $$;

CREATE OR REPLACE FUNCTION private.unregister_push_device(p_token text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = private, public
AS $$ DELETE FROM push_devices WHERE token = btrim(p_token); $$;

CREATE OR REPLACE FUNCTION public.unregister_push_device(p_token text)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$ SELECT private.unregister_push_device(p_token); $$;

REVOKE EXECUTE ON FUNCTION private.register_push_device(text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.register_push_device(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.register_push_device(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.register_push_device(text, text) TO authenticated;
REVOKE EXECUTE ON FUNCTION private.unregister_push_device(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.unregister_push_device(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.unregister_push_device(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.unregister_push_device(text) TO anon, authenticated;

-- Account deletion anonymises the profile instead of removing it, so the cascade above never runs.
CREATE OR REPLACE FUNCTION private.forget_push_devices()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
BEGIN
  DELETE FROM push_devices WHERE user_id = NEW.id;
  RETURN NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.forget_push_devices() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS profiles_forget_push_devices ON public.profiles;
CREATE TRIGGER profiles_forget_push_devices AFTER UPDATE OF deleted_at ON public.profiles
  FOR EACH ROW WHEN (NEW.deleted_at IS NOT NULL) EXECUTE FUNCTION private.forget_push_devices();

-- ===========================================================================
-- 2. Queue and delivery
-- ===========================================================================
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_net') THEN
    CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
  END IF;
END;
$$;

-- Wakes the Edge Function. pg_net sends the request after the transaction commits.
CREATE OR REPLACE FUNCTION private.push_kick()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_config push_config%ROWTYPE;
BEGIN
  IF to_regnamespace('net') IS NULL THEN RETURN; END IF;
  SELECT * INTO v_config FROM push_config;
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM net.http_post(
    url := v_config.function_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Push-Secret', v_config.secret),
    timeout_milliseconds := 10000);
END;
$$;

CREATE OR REPLACE FUNCTION private.queue_push()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
BEGIN
  INSERT INTO push_queue (notification_id, device_id)
  SELECT n.id, d.id FROM new_rows n JOIN push_devices d ON d.user_id = n.user_id;
  IF FOUND THEN PERFORM private.push_kick(); END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- A booking, payment or message must never fail because of its phone alert.
  RAISE WARNING 'push queue failed: %', SQLERRM;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS notifications_queue_push ON public.notifications;
CREATE TRIGGER notifications_queue_push AFTER INSERT ON public.notifications
  REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION private.queue_push();

CREATE OR REPLACE FUNCTION private.push_retry()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
BEGIN
  DELETE FROM push_queue WHERE created_at < now() - interval '1 hour' OR (attempts >= 4 AND claimed_at < now() - interval '2 minutes');
  IF EXISTS (SELECT 1 FROM push_queue
             WHERE (claimed_at IS NULL AND created_at < now() - interval '30 seconds')
                OR claimed_at < now() - interval '2 minutes') THEN
    PERFORM private.push_kick();
  END IF;
END;
$$;

-- Hands out unsent rows to the Edge Function. `p_platforms` are the services it has keys for; rows of the
-- others stay queued. A claim that is not finished within two minutes can be claimed again.
CREATE OR REPLACE FUNCTION public.push_claim(p_secret text, p_platforms text[], p_limit integer)
RETURNS TABLE (queue_id bigint, token text, platform text, notification_id uuid, title text, body text, link text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM push_config c WHERE c.secret = p_secret) THEN RAISE EXCEPTION 'VEYRA_FORBIDDEN'; END IF;
  RETURN QUERY
  WITH picked AS (
    SELECT q.id FROM push_queue q JOIN push_devices d ON d.id = q.device_id
    WHERE d.platform = ANY (p_platforms)
      AND q.attempts < 4 AND q.created_at >= now() - interval '1 hour'
      AND (q.claimed_at IS NULL OR q.claimed_at < now() - interval '2 minutes')
    ORDER BY q.id
    LIMIT least(greatest(p_limit, 1), 500)
    FOR UPDATE OF q SKIP LOCKED
  ), claimed AS (
    UPDATE push_queue q SET claimed_at = now(), attempts = q.attempts + 1
    FROM picked WHERE q.id = picked.id
    RETURNING q.id, q.device_id, q.notification_id
  )
  SELECT c.id, d.token, d.platform, n.id, n.title, n.body, n.link
  FROM claimed c
  JOIN push_devices d ON d.id = c.device_id
  JOIN notifications n ON n.id = c.notification_id AND n.user_id = d.user_id;
END;
$$;

-- `p_done`: rows that need no further attempt. `p_dead_tokens`: phones where the app was removed.
CREATE OR REPLACE FUNCTION public.push_finish(p_secret text, p_done bigint[], p_dead_tokens text[])
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM push_config c WHERE c.secret = p_secret) THEN RAISE EXCEPTION 'VEYRA_FORBIDDEN'; END IF;
  DELETE FROM push_queue WHERE id = ANY (p_done);
  DELETE FROM push_devices WHERE token = ANY (p_dead_tokens);
END;
$$;

REVOKE EXECUTE ON FUNCTION private.push_kick() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.queue_push() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.push_retry() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.push_claim(text, text[], integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.push_finish(text, bigint[], text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.push_claim(text, text[], integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.push_finish(text, bigint[], text[]) TO service_role;

SELECT cron.schedule('rango-push-retry', '* * * * *', $cron$SELECT private.push_retry()$cron$);

-- ===========================================================================
-- 3. Announcements to customers
-- ===========================================================================
ALTER TABLE public.admin_broadcasts DROP CONSTRAINT IF EXISTS admin_broadcasts_audience_check;
ALTER TABLE public.admin_broadcasts ADD CONSTRAINT admin_broadcasts_audience_check
  CHECK (audience IN ('all', 'approved', 'pending', 'selected', 'customers', 'customers_selected'));

-- `p_customer_ids` NULL: every customer. An empty list is refused, so a lost selection never becomes "everyone".
CREATE OR REPLACE FUNCTION private.admin_notify_customers(p_customer_ids uuid[], p_title text, p_body text, p_link text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_title text := btrim(coalesce(p_title, ''));
  v_body text := btrim(coalesce(p_body, ''));
  v_link text := coalesce(nullif(btrim(coalesce(p_link, '')), ''), '/kesfet');
  v_count integer;
BEGIN
  IF NOT private.is_admin() THEN RAISE EXCEPTION 'VEYRA_FORBIDDEN'; END IF;
  IF char_length(v_title) NOT BETWEEN 3 AND 80 OR char_length(v_body) > 500 THEN
    RAISE EXCEPTION 'VEYRA_INVALID_INPUT';
  END IF;
  -- Only pages a customer can open.
  IF v_link !~ '^/(kesfet|ara|randevularim|favoriler|profil|destek)$' THEN
    RAISE EXCEPTION 'VEYRA_INVALID_INPUT';
  END IF;
  IF p_customer_ids IS NOT NULL AND cardinality(p_customer_ids) = 0 THEN
    RAISE EXCEPTION 'VEYRA_INVALID_INPUT';
  END IF;

  WITH sent AS (
    INSERT INTO notifications (user_id, type, title, body, link)
    SELECT p.id, 'announcement', v_title, v_body, v_link
    FROM profiles p
    WHERE p.role = 'customer' AND p.deleted_at IS NULL AND NOT p.is_suspended
      AND (p_customer_ids IS NULL OR p.id = ANY (p_customer_ids))
    RETURNING 1
  )
  SELECT count(*) INTO v_count FROM sent;

  IF v_count = 0 THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;

  INSERT INTO admin_broadcasts (sent_by, audience, title, body, link, recipient_count)
  VALUES (auth.uid(), CASE WHEN p_customer_ids IS NULL THEN 'customers' ELSE 'customers_selected' END, v_title, v_body, v_link, v_count);

  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_notify_customers(p_customer_ids uuid[], p_title text, p_body text, p_link text)
RETURNS integer LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$ SELECT private.admin_notify_customers(p_customer_ids, p_title, p_body, p_link); $$;

REVOKE EXECUTE ON FUNCTION private.admin_notify_customers(uuid[], text, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_notify_customers(uuid[], text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.admin_notify_customers(uuid[], text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_notify_customers(uuid[], text, text, text) TO authenticated;
