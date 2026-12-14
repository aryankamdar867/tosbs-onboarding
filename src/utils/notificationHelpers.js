import {
  DEFAULT_REMINDER_SETTINGS,
  getTodayISTString,
  getDaysDiff,
  formatDisplayDate,
  evaluateComplianceReminders
} from './complianceHelpers.js';
import {
  AUTHORIZED_REVIEWER_NAMES,
  evaluateReviewSlaReminders,
  normalizeTaskReview
} from './reviewHelpers.js';

export const NOTIFICATION_EVENTS = {
  // Task events
  TASK_ASSIGNED: 'task_assigned',
  TASK_REASSIGNED: 'task_reassigned',
  TASK_DUE_APPROACHING: 'task_due_approaching',
  TASK_OVERDUE: 'task_overdue',
  TASK_SUBMITTED: 'task_submitted',
  REWORK_REQUESTED: 'rework_requested',
  TASK_RESUBMITTED: 'task_resubmitted',
  TASK_APPROVED: 'task_approved',
  // Client-document events
  CLIENT_DELAY_REPORTED: 'client_delay_reported',
  CLIENT_FOLLOWUP_RECORDED: 'client_followup_recorded',
  CLIENT_DOCS_RECEIVED: 'client_docs_received',
  // Compliance events
  COMPLIANCE_STATUTORY_UPCOMING: 'compliance_statutory_upcoming',
  COMPLIANCE_OVERDUE: 'compliance_overdue',
  COMPLIANCE_DEADLINE_MODIFIED: 'compliance_deadline_modified',
  COMPLIANCE_SUBMITTED: 'compliance_submitted',
  COMPLIANCE_APPROVED: 'compliance_approved',
  // Review & rework SLA reminders
  REVIEW_SLA_PENDING: 'review_sla_pending',
  REWORK_RESUBMISSION_PENDING: 'rework_resubmission_pending',
  // Monthly reports
  MONTHLY_REPORT_GENERATED: 'monthly_report_generated',
  MONTHLY_REPORT_FINALIZED: 'monthly_report_finalized',
  MONTHLY_REPORT_FEEDBACK_ADDED: 'monthly_report_feedback_added'
};

export const NOTIFICATION_FILTER_TABS = [
  { id: 'all', label: 'All' },
  { id: 'unread', label: 'Unread' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'compliance', label: 'Compliance' },
  { id: 'reports', label: 'Reports' }
];

// Critical events cannot be silently disabled by non-critical preference toggles
export const CRITICAL_NOTIFICATION_EVENTS = new Set([
  NOTIFICATION_EVENTS.TASK_OVERDUE,
  NOTIFICATION_EVENTS.COMPLIANCE_OVERDUE,
  NOTIFICATION_EVENTS.COMPLIANCE_STATUTORY_UPCOMING,
  NOTIFICATION_EVENTS.REWORK_REQUESTED,
  NOTIFICATION_EVENTS.REWORK_RESUBMISSION_PENDING,
  NOTIFICATION_EVENTS.REVIEW_SLA_PENDING
]);

export const DEFAULT_NOTIFICATION_PREFS = {
  task_assignment: true,
  deadline_reminders: true,
  compliance_reminders: true,
  review_notifications: true,
  monthly_report_notifications: true
};

const P5_META_REGEX = /\s*<!--P5:(\{[\s\S]*?\})-->/;
const LEAD_ONLY_REGEX = /\s*<!--LEAD_ONLY:([^>]+)-->/;

/**
 * Formats timestamps consistently in Asia/Kolkata IST.
 */
export const formatNotificationTimeIST = (isoStr) => {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return (
      d.toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      }) + ' IST'
    );
  } catch {
    return d.toISOString();
  }
};

/**
 * Removes internal HTML comment tags and strips sensitive financial/PII patterns from previews.
 */
export const sanitizeNotificationPreview = (text = '') => {
  return String(text || '')
    .replace(P5_META_REGEX, '')
    .replace(LEAD_ONLY_REGEX, '')
    .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/g, '[ID REDACTED]')
    .replace(/\b\d{12}\b/g, '[NUMBER REDACTED]')
    .trim();
};

