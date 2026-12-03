-- ============================================================================
-- PHASE 3: Lead Review & Revision Workflow — Non-Destructive Integrity Policies
-- Target Table: public.employee_documents (document_type = 'performance_task')
--
-- Safe & Idempotent:
-- - Creates/replaces a BEFORE UPDATE trigger function only.
-- - Does NOT alter columns, drop tables, or modify existing rows.
-- - Preserves Phase 1 client_delay, Phase 2 compliance, and legacy scorecards.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.enforce_performance_task_review_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  old_json jsonb;
  new_json jsonb;
  old_hist jsonb;
  new_hist jsonb;
  old_len int;
  new_len int;
  idx int;
  old_entry jsonb;
  new_entry jsonb;
  old_dec text;
BEGIN
  -- Apply only to performance_task JSON records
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
    -- Ignore non-JSON legacy payloads safely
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

      -- Ensure finalized historical decisions (approved / rework_required) stay immutable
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

  -- Enforce that transitioning a newly reviewed task to completed requires lead review approval (preserving legacy scorecard flows)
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
