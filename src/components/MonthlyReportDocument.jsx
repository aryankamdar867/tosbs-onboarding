import { SCORECARD_PILLARS, getScorecardGradeInfo } from '../utils/monthlyReportHelpers';

export const MonthlyReportDocument = ({ data, id = 'tosbs-monthly-report-doc' }) => {
  if (!data) return null;

  const tm = data.task_metrics || {};
  const rm = data.review_metrics || {};
  const dm = data.deadline_metrics || {};
  const sm = data.scorecard_metrics || {};
  const fb = data.feedback || {};
  const ack = data.employee_acknowledgement || {};

  const gradeInfo = getScorecardGradeInfo(sm.has_data ? sm.overall_percentage : null);
  const prevMonth = sm.previous_month || null;

  const containerStyle = {
    width: '100%',
    maxWidth: '820px',
    margin: '0 auto',
    backgroundColor: '#ffffff',
    color: '#0f172a',
    fontFamily: '"Segoe UI", "Inter", Arial, sans-serif',
    fontSize: '12.5px',
    lineHeight: '1.5'
  };

  const pageStyle = {
    position: 'relative',
    padding: '32px 38px',
    backgroundColor: '#ffffff',
    boxSizing: 'border-box',
    border: '1px solid #e2e8f0',
    borderRadius: '6px'
  };

  const sectionHeadingStyle = {
    fontSize: '11.5px',
    fontWeight: 800,
    textTransform: 'uppercase',
    letterSpacing: '0.6px',
    color: '#1e3a8a',
    borderBottom: '1.5px solid #cbd5e1',
    paddingBottom: '4px',
    margin: '16px 0 8px 0'
  };

  const statBoxStyle = {
    padding: '8px 10px',
    borderRadius: '6px',
    border: '1px solid #e2e8f0',
    backgroundColor: '#f8fafc'
  };

  return (
    <div id={id} className="tosbs-printable-monthly-report" style={containerStyle}>
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 10mm;
          }
          body {
            background: #ffffff !important;
            color: #0f172a !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .tosbs-printable-monthly-report {
            width: 100% !important;
            max-width: none !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
          }
          .monthly-report-page {
            border: none !important;
            border-radius: 0 !important;
            padding: 8px 12px !important;
            box-shadow: none !important;
          }
          .no-print {
            display: none !important;
          }
        }
      `}</style>

      <div className="monthly-report-page" style={pageStyle}>
        {/* Header Branding */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2.5px solid #0f172a', paddingBottom: '12px', marginBottom: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <img src="/Capture.JPG" alt="TOSBS Advisors" style={{ height: '42px', objectFit: 'contain' }} />
            <div>
              <div style={{ fontSize: '15px', fontWeight: 800, color: '#0f172a', letterSpacing: '0.3px' }}>
                TOSBS ADVISORS PVT. LTD.
              </div>
              <div style={{ fontSize: '11px', color: '#475569', fontWeight: 600 }}>
                Monthly Employee Performance Report Card
              </div>
            </div>
          </div>

          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '14px', fontWeight: 800, color: '#c8922a' }}>
              {data.month_label || data.month}
            </div>
            <div style={{
              display: 'inline-block',
              marginTop: '3px',
              padding: '2px 10px',
              borderRadius: '12px',
              fontSize: '10px',
              fontWeight: 800,
              textTransform: 'uppercase',
              backgroundColor: data.status === 'finalized' ? '#dcfce7' : '#fef3c7',
              color: data.status === 'finalized' ? '#166534' : '#92400e',
              border: `1px solid ${data.status === 'finalized' ? '#86efac' : '#fcd34d'}`
            }}>
              {data.status === 'finalized' ? '✓ Finalized Snapshot' : 'Draft Report'}
            </div>
          </div>
        </div>

        {/* 1. Employee & Period Details */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px', padding: '10px 12px', backgroundColor: '#f8fafc', borderRadius: '6px', border: '1px solid #cbd5e1', marginBottom: '14px' }}>
          <div>
            <div style={{ fontSize: '10px', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>Employee Name</div>
            <div style={{ fontWeight: 700, color: '#0f172a' }}>{data.employee_name || '—'}</div>
          </div>
          <div>
            <div style={{ fontSize: '10px', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>Code & Role</div>
            <div style={{ fontWeight: 600, color: '#0f172a' }}>
              {data.employee_code || '—'} • {data.employee_position || 'Associate'}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '10px', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>Reporting Lead</div>
            <div style={{ fontWeight: 600, color: '#0f172a' }}>{data.reporting_lead || '—'}</div>
          </div>
          <div>
            <div style={{ fontSize: '10px', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>Reporting Month</div>
            <div style={{ fontWeight: 700, color: '#0f172a' }}>{data.month_label || data.month}</div>
          </div>
        </div>

        {/* 2. Overall Performance Summary */}
        <div style={sectionHeadingStyle}>1. Overall Performance Summary</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px' }}>
          <div style={{ ...statBoxStyle, backgroundColor: gradeInfo.bg, borderColor: gradeInfo.color }}>
            <div style={{ fontSize: '10px', fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>Overall Grade</div>
            <div style={{ fontSize: '16px', fontWeight: 800, color: gradeInfo.color }}>{sm.grade || 'Insufficient Data'}</div>
            <div style={{ fontSize: '10.5px', color: '#334155' }}>
              {sm.has_data ? `${sm.overall_average_score}/50 (${sm.overall_percentage}%)` : 'No evaluated scorecards'}
            </div>
          </div>
          <div style={statBoxStyle}>
            <div style={{ fontSize: '10px', fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>Tasks Completed</div>
            <div style={{ fontSize: '16px', fontWeight: 800, color: '#0f9d6e' }}>{tm.completed_during_month ?? 0}</div>
            <div style={{ fontSize: '10.5px', color: '#64748b' }}>Assigned in month: {tm.assigned_during_month ?? 0}</div>
          </div>
          <div style={statBoxStyle}>
            <div style={{ fontSize: '10px', fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>First-Time Approval</div>
            <div style={{ fontSize: '16px', fontWeight: 800, color: '#2563eb' }}>
              {rm.first_time_approval_rate !== null && rm.first_time_approval_rate !== undefined ? `${rm.first_time_approval_rate}%` : '—'}
            </div>
            <div style={{ fontSize: '10.5px', color: '#64748b' }}>Approved w/o revision: {rm.approved_without_revisions ?? 0}</div>
          </div>
          <div style={statBoxStyle}>
            <div style={{ fontSize: '10px', fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>Internal Deadlines Met</div>
            <div style={{ fontSize: '16px', fontWeight: 800, color: '#0f172a' }}>
              {dm.internal_deadlines_met ?? 0} / {(dm.internal_deadlines_met ?? 0) + (dm.internal_deadlines_missed ?? 0)}
            </div>
            <div style={{ fontSize: '10.5px', color: '#b45309' }}>Client delay excl: {dm.verified_client_delay_str || '0h'}</div>
          </div>
        </div>

        {/* 3. Task Completion Statistics */}
        <div style={sectionHeadingStyle}>2. Task Completion Statistics</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
          {[
            { label: 'Assigned This Month', val: tm.assigned_during_month ?? 0 },
            { label: 'Completed This Month', val: tm.completed_during_month ?? 0 },
            { label: 'Still In Progress', val: tm.still_in_progress ?? 0 },
            { label: 'Overdue (Net of Client Delay)', val: tm.overdue ?? 0 },
            { label: 'Awaiting Lead Review', val: tm.awaiting_review ?? 0 },
            { label: 'Approved', val: tm.approved ?? 0 },
            { label: 'Rework Required', val: tm.rework_required ?? 0 },
            { label: 'Completed After Resubmission', val: tm.completed_after_resubmission ?? 0 }
          ].map((item, idx) => (
            <div key={idx} style={statBoxStyle}>
              <div style={{ fontSize: '10px', color: '#64748b', fontWeight: 600 }}>{item.label}</div>
              <div style={{ fontSize: '14px', fontWeight: 800, color: '#0f172a' }}>{item.val}</div>
            </div>
          ))}
        </div>
        {(tm.spanning_from_prior_months > 0 || tm.near_month_end_exempted > 0) && (
          <div style={{ marginTop: '6px', fontSize: '10.5px', color: '#475569' }}>
            {tm.spanning_from_prior_months > 0 && `• Includes ${tm.spanning_from_prior_months} active task(s) carried in from prior month(s). `}
            {tm.near_month_end_exempted > 0 && `• ${tm.near_month_end_exempted} near-month-end task(s) with deadlines in the next month were excluded from overdue/missed penalties.`}
          </div>
        )}

        {/* 4. Quality Score Breakdown (Existing 5-Pillar Scale) */}
        <div style={sectionHeadingStyle}>3. Quality Score Breakdown (5-Pillar / 50-Point Scorecard Integration)</div>
        {!sm.has_data ? (
          <div style={{ padding: '10px 12px', backgroundColor: '#f8fafc', border: '1px dashed #cbd5e1', borderRadius: '6px', fontSize: '11.5px', color: '#64748b' }}>
            No evaluated 5-pillar scorecards were issued for {data.employee_name} during {data.month_label}. Scores are never invented when historical scorecards do not exist.
          </div>
        ) : (
          <div>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11.5px', marginBottom: '6px' }}>
              <thead>
                <tr style={{ backgroundColor: '#f1f5f9', borderBottom: '1px solid #cbd5e1' }}>
                  <th style={{ textAlign: 'left', padding: '6px 8px', color: '#334155' }}>Evaluation Pillar</th>
                  <th style={{ textAlign: 'right', padding: '6px 8px', color: '#334155' }}>Average Score</th>
                  <th style={{ textAlign: 'right', padding: '6px 8px', color: '#334155' }}>Max</th>
                </tr>
              </thead>
              <tbody>
                {SCORECARD_PILLARS.map((pillar) => {
                  const val = sm.pillar_averages?.[pillar.key];
                  return (
                    <tr key={pillar.key} style={{ borderBottom: '1px solid #e2e8f0' }}>
                      <td style={{ padding: '5px 8px', fontWeight: 600 }}>{pillar.label}</td>
                      <td style={{ padding: '5px 8px', textAlign: 'right', fontWeight: 700 }}>
                        {val !== null && val !== undefined ? val.toFixed(1) : '—'}
                      </td>
                      <td style={{ padding: '5px 8px', textAlign: 'right', color: '#64748b' }}>{pillar.max}</td>
                    </tr>
                  );
                })}
                <tr style={{ backgroundColor: '#f8fafc', fontWeight: 800 }}>
                  <td style={{ padding: '6px 8px' }}>Overall Average ({sm.scorecards_issued} scorecard{sm.scorecards_issued === 1 ? '' : 's'} issued)</td>
                  <td style={{ padding: '6px 8px', textAlign: 'right', color: gradeInfo.color }}>
                    {sm.overall_average_score} / 50 ({sm.overall_percentage}%)
                  </td>
                  <td style={{ padding: '6px 8px', textAlign: 'right', color: gradeInfo.color }}>{sm.grade}</td>
                </tr>
              </tbody>
            </table>
            <div style={{ fontSize: '10.5px', color: '#475569' }}>
              <strong>Previous Month ({prevMonth?.month || '—'}):</strong>{' '}
              {prevMonth?.has_data
                ? `${prevMonth.overall_average_score}/50 (${prevMonth.overall_percentage}%, ${prevMonth.grade}) — Change: ${
                    prevMonth.delta_percentage > 0
                      ? `+${prevMonth.delta_percentage}% ↑`
                      : prevMonth.delta_percentage < 0
                      ? `${prevMonth.delta_percentage}% ↓`
                      : 'No change (0%)'
                  }`
                : 'No historical scorecard data available for the previous month.'}
            </div>
          </div>
        )}

        {/* 5. Review & Revision Statistics + 6. Deadline Adherence */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px', marginTop: '4px' }}>
          <div>
            <div style={sectionHeadingStyle}>4. Review & Revision Statistics</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
              <div style={statBoxStyle}>
                <div style={{ fontSize: '10px', color: '#64748b' }}>First-Time Approval Rate</div>
                <div style={{ fontWeight: 800 }}>{rm.first_time_approval_rate !== null && rm.first_time_approval_rate !== undefined ? `${rm.first_time_approval_rate}%` : '—'}</div>
              </div>
              <div style={statBoxStyle}>
                <div style={{ fontSize: '10px', color: '#64748b' }}>Approved Without Revisions</div>
                <div style={{ fontWeight: 800 }}>{rm.approved_without_revisions ?? 0}</div>
              </div>
              <div style={statBoxStyle}>
                <div style={{ fontSize: '10px', color: '#64748b' }}>Total Revision Cycles</div>
                <div style={{ fontWeight: 800 }}>{rm.total_revision_cycles ?? 0}</div>
              </div>
              <div style={statBoxStyle}>
                <div style={{ fontSize: '10px', color: '#64748b' }}>Avg Review Turnaround</div>
                <div style={{ fontWeight: 800 }}>{rm.avg_review_turnaround_str || '—'}</div>
              </div>
              <div style={{ ...statBoxStyle, gridColumn: '1 / -1' }}>
                <div style={{ fontSize: '10px', color: '#64748b' }}>Avg Employee Resubmission Time</div>
                <div style={{ fontWeight: 800 }}>{rm.avg_resubmission_time_str || '—'}</div>
              </div>
            </div>
          </div>

          <div>
            <div style={sectionHeadingStyle}>5. Deadline Adherence & 6. Client-Delay Adjustments</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
              <div style={statBoxStyle}>
                <div style={{ fontSize: '10px', color: '#64748b' }}>Internal Deadlines Met</div>
                <div style={{ fontWeight: 800, color: '#0f9d6e' }}>{dm.internal_deadlines_met ?? 0}</div>
              </div>
              <div style={statBoxStyle}>
                <div style={{ fontSize: '10px', color: '#64748b' }}>Internal Deadlines Missed</div>
                <div style={{ fontWeight: 800, color: dm.internal_deadlines_missed > 0 ? '#dc2626' : '#0f172a' }}>{dm.internal_deadlines_missed ?? 0}</div>
              </div>
              <div style={statBoxStyle}>
                <div style={{ fontSize: '10px', color: '#64748b' }}>Verified Client-Delay Excluded</div>
                <div style={{ fontWeight: 800, color: '#b45309' }}>{dm.verified_client_delay_str || '0h'}</div>
              </div>
              <div style={statBoxStyle}>
                <div style={{ fontSize: '10px', color: '#64748b' }}>Tasks Adjusted for Client Delay</div>
                <div style={{ fontWeight: 800, color: '#b45309' }}>{dm.tasks_adjusted_for_client_delay ?? 0}</div>
              </div>
              <div style={{ ...statBoxStyle, gridColumn: '1 / -1', backgroundColor: '#eff6ff', borderColor: '#bfdbfe' }}>
                <div style={{ fontSize: '10px', color: '#1d4ed8', fontWeight: 700 }}>
                  Statutory Deadlines (Separate & Unmodified)
                </div>
                <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#1e3a8a' }}>
                  Tracked: {dm.statutory_deadlines_tracked ?? 0} | Met: {dm.statutory_deadlines_met ?? 0} | Missed: {dm.statutory_deadlines_missed ?? 0}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 8, 9, 10: Qualitative Feedback Sections */}
        <div style={sectionHeadingStyle}>7. Strengths, Improvement Areas & Lead Recommendations</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '11.5px' }}>
          <div style={{ padding: '8px 10px', backgroundColor: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '6px' }}>
            <strong style={{ color: '#166534' }}>Strengths & Achievements: </strong>
            <span style={{ color: '#1e293b', whiteSpace: 'pre-wrap' }}>{fb.strengths || '—'}</span>
          </div>
          <div style={{ padding: '8px 10px', backgroundColor: '#fffbeb', border: '1px solid #fde68a', borderRadius: '6px' }}>
            <strong style={{ color: '#92400e' }}>Areas Requiring Improvement: </strong>
            <span style={{ color: '#1e293b', whiteSpace: 'pre-wrap' }}>{fb.areas_for_improvement || '—'}</span>
          </div>
          <div style={{ padding: '8px 10px', backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '6px' }}>
            <strong style={{ color: '#0f172a' }}>Lead's Feedback & Recommendations: </strong>
            <span style={{ color: '#1e293b', whiteSpace: 'pre-wrap' }}>{fb.lead_recommendations || '—'}</span>
          </div>
        </div>

        {/* 11. Employee Acknowledgement */}
        <div style={sectionHeadingStyle}>8. Employee Acknowledgement (Optional)</div>
        <div style={{ padding: '8px 10px', backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '11px' }}>
          {ack.acknowledged ? (
            <div>
              <strong style={{ color: '#166534' }}>✓ Acknowledged</strong> by {ack.acknowledged_by || data.employee_name} on{' '}
              {ack.acknowledged_at ? new Date(ack.acknowledged_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''}
              {ack.employee_comment && (
                <div style={{ marginTop: '3px', color: '#334155' }}>
                  <strong>Employee Note:</strong> {ack.employee_comment}
                </div>
              )}
            </div>
          ) : (
            <span style={{ color: '#64748b' }}>Pending optional employee acknowledgement.</span>
          )}
        </div>

        {/* Footer & Fairness Audit Stamp */}
        <div style={{ marginTop: '14px', paddingTop: '10px', borderTop: '1px solid #cbd5e1', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', fontSize: '10px', color: '#64748b' }}>
          <div>
            Generated: {data.generated_at ? new Date(data.generated_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}
            {data.finalized_by ? ` • Finalized by ${data.finalized_by}` : ''}
          </div>
          <div style={{ fontWeight: 700, color: '#475569' }}>
            This is a system-generated monthly performance report.
          </div>
        </div>
      </div>
    </div>
  );
};

export default MonthlyReportDocument;
