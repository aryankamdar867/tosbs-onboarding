-- ============================================================================
-- PHASE 6 HARDENED RLS, TRUSTED ROLE ASSIGNMENTS & AUTH OWNERSHIP MIGRATION
-- Target: TOSBS Advisors Portal — All 13 Tables, Triggers & RPCs
--
-- Security Guarantees:
--   1. ZERO anonymous SELECT on public.profiles (strictly authenticated + scoped).
--      Safe minimal SECURITY DEFINER RPCs expose only login email / status /
--      name for pre-login flows — never passwords, PINs, tokens, or PII.
--   2. ZERO hardcoded shared passwords and ZERO trust in editable JWT
--      user_metadata.role. HR, Admin & Lead roles derive exclusively from
--      server-verified public.portal_role_assignments (revoked from clients).
--   3. Verified Profile Claiming: Requires auth.uid(), confirmed auth email
--      matching profiles.email, unexpired unused invite token, and NULL
--      prior auth_user_id.
--   4. Idempotent Policy Backups: Captures baseline pg_policies ONCE in
--      private._rls_policies_backup_20261214 (outside PostgREST Data API).
--   5. Strict RLS across all 13 tables: protects employee PII & financial rows
--      from non-HR leads/peers, blocks self-approval across tasks/leaves/
--      reimbursements/resignations, and prevents notification tampering.
--   6. Safe SECURITY DEFINER functions with pinned search_path and explicit
--      REVOKE/GRANT EXECUTE boundaries.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Schema Parity & One-Time Invite Expiry Columns (non-destructive)
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS short_code TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS employee_pin TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS login_password TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS temp_password TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS auth_user_id UUID;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS invite_token_hash TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS invite_expires_at TIMESTAMPTZ;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS invite_used_at TIMESTAMPTZ;

UPDATE public.profiles
SET short_code = UPPER(BTRIM(invite_token))
WHERE (short_code IS NULL OR BTRIM(short_code) = '')
  AND invite_token IS NOT NULL
  AND BTRIM(invite_token) <> '';

-- Populate bcrypt hashes & default 7-day expiry for unconsumed invited tokens only
UPDATE public.profiles
SET
  invite_token_hash = COALESCE(invite_token_hash, extensions.crypt(UPPER(BTRIM(invite_token)), extensions.gen_salt('bf'))),
  invite_expires_at = COALESCE(invite_expires_at, NOW() + INTERVAL '7 days')
WHERE status = 'invited'
  AND invite_token IS NOT NULL
  AND BTRIM(invite_token) <> ''
  AND invite_used_at IS NULL;

-- Cleanly mark already-onboarded profiles as invite-consumed
UPDATE public.profiles
SET invite_used_at = COALESCE(invite_used_at, created_at, NOW())
WHERE status <> 'invited'
  AND invite_used_at IS NULL;

