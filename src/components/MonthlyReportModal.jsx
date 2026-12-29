import { useState, useEffect } from 'react';
import {
  X, Download, CheckCircle2, Lock, Edit3, RefreshCw, Save, MessageSquare
} from 'lucide-react';
import MonthlyReportDocument from './MonthlyReportDocument';
import {
  SCORECARD_PILLARS,
  getScorecardGradeInfo,
  buildMonthlyEvaluationPayload,
  canFinalizeMonthlyReport,
  canAcknowledgeMonthlyReport,
  canManageMonthlyReports
} from '../utils/monthlyReportHelpers';

/**
 * MonthlyReportModal
 * Light-mode modal for inspecting, editing Draft feedback, finalizing snapshots,
 * optionally acknowledging (employee), and printing/downloading PDFs.
 */
export const MonthlyReportModal = ({
  isOpen,
  onClose,
  report = null,
  currentUser = null,
  performanceTasks = [],
  autoPrint = false,
  onAutoPrintHandled = null,
  onSaveDraftFeedback = async () => {},
  onRecalculateDraft = async () => {},
  onFinalizeReport = async () => {},
  onAcknowledgeReport = async () => {}
}) => {
  const [strengths, setStrengths] = useState(report?.feedback?.strengths || '');
  const [improvements, setImprovements] = useState(report?.feedback?.areas_for_improvement || '');
  const [recommendations, setRecommendations] = useState(report?.feedback?.lead_recommendations || '');
  const [includeMonthlyRating, setIncludeMonthlyRating] = useState(
    Boolean(report?.monthly_evaluation?.ratings || report?.scorecard_metrics?.source === 'monthly_evaluation')
  );
  const [monthlyRatings, setMonthlyRatings] = useState(() => {
    const src = report?.monthly_evaluation?.ratings || report?.scorecard_metrics?.pillar_averages || {};
    return {
      quality: src.quality ?? 8,
      timeliness: src.timeliness ?? 8,
      efficiency: src.efficiency ?? 8,
      problem_solving: src.problem_solving ?? 8,
      communication: src.communication ?? 8
    };
  });
  const [ackComment, setAckComment] = useState(report?.employee_acknowledgement?.employee_comment || '');
  const [isEditingFeedback, setIsEditingFeedback] = useState(false);
  const [isWorking, setIsWorking] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    document.body.classList.add('has-monthly-report-modal');
    return () => {
      document.body.classList.remove('has-monthly-report-modal');
    };
  }, [isOpen]);

  const handlePrintPdf = () => {
    if (!report) return;
    const prevTitle = document.title;
    const safeName = (report.employee_name || 'Employee').replace(/[^a-zA-Z0-9]+/g, '_');
    document.title = `TOSBS_Monthly_Report_${safeName}_${report.month || ''}`;
    const restore = () => {
      document.title = prevTitle;
      window.removeEventListener('afterprint', restore);
    };
    window.addEventListener('afterprint', restore);
    window.print();
    setTimeout(restore, 1500);
  };

  useEffect(() => {
    if (!autoPrint || !isOpen || !report) return;
    const t = setTimeout(() => {
      handlePrintPdf();
      if (onAutoPrintHandled) onAutoPrintHandled();
    }, 180);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPrint, isOpen, report?.report_id]);

  if (!isOpen || !report) return null;

  const isFinalized = report.status === 'finalized';
  const isAuthorizedManager = canManageMonthlyReports(currentUser);
  const canFinalize = canFinalizeMonthlyReport(currentUser, report, performanceTasks);
  const canAck = canAcknowledgeMonthlyReport(currentUser, report);
  const alreadyAcked = Boolean(report.employee_acknowledgement?.acknowledged);

  const buildRatingArg = () => {
    if (!includeMonthlyRating) return report?.monthly_evaluation || null;
    return buildMonthlyEvaluationPayload({
      ratings: monthlyRatings,
      evaluatedBy: currentUser?.name || currentUser?.full_name || report?.reporting_lead || 'Task Lead',
      evaluatorRole: currentUser?.role || 'lead',
      evaluatedAt: new Date().toISOString()
    });
  };

  const previewEval = includeMonthlyRating ? buildRatingArg() : report?.monthly_evaluation || null;
  const previewScorecardMetrics = previewEval
    ? {
        ...(report.scorecard_metrics || {}),
        scorecards_issued: 1,
        has_data: true,
        source: 'monthly_evaluation',
        pillar_averages: previewEval.ratings,
        overall_average_score: previewEval.total_score,
        overall_percentage: previewEval.percentage,
        grade: previewEval.grade,
        grade_label: previewEval.grade_label,
        evaluated_by: previewEval.evaluated_by,
        evaluated_at: previewEval.evaluated_at
      }
    : report.scorecard_metrics;

  const livePreviewReport = {
    ...report,
    monthly_evaluation: previewEval,
    scorecard_metrics: previewScorecardMetrics,
    feedback: {
      ...(report.feedback || {}),
      strengths,
      areas_for_improvement: improvements,
      lead_recommendations: recommendations
    }
  };

  const handleSaveFeedbackClick = async () => {
    if (!canFinalize) return;
    setIsWorking(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await onSaveDraftFeedback(report, {
        strengths: strengths.trim(),
        areas_for_improvement: improvements.trim(),
        lead_recommendations: recommendations.trim(),
        monthlyRating: buildRatingArg()
      });
      setIsEditingFeedback(false);
      setSuccessMsg('Monthly rating & draft feedback saved.');
      setTimeout(() => setSuccessMsg(''), 2500);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to save draft feedback.');
    } finally {
      setIsWorking(false);
    }
  };

  const handleRecalcClick = async () => {
    if (!canFinalize) return;
    setIsWorking(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await onRecalculateDraft(report, {
        strengths: strengths.trim(),
        areas_for_improvement: improvements.trim(),
        lead_recommendations: recommendations.trim(),
        monthlyRating: buildRatingArg()
      });
      setSuccessMsg('Draft metrics recalculated from latest task history.');
      setTimeout(() => setSuccessMsg(''), 2500);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to recalculate draft metrics.');
    } finally {
      setIsWorking(false);
    }
  };

  const handleFinalizeClick = async () => {
    if (!canFinalize) return;
    if (
      !window.confirm(
        `Finalize Monthly Performance Report for ${report.employee_name} (${report.month_label || report.month})? Once finalized, the monthly rating, metrics, and feedback snapshot will be locked and made visible to the employee.`
      )
    ) {
      return;
    }
    setIsWorking(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await onFinalizeReport(report, {
        strengths: strengths.trim(),
        areas_for_improvement: improvements.trim(),
        lead_recommendations: recommendations.trim(),
        monthlyRating: buildRatingArg()
      });
      setIsEditingFeedback(false);
      setSuccessMsg('Monthly report finalized and published.');
    } catch (err) {
      setErrorMsg(err.message || 'Failed to finalize monthly report.');
    } finally {
      setIsWorking(false);
    }
  };

  const handleAckClick = async () => {
    if (!canAck) return;
    setIsWorking(true);
    setErrorMsg('');
    try {
      await onAcknowledgeReport(report, ackComment.trim());
      setSuccessMsg('Thank you — your acknowledgement has been recorded.');
      setTimeout(() => setSuccessMsg(''), 2500);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to record acknowledgement.');
    } finally {
      setIsWorking(false);
    }
  };

  const lightInputStyle = {
    width: '100%',
    padding: '0.6rem 0.75rem',
    borderRadius: '8px',
    border: '1px solid #cbd5e1',
    backgroundColor: '#ffffff',
    color: '#0f172a',
    fontSize: '0.86rem',
    fontFamily: 'inherit',
    outline: 'none'
  };

  return (
    <div
      className="monthly-report-modal-overlay"
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.55)',
        backdropFilter: 'blur(3px)',
        zIndex: 99999,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        padding: '1rem',
        overflowY: 'auto'
      }}
    >
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 8mm;
          }
          html, body {
            background: #ffffff !important;
            margin: 0 !important;
            padding: 0 !important;
          }
          body.has-monthly-report-modal .app-container {
            display: block !important;
            background: #ffffff !important;
            padding: 0 !important;
            margin: 0 !important;
          }
          body.has-monthly-report-modal .app-container > *:not(.monthly-report-modal-overlay) {
            display: none !important;
          }
          body.has-monthly-report-modal .monthly-report-modal-overlay {
            position: static !important;
            inset: auto !important;
            background: #ffffff !important;
            padding: 0 !important;
            display: block !important;
            overflow: visible !important;
          }
          body.has-monthly-report-modal .monthly-report-modal-body {
            width: 100% !important;
            max-width: none !important;
            background: #ffffff !important;
            padding: 0 !important;
            border: none !important;
            box-shadow: none !important;
          }
        }
      `}</style>

      {/* Modal Header Toolbar */}
      <div
        className="no-print"
        style={{
          width: '100%',
          maxWidth: '920px',
          backgroundColor: '#ffffff',
          border: '1px solid #e2e8f0',
          borderBottom: '1px solid #cbd5e1',
          borderRadius: '14px 14px 0 0',
          padding: '0.9rem 1.25rem',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.75rem',
          position: 'sticky',
          top: 0,
          zIndex: 10
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: '#0f172a' }}>
              Monthly Performance Report — {report.employee_name}
            </h3>
            <span
              style={{
                padding: '2px 10px',
                borderRadius: '12px',
                fontSize: '0.72rem',
                fontWeight: 800,
                backgroundColor: isFinalized ? '#dcfce7' : '#fef3c7',
                color: isFinalized ? '#166534' : '#92400e',
                border: `1px solid ${isFinalized ? '#86efac' : '#fcd34d'}`
              }}
            >
              {isFinalized ? '🔒 Finalized' : '📝 Draft'}
            </span>
          </div>
          <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: '#64748b' }}>
            {report.month_label || report.month} • {report.employee_code} • Lead: {report.reporting_lead}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          {isAuthorizedManager && !isFinalized && canFinalize && (
            <>
              <button
                type="button"
                onClick={() => setIsEditingFeedback(prev => !prev)}
                className="btn btn-secondary"
                style={{ padding: '6px 12px', fontSize: '0.8rem', color: '#0f172a', borderColor: '#cbd5e1' }}
              >
                <Edit3 size={14} /> {isEditingFeedback ? 'Close Editor' : 'Rate & Edit Feedback'}
              </button>
              <button
                type="button"
                onClick={handleRecalcClick}
                disabled={isWorking}
                className="btn btn-secondary"
                style={{ padding: '6px 12px', fontSize: '0.8rem', color: '#2563eb', borderColor: '#93c5fd', backgroundColor: '#eff6ff' }}
              >
                <RefreshCw size={14} /> Refresh Metrics
              </button>
              <button
                type="button"
                onClick={handleFinalizeClick}
                disabled={isWorking}
                className="btn btn-primary"
                style={{ padding: '6px 14px', fontSize: '0.8rem', backgroundColor: '#0f9d6e', borderColor: '#0f9d6e' }}
              >
                <Lock size={14} /> Finalize Snapshot
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handlePrintPdf}
            className="btn btn-primary"
            style={{ padding: '6px 14px', fontSize: '0.8rem' }}
          >
            <Download size={14} /> Download PDF
          </button>

          <button
            type="button"
            onClick={onClose}
            style={{
              background: '#f1f5f9',
              border: '1px solid #cbd5e1',
              color: '#475569',
              borderRadius: '8px',
              padding: '6px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center'
            }}
            title="Close"
          >
            <X size={18} />
          </button>
        </div>
      </div>

      {/* Modal Body */}
      <div
        className="monthly-report-modal-body"
        style={{
          width: '100%',
          maxWidth: '920px',
          backgroundColor: '#f8fafc',
          border: '1px solid #e2e8f0',
          borderTop: 'none',
          borderRadius: '0 0 14px 14px',
          padding: '1.25rem',
          boxShadow: '0 20px 45px rgba(15, 23, 42, 0.2)'
        }}
      >
        {errorMsg && (
          <div className="no-print" style={{ padding: '0.7rem 1rem', marginBottom: '1rem', borderRadius: '8px', backgroundColor: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: '0.84rem', fontWeight: 600 }}>
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div className="no-print" style={{ padding: '0.7rem 1rem', marginBottom: '1rem', borderRadius: '8px', backgroundColor: '#ecfdf5', border: '1px solid #a7f3d0', color: '#047857', fontSize: '0.84rem', fontWeight: 600 }}>
            <CheckCircle2 size={15} style={{ verticalAlign: 'middle', marginRight: '6px' }} />
            {successMsg}
          </div>
        )}

        {/* Prompt when Monthly Rating is pending on Draft */}
        {isAuthorizedManager && !isFinalized && !isEditingFeedback && canFinalize && !previewScorecardMetrics?.has_data && (
          <div
            className="no-print"
            style={{
              padding: '0.85rem 1.15rem',
              marginBottom: '1rem',
              borderRadius: '10px',
              backgroundColor: '#fffbeb',
              border: '1px solid #fde68a',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '0.75rem'
            }}
          >
            <div style={{ fontSize: '0.84rem', color: '#92400e', fontWeight: 600 }}>
              Monthly work rating has not been added yet. Rate the employee&apos;s monthly work before finalizing if needed.
            </div>
            <button
              type="button"
              onClick={() => {
                setIncludeMonthlyRating(true);
                setIsEditingFeedback(true);
              }}
              className="btn btn-primary"
              style={{ padding: '6px 14px', fontSize: '0.8rem' }}
            >
              <Edit3 size={14} /> Rate Monthly Work Now
            </button>
          </div>
        )}

        {/* Lead Monthly 5-Pillar Rating & Feedback Editor (Drafts Only) */}
        {isAuthorizedManager && !isFinalized && isEditingFeedback && canFinalize && (
          <div
            className="no-print"
            style={{
              backgroundColor: '#ffffff',
              border: '1px solid #cbd5e1',
              borderRadius: '10px',
              padding: '1rem 1.25rem',
              marginBottom: '1.25rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.85rem'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', paddingBottom: '0.65rem', borderBottom: '1px solid #e2e8f0' }}>
              <div>
                <div style={{ fontWeight: 800, fontSize: '0.92rem', color: '#0f172a' }}>
                  Monthly Performance Rating (5-Pillar / 50-Point Scale)
                </div>
                <div style={{ fontSize: '0.76rem', color: '#64748b' }}>
                  Evaluate overall monthly work across all completed &amp; active tasks. Verified client-delay hours are excluded from timeliness penalties.
                </div>
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', fontWeight: 700, color: '#0f172a', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={includeMonthlyRating}
                  onChange={(e) => setIncludeMonthlyRating(e.target.checked)}
                />
                Include 5-Pillar Monthly Rating
              </label>
            </div>

            {includeMonthlyRating && (() => {
              const evalSummary = buildMonthlyEvaluationPayload({ ratings: monthlyRatings });
              const evalGrade = getScorecardGradeInfo(evalSummary.percentage);
              return (
                <div style={{ padding: '0.85rem', backgroundColor: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '0.65rem' }}>
                    {SCORECARD_PILLARS.map((pillar) => {
                      const val = Number(monthlyRatings[pillar.key] ?? 0);
                      return (
                        <div key={pillar.key} style={{ backgroundColor: '#ffffff', padding: '0.6rem 0.75rem', borderRadius: '8px', border: '1px solid #cbd5e1' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                            <label style={{ fontSize: '0.76rem', fontWeight: 700, color: '#334155' }}>{pillar.label}</label>
                            <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#c8922a' }}>{val} / {pillar.max}</span>
                          </div>
                          <input
                            type="range"
                            min="0"
                            max={pillar.max}
                            step="0.5"
                            value={val}
                            onChange={(e) =>
                              setMonthlyRatings(prev => ({ ...prev, [pillar.key]: Number(e.target.value) }))
                            }
                            style={{ width: '100%', accentColor: '#c8922a' }}
                          />
                        </div>
                      );
                    })}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', padding: '0.55rem 0.75rem', borderRadius: '8px', backgroundColor: evalGrade.bg, border: `1px solid ${evalGrade.color}` }}>
                    <span style={{ fontSize: '0.82rem', fontWeight: 800, color: evalGrade.color }}>
                      {evalSummary.grade} — {evalSummary.grade_label}
                    </span>
                    <span style={{ fontSize: '0.86rem', fontWeight: 800, color: '#0f172a' }}>
                      {evalSummary.total_score} / 50 ({evalSummary.percentage}%)
                    </span>
                  </div>
                </div>
              );
            })()}

            <div style={{ fontWeight: 800, fontSize: '0.9rem', color: '#0f172a' }}>
              Written Lead Feedback & Recommendations (Saved into Draft)
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                Strengths & Achievements
              </label>
              <textarea
                rows={2}
                value={strengths}
                onChange={(e) => setStrengths(e.target.value)}
                style={lightInputStyle}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                Areas Requiring Improvement
              </label>
              <textarea
                rows={2}
                value={improvements}
                onChange={(e) => setImprovements(e.target.value)}
                style={lightInputStyle}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                Lead's Feedback & Recommendations
              </label>
              <textarea
                rows={2}
                value={recommendations}
                onChange={(e) => setRecommendations(e.target.value)}
                style={lightInputStyle}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
              <button
                type="button"
                onClick={handleSaveFeedbackClick}
                disabled={isWorking}
                className="btn btn-primary"
                style={{ padding: '6px 14px', fontSize: '0.82rem' }}
              >
                <Save size={14} /> Save Monthly Rating & Feedback
              </button>
            </div>
          </div>
        )}

        {/* Employee Optional Acknowledgement Controls */}
        {canAck && !alreadyAcked && (
          <div
            className="no-print"
            style={{
              backgroundColor: '#eff6ff',
              border: '1px solid #bfdbfe',
              borderRadius: '10px',
              padding: '1rem 1.25rem',
              marginBottom: '1.25rem'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 800, fontSize: '0.88rem', color: '#1e3a8a', marginBottom: '6px' }}>
              <MessageSquare size={15} /> Optional Employee Acknowledgement
            </div>
            <p style={{ margin: '0 0 8px', fontSize: '0.8rem', color: '#334155' }}>
              You may acknowledge receipt of your finalized monthly report and optionally add a brief comment.
            </p>
            <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                type="text"
                placeholder="Optional note or acknowledgement remark..."
                value={ackComment}
                onChange={(e) => setAckComment(e.target.value)}
                style={{ ...lightInputStyle, flex: 1, minWidth: '220px' }}
              />
              <button
                type="button"
                onClick={handleAckClick}
                disabled={isWorking}
                className="btn btn-primary"
                style={{ padding: '7px 14px', fontSize: '0.82rem' }}
              >
                <CheckCircle2 size={14} /> Acknowledge Report
              </button>
            </div>
          </div>
        )}

        {/* Branded Printable Report */}
        <MonthlyReportDocument data={livePreviewReport} />
      </div>
    </div>
  );
};

export default MonthlyReportModal;
