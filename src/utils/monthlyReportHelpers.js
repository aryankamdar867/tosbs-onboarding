import { normalizeTaskReview, formatDurationMs, AUTHORIZED_REVIEWER_NAMES } from './reviewHelpers.js';
import { resolveEmployeeCode } from './letterHelpers.js';

export const SCORECARD_PILLARS = [
  { key: 'quality', label: 'Quality & Accuracy', max: 10 },
  { key: 'timeliness', label: 'Timeliness & Deadline Adherence', max: 10 },
  { key: 'efficiency', label: 'Efficiency & Ownership', max: 10 },
  { key: 'problem_solving', label: 'Problem Solving & Initiative', max: 10 },
  { key: 'communication', label: 'Communication & Teamwork', max: 10 }
];

/**
 * Exact 50-point grade mapping preserved from ScorecardModal & ScorecardDocument.
 */
export const getScorecardGradeInfo = (pct) => {
  if (pct === null || pct === undefined || Number.isNaN(pct)) {
    return { grade: 'Insufficient Data', label: 'No Scorecards Issued', color: '#64748b', bg: '#f1f5f9' };
  }
  if (pct >= 90) return { grade: 'Grade A+', label: 'Outstanding Performance', color: '#047857', bg: '#ecfdf5' };
  if (pct >= 80) return { grade: 'Grade A', label: 'Exceeds Expectations', color: '#1d4ed8', bg: '#eff6ff' };
  if (pct >= 70) return { grade: 'Grade B', label: 'Meets Expectations', color: '#b45309', bg: '#fffbeb' };
  if (pct >= 60) return { grade: 'Grade C', label: 'Needs Improvement', color: '#c2410c', bg: '#fff7ed' };
  return { grade: 'Grade D', label: 'Unsatisfactory', color: '#b91c1c', bg: '#fef2f2' };
};

/**
 * Builds a normalized 5-pillar / 50-point Monthly Evaluation payload for a Monthly Report Card.
 */
export const buildMonthlyEvaluationPayload = ({
  ratings = {},
  evaluatedBy = 'Task Lead',
  evaluatorRole = 'lead',
  evaluatedAt = new Date().toISOString()
}) => {
  const cleanRatings = {};
  let totalScore = 0;

  for (const p of SCORECARD_PILLARS) {
    const raw = Number(ratings?.[p.key]);
    const clamped = Number.isNaN(raw) ? 0 : Math.max(0, Math.min(p.max, Math.round(raw * 10) / 10));
    cleanRatings[p.key] = clamped;
    totalScore += clamped;
  }

  const roundedTotal = Math.round(totalScore * 10) / 10;
  const pct = Math.round((roundedTotal / 50) * 100);
  const gradeInfo = getScorecardGradeInfo(pct);

  return {
    ratings: cleanRatings,
    total_score: roundedTotal,
    percentage: pct,
    grade: gradeInfo.grade,
    grade_label: gradeInfo.label,
    evaluated_by: evaluatedBy || 'Task Lead',
    evaluator_role: evaluatorRole || 'lead',
    evaluated_at: evaluatedAt,
    source: 'monthly_evaluation'
  };
};

/**
 * Converts a timestamp or date string to YYYY-MM-DD in IST (+05:30).
 */
export const toISTDateStr = (value) => {
  if (!value) return '';
  const raw = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  const istMs = d.getTime() + 5.5 * 60 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
};

export const getCurrentMonthIST = (now = new Date()) => {
  const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 7);
};

export const getPreviousMonthStr = (monthStr) => {
  if (!monthStr || !/^\d{4}-\d{2}$/.test(monthStr)) return '';
  const [y, m] = monthStr.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

export const getMonthBounds = (monthStr) => {
  const [year, month] = monthStr.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const monthStartStr = `${monthStr}-01`;
  const monthEndStr = `${monthStr}-${String(daysInMonth).padStart(2, '0')}`;
  const monthStartMs = new Date(`${monthStartStr}T00:00:00+05:30`).getTime();
  const monthEndMs = new Date(`${monthEndStr}T23:59:59.999+05:30`).getTime();
  const monthLabel = new Date(Date.UTC(year, month - 1, 15)).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  });
  return { monthStartStr, monthEndStr, monthStartMs, monthEndMs, daysInMonth, monthLabel };
};