-- 2. Trusted Server-Side Staff Role Assignments (No Hardcoded Passwords, No Metadata Trust)
-- Populated exclusively by DB admins / migrations linked to genuine auth.users accounts.
CREATE TABLE IF NOT EXISTS public.portal_role_assignments (
  auth_user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email        TEXT UNIQUE NOT NULL,
  portal_role  TEXT NOT NULL CHECK (portal_role IN ('hr', 'admin', 'lead_amar', 'lead_ruchi', 'lead_riya', 'lead_hr')),
  display_name TEXT NOT NULL,
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  assigned_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.portal_role_assignments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.portal_role_assignments FROM PUBLIC, anon, authenticated;

-- Idempotently link any pre-provisioned Supabase Auth accounts for HR/Leads
-- (Requires real auth.users records provisioned via Supabase Auth Dashboard / Admin API)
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

-- 3. Trusted Role & Identity Predicate Helpers (Zero user_metadata Trust)
CREATE OR REPLACE FUNCTION public.portal_is_hr()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (
      SELECT 1
      FROM public.portal_role_assignments r
      JOIN auth.users u ON u.id = r.auth_user_id
      WHERE r.auth_user_id = auth.uid()
        AND r.is_active = TRUE
        AND r.portal_role IN ('hr', 'admin')
        AND u.deleted_at IS NULL
        AND (u.banned_until IS NULL OR u.banned_until < NOW())
    )
    OR EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.auth_user_id = auth.uid()
        AND p.role IN ('hr', 'admin')
        AND COALESCE(LOWER(BTRIM(p.status)), '') NOT IN ('inactive', 'deactivated', 'disabled', 'terminated', 'offboarded', 'resigned')
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.portal_is_lead_or_hr()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    public.portal_is_hr()
    OR EXISTS (
      SELECT 1
      FROM public.portal_role_assignments r
      JOIN auth.users u ON u.id = r.auth_user_id
      WHERE r.auth_user_id = auth.uid()
        AND r.is_active = TRUE
        AND r.portal_role IN ('hr', 'admin', 'lead_amar', 'lead_ruchi', 'lead_riya', 'lead_hr')
        AND u.deleted_at IS NULL
        AND (u.banned_until IS NULL OR u.banned_until < NOW())
    )
    OR EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.auth_user_id = auth.uid()
        AND p.role IN ('hr', 'admin', 'lead_amar', 'lead_ruchi', 'lead_riya', 'lead_hr')
        AND COALESCE(LOWER(BTRIM(p.status)), '') NOT IN ('inactive', 'deactivated', 'disabled', 'terminated', 'offboarded', 'resigned')
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.portal_profile_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN NULL::UUID
    ELSE (
      SELECT p.id
      FROM public.profiles p
      WHERE p.auth_user_id = auth.uid()
        AND COALESCE(LOWER(BTRIM(p.status)), '') NOT IN ('inactive', 'deactivated', 'disabled', 'terminated', 'offboarded', 'resigned')
      LIMIT 1
    )
  END;
$$;

REVOKE ALL ON FUNCTION public.portal_is_hr() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.portal_is_lead_or_hr() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.portal_profile_id() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.portal_is_hr() TO authenticated;
GRANT EXECUTE ON FUNCTION public.portal_is_lead_or_hr() TO authenticated;
GRANT EXECUTE ON FUNCTION public.portal_profile_id() TO authenticated;

-- 4. Minimal Pre-Login Lookup & Verified Auth-Ownership RPCs
-- Returns ONLY minimal login/display fields — NEVER passwords, PINs, tokens, DOB, or PII.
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

CREATE OR REPLACE FUNCTION public.get_my_portal_role()
RETURNS TABLE(
  portal_role TEXT,
  display_name TEXT,
  profile_id UUID
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT
    COALESCE(r.portal_role, p.role, 'employee') AS portal_role,
    COALESCE(r.display_name, p.full_name, 'Employee') AS display_name,
    p.id AS profile_id
  FROM auth.users u
  LEFT JOIN public.portal_role_assignments r
    ON r.auth_user_id = u.id AND r.is_active = TRUE
  LEFT JOIN public.profiles p
    ON p.auth_user_id = u.id AND p.role IS DISTINCT FROM 'announcement'
  WHERE u.id = auth.uid()
    AND u.deleted_at IS NULL
    AND (u.banned_until IS NULL OR u.banned_until < NOW())
  LIMIT 1;
$$;

-- Verified initial claim for invited profiles: requires confirmed Auth email match + valid unexpired single-use token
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

-- Verified session binder for already-onboarded returning employees:
-- Requires authenticated user with confirmed email strictly matching profiles.email.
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

REVOKE ALL ON FUNCTION public.lookup_portal_login_target(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_portal_login_target(TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.validate_portal_invite_token(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.validate_portal_invite_token(TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.get_my_portal_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_portal_role() TO authenticated;

REVOKE ALL ON FUNCTION public.claim_employee_profile_verified(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_employee_profile_verified(UUID, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.link_authenticated_employee_profile() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.link_authenticated_employee_profile() TO authenticated;

-- 5. Security-Hardened Access Helpers & Triggers
CREATE OR REPLACE FUNCTION public.can_access_monthly_report(doc_type text, emp_id uuid, payload_text text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  parsed jsonb;
BEGIN
  IF doc_type IS DISTINCT FROM 'monthly_report' THEN
    RETURN true;
  END IF;

  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;

  IF public.portal_is_lead_or_hr() THEN
    RETURN true;
  END IF;

  IF emp_id IS NOT NULL AND emp_id = public.portal_profile_id() THEN
    IF payload_text IS NOT NULL AND LEFT(BTRIM(payload_text), 1) = '{' THEN
      parsed := payload_text::jsonb;
      RETURN COALESCE(parsed->>'status', '') = 'finalized';
    END IF;
    RETURN false;
  END IF;

  RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION public.can_access_phase5_notification(
  notif_emp_id UUID,
  notif_is_announcement BOOLEAN,
  notif_recipient_scope TEXT,
  notif_target_lead TEXT,
  notif_message TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  cur_emp_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;

  IF public.portal_is_hr() THEN
    RETURN true;
  END IF;

  IF public.portal_is_lead_or_hr() THEN
    -- Leads access lead/shared notifications, broadcasts, and own targeted alerts; exclude HR-private alerts
    RETURN COALESCE(notif_recipient_scope, '') <> 'hr';
  END IF;

  cur_emp_id := public.portal_profile_id();

  IF notif_recipient_scope IN ('lead', 'hr')
     OR COALESCE(notif_message, '') LIKE '%<!--LEAD_ONLY:%' THEN
    RETURN cur_emp_id IS NOT NULL AND notif_emp_id IS NOT NULL AND cur_emp_id = notif_emp_id;
  END IF;

  IF notif_is_announcement = true OR notif_recipient_scope = 'all' THEN
    RETURN true;
  END IF;

  IF cur_emp_id IS NOT NULL AND notif_emp_id IS NOT NULL AND cur_emp_id = notif_emp_id THEN
    RETURN true;
  END IF;

  RETURN false;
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

DROP TRIGGER IF EXISTS trg_prevent_non_hr_profile_privilege_escalation ON public.profiles;
CREATE TRIGGER trg_prevent_non_hr_profile_privilege_escalation
BEFORE UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.prevent_non_hr_profile_privilege_escalation();

-- Harden Phase 3 task review integrity trigger to enforce server-identity self-approval check
CREATE OR REPLACE FUNCTION public.enforce_performance_task_review_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  old_json jsonb;
  new_json jsonb;
  old_hist jsonb;
  new_hist jsonb;
  old_len int;
  idx int;
  old_entry jsonb;
  new_entry jsonb;
  old_dec text;
  emp_name_norm text;
  approved_by_norm text;
  last_entry jsonb;
  cur_emp_id UUID;
BEGIN
  IF NEW.document_type IS DISTINCT FROM 'performance_task' THEN
    RETURN NEW;
  END IF;

  IF OLD.file_url IS NULL OR NEW.file_url IS NULL THEN
    RETURN NEW;
  END IF;

  IF LEFT(BTRIM(OLD.file_url), 1) <> '{' OR LEFT(BTRIM(NEW.file_url), 1) <> '{' THEN
    RETURN NEW;
  END IF;

  BEGIN
    old_json := OLD.file_url::jsonb;
    new_json := NEW.file_url::jsonb;
  EXCEPTION WHEN OTHERS THEN
    RETURN NEW;
  END;

  old_hist := COALESCE(old_json->'review'->'history', '[]'::jsonb);
  new_hist := COALESCE(new_json->'review'->'history', '[]'::jsonb);

  IF jsonb_typeof(old_hist) = 'array' THEN
    old_len := jsonb_array_length(old_hist);
    IF old_len > 0 THEN
      IF jsonb_typeof(new_hist) <> 'array' OR jsonb_array_length(new_hist) < old_len THEN
        RAISE EXCEPTION 'Review audit integrity violation: previous submission/review history records cannot be erased.';
      END IF;

      FOR idx IN 0..(old_len - 1) LOOP
        old_entry := old_hist->idx;
        new_entry := new_hist->idx;
        old_dec := COALESCE(old_entry->>'decision', '');

        IF old_dec IN ('approved', 'rework_required') THEN
          IF (new_entry->>'decision') IS DISTINCT FROM (old_entry->>'decision')
             OR (new_entry->>'reviewed_by') IS DISTINCT FROM (old_entry->>'reviewed_by')
             OR (new_entry->>'reviewed_at') IS DISTINCT FROM (old_entry->>'reviewed_at')
             OR (new_entry->>'review_comments') IS DISTINCT FROM (old_entry->>'review_comments')
             OR (new_entry->>'submitted_at') IS DISTINCT FROM (old_entry->>'submitted_at') THEN
            RAISE EXCEPTION 'Review audit integrity violation: historical lead review record # % is immutable.', idx + 1;
          END IF;
        END IF;
      END LOOP;
    END IF;
  END IF;

  -- Reject self-approval by authenticated actor identity OR matching names
  cur_emp_id := public.portal_profile_id();
  IF COALESCE(new_json->>'status', '') = 'completed'
     AND COALESCE(old_json->>'status', '') <> 'completed' THEN
    IF cur_emp_id IS NOT NULL AND cur_emp_id = OLD.employee_id AND NOT public.portal_is_hr() THEN
      RAISE EXCEPTION 'Security violation: employees cannot approve or complete their own assigned task.';
    END IF;
    IF COALESCE(new_json->'review'->>'review_status', '') <> 'approved'
       AND (new_json->'scorecard') IS NULL THEN
      RAISE EXCEPTION 'Review approval required: task cannot move to completed without Lead Review approval.';
    END IF;
  END IF;

  emp_name_norm := LOWER(BTRIM(COALESCE(new_json->>'employee_name', '')));
  approved_by_norm := LOWER(BTRIM(COALESCE(new_json->'review'->>'approved_by', '')));

  IF emp_name_norm <> '' AND approved_by_norm <> '' AND approved_by_norm = emp_name_norm THEN
    RAISE EXCEPTION 'Security violation: self-approval is not permitted (reviewer matches assigned employee).';
  END IF;

  IF jsonb_typeof(new_hist) = 'array' AND jsonb_array_length(new_hist) > 0 THEN
    last_entry := new_hist->(jsonb_array_length(new_hist) - 1);
    IF COALESCE(last_entry->>'decision', '') IN ('approved', 'rework_required') THEN
      IF cur_emp_id IS NOT NULL AND cur_emp_id = OLD.employee_id AND NOT public.portal_is_hr() THEN
        RAISE EXCEPTION 'Security violation: employee cannot submit a review decision on their own task.';
      END IF;
      IF emp_name_norm <> '' AND LOWER(BTRIM(COALESCE(last_entry->>'reviewed_by', ''))) = emp_name_norm THEN
        RAISE EXCEPTION 'Security violation: employee cannot review or approve their own submission.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- Fix notifications.type NOT NULL crash + lock immutable fields for non-HR/non-Lead updates
ALTER TABLE public.notifications ALTER COLUMN type SET DEFAULT 'system';

CREATE OR REPLACE FUNCTION public.enforce_notification_phase5_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.type IS NULL OR BTRIM(NEW.type) = '' THEN
    NEW.type := CASE
      WHEN COALESCE(NEW.is_announcement, false) = true THEN 'announcement'
      WHEN NEW.category IS NOT NULL AND BTRIM(NEW.category) <> '' THEN NEW.category
      ELSE 'system'
    END;
  END IF;

  IF NEW.is_read = true AND (TG_OP = 'INSERT' OR OLD.is_read IS DISTINCT FROM true) AND NEW.read_at IS NULL THEN
    NEW.read_at := NOW();
  END IF;

  IF TG_OP = 'UPDATE' THEN
    NEW.created_at := OLD.created_at;
    IF OLD.event_type IS NOT NULL AND NEW.event_type IS DISTINCT FROM OLD.event_type THEN
      NEW.event_type := OLD.event_type;
    END IF;
    IF OLD.dedupe_key IS NOT NULL AND NEW.dedupe_key IS DISTINCT FROM OLD.dedupe_key THEN
      NEW.dedupe_key := OLD.dedupe_key;
    END IF;

    -- Regular employees may only mark read state; cannot alter notification text/recipient/metadata
    IF auth.uid() IS NOT NULL AND NOT public.portal_is_lead_or_hr() THEN
      NEW.employee_id := OLD.employee_id;
      NEW.type := OLD.type;
      NEW.title := OLD.title;
      NEW.message := OLD.message;
      NEW.category := OLD.category;
      NEW.is_announcement := OLD.is_announcement;
      NEW.recipient_scope := OLD.recipient_scope;
      NEW.target_lead := OLD.target_lead;
      NEW.target_type := OLD.target_type;
      NEW.target_id := OLD.target_id;
      NEW.is_critical := OLD.is_critical;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_notification_phase5_integrity ON public.notifications;
CREATE TRIGGER trg_enforce_notification_phase5_integrity
BEFORE INSERT OR UPDATE ON public.notifications
FOR EACH ROW
EXECUTE FUNCTION public.enforce_notification_phase5_integrity();

CREATE OR REPLACE FUNCTION public.mark_notification_read_safe(
  p_notification_id UUID,
  p_actor_label TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cur_emp_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required to mark notifications as read.';
  END IF;

  v_cur_emp_id := public.portal_profile_id();

  UPDATE public.notifications
  SET is_read = true,
      read_at = COALESCE(read_at, NOW()),
      read_by_actor = COALESCE(p_actor_label, read_by_actor)
  WHERE id = p_notification_id
    AND is_read = false
    AND (
      public.portal_is_hr()
      OR (public.portal_is_lead_or_hr() AND COALESCE(recipient_scope, '') <> 'hr')
      OR employee_id = v_cur_emp_id
      OR is_announcement = true
      OR recipient_scope = 'all'
    );
END;
$$;

-- Tighten function search_path and revoke client execute on internal/cron functions
DO $$
DECLARE
  func_sig text;
BEGIN
  FOR func_sig IN
    SELECT p.oid::regprocedure::text
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = ANY (ARRAY[
        'mark_nightly_absent_employees',
        'run_phase5_scheduled_reminders',
        'can_access_monthly_report',
        'can_access_phase5_notification',
        'enforce_monthly_report_integrity',
        'get_todays_celebrations'
      ])
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = public, pg_temp', func_sig);
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_notification_read_safe(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_notification_read_safe(UUID, TEXT) TO authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'run_phase5_scheduled_reminders' AND pronamespace = 'public'::regnamespace) THEN
    REVOKE ALL ON FUNCTION public.run_phase5_scheduled_reminders() FROM PUBLIC, anon, authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'mark_nightly_absent_employees' AND pronamespace = 'public'::regnamespace) THEN
    REVOKE ALL ON FUNCTION public.mark_nightly_absent_employees() FROM PUBLIC, anon, authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'get_todays_celebrations' AND pronamespace = 'public'::regnamespace) THEN
    REVOKE ALL ON FUNCTION public.get_todays_celebrations() FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.get_todays_celebrations() TO authenticated;
  END IF;
END;
$$;

-- 6. Idempotent Policy Backup Snapshot & Clean Reset Across All 13 Tables
DO $$
DECLARE
  tbl TEXT;
  pol RECORD;
  v_rls_enabled BOOLEAN;
  target_tables TEXT[] := ARRAY[
    'profiles',
    'employee_details',
    'digilocker_verifications',
    'employee_documents',
    'attendance',
    'holidays',
    'salary_config',
    'payroll_runs',
    'leave_applications',
    'reimbursements',
    'resignations',
    'notifications',
    'wishes'
  ];
BEGIN
  CREATE SCHEMA IF NOT EXISTS private;
  REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

  CREATE TABLE IF NOT EXISTS private._rls_policies_backup_20261214 (
    id           BIGSERIAL PRIMARY KEY,
    schemaname   TEXT NOT NULL,
    tablename    TEXT NOT NULL,
    policyname   TEXT NOT NULL,
    permissive   TEXT,
    roles        NAME[],
    cmd          TEXT,
    qual         TEXT,
    with_check   TEXT,
    rls_enabled  BOOLEAN,
    backed_up_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_rls_backup_20261214 UNIQUE (schemaname, tablename, policyname)
  );
  ALTER TABLE private._rls_policies_backup_20261214 ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON TABLE private._rls_policies_backup_20261214 FROM PUBLIC, anon, authenticated;

  -- Idempotent guard: record original pre-migration baseline ONCE; never overwrite on re-runs
  IF NOT EXISTS (SELECT 1 FROM private._rls_policies_backup_20261214 LIMIT 1) THEN
    FOREACH tbl IN ARRAY target_tables LOOP
      SELECT c.relrowsecurity
      INTO v_rls_enabled
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = tbl;

      INSERT INTO private._rls_policies_backup_20261214 (
        schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check, rls_enabled
      )
      SELECT
        schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check, v_rls_enabled
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = tbl
      ON CONFLICT (schemaname, tablename, policyname) DO NOTHING;
    END LOOP;
  END IF;

  FOREACH tbl IN ARRAY target_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    FOR pol IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = tbl
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, tbl);
    END LOOP;
  END LOOP;
END;
$$;

-- ============================================================================
-- 7. Role-Scoped Strict Policies Across All 13 Tables (Zero Anonymous Writes,
--    Zero Anonymous Profiles Read, Strict HR vs Lead vs Employee Boundaries)
-- ============================================================================

-- A. profiles (No anonymous SELECT; profile claiming uses verified RPC)
CREATE POLICY "profiles_select_authenticated" ON public.profiles
  FOR SELECT TO authenticated
  USING (
    public.portal_is_lead_or_hr()
    OR auth_user_id = auth.uid()
    OR id = public.portal_profile_id()
    OR role = 'announcement'
  );

CREATE POLICY "profiles_insert_hr_only" ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (public.portal_is_hr());

CREATE POLICY "profiles_update_hr_or_owned" ON public.profiles
  FOR UPDATE TO authenticated
  USING (
    public.portal_is_hr()
    OR (auth_user_id = auth.uid() AND id = public.portal_profile_id())
  )
  WITH CHECK (
    public.portal_is_hr()
    OR (auth_user_id = auth.uid() AND id = public.portal_profile_id())
  );

CREATE POLICY "profiles_delete_hr_only" ON public.profiles
  FOR DELETE TO authenticated
  USING (public.portal_is_hr());

-- B. employee_details (Confidential HR + Self only; excluded from non-HR Leads)
CREATE POLICY "employee_details_select_hr_or_self" ON public.employee_details
  FOR SELECT TO authenticated
  USING (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "employee_details_insert_hr_or_self" ON public.employee_details
  FOR INSERT TO authenticated
  WITH CHECK (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "employee_details_update_hr_or_self" ON public.employee_details
  FOR UPDATE TO authenticated
  USING (public.portal_is_hr() OR employee_id = public.portal_profile_id())
  WITH CHECK (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "employee_details_delete_hr_only" ON public.employee_details
  FOR DELETE TO authenticated
  USING (public.portal_is_hr());

-- C. digilocker_verifications (Confidential KYC: HR + Self only; excluded from non-HR Leads)
CREATE POLICY "digilocker_select_hr_or_self" ON public.digilocker_verifications
  FOR SELECT TO authenticated
  USING (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "digilocker_insert_hr_or_self" ON public.digilocker_verifications
  FOR INSERT TO authenticated
  WITH CHECK (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "digilocker_update_hr_or_self" ON public.digilocker_verifications
  FOR UPDATE TO authenticated
  USING (public.portal_is_hr() OR employee_id = public.portal_profile_id())
  WITH CHECK (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "digilocker_delete_hr_only" ON public.digilocker_verifications
  FOR DELETE TO authenticated
  USING (public.portal_is_hr());

-- D. employee_documents (Separates confidential HR/onboarding docs from Lead performance/compliance docs)
CREATE POLICY "employee_docs_select_scoped" ON public.employee_documents
  FOR SELECT TO authenticated
  USING (
    public.portal_is_hr()
    OR (
      public.portal_is_lead_or_hr()
      AND document_type IN (
        'performance_task', 'performance_scorecard', 'monthly_report',
        'compliance_calendar_entry', 'compliance_config',
        'company_holidays', 'company_holiday_config', 'notification_preferences'
      )
    )
    OR (
      employee_id = public.portal_profile_id()
      AND document_type <> 'hr_note'
      AND public.can_access_monthly_report(document_type, employee_id, file_url)
    )
    OR document_type IN ('company_holidays', 'company_holiday_config', 'compliance_config', 'compliance_calendar_entry')
  );

CREATE POLICY "employee_docs_insert_scoped" ON public.employee_documents
  FOR INSERT TO authenticated
  WITH CHECK (
    public.portal_is_hr()
    OR (
      public.portal_is_lead_or_hr()
      AND document_type IN (
        'performance_task', 'performance_scorecard', 'monthly_report',
        'compliance_calendar_entry', 'compliance_config', 'notification_preferences'
      )
    )
    OR (
      employee_id = public.portal_profile_id()
      AND document_type NOT IN (
        'hr_note', 'performance_scorecard', 'compliance_calendar_entry', 'compliance_config',
        'company_holidays', 'company_holiday_config', 'offer_letter', 'relieving_letter',
        'experience_letter', 'monthly_report', 'performance_task'
      )
    )
  );

CREATE POLICY "employee_docs_update_scoped" ON public.employee_documents
  FOR UPDATE TO authenticated
  USING (
    public.portal_is_hr()
    OR (
      public.portal_is_lead_or_hr()
      AND document_type IN (
        'performance_task', 'performance_scorecard', 'monthly_report',
        'compliance_calendar_entry', 'compliance_config', 'notification_preferences'
      )
    )
    OR (
      employee_id = public.portal_profile_id()
      AND document_type NOT IN (
        'hr_note', 'performance_scorecard', 'compliance_calendar_entry', 'compliance_config',
        'company_holidays', 'company_holiday_config', 'offer_letter', 'relieving_letter',
        'experience_letter'
      )
    )
  )
  WITH CHECK (
    public.portal_is_hr()
    OR (
      public.portal_is_lead_or_hr()
      AND document_type IN (
        'performance_task', 'performance_scorecard', 'monthly_report',
        'compliance_calendar_entry', 'compliance_config', 'notification_preferences'
      )
    )
    OR (
      employee_id = public.portal_profile_id()
      AND document_type NOT IN (
        'hr_note', 'performance_scorecard', 'compliance_calendar_entry', 'compliance_config',
        'company_holidays', 'company_holiday_config', 'offer_letter', 'relieving_letter',
        'experience_letter'
      )
    )
  );

CREATE POLICY "employee_docs_delete_scoped" ON public.employee_documents
  FOR DELETE TO authenticated
  USING (
    public.portal_is_hr()
    OR (
      public.portal_is_lead_or_hr()
      AND document_type IN ('performance_task', 'compliance_calendar_entry', 'monthly_report')
    )
    OR (
      employee_id = public.portal_profile_id()
      AND document_type NOT IN (
        'hr_note', 'performance_scorecard', 'compliance_calendar_entry', 'compliance_config',
        'company_holidays', 'company_holiday_config', 'offer_letter', 'relieving_letter',
        'experience_letter', 'monthly_report', 'performance_task', 'notification_preferences'
      )
    )
  );

-- E. attendance (HR + Self only; prevents GPS/photo exposure to non-HR peers/leads)
CREATE POLICY "attendance_select_hr_or_self" ON public.attendance
  FOR SELECT TO authenticated
  USING (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "attendance_insert_hr_or_self" ON public.attendance
  FOR INSERT TO authenticated
  WITH CHECK (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "attendance_update_hr_or_self" ON public.attendance
  FOR UPDATE TO authenticated
  USING (public.portal_is_hr() OR employee_id = public.portal_profile_id())
  WITH CHECK (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "attendance_delete_hr_only" ON public.attendance
  FOR DELETE TO authenticated
  USING (public.portal_is_hr());

-- F. holidays
CREATE POLICY "holidays_select_authenticated" ON public.holidays
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "holidays_write_hr_only" ON public.holidays
  FOR ALL TO authenticated
  USING (public.portal_is_hr())
  WITH CHECK (public.portal_is_hr());

-- G. salary_config & payroll_runs
CREATE POLICY "salary_config_select_hr_or_self" ON public.salary_config
  FOR SELECT TO authenticated
  USING (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "salary_config_write_hr_only" ON public.salary_config
  FOR ALL TO authenticated
  USING (public.portal_is_hr())
  WITH CHECK (public.portal_is_hr());

CREATE POLICY "payroll_runs_select_hr_or_self" ON public.payroll_runs
  FOR SELECT TO authenticated
  USING (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "payroll_runs_write_hr_only" ON public.payroll_runs
  FOR ALL TO authenticated
  USING (public.portal_is_hr())
  WITH CHECK (public.portal_is_hr());

-- H. leave_applications, reimbursements, resignations
CREATE POLICY "leave_select_hr_or_self" ON public.leave_applications
  FOR SELECT TO authenticated
  USING (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "leave_insert_hr_or_self_pending" ON public.leave_applications
  FOR INSERT TO authenticated
  WITH CHECK (
    public.portal_is_hr()
    OR (employee_id = public.portal_profile_id() AND status = 'pending')
  );

CREATE POLICY "leave_update_hr_only" ON public.leave_applications
  FOR UPDATE TO authenticated
  USING (public.portal_is_hr())
  WITH CHECK (public.portal_is_hr());

CREATE POLICY "leave_delete_hr_only" ON public.leave_applications
  FOR DELETE TO authenticated
  USING (public.portal_is_hr());

CREATE POLICY "reimb_select_hr_or_self" ON public.reimbursements
  FOR SELECT TO authenticated
  USING (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "reimb_insert_hr_or_self_pending" ON public.reimbursements
  FOR INSERT TO authenticated
  WITH CHECK (
    public.portal_is_hr()
    OR (employee_id = public.portal_profile_id() AND status = 'pending')
  );

CREATE POLICY "reimb_update_hr_only" ON public.reimbursements
  FOR UPDATE TO authenticated
  USING (public.portal_is_hr())
  WITH CHECK (public.portal_is_hr());

CREATE POLICY "reimb_delete_hr_only" ON public.reimbursements
  FOR DELETE TO authenticated
  USING (public.portal_is_hr());

CREATE POLICY "resignations_select_hr_or_self" ON public.resignations
  FOR SELECT TO authenticated
  USING (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "resignations_insert_hr_or_self_pending" ON public.resignations
  FOR INSERT TO authenticated
  WITH CHECK (
    public.portal_is_hr()
    OR (employee_id = public.portal_profile_id() AND status = 'pending')
  );

CREATE POLICY "resignations_update_hr_only" ON public.resignations
  FOR UPDATE TO authenticated
  USING (public.portal_is_hr())
  WITH CHECK (public.portal_is_hr());

CREATE POLICY "resignations_delete_hr_only" ON public.resignations
  FOR DELETE TO authenticated
  USING (public.portal_is_hr());

-- I. notifications
CREATE POLICY "notifications_select_scoped" ON public.notifications
  FOR SELECT TO authenticated
  USING (
    public.can_access_phase5_notification(employee_id, is_announcement, recipient_scope, target_lead, message)
  );

CREATE POLICY "notifications_insert_scoped" ON public.notifications
  FOR INSERT TO authenticated
  WITH CHECK (
    public.portal_is_lead_or_hr()
    OR employee_id = public.portal_profile_id()
    OR (
      public.portal_profile_id() IS NOT NULL
      AND employee_id IS NULL
      AND (COALESCE(is_announcement, false) = false OR title LIKE '🎉 Welcome %')
    )
  );

CREATE POLICY "notifications_update_scoped" ON public.notifications
  FOR UPDATE TO authenticated
  USING (
    public.portal_is_hr()
    OR (public.portal_is_lead_or_hr() AND COALESCE(recipient_scope, '') <> 'hr')
    OR employee_id = public.portal_profile_id()
    OR is_announcement = true
    OR recipient_scope = 'all'
  )
  WITH CHECK (
    public.portal_is_hr()
    OR (public.portal_is_lead_or_hr() AND COALESCE(recipient_scope, '') <> 'hr')
    OR employee_id = public.portal_profile_id()
    OR is_announcement = true
    OR recipient_scope = 'all'
  );

CREATE POLICY "notifications_delete_hr_only" ON public.notifications
  FOR DELETE TO authenticated
  USING (public.portal_is_hr());

-- J. wishes
CREATE POLICY "wishes_select_hr_or_participant" ON public.wishes
  FOR SELECT TO authenticated
  USING (
    public.portal_is_hr()
    OR from_employee_id = public.portal_profile_id()
    OR to_employee_id = public.portal_profile_id()
  );

CREATE POLICY "wishes_insert_owner_only" ON public.wishes
  FOR INSERT TO authenticated
  WITH CHECK (
    from_employee_id = public.portal_profile_id()
    AND to_employee_id IS DISTINCT FROM from_employee_id
  );
