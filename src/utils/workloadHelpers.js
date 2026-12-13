import { isProfileDeactivated } from './accountStatus.js';
import { getTodayISTString, getDaysDiff, getEffectiveDeadlineStatus } from './complianceHelpers.js';
import { AUTHORIZED_REVIEWER_NAMES, REVIEWABLE_STATUSES, normalizeTaskReview } from './reviewHelpers.js';
import { isHrActor } from './notificationHelpers.js';

export const WORKLOAD_THRESHOLDS = {
  HIGH_TASK_COUNT: 6,
  HIGH_EST_HOURS: 40,
  HIGH_OVERDUE_COUNT: 2,
  MODERATE_TASK_COUNT: 3,
  MODERATE_EST_HOURS: 18,
  UPCOMING_WINDOW_DAYS: 7
};

/**
 * Distinguishes missing estimated hours (`null`) from explicit `0` hours.
 */
export const parseEstimatedHours = (task) => {
  if (!task || task.estimated_hours === undefined || task.estimated_hours === null || task.estimated_hours === '') {
    return null;
  }
  const n = Number(task.estimated_hours);
  if (Number.isNaN(n) || n < 0) return null;
  return n;
};

export const formatWorkloadHours = ({
  activeCount = 0,
  knownEstimatedHours = 0,
  tasksWithEstimateCount = 0,
  tasksMissingEstimateCount = 0
}) => {
  if (activeCount === 0) return '0h (no active tasks)';
  if (tasksWithEstimateCount === 0) return `Not estimated (${tasksMissingEstimateCount} missing)`;
  const base = `${Math.round(knownEstimatedHours * 10) / 10}h`;
  if (tasksMissingEstimateCount > 0) {
    return `${base} (+${tasksMissingEstimateCount} unestimated)`;
  }
  return base;
};

export const classifyWorkloadLevel = ({
  activeCount = 0,
  knownEstimatedHours = 0,
  overdueCount = 0
}) => {
  if (activeCount === 0) {
    return {
      key: 'idle',
      label: 'Open Capacity',
      color: '#059669',
      bg: '#ecfdf5',
      border: '#a7f3d0',
      isHigh: false,
      hasCapacity: true
    };
  }
  if (
    activeCount >= WORKLOAD_THRESHOLDS.HIGH_TASK_COUNT ||
    knownEstimatedHours >= WORKLOAD_THRESHOLDS.HIGH_EST_HOURS ||
    overdueCount >= WORKLOAD_THRESHOLDS.HIGH_OVERDUE_COUNT
  ) {
    return {
      key: 'high',
      label: 'High Workload',
      color: '#dc2626',
      bg: '#fef2f2',
      border: '#fecaca',
      isHigh: true,
      hasCapacity: false
    };
  }
  if (
    activeCount >= WORKLOAD_THRESHOLDS.MODERATE_TASK_COUNT ||
    knownEstimatedHours >= WORKLOAD_THRESHOLDS.MODERATE_EST_HOURS
  ) {
    return {
      key: 'moderate',
      label: 'Balanced Load',
      color: '#b45309',
      bg: '#fffbeb',
      border: '#fde68a',
      isHigh: false,
      hasCapacity: false
    };
  }
  return {
    key: 'available',
    label: 'Available Capacity',
    color: '#0369a1',
    bg: '#f0f9ff',
    border: '#bae6fd',
    isHigh: false,
    hasCapacity: true
  };
};

export const getTaskPrimaryLead = (task) => {
  if (!task) return 'Unassigned';
  const rev = normalizeTaskReview(task);
  return task.compliance?.reviewing_lead || rev?.current_reviewer || task.assigned_by || 'Task Lead';
};

export const getTaskInternalDeadlineStr = (task) => {
  const raw = task?.compliance?.internal_target_date || task?.due_date || '';
  return raw ? String(raw).slice(0, 10) : '';
};

/**
 * Computes active workload profile for a single employee from tasks.
 */
