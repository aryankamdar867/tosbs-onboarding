/**
 * Phase 3: Lead Review & Revision Workflow Helpers
 * Pure, backward-compatible functions for task review lifecycle, immutable history,
 * permissions, scorecard review metrics, review SLA reminders, and dashboard KPIs.
 */

export const REVIEWABLE_STATUSES = ['submitted', 'under_review', 'resubmitted'];
export const DEFAULT_REVIEW_SLA_HOURS = 48;
export const AUTHORIZED_REVIEWER_NAMES = ['Amar', 'Ruchi', 'Riya', 'HR Admin'];

const AUTHORIZED_LEAD_ROLES = new Set([
  'lead_amar',
  'lead_ruchi',
  'lead_riya',
  'lead_hr',
  'hr',
  'admin'
]);

/**
 * Authorization checks (used across UI and save handlers).
 */
export const isAuthorizedLeadOrAdmin = (user) => {
  if (!user) return false;
  if (AUTHORIZED_LEAD_ROLES.has(user.role)) return true;
  if (['amar', 'ruchi', 'riya', 'hr'].includes(String(user.id || '').toLowerCase())) {
    return true;
  }
  return false;
};

export const canReviewTask = (user, task) => {
  if (!isAuthorizedLeadOrAdmin(user) || !task) return false;
  // Prevent self-approval if a user's ID or email matches the assigned employee
  if (user.id && task.employee_id && user.id === task.employee_id) return false;
  if (
    user.email &&
    task.employee_email &&
    String(user.email).toLowerCase() === String(task.employee_email).toLowerCase()
  ) {
    return false;
  }
  return true;
};

export const canEmployeeSubmitTask = (user, task) => {
  if (!user || !task) return false;
  // Authorized leads should not impersonate employee submission unless it's not blocked;
  // strictly verify employee ownership for employee submissions
  if (!user.id || !task.employee_id) return false;
  return user.id === task.employee_id;
};

/**
 * Backward-compatible review normalizer.
 * Older tasks without `task.review` continue working seamlessly.
 */
export const normalizeTaskReview = (task) => {
  if (!task) return null;
  const defaultReviewer = task.compliance?.reviewing_lead || task.assigned_by || 'Task Lead';

  if (task.review && typeof task.review === 'object') {
    const history = Array.isArray(task.review.history) ? task.review.history : [];
    const subCount = Number(task.review.submission_count ?? (history.length || (task.submitted_at ? 1 : 0)));
    const revCount = Number(
      task.review.revision_count ??
        history.filter((h) => h.decision === 'rework_required').length
    );
    return {
      current_reviewer: task.review.current_reviewer || defaultReviewer,
      review_status: task.review.review_status || (task.status === 'completed' ? 'approved' : task.status === 'rework_required' ? 'rework_required' : task.status === 'under_review' ? 'under_review' : task.status === 'resubmitted' ? 'resubmitted' : task.status === 'submitted' ? 'pending_review' : 'not_submitted'),
      submission_count: subCount,
      revision_count: revCount,
      first_time_approved:
        task.review.first_time_approved !== undefined
          ? task.review.first_time_approved
          : task.status === 'completed'
          ? revCount === 0
          : null,
      approved_at: task.review.approved_at || (task.status === 'completed' ? task.completed_at || null : null),
      approved_by: task.review.approved_by || (task.status === 'completed' ? task.scorecard?.evaluatorName || defaultReviewer : null),
      review_started_at: task.review.review_started_at || null,
      active_rework: task.review.active_rework || null,
      history,
      sla_reminder_log: task.review.sla_reminder_log || { sent_keys: [] }
    };
  }

  // Synthesize safe defaults for legacy tasks created before Phase 3
  const legacyHistory = [];
  if (task.submitted_at || task.submission_notes || task.status === 'submitted' || task.status === 'completed') {
    legacyHistory.push({
      id: `legacy_sub_${task.id || '1'}`,
      submission_number: 1,
      type: 'initial_submission',
      submitted_at: task.submitted_at || task.completed_at || task.updated_at || task.assigned_at || null,
      submitted_by: task.employee_name || 'Employee',
      submission_notes: task.submission_notes || '',
      deliverable_url: task.deliverable_url || '',
      checklist_completed: [],
      review_started_at: null,
      reviewed_at: task.status === 'completed' ? (task.completed_at || task.scorecard?.evaluationDate || null) : null,
      reviewed_by: task.status === 'completed' ? (task.scorecard?.evaluatorName || defaultReviewer) : null,
      decision: task.status === 'completed' ? 'approved' : 'pending',
      review_comments: task.status === 'completed' ? 'Approved (legacy workflow)' : '',
      instructions: '',
      correction_checklist: []
    });
  }

  return {
    current_reviewer: defaultReviewer,
    review_status:
      task.status === 'completed'
        ? 'approved'
        : task.status === 'submitted'
        ? 'pending_review'
        : 'not_submitted',
    submission_count: legacyHistory.length,
    revision_count: 0,
    first_time_approved: task.status === 'completed' ? true : null,
    approved_at: task.status === 'completed' ? (task.completed_at || null) : null,
    approved_by: task.status === 'completed' ? (task.scorecard?.evaluatorName || defaultReviewer) : null,
    review_started_at: null,
    active_rework: null,
    history: legacyHistory,
    sla_reminder_log: { sent_keys: [] }
  };
};

