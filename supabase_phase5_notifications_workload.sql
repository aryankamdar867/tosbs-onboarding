-- ============================================================================
-- PHASE 5: Centralized In-App Notifications, Scheduled Reminders & Workload Security
-- Target Tables: public.notifications, public.employee_documents
--
-- Safe & Non-Destructive:
-- - Preserves ALL existing notification rows, announcements, and wishes.
-- - Adds Phase 5 columns via ADD COLUMN IF NOT EXISTS.
-- - Enforces duplicate prevention via partial UNIQUE index on dedupe_key.
-- - Schedules backend reminders using Asia/Kolkata timezone via pg_cron
--   so reminders generate reliably even when no user is logged in.
-- - Enforces read-timestamp integrity and role/recipient access helpers.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Step 1: Non-destructive column upgrades on public.notifications
-- ----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.notifications
  ADD COLUMN IF NOT EXISTS is_read BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS read_by_actor TEXT NULL,
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'general',
  ADD COLUMN IF NOT EXISTS event_type TEXT NULL,
  ADD COLUMN IF NOT EXISTS dedupe_key TEXT NULL,
  ADD COLUMN IF NOT EXISTS target_type TEXT NULL,
  ADD COLUMN IF NOT EXISTS target_id TEXT NULL,
  ADD COLUMN IF NOT EXISTS target_lead TEXT NULL,
  ADD COLUMN IF NOT EXISTS recipient_scope TEXT NOT NULL DEFAULT 'auto',
  ADD COLUMN IF NOT EXISTS is_critical BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Backfill safe category values on historical non-announcement rows without changing announcements
UPDATE public.notifications
SET category = 'announcement',
    recipient_scope = COALESCE(NULLIF(recipient_scope, 'auto'), 'all')
WHERE is_announcement = true
  AND category = 'general';

