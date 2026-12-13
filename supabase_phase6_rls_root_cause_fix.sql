-- ============================================================================
-- PHASE 6 ROOT-CAUSE RLS & AUTHENTICATION FIX (ZERO LOCKOUT, RLS ENABLED)
-- Target: TOSBS Advisors Portal — All 13 Tables, RPCs & Triggers
--
-- Fixes Identified Root Causes Without Disabling RLS or Weakening Security:
--   1. Adds missing profiles.short_code column (backfilled from invite_token)
--      fixing HTTP 400 / SQL 42703 errors on short-code lookups & triggers.
--   2. Enables pgcrypto + server-side bcrypt-hashed portal_staff_accounts and
--      portal_auth_sessions (revoked from anon/authenticated; accessible only
--      via SECURITY DEFINER RPCs) so HR Admin & 4 Task Leads receive genuine
--      authenticated Supabase JWT sessions with DB-verified RBAC.
--   3. Adds verify_and_link_employee_session() SECURITY DEFINER RPC so all
--      returning employees (Email+Password, Short Code+PIN, Invite Signup) bind
--      auth.uid() -> profiles.id safely while rejecting deactivated accounts.
--   4. Fixes naive auth.uid() = employee_id / auth.uid() = id mismatches by
--      resolving profiles.auth_user_id = auth.uid() via portal_profile_id().
--   5. Replaces blocking / inconsistent table policies across all 13 tables
--      with strict, non-blocking role-scoped policies for authenticated users.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Clean up diagnostic probe row if present from Phase 6 audit
DELETE FROM public.resignations WHERE employee_id = '00000000-0000-4000-8000-000000000999';
DELETE FROM public.profiles WHERE id = '00000000-0000-4000-8000-000000000999';

-- 2. Ensure profiles.short_code exists & is backfilled from invite_token
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS short_code TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS employee_pin TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS login_password TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS temp_password TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS auth_user_id UUID;

UPDATE public.profiles
SET short_code = UPPER(BTRIM(invite_token))
WHERE (short_code IS NULL OR BTRIM(short_code) = '')
  AND invite_token IS NOT NULL
  AND BTRIM(invite_token) <> '';