/**
 * Formats a duration in milliseconds into readable hours/days.
 */
export const formatDurationMs = (ms) => {
  if (ms === null || ms === undefined || Number.isNaN(ms) || ms < 0) return '—';
  const totalMinutes = Math.round(ms / (1000 * 60));
  if (totalMinutes < 60) return `${Math.max(1, totalMinutes)}m`;
  const totalHours = Math.round((ms / (1000 * 60 * 60)) * 10) / 10;
  if (totalHours < 24) return `${totalHours}h`;
  const days = Math.floor(totalHours / 24);
  const remHours = Math.round((totalHours % 24) * 10) / 10;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
};

/**
 * Builds an updated task payload when an employee submits or resubmits work.
 * Strictly preserves all prior review history records without modification.
 */
export const buildEmployeeSubmissionPayload = ({
  task,
  submissionNotes,
  deliverableUrl = '',
  correctionChecklist = [],
  submittedBy,
  now = new Date().toISOString()
}) => {
  const norm = normalizeTaskReview(task);
  const prevHistory = [...norm.history];
  const isResubmission = task.status === 'rework_required' || prevHistory.some(h => h.decision === 'rework_required');
  const nextSubNumber = prevHistory.length + 1;

  const newEntry = {
    id: `sub_${Date.now()}_${nextSubNumber}`,
    submission_number: nextSubNumber,
    type: isResubmission ? 'resubmission' : 'initial_submission',
    submitted_at: now,
    submitted_by: submittedBy || task.employee_name || 'Employee',
    submission_notes: (submissionNotes || '').trim(),
    deliverable_url: (deliverableUrl || '').trim(),
    checklist_completed: Array.isArray(correctionChecklist)
      ? correctionChecklist.map(c => ({ ...c }))
      : [],
    review_started_at: null,
    reviewed_at: null,
    reviewed_by: null,
    decision: 'pending',
    review_comments: '',
    instructions: '',
    correction_checklist: []
  };

  const updatedHistory = [...prevHistory, newEntry];
  const reworkCount = updatedHistory.filter(h => h.decision === 'rework_required').length;

  return {
    ...task,
    status: isResubmission ? 'resubmitted' : 'submitted',
    submission_notes: (submissionNotes || '').trim(),
    deliverable_url: (deliverableUrl || '').trim(),
    submitted_at: now,
    updated_at: now,
    review: {
      ...norm,
      current_reviewer: norm.current_reviewer || task.compliance?.reviewing_lead || task.assigned_by || 'Task Lead',
      review_status: isResubmission ? 'resubmitted' : 'pending_review',
      submission_count: nextSubNumber,
      revision_count: reworkCount,
      first_time_approved: null,
      review_started_at: null,
      active_rework: null,
      history: updatedHistory
    }
  };
};

