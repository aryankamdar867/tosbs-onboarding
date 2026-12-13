import React, { useState } from 'react';
import {
  Users, CheckSquare, Clock, FileText, CheckCircle2,
  Star, Plus, Search, Eye, Edit3, Trash2, LogOut,
  Target, Award, TrendingUp, Filter, RefreshCw, Send, AlertCircle,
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
  const myCompletedCount = myTasksList.filter(t => t.status === 'completed' && t.scorecard).length;

  const myEvaluatedList = myTasksList.filter(t => t.scorecard && t.scorecard.percentage != null);
  const myAvgScore = myEvaluatedList.length > 0
    ? Math.round(myEvaluatedList.reduce((acc, t) => acc + Number(t.scorecard.percentage || 0), 0) / myEvaluatedList.length)
    : 0;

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
        width: '270px',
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
        {/* Brand Header */}
        <div style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid #f1f5f9' }}>
          <div style={{ backgroundColor: '#ffffff', padding: '4px 0', display: 'inline-flex', alignItems: 'center' }}>
            <img src="/Capture.JPG" alt="TOSBS Logo" style={{ height: '32px', objectFit: 'contain' }} />
          </div>
          <div style={{ marginTop: '0.75rem' }}>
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
          padding: '1rem 1.25rem',
          margin: '0.75rem 1rem',
          backgroundColor: '#fffbeb',
          borderRadius: '10px',
          border: '1px solid rgba(200,146,42,0.3)',
          display: 'flex',
          alignItems: 'center',
          gap: '0.75rem'
        }}>
          <div style={{
            width: '38px',
            height: '38px',
            borderRadius: '10px',
            backgroundColor: 'var(--color-orange)',
            color: '#ffffff',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontWeight: 800,
            fontSize: '0.9rem',
            flexShrink: 0
          }}>
            {leadUser?.avatar || 'TL'}
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <p style={{ margin: 0, fontWeight: 700, fontSize: '0.92rem', color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {leadUser?.name}
            </p>
            <p style={{ margin: '1px 0 0', fontSize: '0.72rem', color: '#b45309', fontWeight: 600 }}>
              {leadUser?.title || 'Task Lead'}
            </p>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav style={{ padding: '0.75rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.35rem', flexGrow: 1, overflowY: 'auto' }}>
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
            <span style={{ flex: 1 }}>Scorecards Archive</span>
            {allScorecardsList.length > 0 && (
              <span style={{ fontSize: '0.7rem', fontWeight: 800, padding: '2px 7px', borderRadius: '10px', backgroundColor: '#d1fae5', color: '#047857' }}>
                {allScorecardsList.length}
              </span>
            )}
          </button>

          {/* Quick Action Button */}
          <div style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid #f1f5f9' }}>
            <button
              onClick={() => onOpenTaskModal({ assigned_by: leadUser?.name || 'Task Lead' }, 'create')}
              className="btn btn-primary"
              style={{ width: '100%', justifyContent: 'center', display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <Plus size={16} /> Assign Deliverable
            </button>
          </div>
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
      <div style={{ flex: 1, padding: '2rem 2.5rem', overflowY: 'auto', minWidth: 0 }}>
        {/* Top Header Bar */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem', marginBottom: '2rem' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
              <span style={{ fontSize: '0.75rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--color-orange)', letterSpacing: '0.8px' }}>
                Task Management Portal
              </span>
              <span style={{ padding: '2px 8px', borderRadius: '10px', fontSize: '0.72rem', fontWeight: 700, backgroundColor: '#e2e8f0', color: '#0f172a' }}>
                Lead: {leadUser?.name}
              </span>
            </div>
            <h1 style={{ fontSize: '1.9rem', fontWeight: 800, margin: '0 0 4px', color: '#0f172a' }}>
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
            <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--color-text-secondary)' }}>
              {activeTab === 'compliance_calendar'
                ? 'Manage GST, Income Tax, TDS & Audit statutory deadlines, internal targets, and compliance tasks.'
                : activeTab === 'monthly_reports'
                ? 'Generate, review, add lead feedback, finalize snapshots, and export monthly employee performance reports.'
                : activeTab === 'workload_radar'
                ? 'Monitor employee active task load, estimated hours, bottlenecks, and available team capacity.'
                : 'Assign tasks, monitor employee progress, review deliverables, and generate official scorecards.'}
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', position: 'relative' }}>
            <button
              type="button"
              onClick={() => {
                if (onOpenNotificationCenter) onOpenNotificationCenter();
                else setShowAlertsPanel(prev => !prev);
              }}
              className="btn btn-secondary"
              style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem', padding: '0.55rem 0.9rem', color: '#0f172a', backgroundColor: '#ffffff', borderColor: unreadNotificationCount > 0 ? '#f59e0b' : '#cbd5e1' }}
            >
              <Bell size={15} color={unreadNotificationCount > 0 || leadNotifications.length > 0 ? '#d97706' : '#64748b'} />
              Notifications
              {unreadNotificationCount > 0 ? (
                <span style={{ padding: '1px 7px', borderRadius: '10px', fontSize: '0.7rem', fontWeight: 800, backgroundColor: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca' }}>
                  {unreadNotificationCount}
                </span>
              ) : (
                <span>({leadNotifications.length})</span>
              )}
            </button>
            <button
              onClick={onRefreshTasks}
              className="btn btn-secondary"
              style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem', padding: '0.55rem 1rem', color: '#0f172a', backgroundColor: '#ffffff', borderColor: '#cbd5e1' }}
            >
              <RefreshCw size={15} /> Refresh
            </button>
            <button
              onClick={() => onOpenTaskModal({ assigned_by: leadUser?.name || 'Task Lead' }, 'create')}
              className="btn btn-primary"
              style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem', padding: '0.55rem 1.25rem' }}
            >
              <Plus size={16} /> Assign Task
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
        {/* Compliance Deadlines Summary Strip (Light Mode) */}
        <div style={{
          padding: '1rem 1.25rem',
          backgroundColor: '#eff6ff',
          border: '1px solid #bfdbfe',
          borderRadius: '14px',
          marginBottom: '1.25rem',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '1rem'
        }}>
          <div>
            <div style={{ fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', color: '#1d4ed8', letterSpacing: '0.6px' }}>
              Compliance Overview ({leadUser?.id === 'hr' ? 'Firm-Wide' : `${leadUser?.name}'s Scope`})
            </div>
            <div style={{ display: 'flex', gap: '1.1rem', flexWrap: 'wrap', marginTop: '6px', fontSize: '0.82rem', color: '#1e293b' }}>
              <span>Active: <strong>{compStats.active}</strong></span>
              <span style={{ color: '#b45309' }}>Due ≤7d: <strong>{compStats.due7}</strong></span>
              <span style={{ color: '#0369a1' }}>Due ≤15d: <strong>{compStats.due15}</strong></span>
              <span style={{ color: compStats.overdue > 0 ? '#dc2626' : '#64748b' }}>Overdue: <strong>{compStats.overdue}</strong></span>
              <span style={{ color: '#6d28d9' }}>Awaiting Review: <strong>{compStats.awaitingReview}</strong></span>
              <span style={{ color: '#047857' }}>Completed: <strong>{compStats.completed}</strong></span>
            </div>
            <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap', marginTop: '6px', fontSize: '0.74rem', color: '#475569' }}>
              {['GST', 'Income Tax', 'TDS', 'Audit'].map(cat => (
                <span key={cat} style={{ padding: '2px 8px', borderRadius: '6px', backgroundColor: '#ffffff', border: '1px solid #cbd5e1', color: '#334155' }}>
                  {cat}: <strong>{compStats.byCat[cat] || 0}</strong>
                </span>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('compliance_calendar')}
            style={{
              padding: '0.55rem 1rem',
              backgroundColor: '#2563eb',
              border: '1px solid #1d4ed8',
              color: '#ffffff',
              borderRadius: '8px',
              cursor: 'pointer',
              fontSize: '0.82rem',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              gap: '6px'
            }}
          >
            <Calendar size={15} /> Open Compliance Calendar →
          </button>
        </div>

        {/* KPI Metrics Cards */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '1rem', marginBottom: '1.75rem' }}>
          <div className="glass-card" style={{ padding: '1.25rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                  {leadUser?.id === 'hr' ? 'Total Deliverables' : `Assigned by ${leadUser?.name}`}
                </p>
                <h3 style={{ margin: '4px 0 0', fontSize: '1.8rem', fontWeight: 800 }}>{myTasksCount}</h3>
              </div>
              <div style={{ width: '40px', height: '40px', borderRadius: '10px', backgroundColor: 'rgba(200,146,42,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-orange)' }}>
                <CheckSquare size={20} />
              </div>
            </div>
          </div>

          <div className="glass-card" style={{ padding: '1.25rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>In Progress</p>
                <h3 style={{ margin: '4px 0 0', fontSize: '1.8rem', fontWeight: 800, color: '#f59e0b' }}>{myInProgCount}</h3>
              </div>
              <div style={{ width: '40px', height: '40px', borderRadius: '10px', backgroundColor: 'rgba(245,158,11,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#f59e0b' }}>
                <Clock size={20} />
              </div>
            </div>
          </div>

          <div className="glass-card" style={{
            padding: '1.25rem',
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
                  <p style={{ margin: 0, fontSize: '0.75rem', color: myBlockedCount > 0 ? '#b45309' : 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: myBlockedCount > 0 ? 700 : 500 }}>Blocked: Client Docs</p>
                  {myBlockedCount > 0 && <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#f59e0b' }} />}
                </div>
                <h3 style={{ margin: '4px 0 0', fontSize: '1.8rem', fontWeight: 800, color: '#d97706' }}>{myBlockedCount}</h3>
              </div>
              <div style={{ width: '40px', height: '40px', borderRadius: '10px', backgroundColor: '#fef3c7', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#d97706' }}>
                <Clock size={20} />
              </div>
            </div>
          </div>

          <div className="glass-card" style={{
            padding: '1.25rem',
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
                  <p style={{ margin: 0, fontSize: '0.75rem', color: '#6d28d9', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: 700 }}>Awaiting Review</p>
                  {myAwaitingCount > 0 && <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#7c3aed' }} />}
                </div>
                <h3 style={{ margin: '4px 0 0', fontSize: '1.8rem', fontWeight: 800, color: '#6d28d9' }}>{myAwaitingCount}</h3>
              </div>
              <div style={{ width: '40px', height: '40px', borderRadius: '10px', backgroundColor: '#ede9fe', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6d28d9' }}>
                <FileText size={20} />
              </div>
            </div>
          </div>

          <div className="glass-card" style={{ padding: '1.25rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Scorecards Issued</p>
                <h3 style={{ margin: '4px 0 0', fontSize: '1.8rem', fontWeight: 800, color: '#10b981' }}>{myCompletedCount}</h3>
              </div>
              <div style={{ width: '40px', height: '40px', borderRadius: '10px', backgroundColor: 'rgba(16,185,129,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#10b981' }}>
                <CheckCircle2 size={20} />
              </div>
            </div>
          </div>

          <div className="glass-card" style={{ padding: '1.25rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Avg Rating Awarded</p>
                <h3 style={{ margin: '4px 0 0', fontSize: '1.8rem', fontWeight: 800, color: 'var(--color-orange)' }}>
                  {myEvaluatedList.length > 0 ? `${myAvgScore}%` : '—'}
                </h3>
              </div>
              <div style={{ width: '40px', height: '40px', borderRadius: '10px', backgroundColor: 'rgba(200,146,42,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-orange)' }}>
                <Star size={20} />
              </div>
            </div>
          </div>
        </div>

        {/* Lead Review & Revision Workflow Metrics Strip (Light Mode) */}
        <div className="glass-card" style={{
          padding: '1rem 1.25rem',
          marginBottom: '1.25rem',
          border: '1px solid #ddd6fe',
          background: 'linear-gradient(135deg, #f5f3ff 0%, #ffffff 100%)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem' }}>
            <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#6d28d9', textTransform: 'uppercase', letterSpacing: '0.6px' }}>
              🔍 Lead Review & Revision Pipeline Metrics
            </span>
            <span style={{ fontSize: '0.72rem', color: '#64748b' }}>
              Reflects current employee / reviewer / category / date filters
            </span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: '0.75rem' }}>
            <div style={{ padding: '8px 12px', borderRadius: '8px', backgroundColor: '#ffffff', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '0.68rem', color: '#64748b', textTransform: 'uppercase' }}>Awaiting Review</div>
              <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#6d28d9' }}>{reviewMetrics.awaitingReview}</div>
            </div>
            <div style={{ padding: '8px 12px', borderRadius: '8px', backgroundColor: '#ffffff', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '0.68rem', color: '#64748b', textTransform: 'uppercase' }}>Under Review</div>
              <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#0284c7' }}>{reviewMetrics.underReview}</div>
            </div>
            <div style={{ padding: '8px 12px', borderRadius: '8px', backgroundColor: '#ffffff', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '0.68rem', color: '#64748b', textTransform: 'uppercase' }}>Rework Required</div>
              <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#ea580c' }}>{reviewMetrics.reworkRequired}</div>
            </div>
            <div style={{ padding: '8px 12px', borderRadius: '8px', backgroundColor: '#ffffff', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '0.68rem', color: '#64748b', textTransform: 'uppercase' }}>Approved This Month</div>
              <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#0f9d6e' }}>{reviewMetrics.approvedThisMonth}</div>
            </div>
            <div style={{ padding: '8px 12px', borderRadius: '8px', backgroundColor: '#ffffff', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '0.68rem', color: '#64748b', textTransform: 'uppercase' }}>First-Time Approval Rate</div>
              <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#b45309' }}>
                {reviewMetrics.firstTimeApprovalRate !== null ? `${reviewMetrics.firstTimeApprovalRate}%` : '—'}
              </div>
            </div>
            <div style={{ padding: '8px 12px', borderRadius: '8px', backgroundColor: '#ffffff', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '0.68rem', color: '#64748b', textTransform: 'uppercase' }}>Avg Review Turnaround</div>
              <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#0f172a' }}>
                {reviewMetrics.avgTurnaroundStr || '—'}
              </div>
            </div>
          </div>
        </div>

        {/* Filter & Search Bar */}
        <div className="glass-card" style={{ padding: '1.25rem', marginBottom: '1.5rem' }}>
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ position: 'relative', flex: 1, minWidth: '240px' }}>
              <Search size={16} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-muted)' }} />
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

            <select
              className="form-input"
              value={reviewerFilter}
              onChange={(e) => setReviewerFilter(e.target.value)}
              style={{ width: 'auto', minWidth: '145px' }}
            >
              <option value="all">All Reviewers</option>
              {AUTHORIZED_REVIEWER_NAMES.map(name => (
                <option key={name} value={name}>Reviewer: {name}</option>
              ))}
            </select>

            <select
              className="form-input"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              style={{ width: 'auto', minWidth: '145px' }}
            >
              <option value="all">All Categories</option>
              {uniqueCategories.map(cat => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>

            <select
              className="form-input"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              style={{ width: 'auto', minWidth: '165px' }}
            >
              <option value="all">All Statuses</option>
              <option value="assigned">Assigned</option>
              <option value="in_progress">In Progress</option>
              <option value="waiting_client_docs">⏳ Blocked (Client Docs)</option>
              <option value="submitted">📤 Submitted for Review</option>
              <option value="under_review">🔎 Under Review</option>
              <option value="rework_required">↩️ Rework Required</option>
              <option value="resubmitted">🔄 Resubmitted</option>
              <option value="completed">✅ Approved / Completed</option>
            </select>

            <select
              className="form-input"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              style={{ width: 'auto', minWidth: '130px' }}
            >
              <option value="all">All Priorities</option>
              <option value="urgent">🚨 Urgent</option>
              <option value="high">⚡ High</option>
              <option value="medium">🔹 Medium</option>
              <option value="low">☕ Low</option>
            </select>

            <input
              type="date"
              className="form-input"
              value={dateFromFilter}
              onChange={(e) => setDateFromFilter(e.target.value)}
              style={{ width: 'auto', minWidth: '135px' }}
              title="From date (submission / target / due)"
            />
            <input
              type="date"
              className="form-input"
              value={dateToFilter}
              onChange={(e) => setDateToFilter(e.target.value)}
              style={{ width: 'auto', minWidth: '135px' }}
              title="To date (submission / target / due)"
            />

            {(searchQuery || employeeFilter !== 'all' || reviewerFilter !== 'all' || categoryFilter !== 'all' || statusFilter !== 'all' || priorityFilter !== 'all' || dateFromFilter || dateToFilter) && (
              <button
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
                style={{ padding: '6px 12px', fontSize: '0.78rem' }}
              >
                Reset Filters
              </button>
            )}
          </div>
        </div>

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
                  const isAssigned = task.status === 'assigned';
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
                              backgroundColor: 'rgba(255,255,255,0.06)',
                              color: 'var(--color-text-secondary)'
                            }}>
                              {task.category || 'General'}
                            </span>

                            {(task.is_compliance || task.compliance) && (
                              <span style={{
                                padding: '2px 8px',
                                borderRadius: '6px',
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                backgroundColor: 'rgba(59,130,246,0.18)',
                                color: '#93c5fd',
                                border: '1px solid rgba(59,130,246,0.35)'
                              }}>
                                ⚖️ Compliance{task.compliance?.client_name ? ` • ${task.compliance.client_name}` : ''}
                              </span>
                            )}

                            <span style={{
                              padding: '2px 8px',
                              borderRadius: '6px',
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              backgroundColor: isBlocked
                                ? 'rgba(245,158,11,0.2)'
                                : isCompleted
                                ? 'rgba(16,185,129,0.15)'
                                : isRework
                                ? 'rgba(249,115,22,0.2)'
                                : isUnderReview
                                ? 'rgba(14,165,233,0.2)'
                                : isResubmitted
                                ? 'rgba(168,85,247,0.22)'
                                : isSubmitted
                                ? 'rgba(139,92,246,0.18)'
                                : isInProgress
                                ? 'rgba(245,158,11,0.15)'
                                : 'rgba(56,189,248,0.15)',
                              color: isBlocked
                                ? '#f59e0b'
                                : isCompleted
                                ? '#10b981'
                                : isRework
                                ? '#fb923c'
                                : isUnderReview
                                ? '#38bdf8'
                                : isResubmitted
                                ? '#d8b4fe'
                                : isSubmitted
                                ? '#a78bfa'
                                : isInProgress
                                ? '#f59e0b'
                                : '#38bdf8'
                            }}>
                              {isBlocked ? '⏳ Blocked (Client Docs)'
                                : isCompleted ? '✓ Approved / Completed'
                                : isUnderReview ? '🔎 Under Review'
                                : isResubmitted ? '🔄 Resubmitted for Review'
                                : isRework ? '↩️ Rework Required'
                                : isSubmitted ? '📤 Submitted for Review'
                                : isInProgress ? '⚙️ In Progress'
                                : '📌 Assigned'}
                            </span>

                            {rev.revision_count > 0 && (
                              <span style={{
                                padding: '2px 8px',
                                borderRadius: '6px',
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                backgroundColor: 'rgba(249,115,22,0.16)',
                                color: '#fdba74',
                                border: '1px solid rgba(249,115,22,0.3)'
                              }}>
                                🔄 Revisions: {rev.revision_count}
                              </span>
                            )}

                            {isReviewSlaBreached && (
                              <span style={{
                                padding: '2px 8px',
                                borderRadius: '6px',
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                backgroundColor: 'rgba(239,68,68,0.2)',
                                color: '#fca5a5',
                                border: '1px solid rgba(239,68,68,0.35)'
                              }}>
                                ⏰ Review SLA &gt;{reviewSlaHours}h
                              </span>
                            )}

                            {isBlocked ? (
                              <span style={{
                                padding: '2px 8px',
                                borderRadius: '6px',
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                backgroundColor: 'rgba(245,158,11,0.15)',
                                color: '#fde68a'
                              }}>
                                ⏳ SLA Paused (Client Delay)
                              </span>
                            ) : isOverdue ? (
                              <span style={{
                                padding: '2px 8px',
                                borderRadius: '6px',
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                backgroundColor: 'rgba(239,68,68,0.2)',
                                color: '#ef4444'
                              }}>
                                ⚠️ Overdue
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
                              style={{ padding: '4px 8px', fontSize: '0.74rem', display: 'flex', alignItems: 'center', gap: '4px', borderColor: 'rgba(139,92,246,0.35)', color: '#c4b5fd' }}
                              title="Inspect Immutable Submission & Review Audit Timeline"
                            >
                              <History size={12} /> Review History ({rev.history.length})
                            </button>
                          )}

                          <span style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>
                            Assigned {new Date(task.assigned_at || Date.now()).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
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

                          {/* Prominent Scorecard Button for Lead (Unlocked on Approval) */}
                          {isCompleted && !task.scorecard ? (
                            <button
                              type="button"
                              onClick={() => onOpenScorecardModal(task, 'evaluate')}
                              className="btn btn-primary"
                              style={{
                                padding: '5px 14px',
                                fontSize: '0.8rem',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '5px',
                                backgroundColor: 'var(--color-orange)',
                                color: '#000',
                                fontWeight: 700
                              }}
                            >
                              <Star size={14} /> Fill Scorecard
                            </button>
                          ) : task.scorecard ? (
                            <button
                              type="button"
                              onClick={() => onOpenScorecardModal(task, 'evaluate')}
                              className="btn btn-secondary"
                              style={{ padding: '5px 10px', fontSize: '0.78rem', display: 'flex', alignItems: 'center', gap: '4px' }}
                              title="Edit Scorecard"
                            >
                              <Edit3 size={13} /> Edit Scorecard
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onOpenScorecardModal(task, 'evaluate')}
                              className="btn btn-secondary"
                              style={{ padding: '5px 10px', fontSize: '0.76rem', display: 'flex', alignItems: 'center', gap: '4px', opacity: 0.72 }}
                              title="Final Scorecard requires Lead Review approval first"
                            >
                              <Star size={13} /> Scorecard Locked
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