export const packNotificationMessage = (cleanText, meta = {}) => {
  const safeText = sanitizeNotificationPreview(cleanText);
  const compactMeta = {};
  if (meta.category) compactMeta.c = meta.category;
  if (meta.event_type) compactMeta.e = meta.event_type;
  if (meta.dedupe_key) compactMeta.k = meta.dedupe_key;
  if (meta.target_type) compactMeta.tt = meta.target_type;
  if (meta.target_id) compactMeta.ti = meta.target_id;
  if (meta.target_lead) compactMeta.tl = meta.target_lead;
  if (meta.recipient_scope) compactMeta.rs = meta.recipient_scope;
  if (meta.is_critical) compactMeta.cr = 1;

  const metaTag = Object.keys(compactMeta).length > 0 ? ` <!--P5:${JSON.stringify(compactMeta)}-->` : '';
  const leadTag =
    (meta.recipient_scope === 'lead' || meta.recipient_scope === 'hr') && meta.target_lead
      ? ` <!--LEAD_ONLY:${meta.target_lead}-->`
      : '';
  return `${safeText}${metaTag}${leadTag}`.trim();
};

export const parseNotificationMeta = (rawMessage = '') => {
  const raw = String(rawMessage || '');
  let parsed = {};
  const p5Match = raw.match(P5_META_REGEX);
  if (p5Match && p5Match[1]) {
    try {
      const m = JSON.parse(p5Match[1]);
      parsed = {
        category: m.c,
        event_type: m.e,
        dedupe_key: m.k,
        target_type: m.tt,
        target_id: m.ti,
        target_lead: m.tl,
        recipient_scope: m.rs,
        is_critical: Boolean(m.cr)
      };
    } catch {
      parsed = {};
    }
  }
  const leadMatch = raw.match(LEAD_ONLY_REGEX);
  if (leadMatch && leadMatch[1] && !parsed.target_lead) {
    parsed.target_lead = leadMatch[1].trim();
    if (!parsed.recipient_scope) parsed.recipient_scope = 'lead';
  }
  return parsed;
};

/**
 * Infers semantic filter bucket ('tasks' | 'compliance' | 'reports' | 'announcement')
 * cleanly even for legacy Phase 1-4 rows that lack explicit Phase 5 columns.
 */
export const inferNotificationCategory = (notif = {}, embedded = {}) => {
  const explicit = notif.category || embedded.category;
  if (explicit && ['tasks', 'compliance', 'reports', 'announcement', 'client_docs'].includes(explicit)) {
    return explicit === 'client_docs' ? 'tasks' : explicit;
  }
  if (notif.is_announcement) return 'announcement';

  const txt = `${notif.title || ''} ${notif.message || ''}`.toLowerCase();
  if (txt.includes('monthly performance report') || txt.includes('report card') || txt.includes('feedback added')) {
    return 'reports';
  }
  if (
    txt.includes('statutory') ||
    txt.includes('compliance') ||
    txt.includes('gstr') ||
    txt.includes('itr') ||
    txt.includes('tds')
  ) {
    return 'compliance';
  }
  if (
    txt.includes('task') ||
    txt.includes('rework') ||
    txt.includes('deliverable') ||
    txt.includes('resubmitted') ||
    txt.includes('client delay') ||
    txt.includes('client follow-up') ||
    txt.includes('reviewer') ||
    txt.includes('review pending')
  ) {
    return 'tasks';
  }
  return 'general';
};

/**
 * Produces a unified UI-safe notification object from either upgraded DB rows or legacy rows.
 */