export const computeEmployeeWorkloadSummary = (
  employee,
  tasks = [],
  { todayStr = getTodayISTString(), upcomingWindowDays = WORKLOAD_THRESHOLDS.UPCOMING_WINDOW_DAYS } = {}
) => {
  const empId = employee?.id;
  const activeTasks = (tasks || []).filter(t => t && t.employee_id === empId && t.status !== 'completed');

  let assignedCount = 0;
  let inProgressCount = 0;
  let awaitingReviewCount = 0;
  let reworkRequiredCount = 0;
  let waitingClientDocsCount = 0;
  let upcomingDeadlinesCount = 0;
  let overdueCount = 0;

  let knownEstimatedHours = 0;
  let tasksWithEstimateCount = 0;
  let tasksMissingEstimateCount = 0;

  const upcomingList = [];
  const leadSet = new Set();

  for (const t of activeTasks) {
    const st = t.status || 'assigned';
    if (st === 'assigned') assignedCount += 1;
    else if (st === 'in_progress') inProgressCount += 1;
    else if (REVIEWABLE_STATUSES.includes(st)) awaitingReviewCount += 1;
    else if (st === 'rework_required') reworkRequiredCount += 1;
    else if (st === 'waiting_client_docs') waitingClientDocsCount += 1;

    leadSet.add(getTaskPrimaryLead(t));

    const hrs = parseEstimatedHours(t);
    if (hrs === null) {
      tasksMissingEstimateCount += 1;
    } else {
      tasksWithEstimateCount += 1;
      knownEstimatedHours += hrs;
    }

    const eff = getEffectiveDeadlineStatus(t, todayStr);
    if (eff.isOverdue) {
      overdueCount += 1;
    } else {
      const dueStr = getTaskInternalDeadlineStr(t);
      const daysLeft = getDaysDiff(dueStr, todayStr);
      if (daysLeft !== null && daysLeft >= 0 && daysLeft <= upcomingWindowDays) {
        upcomingDeadlinesCount += 1;
        upcomingList.push({
          id: t.id,
          title: t.title,
          due_date: dueStr,
          daysLeft,
          status: st
        });
      }
    }
  }

  upcomingList.sort((a, b) => a.daysLeft - b.daysLeft);
  knownEstimatedHours = Math.round(knownEstimatedHours * 10) / 10;

  const level = classifyWorkloadLevel({
    activeCount: activeTasks.length,
    knownEstimatedHours,
    overdueCount
  });

  const hoursLabel = formatWorkloadHours({
    activeCount: activeTasks.length,
    knownEstimatedHours,
    tasksWithEstimateCount,
    tasksMissingEstimateCount
  });

  return {
    employee_id: empId,
    employee_name: employee?.full_name || 'Employee',
    employee_code: employee?.short_code || '',
    position: employee?.position || 'Associate',
    leads: Array.from(leadSet),
    activeCount: activeTasks.length,
    assignedCount,
    inProgressCount,
    awaitingReviewCount,
    reworkRequiredCount,
    waitingClientDocsCount,
    upcomingDeadlinesCount,
    upcomingTasks: upcomingList,
    overdueCount,
    knownEstimatedHours,
    tasksWithEstimateCount,
    tasksMissingEstimateCount,
    hoursLabel,
    level,
    activeTasks
  };
};

/**
 * Full Workload Radar computation for Lead & HR Firm-Wide Dashboards.
 */