/**
 * Computes total verified client-delay milliseconds for a task up to `evalCapMs`.
 * Supports both `client_delay.history` (saved by ClientDelayModal) and `client_delay.delay_history`.
 */
export const getVerifiedClientDelayMs = (task, evalCapMs = Date.now()) => {
  const cd = task?.client_delay;
  if (!cd) return 0;

  let totalMs = 0;
  const hist = Array.isArray(cd.history)
    ? cd.history
    : Array.isArray(cd.delay_history)
    ? cd.delay_history
    : [];

  if (hist.length > 0) {
    for (const h of hist) {
      if (typeof h.blocked_ms === 'number' && h.blocked_ms >= 0) {
        totalMs += h.blocked_ms;
      } else if (h.reported_at && h.resolved_at) {
        const start = new Date(h.reported_at).getTime();
        const end = Math.min(evalCapMs, new Date(h.resolved_at).getTime());
        if (!Number.isNaN(start) && !Number.isNaN(end) && end > start) {
          totalMs += end - start;
        }
      } else if (typeof h.blocked_hours === 'number' && h.blocked_hours >= 0) {
        totalMs += h.blocked_hours * 3600000;
      }
    }
  } else if (typeof cd.total_blocked_ms === 'number' && cd.total_blocked_ms > 0) {
    totalMs += cd.total_blocked_ms;
  } else if (typeof cd.total_blocked_hours === 'number' && cd.total_blocked_hours > 0) {
    totalMs += cd.total_blocked_hours * 3600000;
  }

  if (cd.current_delay?.reported_at) {
    const start = new Date(cd.current_delay.reported_at).getTime();
    if (!Number.isNaN(start) && evalCapMs > start) {
      totalMs += evalCapMs - start;
    }
  }

  return Math.max(0, Math.round(totalMs));
};

export const formatHoursDuration = (ms) => {
  if (!ms || ms <= 0) return '0h';
  const totalHours = Math.round((ms / (1000 * 60 * 60)) * 10) / 10;
  if (totalHours < 24) return `${totalHours}h`;
  const days = Math.floor(totalHours / 24);
  const remH = Math.round((totalHours % 24) * 10) / 10;
  return remH > 0 ? `${days}d ${remH}h` : `${days}d`;
};

/**
 * Computes a fair, non-duplicated Monthly Performance Report payload for one employee and month.
 */
