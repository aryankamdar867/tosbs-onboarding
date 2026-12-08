import { useState } from 'react';
import {
  X, CheckCircle2, AlertTriangle, RotateCcw, Clock, History,
  Plus, Trash2, Send, Award, UserCheck, ExternalLink, ShieldAlert
} from 'lucide-react';
import {
  AUTHORIZED_REVIEWER_NAMES,
  REVIEWABLE_STATUSES,
  canReviewTask,
  normalizeTaskReview,
  computeTaskReviewMetrics,
  formatDurationMs
} from '../utils/reviewHelpers';
import { formatDisplayDate } from '../utils/complianceHelpers';

/**
 * ReviewModal
 * Lead Review & Revision Workflow modal:
 * - Leads: Mark Under Review, Reassign Reviewer, Approve (or Approve & Open Scorecard), Request Rework with Checklist.
 * - Employees / Leads: Inspect complete immutable submission & review history.
 */
export const ReviewModal = ({
  isOpen,
  onClose,
  task,
  currentUser = null,
  initialTab = 'review', // 'review' | 'history'
  onMarkUnderReview = async () => {},
  onApproveTask = async () => {},
  onRequestRework = async () => {},
  onReassignReviewer = async () => {}
}) => {
  const canLeadReview = canReviewTask(currentUser, task);
  const normReview = normalizeTaskReview(task);
  const metrics = computeTaskReviewMetrics(task);
  const isReviewable = task ? REVIEWABLE_STATUSES.includes(task.status) : false;

  const [activeTab, setActiveTab] = useState(
    !canLeadReview || initialTab === 'history' || (!isReviewable && task?.status !== 'rework_required')
      ? 'history'
      : 'review'
  );
  const [decisionMode, setDecisionMode] = useState('approve'); // 'approve' | 'rework'
  const [approvalComments, setApprovalComments] = useState('');
  const [reworkReason, setReworkReason] = useState('');
  const [reworkInstructions, setReworkInstructions] = useState('');
  const [checklistItems, setChecklistItems] = useState([]);
  const [newCheckItem, setNewCheckItem] = useState('');
  const [selectedReviewer, setSelectedReviewer] = useState(
    normReview?.current_reviewer || task?.compliance?.reviewing_lead || task?.assigned_by || 'Ruchi'
  );

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  if (!isOpen || !task) return null;

  const history = [...(normReview?.history || [])];
  const latestSubmission = history.length > 0 ? history[history.length - 1] : null;

  const handleAddChecklistItem = () => {
    const clean = newCheckItem.trim();
    if (!clean) return;
    setChecklistItems(prev => [
      ...prev,
      { id: `chk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, text: clean, done: false }
    ]);
    setNewCheckItem('');
  };

  const handleRemoveChecklistItem = (id) => {
    setChecklistItems(prev => prev.filter(c => c.id !== id));
  };

  const handleStartUnderReview = async () => {
    if (!canLeadReview) return;
    setIsSubmitting(true);
    setErrorMsg('');
    try {
      await onMarkUnderReview(task);
      setSuccessMsg('Task marked as Under Review.');
      setTimeout(() => setSuccessMsg(''), 2000);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to mark Under Review.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReviewerSave = async () => {
    if (!canLeadReview || !selectedReviewer.trim()) return;
    setIsSubmitting(true);
    setErrorMsg('');
    try {
      await onReassignReviewer(task, selectedReviewer.trim());
      setSuccessMsg(`Reviewer updated to ${selectedReviewer.trim()}.`);
      setTimeout(() => setSuccessMsg(''), 2200);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to reassign reviewer.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleApproveClick = async (openScorecard = false) => {
    if (!canLeadReview) {
      setErrorMsg('Unauthorized: Only authorized leads/admins can approve tasks.');
      return;
    }
    if (!isReviewable) {
      setErrorMsg('Task must be in Submitted, Under Review, or Resubmitted status before approval.');
      return;
    }
    setIsSubmitting(true);
    setErrorMsg('');
    try {
      await onApproveTask(task, {
        comments: approvalComments.trim(),
        openScorecard
      });
      setSuccessMsg('Task approved and marked Completed!');
      setTimeout(() => onClose(), 650);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to approve task.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRequestReworkSubmit = async (e) => {
    e.preventDefault();
    if (!canLeadReview) {
      setErrorMsg('Unauthorized: Only authorized leads/admins can request rework.');
      return;
    }
    if (!reworkReason.trim()) {
      setErrorMsg('Please enter a correction reason / review comment before returning for rework.');
      return;
    }

    const finalChecklist = [...checklistItems];
    if (newCheckItem.trim()) {
      finalChecklist.push({
        id: `chk_${Date.now()}_pending`,
        text: newCheckItem.trim(),
        done: false
      });
    }

    setIsSubmitting(true);
    setErrorMsg('');
    try {
      await onRequestRework(task, {
        reason: reworkReason.trim(),
        instructions: reworkInstructions.trim(),
        correctionChecklist: finalChecklist
      });
      setSuccessMsg('Task returned to employee with Rework Required status.');
      setTimeout(() => onClose(), 700);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to request rework.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const inputStyle = {
    width: '100%',
    padding: '0.6rem 0.85rem',
    backgroundColor: '#ffffff',
    color: '#0f172a',
    border: '1px solid #cbd5e1',
    borderRadius: '8px',
    fontSize: '0.86rem',
    outline: 'none'
  };

  const labelStyle = {
    display: 'block',
    fontSize: '0.76rem',
    fontWeight: 600,
    color: '#334155',
    marginBottom: '5px'
  };

  return (
    <div style={{
      position: 'fixed',
      inset: 0,
      backgroundColor: 'rgba(15,23,42,0.55)',
      backdropFilter: 'blur(4px)',
      zIndex: 10045,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '1rem',
      overflowY: 'auto'
    }}>
      <div style={{
        width: '100%',
        maxWidth: '780px',
        maxHeight: '92vh',
        backgroundColor: '#ffffff',
        color: '#0f172a',
        borderRadius: '14px',
        border: '1px solid #cbd5e1',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        boxShadow: '0 24px 48px rgba(15,23,42,0.2)'
      }}>
        {/* Header */}
        <div style={{
          padding: '1.15rem 1.5rem',
          borderBottom: '1px solid #e2e8f0',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          backgroundColor: '#f8fafc'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div style={{
              width: '38px',
              height: '38px',
              borderRadius: '10px',
              backgroundColor: '#f5f3ff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#6d28d9',
              border: '1px solid #ddd6fe'
            }}>
              <UserCheck size={20} />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: '#0f172a' }}>
                {canLeadReview ? 'Lead Review & Revision Console' : 'Submission & Review Audit Trail'}
              </h2>
              <p style={{ margin: '2px 0 0', fontSize: '0.76rem', color: '#64748b' }}>
                {task.title} • {task.employee_name} • Revisions: {normReview?.revision_count || 0}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: '#ffffff', border: '1px solid #cbd5e1', color: '#475569', borderRadius: '8px', padding: '6px 10px', cursor: 'pointer' }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Tabs */}
        <div style={{ display: 'flex', gap: '0.5rem', padding: '0 1.5rem', borderBottom: '1px solid #e2e8f0', backgroundColor: '#f8fafc' }}>
          {canLeadReview && isReviewable && (
            <button
              type="button"
              onClick={() => setActiveTab('review')}
              style={{
                padding: '0.7rem 1rem',
                fontSize: '0.82rem',
                fontWeight: activeTab === 'review' ? 700 : 500,
                color: activeTab === 'review' ? '#6d28d9' : '#64748b',
                background: 'none',
                border: 'none',
                borderBottom: activeTab === 'review' ? '2px solid #7c3aed' : '2px solid transparent',
                cursor: 'pointer'
              }}
            >
              Review Submission #{normReview?.submission_count || 1}
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            style={{
              padding: '0.7rem 1rem',
              fontSize: '0.82rem',
              fontWeight: activeTab === 'history' ? 700 : 500,
              color: activeTab === 'history' ? '#b45309' : '#64748b',
              background: 'none',
              border: 'none',
              borderBottom: activeTab === 'history' ? '2px solid #c8922a' : '2px solid transparent',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px'
            }}
          >
            <History size={14} /> Complete Review History ({history.length})
          </button>
        </div>

        {/* Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '1.35rem 1.5rem' }}>
          {successMsg && (
            <div style={{ padding: '0.75rem 1rem', backgroundColor: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: '8px', color: '#047857', fontSize: '0.85rem', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <CheckCircle2 size={16} /> {successMsg}
            </div>
          )}
          {errorMsg && (
            <div style={{ padding: '0.75rem 1rem', backgroundColor: '#fef2f2', border: '1px solid #fecaca', borderRadius: '8px', color: '#dc2626', fontSize: '0.85rem', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <AlertTriangle size={16} /> {errorMsg}
            </div>
          )}

          {/* Review Summary & Deadlines Header */}
          <div style={{
            padding: '0.95rem 1.1rem',
            backgroundColor: '#f8fafc',
            borderRadius: '10px',
            border: '1px solid #e2e8f0',
            marginBottom: '1rem',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
            gap: '0.7rem',
            fontSize: '0.8rem'
          }}>
            <div>
              <div style={{ color: '#64748b', fontSize: '0.7rem', textTransform: 'uppercase', fontWeight: 600 }}>Employee</div>
              <strong style={{ color: '#0f172a' }}>{task.employee_name}</strong>
            </div>
            {(task.is_compliance || task.compliance) && (
              <div>
                <div style={{ color: '#64748b', fontSize: '0.7rem', textTransform: 'uppercase', fontWeight: 600 }}>Client & Compliance</div>
                <strong style={{ color: '#b45309' }}>{task.compliance?.client_name || '—'}</strong>
                <div style={{ fontSize: '0.72rem', color: '#475569' }}>{task.compliance?.category || task.category}{task.compliance?.subcategory ? ` / ${task.compliance.subcategory}` : ''}</div>
              </div>
            )}
            <div>
              <div style={{ color: '#64748b', fontSize: '0.7rem', textTransform: 'uppercase', fontWeight: 600 }}>Internal Deadline</div>
              <strong style={{ color: '#0369a1' }}>{formatDisplayDate(task.compliance?.internal_target_date || task.due_date)}</strong>
            </div>
            {task.compliance?.statutory_due_date && (
              <div>
                <div style={{ color: '#64748b', fontSize: '0.7rem', textTransform: 'uppercase', fontWeight: 600 }}>Statutory Deadline</div>
                <strong style={{ color: '#b45309' }}>{formatDisplayDate(task.compliance.statutory_due_date)}</strong>
              </div>
            )}
            <div>
              <div style={{ color: '#64748b', fontSize: '0.7rem', textTransform: 'uppercase', fontWeight: 600 }}>Revision Metrics</div>
              <strong style={{ color: '#0f172a' }}>{metrics.revisionCycles} Rework(s)</strong>
              <div style={{ fontSize: '0.72rem', color: '#64748b' }}>Avg Review: {metrics.avgSubToReviewStr}</div>
            </div>
          </div>

          {activeTab === 'review' && canLeadReview && isReviewable ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {/* Reviewer Assignment & Status Bar */}
              <div style={{
                padding: '0.85rem 1rem',
                backgroundColor: '#f8fafc',
                borderRadius: '10px',
                border: '1px solid #e2e8f0',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '0.75rem'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.78rem', color: '#334155', fontWeight: 600 }}>Current Reviewer:</span>
                  <select
                    value={selectedReviewer}
                    onChange={(e) => setSelectedReviewer(e.target.value)}
                    style={{ ...inputStyle, width: 'auto', padding: '0.35rem 0.65rem', fontSize: '0.8rem' }}
                  >
                    {AUTHORIZED_REVIEWER_NAMES.map(r => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                    {!AUTHORIZED_REVIEWER_NAMES.includes(selectedReviewer) && (
                      <option value={selectedReviewer}>{selectedReviewer}</option>
                    )}
                  </select>
                  <button
                    type="button"
                    disabled={isSubmitting || selectedReviewer === normReview?.current_reviewer}
                    onClick={handleReviewerSave}
                    style={{
                      padding: '0.35rem 0.7rem',
                      fontSize: '0.74rem',
                      fontWeight: 700,
                      borderRadius: '6px',
                      cursor: 'pointer',
                      backgroundColor: '#fffbeb',
                      border: '1px solid #fde68a',
                      color: '#b45309',
                      opacity: selectedReviewer === normReview?.current_reviewer ? 0.5 : 1
                    }}
                  >
                    Reassign
                  </button>
                </div>

                {task.status !== 'under_review' ? (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handleStartUnderReview}
                    style={{
                      padding: '0.4rem 0.85rem',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      borderRadius: '7px',
                      cursor: 'pointer',
                      backgroundColor: '#f0f9ff',
                      border: '1px solid #bae6fd',
                      color: '#0369a1',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '5px'
                    }}
                  >
                    <Clock size={14} /> Mark Under Review
                  </button>
                ) : (
                  <span style={{ padding: '4px 10px', borderRadius: '8px', fontSize: '0.74rem', fontWeight: 700, backgroundColor: '#f0f9ff', color: '#0369a1', border: '1px solid #bae6fd' }}>
                    🔎 Currently Under Review
                  </span>
                )}
              </div>

              {/* Latest Submission Content */}
              <div style={{ padding: '1rem', backgroundColor: '#f5f3ff', border: '1px solid #ddd6fe', borderRadius: '10px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px', flexWrap: 'wrap', gap: '6px' }}>
                  <span style={{ fontSize: '0.74rem', fontWeight: 800, color: '#6d28d9', textTransform: 'uppercase' }}>
                    {task.status === 'resubmitted' ? `Resubmission #${normReview?.submission_count}` : `Submission #${normReview?.submission_count || 1}`}
                  </span>
                  <span style={{ fontSize: '0.74rem', color: '#475569' }}>
                    Submitted: {task.submitted_at ? new Date(task.submitted_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'}
                  </span>
                </div>
                <p style={{ margin: 0, fontSize: '0.86rem', color: '#1e293b', whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>
                  "{latestSubmission?.submission_notes || task.submission_notes || 'No submission notes provided.'}"
                </p>
                {(latestSubmission?.deliverable_url || task.deliverable_url) && (
                  <div style={{ marginTop: '8px' }}>
                    <a
                      href={(latestSubmission?.deliverable_url || task.deliverable_url).startsWith('http')
                        ? (latestSubmission?.deliverable_url || task.deliverable_url)
                        : `https://${latestSubmission?.deliverable_url || task.deliverable_url}`}
                      target="_blank"
                      rel="noreferrer"
                      style={{ color: '#b45309', fontSize: '0.8rem', textDecoration: 'underline', display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 600 }}
                    >
                      <ExternalLink size={13} /> Open Deliverable Attachment / Link
                    </a>
                  </div>
                )}
              </div>

              {/* Decision Tabs: Approve vs Request Rework */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <button
                  type="button"
                  onClick={() => setDecisionMode('approve')}
                  style={{
                    padding: '0.75rem',
                    borderRadius: '10px',
                    cursor: 'pointer',
                    fontWeight: 700,
                    fontSize: '0.86rem',
                    border: decisionMode === 'approve' ? '2px solid #059669' : '1px solid #cbd5e1',
                    backgroundColor: decisionMode === 'approve' ? '#ecfdf5' : '#f8fafc',
                    color: decisionMode === 'approve' ? '#047857' : '#475569',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px'
                  }}
                >
                  <CheckCircle2 size={17} /> A. Approve Submission
                </button>
                <button
                  type="button"
                  onClick={() => setDecisionMode('rework')}
                  style={{
                    padding: '0.75rem',
                    borderRadius: '10px',
                    cursor: 'pointer',
                    fontWeight: 700,
                    fontSize: '0.86rem',
                    border: decisionMode === 'rework' ? '2px solid #d97706' : '1px solid #cbd5e1',
                    backgroundColor: decisionMode === 'rework' ? '#fffbeb' : '#f8fafc',
                    color: decisionMode === 'rework' ? '#b45309' : '#475569',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px'
                  }}
                >
                  <RotateCcw size={17} /> B. Request Rework
                </button>
              </div>

              {decisionMode === 'approve' ? (
                <div style={{ padding: '1rem', backgroundColor: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: '10px' }}>
                  <label style={labelStyle}>Approval Remarks (Optional)</label>
                  <textarea
                    rows={2}
                    placeholder="e.g. Working papers verified, figures reconciled with 2B. Approved for filing/closure."
                    value={approvalComments}
                    onChange={(e) => setApprovalComments(e.target.value)}
                    style={inputStyle}
                  />
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.65rem', marginTop: '1rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => handleApproveClick(false)}
                      style={{
                        padding: '0.55rem 1.1rem',
                        backgroundColor: '#059669',
                        color: '#ffffff',
                        fontWeight: 700,
                        border: 'none',
                        borderRadius: '8px',
                        cursor: 'pointer',
                        fontSize: '0.84rem',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px'
                      }}
                    >
                      <CheckCircle2 size={16} /> Approve & Mark Completed
                    </button>
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => handleApproveClick(true)}
                      className="btn btn-primary"
                      style={{ padding: '0.55rem 1.1rem', fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: '6px' }}
                    >
                      <Award size={16} /> Approve & Issue Scorecard
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleRequestReworkSubmit} style={{ padding: '1rem', backgroundColor: '#fffbeb', border: '1px solid #fde68a', borderRadius: '10px' }}>
                  <div style={{ marginBottom: '0.85rem' }}>
                    <label style={labelStyle}>Correction Reason / Review Comment *</label>
                    <textarea
                      rows={2}
                      required
                      placeholder="Specify what is incorrect, missing, or needs revision..."
                      value={reworkReason}
                      onChange={(e) => setReworkReason(e.target.value)}
                      style={inputStyle}
                    />
                  </div>

                  <div style={{ marginBottom: '0.85rem' }}>
                    <label style={labelStyle}>Detailed Instructions (Optional)</label>
                    <textarea
                      rows={2}
                      placeholder="Step-by-step guidance for the employee to resolve the discrepancy..."
                      value={reworkInstructions}
                      onChange={(e) => setReworkInstructions(e.target.value)}
                      style={inputStyle}
                    />
                  </div>

                  <div style={{ marginBottom: '1rem' }}>
                    <label style={labelStyle}>Correction Checklist (Optional)</label>
                    <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem' }}>
                      <input
                        type="text"
                        placeholder="e.g. Match TDS Challan 281 with computation sheet"
                        value={newCheckItem}
                        onChange={(e) => setNewCheckItem(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddChecklistItem();
                          }
                        }}
                        style={{ ...inputStyle, flex: 1 }}
                      />
                      <button
                        type="button"
                        onClick={handleAddChecklistItem}
                        style={{ padding: '0 12px', backgroundColor: '#ffffff', border: '1px solid #f59e0b', color: '#b45309', borderRadius: '8px', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '4px' }}
                      >
                        <Plus size={14} /> Add
                      </button>
                    </div>
                    {checklistItems.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        {checklistItems.map((c, idx) => (
                          <div key={c.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '5px 10px', backgroundColor: '#ffffff', border: '1px solid #fde68a', borderRadius: '6px', fontSize: '0.8rem', color: '#0f172a' }}>
                            <span>{idx + 1}. {c.text}</span>
                            <button
                              type="button"
                              onClick={() => handleRemoveChecklistItem(c.id)}
                              style={{ background: 'none', border: 'none', color: '#dc2626', cursor: 'pointer' }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.65rem' }}>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      style={{
                        padding: '0.55rem 1.2rem',
                        backgroundColor: '#d97706',
                        color: '#ffffff',
                        fontWeight: 700,
                        border: 'none',
                        borderRadius: '8px',
                        cursor: 'pointer',
                        fontSize: '0.84rem',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px'
                      }}
                    >
                      <Send size={15} /> {isSubmitting ? 'Sending...' : 'Return for Rework & Notify Employee'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          ) : (
            /* IMMUTABLE REVIEW HISTORY TIMELINE */
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              {!canLeadReview && (
                <div style={{ padding: '0.7rem 0.9rem', backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '8px', fontSize: '0.78rem', color: '#1d4ed8', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <ShieldAlert size={15} /> Complete review history is immutable and read-only. Past reviewer decisions cannot be modified.
                </div>
              )}

              {history.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '2rem', color: '#64748b', fontSize: '0.86rem' }}>
                  No submissions or review cycles recorded yet for this task.
                </div>
              ) : (
                [...history].reverse().map((entry) => {
                  const isApproved = entry.decision === 'approved';
                  const isRework = entry.decision === 'rework_required';
                  const isUnderRev = entry.decision === 'under_review';
                  const subToRevDuration =
                    entry.submitted_at && entry.reviewed_at
                      ? formatDurationMs(new Date(entry.reviewed_at).getTime() - new Date(entry.submitted_at).getTime())
                      : null;

                  return (
                    <div
                      key={entry.id}
                      style={{
                        padding: '1rem',
                        backgroundColor: '#f8fafc',
                        borderRadius: '10px',
                        border: isApproved
                          ? '1px solid #a7f3d0'
                          : isRework
                          ? '1px solid #fde68a'
                          : '1px solid #ddd6fe'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginBottom: '6px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ fontWeight: 800, fontSize: '0.86rem', color: '#0f172a' }}>
                            Submission #{entry.submission_number}
                          </span>
                          <span style={{ padding: '2px 8px', borderRadius: '8px', fontSize: '0.7rem', fontWeight: 700, backgroundColor: '#e2e8f0', color: '#334155' }}>
                            {entry.type === 'resubmission' ? 'Resubmission' : 'Initial Submission'}
                          </span>
                        </div>
                        <span style={{
                          padding: '2px 9px',
                          borderRadius: '8px',
                          fontSize: '0.72rem',
                          fontWeight: 800,
                          backgroundColor: isApproved
                            ? '#ecfdf5'
                            : isRework
                            ? '#fffbeb'
                            : isUnderRev
                            ? '#f0f9ff'
                            : '#f5f3ff',
                          color: isApproved
                            ? '#047857'
                            : isRework
                            ? '#b45309'
                            : isUnderRev
                            ? '#0369a1'
                            : '#6d28d9'
                        }}>
                          {isApproved
                            ? '✓ Approved'
                            : isRework
                            ? '↩ Rework Required'
                            : isUnderRev
                            ? '🔎 Under Review'
                            : '⏳ Pending Review'}
                        </span>
                      </div>

                      <div style={{ fontSize: '0.76rem', color: '#64748b', marginBottom: '6px' }}>
                        Submitted by <strong style={{ color: '#0f172a' }}>{entry.submitted_by}</strong> on{' '}
                        {entry.submitted_at ? new Date(entry.submitted_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'}
                      </div>

                      <div style={{ padding: '8px 10px', backgroundColor: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '6px', fontSize: '0.82rem', color: '#1e293b', whiteSpace: 'pre-wrap' }}>
                        {entry.submission_notes || 'No submission notes.'}
                        {entry.deliverable_url && (
                          <div style={{ marginTop: '4px' }}>
                            <a
                              href={entry.deliverable_url.startsWith('http') ? entry.deliverable_url : `https://${entry.deliverable_url}`}
                              target="_blank"
                              rel="noreferrer"
                              style={{ color: '#b45309', fontSize: '0.76rem', textDecoration: 'underline', fontWeight: 600 }}
                            >
                              🔗 Deliverable Link ↗
                            </a>
                          </div>
                        )}
                      </div>

                      {(entry.reviewed_at || entry.review_comments) && (
                        <div style={{
                          marginTop: '8px',
                          padding: '8px 10px',
                          borderRadius: '6px',
                          backgroundColor: isApproved ? '#ecfdf5' : '#fffbeb',
                          borderLeft: `3px solid ${isApproved ? '#059669' : '#d97706'}`,
                          fontSize: '0.8rem'
                        }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px', marginBottom: '4px', fontSize: '0.74rem', color: '#475569' }}>
                            <span>
                              Reviewed by <strong style={{ color: '#0f172a' }}>{entry.reviewed_by || 'Lead'}</strong>
                              {entry.reviewed_at ? ` • ${new Date(entry.reviewed_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}
                            </span>
                            {subToRevDuration && <span>Turnaround: <strong>{subToRevDuration}</strong></span>}
                          </div>
                          {entry.review_comments && (
                            <p style={{ margin: '0 0 4px', color: '#0f172a' }}>
                              <strong>Review Comment:</strong> {entry.review_comments}
                            </p>
                          )}
                          {entry.instructions && (
                            <p style={{ margin: '0 0 4px', color: '#92400e', fontSize: '0.78rem' }}>
                              <strong>Instructions:</strong> {entry.instructions}
                            </p>
                          )}
                          {Array.isArray(entry.correction_checklist) && entry.correction_checklist.length > 0 && (
                            <div style={{ marginTop: '6px' }}>
                              <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#b45309', marginBottom: '3px' }}>Correction Checklist:</div>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                                {entry.correction_checklist.map((chk) => (
                                  <span key={chk.id} style={{
                                    padding: '2px 7px',
                                    borderRadius: '4px',
                                    fontSize: '0.72rem',
                                    backgroundColor: chk.done ? '#ecfdf5' : '#ffffff',
                                    color: chk.done ? '#047857' : '#334155',
                                    border: `1px solid ${chk.done ? '#a7f3d0' : '#cbd5e1'}`
                                  }}>
                                    {chk.done ? '✓ ' : '☐ '}{chk.text}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ReviewModal;
