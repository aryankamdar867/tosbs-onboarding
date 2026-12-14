-- ============================================================================
-- PHASE 6 HOTFIX: Login Lookup, Short-Code Resolution & Profile Auth-Link Trigger
-- Safe, idempotent patch for live Supabase after Phase 6 RLS deployment.
-- Fixes:
--   1. Allows trusted SECURITY DEFINER RPCs (link_authenticated_employee_profile,
--      claim_employee_profile_verified) to set profiles.auth_user_id, invite_used_at,
--      and automatic notice-expiry resignation status without being blocked by
--      trg_prevent_non_hr_profile_privilege_escalation while keeping direct client
--      privilege escalation strictly blocked.
--   2. Resolves employee short codes (e.g. TOSBS28) in addition to invite tokens
--      in lookup_portal_login_target and validate_portal_invite_token.
--   3. Ensures deterministic row ordering when multiple rows share an email and
--      includes hrtosbs@gmail.com in portal_role_assignments if present in auth.users.
-- ============================================================================

INSERT INTO public.portal_role_assignments (auth_user_id, email, portal_role, display_name, is_active)
SELECT u.id, LOWER(BTRIM(u.email)), v.portal_role, v.display_name, TRUE
FROM (
  VALUES
    ('hr@tosbs.com', 'hr', 'HR Admin'),
    ('hrtosbs@tosbs.com', 'hr', 'HR Admin'),
    ('hrtosbs@gmail.com', 'hr', 'HR Admin'),
    ('admin@tosbs.com', 'admin', 'HR Admin'),
    ('amar@tosbs.com', 'lead_amar', 'Amar'),
    ('ruchi@tosbs.com', 'lead_ruchi', 'Ruchi'),
    ('riya@tosbs.com', 'lead_riya', 'Riya')
) AS v(email, portal_role, display_name)
JOIN auth.users u ON LOWER(BTRIM(u.email)) = v.email
WHERE u.deleted_at IS NULL
ON CONFLICT (auth_user_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.lookup_portal_login_target(
  p_identifier TEXT,
  p_mode TEXT DEFAULT 'email'
)
RETURNS TABLE(
  profile_id UUID,
  login_email TEXT,
  full_name TEXT,
  status TEXT,
  invite_valid BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clean TEXT := BTRIM(COALESCE(p_identifier, ''));
BEGIN
  IF v_clean = '' THEN
    RETURN;
  END IF;

  IF p_mode = 'short_code' THEN
    RETURN QUERY
    SELECT
      p.id,
      LOWER(BTRIM(p.email)),
      p.full_name,
      p.status,
      (p.status = 'invited' AND p.invite_used_at IS NULL AND (p.invite_expires_at IS NULL OR p.invite_expires_at > NOW()))
    FROM public.profiles p
    WHERE p.role IS DISTINCT FROM 'announcement'
      AND (
        UPPER(BTRIM(COALESCE(p.invite_token, ''))) = UPPER(v_clean)
        OR UPPER(BTRIM(COALESCE(p.short_code, ''))) = UPPER(v_clean)
        OR (v_clean ~* '^TOSBS[0-9]+$' AND UPPER(BTRIM(COALESCE(p."position", ''))) LIKE '% - ' || UPPER(v_clean))
      )
    ORDER BY
      CASE
        WHEN p.status = 'approved' THEN 0
        WHEN p.status IN ('digilocker_verified', 'details_filled', 'registered', 'invited') THEN 1
        ELSE 2
      END,
      p.created_at DESC NULLS LAST
    LIMIT 1;
  ELSE
    RETURN QUERY
    SELECT
      p.id,
      LOWER(BTRIM(p.email)),
      p.full_name,
      p.status,
      (p.status = 'invited' AND p.invite_used_at IS NULL AND (p.invite_expires_at IS NULL OR p.invite_expires_at > NOW()))
    FROM public.profiles p
    WHERE p.role IS DISTINCT FROM 'announcement'
      AND LOWER(BTRIM(p.email)) = LOWER(v_clean)
    ORDER BY
      CASE
        WHEN p.status = 'approved' THEN 0
        WHEN p.status IN ('digilocker_verified', 'details_filled', 'registered', 'invited') THEN 1
        ELSE 2
      END,
      p.created_at DESC NULLS LAST
    LIMIT 1;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.validate_portal_invite_token(
  p_token TEXT
)
RETURNS TABLE(
  profile_id UUID,
  email TEXT,
  full_name TEXT,
  "position" TEXT,
  status TEXT,
  invite_expired BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_clean TEXT := BTRIM(COALESCE(p_token, ''));
BEGIN
  IF v_clean = '' THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    LOWER(BTRIM(p.email)),
    p.full_name,
    p."position",
    p.status,
    (p.invite_used_at IS NOT NULL OR (p.invite_expires_at IS NOT NULL AND p.invite_expires_at <= NOW())) AS invite_expired
  FROM public.profiles p
  WHERE p.role IS DISTINCT FROM 'announcement'
    AND (
      (p.invite_token_hash IS NOT NULL AND extensions.crypt(UPPER(v_clean), p.invite_token_hash) = p.invite_token_hash)
      OR UPPER(BTRIM(COALESCE(p.invite_token, ''))) = UPPER(v_clean)
      OR UPPER(BTRIM(COALESCE(p.short_code, ''))) = UPPER(v_clean)
      OR (v_clean ~* '^TOSBS[0-9]+$' AND UPPER(BTRIM(COALESCE(p."position", ''))) LIKE '% - ' || UPPER(v_clean))
    )
  LIMIT 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_employee_profile_verified(
  p_profile_id UUID,
  p_invite_token TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_auth RECORD;
  v_prof RECORD;
  v_token_clean TEXT := UPPER(BTRIM(COALESCE(p_invite_token, '')));
  v_token_ok BOOLEAN := FALSE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to claim profile.';
  END IF;

  SELECT id, email, email_confirmed_at, deleted_at, banned_until
  INTO v_auth
  FROM auth.users
  WHERE id = v_uid;

  IF NOT FOUND OR v_auth.deleted_at IS NOT NULL OR (v_auth.banned_until IS NOT NULL AND v_auth.banned_until >= NOW()) THEN
    RAISE EXCEPTION 'Auth account is not active.';
  END IF;

  IF v_auth.email_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Verified email confirmation is required before claiming an employee profile.';
  END IF;

  SELECT * INTO v_prof
  FROM public.profiles
  WHERE id = p_profile_id
    AND role = 'employee'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  IF LOWER(BTRIM(COALESCE(v_auth.email, ''))) <> LOWER(BTRIM(COALESCE(v_prof.email, ''))) THEN
    RAISE EXCEPTION 'Security violation: authenticated email does not match target employee profile.';
  END IF;

  IF v_prof.auth_user_id IS NOT NULL AND v_prof.auth_user_id <> v_uid THEN
    RAISE EXCEPTION 'Security violation: profile is already linked to another Auth identity.';
  END IF;

  IF v_prof.status <> 'invited' OR v_prof.invite_used_at IS NOT NULL THEN
    RAISE EXCEPTION 'Invitation has already been consumed.';
  END IF;

  IF v_prof.invite_expires_at IS NOT NULL AND v_prof.invite_expires_at <= NOW() THEN
    RAISE EXCEPTION 'Invitation token has expired. Please request a fresh invite from HR.';
  END IF;

  IF v_token_clean <> '' THEN
    v_token_ok := (
      (v_prof.invite_token_hash IS NOT NULL AND extensions.crypt(v_token_clean, v_prof.invite_token_hash) = v_prof.invite_token_hash)
      OR UPPER(BTRIM(COALESCE(v_prof.invite_token, ''))) = v_token_clean
      OR UPPER(BTRIM(COALESCE(v_prof.short_code, ''))) = v_token_clean
    );
  END IF;

  IF NOT v_token_ok THEN
    RAISE EXCEPTION 'Invalid invitation token.';
  END IF;

  PERFORM set_config('app.trusted_profile_rpc', '1', true);
  UPDATE public.profiles
  SET
    auth_user_id = v_uid,
    invite_used_at = NOW(),
    status = 'registered'
  WHERE id = p_profile_id;
  PERFORM set_config('app.trusted_profile_rpc', '', true);

  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION public.link_authenticated_employee_profile()
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_auth RECORD;
  v_prof RECORD;
  v_res RECORD;
  v_today_ist DATE := (NOW() AT TIME ZONE 'Asia/Kolkata')::DATE;
  v_auto_deact DATE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT id, email, email_confirmed_at, deleted_at, banned_until
  INTO v_auth
  FROM auth.users
  WHERE id = v_uid;

  IF NOT FOUND OR v_auth.deleted_at IS NOT NULL OR (v_auth.banned_until IS NOT NULL AND v_auth.banned_until >= NOW()) THEN
    RAISE EXCEPTION 'Auth account unavailable.';
  END IF;

  IF v_auth.email_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Email must be verified before accessing employee profile.';
  END IF;

  SELECT * INTO v_prof
  FROM public.profiles
  WHERE LOWER(BTRIM(email)) = LOWER(BTRIM(COALESCE(v_auth.email, '')))
    AND role IS DISTINCT FROM 'announcement'
  ORDER BY
    (auth_user_id = v_uid) DESC NULLS LAST,
    CASE
      WHEN status = 'approved' THEN 0
      WHEN status IN ('digilocker_verified', 'details_filled', 'registered', 'invited') THEN 1
      ELSE 2
    END,
    created_at DESC NULLS LAST
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF COALESCE(LOWER(BTRIM(v_prof.status)), '') IN ('inactive', 'deactivated', 'disabled', 'terminated', 'offboarded', 'resigned') THEN
    RAISE EXCEPTION 'Account deactivated. Contact HR.';
  END IF;

  SELECT id, status, notice_end_date INTO v_res
  FROM public.resignations
  WHERE employee_id = v_prof.id
  ORDER BY created_at DESC
  LIMIT 1;

  IF FOUND THEN
    IF COALESCE(LOWER(BTRIM(v_res.status)), '') = 'deactivated' THEN
      RAISE EXCEPTION 'Account deactivated following resignation offboarding.';
    END IF;
    IF COALESCE(LOWER(BTRIM(v_res.status)), '') IN ('notice_period', 'approved') AND v_res.notice_end_date IS NOT NULL THEN
      v_auto_deact := v_res.notice_end_date::DATE + 5;
      IF v_today_ist >= v_auto_deact THEN
        UPDATE public.resignations SET status = 'deactivated', deactivated_at = NOW() WHERE id = v_res.id;
        PERFORM set_config('app.trusted_profile_rpc', '1', true);
        UPDATE public.profiles SET status = 'resigned' WHERE id = v_prof.id;
        PERFORM set_config('app.trusted_profile_rpc', '', true);
        RAISE EXCEPTION 'Notice period completed; account automatically deactivated.';
      END IF;
    END IF;
  END IF;

  IF v_prof.auth_user_id IS NULL THEN
    PERFORM set_config('app.trusted_profile_rpc', '1', true);
    UPDATE public.profiles SET auth_user_id = v_uid WHERE id = v_prof.id;
    PERFORM set_config('app.trusted_profile_rpc', '', true);
  ELSIF v_prof.auth_user_id <> v_uid THEN
    RAISE EXCEPTION 'Security violation: profile belongs to a different Auth identity.';
  END IF;

  RETURN v_prof.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_non_hr_profile_privilege_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF COALESCE(current_setting('request.jwt.claim.role', true), '') <> 'authenticated'
     OR auth.uid() IS NULL
     OR COALESCE(current_setting('app.trusted_profile_rpc', true), '') = '1' THEN
    RETURN NEW;
  END IF;

  IF NOT public.portal_is_hr() THEN
    IF NEW.role IS DISTINCT FROM OLD.role
       OR NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id
       OR NEW.invite_token IS DISTINCT FROM OLD.invite_token
       OR NEW.short_code IS DISTINCT FROM OLD.short_code
       OR NEW.invite_token_hash IS DISTINCT FROM OLD.invite_token_hash
       OR NEW.invite_expires_at IS DISTINCT FROM OLD.invite_expires_at
       OR NEW.invite_used_at IS DISTINCT FROM OLD.invite_used_at THEN
      RAISE EXCEPTION 'Security violation: only authorized HR Admins may modify profile role, invite state, or auth linkage.';
    END IF;

    -- Employees may only progress through self-onboarding steps prior to HR approval
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      IF NEW.status NOT IN ('registered', 'details_filled', 'digilocker_verified')
         OR OLD.status IN ('approved', 'inactive', 'deactivated', 'disabled', 'terminated', 'offboarded', 'resigned') THEN
        RAISE EXCEPTION 'Security violation: unauthorized status transition on profile.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.lookup_portal_login_target(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_portal_login_target(TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.validate_portal_invite_token(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.validate_portal_invite_token(TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.claim_employee_profile_verified(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_employee_profile_verified(UUID, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.link_authenticated_employee_profile() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.link_authenticated_employee_profile() TO authenticated;
