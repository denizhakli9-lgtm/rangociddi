/*
  # Discovery by city (81 provinces)

  Businesses can now sign up in any of Turkey's 81 provinces, and customers see the businesses of the
  city they chose. Until now every business was in İzmir, so the app filtered the city on the client;
  with 81 cities that no longer works (a page of 36 results could hold none from the chosen city).

  1. `search_businesses` gets a last parameter `p_city text DEFAULT NULL`: when given, only businesses
     whose `city` equals it are returned (and counted). Without it nothing changes.
     - The private (SECURITY DEFINER) function is patched from its live definition, as in
       20261128120000_business_extra_categories.sql, so nothing else in it changes; the migration stops
       without changing anything if the definition is not the expected one.
     - The old 12-argument functions are dropped, not kept beside the new ones: two overloads that both
       accept the same named arguments make PostgREST refuse the call as ambiguous. App versions that
       do not send `p_city` keep working, because the new parameter has a default.
     - The filter uses the existing index businesses_discovery_idx (status, city, district).

  Safe to run again: if the 13-argument functions already exist, step 1 does nothing.

  Rollback (restores the 12-argument functions without the city filter):
    DO $$ DECLARE v text; BEGIN
      v := pg_get_functiondef('private.search_businesses(double precision, double precision, text, text, numeric, numeric, text, boolean, boolean, text, integer, integer, text)'::regprocedure);
      v := replace(v, ', p_city text DEFAULT NULL::text)', ')');
      v := replace(v, E'\nAND (nullif(btrim(p_city), '''') IS NULL OR b.city = btrim(p_city))', '');
      EXECUTE v;
    END $$;
    -- then re-run the GRANTs and the public wrapper from 20261127013938_harden_public_grants.sql
    -- and drop the 13-argument functions.
*/

DO $$
DECLARE
  v_old constant text := 'double precision, double precision, text, text, numeric, numeric, text, boolean, boolean, text, integer, integer';
  v_new constant text := v_old || ', text';
  v_head constant text := 'p_offset integer DEFAULT 0)';
  v_where constant text := 'WHERE b.status = ''approved''';
  v_def text;
BEGIN
  IF to_regprocedure('private.search_businesses(' || v_new || ')') IS NOT NULL THEN
    RETURN; -- already applied
  END IF;

  v_def := pg_get_functiondef(('private.search_businesses(' || v_old || ')')::regprocedure);
  IF (length(v_def) - length(replace(v_def, v_head, ''))) / length(v_head) <> 1
     OR (length(v_def) - length(replace(v_def, v_where, ''))) / length(v_where) <> 1 THEN
    RAISE EXCEPTION 'search_businesses: unexpected definition, nothing changed';
  END IF;

  v_def := replace(v_def, v_head, 'p_offset integer DEFAULT 0, p_city text DEFAULT NULL::text)');
  v_def := replace(v_def, v_where, v_where || E'\nAND (nullif(btrim(p_city), '''') IS NULL OR b.city = btrim(p_city))');
  EXECUTE v_def; -- a new overload: the argument list differs

  EXECUTE 'DROP FUNCTION public.search_businesses(' || v_old || ')';
  EXECUTE 'DROP FUNCTION private.search_businesses(' || v_old || ')';
END $$;

REVOKE ALL ON FUNCTION private.search_businesses(double precision, double precision, text, text, numeric, numeric, text, boolean, boolean, text, integer, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.search_businesses(double precision, double precision, text, text, numeric, numeric, text, boolean, boolean, text, integer, integer, text) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.search_businesses(
  p_lat double precision DEFAULT NULL,
  p_lng double precision DEFAULT NULL,
  p_category text DEFAULT NULL,
  p_query text DEFAULT NULL,
  p_max_price numeric DEFAULT NULL,
  p_min_rating numeric DEFAULT NULL,
  p_gender text DEFAULT NULL,
  p_available_today boolean DEFAULT false,
  p_featured boolean DEFAULT false,
  p_sort text DEFAULT 'mesafe',
  p_limit integer DEFAULT 24,
  p_offset integer DEFAULT 0,
  p_city text DEFAULT NULL
)
RETURNS TABLE(business jsonb, distance_km double precision, total_count bigint)
LANGUAGE sql
STABLE
SET search_path TO ''
AS $$
SELECT * FROM private.search_businesses(p_lat, p_lng, p_category, p_query, p_max_price, p_min_rating, p_gender, p_available_today, p_featured, p_sort, p_limit, p_offset, p_city);
$$;

REVOKE ALL ON FUNCTION public.search_businesses(double precision, double precision, text, text, numeric, numeric, text, boolean, boolean, text, integer, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_businesses(double precision, double precision, text, text, numeric, numeric, text, boolean, boolean, text, integer, integer, text) TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';