/**
 * Builds an updated task payload when a lead marks a task as Under Review.
 */
export const buildMarkUnderReviewPayload = ({
  task,
  reviewerName,
  now = new Date().toISOString()
}) => {
  const norm = normalizeTaskReview(task);
  const history = [...norm.history];

  if (history.length > 0) {
    const lastIdx = history.length - 1;
    if (history[lastIdx].decision === 'pending') {
      history[lastIdx] = {
        ...history[lastIdx],
        decision: 'under_review',
        review_started_at: history[lastIdx].review_started_at || now,
        reviewed_by: reviewerName || norm.current_reviewer
      };
    }
  }

  return {
    ...task,
    status: 'under_review',
    updated_at: now,
    review: {
      ...norm,
      current_reviewer: reviewerName || norm.current_reviewer,
      review_status: 'under_review',
      review_started_at: norm.review_started_at || now,
      history
    }
  };
};

/**
 * Builds an updated task payload for Lead Approval or Request Rework.
 * Preserves all prior review entries immutably.
 */
export const buildLeadReviewDecisionPayload = ({
  task,
  decision, // 'approved' | 'rework_required'
  reviewerName,
  comments = '',
  instructions = '',
  correctionChecklist = [],
  now = new Date().toISOString()
}) => {
  if (!['approved', 'rework_required'].includes(decision)) {
    throw new Error('Invalid review decision. Must be "approved" or "rework_required".');
  }
  if (decision === 'rework_required' && !String(comments || '').trim()) {
    throw new Error('Correction reason / review comment is required when requesting rework.');
  }

  const norm = normalizeTaskReview(task);
  const history = [...norm.history];
  const actor = reviewerName || norm.current_reviewer || 'Task Lead';

  const normalizedChecklist = Array.isArray(correctionChecklist)
    ? correctionChecklist
        .filter(item => item && String(item.text || item.name || '').trim())
        .map((item, idx) => ({
          id: item.id || `chk_${Date.now()}_${idx}`,
          text: String(item.text || item.name).trim(),
          done: Boolean(item.done),
          done_at: item.done ? (item.done_at || now) : null
        }))
    : [];

  if (history.length > 0) {
    const lastIdx = history.length - 1;
    const latest = history[lastIdx];
    history[lastIdx] = {
      ...latest,
      review_started_at: latest.review_started_at || norm.review_started_at || now,
      reviewed_at: now,
      reviewed_by: actor,
      decision,
      review_comments: String(comments || '').trim() || (decision === 'approved' ? 'Submission reviewed and approved.' : ''),
      instructions: String(instructions || '').trim(),
      correction_checklist: normalizedChecklist
    };
  } else {
    // Fallback if lead reviews a task with no prior submission record
    history.push({
      id: `sub_${Date.now()}_1`,
      submission_number: 1,
      type: 'initial_submission',
      submitted_at: task.submitted_at || now,
      submitted_by: task.employee_name || 'Employee',
      submission_notes: task.submission_notes || '',
      deliverable_url: task.deliverable_url || '',
      checklist_completed: [],
      review_started_at: norm.review_started_at || now,
      reviewed_at: now,
      reviewed_by: actor,
      decision,
      review_comments: String(comments || '').trim() || (decision === 'approved' ? 'Submission reviewed and approved.' : ''),
      instructions: String(instructions || '').trim(),
      correction_checklist: normalizedChecklist
    });
  }

  const reworkCycles = history.filter(h => h.decision === 'rework_required').length;
  const subCount = history.length;

  if (decision === 'approved') {
    const firstTimeApproved = reworkCycles === 0 && subCount === 1;
    return {
      ...task,
      status: 'completed',
      completed_at: task.completed_at || now,
      updated_at: now,
      review: {
        ...norm,
        current_reviewer: actor,
        review_status: 'approved',
        submission_count: subCount,
        revision_count: reworkCycles,
        first_time_approved: firstTimeApproved,
        approved_at: now,
        approved_by: actor,
        active_rework: null,
        history
      }
    };
  }

  // Rework required
  return {
    ...task,
    status: 'rework_required',
    updated_at: now,
    review: {
      ...norm,
      current_reviewer: actor,
      review_status: 'rework_required',
      submission_count: subCount,
      revision_count: reworkCycles,
      first_time_approved: false,
      active_rework: {
        requested_at: now,
        requested_by: actor,
        reason: String(comments || '').trim(),
        instructions: String(instructions || '').trim(),
        correction_checklist: normalizedChecklist
      },
      history
    }
  };
};