export const normalizeNotificationRecord = (notif, readOverrideMap = {}) => {
  if (!notif) return null;
  const embedded = parseNotificationMeta(notif.message);
  const category = inferNotificationCategory(notif, embedded);
  const eventType = notif.event_type || embedded.event_type || null;
  const targetLead = notif.target_lead || embedded.target_lead || null;
  const recipientScope =
    notif.recipient_scope && notif.recipient_scope !== 'auto'
      ? notif.recipient_scope
      : embedded.recipient_scope || (notif.is_announcement ? 'all' : notif.employee_id ? 'employee' : 'lead');
  const id = notif.id || embedded.dedupe_key || `${notif.title}_${notif.created_at}`;
  const isRead = Boolean(notif.is_read) || Boolean(readOverrideMap[id]);
  const readAt = notif.read_at || (typeof readOverrideMap[id] === 'string' ? readOverrideMap[id] : null);

  return {
    ...notif,
    id,
    title: sanitizeNotificationPreview(notif.title || 'Notification'),
    clean_message: sanitizeNotificationPreview(notif.message || ''),
    category,
    event_type: eventType,
    dedupe_key: notif.dedupe_key || embedded.dedupe_key || null,
    target_type: notif.target_type || embedded.target_type || null,
    target_id: notif.target_id || embedded.target_id || null,
    target_lead: targetLead,
    recipient_scope: recipientScope,
    is_critical: Boolean(notif.is_critical || embedded.is_critical || (eventType && CRITICAL_NOTIFICATION_EVENTS.has(eventType))),
    is_read: isRead,
    read_at: readAt,
    formatted_time_ist: formatNotificationTimeIST(notif.created_at)
  };
};

export const isHrActor = (actor) => {
  if (!actor) return false;
  return (
    actor.id === 'hr' ||
    actor.role === 'admin' ||
    actor.role === 'hr' ||
    String(actor.name || '').toLowerCase() === 'hr admin'
  );
};

export const isLeadActor = (actor) => {
  if (!actor || isHrActor(actor)) return false;
  const nameLower = String(actor.name || actor.username || '').toLowerCase().trim();
  return (
    actor.role === 'lead' ||
    AUTHORIZED_REVIEWER_NAMES.some(n => {
      const c = n.toLowerCase();
      return c === nameLower || nameLower.includes(c);
    })
  );
};

/**
 * Role-based visibility enforcement for notifications.
 * - Employees see ONLY their own employee_id notifications (and non-lead broadcasts/announcements).
 * - Leads see notifications targeted to their name/scope or firm-wide general announcements.
 * - HR Admin sees all firm-wide notifications.
 */
export const isNotificationVisibleToActor = (rawNotif, actor, performanceTasks = []) => {
  if (!rawNotif || !actor) return false;
  const n = normalizeNotificationRecord(rawNotif);
  if (!n) return false;

  if (isHrActor(actor)) {
    return true;
  }

  if (isLeadActor(actor)) {
    const myName = String(actor.name || actor.username || '').toLowerCase().trim();
    if (n.is_announcement) return true;
    if (n.target_lead) {
      const tl = String(n.target_lead).toLowerCase();
      if (tl.includes(myName) || tl === 'lead' || tl === 'admin' || tl === 'task lead') return true;
      // Check if notification belongs to a task reviewed or assigned by this lead
      if (n.target_id) {
        const linkedTask = (performanceTasks || []).find(t => t.id === n.target_id || t.doc_id === n.target_id);
        if (linkedTask) {
          const rev = normalizeTaskReview(linkedTask);
          const owner = `${linkedTask.assigned_by || ''} ${rev?.current_reviewer || ''} ${linkedTask.compliance?.reviewing_lead || ''}`.toLowerCase();
          if (owner.includes(myName)) return true;
        }
      }
      return false;
    }
    // Generic lead/compliance notification with target_lead unspecified
    if (!n.employee_id || n.recipient_scope === 'lead') return true;
    // Also allow leads to see alerts for tasks they manage
    if (n.employee_id) {
      return (performanceTasks || []).some(t => {
        if (t.employee_id !== n.employee_id) return false;
        const rev = normalizeTaskReview(t);
        const owner = `${t.assigned_by || ''} ${rev?.current_reviewer || ''} ${t.compliance?.reviewing_lead || ''}`.toLowerCase();
        return owner.includes(myName);
      });
    }
    return false;
  }

  // Regular Employee strictly isolated to own employee_id or explicit non-lead announcement
  if (n.recipient_scope === 'lead' || n.recipient_scope === 'hr' || String(rawNotif.message || '').includes('<!--LEAD_ONLY:')) {
    return false;
  }
  if (n.employee_id) {
    return n.employee_id === actor.id;
  }
  return Boolean(n.is_announcement);
};

