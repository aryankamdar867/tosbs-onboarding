/**
 * Default configurable Compliance Categories & Subcategories for TOSBS Advisors.
 * Authorized admins/leads can add or edit categories and subcategories via ComplianceConfigModal.
 */
export const DEFAULT_COMPLIANCE_CATEGORIES = [
  {
    id: 'cat_gst',
    name: 'GST',
    color: '#3b82f6',
    subcategories: [
      'GSTR-1',
      'GSTR-3B',
      'GSTR-9',
      'GSTR-9C',
      'GST Reconciliation',
      'ITC Reconciliation',
      'Other GST Compliance'
    ]
  },
  {
    id: 'cat_income_tax',
    name: 'Income Tax',
    color: '#8b5cf6',
    subcategories: [
      'ITR Preparation',
      'ITR Filing',
      'Advance Tax',
      'Tax Computation',
      'Tax Notice Response',
      'Other Income Tax Work'
    ]
  },
  {
    id: 'cat_tds',
    name: 'TDS',
    color: '#10b981',
    subcategories: [
      'TDS Payment',
      'TDS Return Preparation',
      'TDS Return Filing',
      'Form 16 / Form 16A',
      'TDS Reconciliation',
      'Other TDS Compliance'
    ]
  },
  {
    id: 'cat_audit',
    name: 'Audit',
    color: '#f59e0b',
    subcategories: [
      'Tax Audit',
      'Statutory Audit',
      'Internal Audit',
      'Audit Documentation',
      'Audit Report',
      'Other Audit Work'
    ]
  },
  {
    id: 'cat_other',
    name: 'Other Compliance',
    color: '#ec4899',
    subcategories: [
      'ROC / MCA Filing',
      'MSME Compliance',
      'PF / ESIC / PT Compliance',
      'Other Regulatory Compliance'
    ]
  }
];

export const DEFAULT_REMINDER_SETTINGS = {
  enabled: true,
  task_days_before: [3, 1],
  internal_days_before: [7, 3, 1],
  statutory_days_before: [15, 7, 3, 1],
  overdue_max_reminders: 3,
  overdue_interval_days: 3,
  review_sla_hours: 48,
  rework_followup_hours: 48,
  notify_on_assignment: true,
  notify_on_deadline_change: true,
  notify_on_submission_approval: true
};

export const REVIEWING_LEADS = ['Amar', 'Ruchi', 'Riya', 'HR Admin'];

export const getTodayISTString = () => {
  try {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  } catch {
    return new Date().toISOString().split('T')[0];
  }
};

export const getFinancialYearOptions = () => [
  'FY 2023-24',
  'FY 2024-25',
  'FY 2025-26',
  'FY 2026-27',
  'FY 2027-28'
];

export const getAssessmentYearOptions = () => [
  'N/A',
  'AY 2024-25',
  'AY 2025-26',
  'AY 2026-27',
  'AY 2027-28',
  'AY 2028-29'
];

/**
 * Computes integer day difference: targetDateStr - baseDateStr (negative = past/overdue).
 */
export const getDaysDiff = (targetDateStr, baseDateStr = getTodayISTString()) => {
  if (!targetDateStr) return null;
  const cleanTarget = String(targetDateStr).split('T')[0];
  const cleanBase = String(baseDateStr).split('T')[0];
  const tMs = Date.parse(`${cleanTarget}T00:00:00Z`);
  const bMs = Date.parse(`${cleanBase}T00:00:00Z`);
  if (Number.isNaN(tMs) || Number.isNaN(bMs)) return null;
  return Math.round((tMs - bMs) / (1000 * 60 * 60 * 24));
};