/**
 * Reassigns the current reviewer for a task without altering existing review history.
 */
export const buildReassignReviewerPayload = ({
  task,
  newReviewer,
  reassignedBy,
  now = new Date().toISOString()
}) => {
  const cleanReviewer = String(newReviewer || '').trim();
  if (!cleanReviewer) throw new Error('Reviewer name is required.');
  const norm = normalizeTaskReview(task);

  return {
    ...task,
    ...(task.compliance ? { compliance: { ...task.compliance, reviewing_lead: cleanReviewer } } : {}),
    updated_at: now,
    review: {
      ...norm,
      current_reviewer: cleanReviewer,
      last_reassigned_by: reassignedBy || 'Admin',
      last_reassigned_at: now
    }
  };
};

/**
 * Computes review & revision metrics for Scorecard integration and display.
 */
export const computeTaskReviewMetrics = (task) => {
  const norm = normalizeTaskReview(task);
  if (!norm) {
    return {
      firstTimeApproval: 'N/A',
      firstTimeApprovalBool: null,
      revisionCycles: 0,
      totalReviewCycles: 0,
      avgSubToReviewMs: null,
      avgSubToReviewStr: '—',
      totalCorrectionMs: null,
      totalCorrectionStr: '—'
    };
  }

  const history = norm.history || [];
  const reviewedEntries = history.filter(h => h.reviewed_at && (h.decision === 'approved' || h.decision === 'rework_required'));

  // Submission -> Review durations
  const reviewTurnarounds = [];
  for (const h of reviewedEntries) {
    if (h.submitted_at && h.reviewed_at) {
      const diff = new Date(h.reviewed_at).getTime() - new Date(h.submitted_at).getTime();
      if (!Number.isNaN(diff) && diff >= 0) reviewTurnarounds.push(diff);
    }
  }
  const avgSubToReviewMs =
    reviewTurnarounds.length > 0
      ? Math.round(reviewTurnarounds.reduce((a, b) => a + b, 0) / reviewTurnarounds.length)
      : null;

  // Correction durations: from rework decision reviewed_at to next resubmission submitted_at
  const correctionDurations = [];
  for (let i = 0; i < history.length - 1; i++) {
    const cur = history[i];
    const next = history[i + 1];
    if (cur.decision === 'rework_required' && cur.reviewed_at && next.submitted_at) {
      const diff = new Date(next.submitted_at).getTime() - new Date(cur.reviewed_at).getTime();
      if (!Number.isNaN(diff) && diff >= 0) correctionDurations.push(diff);
    }
  }
  const totalCorrectionMs =
    correctionDurations.length > 0
      ? correctionDurations.reduce((a, b) => a + b, 0)
      : null;

  const isApproved = norm.review_status === 'approved' || task?.status === 'completed';
  const firstTimeBool = isApproved ? Boolean(norm.first_time_approved) : null;

  return {
    firstTimeApproval: firstTimeBool === null ? 'Pending' : firstTimeBool ? 'Yes' : 'No',
    firstTimeApprovalBool: firstTimeBool,
    revisionCycles: norm.revision_count || 0,
    totalReviewCycles: reviewedEntries.length,
    avgSubToReviewMs,
    avgSubToReviewStr: formatDurationMs(avgSubToReviewMs),
    totalCorrectionMs,
    totalCorrectionStr: formatDurationMs(totalCorrectionMs)
  };
};

