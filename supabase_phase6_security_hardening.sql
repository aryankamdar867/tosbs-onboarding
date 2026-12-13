-- ============================================================================
-- PHASE 6: Security Hardening, Trigger Protection & Function Search Path Fix
-- Target: TOSBS Advisors Portal Database
--
-- SAFETY GUARANTEES:
-- 1. 100% Non-Destructive & Idempotent (safe to re-run repeatedly).
-- 2. ZERO Lockout: Does NOT break existing employee/lead/HR portal logins or
--    current anon-role queries prior to Supabase Auth migration.
-- 3. Fixes mutable search_path vulnerabilities on SECURITY DEFINER and
--    security-critical PL/pgSQL functions.
-- 4. Enforces self-approval prevention at the database trigger layer.
-- ============================================================================

-- 1. Pin deterministic search_path on all security-critical & SECURITY DEFINER functions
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
        'mark_notification_read_safe',
        'run_phase5_scheduled_reminders',
        'can_access_monthly_report',
        'can_access_phase5_notification',
        'enforce_notification_phase5_integrity',
        'enforce_monthly_report_integrity'
      ])
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = public, pg_temp', func_sig);
  END LOOP;
END;
$$;

-- 2. Harden Phase 3 Review Integrity Trigger (adds self-approval guard & pinned search_path)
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

  -- Prevent self-approval of tasks when employee_name and approved_by/reviewed_by refer to the same person
  emp_name_norm := LOWER(BTRIM(COALESCE(new_json->>'employee_name', '')));
  approved_by_norm := LOWER(BTRIM(COALESCE(new_json->'review'->>'approved_by', '')));

  IF emp_name_norm <> '' AND approved_by_norm <> '' AND approved_by_norm = emp_name_norm THEN
    RAISE EXCEPTION 'Security violation: self-approval is not permitted (reviewer matches assigned employee).';
  END IF;

  IF jsonb_typeof(new_hist) = 'array' AND jsonb_array_length(new_hist) > 0 THEN
    last_entry := new_hist->(jsonb_array_length(new_hist) - 1);
    IF COALESCE(last_entry->>'decision', '') IN ('approved', 'rework_required')
       AND emp_name_norm <> ''
       AND LOWER(BTRIM(COALESCE(last_entry->>'reviewed_by', ''))) = emp_name_norm THEN
      RAISE EXCEPTION 'Security violation: employee cannot review or approve their own submission.';
    END IF;
  END IF;

  -- Enforce that transitioning a newly reviewed task to completed requires lead review approval
  IF (new_json->>'status') = 'completed'
     AND COALESCE(old_json->>'status', '') <> 'completed' THEN
    IF COALESCE(new_json->'review'->>'review_status', '') <> 'approved'
       AND (new_json->'scorecard') IS NULL THEN
      RAISE EXCEPTION 'Review approval required: task cannot move to completed without Lead Review approval.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_performance_task_review_integrity ON public.employee_documents;
CREATE TRIGGER trg_enforce_performance_task_review_integrity
BEFORE UPDATE ON public.employee_documents
FOR EACH ROW
EXECUTE FUNCTION public.enforce_performance_task_review_integrity();

-- 3. Prevent authenticated non-HR sessions from escalating role/status on public.profiles
--    (Zero impact on existing anon/HR flows until Supabase Auth JWT sessions are enabled)
CREATE OR REPLACE FUNCTION public.prevent_non_hr_profile_privilege_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  jwt_role text;
  caller_is_hr boolean := false;
BEGIN
  jwt_role := COALESCE(current_setting('request.jwt.claim.role', true), '');
  IF jwt_role <> 'authenticated' OR auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.auth_user_id = auth.uid()
      AND p.role IN ('hr', 'admin')
  ) INTO caller_is_hr;

  IF NOT caller_is_hr THEN
    IF NEW.role IS DISTINCT FROM OLD.role
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id
       OR NEW.invite_token IS DISTINCT FROM OLD.invite_token THEN
      RAISE EXCEPTION 'Security violation: only authorized HR Admins may modify profile role, status, invite token, or auth linkage.';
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