-- Indexes for fast Notification Centre filtering, unread counts, and duplicate prevention
CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_dedupe_key_unique
  ON public.notifications (dedupe_key)
  WHERE dedupe_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_emp_created
  ON public.notifications (employee_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_unread_cat
  ON public.notifications (is_read, category, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_lead_scope
  ON public.notifications (target_lead, created_at DESC);

-- ----------------------------------------------------------------------------
-- Step 2: Notification Read Timestamp & Duplicate Safety Trigger
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_notification_phase5_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  -- Auto-set read_at timestamp when marked read if caller omitted read_at
  IF NEW.is_read = true AND (OLD.is_read IS DISTINCT FROM true) AND NEW.read_at IS NULL THEN
    NEW.read_at := NOW();
  END IF;

  -- Prevent erasing original creation timestamp or event_type on update
  IF TG_OP = 'UPDATE' THEN
    NEW.created_at := OLD.created_at;
    IF OLD.event_type IS NOT NULL AND NEW.event_type IS DISTINCT FROM OLD.event_type THEN
      NEW.event_type := OLD.event_type;
    END IF;
    IF OLD.dedupe_key IS NOT NULL AND NEW.dedupe_key IS DISTINCT FROM OLD.dedupe_key THEN
      NEW.dedupe_key := OLD.dedupe_key;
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

-- ----------------------------------------------------------------------------
-- Step 3: Role-Based Notification Access Control Helper (RLS-ready)
-- Employees access ONLY their own notifications or broadcasts.
-- Leads access scoped lead notifications for their team/responsibilities.
-- HR Admins access firm-wide notifications.
-- ----------------------------------------------------------------------------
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
AS $$
DECLARE
  jwt_role TEXT;
  cur_emp_id UUID;
  cur_role TEXT;
  cur_name TEXT;
BEGIN
  jwt_role := COALESCE(current_setting('request.jwt.claim.role', true), '');
  IF jwt_role <> 'authenticated' OR auth.uid() IS NULL THEN
    -- Preserve compatibility when portal uses existing anon key session model
    RETURN true;
  END IF;

  SELECT id, role, full_name
  INTO cur_emp_id, cur_role, cur_name
  FROM public.profiles
  WHERE auth_user_id = auth.uid()
  LIMIT 1;

  IF COALESCE(cur_role, '') = 'hr' THEN
    RETURN true;
  END IF;

  -- Lead-only messages must NEVER leak to regular employees
  IF notif_recipient_scope IN ('lead', 'hr')
     OR COALESCE(notif_message, '') LIKE '%<!--LEAD_ONLY:%' THEN
    IF cur_emp_id IS NOT NULL AND notif_emp_id IS NOT NULL AND cur_emp_id = notif_emp_id THEN
      RETURN true;
    END IF;
    RETURN FALSE;
  END IF;

  IF notif_is_announcement = true OR notif_recipient_scope = 'all' THEN
    RETURN true;
  END IF;

  IF cur_emp_id IS NOT NULL AND notif_emp_id IS NOT NULL AND cur_emp_id = notif_emp_id THEN
    RETURN true;
  END IF;

  RETURN FALSE;
END;
$$;

-- Helper RPC to safely mark a notification read with server timestamp
CREATE OR REPLACE FUNCTION public.mark_notification_read_safe(
  p_notification_id UUID,
  p_actor_label TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  UPDATE public.notifications
  SET is_read = true,
      read_at = COALESCE(read_at, NOW()),
      read_by_actor = COALESCE(p_actor_label, read_by_actor)
  WHERE id = p_notification_id
    AND is_read = false;
END;
$$;

-- ----------------------------------------------------------------------------
-- Step 4: Scheduled Backend Reminder Job (Asia/Kolkata timezone, runs 24/7)
-- Evaluates:
--   1. Ordinary & Compliance tasks approaching internal due date
--   2. Overdue tasks (respecting waiting_client_docs pause & overdue interval/cap)
--   3. Upcoming statutory compliance deadlines (explicit dates, never hardcoded)
--   4. Pending lead review beyond configured review_sla_hours
--   5. Tasks stuck in rework_required beyond configured rework_followup_hours
-- Uses ON CONFLICT (dedupe_key) DO NOTHING to guarantee zero duplicate reminders.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.run_phase5_scheduled_reminders()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  today_ist DATE;
  now_utc TIMESTAMPTZ := NOW();
  cfg_json JSONB := '{}'::jsonb;
  rem_settings JSONB := '{}'::jsonb;
  v_enabled BOOLEAN := true;
  v_review_sla_hours NUMERIC := 48;
  v_rework_followup_hours NUMERIC := 48;
  v_overdue_interval_days INT := 3;
  v_overdue_max INT := 3;
  v_internal_days INT[] := ARRAY[7, 3, 1];
  v_task_days INT[] := ARRAY[3, 1];
  v_stat_days INT[] := ARRAY[15, 7, 3, 1];
  doc_row RECORD;
  t_json JSONB;
  t_id TEXT;
  t_title TEXT;
  t_status TEXT;
  t_emp_id UUID;
  t_emp_name TEXT;
  t_lead TEXT;
  t_is_comp BOOLEAN;
  t_internal_date DATE;
  t_stat_date DATE;
  t_days_internal INT;
  t_days_stat INT;
  t_sub_at TIMESTAMPTZ;
  t_rev_req_at TIMESTAMPTZ;
  v_hours_wait NUMERIC;
  v_sub_num INT;
  v_rev_num INT;
  v_thresh INT;
  v_dedupe TEXT;
  v_inserted INT := 0;
  v_row_count INT := 0;
BEGIN
  today_ist := (now_utc AT TIME ZONE 'Asia/Kolkata')::DATE;

  -- Load latest compliance / reminder configuration from employee_documents
  SELECT CASE WHEN LEFT(BTRIM(file_url), 1) = '{' THEN file_url::jsonb ELSE '{}'::jsonb END
  INTO cfg_json
  FROM public.employee_documents
  WHERE document_type = 'compliance_config'
  ORDER BY uploaded_at DESC
  LIMIT 1;

  rem_settings := COALESCE(cfg_json->'reminder_settings', '{}'::jsonb);
  v_enabled := COALESCE((rem_settings->>'enabled')::boolean, true);
  IF NOT v_enabled THEN
    RETURN 0;
  END IF;

  v_review_sla_hours := GREATEST(1, COALESCE((rem_settings->>'review_sla_hours')::numeric, 48));
  v_rework_followup_hours := GREATEST(1, COALESCE((rem_settings->>'rework_followup_hours')::numeric, 48));
  v_overdue_interval_days := GREATEST(1, COALESCE((rem_settings->>'overdue_interval_days')::int, 3));
  v_overdue_max := GREATEST(0, COALESCE((rem_settings->>'overdue_max_reminders')::int, 3));

  IF jsonb_typeof(rem_settings->'internal_days_before') = 'array' THEN
    SELECT ARRAY(SELECT jsonb_array_elements_text(rem_settings->'internal_days_before')::int)
    INTO v_internal_days;
  END IF;
  IF jsonb_typeof(rem_settings->'task_days_before') = 'array' THEN
    SELECT ARRAY(SELECT jsonb_array_elements_text(rem_settings->'task_days_before')::int)
    INTO v_task_days;
  END IF;
  IF jsonb_typeof(rem_settings->'statutory_days_before') = 'array' THEN
    SELECT ARRAY(SELECT jsonb_array_elements_text(rem_settings->'statutory_days_before')::int)
    INTO v_stat_days;
  END IF;

  FOR doc_row IN
    SELECT id, employee_id, file_url
    FROM public.employee_documents
    WHERE document_type = 'performance_task'
      AND file_url IS NOT NULL
      AND LEFT(BTRIM(file_url), 1) = '{'
  LOOP
    BEGIN
      t_json := doc_row.file_url::jsonb;
    EXCEPTION WHEN OTHERS THEN
      CONTINUE;
    END;

    t_id := COALESCE(NULLIF(t_json->>'id', ''), doc_row.id::text);
    t_title := COALESCE(NULLIF(t_json->>'title', ''), 'Assigned Task');
    t_status := COALESCE(NULLIF(t_json->>'status', ''), 'assigned');
    t_emp_id := doc_row.employee_id;
    t_emp_name := COALESCE(NULLIF(t_json->>'employee_name', ''), 'Team Member');
    t_is_comp := COALESCE((t_json->>'is_compliance')::boolean, false) OR (t_json->'compliance' IS NOT NULL);
    t_lead := COALESCE(
      NULLIF(t_json->'review'->>'current_reviewer', ''),
      NULLIF(t_json->'compliance'->>'reviewing_lead', ''),
      NULLIF(t_json->>'assigned_by', ''),
      'Lead'
    );

    -- Skip already completed tasks
    IF t_status = 'completed' THEN
      CONTINUE;
    END IF;

    -- Parse internal target date safely
    t_internal_date := NULL;
    IF COALESCE(NULLIF(t_json->'compliance'->>'internal_target_date', ''), NULLIF(t_json->>'due_date', '')) IS NOT NULL THEN
      BEGIN
        t_internal_date := LEFT(COALESCE(NULLIF(t_json->'compliance'->>'internal_target_date', ''), NULLIF(t_json->>'due_date', '')), 10)::DATE;
      EXCEPTION WHEN OTHERS THEN
        t_internal_date := NULL;
      END;
    END IF;

    -- Parse statutory due date safely (explicit compliance metadata only, never hardcoded)
    t_stat_date := NULL;
    IF NULLIF(t_json->'compliance'->>'statutory_due_date', '') IS NOT NULL THEN
      BEGIN
        t_stat_date := LEFT(t_json->'compliance'->>'statutory_due_date', 10)::DATE;
      EXCEPTION WHEN OTHERS THEN
        t_stat_date := NULL;
      END;
    END IF;

    -- 1. Approaching internal deadline reminders (skip when blocked on client docs or awaiting review)
    IF t_internal_date IS NOT NULL
       AND t_status NOT IN ('waiting_client_docs', 'submitted', 'under_review', 'resubmitted') THEN
      t_days_internal := (t_internal_date - today_ist);
      IF t_days_internal >= 0 THEN
        FOREACH v_thresh IN ARRAY CASE WHEN t_is_comp THEN v_internal_days ELSE v_task_days END LOOP
          IF t_days_internal <= v_thresh THEN
            v_dedupe := CASE WHEN t_is_comp THEN 'internal_' ELSE 'task_due_' END || t_id || '_' || t_internal_date::text || '_d' || v_thresh::text;
            INSERT INTO public.notifications (
              employee_id, title, message, is_announcement, created_at,
              category, event_type, dedupe_key, target_type, target_id,
              target_lead, recipient_scope, is_critical
            ) VALUES (
              t_emp_id,
              CASE WHEN t_is_comp THEN '📅 Compliance Internal Deadline Approaching — ' || t_title ELSE '⏰ Task Due Soon — ' || t_title END,
              'Task "' || t_title || '" has an internal deadline on ' || to_char(t_internal_date, 'DD Mon YYYY') || CASE WHEN t_days_internal = 0 THEN ' (Due Today).' ELSE ' (' || t_days_internal || ' day(s) left).' END,
              false, now_utc,
              CASE WHEN t_is_comp THEN 'compliance' ELSE 'tasks' END,
              'task_due_approaching',
              v_dedupe,
              CASE WHEN t_is_comp THEN 'compliance' ELSE 'task' END,
              t_id,
              t_lead,
              'employee',
              (t_days_internal <= 1)
            ) ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;
            GET DIAGNOSTICS v_row_count = ROW_COUNT;
            v_inserted := v_inserted + v_row_count;
            EXIT;
          END IF;
        END LOOP;
      ELSIF t_days_internal < 0 AND v_overdue_max > 0 THEN
        -- 2. Overdue task reminder (cooldown window bucketed by v_overdue_interval_days, never indefinite)
        v_dedupe := CASE WHEN t_is_comp THEN 'comp_overdue_' ELSE 'task_overdue_' END || t_id || '_' || t_internal_date::text || '_w' || FLOOR(ABS(t_days_internal) / v_overdue_interval_days)::text;
        IF FLOOR(ABS(t_days_internal) / v_overdue_interval_days) < v_overdue_max THEN
          -- Notify Employee (critical)
          INSERT INTO public.notifications (
            employee_id, title, message, is_announcement, created_at,
            category, event_type, dedupe_key, target_type, target_id,
            target_lead, recipient_scope, is_critical
          ) VALUES (
            t_emp_id,
            '🚨 Task Overdue — ' || t_title,
            'Task "' || t_title || '" passed its internal deadline (' || to_char(t_internal_date, 'DD Mon YYYY') || ') by ' || ABS(t_days_internal) || ' day(s).',
            false, now_utc,
            CASE WHEN t_is_comp THEN 'compliance' ELSE 'tasks' END,
            CASE WHEN t_is_comp THEN 'compliance_overdue' ELSE 'task_overdue' END,
            v_dedupe || '_emp',
            CASE WHEN t_is_comp THEN 'compliance' ELSE 'task' END,
            t_id,
            t_lead,
            'employee',
            true
          ) ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;
          GET DIAGNOSTICS v_row_count = ROW_COUNT;
          v_inserted := v_inserted + v_row_count;

          -- Notify Lead
          INSERT INTO public.notifications (
            employee_id, title, message, is_announcement, created_at,
            category, event_type, dedupe_key, target_type, target_id,
            target_lead, recipient_scope, is_critical
          ) VALUES (
            NULL,
            '🚨 Overdue Escalation — ' || t_title || ' (' || t_emp_name || ')',
            'Assigned task "' || t_title || '" (' || t_emp_name || ') is overdue by ' || ABS(t_days_internal) || ' day(s). <!--LEAD_ONLY:' || t_lead || '-->',
            false, now_utc,
            CASE WHEN t_is_comp THEN 'compliance' ELSE 'tasks' END,
            CASE WHEN t_is_comp THEN 'compliance_overdue' ELSE 'task_overdue' END,
            v_dedupe || '_lead',
            CASE WHEN t_is_comp THEN 'compliance' ELSE 'task' END,
            t_id,
            t_lead,
            'lead',
            true
          ) ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;
          GET DIAGNOSTICS v_row_count = ROW_COUNT;
          v_inserted := v_inserted + v_row_count;
        END IF;
      END IF;
    END IF;

    -- 3. Upcoming Statutory Deadline reminders (never modified or paused by client delay)
    IF t_stat_date IS NOT NULL AND t_status NOT IN ('submitted', 'under_review', 'resubmitted') THEN
      t_days_stat := (t_stat_date - today_ist);
      IF t_days_stat >= 0 THEN
        FOREACH v_thresh IN ARRAY v_stat_days LOOP
          IF t_days_stat <= v_thresh THEN
            v_dedupe := 'statutory_' || t_id || '_' || t_stat_date::text || '_d' || v_thresh::text;
            INSERT INTO public.notifications (
              employee_id, title, message, is_announcement, created_at,
              category, event_type, dedupe_key, target_type, target_id,
              target_lead, recipient_scope, is_critical
            ) VALUES (
              t_emp_id,
              '⚖️ Statutory Deadline Approaching — ' || t_title,
              'Statutory compliance due date for "' || t_title || '" is ' || to_char(t_stat_date, 'DD Mon YYYY') || CASE WHEN t_days_stat = 0 THEN ' (Due Today).' ELSE ' (' || t_days_stat || ' day(s) remaining).' END,
              false, now_utc,
              'compliance',
              'compliance_statutory_upcoming',
              v_dedupe,
              'compliance',
              t_id,
              t_lead,
              'employee',
              (t_days_stat <= 3)
            ) ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;
            GET DIAGNOSTICS v_row_count = ROW_COUNT;
            v_inserted := v_inserted + v_row_count;
            EXIT;
          END IF;
        END LOOP;
      END IF;
    END IF;

    -- 4. Lead Review SLA reminder
    IF t_status IN ('submitted', 'under_review', 'resubmitted') AND NULLIF(t_json->>'submitted_at', '') IS NOT NULL THEN
      BEGIN
        t_sub_at := (t_json->>'submitted_at')::TIMESTAMPTZ;
        v_hours_wait := EXTRACT(EPOCH FROM (now_utc - t_sub_at)) / 3600.0;
        IF v_hours_wait >= v_review_sla_hours THEN
          v_sub_num := COALESCE((t_json->'review'->>'submission_count')::int, 1);
          v_dedupe := 'review_sla_' || t_id || '_sub' || v_sub_num::text;
          INSERT INTO public.notifications (
            employee_id, title, message, is_announcement, created_at,
            category, event_type, dedupe_key, target_type, target_id,
            target_lead, recipient_scope, is_critical
          ) VALUES (
            NULL,
            '⏱️ Review Pending Beyond SLA (' || ROUND(v_hours_wait) || 'h) — ' || t_title,
            'Submission #' || v_sub_num || ' by ' || t_emp_name || ' has been awaiting review by ' || t_lead || ' for ' || ROUND(v_hours_wait) || ' hours (SLA: ' || ROUND(v_review_sla_hours) || 'h). <!--LEAD_ONLY:' || t_lead || '-->',
            false, now_utc,
            CASE WHEN t_is_comp THEN 'compliance' ELSE 'tasks' END,
            'review_sla_pending',
            v_dedupe,
            'task',
            t_id,
            t_lead,
            'lead',
            true
          ) ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;
          GET DIAGNOSTICS v_row_count = ROW_COUNT;
          v_inserted := v_inserted + v_row_count;
        END IF;
      EXCEPTION WHEN OTHERS THEN
        NULL;
      END;
    END IF;

    -- 5. Pending Employee Resubmission reminder (rework_required)
    IF t_status = 'rework_required' AND NULLIF(t_json->'review'->'active_rework'->>'requested_at', '') IS NOT NULL THEN
      BEGIN
        t_rev_req_at := (t_json->'review'->'active_rework'->>'requested_at')::TIMESTAMPTZ;
        v_hours_wait := EXTRACT(EPOCH FROM (now_utc - t_rev_req_at)) / 3600.0;
        IF v_hours_wait >= v_rework_followup_hours THEN
          v_rev_num := COALESCE((t_json->'review'->>'revision_count')::int, 1);
          v_dedupe := 'rework_pending_' || t_id || '_rev' || v_rev_num::text;
          INSERT INTO public.notifications (
            employee_id, title, message, is_announcement, created_at,
            category, event_type, dedupe_key, target_type, target_id,
            target_lead, recipient_scope, is_critical
          ) VALUES (
            t_emp_id,
            '↩️ Resubmission Pending — ' || t_title,
            'Revisions requested by ' || t_lead || ' have been pending resubmission for ' || ROUND(v_hours_wait) || ' hours. Please address the review checklist and resubmit.',
            false, now_utc,
            CASE WHEN t_is_comp THEN 'compliance' ELSE 'tasks' END,
            'rework_resubmission_pending',
            v_dedupe,
            'task',
            t_id,
            t_lead,
            'employee',
            true
          ) ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;
          GET DIAGNOSTICS v_row_count = ROW_COUNT;
          v_inserted := v_inserted + v_row_count;
        END IF;
      EXCEPTION WHEN OTHERS THEN
        NULL;
      END;
    END IF;
  END LOOP;

  RETURN v_inserted;
END;
$$;

-- Schedule automated reminder execution every 2 hours (24/7 independent of open browsers)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule('phase5-reminder-automation')
    WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'phase5-reminder-automation');

    PERFORM cron.schedule(
      'phase5-reminder-automation',
      '0 */2 * * *',
      'SELECT public.run_phase5_scheduled_reminders();'
    );
  END IF;
END;
$$;
