import { useState, useMemo } from 'react';
import {
  FileText, Download, Plus, Lock, Eye, Edit3, RefreshCw, TrendingUp, CheckCircle2, Users
} from 'lucide-react';
import {
  getCurrentMonthIST,
  getPreviousMonthStr,
  getScorecardGradeInfo,
  canLeadManageEmployeeReport,
  isHrAdminUser
} from '../utils/monthlyReportHelpers';
import { AUTHORIZED_REVIEWER_NAMES } from '../utils/reviewHelpers';
import { isProfileDeactivated } from '../utils/accountStatus';
import { resolveEmployeeCode } from '../utils/letterHelpers';

export const MonthlyReportsView = ({
  leadUser = null,
  employees = [],
  performanceTasks = [],
  monthlyReports = [],
  loading = false,
  onGenerateSingleReport = async () => {},
  onGenerateAllForMonth = async () => {},
  onRunAutoMonthEnd = async () => {},
  onOpenReportModal = () => {},
  onDownloadReportPdf = () => {},
  onFinalizeReport = async () => {}
}) => {
  const [selectedMonth, setSelectedMonth] = useState(() => getCurrentMonthIST());
  const [employeeFilter, setEmployeeFilter] = useState('all');
  const [leadFilter, setLeadFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'draft' | 'finalized' | 'missing'
  const [showCompareView, setShowCompareView] = useState(false);
  const [isBatchRunning, setIsBatchRunning] = useState(false);

  const isHr = isHrAdminUser(leadUser);
  const prevMonthStr = getPreviousMonthStr(selectedMonth);

  // Active team members eligible for reports (exclude HR/announcement placeholders & deactivated if no reports exist)
  const eligibleEmployees = useMemo(() => {
    return (employees || [])
      .filter(e => e && e.role !== 'hr' && e.role !== 'announcement' && e.status !== 'announcement')
      .filter(e => {
        const hasExistingInMonth = monthlyReports.some(r => r.employee_id === e.id && r.month === selectedMonth);
        if (hasExistingInMonth) return true;
        return !isProfileDeactivated(e);
      })
      .sort((a, b) => String(a.full_name || '').localeCompare(String(b.full_name || '')));
  }, [employees, monthlyReports, selectedMonth]);

  // Index reports for selected month and previous month
  const reportByEmpMonth = useMemo(() => {
    const map = {};
    for (const r of monthlyReports) {
      if (!r?.employee_id || !r?.month) continue;
      map[`${r.employee_id}_${r.month}`] = r;
    }
    return map;
  }, [monthlyReports]);

  // Scope + filter rows
  const rows = useMemo(() => {
    return eligibleEmployees
      .map(emp => {
        const report = reportByEmpMonth[`${emp.id}_${selectedMonth}`] || null;
        const prevReport = reportByEmpMonth[`${emp.id}_${prevMonthStr}`] || null;
        const empTasks = performanceTasks.filter(t => t.employee_id === emp.id);
        const leadCounts = {};
        for (const t of empTasks) {
          const l = (t.review?.current_reviewer || t.compliance?.reviewing_lead || t.assigned_by || '').trim();
          if (l) leadCounts[l] = (leadCounts[l] || 0) + 1;
        }
        const inferredLead = report?.reporting_lead || Object.entries(leadCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Unassigned';
        return {
          emp,
          empCode: resolveEmployeeCode(emp),
          inferredLead,
          report,
          prevReport,
          status: report ? report.status : 'missing'
        };
      })
      .filter(row => {
        // Scope permissions: HR sees firm-wide; Leads see employees they manage
        if (!isHr && !canLeadManageEmployeeReport(leadUser, row.emp.id, row.report, performanceTasks)) {
          return false;
        }
        if (employeeFilter !== 'all' && row.emp.id !== employeeFilter) return false;
        if (leadFilter !== 'all' && !String(row.inferredLead || '').toLowerCase().includes(leadFilter.toLowerCase())) {
          return false;
        }
        if (statusFilter !== 'all' && row.status !== statusFilter) return false;
        return true;
      });
  }, [eligibleEmployees, reportByEmpMonth, selectedMonth, prevMonthStr, performanceTasks, isHr, leadUser, employeeFilter, leadFilter, statusFilter]);

  const summary = useMemo(() => {
    const total = rows.length;
    const generated = rows.filter(r => r.report).length;
    const finalized = rows.filter(r => r.status === 'finalized').length;
    const drafts = rows.filter(r => r.status === 'draft').length;
    const withScores = rows.filter(r => r.report?.scorecard_metrics?.has_data);
    const avgPct =
      withScores.length > 0
        ? Math.round(withScores.reduce((acc, r) => acc + Number(r.report.scorecard_metrics.overall_percentage || 0), 0) / withScores.length)
        : null;
    return { total, generated, finalized, drafts, avgPct };
  }, [rows]);

  // Multi-month comparison series for current scoped employees
  const availableMonths = useMemo(() => {
    const set = new Set([selectedMonth, prevMonthStr]);
    monthlyReports.forEach(r => { if (r.month) set.add(r.month); });
    return Array.from(set).filter(Boolean).sort().reverse().slice(0, 6);
  }, [monthlyReports, selectedMonth, prevMonthStr]);

  const handleBatchGenerate = async () => {
    setIsBatchRunning(true);
    try {
      await onGenerateAllForMonth(selectedMonth, rows.map(r => r.emp));
    } finally {
      setIsBatchRunning(false);
    }
  };

  const handleAutoMonthEndClick = async () => {
    setIsBatchRunning(true);
    try {
      await onRunAutoMonthEnd();
    } finally {
      setIsBatchRunning(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {/* Header Controls Card */}
      <div className="glass-card" style={{ padding: '1.25rem 1.5rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1rem' }}>
          <div>
            <div style={{ fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', color: '#c8922a', letterSpacing: '0.6px' }}>
              Phase 4 • Performance Evaluation & Snapshots
            </div>
            <h2 style={{ margin: '2px 0 0', fontSize: '1.25rem', fontWeight: 800, color: '#0f172a' }}>
              Monthly Employee Performance Report Cards
            </h2>
          </div>

          <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              onClick={() => setShowCompareView(prev => !prev)}
              className="btn btn-secondary"
              style={{ padding: '7px 13px', fontSize: '0.8rem', borderColor: showCompareView ? '#c8922a' : '#cbd5e1', backgroundColor: showCompareView ? '#fef3c7' : '#ffffff', color: '#0f172a' }}
            >
              <TrendingUp size={15} /> {showCompareView ? 'Standard View' : 'Compare Across Months'}
            </button>
            <button
              type="button"
              onClick={handleAutoMonthEndClick}
              disabled={isBatchRunning || loading}
              className="btn btn-secondary"
              style={{ padding: '7px 13px', fontSize: '0.8rem', color: '#2563eb', borderColor: '#93c5fd', backgroundColor: '#eff6ff' }}
              title="Auto-generate Draft reports for the completed previous month (without overwriting existing reports)"
            >
              <RefreshCw size={15} /> Run Month-End Auto-Gen
            </button>
            <button
              type="button"
              onClick={handleBatchGenerate}
              disabled={isBatchRunning || loading || rows.length === 0}
              className="btn btn-primary"
              style={{ padding: '7px 14px', fontSize: '0.8rem' }}
            >
              <Plus size={15} /> {isBatchRunning ? 'Generating...' : `Generate Drafts (${selectedMonth})`}
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.7rem', fontWeight: 700, color: '#64748b', marginBottom: '2px' }}>Reporting Month</label>
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="form-input"
              style={{ width: 'auto', minWidth: '165px', padding: '0.5rem 0.75rem' }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.7rem', fontWeight: 700, color: '#64748b', marginBottom: '2px' }}>Employee</label>
            <select
              value={employeeFilter}
              onChange={(e) => setEmployeeFilter(e.target.value)}
              className="form-input"
              style={{ width: 'auto', minWidth: '175px', padding: '0.5rem 0.75rem' }}
            >
              <option value="all">All Scope Employees</option>
              {eligibleEmployees.map(e => (
                <option key={e.id} value={e.id}>{e.full_name} ({resolveEmployeeCode(e)})</option>
              ))}
            </select>
          </div>

          {isHr && (
            <div>
              <label style={{ display: 'block', fontSize: '0.7rem', fontWeight: 700, color: '#64748b', marginBottom: '2px' }}>Reporting Lead</label>
              <select
                value={leadFilter}
                onChange={(e) => setLeadFilter(e.target.value)}
                className="form-input"
                style={{ width: 'auto', minWidth: '150px', padding: '0.5rem 0.75rem' }}
              >
                <option value="all">All Leads</option>
                {AUTHORIZED_REVIEWER_NAMES.map(name => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label style={{ display: 'block', fontSize: '0.7rem', fontWeight: 700, color: '#64748b', marginBottom: '2px' }}>Report Status</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="form-input"
              style={{ width: 'auto', minWidth: '150px', padding: '0.5rem 0.75rem' }}
            >
              <option value="all">All Statuses</option>
              <option value="finalized">Finalized Only</option>
              <option value="draft">Drafts Only</option>
              <option value="missing">Not Generated</option>
            </select>
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '1rem' }}>
        <div className="glass-card" style={{ padding: '1rem 1.25rem' }}>
          <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Employees In Scope</div>
          <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>{summary.total}</div>
        </div>
        <div className="glass-card" style={{ padding: '1rem 1.25rem' }}>
          <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Reports Generated</div>
          <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#2563eb', marginTop: '4px' }}>{summary.generated} / {summary.total}</div>
        </div>
        <div className="glass-card" style={{ padding: '1rem 1.25rem' }}>
          <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Finalized Snapshots</div>
          <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#0f9d6e', marginTop: '4px' }}>{summary.finalized}</div>
        </div>
        <div className="glass-card" style={{ padding: '1rem 1.25rem' }}>
          <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Drafts Pending Review</div>
          <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#d97706', marginTop: '4px' }}>{summary.drafts}</div>
        </div>
        <div className="glass-card" style={{ padding: '1rem 1.25rem' }}>
          <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Avg Quality Percentage</div>
          <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#c8922a', marginTop: '4px' }}>
            {summary.avgPct !== null ? `${summary.avgPct}%` : '—'}
          </div>
        </div>
      </div>

      {/* Multi-Month Comparison Matrix (when toggled) */}
      {showCompareView && (
        <div className="glass-card" style={{ padding: '1.25rem' }}>
          <h3 style={{ margin: '0 0 0.75rem', fontSize: '1rem', fontWeight: 800, color: '#0f172a' }}>
            Month-Over-Month Employee Performance Comparison
          </h3>
          <div className="table-container">
            <table className="custom-table">
              <thead>
                <tr>
                  <th>Employee</th>
                  {availableMonths.map(m => (
                    <th key={m}>{m}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={availableMonths.length + 1} style={{ textAlign: 'center', color: '#64748b' }}>
                      No employees match current filters.
                    </td>
                  </tr>
                ) : (
                  rows.map(({ emp, empCode }) => (
                    <tr key={emp.id}>
                      <td>
                        <div style={{ fontWeight: 700, color: '#0f172a' }}>{emp.full_name}</div>
                        <div style={{ fontSize: '0.74rem', color: '#64748b' }}>{empCode}</div>
                      </td>
                      {availableMonths.map(m => {
                        const r = reportByEmpMonth[`${emp.id}_${m}`];
                        if (!r) {
                          return <td key={m} style={{ color: '#94a3b8', fontSize: '0.78rem' }}>—</td>;
                        }
                        const sc = r.scorecard_metrics || {};
                        const gi = getScorecardGradeInfo(sc.has_data ? sc.overall_percentage : null);
                        return (
                          <td key={m}>
                            <button
                              type="button"
                              onClick={() => onOpenReportModal(r)}
                              style={{
                                border: `1px solid ${gi.color}40`,
                                backgroundColor: gi.bg,
                                color: '#0f172a',
                                borderRadius: '8px',
                                padding: '5px 8px',
                                fontSize: '0.74rem',
                                cursor: 'pointer',
                                textAlign: 'left',
                                width: '100%'
                              }}
                            >
                              <div style={{ fontWeight: 800, color: gi.color }}>
                                {sc.has_data ? `${sc.overall_percentage}% (${sc.grade})` : 'No Scorecards'}
                              </div>
                              <div style={{ fontSize: '0.68rem', color: '#475569' }}>
                                Done: {r.task_metrics?.completed_during_month ?? 0} • {r.status === 'finalized' ? '🔒 Final' : 'Draft'}
                              </div>
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Main Monthly Reports Table */}
      <div className="glass-card" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="table-container" style={{ border: 'none' }}>
          <table className="custom-table">
            <thead>
              <tr>
                <th>Employee</th>
                <th>Lead</th>
                <th>Status</th>
                <th>Tasks (Done / Assigned)</th>
                <th>1st-Time Approval</th>
                <th>Client Delay Excl.</th>
                <th>5-Pillar Grade & Prev Delta</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: '2.5rem', color: '#64748b' }}>
                    <Users size={28} style={{ margin: '0 auto 0.5rem', opacity: 0.5 }} />
                    <div>No employee reports match your current filters.</div>
                  </td>
                </tr>
              ) : (
                rows.map(({ emp, empCode, inferredLead, report }) => {
                  const tm = report?.task_metrics;
                  const rm = report?.review_metrics;
                  const dm = report?.deadline_metrics;
                  const sm = report?.scorecard_metrics;
                  const gradeInfo = getScorecardGradeInfo(sm?.has_data ? sm.overall_percentage : null);
                  const prevDelta = sm?.previous_month?.delta_percentage;

                  return (
                    <tr key={emp.id}>
                      <td>
                        <div style={{ fontWeight: 700, color: '#0f172a' }}>{emp.full_name}</div>
                        <div style={{ fontSize: '0.74rem', color: '#64748b' }}>{empCode} • {emp.position || 'Associate'}</div>
                      </td>
                      <td style={{ fontSize: '0.82rem', color: '#334155', fontWeight: 600 }}>
                        {inferredLead}
                      </td>
                      <td>
                        {!report ? (
                          <span className="badge" style={{ backgroundColor: '#f1f5f9', color: '#64748b', border: '1px solid #cbd5e1' }}>
                            Not Generated
                          </span>
                        ) : report.status === 'finalized' ? (
                          <span className="badge badge-success">
                            <CheckCircle2 size={12} style={{ marginRight: '4px' }} /> Finalized
                          </span>
                        ) : (
                          <span className="badge badge-pending">Draft</span>
                        )}
                      </td>
                      <td style={{ fontSize: '0.84rem', fontWeight: 700 }}>
                        {report ? `${tm?.completed_during_month ?? 0} / ${tm?.assigned_during_month ?? 0}` : '—'}
                      </td>
                      <td style={{ fontSize: '0.84rem', fontWeight: 700, color: '#2563eb' }}>
                        {report && rm?.first_time_approval_rate !== null && rm?.first_time_approval_rate !== undefined
                          ? `${rm.first_time_approval_rate}%`
                          : '—'}
                      </td>
                      <td style={{ fontSize: '0.82rem', color: '#b45309', fontWeight: 600 }}>
                        {report ? (dm?.verified_client_delay_str || '0h') : '—'}
                      </td>
                      <td>
                        {!report ? (
                          <span style={{ color: '#94a3b8' }}>—</span>
                        ) : sm?.has_data ? (
                          <div>
                            <span style={{ fontWeight: 800, color: gradeInfo.color }}>
                              {sm.grade} ({sm.overall_percentage}%)
                            </span>
                            {prevDelta !== null && prevDelta !== undefined && (
                              <span style={{ marginLeft: '6px', fontSize: '0.72rem', fontWeight: 700, color: prevDelta >= 0 ? '#0f9d6e' : '#dc2626' }}>
                                {prevDelta >= 0 ? `+${prevDelta}% ↑` : `${prevDelta}% ↓`}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span style={{ fontSize: '0.76rem', color: '#64748b' }}>No Scorecards</span>
                        )}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.4rem', flexWrap: 'wrap' }}>
                          {!report ? (
                            <button
                              type="button"
                              onClick={() => onGenerateSingleReport(emp, selectedMonth)}
                              className="btn btn-primary"
                              style={{ padding: '5px 11px', fontSize: '0.76rem' }}
                            >
                              <FileText size={13} /> Generate Draft
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => onOpenReportModal(report)}
                                className="btn btn-secondary"
                                style={{ padding: '5px 10px', fontSize: '0.76rem', borderColor: '#cbd5e1', color: '#0f172a' }}
                              >
                                {report.status === 'draft' ? <Edit3 size={13} /> : <Eye size={13} />}
                                {report.status === 'draft' ? 'Review / Edit' : 'View'}
                              </button>
                              {report.status === 'draft' && (
                                <button
                                  type="button"
                                  onClick={() => onFinalizeReport(report, report.feedback)}
                                  className="btn btn-primary"
                                  style={{ padding: '5px 10px', fontSize: '0.76rem', backgroundColor: '#0f9d6e', borderColor: '#0f9d6e' }}
                                >
                                  <Lock size={13} /> Finalize
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onDownloadReportPdf(report)}
                                className="btn btn-primary"
                                style={{ padding: '5px 10px', fontSize: '0.76rem' }}
                                title="Download Monthly Report PDF"
                              >
                                <Download size={13} /> PDF
                              </button>
                            </>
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
    </div>
  );
};

export default MonthlyReportsView;
