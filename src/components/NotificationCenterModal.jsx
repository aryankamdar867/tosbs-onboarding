import { useState, useMemo } from 'react';
import {
  X, Bell, CheckCheck, Settings, Clock, FileText,
  CheckSquare, Calendar, BarChart2, ShieldAlert, ArrowUpRight, RefreshCw, Lock
} from 'lucide-react';
import {
  NOTIFICATION_FILTER_TABS,
  DEFAULT_NOTIFICATION_PREFS,
  isNotificationVisibleToActor,
  normalizeNotificationRecord,
  isHrActor,
  isLeadActor
} from '../utils/notificationHelpers';

const PAGE_SIZE = 20;

export const NotificationCenterModal = ({
  isOpen,
  onClose,
  currentUser = null,
  notifications = [],
  performanceTasks = [],
  readMap = {},
  notificationPrefs = DEFAULT_NOTIFICATION_PREFS,
  onMarkAsRead = async () => {},
  onMarkAllAsRead = async () => {},
  onNavigateNotification = async () => {},
  onSavePreferences = async () => {},
  onRunReminderCheck = null
}) => {
  const [activeFilter, setActiveFilter] = useState('all');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [showPrefs, setShowPrefs] = useState(false);
  const [prefsDraft, setPrefsDraft] = useState(() => ({
    ...DEFAULT_NOTIFICATION_PREFS,
    ...(notificationPrefs || {})
  }));
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [runningCheck, setRunningCheck] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState('');

  const isManager = isHrActor(currentUser) || isLeadActor(currentUser);

  // Scope and normalize all notifications for current actor
  const scopedNotifications = useMemo(() => {
    if (!currentUser) return [];
    return (notifications || [])
      .filter(raw => !raw.is_announcement)
      .filter(raw => isNotificationVisibleToActor(raw, currentUser, performanceTasks))
      .map(raw => normalizeNotificationRecord(raw, readMap))
      .filter(Boolean)
      .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
  }, [notifications, currentUser, performanceTasks, readMap]);

  const counts = useMemo(() => {
    const res = { all: scopedNotifications.length, unread: 0, tasks: 0, compliance: 0, reports: 0 };
    for (const n of scopedNotifications) {
      if (!n.is_read) res.unread += 1;
      if (n.category === 'tasks') res.tasks += 1;
      else if (n.category === 'compliance') res.compliance += 1;
      else if (n.category === 'reports') res.reports += 1;
    }
    return res;
  }, [scopedNotifications]);

  const filteredList = useMemo(() => {
    return scopedNotifications.filter(n => {
      if (activeFilter === 'unread') return !n.is_read;
      if (activeFilter === 'tasks') return n.category === 'tasks';
      if (activeFilter === 'compliance') return n.category === 'compliance';
      if (activeFilter === 'reports') return n.category === 'reports';
      return true;
    });
  }, [scopedNotifications, activeFilter]);

  if (!isOpen) return null;

  const paginatedList = filteredList.slice(0, visibleCount);
  const hasMore = filteredList.length > visibleCount;

  const getCategoryMeta = (cat) => {
    if (cat === 'compliance') {
      return { label: 'Compliance', color: '#1d4ed8', bg: '#eff6ff', border: '#bfdbfe', Icon: Calendar };
    }
    if (cat === 'reports') {
      return { label: 'Reports', color: '#b45309', bg: '#fffbeb', border: '#fde68a', Icon: BarChart2 };
    }
    if (cat === 'tasks') {
      return { label: 'Tasks', color: '#6d28d9', bg: '#f5f3ff', border: '#ddd6fe', Icon: CheckSquare };
    }
    return { label: 'General', color: '#475569', bg: '#f1f5f9', border: '#cbd5e1', Icon: FileText };
  };

  const handleSavePrefsSubmit = async (e) => {
    e.preventDefault();
    setSavingPrefs(true);
    setFeedbackMsg('');
    try {
      await onSavePreferences(prefsDraft);
      setFeedbackMsg('Notification preferences saved.');
      setTimeout(() => {
        setFeedbackMsg('');
        setShowPrefs(false);
      }, 900);
    } catch (err) {
      setFeedbackMsg(err.message || 'Failed to save preferences.');
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleTriggerReminderSweep = async () => {
    if (!onRunReminderCheck) return;
    setRunningCheck(true);
    try {
      await onRunReminderCheck();
    } finally {
      setRunningCheck(false);
    }
  };

  return (
    <div style={{
      position: 'fixed',
      inset: 0,
      backgroundColor: 'rgba(15,23,42,0.52)',
      backdropFilter: 'blur(4px)',
      zIndex: 10055,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '1rem',
      overflowY: 'auto'
    }}>
      <div style={{
        width: '100%',
        maxWidth: '760px',
        maxHeight: '90vh',
        backgroundColor: '#ffffff',
        color: '#0f172a',
        borderRadius: '14px',
        border: '1px solid #cbd5e1',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        boxShadow: '0 24px 48px rgba(15,23,42,0.22)'
      }}>
        {/* Header */}
        <div style={{
          padding: '1.1rem 1.4rem',
          borderBottom: '1px solid #e2e8f0',
          backgroundColor: '#f8fafc',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '0.75rem',
          flexWrap: 'wrap'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div style={{
              width: '38px',
              height: '38px',
              borderRadius: '10px',
              backgroundColor: '#fffbeb',
              border: '1px solid #fde68a',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#b45309'
            }}>
              <Bell size={20} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, color: '#0f172a' }}>
                  Notification Centre
                </h2>
                {counts.unread > 0 && (
                  <span style={{
                    padding: '2px 8px',
                    borderRadius: '12px',
                    fontSize: '0.72rem',
                    fontWeight: 800,
                    backgroundColor: '#fef2f2',
                    color: '#dc2626',
                    border: '1px solid #fecaca'
                  }}>
                    {counts.unread} Unread
                  </span>
                )}
              </div>
              <p style={{ margin: '2px 0 0', fontSize: '0.75rem', color: '#64748b' }}>
                {isHrActor(currentUser)
                  ? 'Firm-wide alerts across tasks, compliance deadlines, client delays & monthly reports (IST)'
                  : isLeadActor(currentUser)
                  ? `Lead alerts & team updates scoped to ${currentUser?.name} (IST)`
                  : 'Your personal task, deadline, review & report notifications (IST)'}
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            {isManager && onRunReminderCheck && (
              <button
                type="button"
                disabled={runningCheck}
                onClick={handleTriggerReminderSweep}
                style={{
                  padding: '6px 10px',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  backgroundColor: '#fffbeb',
                  border: '1px solid #fde68a',
                  color: '#b45309',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px'
                }}
              >
                <RefreshCw size={13} className={runningCheck ? 'animate-spin' : ''} />
                {runningCheck ? 'Checking...' : 'Run Reminders'}
              </button>
            )}

            {counts.unread > 0 && !showPrefs && (
              <button
                type="button"
                onClick={() => onMarkAllAsRead(scopedNotifications)}
                style={{
                  padding: '6px 10px',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  backgroundColor: '#ecfdf5',
                  border: '1px solid #a7f3d0',
                  color: '#047857',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px'
                }}
              >
                <CheckCheck size={14} /> Mark All Read
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setPrefsDraft({ ...DEFAULT_NOTIFICATION_PREFS, ...(notificationPrefs || {}) });
                setShowPrefs(prev => !prev);
                setFeedbackMsg('');
              }}
              style={{
                padding: '6px 10px',
                fontSize: '0.75rem',
                fontWeight: 700,
                backgroundColor: showPrefs ? '#eff6ff' : '#ffffff',
                border: `1px solid ${showPrefs ? '#93c5fd' : '#cbd5e1'}`,
                color: showPrefs ? '#1d4ed8' : '#334155',
                borderRadius: '8px',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px'
              }}
            >
              <Settings size={14} /> Preferences
            </button>

            <button
              type="button"
              onClick={onClose}
              style={{ background: '#ffffff', border: '1px solid #cbd5e1', color: '#475569', borderRadius: '8px', padding: '6px 10px', cursor: 'pointer' }}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Filter Bar (when viewing feed) */}
        {!showPrefs && (
          <div style={{
            display: 'flex',
            gap: '0.45rem',
            padding: '0.7rem 1.4rem',
            borderBottom: '1px solid #e2e8f0',
            backgroundColor: '#ffffff',
            flexWrap: 'wrap',
            alignItems: 'center'
          }}>
            {NOTIFICATION_FILTER_TABS.map(tab => {
              const active = activeFilter === tab.id;
              const cnt = counts[tab.id] ?? 0;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveFilter(tab.id);
                    setVisibleCount(PAGE_SIZE);
                  }}
                  style={{
                    padding: '5px 12px',
                    borderRadius: '20px',
                    fontSize: '0.78rem',
                    fontWeight: active ? 700 : 600,
                    border: `1px solid ${active ? '#c8922a' : '#e2e8f0'}`,
                    backgroundColor: active ? '#fffbeb' : '#f8fafc',
                    color: active ? '#b45309' : '#475569',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  <span>{tab.label}</span>
                  <span style={{
                    fontSize: '0.7rem',
                    padding: '1px 6px',
                    borderRadius: '10px',
                    backgroundColor: active ? '#fde68a' : '#e2e8f0',
                    color: active ? '#92400e' : '#334155'
                  }}>
                    {cnt}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '1rem 1.4rem', backgroundColor: '#f8fafc' }}>
          {showPrefs ? (
            <form onSubmit={handleSavePrefsSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <div style={{ padding: '0.9rem 1rem', backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '10px', fontSize: '0.8rem', color: '#1e3a8a', display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
                <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: '1px' }} />
                <div>
                  <strong>Operational Accountability Guard:</strong> You can customize optional update notifications below. Critical alerts (overdue tasks, &le;3-day statutory compliance alerts, rework requests, and review SLA escalations) remain active and cannot be silently disabled.
                </div>
              </div>

              {feedbackMsg && (
                <div style={{ padding: '0.7rem 0.9rem', backgroundColor: '#ecfdf5', border: '1px solid #a7f3d0', color: '#047857', borderRadius: '8px', fontSize: '0.82rem', fontWeight: 600 }}>
                  {feedbackMsg}
                </div>
              )}

              {[
                { key: 'task_assignment', title: 'Task Assignment & Reassignment Alerts', desc: 'Notify when new deliverables are assigned or transferred.' },
                { key: 'deadline_reminders', title: 'Approaching Internal Deadline Reminders', desc: 'Upcoming reminders prior to task due dates.' },
                { key: 'compliance_reminders', title: 'Compliance Workflow & Deadline Updates', desc: 'Calendar modifications, checklists, and compliance submissions.' },
                { key: 'review_notifications', title: 'Review Approvals & Client Delay Logs', desc: 'Lead approval updates, client delay notifications, and follow-up logs.' },
                { key: 'monthly_report_notifications', title: 'Monthly Report Cards & Feedback', desc: 'Notification when monthly performance reports are generated or published.' }
              ].map(item => (
                <label
                  key={item.key}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    padding: '0.85rem 1rem',
                    backgroundColor: '#ffffff',
                    border: '1px solid #e2e8f0',
                    borderRadius: '10px',
                    cursor: 'pointer'
                  }}
                >
                  <input
                    type="checkbox"
                    checked={prefsDraft[item.key] !== false}
                    onChange={(e) => setPrefsDraft(prev => ({ ...prev, [item.key]: e.target.checked }))}
                    style={{ width: '16px', height: '16px', accentColor: '#c8922a' }}
                  />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.86rem', color: '#0f172a' }}>{item.title}</div>
                    <div style={{ fontSize: '0.75rem', color: '#64748b' }}>{item.desc}</div>
                  </div>
                </label>
              ))}

              {/* Locked Mandatory Critical Alerts */}
              <div style={{ padding: '0.85rem 1rem', backgroundColor: '#fef2f2', border: '1px solid #fecaca', borderRadius: '10px', display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Lock size={16} color="#dc2626" />
                <div style={{ fontSize: '0.78rem', color: '#991b1b' }}>
                  <strong>Mandatory Critical Alerts (Always On):</strong> Overdue tasks, impending statutory deadlines, returned rework instructions, and SLA escalations.
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.4rem' }}>
                <button
                  type="button"
                  onClick={() => setShowPrefs(false)}
                  style={{ padding: '0.5rem 1rem', backgroundColor: '#ffffff', border: '1px solid #cbd5e1', color: '#334155', borderRadius: '8px', cursor: 'pointer', fontSize: '0.82rem', fontWeight: 600 }}
                >
                  Back to Feed
                </button>
                <button type="submit" disabled={savingPrefs} className="btn btn-primary" style={{ padding: '0.5rem 1.2rem', fontSize: '0.82rem' }}>
                  {savingPrefs ? 'Saving...' : 'Save Preferences'}
                </button>
              </div>
            </form>
          ) : paginatedList.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '3rem 1.5rem', backgroundColor: '#ffffff', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
              <Bell size={34} color="#94a3b8" style={{ margin: '0 auto 0.75rem' }} />
              <h3 style={{ margin: '0 0 0.35rem', fontSize: '1rem', color: '#0f172a' }}>No Notifications Found</h3>
              <p style={{ margin: 0, fontSize: '0.82rem', color: '#64748b' }}>
                {activeFilter === 'unread' ? 'You are all caught up! Zero unread notifications.' : 'No notifications match the selected category filter.'}
              </p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              {paginatedList.map((n) => {
                const catMeta = getCategoryMeta(n.category);
                const CatIcon = catMeta.Icon;
                return (
                  <div
                    key={n.id}
                    onClick={async () => {
                      if (!n.is_read) await onMarkAsRead(n);
                      await onNavigateNotification(n);
                    }}
                    style={{
                      padding: '0.9rem 1rem',
                      backgroundColor: n.is_read ? '#ffffff' : '#eff6ff',
                      border: n.is_critical && !n.is_read ? '1.5px solid #fca5a5' : n.is_read ? '1px solid #e2e8f0' : '1px solid #93c5fd',
                      borderRadius: '10px',
                      cursor: 'pointer',
                      display: 'flex',
                      gap: '0.8rem',
                      alignItems: 'flex-start',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <div style={{
                      width: '34px',
                      height: '34px',
                      borderRadius: '8px',
                      backgroundColor: catMeta.bg,
                      border: `1px solid ${catMeta.border}`,
                      color: catMeta.color,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                      marginTop: '2px'
                    }}>
                      <CatIcon size={16} />
                    </div>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '3px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          {!n.is_read && (
                            <span
                              title="Unread"
                              style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#2563eb', display: 'inline-block' }}
                            />
                          )}
                          <span style={{ fontWeight: n.is_read ? 600 : 800, fontSize: '0.86rem', color: '#0f172a' }}>
                            {n.title}
                          </span>
                          <span style={{
                            padding: '1px 7px',
                            borderRadius: '8px',
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            backgroundColor: catMeta.bg,
                            color: catMeta.color,
                            border: `1px solid ${catMeta.border}`
                          }}>
                            {catMeta.label}
                          </span>
                          {n.is_critical && (
                            <span style={{ padding: '1px 7px', borderRadius: '8px', fontSize: '0.68rem', fontWeight: 700, backgroundColor: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca' }}>
                              Priority
                            </span>
                          )}
                        </div>
                        <span style={{ fontSize: '0.7rem', color: '#64748b', display: 'inline-flex', alignItems: 'center', gap: '3px', whiteSpace: 'nowrap' }}>
                          <Clock size={11} /> {n.formatted_time_ist}
                        </span>
                      </div>

                      {n.clean_message && (
                        <p style={{ margin: '0 0 6px', fontSize: '0.8rem', color: '#334155', lineHeight: 1.45 }}>
                          {n.clean_message}
                        </p>
                      )}

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.72rem', fontWeight: 600, color: '#1d4ed8', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                          Open target <ArrowUpRight size={12} />
                        </span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }} onClick={(e) => e.stopPropagation()}>
                          {n.is_read ? (
                            <span style={{ fontSize: '0.7rem', color: '#64748b' }}>
                              ✓ Read{n.read_at ? ` (${n.read_at ? new Date(n.read_at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }) : ''})` : ''}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onMarkAsRead(n)}
                              style={{
                                padding: '3px 9px',
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                borderRadius: '6px',
                                backgroundColor: '#ffffff',
                                border: '1px solid #cbd5e1',
                                color: '#334155',
                                cursor: 'pointer'
                              }}
                            >
                              Mark Read
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}

              {hasMore && (
                <div style={{ textAlign: 'center', paddingTop: '0.5rem' }}>
                  <button
                    type="button"
                    onClick={() => setVisibleCount(c => c + PAGE_SIZE)}
                    style={{
                      padding: '0.5rem 1.25rem',
                      fontSize: '0.8rem',
                      fontWeight: 700,
                      borderRadius: '8px',
                      backgroundColor: '#ffffff',
                      border: '1px solid #cbd5e1',
                      color: '#334155',
                      cursor: 'pointer'
                    }}
                  >
                    Load More ({filteredList.length - visibleCount} remaining)
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default NotificationCenterModal;