/**
 * Checks user notification preferences before dispatching non-critical notifications.
 * Critical operational alerts ALWAYS pass even if user muted optional categories.
 */
export const isNotificationAllowedByPrefs = (eventType, prefs = DEFAULT_NOTIFICATION_PREFS) => {
  if (!eventType || CRITICAL_NOTIFICATION_EVENTS.has(eventType)) {
    return true;
  }
  const p = { ...DEFAULT_NOTIFICATION_PREFS, ...(prefs || {}) };
  if ([NOTIFICATION_EVENTS.TASK_ASSIGNED, NOTIFICATION_EVENTS.TASK_REASSIGNED].includes(eventType)) {
    return p.task_assignment !== false;
  }
  if ([NOTIFICATION_EVENTS.TASK_DUE_APPROACHING].includes(eventType)) {
    return p.deadline_reminders !== false;
  }
  if (
    [
      NOTIFICATION_EVENTS.COMPLIANCE_DEADLINE_MODIFIED,
      NOTIFICATION_EVENTS.COMPLIANCE_SUBMITTED,
      NOTIFICATION_EVENTS.COMPLIANCE_APPROVED
    ].includes(eventType)
  ) {
    return p.compliance_reminders !== false;
  }
  if (
    [
      NOTIFICATION_EVENTS.TASK_SUBMITTED,
      NOTIFICATION_EVENTS.TASK_RESUBMITTED,
      NOTIFICATION_EVENTS.TASK_APPROVED,
      NOTIFICATION_EVENTS.CLIENT_DELAY_REPORTED,
      NOTIFICATION_EVENTS.CLIENT_FOLLOWUP_RECORDED,
      NOTIFICATION_EVENTS.CLIENT_DOCS_RECEIVED
    ].includes(eventType)
  ) {
    return p.review_notifications !== false;
  }
  if (
    [
      NOTIFICATION_EVENTS.MONTHLY_REPORT_GENERATED,
      NOTIFICATION_EVENTS.MONTHLY_REPORT_FINALIZED,
      NOTIFICATION_EVENTS.MONTHLY_REPORT_FEEDBACK_ADDED
    ].includes(eventType)
  ) {
    return p.monthly_report_notifications !== false;
  }
  return true;
};

/**
 * Validates whether an actor can safely navigate to the notification's target entity.
 */
export const validateNotificationTargetAccess = (rawNotif, actor, { tasks = [], monthlyReports = [] } = {}) => {
  if (!rawNotif || !actor) return { allowed: false, reason: 'Unauthenticated session.' };
  const n = normalizeNotificationRecord(rawNotif);
  if (!isNotificationVisibleToActor(rawNotif, actor, tasks)) {
    return { allowed: false, reason: 'Access restricted to authorized recipient.' };
  }

  const targetType = n.target_type || (n.category === 'reports' ? 'monthly_report' : n.category === 'compliance' ? 'compliance' : 'task');
  if (targetType === 'monthly_report' || n.category === 'reports') {
    const rep = (monthlyReports || []).find(r => r.report_id === n.target_id || (n.employee_id && r.employee_id === n.employee_id && n.target_id && r.month === n.target_id));
    if (!isHrActor(actor) && !isLeadActor(actor)) {
      if (rep && (rep.employee_id !== actor.id || rep.status !== 'finalized')) {
        return { allowed: false, reason: 'Draft monthly reports are private until finalized.' };
      }
    }
    return { allowed: true, targetType: 'monthly_report', report: rep || null, tab: 'monthly_reports' };
  }

  const matchedTask = n.target_id
    ? (tasks || []).find(t => t.id === n.target_id || t.doc_id === n.target_id)
    : null;

  if (matchedTask && !isHrActor(actor) && !isLeadActor(actor) && matchedTask.employee_id !== actor.id) {
    return { allowed: false, reason: 'Employees can only open their own assigned tasks.' };
  }

  return {
    allowed: true,
    targetType,
    task: matchedTask || null,
    tab: targetType === 'compliance' && (isHrActor(actor) || isLeadActor(actor)) ? 'compliance_calendar' : 'tasks'
  };
};

