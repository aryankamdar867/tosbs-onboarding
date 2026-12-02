import React, { useState } from 'react';
import { X, Clock, AlertTriangle, CheckCircle, Plus, Trash2, Send, FileText, Phone, Mail, MessageSquare, ExternalLink, Calendar, User, ShieldCheck } from 'lucide-react';

/**
 * ClientDelayModal
 * Handles reporting client document delays, logging follow-ups,
 * updating missing document checklists, and resolving delays to resume tasks.
 */
export const ClientDelayModal = ({
  isOpen,
  onClose,
  task,
  currentUser = null,
  isLead = false,
  onSaveDelay = () => {}
}) => {
  if (!isOpen || !task) return null;

  const currentDelay = task.client_delay?.current_delay || null;
  const isCurrentlyDelayed = task.status === 'waiting_client_docs' && !!currentDelay;

  // View state: 'report' (new delay), 'details' (view/manage active delay), 'history' (view past delays)
  const [activeTab, setActiveTab] = useState(isCurrentlyDelayed ? 'details' : 'report');

  // New Delay Form State
  const [description, setDescription] = useState('');
  const [missingDocs, setMissingDocs] = useState([
    { id: `doc_${Date.now()}_1`, name: '', received: false }
  ]);
  const [newDocInput, setNewDocInput] = useState('');
  const [firstFollowupDate, setFirstFollowupDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [firstFollowupMethod, setFirstFollowupMethod] = useState('Email');
  const [firstFollowupRemarks, setFirstFollowupRemarks] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');

  // Follow-up Addition State (for active delay)
  const [isAddingFollowup, setIsAddingFollowup] = useState(false);
  const [followupDate, setFollowupDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [followupMethod, setFollowupMethod] = useState('WhatsApp');
  const [followupRemarks, setFollowupRemarks] = useState('');

  // Status/Error state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Helper to add missing doc row in new delay form
  const handleAddMissingDoc = () => {
    if (!newDocInput.trim()) return;
    setMissingDocs(prev => [
      ...prev,
      { id: `doc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`, name: newDocInput.trim(), received: false }
    ]);
    setNewDocInput('');
  };

  const handleRemoveMissingDoc = (id) => {
    setMissingDocs(prev => prev.filter(d => d.id !== id));
  };

  const handleUpdateMissingDocName = (id, newName) => {
    setMissingDocs(prev => prev.map(d => d.id === id ? { ...d, name: newName } : d));
  };

  // Helper to calculate blocked duration in friendly format
  const getBlockedDurationString = (startTimeMs, endTimeMs = Date.now()) => {
    if (!startTimeMs) return '0 hours';
    const diffMs = Math.max(0, endTimeMs - startTimeMs);
    const totalHours = Math.floor(diffMs / (1000 * 60 * 60));
    const days = Math.floor(totalHours / 24);
    const hours = totalHours % 24;
    if (days > 0) {
      return `${days} day${days > 1 ? 's' : ''}${hours > 0 ? `, ${hours} hr${hours > 1 ? 's' : ''}` : ''}`;
    }
    return `${Math.max(1, totalHours)} hour${totalHours !== 1 ? 's' : ''}`;
  };

  // 1. Submit New Client Delay
  const handleReportDelay = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    // Filter valid missing docs
    const validDocs = missingDocs.filter(d => d.name && d.name.trim().length > 0);
    if (newDocInput.trim()) {
      validDocs.push({
        id: `doc_${Date.now()}_input`,
        name: newDocInput.trim(),
        received: false
      });
    }

    if (validDocs.length === 0) {
      setErrorMsg('Please list at least one required missing document.');
      return;
    }

    if (!firstFollowupRemarks.trim()) {
      setErrorMsg('Please provide remarks on your client follow-up.');
      return;
    }

    setIsSubmitting(true);
    try {
      const now = new Date().toISOString();
      const reporterName = currentUser?.name || currentUser?.full_name || 'Team Member';
      const reporterRole = isLead ? 'lead' : 'employee';

      const delayRecord = {
        id: `delay_${Date.now()}`,
        reported_at: now,
        reported_by: reporterName,
        reported_by_role: reporterRole,
        description: description.trim() || 'Waiting for client to provide required documents and information to proceed.',
        first_followup_date: firstFollowupDate,
        first_followup_method: firstFollowupMethod,
        first_followup_remarks: firstFollowupRemarks.trim(),
        attachment_url: attachmentUrl.trim(),
        missing_docs: validDocs,
        follow_ups: [
          {
            id: `fu_${Date.now()}`,
            date: firstFollowupDate,
            method: firstFollowupMethod,
            remarks: firstFollowupRemarks.trim(),
            logged_by: reporterName,
            logged_at: now
          }
        ]
      };

      const existingDelaysHistory = Array.isArray(task.client_delay?.history) ? task.client_delay.history : [];
      const updatedClientDelay = {
        is_delayed: true,
        current_delay: delayRecord,
        history: existingDelaysHistory,
        total_blocked_hours: task.client_delay?.total_blocked_hours || 0
      };

      const updatedTaskPayload = {
        ...task,
        status: 'waiting_client_docs',
        client_delay: updatedClientDelay,
        updated_at: now
      };

      await onSaveDelay(updatedTaskPayload, {
        type: 'delay_reported',
        delayRecord,
        reporterName
      });

      setSuccessMsg('Client document delay reported successfully. Task SLA paused.');
      setTimeout(() => {
        onClose();
      }, 700);
    } catch (err) {
      console.error('Error reporting delay:', err);
      setErrorMsg(err.message || 'Failed to report client delay.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // 2. Add a New Follow-up to Current Delay
  const handleAddFollowup = async (e) => {
    e.preventDefault();
    if (!followupRemarks.trim()) {
      setErrorMsg('Please enter follow-up remarks.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg('');
    try {
      const now = new Date().toISOString();
      const loggerName = currentUser?.name || currentUser?.full_name || 'Team Member';

      const newFollowup = {
        id: `fu_${Date.now()}`,
        date: followupDate,
        method: followupMethod,
        remarks: followupRemarks.trim(),
        logged_by: loggerName,
        logged_at: now
      };

      const updatedFollowups = [...(currentDelay.follow_ups || []), newFollowup];
      const updatedCurrentDelay = {
        ...currentDelay,
        follow_ups: updatedFollowups,
        updated_at: now
      };

      const updatedTaskPayload = {
        ...task,
        client_delay: {
          ...task.client_delay,
          current_delay: updatedCurrentDelay
        },
        updated_at: now
      };

      await onSaveDelay(updatedTaskPayload, {
        type: 'followup_added',
        newFollowup,
        loggerName
      });

      setSuccessMsg('Client follow-up logged successfully!');
      setIsAddingFollowup(false);
      setFollowupRemarks('');
      setTimeout(() => setSuccessMsg(''), 2500);
    } catch (err) {
      console.error('Error adding follow-up:', err);
      setErrorMsg(err.message || 'Failed to add follow-up.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // 3. Toggle Missing Document Checkmark
  const handleToggleDocReceived = async (docId, isReceived) => {
    if (!currentDelay) return;
    try {
      const now = new Date().toISOString();
      const updatedDocs = (currentDelay.missing_docs || []).map(d => {
        if (d.id === docId) {
          return {
            ...d,
            received: isReceived,
            received_at: isReceived ? now : null
          };
        }
        return d;
      });

      const updatedCurrentDelay = {
        ...currentDelay,
        missing_docs: updatedDocs,
        updated_at: now
      };

      const updatedTaskPayload = {
        ...task,
        client_delay: {
          ...task.client_delay,
          current_delay: updatedCurrentDelay
        },
        updated_at: now
      };

      await onSaveDelay(updatedTaskPayload, {
        type: 'doc_status_toggled',
        docId,
        isReceived
      });
    } catch (err) {
      console.error('Error updating document check:', err);
    }
  };

  // 4. Resolve Delay & Resume Task
  const handleResumeTask = async () => {
    if (!currentDelay) return;
    if (!window.confirm('Confirm that required documents have been received from client and resume this task?')) return;

    setIsSubmitting(true);
    setErrorMsg('');
    try {
      const now = new Date().toISOString();
      const resolverName = currentUser?.name || currentUser?.full_name || 'Team Member';
      const startMs = new Date(currentDelay.reported_at).getTime();
      const endMs = new Date(now).getTime();
      const durationMs = Math.max(0, endMs - startMs);
      const durationHours = Math.round((durationMs / (1000 * 60 * 60)) * 10) / 10;
      const durationStr = getBlockedDurationString(startMs, endMs);

      // Archive this delay into history
      const resolvedDelayRecord = {
        ...currentDelay,
        resolved_at: now,
        resolved_by: resolverName,
        blocked_duration_ms: durationMs,
        blocked_duration_hours: durationHours,
        blocked_duration_str: durationStr,
        // Ensure all missing docs marked as received on full resolve
        missing_docs: (currentDelay.missing_docs || []).map(d => ({
          ...d,
          received: true,
          received_at: d.received_at || now
        }))
      };

      const pastHistory = Array.isArray(task.client_delay?.history) ? task.client_delay.history : [];
      const updatedHistory = [...pastHistory, resolvedDelayRecord];
      const previousBlockedHours = Number(task.client_delay?.total_blocked_hours || 0);
      const newTotalBlockedHours = Math.round((previousBlockedHours + durationHours) * 10) / 10;

      const updatedTaskPayload = {
        ...task,
        status: 'in_progress', // Return back to in-progress
        client_delay: {
          is_delayed: false,
          current_delay: null,
          history: updatedHistory,
          total_blocked_hours: newTotalBlockedHours,
          last_resumed_at: now
        },
        updated_at: now
      };

      await onSaveDelay(updatedTaskPayload, {
        type: 'delay_resolved',
        resolvedDelayRecord,
        resolverName
      });

      setSuccessMsg(`Task resumed! Client delay period (${durationStr}) archived.`);
      setTimeout(() => {
        onClose();
      }, 800);
    } catch (err) {
      console.error('Error resuming task:', err);
      setErrorMsg(err.message || 'Failed to resume task.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const getMethodIcon = (method) => {
    switch ((method || '').toLowerCase()) {
      case 'email': return <Mail size={14} color="#3b82f6" />;
      case 'whatsapp': return <MessageSquare size={14} color="#10b981" />;
      case 'phone': return <Phone size={14} color="#f59e0b" />;
      default: return <FileText size={14} color="#94a3b8" />;
    }
  };

  const totalHistoryCount = (task.client_delay?.history || []).length;

  return (
    <div style={{
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: 'rgba(0,0,0,0.78)',
      backdropFilter: 'blur(5px)',
      zIndex: 10001,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '1rem',
      overflowY: 'auto'
    }}>
      <div className="glass-card" style={{
        width: '100%',
        maxWidth: '680px',
        maxHeight: '92vh',
        display: 'flex',
        flexDirection: 'column',
        animation: 'slideUp 0.25s ease',
        border: '1px solid rgba(245, 158, 11, 0.35)',
        backgroundColor: '#0a1220',
        overflow: 'hidden'
      }}>
        {/* Header */}
        <div style={{
          padding: '1.25rem 1.5rem',
          borderBottom: '1px solid rgba(245, 158, 11, 0.2)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          backgroundColor: 'rgba(245, 158, 11, 0.05)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div style={{
              width: '40px',
              height: '40px',
              borderRadius: '10px',
              backgroundColor: 'rgba(245, 158, 11, 0.15)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#f59e0b',
              border: '1px solid rgba(245, 158, 11, 0.3)'
            }}>
              <Clock size={22} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <h2 style={{ fontSize: '1.15rem', margin: 0, fontWeight: 700, color: '#fff' }}>
                  {isCurrentlyDelayed ? 'Client Document Delay Management' : 'Report Client Document Delay'}
                </h2>
                {isCurrentlyDelayed && (
                  <span style={{
                    padding: '2px 8px',
                    borderRadius: '6px',
                    fontSize: '0.7rem',
                    fontWeight: 700,
                    backgroundColor: 'rgba(245, 158, 11, 0.2)',
                    color: '#f59e0b',
                    border: '1px solid rgba(245, 158, 11, 0.4)'
                  }}>
                    SLA Paused
                  </span>
                )}
              </div>
              <p style={{ margin: '2px 0 0 0', fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
                Task: <strong style={{ color: '#fff' }}>{task.title}</strong>
              </p>
            </div>
          </div>
          <button onClick={onClose} className="btn btn-secondary" style={{ padding: '6px 10px', borderRadius: '8px' }}>
            <X size={18} />
          </button>
        </div>

        {/* Tab Navigation if task is delayed or has history */}
        {(isCurrentlyDelayed || totalHistoryCount > 0) && (
          <div style={{
            display: 'flex',
            borderBottom: '1px solid rgba(255,255,255,0.08)',
            backgroundColor: 'rgba(0,0,0,0.2)',
            padding: '0 1rem'
          }}>
            {isCurrentlyDelayed && (
              <button
                onClick={() => setActiveTab('details')}
                style={{
                  padding: '0.75rem 1rem',
                  fontSize: '0.82rem',
                  fontWeight: activeTab === 'details' ? 700 : 500,
                  color: activeTab === 'details' ? '#f59e0b' : '#94a3b8',
                  background: 'none',
                  border: 'none',
                  borderBottom: activeTab === 'details' ? '2px solid #f59e0b' : '2px solid transparent',
                  cursor: 'pointer'
                }}
              >
                Active Delay & Follow-ups
              </button>
            )}

            {!isCurrentlyDelayed && (
              <button
                onClick={() => setActiveTab('report')}
                style={{
                  padding: '0.75rem 1rem',
                  fontSize: '0.82rem',
                  fontWeight: activeTab === 'report' ? 700 : 500,
                  color: activeTab === 'report' ? '#f59e0b' : '#94a3b8',
                  background: 'none',
                  border: 'none',
                  borderBottom: activeTab === 'report' ? '2px solid #f59e0b' : '2px solid transparent',
                  cursor: 'pointer'
                }}
              >
                Report New Delay
              </button>
            )}

            {totalHistoryCount > 0 && (
              <button
                onClick={() => setActiveTab('history')}
                style={{
                  padding: '0.75rem 1rem',
                  fontSize: '0.82rem',
                  fontWeight: activeTab === 'history' ? 700 : 500,
                  color: activeTab === 'history' ? '#f59e0b' : '#94a3b8',
                  background: 'none',
                  border: 'none',
                  borderBottom: activeTab === 'history' ? '2px solid #f59e0b' : '2px solid transparent',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px'
                }}
              >
                <span>Delay History</span>
                <span style={{
                  padding: '1px 6px',
                  borderRadius: '10px',
                  fontSize: '0.7rem',
                  backgroundColor: 'rgba(255,255,255,0.08)',
                  color: '#fff'
                }}>
                  {totalHistoryCount}
                </span>
              </button>
            )}
          </div>
        )}

        {/* Modal Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '1.5rem' }}>
          {successMsg && (
            <div style={{
              padding: '0.85rem 1.25rem',
              backgroundColor: 'rgba(16,185,129,0.15)',
              border: '1px solid rgba(16,185,129,0.3)',
              borderRadius: '8px',
              color: '#10b981',
              fontSize: '0.88rem',
              marginBottom: '1.25rem',
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem'
            }}>
              <CheckCircle size={18} />
              <span>{successMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div style={{
              padding: '0.85rem 1.25rem',
              backgroundColor: 'rgba(239,68,68,0.15)',
              border: '1px solid rgba(239,68,68,0.3)',
              borderRadius: '8px',
              color: '#ef4444',
              fontSize: '0.88rem',
              marginBottom: '1.25rem',
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem'
            }}>
              <AlertTriangle size={18} />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* TAB 1: REPORT NEW DELAY */}
          {activeTab === 'report' && (
            <form onSubmit={handleReportDelay}>
              <div style={{
                padding: '0.85rem 1rem',
                backgroundColor: 'rgba(245, 158, 11, 0.08)',
                border: '1px solid rgba(245, 158, 11, 0.25)',
                borderRadius: '8px',
                fontSize: '0.82rem',
                color: '#fde68a',
                lineHeight: 1.5,
                marginBottom: '1.25rem'
              }}>
                <strong>Why Report Client Delay?</strong> Verified client delays pause your internal deadline timer so you are not penalized for client document delays on your performance scorecard.
              </div>

              {/* Missing Documents Checklist Creator */}
              <div className="form-group" style={{ marginBottom: '1.25rem' }}>
                <label className="form-label" style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Missing Documents Required From Client *</span>
                  <span style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>List all blocked files/data</span>
                </label>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginBottom: '0.75rem' }}>
                  {missingDocs.map((doc, idx) => (
                    <div key={doc.id} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                      <span style={{ fontSize: '0.78rem', color: '#f59e0b', fontWeight: 700, width: '20px' }}>
                        {idx + 1}.
                      </span>
                      <input
                        type="text"
                        className="form-input"
                        placeholder="e.g. HDFC Bank Statement for Oct-Nov, GSTR-2B OTP, Invoices..."
                        value={doc.name}
                        onChange={(e) => handleUpdateMissingDocName(doc.id, e.target.value)}
                        style={{ flex: 1 }}
                      />
                      {missingDocs.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveMissingDoc(doc.id)}
                          className="btn btn-secondary"
                          style={{ padding: '6px 8px', color: '#ef4444' }}
                          title="Remove row"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="Add another required document..."
                    value={newDocInput}
                    onChange={(e) => setNewDocInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddMissingDoc();
                      }
                    }}
                    style={{ flex: 1 }}
                  />
                  <button
                    type="button"
                    onClick={handleAddMissingDoc}
                    className="btn btn-secondary"
                    style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.8rem', whiteSpace: 'nowrap' }}
                  >
                    <Plus size={14} /> Add Row
                  </button>
                </div>
              </div>

              {/* Delay Description */}
              <div className="form-group" style={{ marginBottom: '1.25rem' }}>
                <label className="form-label">
                  Description of What Is Required & Impact
                </label>
                <textarea
                  rows={2}
                  className="form-input"
                  placeholder="Explain why the task cannot proceed without these documents (e.g. Reconciliation cannot be completed until bank statement received)..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>

              {/* Row: Follow-up Date & Method */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1.25rem' }}>
                <div className="form-group">
                  <label className="form-label">Date of First Client Follow-up *</label>
                  <input
                    type="date"
                    className="form-input"
                    value={firstFollowupDate}
                    onChange={(e) => setFirstFollowupDate(e.target.value)}
                    required
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Follow-up Method *</label>
                  <select
                    className="form-input"
                    value={firstFollowupMethod}
                    onChange={(e) => setFirstFollowupMethod(e.target.value)}
                    required
                  >
                    <option value="Email">📧 Email</option>
                    <option value="WhatsApp">💬 WhatsApp</option>
                    <option value="Phone">📞 Phone Call</option>
                    <option value="In-Person">🤝 In-Person Meeting</option>
                    <option value="Other">🌐 Other Channel</option>
                  </select>
                </div>
              </div>

              {/* Follow-up Remarks */}
              <div className="form-group" style={{ marginBottom: '1.25rem' }}>
                <label className="form-label">Client Follow-up Remarks *</label>
                <textarea
                  rows={2}
                  className="form-input"
                  required
                  placeholder="Who did you contact at the client side and what was their response? (e.g. Sent reminder email to accounts head; client stated accountant on leave until Friday)..."
                  value={firstFollowupRemarks}
                  onChange={(e) => setFirstFollowupRemarks(e.target.value)}
                />
              </div>

              {/* Supporting Attachment Link */}
              <div className="form-group" style={{ marginBottom: '1.5rem' }}>
                <label className="form-label">Optional Supporting Attachment URL</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="e.g. Link to follow-up email screenshot, Drive folder, WhatsApp screenshot"
                  value={attachmentUrl}
                  onChange={(e) => setAttachmentUrl(e.target.value)}
                />
              </div>

              {/* Actions */}
              <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end', paddingTop: '1rem', borderTop: '1px solid var(--border-color)' }}>
                <button type="button" onClick={onClose} className="btn btn-secondary">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="btn btn-primary"
                  style={{
                    backgroundColor: '#d97706',
                    borderColor: '#b45309',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  <Clock size={16} /> {isSubmitting ? 'Reporting Delay...' : 'Confirm & Pause Task SLA'}
                </button>
              </div>
            </form>
          )}

          {/* TAB 2: ACTIVE DELAY DETAILS & FOLLOW-UP MANAGEMENT */}
          {activeTab === 'details' && currentDelay && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              {/* Duration Banner */}
              <div style={{
                padding: '1rem 1.25rem',
                backgroundColor: 'rgba(245, 158, 11, 0.1)',
                border: '1.5px solid rgba(245, 158, 11, 0.35)',
                borderRadius: '10px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '0.75rem'
              }}>
                <div>
                  <div style={{ fontSize: '0.72rem', color: '#f59e0b', textTransform: 'uppercase', fontWeight: 800, letterSpacing: '0.5px' }}>
                    Active Client Bottleneck
                  </div>
                  <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#fff', marginTop: '2px' }}>
                    Blocked for {getBlockedDurationString(new Date(currentDelay.reported_at).getTime())}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                    Reported on {new Date(currentDelay.reported_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })} by <strong>{currentDelay.reported_by}</strong>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleResumeTask}
                  disabled={isSubmitting}
                  className="btn btn-primary"
                  style={{
                    backgroundColor: '#10b981',
                    borderColor: '#059669',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    fontSize: '0.85rem',
                    padding: '0.6rem 1.2rem',
                    fontWeight: 700
                  }}
                >
                  <CheckCircle size={16} /> {isSubmitting ? 'Resuming...' : '✓ Mark Docs Received & Resume Task'}
                </button>
              </div>

              {/* Delay Description */}
              {currentDelay.description && (
                <div style={{ padding: '0.85rem 1rem', backgroundColor: 'rgba(255,255,255,0.02)', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.06)' }}>
                  <span style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>
                    Delay Explanation
                  </span>
                  <p style={{ margin: '4px 0 0', fontSize: '0.85rem', color: '#e2e8f0', lineHeight: 1.5 }}>
                    {currentDelay.description}
                  </p>
                </div>
              )}

              {/* Missing Documents Checklist */}
              <div style={{ padding: '1rem', backgroundColor: 'rgba(255,255,255,0.02)', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.06)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#fff', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                    Missing Documents Checklist
                  </span>
                  <span style={{ fontSize: '0.72rem', color: 'var(--color-text-secondary)' }}>
                    Check off documents as client shares them
                  </span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  {(currentDelay.missing_docs || []).map((doc, idx) => (
                    <label
                      key={doc.id || idx}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.75rem',
                        padding: '8px 12px',
                        borderRadius: '6px',
                        backgroundColor: doc.received ? 'rgba(16, 185, 129, 0.08)' : 'rgba(245, 158, 11, 0.05)',
                        border: doc.received ? '1px solid rgba(16, 185, 129, 0.25)' : '1px solid rgba(245, 158, 11, 0.2)',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={!!doc.received}
                        onChange={(e) => handleToggleDocReceived(doc.id, e.target.checked)}
                        style={{ width: '16px', height: '16px', accentColor: '#10b981', cursor: 'pointer' }}
                      />
                      <span style={{
                        flex: 1,
                        fontSize: '0.85rem',
                        color: doc.received ? '#10b981' : '#f8fafc',
                        textDecoration: doc.received ? 'line-through' : 'none'
                      }}>
                        {doc.name}
                      </span>
                      {doc.received && (
                        <span style={{ fontSize: '0.7rem', color: '#10b981', fontWeight: 600 }}>
                          ✓ Received
                        </span>
                      )}
                    </label>
                  ))}
                </div>
              </div>

              {/* Follow-up Timeline & Add Follow-up Form */}
              <div style={{ padding: '1rem', backgroundColor: 'rgba(255,255,255,0.02)', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.06)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#fff', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                      Client Follow-Up History
                    </span>
                    <span style={{
                      padding: '1px 6px',
                      borderRadius: '8px',
                      fontSize: '0.7rem',
                      backgroundColor: 'rgba(255,255,255,0.08)',
                      color: '#fff'
                    }}>
                      {(currentDelay.follow_ups || []).length}
                    </span>
                  </div>

                  {!isAddingFollowup && (
                    <button
                      type="button"
                      onClick={() => setIsAddingFollowup(true)}
                      className="btn btn-secondary"
                      style={{ padding: '4px 10px', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '4px' }}
                    >
                      <Plus size={13} /> Add Follow-up Entry
                    </button>
                  )}
                </div>

                {/* Form to log follow-up */}
                {isAddingFollowup && (
                  <form onSubmit={handleAddFollowup} style={{
                    padding: '1rem',
                    backgroundColor: 'rgba(0,0,0,0.3)',
                    borderRadius: '8px',
                    border: '1px solid rgba(245, 158, 11, 0.3)',
                    marginBottom: '1rem'
                  }}>
                    <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#f59e0b', marginBottom: '0.75rem' }}>
                      Log New Client Follow-up
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '0.75rem' }}>
                      <div className="form-group" style={{ marginBottom: 0 }}>
                        <label className="form-label" style={{ fontSize: '0.72rem' }}>Date</label>
                        <input
                          type="date"
                          className="form-input"
                          value={followupDate}
                          onChange={(e) => setFollowupDate(e.target.value)}
                          required
                          style={{ padding: '6px 10px', fontSize: '0.8rem' }}
                        />
                      </div>
                      <div className="form-group" style={{ marginBottom: 0 }}>
                        <label className="form-label" style={{ fontSize: '0.72rem' }}>Method</label>
                        <select
                          className="form-input"
                          value={followupMethod}
                          onChange={(e) => setFollowupMethod(e.target.value)}
                          style={{ padding: '6px 10px', fontSize: '0.8rem' }}
                        >
                          <option value="WhatsApp">💬 WhatsApp</option>
                          <option value="Phone">📞 Phone Call</option>
                          <option value="Email">📧 Email</option>
                          <option value="In-Person">🤝 In-Person</option>
                          <option value="Other">🌐 Other</option>
                        </select>
                      </div>
                    </div>

                    <div className="form-group" style={{ marginBottom: '0.75rem' }}>
                      <label className="form-label" style={{ fontSize: '0.72rem' }}>Remarks & Client Feedback *</label>
                      <textarea
                        rows={2}
                        className="form-input"
                        placeholder="What did the client say? When did they promise the files?"
                        value={followupRemarks}
                        onChange={(e) => setFollowupRemarks(e.target.value)}
                        required
                        style={{ fontSize: '0.8rem' }}
                      />
                    </div>

                    <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        onClick={() => setIsAddingFollowup(false)}
                        className="btn btn-secondary"
                        style={{ padding: '5px 12px', fontSize: '0.75rem' }}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={isSubmitting}
                        className="btn btn-primary"
                        style={{ padding: '5px 12px', fontSize: '0.75rem' }}
                      >
                        {isSubmitting ? 'Saving...' : 'Save Follow-up'}
                      </button>
                    </div>
                  </form>
                )}

                {/* Follow-up Chronological List */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                  {(currentDelay.follow_ups || []).slice().reverse().map((fu, i) => (
                    <div key={fu.id || i} style={{
                      padding: '8px 12px',
                      backgroundColor: 'rgba(255,255,255,0.03)',
                      borderRadius: '6px',
                      borderLeft: '3px solid #f59e0b',
                      fontSize: '0.8rem'
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
                        <span style={{ display: 'flex', alignItems: 'center', gap: '5px', fontWeight: 600, color: '#f8fafc' }}>
                          {getMethodIcon(fu.method)}
                          <span>{fu.method}</span>
                          <span style={{ color: 'var(--color-text-muted)' }}>•</span>
                          <span style={{ color: 'var(--color-text-secondary)', fontSize: '0.75rem' }}>{fu.date}</span>
                        </span>
                        <span style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)' }}>
                          Logged by {fu.logged_by || 'Team Member'}
                        </span>
                      </div>
                      <p style={{ margin: '2px 0 0', color: '#cbd5e1', lineHeight: 1.4 }}>
                        {fu.remarks}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Attachment link if available */}
              {currentDelay.attachment_url && (
                <div style={{ fontSize: '0.78rem' }}>
                  <a
                    href={currentDelay.attachment_url.startsWith('http') ? currentDelay.attachment_url : `https://${currentDelay.attachment_url}`}
                    target="_blank"
                    rel="noreferrer"
                    style={{ color: 'var(--color-orange)', display: 'inline-flex', alignItems: 'center', gap: '4px', textDecoration: 'underline' }}
                  >
                    <ExternalLink size={13} /> View Attached Supporting Documentation ↗
                  </a>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: DELAY HISTORY (PAST RESOLVED DELAYS) */}
          {activeTab === 'history' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)', marginBottom: '0.25rem' }}>
                Complete immutable record of all client delay periods logged for this task:
              </div>

              {(task.client_delay?.history || []).slice().reverse().map((hist, idx) => (
                <div key={hist.id || idx} style={{
                  padding: '1.1rem',
                  backgroundColor: 'rgba(255,255,255,0.02)',
                  borderRadius: '8px',
                  border: '1px solid rgba(255,255,255,0.08)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.65rem'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <div>
                      <span style={{
                        padding: '2px 8px',
                        borderRadius: '6px',
                        fontSize: '0.7rem',
                        fontWeight: 700,
                        backgroundColor: 'rgba(16, 185, 129, 0.15)',
                        color: '#10b981'
                      }}>
                        ✓ Resolved Period #{((task.client_delay?.history || []).length - idx)}
                      </span>
                      <div style={{ fontSize: '0.95rem', fontWeight: 700, color: '#fff', marginTop: '4px' }}>
                        Duration Blocked: {hist.blocked_duration_str || `${hist.blocked_duration_hours || 0} hrs`}
                      </div>
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)', textAlign: 'right' }}>
                      <div>Reported: {new Date(hist.reported_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })} ({hist.reported_by})</div>
                      <div>Resolved: {new Date(hist.resolved_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })} ({hist.resolved_by})</div>
                    </div>
                  </div>

                  {hist.description && (
                    <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--color-text-secondary)', lineHeight: 1.45 }}>
                      "{hist.description}"
                    </p>
                  )}

                  {/* Missing docs snapshot */}
                  {Array.isArray(hist.missing_docs) && hist.missing_docs.length > 0 && (
                    <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
                      <strong>Required Documents: </strong>
                      {hist.missing_docs.map(d => d.name).join(', ')}
                    </div>
                  )}

                  {/* Follow-up log count */}
                  {Array.isArray(hist.follow_ups) && hist.follow_ups.length > 0 && (
                    <div style={{
                      padding: '6px 10px',
                      backgroundColor: 'rgba(0,0,0,0.2)',
                      borderRadius: '6px',
                      fontSize: '0.75rem',
                      color: 'var(--color-text-secondary)'
                    }}>
                      Logged {hist.follow_ups.length} client follow-up reminder(s). Final update: "{hist.follow_ups[hist.follow_ups.length - 1].remarks}"
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ClientDelayModal;