export const computeMonthlyEmployeeReport = ({
  employee,
  monthStr,
  tasks = [],
  previousReport = null,
  generatedBy = 'System Auto',
  generationMode = 'manual',
  existingReport = null,
  now = new Date()
}) => {
  const { monthStartStr, monthEndStr, monthEndMs, monthLabel } = getMonthBounds(monthStr);
  const todayStr = toISTDateStr(now);
  const evalRefStr = todayStr < monthEndStr ? todayStr : monthEndStr;
  const evalCapMs = Math.min(now.getTime(), monthEndMs);

  // Deduplicate employee's tasks by task.id
  const uniqueMap = new Map();
  for (const t of tasks) {
    if (!t || t.employee_id !== employee?.id) continue;
    const key = t.id || t.doc_id;
    if (!key) continue;
    if (!uniqueMap.has(key)) uniqueMap.set(key, t);
  }
  const empTasks = Array.from(uniqueMap.values());

  // Determine reporting lead (most frequent reviewer / assigned_by across employee tasks)
  const leadCounts = {};
  for (const t of empTasks) {
    const rev = normalizeTaskReview(t);
    const l = (rev?.current_reviewer || t.compliance?.reviewing_lead || t.assigned_by || '').trim();
    if (l) leadCounts[l] = (leadCounts[l] || 0) + 1;
  }
  const primaryLead =
    existingReport?.reporting_lead ||
    Object.entries(leadCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ||
    'Unassigned';

  // Filter tasks relevant to month M without double counting
  const assignedDuringMonth = [];
  const completedDuringMonth = [];
  const activeInMonth = [];
  let spanningFromPrior = 0;

  for (const t of empTasks) {
    const rev = normalizeTaskReview(t);
    const assignedDate = toISTDateStr(t.assigned_at || t.created_at) || monthStartStr;
    const completedDate =
      t.status === 'completed'
        ? toISTDateStr(rev?.approved_at || t.completed_at || t.updated_at)
        : '';

    const wasAssignedInMonth = assignedDate >= monthStartStr && assignedDate <= monthEndStr;
    const wasCompletedInMonth = Boolean(completedDate && completedDate >= monthStartStr && completedDate <= monthEndStr);
    const wasCompletedBeforeMonth = Boolean(completedDate && completedDate < monthStartStr);
    const assignedOnOrBeforeEnd = assignedDate <= monthEndStr;

    if (!assignedOnOrBeforeEnd || wasCompletedBeforeMonth) {
      continue;
    }

    activeInMonth.push(t);
    if (wasAssignedInMonth) assignedDuringMonth.push(t);
    else spanningFromPrior += 1;

    if (wasCompletedInMonth) completedDuringMonth.push(t);
  }

  let stillInProgress = 0;
  let overdueCount = 0;
  let awaitingReview = 0;
  let reworkRequiredCount = 0;
  let completedAfterResubmission = 0;
  let nearMonthEndExempted = 0;

  let internalDeadlinesMet = 0;
  let internalDeadlinesMissed = 0;
  let totalClientDelayMs = 0;
  let tasksAdjustedForClientDelay = 0;
  let statutoryTracked = 0;
  let statutoryMet = 0;
  let statutoryMissed = 0;

  // Review metrics scoped to review activity occurring in month M
  let approvedWithoutRevisions = 0;
  let approvedWithHistoryInMonth = 0;
  let totalRevisionCyclesInMonth = 0;
  const reviewTurnarounds = [];
  const resubmissionDurations = [];

  for (const t of activeInMonth) {
    const rev = normalizeTaskReview(t);
    const st = t.status;
    const completedDate =
      st === 'completed' ? toISTDateStr(rev?.approved_at || t.completed_at || t.updated_at) : '';
    const isCompletedInMonth = Boolean(completedDate && completedDate >= monthStartStr && completedDate <= monthEndStr);

    // Status bucket at end/current state (each task counted once in active status)
    if (isCompletedInMonth) {
      if ((rev?.revision_count || 0) > 0) completedAfterResubmission += 1;
    } else if (['submitted', 'under_review', 'resubmitted'].includes(st)) {
      awaitingReview += 1;
    } else if (st === 'rework_required') {
      reworkRequiredCount += 1;
    } else if (['assigned', 'in_progress', 'waiting_client_docs'].includes(st)) {
      stillInProgress += 1;
    }

    // Internal deadline & verified client delay evaluation
    const internalDueStr = toISTDateStr(t.compliance?.internal_target_date || t.due_date);
    const clientDelayMs = getVerifiedClientDelayMs(t, evalCapMs);
    const hadClientDelay = clientDelayMs > 0;
    if (hadClientDelay) {
      totalClientDelayMs += clientDelayMs;
    }

    if (internalDueStr) {
      const assignedDate = toISTDateStr(t.assigned_at || t.created_at) || monthStartStr;
      const deadlineInFutureBeyondMonth = internalDueStr > monthEndStr;

      if (deadlineInFutureBeyondMonth && !isCompletedInMonth && assignedDate >= monthStartStr) {
        // Near-month-end fair rule: deadline falls next month; never count as failure/overdue
        nearMonthEndExempted += 1;
      } else {
        const deadlineEodMs = new Date(`${internalDueStr}T23:59:59.999+05:30`).getTime();
        const finishIso = isCompletedInMonth
          ? (t.submitted_at || rev?.approved_at || t.completed_at)
          : (['submitted', 'under_review', 'resubmitted'].includes(st) ? t.submitted_at : null);

        if (finishIso) {
          const finishMs = new Date(finishIso).getTime();
          if (!Number.isNaN(finishMs)) {
            const rawMissed = finishMs > deadlineEodMs;
            const adjustedFinishMs = finishMs - clientDelayMs;
            const adjustedMissed = adjustedFinishMs > deadlineEodMs;

            if (adjustedMissed) {
              internalDeadlinesMissed += 1;
              if (hadClientDelay) tasksAdjustedForClientDelay += 1;
            } else {
              internalDeadlinesMet += 1;
              if (rawMissed && hadClientDelay) tasksAdjustedForClientDelay += 1;
            }
          }
        } else if (internalDueStr < evalRefStr) {
          // Still unfinished after internal due date: apply client-delay grace before flagging overdue/missed
          const adjustedEvalMs = evalCapMs - clientDelayMs;
          if (adjustedEvalMs > deadlineEodMs) {
            if (st !== 'waiting_client_docs') {
              overdueCount += 1;
              internalDeadlinesMissed += 1;
              if (hadClientDelay) tasksAdjustedForClientDelay += 1;
            } else {
              // Blocked on client docs with active grace
              tasksAdjustedForClientDelay += 1;
            }
          } else if (hadClientDelay) {
            tasksAdjustedForClientDelay += 1;
          }
        }
      }
    }

    // Separate Statutory Deadlines (NEVER altered or extended by client delays)
    const statDueStr = toISTDateStr(t.compliance?.statutory_due_date);
    if (statDueStr && statDueStr >= monthStartStr && statDueStr <= monthEndStr) {
      statutoryTracked += 1;
      const statEodMs = new Date(`${statDueStr}T23:59:59.999+05:30`).getTime();
      if (isCompletedInMonth) {
        const doneMs = new Date(rev?.approved_at || t.completed_at || t.submitted_at).getTime();
        if (!Number.isNaN(doneMs) && doneMs <= statEodMs) statutoryMet += 1;
        else statutoryMissed += 1;
      } else if (statDueStr < evalRefStr) {
        statutoryMissed += 1;
      }
    }

    // Review history cycles within month M
    const history = rev?.history || [];
    for (let i = 0; i < history.length; i++) {
      const h = history[i];
      const revDate = toISTDateStr(h.reviewed_at);
      if (revDate && revDate >= monthStartStr && revDate <= monthEndStr) {
        if (h.decision === 'rework_required') {
          totalRevisionCyclesInMonth += 1;
        }
        if (h.submitted_at && h.reviewed_at && (h.decision === 'approved' || h.decision === 'rework_required')) {
          const diff = new Date(h.reviewed_at).getTime() - new Date(h.submitted_at).getTime();
          if (!Number.isNaN(diff) && diff >= 0) reviewTurnarounds.push(diff);
        }
      }

      if (i > 0) {
        const prevH = history[i - 1];
        const subDate = toISTDateStr(h.submitted_at);
        if (
          prevH.decision === 'rework_required' &&
          prevH.reviewed_at &&
          h.submitted_at &&
          subDate >= monthStartStr &&
          subDate <= monthEndStr
        ) {
          const cDiff = new Date(h.submitted_at).getTime() - new Date(prevH.reviewed_at).getTime();
          if (!Number.isNaN(cDiff) && cDiff >= 0) resubmissionDurations.push(cDiff);
        }
      }
    }

    if (isCompletedInMonth) {
      approvedWithHistoryInMonth += 1;
      if (rev?.first_time_approved || (rev?.revision_count || 0) === 0) {
        approvedWithoutRevisions += 1;
      }
    }
  }

  const firstTimeApprovalRate =
    approvedWithHistoryInMonth > 0
      ? Math.round((approvedWithoutRevisions / approvedWithHistoryInMonth) * 100)
      : null;

  const avgReviewTurnaroundMs =
    reviewTurnarounds.length > 0
      ? Math.round(reviewTurnarounds.reduce((a, b) => a + b, 0) / reviewTurnarounds.length)
      : null;

  const avgResubmissionMs =
    resubmissionDurations.length > 0
      ? Math.round(resubmissionDurations.reduce((a, b) => a + b, 0) / resubmissionDurations.length)
      : null;

  // Rating Integration: Monthly 5-pillar evaluation on the report card takes precedence,
  // with full read-only fallback for historical per-task scorecards.
  const monthlyEval = existingReport?.monthly_evaluation?.ratings
    ? buildMonthlyEvaluationPayload({
        ratings: existingReport.monthly_evaluation.ratings,
        evaluatedBy: existingReport.monthly_evaluation.evaluated_by || generatedBy,
        evaluatorRole: existingReport.monthly_evaluation.evaluator_role || 'lead',
        evaluatedAt: existingReport.monthly_evaluation.evaluated_at || existingReport?.finalized_at || new Date().toISOString()
      })
    : null;

  const scTasksInMonth = completedDuringMonth.filter(t => t.scorecard && t.scorecard.ratings);
  const scEvalOnlyInMonth = activeInMonth.filter(t => {
    if (!t.scorecard?.ratings || completedDuringMonth.includes(t)) return false;
    const evDate = toISTDateStr(t.scorecard.evaluationDate);
    return evDate >= monthStartStr && evDate <= monthEndStr;
  });
  const monthScorecards = [...scTasksInMonth, ...scEvalOnlyInMonth].map(t => t.scorecard);

  let scorecardMetrics;
  if (monthlyEval) {
    scorecardMetrics = {
      scorecards_issued: 1,
      has_data: true,
      source: 'monthly_evaluation',
      pillar_averages: monthlyEval.ratings,
      overall_average_score: monthlyEval.total_score,
      overall_percentage: monthlyEval.percentage,
      grade: monthlyEval.grade,
      grade_label: monthlyEval.grade_label,
      evaluated_by: monthlyEval.evaluated_by,
      evaluated_at: monthlyEval.evaluated_at,
      previous_month: null
    };
  } else if (monthScorecards.length === 0) {
    scorecardMetrics = {
      scorecards_issued: 0,
      has_data: false,
      source: 'pending_monthly_rating',
      pillar_averages: {
        quality: null,
        timeliness: null,
        efficiency: null,
        problem_solving: null,
        communication: null
      },
      overall_average_score: null,
      overall_percentage: null,
      grade: 'Insufficient Data',
      grade_label: 'Monthly 5-pillar rating pending on report card',
      previous_month: null
    };
  } else {
    const pillarAvg = {};
    for (const p of SCORECARD_PILLARS) {
      const vals = monthScorecards
        .map(sc => Number(sc.ratings?.[p.key]))
        .filter(v => !Number.isNaN(v));
      pillarAvg[p.key] =
        vals.length > 0
          ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10
          : null;
    }

    const totalScores = monthScorecards.map(sc => Number(sc.totalScore || 0));
    const overallAvg = Math.round((totalScores.reduce((a, b) => a + b, 0) / totalScores.length) * 10) / 10;
    const overallPct = Math.round((overallAvg / 50) * 100);
    const gradeInfo = getScorecardGradeInfo(overallPct);

    scorecardMetrics = {
      scorecards_issued: monthScorecards.length,
      has_data: true,
      source: 'legacy_task_scorecards',
      pillar_averages: pillarAvg,
      overall_average_score: overallAvg,
      overall_percentage: overallPct,
      grade: gradeInfo.grade,
      grade_label: gradeInfo.label,
      previous_month: null
    };
  }

  // Previous month comparison (from saved previous report or computed historical summary)
  const prevMonthStr = getPreviousMonthStr(monthStr);
  if (previousReport?.scorecard_metrics) {
    const prevSc = previousReport.scorecard_metrics;
    scorecardMetrics.previous_month = {
      month: prevMonthStr,
      has_data: Boolean(prevSc.has_data),
      overall_average_score: prevSc.overall_average_score,
      overall_percentage: prevSc.overall_percentage,
      grade: prevSc.grade,
      delta_percentage:
        scorecardMetrics.has_data && prevSc.has_data && prevSc.overall_percentage !== null
          ? scorecardMetrics.overall_percentage - prevSc.overall_percentage
          : null
    };
  } else {
    scorecardMetrics.previous_month = {
      month: prevMonthStr,
      has_data: false,
      overall_average_score: null,
      overall_percentage: null,
      grade: 'No Historical Data',
      delta_percentage: null
    };
  }

  const fairnessNotes = [
    'Verified client-document delay duration is excluded from employee timeliness evaluation.',
    'Statutory deadlines are tracked independently and never extended by client delays.',
    'Tasks assigned near month-end with deadlines in the next month are not marked failed/overdue.',
    'Revision cycles do not trigger automatic score penalties; lead evaluation governs final scores.'
  ];

  // Auto-generate factual starting summaries (editable by Lead before finalization)
  const defaultStrengths =
    existingReport?.feedback?.strengths ||
    (completedDuringMonth.length > 0
      ? `Completed ${completedDuringMonth.length} deliverable(s) during ${monthLabel}${approvedWithoutRevisions > 0 ? `, including ${approvedWithoutRevisions} approved on first review` : ''}.`
      : 'No completed deliverables recorded in this reporting window.');

  const defaultImprovements =
    existingReport?.feedback?.areas_for_improvement ||
    (overdueCount > 0 || internalDeadlinesMissed > 0
      ? `Focus on internal target adherence (${internalDeadlinesMissed} missed, ${overdueCount} overdue after client-delay exclusion).`
      : totalRevisionCyclesInMonth > 0
      ? `Reduce pre-submission review gaps across ${totalRevisionCyclesInMonth} revision cycle(s) via self-checklists.`
      : 'Maintain current deliverable quality and documentation consistency.');

  const defaultLeadRecs =
    existingReport?.feedback?.lead_recommendations ||
    'Continue transparent client follow-ups and timely submissions aligned with internal target dates.';

  const nowIso = now.toISOString();
  const empCode = resolveEmployeeCode(employee);

  return {
    report_id: existingReport?.report_id || `mr_${monthStr}_${employee?.id}`,
    month: monthStr,
    month_label: monthLabel,
    employee_id: employee?.id || '',
    employee_name: String(employee?.full_name || '').trim(),
    employee_code: empCode,
    employee_position: employee?.position || employee?.job_title || 'Associate',
    reporting_lead: primaryLead,
    status: existingReport?.status === 'finalized' ? 'finalized' : 'draft',
    generated_at: nowIso,
    generated_by: generatedBy,
    generation_mode: generationMode,
    snapshot_locked: existingReport?.status === 'finalized',
    finalized_at: existingReport?.finalized_at || null,
    finalized_by: existingReport?.finalized_by || null,
    task_metrics: {
      assigned_during_month: assignedDuringMonth.length,
      completed_during_month: completedDuringMonth.length,
      still_in_progress: stillInProgress,
      overdue: overdueCount,
      awaiting_review: awaitingReview,
      approved: approvedWithHistoryInMonth,
      rework_required: reworkRequiredCount,
      completed_after_resubmission: completedAfterResubmission,
      spanning_from_prior_months: spanningFromPrior,
      near_month_end_exempted: nearMonthEndExempted
    },
    review_metrics: {
      first_time_approval_rate: firstTimeApprovalRate,
      total_revision_cycles: totalRevisionCyclesInMonth,
      avg_review_turnaround_ms: avgReviewTurnaroundMs,
      avg_review_turnaround_str: formatDurationMs(avgReviewTurnaroundMs),
      avg_resubmission_time_ms: avgResubmissionMs,
      avg_resubmission_time_str: formatDurationMs(avgResubmissionMs),
      approved_without_revisions: approvedWithoutRevisions,
      evaluated_review_count: approvedWithHistoryInMonth
    },
    deadline_metrics: {
      internal_deadlines_met: internalDeadlinesMet,
      internal_deadlines_missed: internalDeadlinesMissed,
      verified_client_delay_ms: totalClientDelayMs,
      verified_client_delay_hours: Math.round((totalClientDelayMs / (1000 * 60 * 60)) * 10) / 10,
      verified_client_delay_str: formatHoursDuration(totalClientDelayMs),
      tasks_adjusted_for_client_delay: tasksAdjustedForClientDelay,
      statutory_deadlines_tracked: statutoryTracked,
      statutory_deadlines_met: statutoryMet,
      statutory_deadlines_missed: statutoryMissed
    },
    scorecard_metrics: scorecardMetrics,
    monthly_evaluation: monthlyEval,
    feedback: {
      strengths: defaultStrengths,
      areas_for_improvement: defaultImprovements,
      lead_recommendations: defaultLeadRecs,
      updated_by: existingReport?.feedback?.updated_by || generatedBy,
      updated_at: existingReport?.feedback?.updated_at || nowIso
    },
    employee_acknowledgement: existingReport?.employee_acknowledgement || {
      acknowledged: false,
      acknowledged_at: null,
      acknowledged_by: null,
      employee_comment: ''
    },
    included_task_ids: activeInMonth.map(t => t.id),
    fairness_notes: fairnessNotes
  };
};

// ============================================================================
// Permission & Month-End Automation Helpers
// ============================================================================

export const isHrAdminUser = (user) => {
  if (!user) return false;
  return user.id === 'hr' || String(user.name || '').toLowerCase() === 'hr admin';
};

export const canManageMonthlyReports = (user) => {
  if (!user) return false;
  if (isHrAdminUser(user)) return true;
  const uName = String(user.name || user.username || '').toLowerCase().trim();
  return AUTHORIZED_REVIEWER_NAMES.some(n => {
    const clean = n.toLowerCase();
    return clean === uName || uName.includes(clean);
  });
};

export const canLeadManageEmployeeReport = (leadUser, employeeId, report = null, performanceTasks = []) => {
  if (!leadUser) return false;
  if (isHrAdminUser(leadUser)) return true;
  if (!canManageMonthlyReports(leadUser)) return false;

  const myName = String(leadUser.name || leadUser.username || '').toLowerCase().trim();
  if (report?.reporting_lead && String(report.reporting_lead).toLowerCase().includes(myName)) {
    return true;
  }
  return performanceTasks.some(t => {
    if (t.employee_id !== employeeId) return false;
    const rev = normalizeTaskReview(t);
    const assigned = String(t.assigned_by || '').toLowerCase();
    const reviewer = String(rev?.current_reviewer || t.compliance?.reviewing_lead || '').toLowerCase();
    return assigned.includes(myName) || reviewer.includes(myName);
  });
};

export const canViewMonthlyReport = (user, report, performanceTasks = []) => {
  if (!user || !report) return false;
  if (isHrAdminUser(user)) return true;
  if (canManageMonthlyReports(user)) {
    return canLeadManageEmployeeReport(user, report.employee_id, report, performanceTasks);
  }
  // Employees only view their own finalized reports
  return user.id === report.employee_id && report.status === 'finalized';
};

export const canFinalizeMonthlyReport = (user, report, performanceTasks = []) => {
  if (!user || !report) return false;
  if (report.status === 'finalized') return false;
  return canLeadManageEmployeeReport(user, report.employee_id, report, performanceTasks);
};

export const canAcknowledgeMonthlyReport = (user, report) => {
  if (!user || !report) return false;
  return user.id === report.employee_id && report.status === 'finalized';
};

/**
 * Checks whether month-end reports should be auto-generated as Drafts for the
 * completed previous month (and on the exact last day of the current month).
 */
export const getPendingMonthEndAutoMonths = (now = new Date()) => {
  const curMonth = getCurrentMonthIST(now);
  const prevMonth = getPreviousMonthStr(curMonth);
  const todayStr = toISTDateStr(now);
  const { monthEndStr } = getMonthBounds(curMonth);

  const dueMonths = [prevMonth];
  if (todayStr === monthEndStr) {
    dueMonths.push(curMonth);
  }
  return dueMonths.filter(Boolean);
};
