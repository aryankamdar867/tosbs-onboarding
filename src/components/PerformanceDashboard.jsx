import { useState } from 'react';
import {
  CheckSquare, Clock, FileText, CheckCircle2,
  Plus, Search, Eye, Edit3, Trash2, LogOut,
  Target, Award, TrendingUp, Filter, RefreshCw,
  Calendar, Bell, History, UserCheck, Activity
} from 'lucide-react';
import ComplianceCalendarView from './ComplianceCalendarView';
import MonthlyReportsView from './MonthlyReportsView';
import WorkloadRadarView from './WorkloadRadarView';
import {
  getEffectiveDeadlineStatus,
  formatDisplayDate,
  getTodayISTString
} from '../utils/complianceHelpers';
import {
  normalizeTaskReview,
  computeDashboardReviewMetrics,
  REVIEWABLE_STATUSES,
  AUTHORIZED_REVIEWER_NAMES
} from '../utils/reviewHelpers';

export const PerformanceDashboard = ({
  leadUser,
  onSignOut,
  performanceTasks = [],
  performanceLoading = false,
  employees = [],
  mergedComplianceItems = [],
  complianceConfig = null,
  leadNotifications = [],
  unreadNotificationCount = 0,
  onOpenNotificationCenter = null,
  onOpenTaskModal,
  onOpenScorecardModal,
  onOpenDelayModal,
  onOpenReviewModal = () => {},
  onMarkUnderReview = () => {},
  monthlyReports = [],
  monthlyReportsLoading = false,
  onGenerateMonthlyReport = async () => {},
  onGenerateAllMonthlyReports = async () => {},
  onRunAutoMonthEndReports = async () => {},
  onOpenMonthlyReportModal = () => {},
  onDownloadMonthlyReportPdf = () => {},
  onFinalizeMonthlyReport = async () => {},
  onOpenCalendarModal = () => {},
  onOpenConfigModal = () => {},
  onDeleteCalendarEntry = () => {},
  onRunReminderCheck = () => {},
  onUpdateTaskStatus,
  onDeleteTask,
  onRefreshTasks
}) => {
  const [activeTab, setActiveTab] = useState('my_tasks'); // 'my_tasks' | 'awaiting_review' | 'blocked_client_docs' | 'compliance_calendar' | 'monthly_reports' | 'workload_radar' | 'all_tasks' | 'scorecards'
  const [showAlertsPanel, setShowAlertsPanel] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [employeeFilter, setEmployeeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [reviewerFilter, setReviewerFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [dateFromFilter, setDateFromFilter] = useState('');
  const [dateToFilter, setDateToFilter] = useState('');
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [showInsightsPanel, setShowInsightsPanel] = useState(false);
  const [renderNowMs] = useState(() => Date.now());

  // Helper to check if task belongs to this lead (creator or designated reviewer)
  const isMyTask = (t) => {
    if (!leadUser) return true;
    if (leadUser.id === 'hr') return true; // HR can view all tasks or HR-assigned
    const assignedBy = (t.assigned_by || '').toLowerCase().trim();
    const reviewer = (t.review?.current_reviewer || t.compliance?.reviewing_lead || '').toLowerCase().trim();
    const leadName = (leadUser.name || '').toLowerCase().trim();
    const leadUserVal = (leadUser.username || '').toLowerCase().trim();
    return (
      assignedBy.includes(leadName) ||
      assignedBy.includes(leadUserVal) ||
      (reviewer && (reviewer.includes(leadName) || reviewer.includes(leadUserVal)))
    );
  };

  // Filter tasks based on activeTab, search, and filters
  const visibleTasks = performanceTasks.filter((t) => {
    // Tab filter
    if (activeTab === 'my_tasks') {
      if (!isMyTask(t)) return false;
    } else if (activeTab === 'awaiting_review') {
      if (!REVIEWABLE_STATUSES.includes(t.status)) return false;
      if (leadUser?.id !== 'hr' && !isMyTask(t)) return false;
    } else if (activeTab === 'blocked_client_docs') {
      if (t.status !== 'waiting_client_docs') return false;
      if (leadUser?.id !== 'hr' && !isMyTask(t)) return false;
    } else if (activeTab === 'scorecards') {
      if (!t.scorecard) return false;
    }

    // Status filter
    if (statusFilter !== 'all' && t.status !== statusFilter) return false;

    // Priority filter
    if (priorityFilter !== 'all' && (t.priority || 'medium').toLowerCase() !== priorityFilter.toLowerCase()) return false;

    // Employee filter
    if (employeeFilter !== 'all' && t.employee_id !== employeeFilter) return false;

    // Reviewer filter
    if (reviewerFilter !== 'all') {
      const taskReviewer = (t.review?.current_reviewer || t.compliance?.reviewing_lead || t.assigned_by || '').toLowerCase();
      if (!taskReviewer.includes(reviewerFilter.toLowerCase())) return false;
    }

    // Category filter
    if (categoryFilter !== 'all' && (t.category || 'General') !== categoryFilter) return false;

    // Date range filter (checks submitted_at / due_date / assigned_at)
    if (dateFromFilter || dateToFilter) {
      const refDate = (t.submitted_at || t.completed_at || t.due_date || t.assigned_at || '').slice(0, 10);
      if (dateFromFilter && (!refDate || refDate < dateFromFilter)) return false;
      if (dateToFilter && (!refDate || refDate > dateToFilter)) return false;
    }

    // Search query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const title = (t.title || '').toLowerCase();
      const desc = (t.description || '').toLowerCase();
      const emp = (t.employee_name || '').toLowerCase();
      const code = (t.employee_code || '').toLowerCase();
      const cat = (t.category || '').toLowerCase();
      const assigned = (t.assigned_by || '').toLowerCase();
      const client = (t.compliance?.client_name || '').toLowerCase();
      const revName = (t.review?.current_reviewer || '').toLowerCase();
      if (!title.includes(q) && !desc.includes(q) && !emp.includes(q) && !code.includes(q) && !cat.includes(q) && !assigned.includes(q) && !client.includes(q) && !revName.includes(q)) {
        return false;
      }
    }

    return true;
  });

  // Counters
  const myTasksList = performanceTasks.filter(isMyTask);
  const myTasksCount = myTasksList.length;
  const myAwaitingCount = myTasksList.filter(t => REVIEWABLE_STATUSES.includes(t.status)).length;
  const myInProgCount = myTasksList.filter(t => t.status === 'in_progress').length;
  const myBlockedCount = myTasksList.filter(t => t.status === 'waiting_client_docs').length;
  const myCompletedCount = myTasksList.filter(t => t.status === 'completed').length;

  const myRatedReports = (monthlyReports || []).filter(r => r?.scorecard_metrics?.has_data && r.scorecard_metrics.overall_percentage != null);
  const myEvaluatedList = myTasksList.filter(t => t.scorecard && t.scorecard.percentage != null);
  const myAvgScore = myRatedReports.length > 0
    ? Math.round(myRatedReports.reduce((acc, r) => acc + Number(r.scorecard_metrics.overall_percentage || 0), 0) / myRatedReports.length)
    : myEvaluatedList.length > 0
    ? Math.round(myEvaluatedList.reduce((acc, t) => acc + Number(t.scorecard.percentage || 0), 0) / myEvaluatedList.length)
    : 0;
  const hasAnyRatingData = myRatedReports.length > 0 || myEvaluatedList.length > 0;

  const allScorecardsList = performanceTasks.filter(t => t.scorecard);
  const uniqueCategories = Array.from(new Set(performanceTasks.map(t => t.category || 'General'))).sort();

  const scopedForReviewMetrics = performanceTasks.filter((t) => {
    if (activeTab !== 'all_tasks' && leadUser?.id !== 'hr' && !isMyTask(t)) return false;
    if (employeeFilter !== 'all' && t.employee_id !== employeeFilter) return false;
    if (reviewerFilter !== 'all') {
      const taskReviewer = (t.review?.current_reviewer || t.compliance?.reviewing_lead || t.assigned_by || '').toLowerCase();
      if (!taskReviewer.includes(reviewerFilter.toLowerCase())) return false;
    }
    if (categoryFilter !== 'all' && (t.category || 'General') !== categoryFilter) return false;
    if (dateFromFilter || dateToFilter) {
      const refDate = (t.submitted_at || t.completed_at || t.due_date || t.assigned_at || '').slice(0, 10);
      if (dateFromFilter && (!refDate || refDate < dateFromFilter)) return false;
      if (dateToFilter && (!refDate || refDate > dateToFilter)) return false;
    }
    return true;
  });
  const reviewMetrics = computeDashboardReviewMetrics(scopedForReviewMetrics);

  // Compliance summary counters scoped to current lead (or firm-wide for HR)
  const todayStr = getTodayISTString();
  const scopedCompliance = mergedComplianceItems.filter((item) => {
    if (!leadUser || leadUser.id === 'hr') return true;
    const rev = (item.reviewing_lead || '').toLowerCase();
    const myN = (leadUser.name || '').toLowerCase();
    return rev.includes(myN) || (item.created_by || '').toLowerCase().includes(myN);
  });
  const compStats = scopedCompliance.reduce(
    (acc, item) => {
      const eff = getEffectiveDeadlineStatus(item, todayStr);
      if (eff.isCompleted) {
        acc.completed += 1;
      } else {
        acc.active += 1;
        if (eff.isOverdue) acc.overdue += 1;
        if (eff.isDueWithin7) acc.due7 += 1;
        if (eff.isDueWithin15) acc.due15 += 1;
        if (eff.isAwaitingReview) acc.awaitingReview += 1;
      }
      const cat = item.category || 'Other Compliance';
      acc.byCat[cat] = (acc.byCat[cat] || 0) + 1;
      return acc;
    },
    { active: 0, overdue: 0, due7: 0, due15: 0, completed: 0, awaitingReview: 0, byCat: {} }
  );

  return (
    <div style={{ display: 'flex', width: '100%', minHeight: '100vh', backgroundColor: '#f6f7f9', color: '#0f172a' }}>
      {/* PERFORMANCE LEAD SIDEBAR (LIGHT MODE) */}
      <div style={{
        width: '264px',
        height: '100vh',
        background: '#ffffff',
        borderRight: '1px solid #e2e8f0',
        display: 'flex',
        flexDirection: 'column',
        position: 'sticky',
        top: 0,
        flexShrink: 0,
        boxShadow: '2px 0 12px rgba(15, 23, 42, 0.04)'
      }}>
        {/* Brand Header with Enlarged TOSBS Logo */}
        <div style={{ padding: '1.15rem 1.25rem 0.9rem', borderBottom: '1px solid #f1f5f9', textAlign: 'center' }}>
          <div style={{ backgroundColor: '#ffffff', padding: '6px 10px', borderRadius: '10px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', border: '1px solid #f1f5f9' }}>
            <img src="/Capture.JPG" alt="TOSBS Logo" style={{ height: '56px', width: 'auto', maxWidth: '100%', objectFit: 'contain' }} />
          </div>
          <div style={{ marginTop: '0.6rem' }}>
            <span style={{ fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--color-orange)', letterSpacing: '0.8px' }}>
              Task Management
            </span>
            <div style={{ fontSize: '0.85rem', fontWeight: 700, color: '#0f172a', marginTop: '2px' }}>
              Team Lead Portal
            </div>
          </div>
        </div>

        {/* Lead Profile Badge */}
        <div style={{
          padding: '0.85rem 1rem',
          margin: '0.75rem 1rem 0.65rem',
          backgroundColor: '#fffbeb',
          borderRadius: '10px',
          border: '1px solid rgba(200,146,42,0.3)',
          display: 'flex',
          alignItems: 'center',
          gap: '0.7rem'
        }}>
          <div style={{
            width: '36px',
            height: '36px',
            borderRadius: '9px',
            backgroundColor: 'var(--color-orange)',
            color: '#ffffff',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontWeight: 800,
            fontSize: '0.88rem',
            flexShrink: 0
          }}>
            {leadUser?.avatar || 'TL'}
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <p style={{ margin: 0, fontWeight: 700, fontSize: '0.9rem', color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {leadUser?.name}
            </p>
            <p style={{ margin: '1px 0 0', fontSize: '0.72rem', color: '#b45309', fontWeight: 600 }}>
              {leadUser?.title || 'Task Lead'}
            </p>
          </div>
        </div>

        {/* Primary Action Moved Right Below HR / Task Lead Badge */}
        <div style={{ padding: '0 1rem 0.75rem', borderBottom: '1px solid #f1f5f9' }}>
          <button
            onClick={() => onOpenTaskModal({ assigned_by: leadUser?.name || 'Task Lead' }, 'create')}
            className="btn btn-primary"
            style={{ width: '100%', justifyContent: 'center', display: 'flex', alignItems: 'center', gap: '6px', padding: '0.68rem 1rem', fontSize: '0.88rem' }}
          >
            <Plus size={16} /> Assign Deliverable
          </button>
        </div>

        {/* Navigation Tabs */}
        <nav style={{ padding: '0.65rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.3rem', flexGrow: 1, overflowY: 'auto' }}>
          <button
            onClick={() => setActiveTab('my_tasks')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              width: '100%',
              padding: '0.7rem 1rem',
              borderRadius: '8px',
              fontWeight: activeTab === 'my_tasks' ? 700 : 500,
              fontSize: '0.88rem',
              textAlign: 'left',
              border: 'none',
              cursor: 'pointer',
              backgroundColor: activeTab === 'my_tasks' ? '#fef3c7' : 'transparent',
              color: activeTab === 'my_tasks' ? '#b45309' : '#475569',
              borderLeft: activeTab === 'my_tasks' ? '3px solid var(--color-orange)' : '3px solid transparent',
              transition: 'all 0.15s ease'
            }}
          >
            <Target size={18} />
            <span style={{ flex: 1 }}>My Assigned Tasks</span>
            {myTasksCount > 0 && (
              <span style={{ fontSize: '0.7rem', fontWeight: 800, padding: '2px 7px', borderRadius: '10px', backgroundColor: '#f1f5f9', color: '#0f172a' }}>
                {myTasksCount}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('awaiting_review')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              width: '100%',
              padding: '0.7rem 1rem',
              borderRadius: '8px',
              fontWeight: activeTab === 'awaiting_review' ? 700 : 500,
              fontSize: '0.88rem',
              textAlign: 'left',
              border: 'none',
              cursor: 'pointer',
              backgroundColor: activeTab === 'awaiting_review' ? '#f5f3ff' : 'transparent',
              color: activeTab === 'awaiting_review' ? '#6d28d9' : '#475569',
              borderLeft: activeTab === 'awaiting_review' ? '3px solid #7c3aed' : '3px solid transparent',
              transition: 'all 0.15s ease'
            }}
          >
            <FileText size={18} />
            <span style={{ flex: 1 }}>Awaiting Review</span>
            {myAwaitingCount > 0 && (
              <span style={{ fontSize: '0.7rem', fontWeight: 800, padding: '2px 7px', borderRadius: '10px', backgroundColor: '#ef4444', color: '#fff' }}>
                {myAwaitingCount}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('blocked_client_docs')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              width: '100%',
              padding: '0.7rem 1rem',
              borderRadius: '8px',
              fontWeight: activeTab === 'blocked_client_docs' ? 700 : 500,
              fontSize: '0.88rem',
              textAlign: 'left',
              border: 'none',
              cursor: 'pointer',
              backgroundColor: activeTab === 'blocked_client_docs' ? '#fffbeb' : 'transparent',
              color: activeTab === 'blocked_client_docs' ? '#b45309' : '#475569',
              borderLeft: activeTab === 'blocked_client_docs' ? '3px solid #d97706' : '3px solid transparent',
              transition: 'all 0.15s ease'
            }}
          >
            <Clock size={18} />
            <span style={{ flex: 1 }}>Blocked by Client</span>
            {myBlockedCount > 0 && (
              <span style={{ fontSize: '0.7rem', fontWeight: 800, padding: '2px 7px', borderRadius: '10px', backgroundColor: '#f59e0b', color: '#ffffff' }}>
                {myBlockedCount}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('compliance_calendar')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              width: '100%',
              padding: '0.7rem 1rem',
              borderRadius: '8px',
              fontWeight: activeTab === 'compliance_calendar' ? 700 : 500,
              fontSize: '0.88rem',
              textAlign: 'left',
              border: 'none',
              cursor: 'pointer',
              backgroundColor: activeTab === 'compliance_calendar' ? '#eff6ff' : 'transparent',
              color: activeTab === 'compliance_calendar' ? '#1d4ed8' : '#475569',
              borderLeft: activeTab === 'compliance_calendar' ? '3px solid #2563eb' : '3px solid transparent',
              transition: 'all 0.15s ease'
            }}
          >
            <Calendar size={18} />
            <span style={{ flex: 1 }}>Compliance Calendar</span>
            {(compStats.overdue > 0 || compStats.due7 > 0) && (
              <span style={{
                fontSize: '0.7rem',
                fontWeight: 800,
                padding: '2px 7px',
                borderRadius: '10px',
                backgroundColor: compStats.overdue > 0 ? '#ef4444' : '#f59e0b',
                color: '#ffffff'
              }}>
                {compStats.overdue > 0 ? `${compStats.overdue} Due!` : compStats.due7}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('monthly_reports')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              width: '100%',
              padding: '0.7rem 1rem',
              borderRadius: '8px',
              fontWeight: activeTab === 'monthly_reports' ? 700 : 500,
              fontSize: '0.88rem',
              textAlign: 'left',
              border: 'none',
              cursor: 'pointer',
              backgroundColor: activeTab === 'monthly_reports' ? '#eef2ff' : 'transparent',
              color: activeTab === 'monthly_reports' ? '#4338ca' : '#475569',
              borderLeft: activeTab === 'monthly_reports' ? '3px solid #4f46e5' : '3px solid transparent',
              transition: 'all 0.15s ease'
            }}
          >
            <TrendingUp size={18} />
            <span style={{ flex: 1 }}>Monthly Reports</span>
            {monthlyReports.length > 0 && (
              <span style={{ fontSize: '0.7rem', fontWeight: 800, padding: '2px 7px', borderRadius: '10px', backgroundColor: '#e0e7ff', color: '#3730a3' }}>
                {monthlyReports.length}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('workload_radar')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              width: '100%',
              padding: '0.7rem 1rem',
              borderRadius: '8px',
              fontWeight: activeTab === 'workload_radar' ? 700 : 500,
              fontSize: '0.88rem',
              textAlign: 'left',
              border: 'none',
              cursor: 'pointer',
              backgroundColor: activeTab === 'workload_radar' ? '#f0f9ff' : 'transparent',
              color: activeTab === 'workload_radar' ? '#0369a1' : '#475569',
              borderLeft: activeTab === 'workload_radar' ? '3px solid #0284c7' : '3px solid transparent',
              transition: 'all 0.15s ease'
            }}
          >
            <Activity size={18} />
            <span style={{ flex: 1 }}>Workload Radar</span>
          </button>

          <button
            onClick={() => setActiveTab('all_tasks')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              width: '100%',
              padding: '0.7rem 1rem',
              borderRadius: '8px',
              fontWeight: activeTab === 'all_tasks' ? 700 : 500,
              fontSize: '0.88rem',
              textAlign: 'left',
              border: 'none',
              cursor: 'pointer',
              backgroundColor: activeTab === 'all_tasks' ? '#fef3c7' : 'transparent',
              color: activeTab === 'all_tasks' ? '#b45309' : '#475569',
              borderLeft: activeTab === 'all_tasks' ? '3px solid var(--color-orange)' : '3px solid transparent',
              transition: 'all 0.15s ease'
            }}
          >
            <CheckSquare size={18} />
            <span style={{ flex: 1 }}>All Team Deliverables</span>
            <span style={{ fontSize: '0.7rem', fontWeight: 800, padding: '2px 7px', borderRadius: '10px', backgroundColor: '#f1f5f9', color: '#0f172a' }}>
              {performanceTasks.length}
            </span>
          </button>

          {allScorecardsList.length > 0 && (
          <button
            onClick={() => setActiveTab('scorecards')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              width: '100%',
              padding: '0.7rem 1rem',
              borderRadius: '8px',
              fontWeight: activeTab === 'scorecards' ? 700 : 500,
              fontSize: '0.88rem',
              textAlign: 'left',
              border: 'none',
              cursor: 'pointer',
              backgroundColor: activeTab === 'scorecards' ? '#ecfdf5' : 'transparent',
              color: activeTab === 'scorecards' ? '#047857' : '#475569',
              borderLeft: activeTab === 'scorecards' ? '3px solid #10b981' : '3px solid transparent',
              transition: 'all 0.15s ease'
            }}
          >
            <Award size={18} />
            <span style={{ flex: 1 }}>Legacy Scorecards</span>
            <span style={{ fontSize: '0.7rem', fontWeight: 800, padding: '2px 7px', borderRadius: '10px', backgroundColor: '#d1fae5', color: '#047857' }}>
              {allScorecardsList.length}
            </span>
          </button>
          )}
        </nav>

        {/* Sidebar Footer with Sign Out */}
        <div style={{
          padding: '1rem 1.25rem',
          borderTop: '1px solid #e2e8f0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          backgroundColor: '#f8fafc'
        }}>
          <div>
            <p style={{ margin: 0, fontSize: '0.82rem', fontWeight: 600, color: '#0f172a' }}>{leadUser?.name}</p>
            <p style={{ margin: 0, fontSize: '0.7rem', color: '#64748b' }}>Signed In</p>
          </div>
          <button
            onClick={onSignOut}
            className="btn btn-secondary"
            style={{ padding: '6px 10px', fontSize: '0.78rem', display: 'flex', alignItems: 'center', gap: '4px', color: '#0f172a' }}
            title="Sign Out"
          >
            <LogOut size={14} /> Exit
          </button>
        </div>
      </div>

      {/* MAIN CONTENT AREA */}
      <div style={{ flex: 1, padding: '1.5rem 2rem', overflowY: 'auto', minWidth: 0 }}>
        {/* Top Header Bar */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.25rem' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '2px' }}>
              <span style={{ fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--color-orange)', letterSpacing: '0.8px' }}>
                Task Management Portal
              </span>
              <span style={{ padding: '2px 8px', borderRadius: '10px', fontSize: '0.7rem', fontWeight: 700, backgroundColor: '#e2e8f0', color: '#0f172a' }}>
                Lead: {leadUser?.name}
              </span>
            </div>
            <h1 style={{ fontSize: '1.65rem', fontWeight: 800, margin: '0 0 2px', color: '#0f172a' }}>
              {activeTab === 'my_tasks'
                ? `Tasks Assigned by ${leadUser?.name}`
                : activeTab === 'awaiting_review'
                ? 'Deliverables Awaiting Lead Review'
                : activeTab === 'blocked_client_docs'
                ? 'Deliverables Blocked on Client Documents'
                : activeTab === 'compliance_calendar'
                ? 'Statutory & Compliance Calendar'
                : activeTab === 'monthly_reports'
                ? 'Monthly Employee Performance Report Cards'
                : activeTab === 'workload_radar'
                ? 'Team Workload Radar & Capacity Overview'
                : activeTab === 'scorecards'
                ? 'Official Task Scorecards Archive'
                : 'All Company Tasks & Deliverables'}
            </h1>
            <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--color-text-secondary)' }}>
              {activeTab === 'compliance_calendar'
                ? 'Manage GST, Income Tax, TDS & Audit statutory deadlines, internal targets, and compliance tasks.'
                : activeTab === 'monthly_reports'
                ? 'Generate, review, add lead feedback, finalize snapshots, and export monthly employee performance reports.'
                : activeTab === 'workload_radar'
                ? 'Monitor employee active task load, estimated hours, bottlenecks, and available team capacity.'
                : 'Assign deliverables, track progress, review submissions, and rate employees monthly.'}
            </p>
          </div>

          {/* Icon-only Notifications & Refresh controls */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', position: 'relative' }}>
            <button
              type="button"
              onClick={() => {
                if (onOpenNotificationCenter) onOpenNotificationCenter();
                else setShowAlertsPanel(prev => !prev);
              }}
              className="btn btn-secondary"
              title="Notifications"
              aria-label="Notifications"
              style={{
                position: 'relative',
                width: '40px',
                height: '40px',
                padding: 0,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#0f172a',
                backgroundColor: '#ffffff',
                borderColor: unreadNotificationCount > 0 ? '#f59e0b' : '#cbd5e1',
                borderRadius: '10px'
              }}
            >
              <Bell size={18} color={unreadNotificationCount > 0 || leadNotifications.length > 0 ? '#d97706' : '#475569'} />
              {(unreadNotificationCount > 0 || leadNotifications.length > 0) && (
                <span style={{
                  position: 'absolute',
                  top: '-5px',
                  right: '-5px',
                  minWidth: '18px',
                  height: '18px',
                  padding: '0 4px',
                  borderRadius: '9px',
                  fontSize: '0.65rem',
                  fontWeight: 800,
                  lineHeight: '18px',
                  textAlign: 'center',
                  backgroundColor: unreadNotificationCount > 0 ? '#ef4444' : '#f59e0b',
                  color: '#ffffff',
                  border: '2px solid #f6f7f9'
                }}>
                  {unreadNotificationCount > 0 ? unreadNotificationCount : leadNotifications.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={onRefreshTasks}
              className="btn btn-secondary"
              title="Refresh"
              aria-label="Refresh"
              style={{
                width: '40px',
                height: '40px',
                padding: 0,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#0f172a',
                backgroundColor: '#ffffff',
                borderColor: '#cbd5e1',
                borderRadius: '10px'
              }}
            >
              <RefreshCw size={17} color="#475569" />
            </button>

            {/* Lead Alerts Drawer (Light Mode) */}
            {showAlertsPanel && (
              <div style={{
                position: 'absolute',
                top: '115%',
                right: 0,
                width: '380px',
                maxWidth: '90vw',
                maxHeight: '420px',
                overflowY: 'auto',
                backgroundColor: '#ffffff',
                border: '1px solid #cbd5e1',
                borderRadius: '12px',
                padding: '1rem',
                zIndex: 500,
                boxShadow: '0 20px 40px rgba(15,23,42,0.16)'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', paddingBottom: '0.5rem', borderBottom: '1px solid #e2e8f0' }}>
                  <strong style={{ fontSize: '0.88rem', color: '#0f172a' }}>Compliance & Task Notifications</strong>
                  <button
                    type="button"
                    onClick={onRunReminderCheck}
                    style={{ padding: '4px 8px', fontSize: '0.72rem', fontWeight: 700, backgroundColor: '#fef3c7', border: '1px solid #fcd34d', color: '#92400e', borderRadius: '6px', cursor: 'pointer' }}
                  >
                    Run Reminder Check
                  </button>
                </div>
                {leadNotifications.length === 0 ? (
                  <p style={{ margin: '1rem 0', fontSize: '0.8rem', color: '#64748b', textAlign: 'center' }}>
                    No recent notifications. Click "Run Reminder Check" to check due deadlines.
                  </p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                    {leadNotifications.slice(0, 15).map((n, i) => (
                      <div key={n.id || i} style={{ padding: '0.65rem 0.75rem', backgroundColor: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '0.78rem' }}>
                        <div style={{ fontWeight: 700, color: '#0f172a', marginBottom: '2px' }}>{n.title}</div>
                        <div style={{ color: '#475569', lineHeight: 1.4 }}>{String(n.message || '').replace(/<!--LEAD_ONLY:[^>]*-->/g, '').trim()}</div>
                        <div style={{ color: '#94a3b8', fontSize: '0.68rem', marginTop: '4px' }}>
                          {n.created_at ? new Date(n.created_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {activeTab === 'compliance_calendar' ? (
          <ComplianceCalendarView
            leadUser={leadUser}
            mergedComplianceItems={mergedComplianceItems}
            employees={employees}
            complianceConfig={complianceConfig}
            onOpenCalendarModal={onOpenCalendarModal}
            onOpenConfigModal={onOpenConfigModal}
            onOpenScorecardModal={onOpenScorecardModal}
            onOpenDelayModal={onOpenDelayModal}
            onDeleteCalendarEntry={onDeleteCalendarEntry}
          />
        ) : activeTab === 'monthly_reports' ? (
          <MonthlyReportsView
            leadUser={leadUser}
            employees={employees}
            performanceTasks={performanceTasks}
            monthlyReports={monthlyReports}
            loading={monthlyReportsLoading}
            onGenerateSingleReport={onGenerateMonthlyReport}
            onGenerateAllForMonth={onGenerateAllMonthlyReports}
            onRunAutoMonthEnd={onRunAutoMonthEndReports}
            onOpenReportModal={onOpenMonthlyReportModal}
            onDownloadReportPdf={onDownloadMonthlyReportPdf}
            onFinalizeReport={onFinalizeMonthlyReport}
          />
        ) : activeTab === 'workload_radar' ? (
          <WorkloadRadarView
            leadUser={leadUser}
            isHrFirmWide={leadUser?.id === 'hr'}
            employees={employees}
            performanceTasks={performanceTasks}
            mergedComplianceItems={mergedComplianceItems}
            onAssignTaskForEmployee={(empWorkload) => {
              onOpenTaskModal(
                {
                  employee_id: empWorkload.employee_id,
                  employee_name: empWorkload.employee_name,
                  employee_code: empWorkload.employee_code,
                  employee_position: empWorkload.position,
                  assigned_by: leadUser?.name || 'Task Lead'
                },
                'create'
              );
            }}
            onInspectEmployeeTasks={(empId) => {
              setEmployeeFilter(empId);
              setActiveTab('all_tasks');
            }}
          />
        ) : (
        <>
        {/* Clean 4-Card KPI Overview (Balanced Single Row on Desktop) */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.9rem', marginBottom: '1rem' }}>
          <div
            className="glass-card"
            style={{ padding: '1.05rem 1.2rem', cursor: 'pointer' }}
            onClick={() => setActiveTab('my_tasks')}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <p style={{ margin: 0, fontSize: '0.72rem', fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                  {leadUser?.id === 'hr' ? 'Total Deliverables' : `Assigned by ${leadUser?.name}`}
                </p>
                <h3 style={{ margin: '3px 0 2px', fontSize: '1.7rem', fontWeight: 800, color: '#0f172a' }}>{myTasksCount}</h3>
                <p style={{ margin: 0, fontSize: '0.72rem', color: '#64748b' }}>
                  <strong style={{ color: '#d97706' }}>{myInProgCount}</strong> in progress
                </p>
              </div>
              <div style={{ width: '40px', height: '40px', borderRadius: '10px', backgroundColor: 'rgba(200,146,42,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-orange)' }}>
                <CheckSquare size={20} />
              </div>
            </div>
          </div>

          <div
            className="glass-card"
            style={{
              padding: '1.05rem 1.2rem',
              border: myAwaitingCount > 0 ? '1.5px solid #8b5cf6' : undefined,
              backgroundColor: myAwaitingCount > 0 ? '#f5f3ff' : undefined,
              cursor: 'pointer'
            }}
            onClick={() => setActiveTab('awaiting_review')}
            title="Click to open Lead Review queue"
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <p style={{ margin: 0, fontSize: '0.72rem', color: '#6d28d9', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: 700 }}>Awaiting Review</p>
                  {myAwaitingCount > 0 && <span style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: '#7c3aed' }} />}
                </div>
                <h3 style={{ margin: '3px 0 2px', fontSize: '1.7rem', fontWeight: 800, color: '#6d28d9' }}>{myAwaitingCount}</h3>
                <p style={{ margin: 0, fontSize: '0.72rem', color: '#64748b' }}>
                  <strong style={{ color: '#ea580c' }}>{reviewMetrics.reworkRequired}</strong> rework · <strong style={{ color: '#0284c7' }}>{reviewMetrics.underReview}</strong> reviewing
                </p>
              </div>
              <div style={{ width: '40px', height: '40px', borderRadius: '10px', backgroundColor: '#ede9fe', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6d28d9' }}>
                <FileText size={20} />
              </div>
            </div>
          </div>

          <div
            className="glass-card"
            style={{
              padding: '1.05rem 1.2rem',
              border: myBlockedCount > 0 ? '1.5px solid #f59e0b' : undefined,
              backgroundColor: myBlockedCount > 0 ? '#fffbeb' : undefined,
              cursor: 'pointer'
            }}
            onClick={() => setActiveTab('blocked_client_docs')}
            title="Click to view deliverables blocked on client documents"
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <p style={{ margin: 0, fontSize: '0.72rem', color: myBlockedCount > 0 ? '#b45309' : 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: 700 }}>Blocked: Client Docs</p>
                  {myBlockedCount > 0 && <span style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: '#f59e0b' }} />}
                </div>
                <h3 style={{ margin: '3px 0 2px', fontSize: '1.7rem', fontWeight: 800, color: '#d97706' }}>{myBlockedCount}</h3>
                <p style={{ margin: 0, fontSize: '0.72rem', color: '#64748b' }}>
                  {myBlockedCount > 0 ? 'Waiting on client files' : 'No client blockers'}
                </p>
              </div>
              <div style={{ width: '40px', height: '40px', borderRadius: '10px', backgroundColor: '#fef3c7', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#d97706' }}>
                <Clock size={20} />
              </div>
            </div>
          </div>

          <div
            className="glass-card"
            style={{ padding: '1.05rem 1.2rem', cursor: 'pointer' }}
            onClick={() => setActiveTab('monthly_reports')}
            title="Monthly ratings are managed on Monthly Performance Report Cards"
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <p style={{ margin: 0, fontSize: '0.72rem', fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Approved / Completed</p>
                <h3 style={{ margin: '3px 0 2px', fontSize: '1.7rem', fontWeight: 800, color: '#10b981' }}>{myCompletedCount}</h3>
                <p style={{ margin: 0, fontSize: '0.72rem', color: '#64748b' }}>
                  Monthly Avg: <strong style={{ color: 'var(--color-orange)' }}>{hasAnyRatingData ? `${myAvgScore}%` : '—'}</strong>
                </p>
              </div>
              <div style={{ width: '40px', height: '40px', borderRadius: '10px', backgroundColor: 'rgba(16,185,129,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#10b981' }}>
                <CheckCircle2 size={20} />
              </div>
            </div>
          </div>
        </div>

        {/* Unified Compact Compliance & Review Summary Bar (Expandable) */}
        <div className="glass-card" style={{ padding: '0.75rem 1.1rem', marginBottom: '1rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.55rem', fontSize: '0.78rem', color: '#334155' }}>
              <span style={{ padding: '3px 9px', borderRadius: '999px', backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', color: '#1d4ed8', fontWeight: 700 }}>
                Compliance: {compStats.active} active
              </span>
              {compStats.overdue > 0 && (
                <span style={{ padding: '3px 9px', borderRadius: '999px', backgroundColor: '#fef2f2', border: '1px solid #fecaca', color: '#dc2626', fontWeight: 700 }}>
                  {compStats.overdue} overdue
                </span>
              )}
              {compStats.due7 > 0 && (
                <span style={{ padding: '3px 9px', borderRadius: '999px', backgroundColor: '#fffbeb', border: '1px solid #fde68a', color: '#b45309', fontWeight: 700 }}>
                  {compStats.due7} due ≤7d
                </span>
              )}
              <span style={{ padding: '3px 9px', borderRadius: '999px', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', color: '#334155' }}>
                1st-Time Approval: <strong>{reviewMetrics.firstTimeApprovalRate !== null ? `${reviewMetrics.firstTimeApprovalRate}%` : '—'}</strong>
              </span>
              <span style={{ padding: '3px 9px', borderRadius: '999px', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', color: '#334155' }}>
                Avg Turnaround: <strong>{reviewMetrics.avgTurnaroundStr || '—'}</strong>
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <button
                type="button"
                onClick={() => setActiveTab('compliance_calendar')}
                className="btn btn-secondary"
                style={{ padding: '5px 10px', fontSize: '0.76rem', color: '#1d4ed8', backgroundColor: '#eff6ff', borderColor: '#bfdbfe', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
              >
                <Calendar size={13} /> Calendar →
              </button>
              <button
                type="button"
                onClick={() => setShowInsightsPanel(prev => !prev)}
                className="btn btn-secondary"
                style={{ padding: '5px 10px', fontSize: '0.76rem', color: '#475569', backgroundColor: '#ffffff', borderColor: '#cbd5e1' }}
              >
                {(showInsightsPanel || activeTab === 'awaiting_review') ? 'Hide Details' : 'Pipeline Details'}
              </button>
            </div>
          </div>

          {(showInsightsPanel || activeTab === 'awaiting_review') && (
            <div style={{ marginTop: '0.85rem', paddingTop: '0.85rem', borderTop: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#6d28d9', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                  Review Pipeline ({leadUser?.id === 'hr' ? 'Firm-Wide' : `${leadUser?.name}'s Scope`})
                </span>
                <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', fontSize: '0.72rem' }}>
                  {['GST', 'Income Tax', 'TDS', 'Audit'].map(cat => (
                    <span key={cat} style={{ padding: '2px 8px', borderRadius: '6px', backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', color: '#334155' }}>
                      {cat}: <strong>{compStats.byCat[cat] || 0}</strong>
                    </span>
                  ))}
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '0.6rem' }}>
                <div style={{ padding: '7px 10px', borderRadius: '8px', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '0.66rem', color: '#64748b', textTransform: 'uppercase' }}>Awaiting Review</div>
                  <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#6d28d9' }}>{reviewMetrics.awaitingReview}</div>
                </div>
                <div style={{ padding: '7px 10px', borderRadius: '8px', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '0.66rem', color: '#64748b', textTransform: 'uppercase' }}>Under Review</div>
                  <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#0284c7' }}>{reviewMetrics.underReview}</div>
                </div>
                <div style={{ padding: '7px 10px', borderRadius: '8px', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '0.66rem', color: '#64748b', textTransform: 'uppercase' }}>Rework Required</div>
                  <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#ea580c' }}>{reviewMetrics.reworkRequired}</div>
                </div>
                <div style={{ padding: '7px 10px', borderRadius: '8px', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '0.66rem', color: '#64748b', textTransform: 'uppercase' }}>Approved This Month</div>
                  <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#0f9d6e' }}>{reviewMetrics.approvedThisMonth}</div>
                </div>
                <div style={{ padding: '7px 10px', borderRadius: '8px', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '0.66rem', color: '#64748b', textTransform: 'uppercase' }}>1st-Time Approval</div>
                  <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#b45309' }}>
                    {reviewMetrics.firstTimeApprovalRate !== null ? `${reviewMetrics.firstTimeApprovalRate}%` : '—'}
                  </div>
                </div>
                <div style={{ padding: '7px 10px', borderRadius: '8px', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '0.66rem', color: '#64748b', textTransform: 'uppercase' }}>Avg Turnaround</div>
                  <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#0f172a' }}>
                    {reviewMetrics.avgTurnaroundStr || '—'}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Clean Filter & Search Bar */}
        {(() => {
          const extraFilterCount = [reviewerFilter !== 'all', categoryFilter !== 'all', priorityFilter !== 'all', Boolean(dateFromFilter), Boolean(dateToFilter)].filter(Boolean).length;
          const hasAnyFilter = Boolean(searchQuery || employeeFilter !== 'all' || statusFilter !== 'all' || extraFilterCount > 0);
          return (
            <div className="glass-card" style={{ padding: '0.85rem 1.05rem', marginBottom: '1.25rem' }}>
              <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap', alignItems: 'center' }}>
                <div style={{ position: 'relative', flex: '1 1 240px' }}>
                  <Search size={15} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-muted)' }} />
                  <input
                    type="text"
                    placeholder="Search deliverables, client, reviewer, or employee..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="form-input"
                    style={{ paddingLeft: '36px' }}
                  />
                </div>

                <select
                  className="form-input"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  style={{ width: 'auto', minWidth: '160px' }}
                >
                  <option value="all">All Statuses</option>
                  <option value="assigned">Assigned</option>
                  <option value="in_progress">In Progress</option>
                  <option value="waiting_client_docs">Blocked (Client Docs)</option>
                  <option value="submitted">Submitted for Review</option>
                  <option value="under_review">Under Review</option>
                  <option value="rework_required">Rework Required</option>
                  <option value="resubmitted">Resubmitted</option>
                  <option value="completed">Approved / Completed</option>
                </select>

                <select
                  className="form-input"
                  value={employeeFilter}
                  onChange={(e) => setEmployeeFilter(e.target.value)}
                  style={{ width: 'auto', minWidth: '165px' }}
                >
                  <option value="all">All Employees</option>
                  {employees.map(emp => (
                    <option key={emp.id} value={emp.id}>
                      {emp.full_name} ({emp.short_code || 'EMP'})
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => setShowMoreFilters(prev => !prev)}
                  className="btn btn-secondary"
                  style={{
                    padding: '0.52rem 0.9rem',
                    fontSize: '0.8rem',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    backgroundColor: (showMoreFilters || extraFilterCount > 0) ? '#eff6ff' : '#ffffff',
                    borderColor: (showMoreFilters || extraFilterCount > 0) ? '#93c5fd' : '#cbd5e1',
                    color: (showMoreFilters || extraFilterCount > 0) ? '#1d4ed8' : '#334155'
                  }}
                >
                  <Filter size={14} />
                  Filters{extraFilterCount > 0 ? ` (${extraFilterCount})` : ''}
                </button>

                {hasAnyFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setEmployeeFilter('all');
                      setReviewerFilter('all');
                      setCategoryFilter('all');
                      setStatusFilter('all');
                      setPriorityFilter('all');
                      setDateFromFilter('');
                      setDateToFilter('');
                    }}
                    className="btn btn-secondary"
                    style={{ padding: '0.52rem 0.85rem', fontSize: '0.78rem', color: '#dc2626', borderColor: '#fecaca', backgroundColor: '#fef2f2' }}
                  >
                    Clear
                  </button>
                )}
              </div>

              {(showMoreFilters || extraFilterCount > 0) && (
                <div style={{
                  marginTop: '0.75rem',
                  paddingTop: '0.75rem',
                  borderTop: '1px solid #f1f5f9',
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                  gap: '0.65rem'
                }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.68rem', fontWeight: 700, color: '#64748b', marginBottom: '3px', textTransform: 'uppercase' }}>Reviewer</label>
                    <select className="form-input" value={reviewerFilter} onChange={(e) => setReviewerFilter(e.target.value)} style={{ width: '100%' }}>
                      <option value="all">All Reviewers</option>
                      {AUTHORIZED_REVIEWER_NAMES.map(name => (
                        <option key={name} value={name}>{name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.68rem', fontWeight: 700, color: '#64748b', marginBottom: '3px', textTransform: 'uppercase' }}>Category</label>
                    <select className="form-input" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} style={{ width: '100%' }}>
                      <option value="all">All Categories</option>
                      {uniqueCategories.map(cat => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.68rem', fontWeight: 700, color: '#64748b', marginBottom: '3px', textTransform: 'uppercase' }}>Priority</label>
                    <select className="form-input" value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} style={{ width: '100%' }}>
                      <option value="all">All Priorities</option>
                      <option value="urgent">Urgent</option>
                      <option value="high">High</option>
                      <option value="medium">Medium</option>
                      <option value="low">Low</option>
                    </select>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.68rem', fontWeight: 700, color: '#64748b', marginBottom: '3px', textTransform: 'uppercase' }}>From Date</label>
                    <input type="date" className="form-input" value={dateFromFilter} onChange={(e) => setDateFromFilter(e.target.value)} style={{ width: '100%' }} />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.68rem', fontWeight: 700, color: '#64748b', marginBottom: '3px', textTransform: 'uppercase' }}>To Date</label>
                    <input type="date" className="form-input" value={dateToFilter} onChange={(e) => setDateToFilter(e.target.value)} style={{ width: '100%' }} />
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* Main Content: Tasks or Scorecards Archive */}
        {activeTab === 'scorecards' ? (
          /* SCORECARDS ARCHIVE VIEW */
          <div>
            {allScorecardsList.length === 0 ? (
              <div className="glass-card" style={{ textAlign: 'center', padding: '3.5rem 1.5rem' }}>
                <Award size={36} style={{ color: 'var(--color-orange)', margin: '0 auto 1rem' }} />
                <h3 style={{ fontSize: '1.2rem', marginBottom: '0.5rem' }}>No Scorecards Issued Yet</h3>
                <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.85rem', maxWidth: '400px', margin: '0 auto', lineHeight: 1.5 }}>
                  Once you evaluate a completed task and issue an appraisal, the official verified Scorecard document will be archived here.
                </p>
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '1.25rem' }}>
                {allScorecardsList.map((t) => {
                  const sc = t.scorecard;
                  const pct = sc.percentage || 0;
                  const gradeColor = pct >= 90 ? '#10b981' : pct >= 80 ? '#3b82f6' : pct >= 70 ? '#f59e0b' : '#ef4444';

                  return (
                    <div
                      key={t.id}
                      className="glass-card"
                      style={{
                        padding: '1.35rem',
                        border: '1px solid #e2e8f0',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        gap: '1rem'
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '8px' }}>
                          <div>
                            <span style={{ fontSize: '0.72rem', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                              {t.category || 'Deliverable'}
                            </span>
                            <h4 style={{ margin: '2px 0 0', fontSize: '1.05rem', fontWeight: 700, color: '#0f172a' }}>
                              {t.title}
                            </h4>
                          </div>
                          <span style={{
                            padding: '3px 8px',
                            borderRadius: '8px',
                            fontWeight: 800,
                            fontSize: '0.78rem',
                            backgroundColor: `${gradeColor}20`,
                            color: gradeColor
                          }}>
                            {sc.grade || 'Grade A'}
                          </span>
                        </div>

                        {/* Employee info */}
                        <div style={{ padding: '8px 10px', backgroundColor: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0', marginBottom: '10px' }}>
                          <p style={{ margin: 0, fontWeight: 700, fontSize: '0.85rem', color: '#0f172a' }}>{t.employee_name}</p>
                          <p style={{ margin: '1px 0 0', fontSize: '0.72rem', color: '#64748b' }}>
                            {t.employee_code || 'EMP'} • {t.employee_position || 'Associate'}
                          </p>
                        </div>

                        {/* Score breakdown bar */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                          <span style={{ fontSize: '0.75rem', color: '#475569' }}>Score Rating</span>
                          <span style={{ fontWeight: 800, fontSize: '0.85rem', color: gradeColor }}>
                            {sc.totalScore || 0} / 50 ({pct}%)
                          </span>
                        </div>
                        <div style={{ width: '100%', height: '6px', backgroundColor: '#e2e8f0', borderRadius: '3px', overflow: 'hidden' }}>
                          <div style={{ width: `${pct}%`, height: '100%', backgroundColor: gradeColor, borderRadius: '3px' }} />
                        </div>

                        <div style={{ marginTop: '10px', fontSize: '0.75rem', color: '#64748b' }}>
                          Evaluator: <strong style={{ color: '#0f172a' }}>{sc.evaluatorName || 'Task Lead'}</strong> •{' '}
                          {new Date(sc.evaluationDate || renderNowMs).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: '0.5rem', paddingTop: '10px', borderTop: '1px solid #f1f5f9' }}>
                        <button
                          type="button"
                          onClick={() => onOpenScorecardModal(t, 'view')}
                          className="btn btn-primary"
                          style={{ flex: 1, padding: '6px 12px', fontSize: '0.8rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px' }}
                        >
                          <Eye size={14} /> View & Print Scorecard
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenScorecardModal(t, 'evaluate')}
                          className="btn btn-secondary"
                          style={{ padding: '6px 10px', fontSize: '0.8rem' }}
                          title="Edit Evaluation"
                        >
                          <Edit3 size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          /* TASKS LIST VIEW */
          <div>
            {performanceLoading ? (
              <div style={{ textAlign: 'center', padding: '3.5rem' }}>
                <Clock size={32} className="animate-spin" style={{ color: 'var(--color-orange)', margin: '0 auto 1rem' }} />
                <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.9rem' }}>Loading deliverables and scorecard evaluations...</p>
              </div>
            ) : visibleTasks.length === 0 ? (
              <div className="glass-card" style={{ textAlign: 'center', padding: '3.5rem 1.5rem' }}>
                <Target size={36} style={{ color: 'var(--color-orange)', margin: '0 auto 1rem' }} />
                <h3 style={{ fontSize: '1.2rem', marginBottom: '0.5rem' }}>No Tasks Found</h3>
                <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.85rem', maxWidth: '420px', margin: '0 auto 1.5rem', lineHeight: 1.5 }}>
                  {searchQuery || employeeFilter !== 'all' || statusFilter !== 'all'
                    ? 'No deliverables match your current filter parameters. Try resetting your search filters.'
                    : activeTab === 'awaiting_review'
                    ? 'No deliverables currently awaiting your scorecard evaluation. Great job staying on top!'
                    : `No tasks have been assigned by ${leadUser?.name} yet. Click below to assign a new deliverable.`}
                </p>
                <button
                  onClick={() => onOpenTaskModal({ assigned_by: leadUser?.name || 'Task Lead' }, 'create')}
                  className="btn btn-primary"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  <Plus size={16} /> Assign First Deliverable
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {visibleTasks.map((task) => {
                  const rev = normalizeTaskReview(task);
                  const latestSub = rev.history?.length ? rev.history[rev.history.length - 1] : null;
                  const latestDecision = [...(rev.history || [])].reverse().find(h => h.decision === 'approved' || h.decision === 'rework_required') || null;
                  const isSubmitted = task.status === 'submitted';
                  const isUnderReview = task.status === 'under_review';
                  const isRework = task.status === 'rework_required';
                  const isResubmitted = task.status === 'resubmitted';
                  const isAwaitingReview = REVIEWABLE_STATUSES.includes(task.status);
                  const isCompleted = task.status === 'completed';
                  const isInProgress = task.status === 'in_progress';
                  const isBlocked = task.status === 'waiting_client_docs';
                  const reviewSlaHours = Number(complianceConfig?.reminder_settings?.review_sla_hours || 48);
                  const subRefTime = task.submitted_at || latestSub?.submitted_at;
                  const pendingSinceMs = isAwaitingReview && subRefTime
                    ? (renderNowMs - new Date(subRefTime).getTime())
                    : 0;
                  const isReviewSlaBreached = isAwaitingReview && pendingSinceMs >= reviewSlaHours * 3600 * 1000;

                  const prio = (task.priority || 'medium').toLowerCase();
                  const prioBadge = prio === 'urgent'
                    ? { label: '🚨 Urgent', color: '#ef4444', bg: 'rgba(239,68,68,0.15)' }
                    : prio === 'high'
                    ? { label: '⚡ High', color: '#f59e0b', bg: 'rgba(245,158,11,0.15)' }
                    : prio === 'low'
                    ? { label: '☕ Low', color: '#94a3b8', bg: 'rgba(148,163,184,0.15)' }
                    : { label: '🔹 Medium', color: '#3b82f6', bg: 'rgba(59,130,246,0.15)' };

                  const isOverdue = task.due_date && new Date(task.due_date) < new Date() && !isCompleted && !isBlocked;

                  return (
                    <div
                      key={task.id}
                      className="glass-card"
                      style={{
                        padding: '1.35rem',
                        border: isBlocked
                          ? '1.5px solid rgba(245,158,11,0.5)'
                          : isRework
                          ? '1.5px solid rgba(249,115,22,0.55)'
                          : isAwaitingReview
                          ? '1.5px solid rgba(139,92,246,0.5)'
                          : isCompleted
                          ? '1px solid rgba(16,185,129,0.35)'
                          : '1px solid var(--border-color)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.85rem'
                      }}
                    >
                      {/* Top Row: Meta Badges and Employee Card */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.75rem' }}>
                        <div style={{ flex: 1, minWidth: '280px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '6px' }}>
                            <span style={{
                              padding: '2px 8px',
                              borderRadius: '6px',
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              backgroundColor: prioBadge.bg,
                              color: prioBadge.color
                            }}>
                              {prioBadge.label}
                            </span>

                            <span style={{
                              padding: '2px 8px',
                              borderRadius: '6px',
                              fontSize: '0.72rem',
                              fontWeight: 600,
                              backgroundColor: '#f1f5f9',
                              color: '#475569',
                              border: '1px solid #e2e8f0'
                            }}>
                              {task.category || 'General'}
                            </span>

                            {(task.is_compliance || task.compliance) && (
                              <span style={{
                                padding: '2px 8px',
                                borderRadius: '6px',
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                backgroundColor: '#eff6ff',
                                color: '#1d4ed8',
                                border: '1px solid #bfdbfe'
                              }}>
                                Compliance{task.compliance?.client_name ? ` • ${task.compliance.client_name}` : ''}
                              </span>
                            )}

                            <span style={{
                              padding: '2px 8px',
                              borderRadius: '6px',
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              backgroundColor: isBlocked
                                ? '#fef3c7'
                                : isCompleted
                                ? '#ecfdf5'
                                : isRework
                                ? '#ffedd5'
                                : isUnderReview
                                ? '#e0f2fe'
                                : isResubmitted
                                ? '#f3e8ff'
                                : isSubmitted
                                ? '#f5f3ff'
                                : isInProgress
                                ? '#fffbeb'
                                : '#eff6ff',
                              color: isBlocked
                                ? '#b45309'
                                : isCompleted
                                ? '#047857'
                                : isRework
                                ? '#c2410c'
                                : isUnderReview
                                ? '#0369a1'
                                : isResubmitted
                                ? '#7e22ce'
                                : isSubmitted
                                ? '#6d28d9'
                                : isInProgress
                                ? '#b45309'
                                : '#1d4ed8'
                            }}>
                              {isBlocked ? 'Blocked (Client Docs)'
                                : isCompleted ? 'Approved / Completed'
                                : isUnderReview ? 'Under Review'
                                : isResubmitted ? 'Resubmitted for Review'
                                : isRework ? 'Rework Required'
                                : isSubmitted ? 'Submitted for Review'
                                : isInProgress ? 'In Progress'
                                : 'Assigned'}
                            </span>

                            {rev.revision_count > 0 && (
                              <span style={{
                                padding: '2px 8px',
                                borderRadius: '6px',
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                backgroundColor: '#ffedd5',
                                color: '#c2410c',
                                border: '1px solid #fed7aa'
                              }}>
                                Revisions: {rev.revision_count}
                              </span>
                            )}

                            {isReviewSlaBreached && (
                              <span style={{
                                padding: '2px 8px',
                                borderRadius: '6px',
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                backgroundColor: '#fef2f2',
                                color: '#b91c1c',
                                border: '1px solid #fecaca'
                              }}>
                                Review SLA &gt;{reviewSlaHours}h
                              </span>
                            )}

                            {isBlocked ? (
                              <span style={{
                                padding: '2px 8px',
                                borderRadius: '6px',
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                backgroundColor: '#fef3c7',
                                color: '#b45309'
                              }}>
                                SLA Paused (Client Delay)
                              </span>
                            ) : isOverdue ? (
                              <span style={{
                                padding: '2px 8px',
                                borderRadius: '6px',
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                backgroundColor: '#fef2f2',
                                color: '#dc2626'
                              }}>
                                Overdue
                              </span>
                            ) : null}
                          </div>

                          <h3 style={{ fontSize: '1.2rem', fontWeight: 800, margin: '0 0 4px', color: '#0f172a' }}>
                            {task.title}
                          </h3>

                          {task.description && (
                            <p style={{ margin: '0 0 6px', fontSize: '0.85rem', color: '#475569', lineHeight: 1.55 }}>
                              {task.description}
                            </p>
                          )}
                        </div>

                        {/* Assigned Employee & Metadata (Light Mode) */}
                        <div style={{
                          padding: '8px 12px',
                          backgroundColor: '#f8fafc',
                          borderRadius: '8px',
                          border: '1px solid #e2e8f0',
                          minWidth: '205px',
                          fontSize: '0.78rem'
                        }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                            <div className="avatar-circle" style={{ width: '26px', height: '26px', fontSize: '0.75rem' }}>
                              {(task.employee_name || 'E').charAt(0)}
                            </div>
                            <div>
                              <div style={{ fontWeight: 700, color: '#0f172a', fontSize: '0.82rem' }}>{task.employee_name}</div>
                              <div style={{ color: '#64748b', fontSize: '0.72rem' }}>{task.employee_code || 'EMP'} • {task.employee_position || 'Associate'}</div>
                            </div>
                          </div>
                          <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '4px', marginTop: '4px', color: '#475569' }}>
                            Assigned By: <strong style={{ color: '#0f172a' }}>{task.assigned_by || leadUser?.name}</strong>
                          </div>
                          <div style={{ color: '#475569', marginTop: '2px' }}>
                            Reviewer: <strong style={{ color: '#6d28d9' }}>{rev.current_reviewer || task.compliance?.reviewing_lead || task.assigned_by || leadUser?.name}</strong>
                          </div>
                          <div style={{ color: '#475569', marginTop: '2px' }}>
                            Due Date: <strong style={{ color: isOverdue ? '#dc2626' : '#0f172a' }}>{task.due_date}</strong>
                          </div>
                        </div>
                      </div>

                      {/* Compliance Statutory & Internal Deadlines Bar (Light Mode) */}
                      {(task.is_compliance || task.compliance) && (
                        <div style={{
                          padding: '10px 14px',
                          backgroundColor: '#eff6ff',
                          borderRadius: '8px',
                          border: '1px solid #bfdbfe',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: '0.75rem',
                          fontSize: '0.78rem',
                          color: '#1e293b'
                        }}>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.85rem', alignItems: 'center' }}>
                            <span>
                              Client: <strong style={{ color: '#b45309' }}>{task.compliance?.client_name || 'Client'}</strong>
                            </span>
                            {task.compliance?.subcategory && (
                              <span>Type: <strong style={{ color: '#0f172a' }}>{task.compliance.subcategory}</strong></span>
                            )}
                            {task.compliance?.financial_year && (
                              <span>
                                Period: <strong style={{ color: '#334155' }}>{task.compliance.financial_year}{task.compliance?.assessment_year && task.compliance.assessment_year !== 'N/A' ? ` / ${task.compliance.assessment_year}` : ''}</strong>
                              </span>
                            )}
                            <span>
                              ⚖️ Statutory Due: <strong style={{ color: '#b45309' }}>{formatDisplayDate(task.compliance?.statutory_due_date)}</strong>
                              {task.compliance?.statutory_date_source && (
                                <span style={{ color: '#64748b', marginLeft: '4px' }}>({task.compliance.statutory_date_source === 'imported' ? 'Imported' : 'Manual'})</span>
                              )}
                            </span>
                            <span>
                              🎯 Internal Target: <strong style={{ color: '#0369a1' }}>{formatDisplayDate(task.compliance?.internal_target_date || task.due_date)}</strong>
                            </span>
                          </div>
                          {Array.isArray(task.compliance?.required_docs_checklist) && task.compliance.required_docs_checklist.length > 0 && (
                            <span style={{ color: '#334155' }}>
                              Docs: <strong>{task.compliance.required_docs_checklist.filter(d => d.received).length}/{task.compliance.required_docs_checklist.length}</strong>
                            </span>
                          )}
                        </div>
                      )}

                      {/* Client Document Delay Active Banner (Light Mode) */}
                      {(isBlocked || task.client_delay?.is_delayed) && (
                        <div style={{
                          padding: '12px 14px',
                          backgroundColor: '#fffbeb',
                          borderRadius: '8px',
                          border: '1px solid #fcd34d',
                          fontSize: '0.82rem'
                        }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <span style={{ fontWeight: 800, color: '#b45309', textTransform: 'uppercase', fontSize: '0.75rem', letterSpacing: '0.5px' }}>
                                ⏳ Waiting For Client Documents
                              </span>
                              {task.client_delay?.current_delay?.reported_at && (
                                <span style={{ padding: '2px 8px', borderRadius: '12px', fontSize: '0.72rem', fontWeight: 700, backgroundColor: '#fde68a', color: '#92400e' }}>
                                  Blocked since {new Date(task.client_delay.current_delay.reported_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => onOpenDelayModal && onOpenDelayModal(task)}
                              className="btn btn-secondary"
                              style={{ padding: '4px 10px', fontSize: '0.76rem', borderColor: '#f59e0b', color: '#92400e', backgroundColor: '#ffffff', display: 'flex', alignItems: 'center', gap: '4px' }}
                            >
                              📋 Manage Delay & Follow-ups
                            </button>
                          </div>

                          {task.client_delay?.current_delay?.description && (
                            <p style={{ margin: '0 0 8px', color: '#78350f', fontSize: '0.82rem', lineHeight: 1.5 }}>
                              <strong>Required:</strong> {task.client_delay.current_delay.description}
                            </p>
                          )}

                          {/* Missing Docs Checklist */}
                          {task.client_delay?.current_delay?.missing_docs?.length > 0 && (
                            <div style={{ marginTop: '6px', paddingTop: '6px', borderTop: '1px solid rgba(245,158,11,0.2)' }}>
                              <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#fde68a', textTransform: 'uppercase' }}>Missing Documents Checklist:</span>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '4px' }}>
                                {task.client_delay.current_delay.missing_docs.map((doc, idx) => (
                                  <span key={idx} style={{
                                    padding: '2px 8px',
                                    borderRadius: '4px',
                                    fontSize: '0.72rem',
                                    fontWeight: 600,
                                    backgroundColor: doc.received ? '#ecfdf5' : '#fef2f2',
                                    color: doc.received ? '#047857' : '#b91c1c',
                                    border: `1px solid ${doc.received ? '#a7f3d0' : '#fecaca'}`
                                  }}>
                                    {doc.received ? '✓ ' : '✗ '}{doc.name}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Latest Follow-up */}
                          {task.client_delay?.current_delay?.follow_ups?.length > 0 && (
                            <div style={{ marginTop: '8px', fontSize: '0.75rem', color: '#92400e' }}>
                              <strong>Latest Follow-up:</strong> ({task.client_delay.current_delay.follow_ups.slice(-1)[0].method} on {task.client_delay.current_delay.follow_ups.slice(-1)[0].date}): {task.client_delay.current_delay.follow_ups.slice(-1)[0].remarks}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Latest Lead Review / Rework Status Banner (Light Mode) */}
                      {(isRework || latestDecision) && (() => {
                        const reviewObj = isRework && rev.active_rework
                          ? {
                              decision: 'rework_required',
                              reviewer_name: rev.active_rework.requested_by,
                              reviewed_at: rev.active_rework.requested_at,
                              comments: rev.active_rework.reason,
                              instructions: rev.active_rework.instructions,
                              correction_checklist: rev.active_rework.correction_checklist
                            }
                          : {
                              decision: latestDecision?.decision,
                              reviewer_name: latestDecision?.reviewed_by,
                              reviewed_at: latestDecision?.reviewed_at,
                              comments: latestDecision?.review_comments,
                              instructions: latestDecision?.instructions,
                              correction_checklist: latestDecision?.correction_checklist
                            };
                        const isApprovedBanner = reviewObj.decision === 'approved';
                        return (
                          <div style={{
                            padding: '10px 14px',
                            backgroundColor: isApprovedBanner ? '#ecfdf5' : '#fff7ed',
                            borderRadius: '8px',
                            border: isApprovedBanner ? '1px solid #a7f3d0' : '1px solid #fdba74',
                            fontSize: '0.8rem'
                          }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginBottom: '4px' }}>
                              <span style={{ fontWeight: 800, color: isApprovedBanner ? '#047857' : '#c2410c', textTransform: 'uppercase', fontSize: '0.72rem' }}>
                                {isApprovedBanner ? '✅ Lead Review Approved' : '↩️ Rework Requested by Lead'}
                                {reviewObj.reviewer_name ? ` • By ${reviewObj.reviewer_name}` : ''}
                              </span>
                              <span style={{ color: '#64748b', fontSize: '0.72rem' }}>
                                {reviewObj.reviewed_at ? new Date(reviewObj.reviewed_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}
                              </span>
                            </div>
                            {reviewObj.comments && (
                              <p style={{ margin: '0 0 4px', color: '#1e293b', lineHeight: 1.45 }}>
                                {reviewObj.comments}
                              </p>
                            )}
                            {Array.isArray(reviewObj.correction_checklist) && reviewObj.correction_checklist.length > 0 && (
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '6px' }}>
                                {reviewObj.correction_checklist.map((chk, idx) => (
                                  <span key={chk.id || idx} style={{
                                    padding: '2px 8px',
                                    borderRadius: '4px',
                                    fontSize: '0.72rem',
                                    backgroundColor: chk.done ? '#ecfdf5' : '#ffedd5',
                                    color: chk.done ? '#047857' : '#9a3412',
                                    border: `1px solid ${chk.done ? '#a7f3d0' : '#fdba74'}`
                                  }}>
                                    {chk.done ? '✓ ' : '☐ '}{chk.text}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {/* Employee Submission Handover Notes (Light Mode) */}
                      {task.submission_notes && (
                        <div style={{
                          padding: '10px 14px',
                          backgroundColor: '#f5f3ff',
                          borderRadius: '8px',
                          border: '1px solid #ddd6fe',
                          fontSize: '0.82rem'
                        }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                            <span style={{ fontWeight: 700, color: '#6d28d9', textTransform: 'uppercase', fontSize: '0.72rem' }}>
                              Employee Completion Handover
                            </span>
                            <span style={{ color: '#64748b', fontSize: '0.72rem' }}>
                              {task.submitted_at ? new Date(task.submitted_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}
                            </span>
                          </div>
                          <p style={{ margin: 0, color: '#1e293b', lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>
                            "{task.submission_notes}"
                          </p>
                          {task.deliverable_url && (
                            <div style={{ marginTop: '6px' }}>
                              <a
                                href={task.deliverable_url.startsWith('http') ? task.deliverable_url : `https://${task.deliverable_url}`}
                                target="_blank"
                                rel="noreferrer"
                                style={{ color: '#b45309', fontSize: '0.78rem', textDecoration: 'underline', fontWeight: 600 }}
                              >
                                🔗 Open Attached Deliverable / Resource ↗
                              </a>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Scorecard Preview (Light Mode) */}
                      {task.scorecard && (
                        <div style={{
                          padding: '10px 14px',
                          backgroundColor: '#ecfdf5',
                          borderRadius: '8px',
                          border: '1px solid #a7f3d0',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: '0.75rem',
                          fontSize: '0.82rem'
                        }}>
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '2px' }}>
                              <span style={{ fontWeight: 800, color: '#047857', fontSize: '0.88rem' }}>
                                {task.scorecard.grade || 'Grade A'} — {task.scorecard.gradeLabel || 'Evaluated'}
                              </span>
                              <span style={{ color: '#64748b' }}>•</span>
                              <span style={{ fontWeight: 700, color: '#0f172a' }}>
                                {task.scorecard.totalScore || 0} / 50 ({task.scorecard.percentage || 0}%)
                              </span>
                            </div>
                            <div style={{ color: '#475569', fontSize: '0.75rem' }}>
                              Evaluated by <strong>{task.scorecard.evaluatorName || leadUser?.name}</strong> on{' '}
                              {new Date(task.scorecard.evaluationDate || renderNowMs).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => onOpenScorecardModal(task, 'view')}
                            className="btn btn-secondary"
                            style={{ padding: '5px 12px', fontSize: '0.78rem', display: 'flex', alignItems: 'center', gap: '5px', borderColor: '#10b981', color: '#047857', backgroundColor: '#ffffff' }}
                          >
                            <Award size={14} /> View Scorecard
                          </button>
                        </div>
                      )}

                      {/* Card Bottom Actions */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', paddingTop: '6px', borderTop: '1px solid #e2e8f0' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <select
                            value={task.status}
                            onChange={(e) => onUpdateTaskStatus(task, e.target.value)}
                            style={{
                              padding: '4px 8px',
                              borderRadius: '6px',
                              fontSize: '0.75rem',
                              backgroundColor: '#ffffff',
                              color: '#0f172a',
                              border: '1px solid #cbd5e1',
                              cursor: 'pointer'
                            }}
                          >
                            <option value="assigned">Status: Assigned</option>
                            <option value="in_progress">Status: In Progress</option>
                            <option value="waiting_client_docs">Status: Blocked (Client Docs)</option>
                            <option value="submitted">Status: Submitted for Review</option>
                            <option value="under_review">Status: Under Review</option>
                            <option value="rework_required">Status: Rework Required</option>
                            <option value="resubmitted">Status: Resubmitted</option>
                            <option value="completed" disabled={!isCompleted}>Status: Approved / Completed (via Review)</option>
                          </select>

                          <button
                            type="button"
                            onClick={() => onOpenDelayModal && onOpenDelayModal(task)}
                            className="btn btn-secondary"
                            style={{
                              padding: '4px 8px',
                              fontSize: '0.74rem',
                              borderColor: isBlocked ? 'rgba(245,158,11,0.5)' : undefined,
                              color: isBlocked ? '#f59e0b' : undefined,
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px'
                            }}
                            title="Manage Client Document Delay & Follow-ups"
                          >
                            <Clock size={12} /> {isBlocked ? 'Manage Delay' : 'Log Delay'}
                          </button>

                          {(rev.history.length > 0 || isRework || isAwaitingReview || isCompleted) && (
                            <button
                              type="button"
                              onClick={() => onOpenReviewModal(task, 'history')}
                              className="btn btn-secondary"
                              style={{ padding: '4px 8px', fontSize: '0.74rem', display: 'flex', alignItems: 'center', gap: '4px', borderColor: '#ddd6fe', backgroundColor: '#f5f3ff', color: '#6d28d9' }}
                              title="Inspect Immutable Submission & Review Audit Timeline"
                            >
                              <History size={12} /> Review History ({rev.history.length})
                            </button>
                          )}

                          <span style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>
                            Assigned {new Date(task.assigned_at || renderNowMs).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
                          </span>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                          {/* Quick Mark Under Review + Prominent Lead Review Button */}
                          {isAwaitingReview && !isUnderReview && (
                            <button
                              type="button"
                              onClick={() => onMarkUnderReview(task)}
                              className="btn btn-secondary"
                              style={{ padding: '5px 10px', fontSize: '0.76rem', display: 'flex', alignItems: 'center', gap: '4px', borderColor: 'rgba(56,189,248,0.45)', color: '#38bdf8' }}
                              title="Mark as Under Review and claim review lock"
                            >
                              <Eye size={13} /> Mark Under Review
                            </button>
                          )}

                          {isAwaitingReview && (
                            <button
                              type="button"
                              onClick={() => onOpenReviewModal(task, 'review')}
                              className="btn btn-primary"
                              style={{
                                padding: '5px 14px',
                                fontSize: '0.8rem',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '5px',
                                backgroundColor: '#8b5cf6',
                                borderColor: '#8b5cf6',
                                color: '#fff',
                                fontWeight: 700
                              }}
                            >
                              <UserCheck size={14} /> Review Submission
                            </button>
                          )}

                          {/* Legacy read-only scorecard button if a historical task already has one; ratings are now done monthly on Report Cards */}
                          {task.scorecard && (
                            <button
                              type="button"
                              onClick={() => onOpenScorecardModal(task, 'view')}
                              className="btn btn-secondary"
                              style={{ padding: '5px 10px', fontSize: '0.78rem', display: 'flex', alignItems: 'center', gap: '4px' }}
                              title="View Historical Scorecard"
                            >
                              <Eye size={13} /> View Scorecard
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => onOpenTaskModal(task, 'edit')}
                            className="btn btn-secondary"
                            style={{ padding: '5px 8px', fontSize: '0.78rem' }}
                            title="Edit Deliverable"
                          >
                            <Edit3 size={13} />
                          </button>

                          <button
                            type="button"
                            onClick={(e) => onDeleteTask(task, e)}
                            className="btn btn-danger"
                            style={{ padding: '5px 8px', fontSize: '0.78rem' }}
                            title="Delete Task"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
        </>
        )}
      </div>
    </div>
  );
};

export default PerformanceDashboard;