export const formatDisplayDate = (dateStr) => {
  if (!dateStr) return '—';
  const clean = String(dateStr).split('T')[0];
  const parsed = new Date(`${clean}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
};

/**
 * Evaluates statutory & internal deadline urgency cleanly without ever modifying dates.
 */
export const getEffectiveDeadlineStatus = (item, todayStr = getTodayISTString()) => {
  const status = item?.task_status || item?.status || 'unassigned';
  const comp = item?.compliance || item || {};
  const statutoryDate = comp.statutory_due_date || null;
  const internalDate = comp.internal_target_date || item?.due_date || null;

  const daysToStatutory = getDaysDiff(statutoryDate, todayStr);
  const daysToInternal = getDaysDiff(internalDate, todayStr);

  const isCompleted = status === 'completed';
  const isBlockedClient = status === 'waiting_client_docs';
  const isAwaitingReview = status === 'submitted';

  // Determine earliest relevant active date for upcoming/due-soon classification
  // When internal SLA is paused due to client delay, still evaluate statutory due date urgency
  const activeDiffs = [
    daysToStatutory,
    !isBlockedClient ? daysToInternal : null
  ].filter(d => d !== null);
  const minDiff = activeDiffs.length > 0 ? Math.min(...activeDiffs) : null;

  const isStatutoryOverdue = !isCompleted && daysToStatutory !== null && daysToStatutory < 0;
  const isInternalOverdue = !isCompleted && !isBlockedClient && daysToInternal !== null && daysToInternal < 0;
  const isOverdue = isStatutoryOverdue || isInternalOverdue;

  const isDueWithin7 = !isCompleted && minDiff !== null && minDiff >= 0 && minDiff <= 7;
  const isDueWithin15 = !isCompleted && minDiff !== null && minDiff >= 0 && minDiff <= 15;

  let urgencyBucket = 'upcoming';
  if (isCompleted) urgencyBucket = 'completed';
  else if (isOverdue) urgencyBucket = 'overdue';
  else if (isBlockedClient) urgencyBucket = 'blocked_client';
  else if (isAwaitingReview) urgencyBucket = 'awaiting_review';
  else if (isDueWithin7) urgencyBucket = 'due_soon_7';
  else if (isDueWithin15) urgencyBucket = 'due_soon_15';

  return {
    status,
    urgencyBucket,
    daysToStatutory,
    daysToInternal,
    minDiff,
    isCompleted,
    isBlockedClient,
    isAwaitingReview,
    isStatutoryOverdue,
    isInternalOverdue,
    isOverdue,
    isDueWithin7,
    isDueWithin15
  };
};

/**
 * Safely combines compliance_calendar_entry items and compliance-tagged performance_task items
 * without duplicating linked entries.
 */
export const mergeCalendarAndTasks = (calendarEntries = [], performanceTasks = []) => {
  const taskById = new Map();
  const taskByCalId = new Map();

  for (const t of performanceTasks) {
    if (t.id) taskById.set(t.id, t);
    if (t.compliance?.calendar_entry_id) {
      taskByCalId.set(t.compliance.calendar_entry_id, t);
    }
  }

  const usedTaskIds = new Set();
  const merged = [];

  for (const entry of calendarEntries) {
    const linkedTask =
      (entry.linked_task_id && taskById.get(entry.linked_task_id)) ||
      taskByCalId.get(entry.id) ||
      null;

    if (linkedTask) {
      usedTaskIds.add(linkedTask.id);
    }

    const compMeta = linkedTask?.compliance
      ? {
          ...entry,
          ...linkedTask.compliance,
          // Keep calendar's statutory/internal dates & history as canonical calendar record,
          // while also exposing whether task differs
          calendar_statutory_due_date: entry.statutory_due_date,
          calendar_internal_target_date: entry.internal_target_date,
          task_statutory_due_date: linkedTask.compliance.statutory_due_date,
          task_internal_target_date: linkedTask.compliance.internal_target_date,
          statutory_due_date: entry.statutory_due_date || linkedTask.compliance.statutory_due_date,
          internal_target_date: entry.internal_target_date || linkedTask.compliance.internal_target_date,
          deadline_history:
            Array.isArray(entry.deadline_history) && entry.deadline_history.length >= (linkedTask.compliance.deadline_history?.length || 0)
              ? entry.deadline_history
              : (linkedTask.compliance.deadline_history || [])
        }
      : entry;

    merged.push({
      id: entry.id,
      calendar_doc_id: entry.doc_id || null,
      calendar_entry: entry,
      linked_task: linkedTask,
      linked_task_id: linkedTask?.id || entry.linked_task_id || null,
      compliance_name: entry.compliance_name || linkedTask?.title || `${compMeta.subcategory || compMeta.category} — ${compMeta.client_name}`,
      client_name: compMeta.client_name || entry.client_name || 'Client',
      category: compMeta.category || 'Other Compliance',
      subcategory: compMeta.subcategory || '',
      financial_year: compMeta.financial_year || '',
      assessment_year: compMeta.assessment_year || 'N/A',
      statutory_due_date: compMeta.statutory_due_date || '',
      statutory_date_source: compMeta.statutory_date_source || 'manual',
      statutory_source_ref: compMeta.statutory_source_ref || '',
      internal_target_date: compMeta.internal_target_date || linkedTask?.due_date || '',
      assigned_employee_id: linkedTask?.employee_id || entry.assigned_employee_id || '',
      assigned_employee_name: linkedTask?.employee_name || entry.assigned_employee_name || 'Unassigned',
      assigned_employee_code: linkedTask?.employee_code || entry.assigned_employee_code || '',
      reviewing_lead: compMeta.reviewing_lead || linkedTask?.assigned_by || entry.reviewing_lead || 'Task Lead',
      priority: linkedTask?.priority || entry.priority || 'High',
      estimated_hours: linkedTask?.estimated_hours || entry.estimated_hours || '',
      description: linkedTask?.description || entry.description || '',
      required_docs_checklist: compMeta.required_docs_checklist || entry.required_docs_checklist || [],
      deadline_history: compMeta.deadline_history || [],
      task_status: linkedTask ? linkedTask.status : 'unassigned',
      client_delay: linkedTask?.client_delay || null,
      scorecard: linkedTask?.scorecard || null,
      created_by: entry.created_by || linkedTask?.assigned_by || 'Admin',
      created_at: entry.created_at || linkedTask?.assigned_at || '',
      updated_at: entry.updated_at || linkedTask?.updated_at || ''
    });
  }

  // Also include any compliance-tagged performance_task that does not have a separate calendar entry doc
  for (const t of performanceTasks) {
    if (!t.is_compliance && !t.compliance) continue;
    if (usedTaskIds.has(t.id)) continue;

    const c = t.compliance || {};
    merged.push({
      id: c.calendar_entry_id || t.id,
      calendar_doc_id: null,
      calendar_entry: null,
      linked_task: t,
      linked_task_id: t.id,
      compliance_name: t.title,
      client_name: c.client_name || 'Client',
      category: c.category || t.category || 'Other Compliance',
      subcategory: c.subcategory || '',
      financial_year: c.financial_year || '',
      assessment_year: c.assessment_year || 'N/A',
      statutory_due_date: c.statutory_due_date || '',
      statutory_date_source: c.statutory_date_source || 'manual',
      statutory_source_ref: c.statutory_source_ref || '',
      internal_target_date: c.internal_target_date || t.due_date || '',
      assigned_employee_id: t.employee_id || '',
      assigned_employee_name: t.employee_name || 'Employee',
      assigned_employee_code: t.employee_code || '',
      reviewing_lead: c.reviewing_lead || t.assigned_by || 'Task Lead',
      priority: t.priority || 'High',
      estimated_hours: t.estimated_hours || '',
      description: t.description || '',
      required_docs_checklist: c.required_docs_checklist || [],
      deadline_history: c.deadline_history || [],
      task_status: t.status || 'assigned',
      client_delay: t.client_delay || null,
      scorecard: t.scorecard || null,
      created_by: c.created_by || t.assigned_by || 'Admin',
      created_at: t.assigned_at || '',
      updated_at: t.updated_at || ''
    });
  }

  // Sort chronologically by earliest upcoming statutory/internal date
  merged.sort((a, b) => {
    const da = a.statutory_due_date || a.internal_target_date || '9999-12-31';
    const db = b.statutory_due_date || b.internal_target_date || '9999-12-31';
    return da.localeCompare(db);
  });

  return merged;
};

/**
 * Evaluates pending compliance reminders without sending duplicates or infinite overdue alerts.
 */
export const evaluateComplianceReminders = (
  mergedItems = [],
  reminderSettings = DEFAULT_REMINDER_SETTINGS,
  todayStr = getTodayISTString()
) => {
  if (!reminderSettings?.enabled) return [];

  const internalDays = Array.isArray(reminderSettings.internal_days_before)
    ? reminderSettings.internal_days_before.map(Number).filter(n => !Number.isNaN(n) && n >= 0)
    : [7, 3, 1];

  const statutoryDays = Array.isArray(reminderSettings.statutory_days_before)
    ? reminderSettings.statutory_days_before.map(Number).filter(n => !Number.isNaN(n) && n >= 0)
    : [15, 7, 3, 1];

  const maxOverdue = Math.max(0, Number(reminderSettings.overdue_max_reminders ?? 3));
  const overdueInterval = Math.max(1, Number(reminderSettings.overdue_interval_days ?? 3));

  const pendingNotifications = [];

  for (const item of mergedItems) {
    const task = item.linked_task;
    if (!task || !task.employee_id) continue;
    if (task.status === 'completed' || task.status === 'submitted') continue;

    const reminderLog = task.compliance?.reminder_log || { sent_keys: [], overdue_count: 0, last_overdue_date: null };
    const sentKeys = new Set(reminderLog.sent_keys || []);
    const eff = getEffectiveDeadlineStatus(item, todayStr);

    // 1. Upcoming internal deadline reminders (skip if client-blocked)
    if (!eff.isBlockedClient && eff.daysToInternal !== null && eff.daysToInternal >= 0) {
      for (const threshold of internalDays) {
        if (eff.daysToInternal <= threshold && eff.daysToInternal >= 0) {
          const key = `internal_${task.id}_${item.internal_target_date}_d${threshold}`;
          if (!sentKeys.has(key)) {
            pendingNotifications.push({
              task,
              key,
              kind: 'internal_upcoming',
              employee_id: task.employee_id,
              title: `📅 Internal Target Reminder — ${item.client_name}`,
              message: `Compliance task "${item.compliance_name}" (${item.category}${item.subcategory ? ' / ' + item.subcategory : ''}) has an internal target date on ${formatDisplayDate(item.internal_target_date)} (${eff.daysToInternal === 0 ? 'Due Today' : `${eff.daysToInternal} day(s) left`}).`
            });
            break; // Send at most one threshold notification per check
          }
        }
      }
    }

    // 2. Upcoming statutory deadline reminders (always warn even if client-blocked so statutory due date isn't hidden)
    if (eff.daysToStatutory !== null && eff.daysToStatutory >= 0) {
      for (const threshold of statutoryDays) {
        if (eff.daysToStatutory <= threshold && eff.daysToStatutory >= 0) {
          const key = `statutory_${task.id}_${item.statutory_due_date}_d${threshold}`;
          if (!sentKeys.has(key)) {
            pendingNotifications.push({
              task,
              key,
              kind: 'statutory_upcoming',
              employee_id: task.employee_id,
              title: `⚖️ Statutory Deadline Approaching — ${item.client_name}`,
              message: `Statutory due date for "${item.compliance_name}" (${item.category}) is ${formatDisplayDate(item.statutory_due_date)} (${eff.daysToStatutory === 0 ? 'Due Today' : `${eff.daysToStatutory} day(s) remaining`}).`
            });
            break;
          }
        }
      }
    }

    // 3. Overdue compliance reminder (strictly capped by maxOverdue and spaced by overdueInterval)
    if (eff.isOverdue && maxOverdue > 0) {
      const currentOverdueCount = Number(reminderLog.overdue_count || 0);
      if (currentOverdueCount < maxOverdue) {
        const daysSinceLast = reminderLog.last_overdue_date
          ? Math.abs(getDaysDiff(todayStr, reminderLog.last_overdue_date) || 0)
          : overdueInterval;

        if (!reminderLog.last_overdue_date || daysSinceLast >= overdueInterval) {
          const nextNum = currentOverdueCount + 1;
          const key = `overdue_${task.id}_${item.statutory_due_date || item.internal_target_date}_${nextNum}`;
          if (!sentKeys.has(key)) {
            pendingNotifications.push({
              task,
              key,
              kind: 'overdue',
              overdueNum: nextNum,
              employee_id: task.employee_id,
              title: `🚨 Overdue Compliance Alert (${nextNum}/${maxOverdue}) — ${item.client_name}`,
              message: `Compliance task "${item.compliance_name}" is overdue! Statutory date: ${formatDisplayDate(item.statutory_due_date)} | Internal target: ${formatDisplayDate(item.internal_target_date)}. Reviewing Lead: ${item.reviewing_lead}.`
            });
          }
        }
      }
    }
  }

  return pendingNotifications;
};

/**
 * Builds summary tables for Compliance Reporting & Excel Export.
 */
export const buildComplianceReportData = (items = [], todayStr = getTodayISTString()) => {
  const categoryMap = new Map();
  const employeeMap = new Map();
  const clientMap = new Map();
  const monthMap = new Map();
  const pendingAndOverdue = [];

  for (const item of items) {
    const eff = getEffectiveDeadlineStatus(item, todayStr);

    // Category stats
    const cat = item.category || 'Other Compliance';
    if (!categoryMap.has(cat)) {
      categoryMap.set(cat, { category: cat, total: 0, completed: 0, active: 0, overdue: 0, blocked: 0, awaiting_review: 0 });
    }
    const cRow = categoryMap.get(cat);
    cRow.total += 1;
    if (eff.isCompleted) cRow.completed += 1;
    else {
      cRow.active += 1;
      if (eff.isOverdue) cRow.overdue += 1;
      if (eff.isBlockedClient) cRow.blocked += 1;
      if (eff.isAwaitingReview) cRow.awaiting_review += 1;
    }

    // Employee allocation stats
    const empName = item.assigned_employee_name || 'Unassigned';
    if (!employeeMap.has(empName)) {
      employeeMap.set(empName, {
        employee: empName,
        code: item.assigned_employee_code || '',
        total: 0,
        completed: 0,
        in_progress: 0,
        blocked: 0,
        overdue: 0
      });
    }
    const eRow = employeeMap.get(empName);
    eRow.total += 1;
    if (eff.isCompleted) eRow.completed += 1;
    else {
      eRow.in_progress += 1;
      if (eff.isBlockedClient) eRow.blocked += 1;
      if (eff.isOverdue) eRow.overdue += 1;
    }

    // Client pending stats
    const client = item.client_name || 'Unspecified Client';
    if (!clientMap.has(client)) {
      clientMap.set(client, { client, total: 0, pending: 0, overdue: 0, completed: 0, categories: new Set() });
    }
    const clRow = clientMap.get(client);
    clRow.total += 1;
    clRow.categories.add(cat);
    if (eff.isCompleted) clRow.completed += 1;
    else {
      clRow.pending += 1;
      if (eff.isOverdue) clRow.overdue += 1;
    }

    // Monthly summary (by statutory due date month, fallback internal target month)
    const refDate = item.statutory_due_date || item.internal_target_date || '';
    const monthKey = refDate ? refDate.slice(0, 7) : 'No Date';
    if (!monthMap.has(monthKey)) {
      monthMap.set(monthKey, { month: monthKey, total: 0, completed: 0, pending: 0, overdue: 0 });
    }
    const mRow = monthMap.get(monthKey);
    mRow.total += 1;
    if (eff.isCompleted) mRow.completed += 1;
    else {
      mRow.pending += 1;
      if (eff.isOverdue) mRow.overdue += 1;
    }

    if (!eff.isCompleted) {
      pendingAndOverdue.push({ ...item, _eff: eff });
    }
  }

  pendingAndOverdue.sort((a, b) => {
    if (a._eff.isOverdue !== b._eff.isOverdue) return a._eff.isOverdue ? -1 : 1;
    const da = a.statutory_due_date || a.internal_target_date || '9999-12-31';
    const db = b.statutory_due_date || b.internal_target_date || '9999-12-31';
    return da.localeCompare(db);
  });

  const categorySummary = Array.from(categoryMap.values()).map(r => ({
    ...r,
    completionPct: r.total > 0 ? Math.round((r.completed / r.total) * 100) : 0
  }));

  const employeeAllocation = Array.from(employeeMap.values()).sort((a, b) => b.total - a.total);

  const clientPending = Array.from(clientMap.values())
    .map(c => ({ ...c, categories: Array.from(c.categories).join(', ') }))
    .filter(c => c.pending > 0)
    .sort((a, b) => b.overdue - a.overdue || b.pending - a.pending);

  const monthlySummary = Array.from(monthMap.values()).sort((a, b) => a.month.localeCompare(b.month));

  return {
    categorySummary,
    employeeAllocation,
    clientPending,
    monthlySummary,
    pendingAndOverdue
  };
};