/**
 * Builds both the modern Phase 5 DB row and legacy-safe minimal fallback row.
 */
export const buildNotificationInsertPayloads = ({
  employee_id = null,
  title,
  message,
  is_announcement = false,
  category = 'general',
  event_type = null,
  dedupe_key = null,
  target_type = null,
  target_id = null,
  target_lead = null,
  recipient_scope = 'auto',
  is_critical = null,
  created_at = new Date().toISOString()
}) => {
  const critical =
    is_critical !== null
      ? Boolean(is_critical)
      : Boolean(event_type && CRITICAL_NOTIFICATION_EVENTS.has(event_type));
  const safeScope =
    recipient_scope !== 'auto'
      ? recipient_scope
      : is_announcement
      ? 'all'
      : employee_id
      ? 'employee'
      : 'lead';

  const packedMessage = packNotificationMessage(message, {
    category,
    event_type,
    dedupe_key,
    target_type,
    target_id,
    target_lead,
    recipient_scope: safeScope,
    is_critical: critical
  });

  const resolvedType = is_announcement ? 'announcement' : (category || 'tasks');

  const fullRow = {
    employee_id: employee_id || null,
    type: resolvedType,
    title: sanitizeNotificationPreview(title),
    message: packedMessage,
    is_announcement: Boolean(is_announcement),
    is_read: false,
    category,
    event_type,
    dedupe_key,
    target_type,
    target_id: target_id ? String(target_id) : null,
    target_lead: target_lead || null,
    recipient_scope: safeScope,
    is_critical: critical,
    created_at
  };

  const legacyFallbackRow = {
    employee_id: employee_id || null,
    type: resolvedType,
    title: sanitizeNotificationPreview(title),
    message: packedMessage,
    is_announcement: Boolean(is_announcement),
    created_at
  };

  return { fullRow, legacyFallbackRow };
};

/**
 * Inserts a Phase 5 notification safely with duplicate suppression (`dedupe_key`)
 * and automatic legacy schema fallback if Phase 5 SQL columns haven't been migrated yet.
 */
export const dispatchNotification = async (
  supabaseClient,
  params,
  { existingNotifications = [], recipientPrefs = null } = {}
) => {
  if (!supabaseClient) return { inserted: false, skipped: 'no_client' };

  if (params?.event_type && recipientPrefs && !isNotificationAllowedByPrefs(params.event_type, recipientPrefs)) {
    return { inserted: false, skipped: 'preference_disabled' };
  }

  const dedupeKey = params?.dedupe_key || null;
  if (dedupeKey && Array.isArray(existingNotifications)) {
    const alreadyExists = existingNotifications.some(n => {
      const norm = normalizeNotificationRecord(n);
      return norm?.dedupe_key === dedupeKey;
    });
    if (alreadyExists) {
      return { inserted: false, skipped: 'duplicate_dedupe_key' };
    }
  }

  const { fullRow, legacyFallbackRow } = buildNotificationInsertPayloads(params);

  try {
    const { data, error } = await supabaseClient.from('notifications').insert(fullRow).select();
    if (!error) {
      return { inserted: true, record: data?.[0] || fullRow };
    }
    // Unique violation (duplicate dedupe_key in DB) -> safe idempotent skip
    if (error.code === '23505') {
      return { inserted: false, skipped: 'db_dedupe_conflict' };
    }
    // Fallback if Phase 5 columns don't exist yet on public.notifications
    const errText = `${error.message || ''} ${error.details || ''}`.toLowerCase();
    if (error.code === '42703' || error.code === 'PGRST204' || errText.includes('column')) {
      const { data: fbData, error: fbErr } = await supabaseClient.from('notifications').insert(legacyFallbackRow).select();
      if (fbErr) throw fbErr;
      return { inserted: true, record: fbData?.[0] || legacyFallbackRow, fallback: true };
    }
    throw error;
  } catch (err) {
    console.error('dispatchNotification error:', err);
    return { inserted: false, error: err };
  }
};