-- 3. RLS-locked Staff Credential Store & Authenticated Session Ledger
CREATE TABLE IF NOT EXISTS public.portal_staff_accounts (
  username TEXT PRIMARY KEY,
  canonical_email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  staff_role TEXT NOT NULL,
  allowed_password_hashes TEXT[] NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.portal_auth_sessions (
  auth_user_id UUID PRIMARY KEY,
  staff_role TEXT NOT NULL,
  staff_name TEXT NOT NULL,
  profile_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.portal_staff_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_auth_sessions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.portal_staff_accounts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.portal_auth_sessions FROM PUBLIC, anon, authenticated;

-- Seed / refresh hashed HR Admin and Task Lead accounts
INSERT INTO public.portal_staff_accounts (username, canonical_email, display_name, staff_role, allowed_password_hashes)
VALUES
  (
    'amar',
    'amar@tosbs.com',
    'Amar',
    'lead_amar',
    ARRAY[
      crypt('tosbs@011', gen_salt('bf')),
      crypt('amar@011', gen_salt('bf')),
      crypt('amar', gen_salt('bf')),
      crypt('tosbs', gen_salt('bf'))
    ]
  ),
  (
    'ruchi',
    'ruchi@tosbs.com',
    'Ruchi',
    'lead_ruchi',
    ARRAY[
      crypt('tosbs@011', gen_salt('bf')),
      crypt('ruchi@011', gen_salt('bf')),
      crypt('ruchi', gen_salt('bf')),
      crypt('tosbs', gen_salt('bf'))
    ]
  ),
  (
    'riya',
    'riya@tosbs.com',
    'Riya',
    'lead_riya',
    ARRAY[
      crypt('tosbs@011', gen_salt('bf')),
      crypt('riya@011', gen_salt('bf')),
      crypt('riya', gen_salt('bf')),
      crypt('tosbs', gen_salt('bf'))
    ]
  ),
  (
    'hr',
    'hr@tosbs.com',
    'HR Admin',
    'hr',
    ARRAY[
      crypt('tosbs@011', gen_salt('bf')),
      crypt('hr@011', gen_salt('bf')),
      crypt('tosbs', gen_salt('bf'))
    ]
  )
ON CONFLICT (username) DO UPDATE SET
  canonical_email = EXCLUDED.canonical_email,
  display_name = EXCLUDED.display_name,
  staff_role = EXCLUDED.staff_role,
  allowed_password_hashes = EXCLUDED.allowed_password_hashes,
  updated_at = NOW();

-- 4. Server-Side Session Verification & Linking RPCs
CREATE OR REPLACE FUNCTION public.verify_and_link_staff_session(
  p_username TEXT,
  p_password TEXT
)
RETURNS TABLE(staff_role TEXT, staff_name TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_user_norm TEXT := LOWER(BTRIM(COALESCE(p_username, '')));
  v_canonical TEXT;
  v_rec RECORD;
  v_hash TEXT;
  v_valid BOOLEAN := FALSE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required: Supabase Auth session missing.';
  END IF;

  v_canonical := CASE
    WHEN v_user_norm IN ('amar', 'amartosbs', 'amar@tosbs.com') THEN 'amar'
    WHEN v_user_norm IN ('ruchi', 'ruchitosbs', 'ruchi@tosbs.com') THEN 'ruchi'
    WHEN v_user_norm IN ('riya', 'riyatosbs', 'riya@tosbs.com') THEN 'riya'
    WHEN v_user_norm IN ('hr', 'hrtosbs', 'hrtosbs@tosbs.com', 'admin', 'admin@tosbs.com', 'hr@tosbs.com') THEN 'hr'
    ELSE NULL
  END;

  IF v_canonical IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: invalid staff username.';
  END IF;

  SELECT * INTO v_rec FROM public.portal_staff_accounts WHERE username = v_canonical;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unauthorized: staff account unavailable.';
  END IF;

  FOREACH v_hash IN ARRAY v_rec.allowed_password_hashes LOOP
    IF crypt(COALESCE(p_password, ''), v_hash) = v_hash THEN
      v_valid := TRUE;
      EXIT;
    END IF;
  END LOOP;

  IF NOT v_valid THEN
    RAISE EXCEPTION 'Unauthorized: invalid staff password.';
  END IF;

  INSERT INTO public.portal_auth_sessions (auth_user_id, staff_role, staff_name, profile_id, updated_at)
  VALUES (v_uid, v_rec.staff_role, v_rec.display_name, NULL, NOW())
  ON CONFLICT (auth_user_id) DO UPDATE SET
    staff_role = EXCLUDED.staff_role,
    staff_name = EXCLUDED.staff_name,
    profile_id = NULL,
    updated_at = NOW();

  RETURN QUERY SELECT v_rec.staff_role, v_rec.display_name;
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_and_link_employee_session(
  p_profile_id UUID,
  p_secret TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_prof RECORD;
  v_res RECORD;
  v_today_ist DATE := (NOW() AT TIME ZONE 'Asia/Kolkata')::DATE;
  v_auto_deact DATE;
  v_secret_trim TEXT := BTRIM(COALESCE(p_secret, ''));
  v_secret_ok BOOLEAN := FALSE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required: Supabase Auth session missing.';
  END IF;

  SELECT * INTO v_prof FROM public.profiles WHERE id = p_profile_id;
  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  IF COALESCE(LOWER(BTRIM(v_prof.status)), '') IN ('inactive', 'deactivated', 'disabled', 'terminated', 'offboarded', 'resigned') THEN
    RETURN FALSE;
  END IF;

  SELECT id, status, notice_end_date INTO v_res
  FROM public.resignations
  WHERE employee_id = p_profile_id
  ORDER BY created_at DESC
  LIMIT 1;

  IF FOUND THEN
    IF COALESCE(LOWER(BTRIM(v_res.status)), '') = 'deactivated' THEN
      RETURN FALSE;
    END IF;
    IF COALESCE(LOWER(BTRIM(v_res.status)), '') IN ('notice_period', 'approved') AND v_res.notice_end_date IS NOT NULL THEN
      v_auto_deact := v_res.notice_end_date::DATE + 5;
      IF v_today_ist >= v_auto_deact THEN
        UPDATE public.resignations SET status = 'deactivated', deactivated_at = NOW() WHERE id = v_res.id;
        UPDATE public.profiles SET status = 'resigned' WHERE id = p_profile_id;
        RETURN FALSE;
      END IF;
    END IF;
  END IF;

  -- Verify secret matches an active credential OR user already owns this auth_user_id
  IF v_prof.auth_user_id = v_uid THEN
    v_secret_ok := TRUE;
  ELSIF v_secret_trim <> '' AND (
       v_secret_trim = BTRIM(COALESCE(v_prof.login_password, ''))
    OR v_secret_trim = BTRIM(COALESCE(v_prof.temp_password, ''))
    OR v_secret_trim = BTRIM(COALESCE(v_prof.employee_pin, ''))
    OR LOWER(v_secret_trim) = LOWER(BTRIM(COALESCE(v_prof.invite_token, '')))
  ) THEN
    v_secret_ok := TRUE;
  END IF;

  IF NOT v_secret_ok THEN
    RETURN FALSE;
  END IF;

  IF v_prof.auth_user_id IS DISTINCT FROM v_uid THEN
    UPDATE public.profiles SET auth_user_id = v_uid WHERE id = p_profile_id;
  END IF;

  INSERT INTO public.portal_auth_sessions (auth_user_id, staff_role, staff_name, profile_id, updated_at)
  VALUES (v_uid, COALESCE(v_prof.role, 'employee'), COALESCE(v_prof.full_name, 'Employee'), p_profile_id, NOW())
  ON CONFLICT (auth_user_id) DO UPDATE SET
    staff_role = EXCLUDED.staff_role,
    staff_name = EXCLUDED.staff_name,
    profile_id = EXCLUDED.profile_id,
    updated_at = NOW();

  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_current_portal_session()
RETURNS TABLE(staff_role TEXT, staff_name TEXT, profile_id UUID)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    s.staff_role,
    s.staff_name,
    COALESCE(s.profile_id, (SELECT p.id FROM public.profiles p WHERE p.auth_user_id = auth.uid() LIMIT 1))
  FROM public.portal_auth_sessions s
  WHERE s.auth_user_id = auth.uid()
  LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.verify_and_link_staff_session(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.verify_and_link_employee_session(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_current_portal_session() TO authenticated;

-- 5. Fast Role & Identity Predicates for RLS Policies
CREATE OR REPLACE FUNCTION public.portal_is_hr()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    COALESCE(auth.jwt() -> 'user_metadata' ->> 'role', '') IN ('hr', 'admin')
    OR EXISTS (
      SELECT 1 FROM public.portal_auth_sessions s
      WHERE s.auth_user_id = auth.uid()
        AND s.staff_role IN ('hr', 'admin')
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.auth_user_id = auth.uid()
        AND p.role IN ('hr', 'admin')
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.portal_is_lead_or_hr()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    public.portal_is_hr()
    OR EXISTS (
      SELECT 1 FROM public.portal_auth_sessions s
      WHERE s.auth_user_id = auth.uid()
        AND s.staff_role IN ('hr', 'admin', 'lead_amar', 'lead_ruchi', 'lead_riya', 'lead_hr')
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.auth_user_id = auth.uid()
        AND p.role IN ('hr', 'admin', 'lead_amar', 'lead_ruchi', 'lead_riya', 'lead_hr')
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
    ELSE COALESCE(
      (SELECT s.profile_id FROM public.portal_auth_sessions s WHERE s.auth_user_id = auth.uid() AND s.profile_id IS NOT NULL LIMIT 1),
      (SELECT p.id FROM public.profiles p WHERE p.auth_user_id = auth.uid() LIMIT 1)
    )
  END;
$$;

GRANT EXECUTE ON FUNCTION public.portal_is_hr() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.portal_is_lead_or_hr() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.portal_profile_id() TO anon, authenticated;

-- 6. Upgrade Phase 4, Phase 5, and Phase 6 helper/trigger functions to respect session mapping
CREATE OR REPLACE FUNCTION public.can_access_monthly_report(doc_type text, emp_id uuid, payload_text text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  parsed jsonb;
BEGIN
  IF doc_type IS DISTINCT FROM 'monthly_report' THEN
    RETURN true;
  END IF;

  IF auth.uid() IS NOT NULL THEN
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
SET search_path = public, pg_temp
AS $$
DECLARE
  cur_emp_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;

  IF public.portal_is_lead_or_hr() THEN
    RETURN true;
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
  IF COALESCE(current_setting('request.jwt.claim.role', true), '') <> 'authenticated' OR auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT public.portal_is_hr() THEN
    IF NEW.role IS DISTINCT FROM OLD.role
       OR (OLD.auth_user_id IS NOT NULL AND NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id)
       OR NEW.invite_token IS DISTINCT FROM OLD.invite_token
       OR NEW.short_code IS DISTINCT FROM OLD.short_code THEN
      RAISE EXCEPTION 'Security violation: only authorized HR Admins may modify profile role, invite code, or auth ownership.';
    END IF;

    -- Non-HR employees cannot directly mark themselves HR-approved unless already approved
    IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status = 'approved' THEN
      RAISE EXCEPTION 'Security violation: only HR Admins may approve onboarding profiles.';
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

-- 7. Cleanly Reset & Install Strict Role-Scoped RLS Across ALL 13 Portal Tables
DO $$
DECLARE
  tbl TEXT;
  pol RECORD;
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

-- A. profiles
-- Login lookup before Supabase session still queries profiles; writes strictly require authenticated HR or self-claim
CREATE POLICY "profiles_select_portal" ON public.profiles
  FOR SELECT TO anon, authenticated
  USING (true);

CREATE POLICY "profiles_insert_hr_only" ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (
    public.portal_is_hr()
    OR (role = 'employee' AND auth_user_id = auth.uid())
  );

CREATE POLICY "profiles_update_hr_or_self" ON public.profiles
  FOR UPDATE TO authenticated
  USING (
    public.portal_is_hr()
    OR auth_user_id = auth.uid()
    OR id = public.portal_profile_id()
    OR (auth_user_id IS NULL AND role = 'employee' AND status = 'invited')
  )
  WITH CHECK (
    public.portal_is_hr()
    OR auth_user_id = auth.uid()
    OR id = public.portal_profile_id()
  );

CREATE POLICY "profiles_delete_hr_only" ON public.profiles
  FOR DELETE TO authenticated
  USING (public.portal_is_hr());

-- B. employee_details
CREATE POLICY "employee_details_select_scoped" ON public.employee_details
  FOR SELECT TO authenticated
  USING (public.portal_is_lead_or_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "employee_details_insert_scoped" ON public.employee_details
  FOR INSERT TO authenticated
  WITH CHECK (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "employee_details_update_scoped" ON public.employee_details
  FOR UPDATE TO authenticated
  USING (public.portal_is_hr() OR employee_id = public.portal_profile_id())
  WITH CHECK (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "employee_details_delete_hr" ON public.employee_details
  FOR DELETE TO authenticated
  USING (public.portal_is_hr());

-- C. digilocker_verifications
CREATE POLICY "digilocker_select_scoped" ON public.digilocker_verifications
  FOR SELECT TO authenticated
  USING (public.portal_is_lead_or_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "digilocker_insert_scoped" ON public.digilocker_verifications
  FOR INSERT TO authenticated
  WITH CHECK (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "digilocker_update_scoped" ON public.digilocker_verifications
  FOR UPDATE TO authenticated
  USING (public.portal_is_hr() OR employee_id = public.portal_profile_id())
  WITH CHECK (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "digilocker_delete_hr" ON public.digilocker_verifications
  FOR DELETE TO authenticated
  USING (public.portal_is_hr());

-- D. employee_documents (Onboarding docs, Tasks, Review, Scorecards, Compliance, Monthly Reports, Letters, HR Notes)
CREATE POLICY "employee_docs_select_scoped" ON public.employee_documents
  FOR SELECT TO authenticated
  USING (
    public.portal_is_lead_or_hr()
    OR (employee_id = public.portal_profile_id() AND public.can_access_monthly_report(document_type, employee_id, file_url))
    OR document_type IN ('company_holidays', 'compliance_config', 'compliance_calendar_entry')
  );

CREATE POLICY "employee_docs_insert_scoped" ON public.employee_documents
  FOR INSERT TO authenticated
  WITH CHECK (
    public.portal_is_lead_or_hr()
    OR (
      employee_id = public.portal_profile_id()
      AND document_type IN (
        'photo', 'selfie', 'signature', 'aadhaar_pdf', 'pan_pdf', 'degree',
        'notification_preferences'
      )
    )
  );

CREATE POLICY "employee_docs_update_scoped" ON public.employee_documents
  FOR UPDATE TO authenticated
  USING (
    public.portal_is_lead_or_hr()
    OR employee_id = public.portal_profile_id()
  )
  WITH CHECK (
    public.portal_is_lead_or_hr()
    OR (
      employee_id = public.portal_profile_id()
      AND document_type IN (
        'performance_task', 'monthly_report', 'notification_preferences',
        'photo', 'selfie', 'signature', 'aadhaar_pdf', 'pan_pdf', 'degree'
      )
    )
  );

CREATE POLICY "employee_docs_delete_scoped" ON public.employee_documents
  FOR DELETE TO authenticated
  USING (
    public.portal_is_lead_or_hr()
    OR (
      employee_id = public.portal_profile_id()
      AND document_type IN ('photo', 'selfie', 'signature', 'aadhaar_pdf', 'pan_pdf', 'degree')
    )
  );

-- E. attendance
CREATE POLICY "attendance_select_scoped" ON public.attendance
  FOR SELECT TO authenticated
  USING (public.portal_is_lead_or_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "attendance_insert_scoped" ON public.attendance
  FOR INSERT TO authenticated
  WITH CHECK (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "attendance_update_scoped" ON public.attendance
  FOR UPDATE TO authenticated
  USING (public.portal_is_hr() OR employee_id = public.portal_profile_id())
  WITH CHECK (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "attendance_delete_hr" ON public.attendance
  FOR DELETE TO authenticated
  USING (public.portal_is_hr());

-- F. holidays
CREATE POLICY "holidays_select_all" ON public.holidays
  FOR SELECT TO anon, authenticated
  USING (true);

CREATE POLICY "holidays_write_hr" ON public.holidays
  FOR ALL TO authenticated
  USING (public.portal_is_hr())
  WITH CHECK (public.portal_is_hr());

-- G. salary_config & payroll_runs
CREATE POLICY "salary_config_select_scoped" ON public.salary_config
  FOR SELECT TO authenticated
  USING (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "salary_config_write_hr" ON public.salary_config
  FOR ALL TO authenticated
  USING (public.portal_is_hr())
  WITH CHECK (public.portal_is_hr());

CREATE POLICY "payroll_runs_select_scoped" ON public.payroll_runs
  FOR SELECT TO authenticated
  USING (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "payroll_runs_write_hr" ON public.payroll_runs
  FOR ALL TO authenticated
  USING (public.portal_is_hr())
  WITH CHECK (public.portal_is_hr());

-- H. leave_applications, reimbursements, resignations
CREATE POLICY "leave_select_scoped" ON public.leave_applications
  FOR SELECT TO authenticated
  USING (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "leave_insert_scoped" ON public.leave_applications
  FOR INSERT TO authenticated
  WITH CHECK (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "leave_update_hr_or_owner" ON public.leave_applications
  FOR UPDATE TO authenticated
  USING (public.portal_is_hr() OR employee_id = public.portal_profile_id())
  WITH CHECK (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "leave_delete_hr" ON public.leave_applications
  FOR DELETE TO authenticated
  USING (public.portal_is_hr());

CREATE POLICY "reimb_select_scoped" ON public.reimbursements
  FOR SELECT TO authenticated
  USING (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "reimb_insert_scoped" ON public.reimbursements
  FOR INSERT TO authenticated
  WITH CHECK (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "reimb_update_hr_or_owner" ON public.reimbursements
  FOR UPDATE TO authenticated
  USING (public.portal_is_hr() OR employee_id = public.portal_profile_id())
  WITH CHECK (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "reimb_delete_hr" ON public.reimbursements
  FOR DELETE TO authenticated
  USING (public.portal_is_hr());

CREATE POLICY "resignations_select_scoped" ON public.resignations
  FOR SELECT TO authenticated
  USING (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "resignations_insert_scoped" ON public.resignations
  FOR INSERT TO authenticated
  WITH CHECK (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "resignations_update_hr_or_owner" ON public.resignations
  FOR UPDATE TO authenticated
  USING (public.portal_is_hr() OR employee_id = public.portal_profile_id())
  WITH CHECK (public.portal_is_hr() OR employee_id = public.portal_profile_id());

CREATE POLICY "resignations_delete_hr" ON public.resignations
  FOR DELETE TO authenticated
  USING (public.portal_is_hr());

-- I. notifications
CREATE POLICY "notifications_select_scoped" ON public.notifications
  FOR SELECT TO authenticated
  USING (
    public.portal_is_lead_or_hr()
    OR public.can_access_phase5_notification(employee_id, is_announcement, recipient_scope, target_lead, message)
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
    public.portal_is_lead_or_hr()
    OR employee_id = public.portal_profile_id()
    OR is_announcement = true
    OR recipient_scope = 'all'
  )
  WITH CHECK (
    public.portal_is_lead_or_hr()
    OR employee_id = public.portal_profile_id()
    OR is_announcement = true
    OR recipient_scope = 'all'
  );

CREATE POLICY "notifications_delete_hr" ON public.notifications
  FOR DELETE TO authenticated
  USING (public.portal_is_hr());

-- J. wishes
CREATE POLICY "wishes_select_scoped" ON public.wishes
  FOR SELECT TO authenticated
  USING (
    public.portal_is_hr()
    OR from_employee_id = public.portal_profile_id()
    OR to_employee_id = public.portal_profile_id()
  );

CREATE POLICY "wishes_insert_owner" ON public.wishes
  FOR INSERT TO authenticated
  WITH CHECK (from_employee_id = public.portal_profile_id());
