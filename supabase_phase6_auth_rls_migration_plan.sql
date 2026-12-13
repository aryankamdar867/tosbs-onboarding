-- ============================================================================
-- PHASE 6B: Zero-Downtime Supabase Auth + Strict RLS Lockdown Migration Plan
-- ============================================================================
-- IMPORTANT: DO NOT RUN THIS SCRIPT UNTIL:
--   1. Every HR Admin, Lead (Amar, Ruchi, Riya, HR), and Employee has a real
--      Supabase Auth account (auth.users) linked via profiles.auth_user_id.
--   2. src/App.jsx login handlers are switched from client-side string/PIN
--      checks to supabase.auth.signInWithPassword({ email, password }) or
--      verified Edge Function OTP/token exchange.
--
-- Running strict RLS before step 1 & 2 will lock out current anon-session users.
-- ============================================================================

-- Helper predicate for strict RLS policies
CREATE OR REPLACE FUNCTION public.current_portal_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    (SELECT p.role FROM public.profiles p WHERE p.auth_user_id = auth.uid() LIMIT 1),
    'anonymous'
  );
$$;

CREATE OR REPLACE FUNCTION public.current_portal_profile_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p.id FROM public.profiles p WHERE p.auth_user_id = auth.uid() LIMIT 1;
$$;

-- Enable RLS across all sensitive tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.digilocker_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.salary_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reimbursements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resignations ENABLE ROW LEVEL SECURITY;

-- Example strict policies (apply per table after Auth cutover):
-- DROP existing permissive anon policies before enabling these:
--
-- 1. profiles: own row read/limited update; HR/Leads read firm directory; only HR writes status/role
-- CREATE POLICY "profiles_read_scoped" ON public.profiles FOR SELECT TO authenticated
--   USING (
--     auth_user_id = auth.uid()
--     OR public.current_portal_role() IN ('hr', 'admin', 'lead_amar', 'lead_ruchi', 'lead_riya', 'lead_hr')
--   );
--
-- 2. salary_config & payroll_runs: strictly own payslips or HR Admin
-- CREATE POLICY "payroll_runs_read_scoped" ON public.payroll_runs FOR SELECT TO authenticated
--   USING (employee_id = public.current_portal_profile_id() OR public.current_portal_role() IN ('hr', 'admin'));
-- CREATE POLICY "salary_config_hr_only" ON public.salary_config FOR ALL TO authenticated
--   USING (public.current_portal_role() IN ('hr', 'admin'))
--   WITH CHECK (public.current_portal_role() IN ('hr', 'admin'));
--
-- 3. notifications: strictly own notifications or announcements; leads scoped
-- CREATE POLICY "notifications_read_scoped" ON public.notifications FOR SELECT TO authenticated
--   USING (public.can_access_phase5_notification(employee_id, is_announcement, recipient_scope, target_lead, message));
--
-- 4. employee_documents: own finalized monthly reports, own tasks, own docs, or authorized Lead/HR
-- CREATE POLICY "employee_docs_read_scoped" ON public.employee_documents FOR SELECT TO authenticated
--   USING (
--     (employee_id = public.current_portal_profile_id() AND public.can_access_monthly_report(document_type, employee_id, file_url))
--     OR public.current_portal_role() IN ('hr', 'admin', 'lead_amar', 'lead_ruchi', 'lead_riya', 'lead_hr')
--   );