/**
 * Evaluates ALL Phase 5 reminder categories without duplicates:
 * 1. Compliance internal, statutory & overdue reminders (`evaluateComplianceReminders`)
 * 2. Normal (non-compliance) task internal deadline approaching (`task_due_approaching`) & overdue (`task_overdue`)
 * 3. Pending review SLA reminders (`evaluateReviewSlaReminders`)
 * 4. Pending employee resubmission (`rework_resubmission_pending`) for tasks stuck in `rework_required`
 */
export const evaluateAllScheduledReminders = ({
  mergedCompliance = [],
  performanceTasks = [],
  reminderSettings = DEFAULT_REMINDER_SETTINGS,
  todayStr = getTodayISTString(),
  nowMs = Date.now(),
  existingNotifications = []
} = {}) => {
  const settings = { ...DEFAULT_REMINDER_SETTINGS, ...(reminderSettings || {}) };
  if (!settings.enabled) return [];

  const existingKeys = new Set(
    (existingNotifications || []).map(n => normalizeNotificationRecord(n)?.dedupe_key).filter(Boolean)
  );

  const results = [];

  // 1. Compliance Reminders (internal, statutory, overdue)
  const complianceRems = evaluateComplianceReminders(mergedCompliance, settings, todayStr);
  for (const rem of complianceRems) {
    if (existingKeys.has(rem.key)) continue;
    const isStat = rem.kind === 'statutory_upcoming';
    const isOver = rem.kind === 'overdue';
    results.push({
      ...rem,
      category: 'compliance',
      event_type: isStat
        ? NOTIFICATION_EVENTS.COMPLIANCE_STATUTORY_UPCOMING
        : isOver
        ? NOTIFICATION_EVENTS.COMPLIANCE_OVERDUE
        : NOTIFICATION_EVENTS.TASK_DUE_APPROACHING,
      target_type: 'compliance',
      target_id: rem.task?.id || null,
      target_lead: rem.task?.compliance?.reviewing_lead || rem.task?.assigned_by || 'Lead',
      recipient_scope: 'employee',
      is_critical: isOver || isStat
    });
  }

  // 2. Ordinary (Non-Compliance) Task Due Approaching & Overdue Reminders
  const taskDaysBefore = Array.isArray(settings.task_days_before)
    ? settings.task_days_before.map(Number).filter(n => !Number.isNaN(n) && n >= 0)
    : [3, 1];
  const maxOverdue = Math.max(0, Number(settings.overdue_max_reminders ?? 3));
  const overdueInterval = Math.max(1, Number(settings.overdue_interval_days ?? 3));

  for (const task of performanceTasks || []) {
    if (!task || !task.employee_id) continue;
    if (task.is_compliance || task.compliance) continue; // Handled by Step 1 without duplication
    if (['completed', 'submitted', 'under_review', 'resubmitted', 'waiting_client_docs'].includes(task.status)) continue;

    const dueStr = task.due_date ? String(task.due_date).slice(0, 10) : '';
    if (!dueStr) continue;
    const diff = getDaysDiff(dueStr, todayStr);
    if (diff === null) continue;

    const lead = task.review?.current_reviewer || task.assigned_by || 'Lead';

    if (diff >= 0) {
      for (const th of taskDaysBefore) {
        if (diff <= th) {
          const key = `task_due_${task.id}_${dueStr}_d${th}`;
          if (!existingKeys.has(key)) {
            results.push({
              task,
              key,
              kind: 'task_due_approaching',
              employee_id: task.employee_id,
              title: `⏰ Task Due Soon — ${task.title}`,
              message: `Assigned task "${task.title}" is due on ${formatDisplayDate(dueStr)} (${diff === 0 ? 'Due Today' : `${diff} day(s) remaining`}).`,
              category: 'tasks',
              event_type: NOTIFICATION_EVENTS.TASK_DUE_APPROACHING,
              target_type: 'task',
              target_id: task.id,
              target_lead: lead,
              recipient_scope: 'employee',
              is_critical: diff <= 1
            });
          }
          break;
        }
      }
    } else if (diff < 0 && maxOverdue > 0) {
      const bucket = Math.floor(Math.abs(diff) / overdueInterval);
      if (bucket < maxOverdue) {
        const baseKey = `task_overdue_${task.id}_${dueStr}_w${bucket}`;
        if (!existingKeys.has(`${baseKey}_emp`)) {
          results.push({
            task,
            key: `${baseKey}_emp`,
            kind: 'task_overdue',
            employee_id: task.employee_id,
            title: `🚨 Overdue Task Alert — ${task.title}`,
            message: `Task "${task.title}" passed its due date (${formatDisplayDate(dueStr)}) by ${Math.abs(diff)} day(s). Please update status or submit deliverable.`,
            category: 'tasks',
            event_type: NOTIFICATION_EVENTS.TASK_OVERDUE,
            target_type: 'task',
            target_id: task.id,
            target_lead: lead,
            recipient_scope: 'employee',
            is_critical: true
          });
        }
        if (!existingKeys.has(`${baseKey}_lead`)) {
          results.push({
            task,
            key: `${baseKey}_lead`,
            kind: 'task_overdue_lead',
            employee_id: null,
            title: `🚨 Team Overdue Alert — ${task.title}`,
            message: `Task "${task.title}" (${task.employee_name || 'Employee'}) is overdue by ${Math.abs(diff)} day(s).`,
            category: 'tasks',
            event_type: NOTIFICATION_EVENTS.TASK_OVERDUE,
            target_type: 'task',
            target_id: task.id,
            target_lead: lead,
            recipient_scope: 'lead',
            is_critical: true
          });
        }
      }
    }
  }

  // 3. Pending Lead Review SLA Reminders
  const reviewSlaRems = evaluateReviewSlaReminders(performanceTasks, settings.review_sla_hours, nowMs);
  for (const rRem of reviewSlaRems) {
    if (existingKeys.has(rRem.key)) continue;
    const isComp = Boolean(rRem.task?.is_compliance || rRem.task?.compliance);
    results.push({
      ...rRem,
      employee_id: null,
      category: isComp ? 'compliance' : 'tasks',
      event_type: NOTIFICATION_EVENTS.REVIEW_SLA_PENDING,
      target_type: isComp ? 'compliance' : 'task',
      target_id: rRem.task?.id || null,
      target_lead: rRem.reviewer || 'Lead',
      recipient_scope: 'lead',
      is_critical: true
    });
  }

  // 4. Tasks Requiring Employee Resubmission Beyond Rework Follow-up Hours
  const reworkSlaHours = Math.max(1, Number(settings.rework_followup_hours ?? 48));
  for (const task of performanceTasks || []) {
    if (!task || task.status !== 'rework_required' || !task.employee_id) continue;
    const norm = normalizeTaskReview(task);
    const reqAt = norm?.active_rework?.requested_at;
    if (!reqAt) continue;
    const reqMs = new Date(reqAt).getTime();
    if (Number.isNaN(reqMs)) continue;
    const waitHours = (nowMs - reqMs) / (1000 * 60 * 60);
    if (waitHours < reworkSlaHours) continue;

    const revNum = norm?.revision_count || 1;
    const key = `rework_pending_${task.id}_rev${revNum}`;
    const alreadySent = existingKeys.has(key) || (norm?.sla_reminder_log?.sent_keys || []).includes(key);
    if (alreadySent) continue;

    const isComp = Boolean(task.is_compliance || task.compliance);
    const lead = norm?.current_reviewer || task.assigned_by || 'Lead';
    results.push({
      task,
      key,
      kind: 'rework_resubmission_pending',
      employee_id: task.employee_id,
      title: `↩️ Resubmission Pending — ${task.title}`,
      message: `Revisions requested by ${lead} have been pending resubmission for ${Math.round(waitHours)} hours. Please complete the checklist and resubmit.`,
      category: isComp ? 'compliance' : 'tasks',
      event_type: NOTIFICATION_EVENTS.REWORK_RESUBMISSION_PENDING,
      target_type: isComp ? 'compliance' : 'task',
      target_id: task.id,
      target_lead: lead,
      recipient_scope: 'employee',
      is_critical: true
    });
  }

  return results;
};
