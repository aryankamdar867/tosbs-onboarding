import { useState } from 'react';
import {
  X, Calendar, CheckCircle, AlertTriangle, History, CheckSquare
} from 'lucide-react';
import {
  DEFAULT_COMPLIANCE_CATEGORIES,
  REVIEWING_LEADS,
  getFinancialYearOptions,
  getAssessmentYearOptions,
  formatDisplayDate
} from '../utils/complianceHelpers';

/**
 * ComplianceCalendarModal
 * Creates/edits Compliance Calendar entries, tracks manual/imported statutory deadlines
 * with full audit history, and creates/links compliance tasks without duplication.
 */
export const ComplianceCalendarModal = ({
  isOpen,
  onClose,
  entry = null, // null for create, merged item for edit
  defaultDate = '',
  employees = [],
  categories = DEFAULT_COMPLIANCE_CATEGORIES,
  currentUser = null,
  onSaveComplianceEntry = async () => {}
}) => {
  const isEditMode = Boolean(entry && entry.id);
  const existingTask = entry?.linked_task || null;
  const hasLinkedTask = Boolean(existingTask);

  const [modalTab, setModalTab] = useState('details'); // 'details' | 'history'

  const firstCat = categories[0] || DEFAULT_COMPLIANCE_CATEGORIES[0];
  const initialCategory = entry?.category || firstCat.name;
  const initialCatObj = categories.find(c => c.name === initialCategory) || firstCat;
  const initialSubcategory = entry?.subcategory || initialCatObj.subcategories?.[0] || '';

  // Core Compliance Metadata
  const [clientName, setClientName] = useState(entry?.client_name || '');
  const [category, setCategory] = useState(initialCategory);
  const [subcategory, setSubcategory] = useState(initialSubcategory);
  const [complianceName, setComplianceName] = useState(entry?.compliance_name || '');
  const [financialYear, setFinancialYear] = useState(entry?.financial_year || 'FY 2025-26');
  const [assessmentYear, setAssessmentYear] = useState(entry?.assessment_year || 'AY 2026-27');

  // Statutory & Internal Deadlines (NEVER auto-guessed/hardcoded!)
  const origStatutoryDate = entry?.statutory_due_date || '';
  const origInternalDate = entry?.internal_target_date || '';

  const [statutoryDueDate, setStatutoryDueDate] = useState(origStatutoryDate || defaultDate || '');
  const [statutoryDateSource, setStatutoryDateSource] = useState(entry?.statutory_date_source || 'manual');
  const [statutorySourceRef, setStatutorySourceRef] = useState(entry?.statutory_source_ref || '');
  const [internalTargetDate, setInternalTargetDate] = useState(origInternalDate || defaultDate || '');

  // Deadline modification audit fields (shown when editing and dates change)
  const statutoryChanged = isEditMode && origStatutoryDate !== statutoryDueDate;
  const internalChanged = isEditMode && origInternalDate !== internalTargetDate;
  const anyDeadlineChanged = statutoryChanged || internalChanged;

  const [changeReason, setChangeReason] = useState('');
  const [changeRef, setChangeRef] = useState('');
  const [confirmSyncTaskDeadlines, setConfirmSyncTaskDeadlines] = useState(false);

  // Task Assignment Fields
  const [createLinkedTask, setCreateLinkedTask] = useState(!isEditMode); // default true on create; on edit, only if unlinked and checked
  const [assignedEmployeeId, setAssignedEmployeeId] = useState(
    entry?.assigned_employee_id || existingTask?.employee_id || (employees[0]?.id || '')
  );
  const [reviewingLead, setReviewingLead] = useState(
    entry?.reviewing_lead || existingTask?.assigned_by || currentUser?.name || 'Ruchi'
  );
  const [priority, setPriority] = useState(entry?.priority || existingTask?.priority || 'High');
  const [estimatedHours, setEstimatedHours] = useState(entry?.estimated_hours || existingTask?.estimated_hours || '6');
  const [description, setDescription] = useState(entry?.description || existingTask?.description || '');

  // Required Documents Checklist
  const [requiredDocs, setRequiredDocs] = useState(() =>
    Array.isArray(entry?.required_docs_checklist)
      ? entry.required_docs_checklist.map(d => ({ ...d }))
      : []
  );
  const [newDocInput, setNewDocInput] = useState('');

  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const currentCatObj = categories.find(c => c.name === category) || { subcategories: [] };
  const deadlineHistory = Array.isArray(entry?.deadline_history) ? entry.deadline_history : [];

  const handleCategoryChange = (newCat) => {
    setCategory(newCat);
    const found = categories.find(c => c.name === newCat);
    if (found && found.subcategories?.length) {
      setSubcategory(found.subcategories[0]);
    } else {
      setSubcategory('');
    }
  };

  const handleSuggestName = () => {
    const parts = [
      subcategory || category,
      clientName.trim() || null,
      financialYear || null
    ].filter(Boolean);
    setComplianceName(parts.join(' — '));
  };

  const handleAddRequiredDoc = () => {
    const clean = newDocInput.trim();
    if (!clean) return;
    setRequiredDocs(prev => [
      ...prev,
      { id: `cdoc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, name: clean, received: false }
    ]);
    setNewDocInput('');
  };

  const handleRemoveRequiredDoc = (docId) => {
    setRequiredDocs(prev => prev.filter(d => d.id !== docId));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!clientName.trim()) {
      setErrorMsg('Client name is required.');
      return;
    }
    if (!statutoryDueDate && !internalTargetDate) {
      setErrorMsg('Please enter a Statutory Due Date or an Internal Target Date.');
      return;
    }
    if (statutoryChanged && !changeReason.trim()) {
      setErrorMsg('Please enter the reason for modifying/extending the statutory due date (audit log requirement).');
      return;
    }

    const shouldCreateTaskNow = !hasLinkedTask && createLinkedTask;
    if (shouldCreateTaskNow && !assignedEmployeeId) {
      setErrorMsg('Please select an employee to assign the compliance task, or uncheck task creation.');
      return;
    }

    // Include any un-added text in the doc input box
    const finalDocs = [...requiredDocs];
    if (newDocInput.trim()) {
      finalDocs.push({
        id: `cdoc_${Date.now()}_pending`,
        name: newDocInput.trim(),
        received: false
      });
    }

    const finalTitle = complianceName.trim() || [subcategory || category, clientName.trim(), financialYear].filter(Boolean).join(' — ');
    const modifierName = currentUser?.name || currentUser?.full_name || 'Admin';
    const now = new Date().toISOString();

    // Build updated audit history
    const updatedHistory = [...deadlineHistory];
    if (!isEditMode) {
      updatedHistory.push({
        id: `dh_${Date.now()}`,
        changed_at: now,
        changed_by: modifierName,
        field: 'created',
        previous_date: null,
        new_date: statutoryDueDate || internalTargetDate,
        statutory_due_date: statutoryDueDate || null,
        internal_target_date: internalTargetDate || null,
        reason: 'Initial compliance calendar entry created',
        source_reference: statutorySourceRef.trim() || null,
        date_origin: statutoryDateSource
      });
    } else {
      if (statutoryChanged) {
        updatedHistory.push({
          id: `dh_${Date.now()}_stat`,
          changed_at: now,
          changed_by: modifierName,
          field: 'statutory_due_date',
          previous_date: origStatutoryDate || 'Not set',
          new_date: statutoryDueDate || 'Cleared',
          reason: changeReason.trim(),
          source_reference: (changeRef || statutorySourceRef).trim() || null,
          date_origin: statutoryDateSource
        });
      }
      if (internalChanged) {
        updatedHistory.push({
          id: `dh_${Date.now()}_int`,
          changed_at: now,
          changed_by: modifierName,
          field: 'internal_target_date',
          previous_date: origInternalDate || 'Not set',
          new_date: internalTargetDate || 'Cleared',
          reason: changeReason.trim() || 'Internal target date updated',
          source_reference: null,
          date_origin: 'manual'
        });
      }
    }

    setIsSaving(true);
    try {
      await onSaveComplianceEntry({
        mode: isEditMode ? 'edit' : 'create',
        existingEntry: entry,
        compliance_name: finalTitle,
        client_name: clientName.trim(),
        category,
        subcategory,
        financial_year: financialYear,
        assessment_year: assessmentYear,
        statutory_due_date: statutoryDueDate,
        statutory_date_source: statutoryDateSource,
        statutory_source_ref: statutorySourceRef.trim(),
        internal_target_date: internalTargetDate,
        reviewing_lead: reviewingLead,
        assigned_employee_id: assignedEmployeeId,
        priority,
        estimated_hours: estimatedHours,
        description: description.trim(),
        required_docs_checklist: finalDocs,
        deadline_history: updatedHistory,
        should_create_task: shouldCreateTaskNow,
        sync_task_deadlines: hasLinkedTask && anyDeadlineChanged ? confirmSyncTaskDeadlines : false,
        deadline_changed: anyDeadlineChanged,
        statutory_changed: statutoryChanged,
        change_reason: changeReason.trim(),
        modifier_name: modifierName
      });

      setSuccessMsg(
        isEditMode
          ? 'Compliance calendar entry updated!'
          : shouldCreateTaskNow
          ? 'Compliance deadline saved & task assigned to employee!'
          : 'Compliance calendar deadline created!'
      );
      setTimeout(() => onClose(), 700);
    } catch (err) {
      console.error('Error saving compliance entry:', err);
      setErrorMsg(err.message || 'Failed to save compliance calendar entry.');
    } finally {
      setIsSaving(false);
    }
  };

  const inputStyle = {
    width: '100%',
    padding: '0.6rem 0.85rem',
    backgroundColor: '#1e293b',
    color: '#f8fafc',
    border: '1px solid rgba(255,255,255,0.16)',
    borderRadius: '8px',
    fontSize: '0.86rem',
    outline: 'none'
  };

  const labelStyle = {
    display: 'block',
    fontSize: '0.76rem',
    fontWeight: 600,
    color: '#cbd5e1',
    marginBottom: '5px'
  };

  if (!isOpen) return null;

  return (
    <div style={{
      position: 'fixed',
      inset: 0,
      backgroundColor: 'rgba(0,0,0,0.78)',
      backdropFilter: 'blur(5px)',
      zIndex: 10040,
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
        backgroundColor: '#0f172a',
        color: '#f8fafc',
        borderRadius: '14px',
        border: '1px solid rgba(200,146,42,0.35)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        boxShadow: '0 24px 48px rgba(0,0,0,0.5)'
      }}>
        {/* Header */}
        <div style={{
          padding: '1.15rem 1.5rem',
          borderBottom: '1px solid rgba(255,255,255,0.1)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          backgroundColor: 'rgba(255,255,255,0.02)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div style={{
              width: '38px',
              height: '38px',
              borderRadius: '10px',
              backgroundColor: 'rgba(200,146,42,0.16)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#e0a832'
            }}>
              <Calendar size={20} />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: '#fff' }}>
                {isEditMode ? 'Edit Compliance Deadline & Entry' : 'New Compliance Calendar Entry'}
              </h2>
              <p style={{ margin: '2px 0 0', fontSize: '0.76rem', color: '#94a3b8' }}>
                Statutory dates are entered explicitly and tracked with full audit history
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.12)', color: '#cbd5e1', borderRadius: '8px', padding: '6px 10px', cursor: 'pointer' }}>
            <X size={18} />
          </button>
        </div>

        {/* Tabs when editing */}
        {isEditMode && (
          <div style={{ display: 'flex', gap: '0.5rem', padding: '0 1.5rem', borderBottom: '1px solid rgba(255,255,255,0.08)', backgroundColor: 'rgba(0,0,0,0.2)' }}>
            <button
              type="button"
              onClick={() => setModalTab('details')}
              style={{
                padding: '0.7rem 1rem',
                fontSize: '0.82rem',
                fontWeight: modalTab === 'details' ? 700 : 500,
                color: modalTab === 'details' ? '#e0a832' : '#94a3b8',
                background: 'none',
                border: 'none',
                borderBottom: modalTab === 'details' ? '2px solid #e0a832' : '2px solid transparent',
                cursor: 'pointer'
              }}
            >
              Deadline & Assignment Details
            </button>
            <button
              type="button"
              onClick={() => setModalTab('history')}
              style={{
                padding: '0.7rem 1rem',
                fontSize: '0.82rem',
                fontWeight: modalTab === 'history' ? 700 : 500,
                color: modalTab === 'history' ? '#e0a832' : '#94a3b8',
                background: 'none',
                border: 'none',
                borderBottom: modalTab === 'history' ? '2px solid #e0a832' : '2px solid transparent',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <History size={14} /> Deadline Audit History ({deadlineHistory.length})
            </button>
          </div>
        )}

        <div style={{ flex: 1, overflowY: 'auto', padding: '1.35rem 1.5rem' }}>
          {successMsg && (
            <div style={{ padding: '0.75rem 1rem', backgroundColor: 'rgba(16,185,129,0.15)', border: '1px solid rgba(16,185,129,0.35)', borderRadius: '8px', color: '#34d399', fontSize: '0.85rem', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <CheckCircle size={16} /> {successMsg}
            </div>
          )}
          {errorMsg && (
            <div style={{ padding: '0.75rem 1rem', backgroundColor: 'rgba(239,68,68,0.15)', border: '1px solid rgba(239,68,68,0.35)', borderRadius: '8px', color: '#f87171', fontSize: '0.85rem', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <AlertTriangle size={16} /> {errorMsg}
            </div>
          )}

          {modalTab === 'history' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {deadlineHistory.length === 0 ? (
                <p style={{ color: '#94a3b8', textAlign: 'center', padding: '2rem' }}>No deadline modifications recorded yet.</p>
              ) : (
                [...deadlineHistory].reverse().map((h, idx) => (
                  <div key={h.id || idx} style={{ padding: '0.9rem 1rem', backgroundColor: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '10px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px', flexWrap: 'wrap', gap: '6px' }}>
                      <span style={{ fontWeight: 700, fontSize: '0.84rem', color: h.field === 'statutory_due_date' ? '#fbbf24' : '#38bdf8' }}>
                        {h.field === 'created'
                          ? '✨ Calendar Entry Created'
                          : h.field === 'statutory_due_date'
                          ? '⚖️ Statutory Due Date Modified'
                          : '🎯 Internal Target Date Modified'}
                      </span>
                      <span style={{ fontSize: '0.74rem', color: '#94a3b8' }}>
                        {h.changed_at ? new Date(h.changed_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''}
                      </span>
                    </div>
                    {h.field !== 'created' ? (
                      <div style={{ fontSize: '0.82rem', color: '#e2e8f0', marginBottom: '4px' }}>
                        Previous: <strong style={{ color: '#f87171', textDecoration: 'line-through' }}>{formatDisplayDate(h.previous_date)}</strong>
                        {' → '}
                        Updated: <strong style={{ color: '#34d399' }}>{formatDisplayDate(h.new_date)}</strong>
                      </div>
                    ) : (
                      <div style={{ fontSize: '0.82rem', color: '#e2e8f0', marginBottom: '4px' }}>
                        Statutory: <strong>{formatDisplayDate(h.statutory_due_date)}</strong> • Internal: <strong>{formatDisplayDate(h.internal_target_date)}</strong>
                      </div>
                    )}
                    <div style={{ fontSize: '0.78rem', color: '#cbd5e1' }}>
                      <strong>Reason:</strong> {h.reason}
                    </div>
                    <div style={{ display: 'flex', gap: '1rem', marginTop: '4px', fontSize: '0.74rem', color: '#94a3b8', flexWrap: 'wrap' }}>
                      <span>By: <strong style={{ color: '#fff' }}>{h.changed_by}</strong></span>
                      <span>Origin: <strong>{h.date_origin === 'imported' ? 'Imported' : 'Manual Entry'}</strong></span>
                      {h.source_reference && <span>Ref: <strong style={{ color: '#fbbf24' }}>{h.source_reference}</strong></span>}
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : (
            <form onSubmit={handleSubmit}>
              {/* Section 1: Client & Compliance Classification */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.9rem', marginBottom: '0.9rem' }}>
                <div>
                  <label style={labelStyle}>Client Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Acme Infra Pvt. Ltd."
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Compliance Name / Task Title</label>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <input
                      type="text"
                      placeholder="e.g. GSTR-3B Nov — Acme Infra"
                      value={complianceName}
                      onChange={(e) => setComplianceName(e.target.value)}
                      style={{ ...inputStyle, flex: 1 }}
                    />
                    <button
                      type="button"
                      onClick={handleSuggestName}
                      title="Generate title from subcategory, client & FY"
                      style={{ padding: '0 10px', backgroundColor: 'rgba(200,146,42,0.18)', border: '1px solid rgba(200,146,42,0.4)', color: '#fbbf24', borderRadius: '8px', cursor: 'pointer', fontSize: '0.74rem', fontWeight: 700 }}
                    >
                      Auto
                    </button>
                  </div>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: '0.75rem', marginBottom: '1rem' }}>
                <div>
                  <label style={labelStyle}>Category *</label>
                  <select value={category} onChange={(e) => handleCategoryChange(e.target.value)} style={inputStyle}>
                    {categories.map(c => (
                      <option key={c.id || c.name} value={c.name}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={labelStyle}>Subcategory</label>
                  <select value={subcategory} onChange={(e) => setSubcategory(e.target.value)} style={inputStyle}>
                    <option value="">— Select —</option>
                    {(currentCatObj.subcategories || []).map(sub => (
                      <option key={sub} value={sub}>{sub}</option>
                    ))}
                    {subcategory && !(currentCatObj.subcategories || []).includes(subcategory) && (
                      <option value={subcategory}>{subcategory}</option>
                    )}
                  </select>
                </div>
                <div>
                  <label style={labelStyle}>Financial Year</label>
                  <select value={financialYear} onChange={(e) => setFinancialYear(e.target.value)} style={inputStyle}>
                    {getFinancialYearOptions().map(fy => (
                      <option key={fy} value={fy}>{fy}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={labelStyle}>Assessment Year</label>
                  <select value={assessmentYear} onChange={(e) => setAssessmentYear(e.target.value)} style={inputStyle}>
                    {getAssessmentYearOptions().map(ay => (
                      <option key={ay} value={ay}>{ay}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Section 2: Deadlines (Statutory vs Internal) */}
              <div style={{ padding: '1rem', backgroundColor: 'rgba(245, 158, 11, 0.06)', border: '1px solid rgba(245, 158, 11, 0.25)', borderRadius: '10px', marginBottom: '1rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '6px' }}>
                  <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#fbbf24' }}>
                    ⚖️ Statutory & Internal Deadline Dates (Explicitly Controlled)
                  </span>
                  <span style={{ fontSize: '0.72rem', color: '#cbd5e1' }}>
                    Statutory dates are never assumed automatically
                  </span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.75rem', marginBottom: '0.75rem' }}>
                  <div>
                    <label style={labelStyle}>Statutory Due Date</label>
                    <input
                      type="date"
                      value={statutoryDueDate}
                      onChange={(e) => setStatutoryDueDate(e.target.value)}
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label style={labelStyle}>Statutory Date Origin</label>
                    <select value={statutoryDateSource} onChange={(e) => setStatutoryDateSource(e.target.value)} style={inputStyle}>
                      <option value="manual">Manual Entry</option>
                      <option value="imported">Imported / Gazette</option>
                    </select>
                  </div>
                  <div>
                    <label style={labelStyle}>Internal Target Date *</label>
                    <input
                      type="date"
                      value={internalTargetDate}
                      onChange={(e) => setInternalTargetDate(e.target.value)}
                      style={inputStyle}
                    />
                  </div>
                </div>

                <div>
                  <label style={labelStyle}>Notification / Source Reference (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. CBIC Notification No. 25/2026 or CBDT Circular..."
                    value={statutorySourceRef}
                    onChange={(e) => setStatutorySourceRef(e.target.value)}
                    style={inputStyle}
                  />
                </div>

                {/* Deadline Change Confirmation & Reason when Editing */}
                {anyDeadlineChanged && (
                  <div style={{ marginTop: '0.85rem', padding: '0.85rem', backgroundColor: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.35)', borderRadius: '8px' }}>
                    <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#fca5a5', marginBottom: '6px' }}>
                      📝 Deadline Modification Detected — Audit Trail Required
                    </div>
                    {statutoryChanged && (
                      <div style={{ fontSize: '0.76rem', color: '#fde68a', marginBottom: '6px' }}>
                        Statutory Date: <strong>{origStatutoryDate || 'Not set'}</strong> → <strong>{statutoryDueDate || 'Cleared'}</strong>
                      </div>
                    )}
                    {internalChanged && (
                      <div style={{ fontSize: '0.76rem', color: '#bae6fd', marginBottom: '6px' }}>
                        Internal Target: <strong>{origInternalDate || 'Not set'}</strong> → <strong>{internalTargetDate || 'Cleared'}</strong>
                      </div>
                    )}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginTop: '6px' }}>
                      <div>
                        <label style={labelStyle}>Reason for Change / Extension {statutoryChanged ? '*' : ''}</label>
                        <input
                          type="text"
                          required={statutoryChanged}
                          placeholder="e.g. Due date extended by Govt Notification"
                          value={changeReason}
                          onChange={(e) => setChangeReason(e.target.value)}
                          style={inputStyle}
                        />
                      </div>
                      <div>
                        <label style={labelStyle}>Extension Notification Ref</label>
                        <input
                          type="text"
                          placeholder="e.g. Press Release / Circular No."
                          value={changeRef}
                          onChange={(e) => setChangeRef(e.target.value)}
                          style={inputStyle}
                        />
                      </div>
                    </div>

                    {hasLinkedTask && (
                      <label style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '0.75rem', padding: '0.6rem 0.75rem', backgroundColor: 'rgba(15, 23, 42, 0.7)', borderRadius: '6px', cursor: 'pointer', fontSize: '0.8rem', color: '#fef3c7' }}>
                        <input
                          type="checkbox"
                          checked={confirmSyncTaskDeadlines}
                          onChange={(e) => setConfirmSyncTaskDeadlines(e.target.checked)}
                        />
                        <span>
                          <strong>Explicit Confirmation:</strong> Also update the linked employee task deadlines ({existingTask.employee_name}) to match these edited calendar dates? (Unchecked preserves existing task dates)
                        </span>
                      </label>
                    )}
                  </div>
                )}
              </div>

              {/* Section 3: Task Assignment & Checklist */}
              <div style={{ padding: '1rem', backgroundColor: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '10px', marginBottom: '1rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '8px' }}>
                  <span style={{ fontSize: '0.85rem', fontWeight: 700, color: '#fff', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <CheckSquare size={16} color="#e0a832" /> Task Assignment & Employee Workflow
                  </span>
                  {hasLinkedTask ? (
                    <span style={{ padding: '3px 10px', borderRadius: '12px', fontSize: '0.74rem', fontWeight: 700, backgroundColor: 'rgba(16,185,129,0.18)', color: '#34d399', border: '1px solid rgba(16,185,129,0.35)' }}>
                      ✓ Linked to Task ({existingTask.employee_name} • {existingTask.status})
                    </span>
                  ) : (
                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', color: '#fbbf24', cursor: 'pointer', fontWeight: 600 }}>
                      <input
                        type="checkbox"
                        checked={createLinkedTask}
                        onChange={(e) => setCreateLinkedTask(e.target.checked)}
                      />
                      Create & Assign Employee Task in My Tasks
                    </label>
                  )}
                </div>

                {(hasLinkedTask || createLinkedTask) && (
                  <>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: '0.75rem', marginBottom: '0.75rem' }}>
                      <div>
                        <label style={labelStyle}>Assigned Employee *</label>
                        <select
                          value={assignedEmployeeId}
                          onChange={(e) => setAssignedEmployeeId(e.target.value)}
                          disabled={hasLinkedTask}
                          style={{ ...inputStyle, opacity: hasLinkedTask ? 0.7 : 1 }}
                        >
                          <option value="">— Select Employee —</option>
                          {employees.map(emp => (
                            <option key={emp.id} value={emp.id}>
                              {emp.full_name} ({emp.short_code || 'EMP'})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label style={labelStyle}>Reviewing Lead</label>
                        <select value={reviewingLead} onChange={(e) => setReviewingLead(e.target.value)} style={inputStyle}>
                          {REVIEWING_LEADS.map(lead => (
                            <option key={lead} value={lead}>{lead}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label style={labelStyle}>Priority</label>
                        <select value={priority} onChange={(e) => setPriority(e.target.value)} style={inputStyle}>
                          <option value="Urgent">🚨 Urgent</option>
                          <option value="High">⚡ High</option>
                          <option value="Medium">🔹 Medium</option>
                          <option value="Low">☕ Low</option>
                        </select>
                      </div>
                      <div>
                        <label style={labelStyle}>Est. Hours</label>
                        <input
                          type="number"
                          min={0}
                          value={estimatedHours}
                          onChange={(e) => setEstimatedHours(e.target.value)}
                          style={inputStyle}
                        />
                      </div>
                    </div>

                    <div style={{ marginBottom: '0.75rem' }}>
                      <label style={labelStyle}>Task Description & Compliance Scope</label>
                      <textarea
                        rows={2}
                        placeholder="Work scope, filing portal instructions, working paper notes..."
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        style={inputStyle}
                      />
                    </div>
                  </>
                )}

                {/* Required Documents Checklist */}
                <div>
                  <label style={labelStyle}>Required Client Documents Checklist (Optional)</label>
                  <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem' }}>
                    <input
                      type="text"
                      placeholder="e.g. Sales Register, Bank Statement, Form 26AS / AIS..."
                      value={newDocInput}
                      onChange={(e) => setNewDocInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddRequiredDoc();
                        }
                      }}
                      style={{ ...inputStyle, flex: 1 }}
                    />
                    <button
                      type="button"
                      onClick={handleAddRequiredDoc}
                      style={{ padding: '0 12px', backgroundColor: 'rgba(200,146,42,0.18)', border: '1px solid rgba(200,146,42,0.4)', color: '#fbbf24', borderRadius: '8px', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600 }}
                    >
                      + Add Doc
                    </button>
                  </div>
                  {requiredDocs.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                      {requiredDocs.map((doc) => (
                        <span key={doc.id} style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '4px 10px',
                          borderRadius: '6px',
                          fontSize: '0.76rem',
                          backgroundColor: doc.received ? 'rgba(16,185,129,0.16)' : 'rgba(255,255,255,0.06)',
                          color: doc.received ? '#34d399' : '#e2e8f0',
                          border: '1px solid rgba(255,255,255,0.12)'
                        }}>
                          {doc.received ? '✓ ' : '○ '}{doc.name}
                          <button
                            type="button"
                            onClick={() => handleRemoveRequiredDoc(doc.id)}
                            style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: 0 }}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Footer Actions */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', paddingTop: '0.75rem', borderTop: '1px solid rgba(255,255,255,0.1)' }}>
                <button type="button" onClick={onClose} style={{ background: 'transparent', border: '1px solid rgba(255,255,255,0.2)', color: '#e2e8f0', padding: '0.6rem 1.15rem', borderRadius: '8px', cursor: 'pointer', fontSize: '0.85rem' }}>
                  Cancel
                </button>
                <button type="submit" disabled={isSaving} className="btn btn-primary" style={{ padding: '0.6rem 1.35rem', fontSize: '0.85rem' }}>
                  {isSaving ? 'Saving...' : isEditMode ? 'Save Changes' : createLinkedTask ? 'Create Deadline & Assign Task' : 'Save Calendar Deadline'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export default ComplianceCalendarModal;
