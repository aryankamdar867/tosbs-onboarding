import { useState, useMemo, useCallback } from 'react';
import {
  Calendar, List, BarChart3, Plus, Settings, Download, Search,
  ChevronLeft, ChevronRight, Clock, Edit3, Trash2, Star, History, Columns
} from 'lucide-react';
import {
  DEFAULT_COMPLIANCE_CATEGORIES,
  REVIEWING_LEADS,
  getTodayISTString,
  getFinancialYearOptions,
  getAssessmentYearOptions,
  getEffectiveDeadlineStatus,
  formatDisplayDate,
  buildComplianceReportData
} from '../utils/complianceHelpers';
import { exportComplianceReportToExcel } from '../utils/complianceExcelExport';

/**
 * ComplianceCalendarView
 * Unified Compliance Calendar, Deadline Monitor, and Reporting hub
 * inside the existing PerformanceDashboard.
 */
export const ComplianceCalendarView = ({
  leadUser,
  mergedComplianceItems = [],
  employees = [],
  complianceConfig = null,
  onOpenCalendarModal = () => {},
  onOpenConfigModal = () => {},
  onOpenScorecardModal = () => {},
  onOpenDelayModal = () => {},
  onDeleteCalendarEntry = () => {}
}) => {
  const todayStr = getTodayISTString();
  const isHrAdmin = leadUser?.id === 'hr';

  // View modes: 'month' | 'week' | 'list' | 'reports'
  const [viewMode, setViewMode] = useState('month');
  // Scope: HR Admin sees Firm-Wide by default; Leads default to 'my_scope' with toggle to 'firm_wide'
  const [scopeMode, setScopeMode] = useState(isHrAdmin ? 'firm_wide' : 'my_scope');

  // Navigation date anchor for month / week calendar
  const [cursorDate, setCursorDate] = useState(() => {
    const d = new Date(`${todayStr}T00:00:00`);
    return Number.isNaN(d.getTime()) ? new Date() : d;
  });

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [clientFilter, setClientFilter] = useState('all');
  const [fyFilter, setFyFilter] = useState('all');
  const [ayFilter, setAyFilter] = useState('all');
  const [employeeFilter, setEmployeeFilter] = useState('all');
  const [leadFilter, setLeadFilter] = useState('all');
  const [urgencyFilter, setUrgencyFilter] = useState('all'); // 'all' | 'upcoming' | 'due_7' | 'due_15' | 'overdue' | 'blocked' | 'awaiting_review' | 'completed'

  const categories = complianceConfig?.categories || DEFAULT_COMPLIANCE_CATEGORIES;

  const getCategoryColor = useCallback((catName) => {
    const found = categories.find(c => c.name === catName);
    return found?.color || '#c8922a';
  }, [categories]);

  // Scope filter helper for Lead vs Firm-Wide
  const scopedItems = useMemo(() => {
    return mergedComplianceItems.filter((item) => {
      if (scopeMode === 'firm_wide' || isHrAdmin) return true;
      const myName = (leadUser?.name || '').toLowerCase().trim();
      const myUser = (leadUser?.username || '').toLowerCase().trim();
      const rev = (item.reviewing_lead || '').toLowerCase().trim();
      const createdBy = (item.created_by || '').toLowerCase().trim();
      return rev.includes(myName) || rev.includes(myUser) || createdBy.includes(myName);
    });
  }, [mergedComplianceItems, scopeMode, isHrAdmin, leadUser]);

  // Unique clients & FYs in current data for filter dropdowns
  const uniqueClients = useMemo(() => {
    const set = new Set(mergedComplianceItems.map(i => i.client_name).filter(Boolean));
    return Array.from(set).sort();
  }, [mergedComplianceItems]);

  // Compliance KPI Metrics (computed on scopedItems)
  const metrics = useMemo(() => {
    let active = 0;
    let due7 = 0;
    let due15 = 0;
    let overdue = 0;
    let completed = 0;
    let awaitingReview = 0;
    const byCategory = {};

    for (const cat of categories) {
      byCategory[cat.name] = { total: 0, active: 0, overdue: 0, completed: 0, color: cat.color || '#c8922a' };
    }

    for (const item of scopedItems) {
      const eff = getEffectiveDeadlineStatus(item, todayStr);
      const cat = item.category || 'Other Compliance';
      if (!byCategory[cat]) {
        byCategory[cat] = { total: 0, active: 0, overdue: 0, completed: 0, color: getCategoryColor(cat) };
      }
      byCategory[cat].total += 1;

      if (eff.isCompleted) {
        completed += 1;
        byCategory[cat].completed += 1;
      } else {
        active += 1;
        byCategory[cat].active += 1;
        if (eff.isOverdue) {
          overdue += 1;
          byCategory[cat].overdue += 1;
        }
        if (eff.isDueWithin7) due7 += 1;
        if (eff.isDueWithin15) due15 += 1;
        if (eff.isAwaitingReview) awaitingReview += 1;
      }
    }

    return { active, due7, due15, overdue, completed, awaitingReview, byCategory };
  }, [scopedItems, categories, todayStr, getCategoryColor]);

  // Apply all filters
  const filteredItems = useMemo(() => {
    return scopedItems.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (clientFilter !== 'all' && item.client_name !== clientFilter) return false;
      if (fyFilter !== 'all' && item.financial_year !== fyFilter) return false;
      if (ayFilter !== 'all' && item.assessment_year !== ayFilter) return false;
      if (employeeFilter !== 'all' && item.assigned_employee_id !== employeeFilter) return false;
      if (leadFilter !== 'all' && !(item.reviewing_lead || '').toLowerCase().includes(leadFilter.toLowerCase())) return false;

      const eff = getEffectiveDeadlineStatus(item, todayStr);
      if (urgencyFilter === 'upcoming' && (eff.isCompleted || eff.isOverdue)) return false;
      if (urgencyFilter === 'due_7' && !eff.isDueWithin7) return false;
      if (urgencyFilter === 'due_15' && !eff.isDueWithin15) return false;
      if (urgencyFilter === 'overdue' && !eff.isOverdue) return false;
      if (urgencyFilter === 'blocked' && !eff.isBlockedClient) return false;
      if (urgencyFilter === 'awaiting_review' && !eff.isAwaitingReview) return false;
      if (urgencyFilter === 'completed' && !eff.isCompleted) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const hay = [
          item.compliance_name,
          item.client_name,
          item.category,
          item.subcategory,
          item.financial_year,
          item.assessment_year,
          item.assigned_employee_name,
          item.reviewing_lead,
          item.description
        ].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [
    scopedItems, categoryFilter, clientFilter, fyFilter, ayFilter,
    employeeFilter, leadFilter, urgencyFilter, searchQuery, todayStr
  ]);

  const reportData = useMemo(() => buildComplianceReportData(filteredItems, todayStr), [filteredItems, todayStr]);

  // Helper to get calendar events mapped by date YYYY-MM-DD (shows both Statutory and Internal dates distinctly!)
  const eventsByDate = useMemo(() => {
    const map = new Map();
    const pushEvent = (dateStr, ev) => {
      if (!dateStr) return;
      const key = String(dateStr).split('T')[0];
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(ev);
    };

    for (const item of filteredItems) {
      const eff = getEffectiveDeadlineStatus(item, todayStr);
      if (item.statutory_due_date) {
        pushEvent(item.statutory_due_date, {
          type: 'statutory',
          item,
          eff
        });
      }
      if (item.internal_target_date && item.internal_target_date !== item.statutory_due_date) {
        pushEvent(item.internal_target_date, {
          type: 'internal',
          item,
          eff
        });
      } else if (item.internal_target_date && !item.statutory_due_date) {
        pushEvent(item.internal_target_date, {
          type: 'internal',
          item,
          eff
        });
      }
    }
    return map;
  }, [filteredItems, todayStr]);

  // Month Grid Helpers
  const monthGridDays = useMemo(() => {
    const year = cursorDate.getFullYear();
    const month = cursorDate.getMonth();
    const firstDayOfMonth = new Date(year, month, 1);
    const startWeekday = firstDayOfMonth.getDay(); // 0=Sun
    const gridStart = new Date(year, month, 1 - startWeekday);

    const days = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(gridStart);
      d.setDate(gridStart.getDate() + i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      days.push({
        date: d,
        iso,
        isCurrentMonth: d.getMonth() === month,
        isToday: iso === todayStr
      });
    }
    return days;
  }, [cursorDate, todayStr]);

  // Week Grid Helpers
  const weekGridDays = useMemo(() => {
    const d = new Date(cursorDate);
    const dayOfWeek = d.getDay();
    const weekStart = new Date(d);
    weekStart.setDate(d.getDate() - dayOfWeek);

    const days = [];
    for (let i = 0; i < 7; i++) {
      const cur = new Date(weekStart);
      cur.setDate(weekStart.getDate() + i);
      const iso = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(cur.getDate()).padStart(2, '0')}`;
      days.push({
        date: cur,
        iso,
        label: cur.toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' }),
        isToday: iso === todayStr
      });
    }
    return days;
  }, [cursorDate, todayStr]);

  const navigateCalendar = (dir) => {
    const next = new Date(cursorDate);
    if (viewMode === 'week') {
      next.setDate(next.getDate() + dir * 7);
    } else {
      next.setMonth(next.getMonth() + dir);
    }
    setCursorDate(next);
  };

  const resetFilters = () => {
    setSearchQuery('');
    setCategoryFilter('all');
    setClientFilter('all');
    setFyFilter('all');
    setAyFilter('all');
    setEmployeeFilter('all');
    setLeadFilter('all');
    setUrgencyFilter('all');
  };

  const hasActiveFilters =
    searchQuery || categoryFilter !== 'all' || clientFilter !== 'all' ||
    fyFilter !== 'all' || ayFilter !== 'all' || employeeFilter !== 'all' ||
    leadFilter !== 'all' || urgencyFilter !== 'all';

  const darkCardStyle = {
    backgroundColor: '#0f172a',
    border: '1px solid rgba(255,255,255,0.1)',
    borderRadius: '14px',
    padding: '1.25rem',
    color: '#f8fafc'
  };

  const darkInputStyle = {
    padding: '0.5rem 0.75rem',
    backgroundColor: '#1e293b',
    color: '#f8fafc',
    border: '1px solid rgba(255,255,255,0.15)',
    borderRadius: '8px',
    fontSize: '0.82rem',
    outline: 'none'
  };

  const getStatusChip = (item, eff) => {
    if (eff.isCompleted) return { label: '✓ Completed', bg: 'rgba(16,185,129,0.18)', color: '#34d399', border: 'rgba(16,185,129,0.4)' };
    if (eff.isBlockedClient) return { label: '⏳ Blocked (Client Docs)', bg: 'rgba(245,158,11,0.18)', color: '#fbbf24', border: 'rgba(245,158,11,0.4)' };
    if (eff.isOverdue) return { label: '🚨 Overdue', bg: 'rgba(239,68,68,0.2)', color: '#f87171', border: 'rgba(239,68,68,0.45)' };
    if (eff.isAwaitingReview) return { label: '📋 Awaiting Review', bg: 'rgba(139,92,246,0.2)', color: '#c4b5fd', border: 'rgba(139,92,246,0.45)' };
    if (eff.isDueWithin7) return { label: '⚡ Due Soon (≤7d)', bg: 'rgba(245,158,11,0.18)', color: '#fbbf24', border: 'rgba(245,158,11,0.4)' };
    if (eff.isDueWithin15) return { label: '🕒 Due ≤15d', bg: 'rgba(56,189,248,0.16)', color: '#7dd3fc', border: 'rgba(56,189,248,0.38)' };
    if (item.task_status === 'unassigned') return { label: '📅 Calendar Only', bg: 'rgba(148,163,184,0.16)', color: '#cbd5e1', border: 'rgba(148,163,184,0.35)' };
    if (item.task_status === 'in_progress') return { label: '⚙️ In Progress', bg: 'rgba(59,130,246,0.18)', color: '#93c5fd', border: 'rgba(59,130,246,0.4)' };
    return { label: '📌 Upcoming', bg: 'rgba(56,189,248,0.14)', color: '#7dd3fc', border: 'rgba(56,189,248,0.35)' };
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {/* Action & View Header Bar */}
      <div style={{
        ...darkCardStyle,
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '1rem',
        background: 'linear-gradient(135deg, rgba(200,146,42,0.12) 0%, #0f172a 70%)',
        border: '1px solid rgba(200,146,42,0.3)'
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', color: '#e0a832', letterSpacing: '0.8px' }}>
              Phase 2 • Statutory & Internal Deadline Tracker
            </span>
            <span style={{ padding: '2px 8px', borderRadius: '10px', fontSize: '0.7rem', fontWeight: 700, backgroundColor: 'rgba(255,255,255,0.08)', color: '#e2e8f0' }}>
              {scopeMode === 'firm_wide' ? 'Firm-Wide Overview' : `${leadUser?.name}'s Responsibilities`}
            </span>
          </div>
          <h2 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 800, color: '#fff' }}>
            Compliance Deadlines & Statutory Calendar
          </h2>
          <p style={{ margin: '2px 0 0', fontSize: '0.82rem', color: '#94a3b8' }}>
            Track GST, Income Tax, TDS & Audit filings with explicit statutory due dates, audit history, and linked employee tasks.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          {/* Scope Toggle for Leads */}
          {!isHrAdmin && (
            <div style={{ display: 'inline-flex', backgroundColor: '#1e293b', borderRadius: '8px', padding: '3px', border: '1px solid rgba(255,255,255,0.1)' }}>
              <button
                type="button"
                onClick={() => setScopeMode('my_scope')}
                style={{
                  padding: '5px 10px',
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  borderRadius: '6px',
                  border: 'none',
                  cursor: 'pointer',
                  backgroundColor: scopeMode === 'my_scope' ? '#c8922a' : 'transparent',
                  color: scopeMode === 'my_scope' ? '#070b14' : '#cbd5e1'
                }}
              >
                My Scope
              </button>
              <button
                type="button"
                onClick={() => setScopeMode('firm_wide')}
                style={{
                  padding: '5px 10px',
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  borderRadius: '6px',
                  border: 'none',
                  cursor: 'pointer',
                  backgroundColor: scopeMode === 'firm_wide' ? '#c8922a' : 'transparent',
                  color: scopeMode === 'firm_wide' ? '#070b14' : '#cbd5e1'
                }}
              >
                Firm-Wide
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onOpenConfigModal}
            style={{ padding: '0.5rem 0.85rem', backgroundColor: '#1e293b', border: '1px solid rgba(255,255,255,0.16)', color: '#e2e8f0', borderRadius: '8px', cursor: 'pointer', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '5px', fontWeight: 600 }}
          >
            <Settings size={15} /> Categories & Reminders
          </button>

          <button
            type="button"
            onClick={() => exportComplianceReportToExcel(filteredItems, reportData)}
            style={{ padding: '0.5rem 0.85rem', backgroundColor: 'rgba(16,185,129,0.15)', border: '1px solid rgba(16,185,129,0.4)', color: '#34d399', borderRadius: '8px', cursor: 'pointer', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '5px', fontWeight: 600 }}
          >
            <Download size={15} /> Export Excel
          </button>

          <button
            type="button"
            onClick={() => onOpenCalendarModal(null, todayStr)}
            className="btn btn-primary"
            style={{ padding: '0.55rem 1.1rem', fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <Plus size={16} /> Add Compliance Deadline
          </button>
        </div>
      </div>

      {/* Compliance Metrics KPI Strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.85rem' }}>
        <div
          onClick={() => setUrgencyFilter('all')}
          style={{ ...darkCardStyle, padding: '1rem', cursor: 'pointer', borderColor: urgencyFilter === 'all' ? '#c8922a' : 'rgba(255,255,255,0.1)' }}
        >
          <div style={{ fontSize: '0.72rem', color: '#94a3b8', textTransform: 'uppercase', fontWeight: 700 }}>Active Compliance</div>
          <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#fff', marginTop: '4px' }}>{metrics.active}</div>
        </div>

        <div
          onClick={() => setUrgencyFilter(urgencyFilter === 'due_7' ? 'all' : 'due_7')}
          style={{ ...darkCardStyle, padding: '1rem', cursor: 'pointer', borderColor: urgencyFilter === 'due_7' ? '#f59e0b' : 'rgba(245,158,11,0.35)' }}
        >
          <div style={{ fontSize: '0.72rem', color: '#fbbf24', textTransform: 'uppercase', fontWeight: 700 }}>Due Within 7 Days</div>
          <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#fbbf24', marginTop: '4px' }}>{metrics.due7}</div>
        </div>

        <div
          onClick={() => setUrgencyFilter(urgencyFilter === 'due_15' ? 'all' : 'due_15')}
          style={{ ...darkCardStyle, padding: '1rem', cursor: 'pointer', borderColor: urgencyFilter === 'due_15' ? '#38bdf8' : 'rgba(56,189,248,0.3)' }}
        >
          <div style={{ fontSize: '0.72rem', color: '#7dd3fc', textTransform: 'uppercase', fontWeight: 700 }}>Due Within 15 Days</div>
          <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#38bdf8', marginTop: '4px' }}>{metrics.due15}</div>
        </div>

        <div
          onClick={() => setUrgencyFilter(urgencyFilter === 'overdue' ? 'all' : 'overdue')}
          style={{
            ...darkCardStyle,
            padding: '1rem',
            cursor: 'pointer',
            backgroundColor: metrics.overdue > 0 ? 'rgba(239,68,68,0.1)' : '#0f172a',
            borderColor: urgencyFilter === 'overdue' || metrics.overdue > 0 ? 'rgba(239,68,68,0.55)' : 'rgba(255,255,255,0.1)'
          }}
        >
          <div style={{ fontSize: '0.72rem', color: '#fca5a5', textTransform: 'uppercase', fontWeight: 700 }}>Overdue</div>
          <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#f87171', marginTop: '4px' }}>{metrics.overdue}</div>
        </div>

        <div
          onClick={() => setUrgencyFilter(urgencyFilter === 'awaiting_review' ? 'all' : 'awaiting_review')}
          style={{ ...darkCardStyle, padding: '1rem', cursor: 'pointer', borderColor: urgencyFilter === 'awaiting_review' ? '#a78bfa' : 'rgba(139,92,246,0.35)' }}
        >
          <div style={{ fontSize: '0.72rem', color: '#c4b5fd', textTransform: 'uppercase', fontWeight: 700 }}>Awaiting Review</div>
          <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#c4b5fd', marginTop: '4px' }}>{metrics.awaitingReview}</div>
        </div>

        <div
          onClick={() => setUrgencyFilter(urgencyFilter === 'completed' ? 'all' : 'completed')}
          style={{ ...darkCardStyle, padding: '1rem', cursor: 'pointer', borderColor: urgencyFilter === 'completed' ? '#10b981' : 'rgba(16,185,129,0.35)' }}
        >
          <div style={{ fontSize: '0.72rem', color: '#6ee7b7', textTransform: 'uppercase', fontWeight: 700 }}>Completed</div>
          <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#34d399', marginTop: '4px' }}>{metrics.completed}</div>
        </div>
      </div>

      {/* Category Breakdown Pills */}
      <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase' }}>Breakdown:</span>
        {Object.entries(metrics.byCategory).map(([catName, info]) => {
          const isSelected = categoryFilter === catName;
          return (
            <button
              key={catName}
              type="button"
              onClick={() => setCategoryFilter(isSelected ? 'all' : catName)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '6px 12px',
                borderRadius: '20px',
                fontSize: '0.78rem',
                fontWeight: 600,
                cursor: 'pointer',
                backgroundColor: isSelected ? `${info.color}30` : '#0f172a',
                border: `1px solid ${isSelected ? info.color : 'rgba(255,255,255,0.12)'}`,
                color: '#f8fafc'
              }}
            >
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: info.color }} />
              <span>{catName}: <strong>{info.total}</strong></span>
              {info.overdue > 0 && (
                <span style={{ fontSize: '0.7rem', padding: '1px 6px', borderRadius: '10px', backgroundColor: 'rgba(239,68,68,0.25)', color: '#fca5a5' }}>
                  {info.overdue} overdue
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* View Switcher & Comprehensive Filter Bar */}
      <div style={darkCardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.9rem' }}>
          {/* View Tabs */}
          <div style={{ display: 'inline-flex', backgroundColor: '#1e293b', borderRadius: '10px', padding: '4px', gap: '4px', border: '1px solid rgba(255,255,255,0.1)' }}>
            {[
              { id: 'month', label: 'Monthly Calendar', icon: Calendar },
              { id: 'week', label: 'Weekly View', icon: Columns },
              { id: 'list', label: 'List & Deadlines', icon: List },
              { id: 'reports', label: 'Compliance Reports', icon: BarChart3 }
            ].map(tab => {
              const Icon = tab.icon;
              const active = viewMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setViewMode(tab.id)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '6px 12px',
                    borderRadius: '7px',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: '0.8rem',
                    fontWeight: active ? 700 : 500,
                    backgroundColor: active ? '#c8922a' : 'transparent',
                    color: active ? '#070b14' : '#cbd5e1'
                  }}
                >
                  <Icon size={15} /> {tab.label}
                </button>
              );
            })}
          </div>

          {/* Search */}
          <div style={{ position: 'relative', minWidth: '240px', flex: '0 1 320px' }}>
            <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
            <input
              type="text"
              placeholder="Search client, return, FY, employee..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{ ...darkInputStyle, width: '100%', paddingLeft: '32px' }}
            />
          </div>
        </div>

        {/* Multi-Filter Row */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'center' }}>
          <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} style={darkInputStyle}>
            <option value="all">All Categories</option>
            {categories.map(c => <option key={c.id || c.name} value={c.name}>{c.name}</option>)}
          </select>

          <select value={clientFilter} onChange={(e) => setClientFilter(e.target.value)} style={darkInputStyle}>
            <option value="all">All Clients</option>
            {uniqueClients.map(cl => <option key={cl} value={cl}>{cl}</option>)}
          </select>

          <select value={fyFilter} onChange={(e) => setFyFilter(e.target.value)} style={darkInputStyle}>
            <option value="all">All FYs</option>
            {getFinancialYearOptions().map(fy => <option key={fy} value={fy}>{fy}</option>)}
          </select>

          <select value={ayFilter} onChange={(e) => setAyFilter(e.target.value)} style={darkInputStyle}>
            <option value="all">All AYs</option>
            {getAssessmentYearOptions().map(ay => <option key={ay} value={ay}>{ay}</option>)}
          </select>

          <select value={employeeFilter} onChange={(e) => setEmployeeFilter(e.target.value)} style={darkInputStyle}>
            <option value="all">All Employees</option>
            {employees.map(emp => (
              <option key={emp.id} value={emp.id}>{emp.full_name}</option>
            ))}
          </select>

          <select value={leadFilter} onChange={(e) => setLeadFilter(e.target.value)} style={darkInputStyle}>
            <option value="all">All Reviewing Leads</option>
            {REVIEWING_LEADS.map(l => <option key={l} value={l}>{l}</option>)}
          </select>

          <select value={urgencyFilter} onChange={(e) => setUrgencyFilter(e.target.value)} style={darkInputStyle}>
            <option value="all">All Statuses</option>
            <option value="upcoming">Upcoming</option>
            <option value="due_7">Due Within 7 Days</option>
            <option value="due_15">Due Within 15 Days</option>
            <option value="overdue">Overdue</option>
            <option value="blocked">Blocked (Client Docs)</option>
            <option value="awaiting_review">Awaiting Review</option>
            <option value="completed">Completed</option>
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              style={{ padding: '0.45rem 0.85rem', backgroundColor: 'rgba(239,68,68,0.14)', border: '1px solid rgba(239,68,68,0.35)', color: '#fca5a5', borderRadius: '8px', cursor: 'pointer', fontSize: '0.78rem', fontWeight: 600 }}
            >
              Reset Filters
            </button>
          )}
        </div>
      </div>

      {/* VIEW 1: MONTHLY CALENDAR */}
      {viewMode === 'month' && (
        <div style={darkCardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <button type="button" onClick={() => navigateCalendar(-1)} style={{ padding: '6px 10px', backgroundColor: '#1e293b', border: '1px solid rgba(255,255,255,0.12)', color: '#fff', borderRadius: '8px', cursor: 'pointer' }}>
                <ChevronLeft size={16} />
              </button>
              <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: '#fff', minWidth: '170px', textAlign: 'center' }}>
                {cursorDate.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}
              </h3>
              <button type="button" onClick={() => navigateCalendar(1)} style={{ padding: '6px 10px', backgroundColor: '#1e293b', border: '1px solid rgba(255,255,255,0.12)', color: '#fff', borderRadius: '8px', cursor: 'pointer' }}>
                <ChevronRight size={16} />
              </button>
              <button
                type="button"
                onClick={() => setCursorDate(new Date(`${todayStr}T00:00:00`))}
                style={{ padding: '5px 10px', backgroundColor: 'rgba(200,146,42,0.18)', border: '1px solid rgba(200,146,42,0.4)', color: '#fbbf24', borderRadius: '8px', cursor: 'pointer', fontSize: '0.76rem', fontWeight: 700 }}
              >
                Today
              </button>
            </div>

            {/* Legend */}
            <div style={{ display: 'flex', gap: '0.85rem', fontSize: '0.74rem', color: '#cbd5e1', flexWrap: 'wrap' }}>
              <span>⚖️ Statutory Due Date</span>
              <span>🎯 Internal Target</span>
              <span style={{ color: '#f87171' }}>● Overdue</span>
              <span style={{ color: '#fbbf24' }}>● Due Soon / Blocked</span>
              <span style={{ color: '#34d399' }}>● Completed</span>
            </div>
          </div>

          {/* Weekday Headers */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: '4px', marginBottom: '4px' }}>
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
              <div key={day} style={{ textAlign: 'center', fontSize: '0.74rem', fontWeight: 700, color: '#94a3b8', padding: '6px 0', textTransform: 'uppercase' }}>
                {day}
              </div>
            ))}
          </div>

          {/* Day Cells */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: '6px' }}>
            {monthGridDays.map((cell) => {
              const dayEvents = eventsByDate.get(cell.iso) || [];
              return (
                <div
                  key={cell.iso}
                  style={{
                    minHeight: '112px',
                    padding: '6px',
                    borderRadius: '8px',
                    backgroundColor: cell.isToday ? 'rgba(200,146,42,0.12)' : cell.isCurrentMonth ? '#131d33' : 'rgba(15,23,42,0.45)',
                    border: cell.isToday ? '1.5px solid #e0a832' : '1px solid rgba(255,255,255,0.07)',
                    opacity: cell.isCurrentMonth ? 1 : 0.55,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.76rem', fontWeight: cell.isToday ? 800 : 600, color: cell.isToday ? '#fbbf24' : '#cbd5e1' }}>
                      {cell.date.getDate()}
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenCalendarModal(null, cell.iso)}
                      title={`Add compliance entry on ${cell.iso}`}
                      style={{ background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', fontSize: '0.85rem', padding: '0 3px', lineHeight: 1 }}
                    >
                      +
                    </button>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', overflowY: 'auto', maxHeight: '84px' }}>
                    {dayEvents.map((ev, idx) => {
                      const chip = getStatusChip(ev.item, ev.eff);
                      const isStat = ev.type === 'statutory';
                      return (
                        <button
                          key={`${ev.item.id}_${ev.type}_${idx}`}
                          type="button"
                          onClick={() => onOpenCalendarModal(ev.item)}
                          title={`${isStat ? 'Statutory Due Date' : 'Internal Target'}: ${ev.item.compliance_name} (${ev.item.client_name}) — ${chip.label}`}
                          style={{
                            width: '100%',
                            textAlign: 'left',
                            padding: '3px 5px',
                            borderRadius: '5px',
                            fontSize: '0.68rem',
                            fontWeight: 600,
                            backgroundColor: chip.bg,
                            color: chip.color,
                            border: `1px solid ${chip.border}`,
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis'
                          }}
                        >
                          {isStat ? '⚖️ ' : '🎯 '}
                          {ev.item.client_name}: {ev.item.subcategory || ev.item.compliance_name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* VIEW 2: WEEKLY VIEW */}
      {viewMode === 'week' && (
        <div style={darkCardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <button type="button" onClick={() => navigateCalendar(-1)} style={{ padding: '6px 10px', backgroundColor: '#1e293b', border: '1px solid rgba(255,255,255,0.12)', color: '#fff', borderRadius: '8px', cursor: 'pointer' }}>
                <ChevronLeft size={16} />
              </button>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: '#fff' }}>
                Week of {weekGridDays[0]?.label} — {weekGridDays[6]?.label}
              </h3>
              <button type="button" onClick={() => navigateCalendar(1)} style={{ padding: '6px 10px', backgroundColor: '#1e293b', border: '1px solid rgba(255,255,255,0.12)', color: '#fff', borderRadius: '8px', cursor: 'pointer' }}>
                <ChevronRight size={16} />
              </button>
              <button
                type="button"
                onClick={() => setCursorDate(new Date(`${todayStr}T00:00:00`))}
                style={{ padding: '5px 10px', backgroundColor: 'rgba(200,146,42,0.18)', border: '1px solid rgba(200,146,42,0.4)', color: '#fbbf24', borderRadius: '8px', cursor: 'pointer', fontSize: '0.76rem', fontWeight: 700 }}
              >
                This Week
              </button>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem' }}>
            {weekGridDays.map((day) => {
              const dayEvents = eventsByDate.get(day.iso) || [];
              return (
                <div
                  key={day.iso}
                  style={{
                    minHeight: '260px',
                    padding: '0.75rem',
                    borderRadius: '10px',
                    backgroundColor: day.isToday ? 'rgba(200,146,42,0.1)' : '#131d33',
                    border: day.isToday ? '1.5px solid #e0a832' : '1px solid rgba(255,255,255,0.08)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.5rem'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: '6px', borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
                    <span style={{ fontSize: '0.8rem', fontWeight: 700, color: day.isToday ? '#fbbf24' : '#e2e8f0' }}>
                      {day.label}
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenCalendarModal(null, day.iso)}
                      style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: '1rem', lineHeight: 1 }}
                      title="Add deadline on this day"
                    >
                      +
                    </button>
                  </div>

                  {dayEvents.length === 0 ? (
                    <span style={{ fontSize: '0.74rem', color: '#64748b', fontStyle: 'italic' }}>No deadlines</span>
                  ) : (
                    dayEvents.map((ev, idx) => {
                      const chip = getStatusChip(ev.item, ev.eff);
                      return (
                        <div
                          key={`${ev.item.id}_${ev.type}_${idx}`}
                          onClick={() => onOpenCalendarModal(ev.item)}
                          style={{
                            padding: '8px',
                            borderRadius: '8px',
                            backgroundColor: '#0f172a',
                            border: `1px solid ${chip.border}`,
                            cursor: 'pointer',
                            fontSize: '0.75rem'
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '4px', marginBottom: '3px' }}>
                            <span style={{ fontWeight: 700, color: ev.type === 'statutory' ? '#fbbf24' : '#7dd3fc' }}>
                              {ev.type === 'statutory' ? '⚖️ Statutory' : '🎯 Internal'}
                            </span>
                            <span style={{ fontSize: '0.68rem', color: chip.color }}>{chip.label}</span>
                          </div>
                          <div style={{ fontWeight: 700, color: '#fff', marginBottom: '2px' }}>{ev.item.compliance_name}</div>
                          <div style={{ color: '#94a3b8', fontSize: '0.72rem' }}>Client: {ev.item.client_name}</div>
                          <div style={{ color: '#cbd5e1', fontSize: '0.7rem', marginTop: '2px' }}>
                            {ev.item.assigned_employee_name} • Lead: {ev.item.reviewing_lead}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* VIEW 3: LIST & DEADLINES VIEW */}
      {viewMode === 'list' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          {filteredItems.length === 0 ? (
            <div style={{ ...darkCardStyle, textAlign: 'center', padding: '3rem 1.5rem' }}>
              <Calendar size={36} color="#e0a832" style={{ margin: '0 auto 0.75rem' }} />
              <h3 style={{ margin: '0 0 0.5rem', color: '#fff' }}>No Compliance Deadlines Match</h3>
              <p style={{ margin: '0 0 1.25rem', fontSize: '0.84rem', color: '#94a3b8' }}>
                Add a compliance deadline entry or clear active filters to inspect deadlines.
              </p>
              <button type="button" onClick={() => onOpenCalendarModal(null, todayStr)} className="btn btn-primary" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <Plus size={16} /> Add First Compliance Deadline
              </button>
            </div>
          ) : (
            filteredItems.map((item) => {
              const eff = getEffectiveDeadlineStatus(item, todayStr);
              const chip = getStatusChip(item, eff);
              const catColor = getCategoryColor(item.category);
              const docsList = item.required_docs_checklist || [];
              const docsDone = docsList.filter(d => d.received).length;

              return (
                <div
                  key={item.id}
                  style={{
                    ...darkCardStyle,
                    borderColor: eff.isOverdue ? 'rgba(239,68,68,0.5)' : eff.isBlockedClient ? 'rgba(245,158,11,0.5)' : 'rgba(255,255,255,0.1)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.85rem'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
                    <div style={{ flex: 1, minWidth: '280px' }}>
                      {/* Badges */}
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '6px', alignItems: 'center' }}>
                        <span style={{ padding: '2px 8px', borderRadius: '6px', fontSize: '0.72rem', fontWeight: 700, backgroundColor: `${catColor}25`, color: catColor, border: `1px solid ${catColor}50` }}>
                          {item.category}{item.subcategory ? ` • ${item.subcategory}` : ''}
                        </span>
                        {item.financial_year && (
                          <span style={{ padding: '2px 8px', borderRadius: '6px', fontSize: '0.72rem', fontWeight: 600, backgroundColor: 'rgba(255,255,255,0.07)', color: '#e2e8f0' }}>
                            {item.financial_year}{item.assessment_year && item.assessment_year !== 'N/A' ? ` / ${item.assessment_year}` : ''}
                          </span>
                        )}
                        <span style={{ padding: '2px 8px', borderRadius: '6px', fontSize: '0.72rem', fontWeight: 700, backgroundColor: chip.bg, color: chip.color, border: `1px solid ${chip.border}` }}>
                          {chip.label}
                        </span>
                        {item.deadline_history?.length > 1 && (
                          <span style={{ padding: '2px 8px', borderRadius: '6px', fontSize: '0.7rem', fontWeight: 600, backgroundColor: 'rgba(245,158,11,0.15)', color: '#fde68a' }}>
                            <History size={11} style={{ display: 'inline', marginRight: '3px' }} />
                            {item.deadline_history.length - 1} Date Change(s)
                          </span>
                        )}
                      </div>

                      <h3 style={{ margin: '0 0 3px', fontSize: '1.1rem', fontWeight: 800, color: '#fff' }}>
                        {item.compliance_name}
                      </h3>
                      <div style={{ fontSize: '0.84rem', color: '#cbd5e1', marginBottom: '4px' }}>
                        Client: <strong style={{ color: '#fbbf24' }}>{item.client_name}</strong>
                        {' • '}Assigned To: <strong style={{ color: '#fff' }}>{item.assigned_employee_name}</strong>
                        {' • '}Reviewing Lead: <strong style={{ color: '#fff' }}>{item.reviewing_lead}</strong>
                      </div>
                      {item.description && (
                        <p style={{ margin: '4px 0 0', fontSize: '0.8rem', color: '#94a3b8' }}>{item.description}</p>
                      )}
                    </div>

                    {/* Separate Statutory vs Internal Deadlines Card */}
                    <div style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gap: '0.6rem',
                      minWidth: '300px',
                      backgroundColor: '#131d33',
                      padding: '0.75rem',
                      borderRadius: '10px',
                      border: '1px solid rgba(255,255,255,0.08)'
                    }}>
                      <div>
                        <div style={{ fontSize: '0.68rem', textTransform: 'uppercase', fontWeight: 700, color: '#fbbf24' }}>
                          ⚖️ Statutory Due Date
                        </div>
                        <div style={{ fontSize: '0.92rem', fontWeight: 800, color: eff.isStatutoryOverdue ? '#f87171' : '#fff', marginTop: '2px' }}>
                          {formatDisplayDate(item.statutory_due_date)}
                        </div>
                        <div style={{ fontSize: '0.68rem', color: '#94a3b8', marginTop: '2px' }}>
                          {item.statutory_date_source === 'imported' ? 'Imported' : 'Manual Entry'}
                          {item.statutory_source_ref ? ` • ${item.statutory_source_ref}` : ''}
                        </div>
                      </div>

                      <div style={{ borderLeft: '1px solid rgba(255,255,255,0.08)', paddingLeft: '0.65rem' }}>
                        <div style={{ fontSize: '0.68rem', textTransform: 'uppercase', fontWeight: 700, color: '#7dd3fc' }}>
                          🎯 Internal Target Date
                        </div>
                        <div style={{ fontSize: '0.92rem', fontWeight: 800, color: eff.isInternalOverdue ? '#f87171' : '#fff', marginTop: '2px' }}>
                          {formatDisplayDate(item.internal_target_date)}
                        </div>
                        <div style={{ fontSize: '0.68rem', color: '#94a3b8', marginTop: '2px' }}>
                          {eff.isBlockedClient
                            ? 'SLA Paused (Client Docs)'
                            : eff.daysToInternal !== null
                            ? eff.daysToInternal < 0
                              ? `${Math.abs(eff.daysToInternal)}d overdue`
                              : eff.daysToInternal === 0
                              ? 'Due today'
                              : `${eff.daysToInternal}d remaining`
                            : 'No internal date'}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Checklist preview + Action bar */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem', paddingTop: '8px', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', fontSize: '0.76rem', color: '#94a3b8' }}>
                      {docsList.length > 0 && (
                        <span>📋 Checklist: <strong style={{ color: '#e2e8f0' }}>{docsDone}/{docsList.length} docs</strong></span>
                      )}
                      {item.client_delay?.total_blocked_hours > 0 && (
                        <span style={{ color: '#fbbf24' }}>⏳ Client Delay Exempted: {item.client_delay.total_blocked_hours}h</span>
                      )}
                    </div>

                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() => onOpenCalendarModal(item)}
                        style={{ padding: '5px 10px', backgroundColor: 'rgba(200,146,42,0.18)', border: '1px solid rgba(200,146,42,0.4)', color: '#fbbf24', borderRadius: '7px', cursor: 'pointer', fontSize: '0.76rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px' }}
                      >
                        <Edit3 size={13} /> {item.linked_task ? 'Edit / Deadline History' : 'Edit / Assign Task'}
                      </button>

                      {item.linked_task && (
                        <>
                          <button
                            type="button"
                            onClick={() => onOpenDelayModal(item.linked_task)}
                            style={{ padding: '5px 10px', backgroundColor: '#1e293b', border: '1px solid rgba(255,255,255,0.16)', color: eff.isBlockedClient ? '#fbbf24' : '#cbd5e1', borderRadius: '7px', cursor: 'pointer', fontSize: '0.76rem', display: 'flex', alignItems: 'center', gap: '4px' }}
                          >
                            <Clock size={13} /> {eff.isBlockedClient ? 'Manage Delay' : 'Client Delay'}
                          </button>

                          <button
                            type="button"
                            onClick={() => onOpenScorecardModal(item.linked_task, item.scorecard ? 'view' : 'evaluate')}
                            style={{ padding: '5px 10px', backgroundColor: 'rgba(16,185,129,0.16)', border: '1px solid rgba(16,185,129,0.4)', color: '#34d399', borderRadius: '7px', cursor: 'pointer', fontSize: '0.76rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px' }}
                          >
                            <Star size={13} /> {item.scorecard ? 'View Scorecard' : 'Evaluate'}
                          </button>
                        </>
                      )}

                      {item.calendar_doc_id && (
                        <button
                          type="button"
                          onClick={() => onDeleteCalendarEntry(item)}
                          style={{ padding: '5px 8px', backgroundColor: 'rgba(239,68,68,0.14)', border: '1px solid rgba(239,68,68,0.3)', color: '#f87171', borderRadius: '7px', cursor: 'pointer', fontSize: '0.76rem' }}
                          title="Delete Calendar Entry"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* VIEW 4: COMPLIANCE REPORTS */}
      {viewMode === 'reports' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Category-wise Completion */}
          <div style={darkCardStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: '#fff' }}>
                Category-Wise Compliance Completion
              </h3>
              <button
                type="button"
                onClick={() => exportComplianceReportToExcel(filteredItems, reportData)}
                style={{ padding: '5px 12px', backgroundColor: 'rgba(16,185,129,0.16)', border: '1px solid rgba(16,185,129,0.4)', color: '#34d399', borderRadius: '8px', cursor: 'pointer', fontSize: '0.78rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '5px' }}
              >
                <Download size={14} /> Download Excel Workbook (.xlsx)
              </button>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.1)', color: '#94a3b8', textAlign: 'left', fontSize: '0.74rem', textTransform: 'uppercase' }}>
                    <th style={{ padding: '0.65rem' }}>Category</th>
                    <th style={{ padding: '0.65rem' }}>Total</th>
                    <th style={{ padding: '0.65rem' }}>Completed</th>
                    <th style={{ padding: '0.65rem' }}>Active</th>
                    <th style={{ padding: '0.65rem' }}>Overdue</th>
                    <th style={{ padding: '0.65rem' }}>Client Blocked</th>
                    <th style={{ padding: '0.65rem', minWidth: '160px' }}>Completion %</th>
                  </tr>
                </thead>
                <tbody>
                  {reportData.categorySummary.map((row) => (
                    <tr key={row.category} style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                      <td style={{ padding: '0.65rem', fontWeight: 700, color: '#fff' }}>{row.category}</td>
                      <td style={{ padding: '0.65rem' }}>{row.total}</td>
                      <td style={{ padding: '0.65rem', color: '#34d399', fontWeight: 700 }}>{row.completed}</td>
                      <td style={{ padding: '0.65rem' }}>{row.active}</td>
                      <td style={{ padding: '0.65rem', color: row.overdue > 0 ? '#f87171' : '#94a3b8', fontWeight: row.overdue > 0 ? 700 : 400 }}>{row.overdue}</td>
                      <td style={{ padding: '0.65rem', color: '#fbbf24' }}>{row.blocked}</td>
                      <td style={{ padding: '0.65rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <div style={{ flex: 1, height: '7px', backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: '4px', overflow: 'hidden' }}>
                            <div style={{ width: `${row.completionPct}%`, height: '100%', backgroundColor: '#10b981' }} />
                          </div>
                          <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#e2e8f0' }}>{row.completionPct}%</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.25rem' }}>
            {/* Employee Allocation */}
            <div style={darkCardStyle}>
              <h3 style={{ margin: '0 0 0.85rem', fontSize: '1rem', fontWeight: 800, color: '#fff' }}>
                Employee-Wise Compliance Allocation
              </h3>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.1)', color: '#94a3b8', textAlign: 'left', fontSize: '0.72rem', textTransform: 'uppercase' }}>
                      <th style={{ padding: '0.5rem' }}>Employee</th>
                      <th style={{ padding: '0.5rem' }}>Total</th>
                      <th style={{ padding: '0.5rem' }}>Active</th>
                      <th style={{ padding: '0.5rem' }}>Done</th>
                      <th style={{ padding: '0.5rem' }}>Overdue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reportData.employeeAllocation.map((e) => (
                      <tr key={e.employee} style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                        <td style={{ padding: '0.55rem 0.5rem', fontWeight: 600, color: '#fff' }}>{e.employee}</td>
                        <td style={{ padding: '0.55rem 0.5rem' }}>{e.total}</td>
                        <td style={{ padding: '0.55rem 0.5rem', color: '#7dd3fc' }}>{e.in_progress}</td>
                        <td style={{ padding: '0.55rem 0.5rem', color: '#34d399' }}>{e.completed}</td>
                        <td style={{ padding: '0.55rem 0.5rem', color: e.overdue > 0 ? '#f87171' : '#94a3b8', fontWeight: e.overdue > 0 ? 700 : 400 }}>{e.overdue}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Client-Wise Pending Compliance */}
            <div style={darkCardStyle}>
              <h3 style={{ margin: '0 0 0.85rem', fontSize: '1rem', fontWeight: 800, color: '#fff' }}>
                Client-Wise Pending Compliance
              </h3>
              {reportData.clientPending.length === 0 ? (
                <p style={{ color: '#94a3b8', fontSize: '0.84rem' }}>All client compliance filings are completed.</p>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                    <thead>
                      <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.1)', color: '#94a3b8', textAlign: 'left', fontSize: '0.72rem', textTransform: 'uppercase' }}>
                        <th style={{ padding: '0.5rem' }}>Client</th>
                        <th style={{ padding: '0.5rem' }}>Categories</th>
                        <th style={{ padding: '0.5rem' }}>Pending</th>
                        <th style={{ padding: '0.5rem' }}>Overdue</th>
                      </tr>
                    </thead>
                    <tbody>
                      {reportData.clientPending.map((c) => (
                        <tr key={c.client} style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                          <td style={{ padding: '0.55rem 0.5rem', fontWeight: 600, color: '#fbbf24' }}>{c.client}</td>
                          <td style={{ padding: '0.55rem 0.5rem', color: '#cbd5e1', fontSize: '0.76rem' }}>{c.categories}</td>
                          <td style={{ padding: '0.55rem 0.5rem' }}>{c.pending}</td>
                          <td style={{ padding: '0.55rem 0.5rem', color: c.overdue > 0 ? '#f87171' : '#94a3b8', fontWeight: c.overdue > 0 ? 700 : 400 }}>{c.overdue}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Monthly Compliance Summary */}
          <div style={darkCardStyle}>
            <h3 style={{ margin: '0 0 0.85rem', fontSize: '1rem', fontWeight: 800, color: '#fff' }}>
              Monthly Compliance Summary
            </h3>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.1)', color: '#94a3b8', textAlign: 'left', fontSize: '0.72rem', textTransform: 'uppercase' }}>
                    <th style={{ padding: '0.55rem' }}>Month</th>
                    <th style={{ padding: '0.55rem' }}>Total Deadlines</th>
                    <th style={{ padding: '0.55rem' }}>Completed</th>
                    <th style={{ padding: '0.55rem' }}>Pending</th>
                    <th style={{ padding: '0.55rem' }}>Overdue</th>
                  </tr>
                </thead>
                <tbody>
                  {reportData.monthlySummary.map((m) => (
                    <tr key={m.month} style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                      <td style={{ padding: '0.55rem', fontWeight: 700, color: '#fff' }}>{m.month}</td>
                      <td style={{ padding: '0.55rem' }}>{m.total}</td>
                      <td style={{ padding: '0.55rem', color: '#34d399' }}>{m.completed}</td>
                      <td style={{ padding: '0.55rem', color: '#fbbf24' }}>{m.pending}</td>
                      <td style={{ padding: '0.55rem', color: m.overdue > 0 ? '#f87171' : '#94a3b8', fontWeight: m.overdue > 0 ? 700 : 400 }}>{m.overdue}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ComplianceCalendarView;
