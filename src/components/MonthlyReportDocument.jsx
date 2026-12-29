import { SCORECARD_PILLARS, getScorecardGradeInfo } from '../utils/monthlyReportHelpers';

export const MonthlyReportDocument = ({ data, id = 'tosbs-monthly-report-doc' }) => {
  if (!data) return null;

  const tm = data.task_metrics || {};
  const dm = data.deadline_metrics || {};
  const sm = data.scorecard_metrics || {};
  const fb = data.feedback || {};
  const ack = data.employee_acknowledgement || {};

  const gradeInfo = getScorecardGradeInfo(sm.has_data ? sm.overall_percentage : null);

  const containerStyle = {
    width: '100%',
    maxWidth: '780px',
    margin: '0 auto',
    backgroundColor: '#ffffff',
    color: '#0f172a',
    fontFamily: '"Segoe UI", "Inter", Arial, sans-serif',
    fontSize: '12.5px',
    lineHeight: '1.5'
  };

  const pageStyle = {
    position: 'relative',
    padding: '32px 36px',
    backgroundColor: '#ffffff',
    boxSizing: 'border-box',
    border: '1px solid #e2e8f0',
    borderRadius: '6px'
  };

  const sectionHeadingStyle = {
    fontSize: '11px',
    fontWeight: 800,
    textTransform: 'uppercase',
    letterSpacing: '0.5px',
    color: '#0f1f3d',
    borderBottom: '1.5px solid #cbd5e1',
    paddingBottom: '4px',
    margin: '16px 0 8px 0'
  };

  const statBoxStyle = {
    padding: '9px 12px',
    borderRadius: '6px',
    border: '1px solid #e2e8f0',
    backgroundColor: '#f8fafc'
  };

  const notesList = [fb.areas_for_improvement, fb.lead_recommendations]
    .map(v => String(v || '').trim())
    .filter(Boolean);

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
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #0f1f3d', paddingBottom: '12px', marginBottom: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <img src="/Capture.JPG" alt="TOSBS Advisors" style={{ height: '42px', objectFit: 'contain' }} />
            <div>
              <div style={{ fontSize: '15px', fontWeight: 800, color: '#0f172a' }}>
                TOSBS ADVISORS PVT. LTD.
              </div>
              <div style={{ fontSize: '11px', color: '#475569', fontWeight: 600 }}>
                Monthly Work &amp; Performance Report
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
              fontWeight: 700,
              textTransform: 'uppercase',
              backgroundColor: data.status === 'finalized' ? '#dcfce7' : '#fef3c7',
              color: data.status === 'finalized' ? '#166534' : '#92400e',
              border: `1px solid ${data.status === 'finalized' ? '#86efac' : '#fcd34d'}`
            }}>
              {data.status === 'finalized' ? 'Finalized' : 'Draft'}
            </div>
          </div>
        </div>

        {/* Employee Details */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px', padding: '10px 12px', backgroundColor: '#f8fafc', borderRadius: '6px', border: '1px solid #cbd5e1', marginBottom: '14px' }}>
          <div>
            <div style={{ fontSize: '10px', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>Employee Name</div>
            <div style={{ fontWeight: 700, color: '#0f172a' }}>{data.employee_name || '—'}</div>
          </div>
          <div>
            <div style={{ fontSize: '10px', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>Code &amp; Role</div>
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

        {/* 1. Work Summary */}
        <div style={sectionHeadingStyle}>1. Monthly Work Summary</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px' }}>
          <div style={statBoxStyle}>
            <div style={{ fontSize: '10px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Tasks Completed</div>
            <div style={{ fontSize: '18px', fontWeight: 800, color: '#0f9d6e' }}>{tm.completed_during_month ?? 0}</div>
            <div style={{ fontSize: '10.5px', color: '#64748b' }}>Assigned this month: {tm.assigned_during_month ?? 0}</div>
          </div>
          <div style={statBoxStyle}>
            <div style={{ fontSize: '10px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Active / Pending</div>
            <div style={{ fontSize: '18px', fontWeight: 800, color: '#0f172a' }}>
              {(tm.still_in_progress ?? 0) + (tm.awaiting_review ?? 0) + (tm.rework_required ?? 0)}
            </div>
            <div style={{ fontSize: '10.5px', color: tm.overdue > 0 ? '#dc2626' : '#64748b' }}>
              {tm.overdue > 0 ? `${tm.overdue} overdue (net of delays)` : 'No overdue tasks'}
            </div>
          </div>
          <div style={statBoxStyle}>
            <div style={{ fontSize: '10px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Timeliness</div>
            <div style={{ fontSize: '18px', fontWeight: 800, color: '#0f172a' }}>
              {dm.internal_deadlines_met ?? 0} / {(dm.internal_deadlines_met ?? 0) + (dm.internal_deadlines_missed ?? 0)}
            </div>
            <div style={{ fontSize: '10.5px', color: '#64748b' }}>
              {dm.verified_client_delay_ms > 0 ? `Client delays excl: ${dm.verified_client_delay_str}` : 'Internal targets met'}
            </div>
          </div>
          <div style={{ ...statBoxStyle, backgroundColor: sm.has_data ? gradeInfo.bg : '#f8fafc', borderColor: sm.has_data ? gradeInfo.color : '#cbd5e1' }}>
            <div style={{ fontSize: '10px', fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>Monthly Rating</div>
            <div style={{ fontSize: '18px', fontWeight: 800, color: sm.has_data ? gradeInfo.color : '#64748b' }}>
              {sm.has_data ? `${sm.overall_percentage}%` : 'Pending'}
            </div>
            <div style={{ fontSize: '10.5px', color: '#475569' }}>
              {sm.has_data ? `${sm.overall_average_score} / 50 points` : 'To be rated by Lead'}
            </div>
          </div>
        </div>

        {(dm.statutory_deadlines_tracked ?? 0) > 0 && (
          <div style={{ marginTop: '8px', padding: '6px 10px', borderRadius: '6px', backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', fontSize: '11px', color: '#1e3a8a' }}>
            <strong>Statutory Compliance Deadlines:</strong> Tracked: {dm.statutory_deadlines_tracked} | Met: {dm.statutory_deadlines_met ?? 0}
            {(dm.statutory_deadlines_missed ?? 0) > 0 ? ` | Missed: ${dm.statutory_deadlines_missed}` : ''}
          </div>
        )}

        {/* 2. Monthly Rating Breakdown */}
        <div style={sectionHeadingStyle}>2. Monthly Rating Breakdown</div>
        {!sm.has_data ? (
          <div style={{ padding: '10px 12px', backgroundColor: '#f8fafc', border: '1px dashed #cbd5e1', borderRadius: '6px', fontSize: '11.5px', color: '#64748b' }}>
            Monthly work rating has not been added yet for {data.month_label}.
          </div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11.5px' }}>
            <thead>
              <tr style={{ backgroundColor: '#f1f5f9', borderBottom: '1px solid #cbd5e1' }}>
                <th style={{ textAlign: 'left', padding: '6px 8px', color: '#334155' }}>Area</th>
                <th style={{ textAlign: 'right', padding: '6px 8px', color: '#334155' }}>Score</th>
              </tr>
            </thead>
            <tbody>
              {SCORECARD_PILLARS.map((pillar) => {
                const val = sm.pillar_averages?.[pillar.key];
                return (
                  <tr key={pillar.key} style={{ borderBottom: '1px solid #e2e8f0' }}>
                    <td style={{ padding: '5px 8px', fontWeight: 600 }}>{pillar.label}</td>
                    <td style={{ padding: '5px 8px', textAlign: 'right', fontWeight: 700 }}>
                      {val !== null && val !== undefined ? `${val.toFixed(1)} / ${pillar.max}` : '—'}
                    </td>
                  </tr>
                );
              })}
              <tr style={{ backgroundColor: '#f8fafc', fontWeight: 800 }}>
                <td style={{ padding: '6px 8px' }}>
                  Total{sm.evaluated_by ? ` (Rated by ${sm.evaluated_by})` : ''}
                </td>
                <td style={{ padding: '6px 8px', textAlign: 'right', color: gradeInfo.color }}>
                  {sm.overall_average_score} / 50 ({sm.overall_percentage}%)
                </td>
              </tr>
            </tbody>
          </table>
        )}

        {/* 3. Lead Review Notes */}
        <div style={sectionHeadingStyle}>3. Lead Notes &amp; Feedback</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '11.5px' }}>
          <div style={{ padding: '8px 10px', backgroundColor: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '6px' }}>
            <strong style={{ color: '#166534' }}>Highlights &amp; Strengths: </strong>
            <span style={{ color: '#1e293b', whiteSpace: 'pre-wrap' }}>{fb.strengths || '—'}</span>
          </div>
          <div style={{ padding: '8px 10px', backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '6px' }}>
            <strong style={{ color: '#0f172a' }}>Focus &amp; Recommendations: </strong>
            <span style={{ color: '#1e293b', whiteSpace: 'pre-wrap' }}>
              {notesList.length > 0 ? notesList.join(' ') : '—'}
            </span>
          </div>
        </div>

        {/* 4. Employee Acknowledgement */}
        <div style={sectionHeadingStyle}>4. Employee Acknowledgement (Optional)</div>
        <div style={{ padding: '8px 10px', backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '11px' }}>
          {ack.acknowledged ? (
            <div>
              <strong style={{ color: '#166534' }}>✓ Acknowledged</strong> by {ack.acknowledged_by || data.employee_name} on{' '}
              {ack.acknowledged_at ? new Date(ack.acknowledged_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''}
              {ack.employee_comment && (
                <div style={{ marginTop: '3px', color: '#334155' }}>
                  <strong>Note:</strong> {ack.employee_comment}
                </div>
              )}
            </div>
          ) : (
            <span style={{ color: '#64748b' }}>Pending optional employee acknowledgement.</span>
          )}
        </div>

        {/* Footer */}
        <div style={{ marginTop: '14px', paddingTop: '10px', borderTop: '1px solid #cbd5e1', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', fontSize: '10px', color: '#64748b' }}>
          <div>
            Generated: {data.generated_at ? new Date(data.generated_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}
            {data.finalized_by ? ` • Finalized by ${data.finalized_by}` : ''}
          </div>
          <div style={{ fontWeight: 700, color: '#475569' }}>
            This is a system-generated monthly report.
          </div>
        </div>
      </div>
    </div>
  );
};

export default MonthlyReportDocument;
