import { useState, useMemo } from 'react';
import {
  Activity, Users, AlertTriangle, CheckCircle2, Search,
  Filter, Calendar, Briefcase, Plus, Eye
} from 'lucide-react';
import { computeWorkloadRadarData } from '../utils/workloadHelpers';
import { getTodayISTString } from '../utils/complianceHelpers';

/**
 * WorkloadRadarView
 * Unified Lead Team Workload Radar & HR Firm-Wide Workload Dashboard.
 * Preserves full accountability: read-only operational visibility (never auto-assigns).
 */
export const WorkloadRadarView = ({
  leadUser = null,
  isHrFirmWide = false,
  employees = [],
  performanceTasks = [],
  mergedComplianceItems = [],
  onAssignTaskForEmployee = null,
  onInspectEmployeeTasks = null
}) => {
  const [scopeMode, setScopeMode] = useState(isHrFirmWide ? 'firm_wide' : 'my_scope');
  const [leadFilter, setLeadFilter] = useState('all');
  const [employeeFilter, setEmployeeFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [workloadFilter, setWorkloadFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  const todayStr = getTodayISTString();

  const radar = useMemo(() => {
    return computeWorkloadRadarData({
      employees,
      performanceTasks,
      mergedComplianceItems,
      actor: leadUser,
      isHrFirmWide,
      todayStr,
      filters: {
        scopeMode: isHrFirmWide ? 'firm_wide' : scopeMode,
        lead: leadFilter,
        employee: employeeFilter,
        category: categoryFilter,
        workloadLevel: workloadFilter,
        dateFrom,
        dateTo
      }
    });
  }, [
    employees,
    performanceTasks,
    mergedComplianceItems,
    leadUser,
    isHrFirmWide,
    todayStr,
    scopeMode,
    leadFilter,
    employeeFilter,
    categoryFilter,
    workloadFilter,
    dateFrom,
    dateTo
  ]);

  const visibleEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return radar.employeeWorkloads;
    return radar.employeeWorkloads.filter(
      w =>
        w.employee_name.toLowerCase().includes(q) ||
        w.employee_code.toLowerCase().includes(q) ||
        w.position.toLowerCase().includes(q)
    );
  }, [radar.employeeWorkloads, searchQuery]);

  const overloadedList = visibleEmployees.filter(w => w.level.key === 'high');
  const availableList = visibleEmployees.filter(w => w.level.hasCapacity);

  const cardStyle = {
    backgroundColor: '#ffffff',
    border: '1px solid #e2e8f0',
    borderRadius: '14px',
    padding: '1.25rem',
    color: '#0f172a',
    boxShadow: '0 1px 3px rgba(15,23,42,0.04)'
  };

  const inputStyle = {
    padding: '0.45rem 0.7rem',
    backgroundColor: '#ffffff',
    color: '#0f172a',
    border: '1px solid #cbd5e1',
    borderRadius: '8px',
    fontSize: '0.8rem',
    outline: 'none'
  };

  const hasFilters =
    leadFilter !== 'all' ||
    employeeFilter !== 'all' ||
    categoryFilter !== 'all' ||
    workloadFilter !== 'all' ||
    dateFrom ||
    dateTo ||
    searchQuery;

  const resetFilters = () => {
    setLeadFilter('all');
    setEmployeeFilter('all');
    setCategoryFilter('all');
    setWorkloadFilter('all');
    setDateFrom('');
    setDateTo('');
    setSearchQuery('');
  };

  const fm = radar.firmMetrics;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {/* Header Banner */}
      <div style={{
        ...cardStyle,
        background: 'linear-gradient(135deg, #fffbeb 0%, #ffffff 75%)',
        border: '1px solid rgba(200,146,42,0.35)',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '1rem'
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', color: '#b45309', letterSpacing: '0.8px' }}>
              Phase 5 • Capacity & Delivery Balance
            </span>
            <span style={{ padding: '2px 8px', borderRadius: '10px', fontSize: '0.7rem', fontWeight: 700, backgroundColor: '#fef3c7', color: '#92400e', border: '1px solid #fde68a' }}>
              {isHrFirmWide || scopeMode === 'firm_wide' ? 'Firm-Wide View' : `${leadUser?.name || 'Lead'} Team Scope`}
            </span>
          </div>
          <h2 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 800, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Activity size={22} color="#b45309" />
            {isHrFirmWide ? 'Firm-Wide Workload & Compliance Radar' : 'Team Workload Radar & Capacity Overview'}
          </h2>
          <p style={{ margin: '3px 0 0', fontSize: '0.82rem', color: '#475569' }}>
            Real-time active workload distribution, upcoming deadlines, bottlenecks, and available team capacity. Missing hour estimates are shown explicitly and never treated as zero hours.
          </p>
        </div>

        {!isHrFirmWide && (
          <div style={{ display: 'inline-flex', backgroundColor: '#f1f5f9', borderRadius: '8px', padding: '3px', border: '1px solid #e2e8f0' }}>
            <button
              type="button"
              onClick={() => setScopeMode('my_scope')}
              style={{
                padding: '6px 12px',
                fontSize: '0.78rem',
                fontWeight: 700,
                borderRadius: '6px',
                border: 'none',
                cursor: 'pointer',
                backgroundColor: scopeMode === 'my_scope' ? '#c8922a' : 'transparent',
                color: scopeMode === 'my_scope' ? '#ffffff' : '#475569'
              }}
            >
              My Scope
            </button>
            <button
              type="button"
              onClick={() => setScopeMode('firm_wide')}
              style={{
                padding: '6px 12px',
                fontSize: '0.78rem',
                fontWeight: 700,
                borderRadius: '6px',
                border: 'none',
                cursor: 'pointer',
                backgroundColor: scopeMode === 'firm_wide' ? '#c8922a' : 'transparent',
                color: scopeMode === 'firm_wide' ? '#ffffff' : '#475569'
              }}
            >
              Firm-Wide
            </button>
          </div>
        )}
      </div>

      {/* KPI Cards Strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.85rem' }}>
        <div
          onClick={() => setWorkloadFilter('all')}
          style={{ ...cardStyle, padding: '1rem', cursor: 'pointer', borderColor: workloadFilter === 'all' ? '#c8922a' : '#e2e8f0' }}
        >
          <div style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>Total Active Tasks</div>
          <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>{fm.totalActiveTasks}</div>
          <div style={{ fontSize: '0.7rem', color: '#64748b' }}>
            {fm.totalKnownHours}h est. {fm.missingEstimateTaskCount > 0 ? `(${fm.missingEstimateTaskCount} unest.)` : ''}
          </div>
        </div>

        <div
          onClick={() => setWorkloadFilter(workloadFilter === 'high' ? 'all' : 'high')}
          style={{
            ...cardStyle,
            padding: '1rem',
            cursor: 'pointer',
            backgroundColor: fm.highWorkloadCount > 0 ? '#fef2f2' : '#ffffff',
            borderColor: workloadFilter === 'high' || fm.highWorkloadCount > 0 ? '#fca5a5' : '#e2e8f0'
          }}
        >
          <div style={{ fontSize: '0.7rem', color: '#b91c1c', fontWeight: 700, textTransform: 'uppercase' }}>High Workload</div>
          <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#dc2626', marginTop: '4px' }}>{fm.highWorkloadCount}</div>
          <div style={{ fontSize: '0.7rem', color: '#991b1b' }}>Employee(s) overloaded</div>
        </div>

        <div
          onClick={() => setWorkloadFilter(workloadFilter === 'available' ? 'all' : 'available')}
          style={{ ...cardStyle, padding: '1rem', cursor: 'pointer', backgroundColor: '#ecfdf5', borderColor: workloadFilter === 'available' ? '#059669' : '#a7f3d0' }}
        >
          <div style={{ fontSize: '0.7rem', color: '#047857', fontWeight: 700, textTransform: 'uppercase' }}>Available Capacity</div>
          <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#059669', marginTop: '4px' }}>{fm.availableCapacityCount}</div>
          <div style={{ fontSize: '0.7rem', color: '#065f46' }}>Ready for new work</div>
        </div>

        <div style={{ ...cardStyle, padding: '1rem', borderColor: fm.overdueTasksCount > 0 ? '#fecaca' : '#e2e8f0' }}>
          <div style={{ fontSize: '0.7rem', color: '#dc2626', fontWeight: 700, textTransform: 'uppercase' }}>Overdue Tasks</div>
          <div style={{ fontSize: '1.65rem', fontWeight: 800, color: fm.overdueTasksCount > 0 ? '#dc2626' : '#0f172a', marginTop: '4px' }}>{fm.overdueTasksCount}</div>
          <div style={{ fontSize: '0.7rem', color: '#64748b' }}>Client blocked: {fm.blockedClientDocsCount}</div>
        </div>

        <div style={{ ...cardStyle, padding: '1rem', backgroundColor: '#f5f3ff', borderColor: '#ddd6fe' }}>
          <div style={{ fontSize: '0.7rem', color: '#6d28d9', fontWeight: 700, textTransform: 'uppercase' }}>Awaiting Review</div>
          <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#7c3aed', marginTop: '4px' }}>{fm.awaitingReviewCount}</div>
          <div style={{ fontSize: '0.7rem', color: '#5b21b6' }}>Pending Lead check</div>
        </div>

        <div style={{ ...cardStyle, padding: '1rem', backgroundColor: '#eff6ff', borderColor: '#bfdbfe' }}>
          <div style={{ fontSize: '0.7rem', color: '#1d4ed8', fontWeight: 700, textTransform: 'uppercase' }}>Compliance ≤15d / Over</div>
          <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>{fm.complianceDueSoonCount}</div>
          <div style={{ fontSize: '0.7rem', color: '#1e40af' }}>Active statutory filings</div>
        </div>
      </div>

      {/* Overload & Capacity Spotlight */}
      {(overloadedList.length > 0 || availableList.length > 0) && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '1rem' }}>
          <div style={{ ...cardStyle, backgroundColor: '#fef2f2', borderColor: '#fecaca', padding: '1rem' }}>
            <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#b91c1c', textTransform: 'uppercase', marginBottom: '0.5rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <AlertTriangle size={14} /> High Workload Attention ({overloadedList.length})
            </div>
            {overloadedList.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.8rem', color: '#475569' }}>No employees currently exceed overload thresholds.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {overloadedList.slice(0, 5).map(w => (
                  <div key={`hi-${w.employee_id}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 10px', backgroundColor: '#ffffff', borderRadius: '8px', border: '1px solid #fecaca', fontSize: '0.8rem' }}>
                    <div>
                      <strong style={{ color: '#0f172a' }}>{w.employee_name}</strong>
                      <div style={{ fontSize: '0.7rem', color: '#64748b' }}>
                        {w.activeCount} active • {w.overdueCount} overdue • {w.hoursLabel}
                      </div>
                    </div>
                    {onInspectEmployeeTasks && (
                      <button
                        type="button"
                        onClick={() => onInspectEmployeeTasks(w.employee_id)}
                        style={{ padding: '4px 8px', fontSize: '0.72rem', fontWeight: 700, borderRadius: '6px', backgroundColor: '#fef2f2', border: '1px solid #fca5a5', color: '#b91c1c', cursor: 'pointer' }}
                      >
                        Inspect
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={{ ...cardStyle, backgroundColor: '#ecfdf5', borderColor: '#a7f3d0', padding: '1rem' }}>
            <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#047857', textTransform: 'uppercase', marginBottom: '0.5rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <CheckCircle2 size={14} /> Available Capacity ({availableList.length})
            </div>
            {availableList.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.8rem', color: '#475569' }}>All team members are at balanced or high workload.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {availableList.slice(0, 5).map(w => (
                  <div key={`av-${w.employee_id}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 10px', backgroundColor: '#ffffff', borderRadius: '8px', border: '1px solid #a7f3d0', fontSize: '0.8rem' }}>
                    <div>
                      <strong style={{ color: '#0f172a' }}>{w.employee_name}</strong>
                      <div style={{ fontSize: '0.7rem', color: '#64748b' }}>
                        {w.activeCount} active • {w.hoursLabel}
                      </div>
                    </div>
                    {onAssignTaskForEmployee && (
                      <button
                        type="button"
                        onClick={() => onAssignTaskForEmployee(w)}
                        style={{ padding: '4px 8px', fontSize: '0.72rem', fontWeight: 700, borderRadius: '6px', backgroundColor: '#ecfdf5', border: '1px solid #6ee7b7', color: '#047857', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                      >
                        <Plus size={12} /> Assign
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Multi-Filter Bar */}
      <div style={{ ...cardStyle, padding: '1rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'center' }}>
          <div style={{ position: 'relative', minWidth: '210px', flex: '1 1 220px' }}>
            <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#64748b' }} />
            <input
              type="text"
              placeholder="Search employee name, code or role..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{ ...inputStyle, width: '100%', paddingLeft: '30px' }}
            />
          </div>

          <select value={leadFilter} onChange={(e) => setLeadFilter(e.target.value)} style={inputStyle}>
            <option value="all">All Leads</option>
            {radar.availableLeads.map(l => (
              <option key={l} value={l}>{l}</option>
            ))}
          </select>

          <select value={employeeFilter} onChange={(e) => setEmployeeFilter(e.target.value)} style={inputStyle}>
            <option value="all">All Employees</option>
            {employees
              .filter(e => e.role !== 'hr' && e.role !== 'announcement')
              .map(emp => (
                <option key={emp.id} value={emp.id}>{emp.full_name}</option>
              ))}
          </select>

          <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} style={inputStyle}>
            <option value="all">All Categories</option>
            {radar.availableCategories.map(c => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>

          <select value={workloadFilter} onChange={(e) => setWorkloadFilter(e.target.value)} style={inputStyle}>
            <option value="all">All Workload Levels</option>
            <option value="high">High Workload</option>
            <option value="moderate">Balanced Load</option>
            <option value="available">Available Capacity</option>
            <option value="idle">Open Capacity (0 active)</option>
          </select>

          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.75rem', color: '#64748b' }}>
            <Calendar size={14} />
            <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} title="Deadline From" style={inputStyle} />
            <span>–</span>
            <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} title="Deadline To" style={inputStyle} />
          </div>

          {hasFilters && (
            <button
              type="button"
              onClick={resetFilters}
              style={{ padding: '0.45rem 0.8rem', backgroundColor: '#fef2f2', border: '1px solid #fecaca', color: '#dc2626', borderRadius: '8px', cursor: 'pointer', fontSize: '0.76rem', fontWeight: 700 }}
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Employee Workload Table */}
      <div style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '1rem' }}>
          <h3 style={{ margin: 0, fontSize: '1.02rem', fontWeight: 800, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Users size={18} color="#b45309" /> Employee-Wise Workload Matrix ({visibleEmployees.length})
          </h3>
          <span style={{ fontSize: '0.74rem', color: '#64748b' }}>
            High Workload ≥ 6 active tasks, ≥ 40h estimated, or ≥ 2 overdue
          </span>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
            <thead>
              <tr style={{ borderBottom: '2px solid #e2e8f0', color: '#475569', textAlign: 'left', fontSize: '0.72rem', textTransform: 'uppercase' }}>
                <th style={{ padding: '0.6rem' }}>Employee</th>
                <th style={{ padding: '0.6rem' }}>Level</th>
                <th style={{ padding: '0.6rem' }}>Active</th>
                <th style={{ padding: '0.6rem' }}>In Prog</th>
                <th style={{ padding: '0.6rem' }}>Review</th>
                <th style={{ padding: '0.6rem' }}>Rework</th>
                <th style={{ padding: '0.6rem' }}>Client Docs</th>
                <th style={{ padding: '0.6rem' }}>Due ≤7d</th>
                <th style={{ padding: '0.6rem' }}>Overdue</th>
                <th style={{ padding: '0.6rem' }}>Est. Hours</th>
                <th style={{ padding: '0.6rem', textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {visibleEmployees.length === 0 ? (
                <tr>
                  <td colSpan={11} style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>
                    No matching employees found for the active filters.
                  </td>
                </tr>
              ) : (
                visibleEmployees.map((w) => {
                  const pctBar = Math.min(100, Math.round((w.activeCount / 8) * 100));
                  return (
                    <tr key={w.employee_id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '0.7rem 0.6rem' }}>
                        <div style={{ fontWeight: 700, color: '#0f172a' }}>{w.employee_name}</div>
                        <div style={{ fontSize: '0.7rem', color: '#64748b' }}>
                          {w.position}{w.employee_code ? ` • ${w.employee_code}` : ''}
                        </div>
                        <div style={{ marginTop: '4px', width: '110px', height: '5px', backgroundColor: '#e2e8f0', borderRadius: '4px', overflow: 'hidden' }}>
                          <div style={{ width: `${pctBar}%`, height: '100%', backgroundColor: w.level.color }} />
                        </div>
                      </td>
                      <td style={{ padding: '0.7rem 0.6rem' }}>
                        <span style={{
                          padding: '3px 9px',
                          borderRadius: '10px',
                          fontSize: '0.7rem',
                          fontWeight: 700,
                          backgroundColor: w.level.bg,
                          color: w.level.color,
                          border: `1px solid ${w.level.border}`,
                          whiteSpace: 'nowrap'
                        }}>
                          {w.level.label}
                        </span>
                      </td>
                      <td style={{ padding: '0.7rem 0.6rem', fontWeight: 800, color: '#0f172a' }}>{w.activeCount}</td>
                      <td style={{ padding: '0.7rem 0.6rem', color: '#b45309', fontWeight: 600 }}>{w.inProgressCount}</td>
                      <td style={{ padding: '0.7rem 0.6rem', color: '#6d28d9', fontWeight: 600 }}>{w.awaitingReviewCount}</td>
                      <td style={{ padding: '0.7rem 0.6rem', color: w.reworkRequiredCount > 0 ? '#c2410c' : '#64748b', fontWeight: w.reworkRequiredCount > 0 ? 700 : 400 }}>{w.reworkRequiredCount}</td>
                      <td style={{ padding: '0.7rem 0.6rem', color: w.waitingClientDocsCount > 0 ? '#d97706' : '#64748b' }}>{w.waitingClientDocsCount}</td>
                      <td style={{ padding: '0.7rem 0.6rem', color: w.upcomingDeadlinesCount > 0 ? '#0369a1' : '#64748b', fontWeight: 600 }}>{w.upcomingDeadlinesCount}</td>
                      <td style={{ padding: '0.7rem 0.6rem', color: w.overdueCount > 0 ? '#dc2626' : '#64748b', fontWeight: w.overdueCount > 0 ? 800 : 400 }}>{w.overdueCount}</td>
                      <td style={{ padding: '0.7rem 0.6rem', fontSize: '0.76rem' }}>
                        <span style={{ fontWeight: 700, color: w.tasksWithEstimateCount === 0 && w.activeCount > 0 ? '#94a3b8' : '#0f172a' }}>
                          {w.hoursLabel}
                        </span>
                      </td>
                      <td style={{ padding: '0.7rem 0.6rem', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', gap: '5px' }}>
                          {onInspectEmployeeTasks && (
                            <button
                              type="button"
                              onClick={() => onInspectEmployeeTasks(w.employee_id)}
                              title="Inspect employee tasks"
                              style={{ padding: '4px 8px', fontSize: '0.72rem', fontWeight: 600, borderRadius: '6px', backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', color: '#334155', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                            >
                              <Eye size={12} /> Tasks
                            </button>
                          )}
                          {onAssignTaskForEmployee && (
                            <button
                              type="button"
                              onClick={() => onAssignTaskForEmployee(w)}
                              title="Assign task to employee"
                              style={{ padding: '4px 8px', fontSize: '0.72rem', fontWeight: 700, borderRadius: '6px', backgroundColor: '#fffbeb', border: '1px solid #fde68a', color: '#b45309', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                            >
                              <Plus size={12} /> Assign
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Distribution by Lead & Category */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: '1.25rem' }}>
        <div style={cardStyle}>
          <h3 style={{ margin: '0 0 0.85rem', fontSize: '0.98rem', fontWeight: 800, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Briefcase size={16} color="#b45309" /> Workload Distribution by Lead
          </h3>
          {radar.byLead.length === 0 ? (
            <p style={{ margin: 0, fontSize: '0.82rem', color: '#64748b' }}>No active tasks match current filters.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              {radar.byLead.map(row => {
                const widthPct = fm.totalActiveTasks > 0 ? Math.round((row.active / fm.totalActiveTasks) * 100) : 0;
                return (
                  <div key={row.lead} style={{ padding: '0.6rem 0.75rem', backgroundColor: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: '4px' }}>
                      <strong style={{ color: '#0f172a' }}>{row.lead}</strong>
                      <span style={{ color: '#475569' }}>
                        <strong>{row.active}</strong> active • {row.known_hours}h {row.missing_est > 0 ? `(+${row.missing_est} unest.)` : ''} •{' '}
                        <span style={{ color: row.overdue > 0 ? '#dc2626' : '#059669', fontWeight: 700 }}>{row.overdue} overdue</span>
                      </span>
                    </div>
                    <div style={{ width: '100%', height: '6px', backgroundColor: '#e2e8f0', borderRadius: '4px', overflow: 'hidden' }}>
                      <div style={{ width: `${widthPct}%`, height: '100%', backgroundColor: '#c8922a' }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div style={cardStyle}>
          <h3 style={{ margin: '0 0 0.85rem', fontSize: '0.98rem', fontWeight: 800, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Filter size={16} color="#1d4ed8" /> Workload Distribution by Category
          </h3>
          {radar.byCategory.length === 0 ? (
            <p style={{ margin: 0, fontSize: '0.82rem', color: '#64748b' }}>No active tasks match current filters.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              {radar.byCategory.map(row => {
                const widthPct = fm.totalActiveTasks > 0 ? Math.round((row.active / fm.totalActiveTasks) * 100) : 0;
                return (
                  <div key={row.category} style={{ padding: '0.6rem 0.75rem', backgroundColor: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: '4px' }}>
                      <strong style={{ color: '#0f172a' }}>{row.category}</strong>
                      <span style={{ color: '#475569' }}>
                        <strong>{row.active}</strong> active • Review: {row.awaiting_review} • {row.known_hours}h
                      </span>
                    </div>
                    <div style={{ width: '100%', height: '6px', backgroundColor: '#e2e8f0', borderRadius: '4px', overflow: 'hidden' }}>
                      <div style={{ width: `${widthPct}%`, height: '100%', backgroundColor: '#2563eb' }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default WorkloadRadarView;