/**
 * Computes dashboard-wide (or filtered) review KPIs.
 */
export const computeDashboardReviewMetrics = (tasks = [], currentMonthStr = null) => {
  const monthPrefix = currentMonthStr || new Date().toISOString().slice(0, 7);

  let awaitingReview = 0;
  let underReview = 0;
  let reworkRequired = 0;
  let approvedThisMonth = 0;
  let totalApproved = 0;
  let firstTimeApprovedCount = 0;
  const turnaroundDurations = [];

  for (const t of tasks) {
    const norm = normalizeTaskReview(t);
    if (t.status === 'submitted' || t.status === 'resubmitted') awaitingReview += 1;
    if (t.status === 'under_review') underReview += 1;
    if (t.status === 'rework_required') reworkRequired += 1;

    const isApproved = t.status === 'completed' || norm?.review_status === 'approved';
    if (isApproved) {
      totalApproved += 1;
      if (norm?.first_time_approved) firstTimeApprovedCount += 1;
      const appDate = norm?.approved_at || t.completed_at || t.updated_at || '';
      if (String(appDate).startsWith(monthPrefix)) {
        approvedThisMonth += 1;
      }
    }

    const metrics = computeTaskReviewMetrics(t);
    if (metrics.avgSubToReviewMs !== null) {
      turnaroundDurations.push(metrics.avgSubToReviewMs);
    }
  }

  const firstTimeApprovalRate =
    totalApproved > 0 ? Math.round((firstTimeApprovedCount / totalApproved) * 100) : null;

  const avgTurnaroundMs =
    turnaroundDurations.length > 0
      ? Math.round(turnaroundDurations.reduce((a, b) => a + b, 0) / turnaroundDurations.length)
      : null;

  return {
    awaitingReview,
    underReview,
    reworkRequired,
    approvedThisMonth,
    totalApproved,
    firstTimeApprovalRate,
    avgTurnaroundMs,
    avgTurnaroundStr: formatDurationMs(avgTurnaroundMs)
  };
};

/**
 * Evaluates pending review SLA reminders without sending duplicate notifications.
 */
export const evaluateReviewSlaReminders = (
  tasks = [],
  reviewSlaHours = DEFAULT_REVIEW_SLA_HOURS,
  nowMs = Date.now()
) => {
  const slaHours = Math.max(1, Number(reviewSlaHours || DEFAULT_REVIEW_SLA_HOURS));
  const pendingAlerts = [];

  for (const task of tasks) {
    if (!REVIEWABLE_STATUSES.includes(task.status)) continue;
    const norm = normalizeTaskReview(task);
    const subTimeStr = task.submitted_at || norm?.history?.slice(-1)[0]?.submitted_at;
    if (!subTimeStr) continue;

    const subMs = new Date(subTimeStr).getTime();
    if (Number.isNaN(subMs)) continue;

    const hoursWaiting = (nowMs - subMs) / (1000 * 60 * 60);
    if (hoursWaiting < slaHours) continue;

    const subNum = norm?.submission_count || 1;
    const key = `review_sla_${task.id}_sub${subNum}`;
    const sentKeys = new Set(norm?.sla_reminder_log?.sent_keys || []);
    if (sentKeys.has(key)) continue;

    const reviewer = norm?.current_reviewer || task.assigned_by || 'Lead';
    pendingAlerts.push({
      task,
      key,
      reviewer,
      hoursWaiting: Math.round(hoursWaiting * 10) / 10,
      title: `⏱️ Review Pending Beyond SLA (${Math.round(hoursWaiting)}h) — ${task.title}`,
      message: `Submission #${subNum} by ${task.employee_name || 'Employee'} has been awaiting review by ${reviewer} for ${Math.round(hoursWaiting)} hours (SLA: ${slaHours}h). <!--LEAD_ONLY:${reviewer}-->`
    });
  }

  return pendingAlerts;
};