export const computeWorkloadRadarData = ({
  employees = [],
  performanceTasks = [],
  mergedComplianceItems = [],
  filters = {},
  actor = null,
  isHrFirmWide = false,
  todayStr = getTodayISTString()
} = {}) => {
  const {
    lead = 'all',
    employee = 'all',
    category = 'all',
    dateFrom = '',
    dateTo = '',
    workloadLevel = 'all',
    scopeMode = isHrFirmWide || isHrActor(actor) ? 'firm_wide' : 'my_scope'
  } = filters || {};

  const actorNameLower = String(actor?.name || actor?.username || '').toLowerCase().trim();
  const restrictToLeadScope = !isHrFirmWide && !isHrActor(actor) && scopeMode === 'my_scope' && actorNameLower;

  const eligibleEmployees = (employees || []).filter(
    e => e && e.role !== 'hr' && e.role !== 'announcement' && !isProfileDeactivated(e)
  );

  // Deduplicate tasks and apply filters
  const taskMap = new Map();
  for (const t of performanceTasks || []) {
    if (!t) continue;
    const key = t.id || t.doc_id;
    if (key && !taskMap.has(key)) taskMap.set(key, t);
  }
  const allTasks = Array.from(taskMap.values());

  const categoriesSet = new Set();
  const leadsSet = new Set(AUTHORIZED_REVIEWER_NAMES);

  const filteredTasks = allTasks.filter(t => {
    const cat = t.compliance?.category || t.category || 'General';
    categoriesSet.add(cat);
    const taskLead = getTaskPrimaryLead(t);
    leadsSet.add(taskLead);

    if (restrictToLeadScope) {
      const rev = normalizeTaskReview(t);
      const leadBlob = `${t.assigned_by || ''} ${rev?.current_reviewer || ''} ${t.compliance?.reviewing_lead || ''}`.toLowerCase();
      if (!leadBlob.includes(actorNameLower)) return false;
    }

    if (lead !== 'all') {
      const rev = normalizeTaskReview(t);
      const leadBlob = `${t.assigned_by || ''} ${rev?.current_reviewer || ''} ${t.compliance?.reviewing_lead || ''}`.toLowerCase();
      if (!leadBlob.includes(String(lead).toLowerCase())) return false;
    }

    if (category !== 'all' && cat !== category) return false;

    const dueStr = getTaskInternalDeadlineStr(t);
    if (dateFrom && dueStr && dueStr < dateFrom) return false;
    if (dateTo && dueStr && dueStr > dateTo) return false;

    return true;
  });

  // Compute per-employee workloads
  let employeeWorkloads = eligibleEmployees
    .filter(emp => employee === 'all' || emp.id === employee)
    .map(emp => computeEmployeeWorkloadSummary(emp, filteredTasks, { todayStr }));

  // If restricted to lead scope or filtered by specific lead/category, keep employees with matching tasks (unless HR firm-wide shows full team capacity)
  if (lead !== 'all' || category !== 'all' || (restrictToLeadScope && !isHrFirmWide)) {
    // Still keep all eligible employees if explicit employee filter was selected, or show matching + capacity
    if (lead !== 'all' || category !== 'all') {
      employeeWorkloads = employeeWorkloads.filter(w => w.activeCount > 0 || employee === w.employee_id);
    }
  }

  if (workloadLevel !== 'all') {
    employeeWorkloads = employeeWorkloads.filter(w => w.level.key === workloadLevel);
  }

  // Sort: Overloaded first, then by overdue count, then active count desc
  const levelPriority = { high: 0, moderate: 1, available: 2, idle: 3 };
  employeeWorkloads.sort((a, b) => {
    const lp = (levelPriority[a.level.key] ?? 4) - (levelPriority[b.level.key] ?? 4);
    if (lp !== 0) return lp;
    if (b.overdueCount !== a.overdueCount) return b.overdueCount - a.overdueCount;
    return b.activeCount - a.activeCount;
  });

  // Firm / Team Aggregates from active filtered tasks
  const activeFilteredTasks = filteredTasks.filter(t => t.status !== 'completed');
  let awaitingReviewCount = 0;
  let overdueTasksCount = 0;
  let blockedClientDocsCount = 0;
  let totalKnownHours = 0;
  let missingEstimateTaskCount = 0;

  const byLeadMap = new Map();
  const byCategoryMap = new Map();

  for (const t of activeFilteredTasks) {
    const st = t.status || 'assigned';
    const eff = getEffectiveDeadlineStatus(t, todayStr);
    const isAwaiting = REVIEWABLE_STATUSES.includes(st);
    const isBlocked = st === 'waiting_client_docs';
    const hrs = parseEstimatedHours(t);

    if (isAwaiting) awaitingReviewCount += 1;
    if (eff.isOverdue) overdueTasksCount += 1;
    if (isBlocked) blockedClientDocsCount += 1;
    if (hrs === null) missingEstimateTaskCount += 1;
    else totalKnownHours += hrs;

    const leadKey = getTaskPrimaryLead(t);
    if (!byLeadMap.has(leadKey)) {
      byLeadMap.set(leadKey, { lead: leadKey, active: 0, overdue: 0, awaiting_review: 0, known_hours: 0, missing_est: 0 });
    }
    const lr = byLeadMap.get(leadKey);
    lr.active += 1;
    if (eff.isOverdue) lr.overdue += 1;
    if (isAwaiting) lr.awaiting_review += 1;
    if (hrs === null) lr.missing_est += 1;
    else lr.known_hours = Math.round((lr.known_hours + hrs) * 10) / 10;

    const catKey = t.compliance?.category || t.category || 'General';
    if (!byCategoryMap.has(catKey)) {
      byCategoryMap.set(catKey, { category: catKey, active: 0, overdue: 0, awaiting_review: 0, known_hours: 0, missing_est: 0 });
    }
    const cr = byCategoryMap.get(catKey);
    cr.active += 1;
    if (eff.isOverdue) cr.overdue += 1;
    if (isAwaiting) cr.awaiting_review += 1;
    if (hrs === null) cr.missing_est += 1;
    else cr.known_hours = Math.round((cr.known_hours + hrs) * 10) / 10;
  }

  const complianceDueSoonCount = (mergedComplianceItems || []).filter(item => {
    const eff = getEffectiveDeadlineStatus(item, todayStr);
    return !eff.isCompleted && (eff.isOverdue || eff.isDueWithin15);
  }).length;

  const highWorkloadCount = employeeWorkloads.filter(w => w.level.key === 'high').length;
  const availableCapacityCount = employeeWorkloads.filter(w => w.level.hasCapacity).length;

  return {
    employeeWorkloads,
    firmMetrics: {
      totalActiveTasks: activeFilteredTasks.length,
      highWorkloadCount,
      availableCapacityCount,
      overdueTasksCount,
      awaitingReviewCount,
      blockedClientDocsCount,
      complianceDueSoonCount,
      totalKnownHours: Math.round(totalKnownHours * 10) / 10,
      missingEstimateTaskCount
    },
    byLead: Array.from(byLeadMap.values()).sort((a, b) => b.active - a.active),
    byCategory: Array.from(byCategoryMap.values()).sort((a, b) => b.active - a.active),
    availableCategories: Array.from(categoriesSet).sort(),
    availableLeads: Array.from(leadsSet).sort()
  };
};
