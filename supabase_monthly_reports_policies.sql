-- ============================================================================
-- PHASE 4: Monthly Performance Report Cards — Non-Destructive Integrity Policies
-- Target Table: public.employee_documents (document_type = 'monthly_report')
--
-- Safe & Idempotent:
-- - Does NOT alter existing tables, drop columns, or modify existing rows.
-- - Protects finalized monthly report snapshots from retroactive modification
--   while allowing optional employee acknowledgement updates.
-- - Preserves all Phase 1 client_delay, Phase 2 compliance, Phase 3 review,
--   and legacy scorecard records.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.enforce_monthly_report_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  old_json jsonb;
  new_json jsonb;
  old_status text;
  new_status text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.document_type = 'monthly_report' AND OLD.file_url IS NOT NULL AND LEFT(BTRIM(OLD.file_url), 1) = '{' THEN
      BEGIN
        old_json := OLD.file_url::jsonb;
        IF COALESCE(old_json->>'status', '') = 'finalized' THEN
          RAISE EXCEPTION 'Monthly report integrity violation: finalized monthly performance reports cannot be deleted.';
        END IF;
      EXCEPTION WHEN OTHERS THEN
        IF SQLSTATE = 'P0001' THEN RAISE; END IF;
      END;
    END IF;
    RETURN OLD;
  END IF;

  IF NEW.document_type IS DISTINCT FROM 'monthly_report' THEN
    RETURN NEW;
  END IF;

  IF NEW.file_url IS NULL OR LEFT(BTRIM(NEW.file_url), 1) <> '{' THEN
    RAISE EXCEPTION 'Monthly report integrity violation: file_url must contain valid report JSON.';
  END IF;

  new_json := NEW.file_url::jsonb;
  new_status := COALESCE(new_json->>'status', 'draft');

  IF COALESCE(new_json->>'employee_id', '') = '' OR COALESCE(new_json->>'month', '') = '' THEN
    RAISE EXCEPTION 'Monthly report integrity violation: employee_id and month are required.';
  END IF;

  IF new_status NOT IN ('draft', 'finalized') THEN
    RAISE EXCEPTION 'Monthly report integrity violation: status must be draft or finalized.';
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.file_url IS NOT NULL AND LEFT(BTRIM(OLD.file_url), 1) = '{' THEN
    old_json := OLD.file_url::jsonb;
    old_status := COALESCE(old_json->>'status', 'draft');

    IF old_status = 'finalized' THEN
      IF new_status <> 'finalized' THEN
        RAISE EXCEPTION 'Monthly report integrity violation: finalized monthly report cannot revert to draft.';
      END IF;

      IF (new_json->>'employee_id') IS DISTINCT FROM (old_json->>'employee_id')
         OR (new_json->>'month') IS DISTINCT FROM (old_json->>'month')
         OR (new_json->'task_metrics') IS DISTINCT FROM (old_json->'task_metrics')
         OR (new_json->'review_metrics') IS DISTINCT FROM (old_json->'review_metrics')
         OR (new_json->'deadline_metrics') IS DISTINCT FROM (old_json->'deadline_metrics')
         OR (new_json->'scorecard_metrics') IS DISTINCT FROM (old_json->'scorecard_metrics')
         OR (new_json->'feedback') IS DISTINCT FROM (old_json->'feedback') THEN
        RAISE EXCEPTION 'Monthly report integrity violation: finalized snapshot metrics and feedback are locked (only employee_acknowledgement may be updated).';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_monthly_report_integrity ON public.employee_documents;

CREATE TRIGGER trg_enforce_monthly_report_integrity
BEFORE INSERT OR UPDATE OR DELETE ON public.employee_documents
FOR EACH ROW
EXECUTE FUNCTION public.enforce_monthly_report_integrity();

-- Optional Supabase Auth RLS Guard Function (non-breaking with existing anon portal queries)
CREATE OR REPLACE FUNCTION public.can_access_monthly_report(doc_type text, emp_id uuid, payload_text text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  parsed jsonb;
  jwt_role text;
BEGIN
  IF doc_type IS DISTINCT FROM 'monthly_report' THEN
    RETURN true;
  END IF;

  -- When authenticated via Supabase Auth JWT as employee, restrict to own finalized reports only
  jwt_role := COALESCE(current_setting('request.jwt.claim.role', true), '');
  IF jwt_role = 'authenticated' AND auth.uid() IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.auth_user_id = auth.uid() AND p.role = 'hr') THEN
      RETURN true;
    END IF;
    IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.auth_user_id = auth.uid() AND p.id = emp_id) THEN
      IF payload_text IS NOT NULL AND LEFT(BTRIM(payload_text), 1) = '{' THEN
        parsed := payload_text::jsonb;
        RETURN COALESCE(parsed->>'status', '') = 'finalized';
      END IF;
      RETURN false;
    END IF;
    RETURN false;
  END IF;

  RETURN true;
END;
$$;
