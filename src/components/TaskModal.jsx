import React, { useState } from 'react';
import { X, CheckCircle, AlertCircle, Plus, Send, Clock, User, Calendar, Tag, FileText, CheckSquare } from 'lucide-react';
import supabase from '../lib/supabaseClient';
import {
  AUTHORIZED_REVIEWER_NAMES,
  canEmployeeSubmitTask,
  normalizeTaskReview,
  buildEmployeeSubmissionPayload
} from '../utils/reviewHelpers';
import {
  NOTIFICATION_EVENTS,
  dispatchNotification
} from '../utils/notificationHelpers';
import WorkloadAssignmentBanner from './WorkloadAssignmentBanner';
import { isEmployeeEligibleForAttendanceSheet } from '../utils/accountStatus';
import { resolveEmployeeCode } from '../utils/letterHelpers';

export const TaskModal = ({
  isOpen,
  onClose,
  mode = 'create', // 'create' | 'edit' | 'submit'
  task = null,
  employees = [],
  performanceTasks = [],
  existingNotifications = [],
  currentUser = null,
  onTaskSaved = () => {}
}) => {
  if (!isOpen) return null;

  const isSubmitMode = mode === 'submit';
  const isEditMode = mode === 'edit';

  const assignableEmployees = (employees || []).filter(
    (emp) => isEmployeeEligibleForAttendanceSheet(emp) || emp?.id === task?.employee_id
  );

  // Form State for Create (single OR multi-assignee) / Edit (single assignee)
  const [selectedEmpId, setSelectedEmpId] = useState(
    task?.employee_id || (assignableEmployees[0]?.id || '')
  );
  const [selectedEmpIds, setSelectedEmpIds] = useState(() => {
    if (task?.employee_id) return [task.employee_id];
    return assignableEmployees[0]?.id ? [assignableEmployees[0].id] : [];
  });
  const [assigneeSearch, setAssigneeSearch] = useState('');
  const [title, setTitle] = useState(task?.title || '');
  const [category, setCategory] = useState(task?.category || 'Operations');
  const [priority, setPriority] = useState(task?.priority || 'High');
  const [dueDate, setDueDate] = useState(() => {
    if (task?.due_date) return task.due_date.split('T')[0];
    const d = new Date();
    d.setDate(d.getDate() + 3);
    return d.toISOString().split('T')[0];
  });
  const [description, setDescription] = useState(task?.description || '');
  const [estimatedHours, setEstimatedHours] = useState(task?.estimated_hours || '8');
  const [assignedBy, setAssignedBy] = useState(task?.assigned_by || currentUser?.name || 'Task Lead');
  const [reviewerName, setReviewerName] = useState(
    task?.review?.current_reviewer || task?.compliance?.reviewing_lead || task?.assigned_by || currentUser?.name || 'Task Lead'
  );

  // Form State for Employee Submission / Resubmission
  const normReview = normalizeTaskReview(task);
  const isReworkResubmit = task?.status === 'rework_required';
  const [submissionNotes, setSubmissionNotes] = useState(task?.submission_notes || '');
  const [deliverableUrl, setDeliverableUrl] = useState(task?.deliverable_url || '');
  const [reworkChecklist, setReworkChecklist] = useState(() =>
    Array.isArray(task?.review?.active_rework?.correction_checklist)
      ? task.review.active_rework.correction_checklist.map(c => ({ ...c }))
      : []
  );

  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Handle Create (one or multiple employees) or Edit Task
  const handleSaveTask = async (e) => {
    e.preventDefault();
    if (!title.trim()) {
      setErrorMsg('Please enter a task title.');
      return;
    }

    const targetIds = isEditMode
      ? (selectedEmpId ? [selectedEmpId] : [])
      : Array.from(new Set(selectedEmpIds.filter(Boolean)));

    if (targetIds.length === 0) {
      setErrorMsg('Please select at least one employee to assign this task.');
      return;
    }

    setIsLoading(true);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      const now = new Date().toISOString();
      const baseTs = Date.now();
      const savedPayloads = [];

      for (let i = 0; i < targetIds.length; i += 1) {
        const empId = targetIds[i];
        const selectedEmp = employees.find(emp => emp.id === empId);
        const empCode = resolveEmployeeCode(selectedEmp) || selectedEmp?.short_code || task?.employee_code || 'TOSBS';
        const taskId = isEditMode && task?.id
          ? task.id
          : targetIds.length === 1
          ? `task_${baseTs}`
          : `task_${baseTs}_${i + 1}_${Math.random().toString(36).slice(2, 5)}`;

        const preservedCompliance = task?.compliance
          ? {
              ...task.compliance,
              internal_target_date: dueDate || task.compliance.internal_target_date,
              reviewing_lead: reviewerName.trim() || task.compliance.reviewing_lead
            }
          : null;

        const preservedReview = task?.review
          ? {
              ...task.review,
              current_reviewer: reviewerName.trim() || task.review.current_reviewer
            }
          : {
              current_reviewer: reviewerName.trim() || assignedBy.trim() || currentUser?.name || 'Task Lead',
              review_status: 'not_submitted',
              submission_count: 0,
              revision_count: 0,
              first_time_approved: null,
              approved_at: null,
              approved_by: null,
              review_started_at: null,
              active_rework: null,
              history: [],
              sla_reminder_log: { sent_keys: [] }
            };

        const taskPayload = {
          id: taskId,
          employee_id: empId,
          employee_name: selectedEmp?.full_name || task?.employee_name || 'Employee',
          employee_code: empCode,
          employee_position: selectedEmp?.position || task?.employee_position || 'Associate',
          title: title.trim(),
          category: category,
          priority: priority,
          due_date: dueDate,
          description: description.trim(),
          estimated_hours: estimatedHours,
          assigned_by: assignedBy.trim() || currentUser?.name || 'Task Lead',
          assigned_at: task?.assigned_at || now,
          status: task?.status || 'assigned',
          submission_notes: task?.submission_notes || '',
          deliverable_url: task?.deliverable_url || '',
          submitted_at: task?.submitted_at || null,
          completed_at: task?.completed_at || null,
          scorecard: task?.scorecard || null,
          client_delay: task?.client_delay || null,
          review: preservedReview,
          ...(task?.is_compliance || preservedCompliance ? { is_compliance: true, compliance: preservedCompliance } : {}),
          updated_at: now
        };

        const fileName = `TOSBS_Task_${taskId}.json`;

        if (isEditMode && task?.doc_id) {
          const { error: updErr } = await supabase
            .from('employee_documents')
            .update({
              employee_id: empId,
              file_name: fileName,
              file_url: JSON.stringify(taskPayload),
              uploaded_at: now
            })
            .eq('id', task.doc_id);
          if (updErr) throw updErr;
        } else {
          const { data: insData, error: insErr } = await supabase
            .from('employee_documents')
            .insert([{
              employee_id: empId,
              document_type: 'performance_task',
              file_name: fileName,
              file_url: JSON.stringify(taskPayload),
              uploaded_at: now
            }])
            .select();
          if (insErr) throw insErr;
          if (insData && insData[0]) {
            taskPayload.doc_id = insData[0].id;
          }
        }

        // Phase 5: Notify employee on new task assignment or reassignment (deduplicated)
        if (!isEditMode && empId) {
          await dispatchNotification(
            supabase,
            {
              employee_id: empId,
              title: `📌 New Task Assigned — ${taskPayload.title}`,
              message: `You have been assigned "${taskPayload.title}" (${taskPayload.category}) by ${taskPayload.assigned_by}. Internal due date: ${taskPayload.due_date}.`,
              category: taskPayload.is_compliance ? 'compliance' : 'tasks',
              event_type: NOTIFICATION_EVENTS.TASK_ASSIGNED,
              dedupe_key: `assign_${taskId}_${empId}`,
              target_type: taskPayload.is_compliance ? 'compliance' : 'task',
              target_id: taskId,
              target_lead: taskPayload.review?.current_reviewer || taskPayload.assigned_by,
              recipient_scope: 'employee',
              created_at: now
            },
            { existingNotifications }
          );
        } else if (isEditMode && task?.employee_id && task.employee_id !== empId) {
          await dispatchNotification(
            supabase,
            {
              employee_id: empId,
              title: `🔄 Task Assigned to You — ${taskPayload.title}`,
              message: `"${taskPayload.title}" was reassigned to you by ${currentUser?.name || taskPayload.assigned_by}. Due date: ${taskPayload.due_date}.`,
              category: taskPayload.is_compliance ? 'compliance' : 'tasks',
              event_type: NOTIFICATION_EVENTS.TASK_REASSIGNED,
              dedupe_key: `reassign_${taskId}_${empId}_${now.slice(0, 16)}`,
              target_type: taskPayload.is_compliance ? 'compliance' : 'task',
              target_id: taskId,
              target_lead: taskPayload.review?.current_reviewer || taskPayload.assigned_by,
              recipient_scope: 'employee',
              created_at: now
            },
            { existingNotifications }
          );
        }

        savedPayloads.push(taskPayload);
      }

      setSuccessMsg(
        isEditMode
          ? 'Task updated successfully!'
          : savedPayloads.length > 1
          ? `Task assigned to ${savedPayloads.length} employees successfully!`
          : 'Task assigned to employee successfully!'
      );
      onTaskSaved(savedPayloads.length === 1 ? savedPayloads[0] : savedPayloads);
      setTimeout(() => {
        onClose();
      }, 700);
    } catch (err) {
      console.error('Error saving task:', err);
      setErrorMsg(err.message || 'Failed to save task.');
    } finally {
      setIsLoading(false);
    }
  };

  // Handle Employee Task Submission / Resubmission
  const handleSubmitTask = async (e) => {
    e.preventDefault();
    if (!canEmployeeSubmitTask(currentUser, task)) {
      setErrorMsg('Unauthorized: Only the assigned employee can submit or resubmit this task.');
      return;
    }
    if (!submissionNotes.trim()) {
      setErrorMsg('Please enter your completion summary/notes before submitting.');
      return;
    }

    setIsLoading(true);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      const now = new Date().toISOString();
      const updatedTaskPayload = buildEmployeeSubmissionPayload({
        task,
        submissionNotes,
        deliverableUrl,
        correctionChecklist: reworkChecklist,
        submittedBy: currentUser?.full_name || currentUser?.name || task.employee_name,
        now
      });

      if (task.doc_id) {
        const { error: updErr } = await supabase
          .from('employee_documents')
          .update({
            file_url: JSON.stringify(updatedTaskPayload),
            uploaded_at: now
          })
          .eq('id', task.doc_id);
        if (updErr) throw updErr;
      }

      // Send deduplicated Lead notification for both ordinary & compliance submissions/resubmissions
      try {
        const leadTarget = updatedTaskPayload.review?.current_reviewer || task.compliance?.reviewing_lead || task.assigned_by || 'Lead';
        const isResub = updatedTaskPayload.status === 'resubmitted';
        const isComp = Boolean(task?.is_compliance || task?.compliance);
        const subNum = updatedTaskPayload.review?.submission_count || 1;
        await dispatchNotification(
          supabase,
          {
            employee_id: null,
            title: isResub
              ? `🔄 Task Resubmitted (#${subNum}) — ${task.title}`
              : isComp
              ? `📋 Compliance Task Submitted — ${task.title}`
              : `📋 Task Submitted for Review — ${task.title}`,
            message: `${task.employee_name || 'Employee'} ${isResub ? 'corrected and resubmitted' : 'submitted'} "${task.title}" (Submission #${subNum}) for review by ${leadTarget}.`,
            category: isComp ? 'compliance' : 'tasks',
            event_type: isResub
              ? NOTIFICATION_EVENTS.TASK_RESUBMITTED
              : isComp
              ? NOTIFICATION_EVENTS.COMPLIANCE_SUBMITTED
              : NOTIFICATION_EVENTS.TASK_SUBMITTED,
            dedupe_key: `submit_${updatedTaskPayload.id}_sub${subNum}`,
            target_type: isComp ? 'compliance' : 'task',
            target_id: updatedTaskPayload.id,
            target_lead: leadTarget,
            recipient_scope: 'lead',
            created_at: now
          },
          { existingNotifications }
        );
      } catch (notifErr) {
        console.error('Failed to insert submission notification:', notifErr);
      }

      setSuccessMsg(
        updatedTaskPayload.status === 'resubmitted'
          ? 'Corrected deliverable resubmitted for lead review!'
          : 'Task submitted successfully! Lead will review your deliverable.'
      );
      onTaskSaved(updatedTaskPayload);
      setTimeout(() => {
        onClose();
      }, 900);
    } catch (err) {
      console.error('Error submitting task:', err);
      setErrorMsg(err.message || 'Failed to submit task.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div style={{
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: 'rgba(0,0,0,0.75)',
      backdropFilter: 'blur(5px)',
      zIndex: 10000,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '1rem',
      overflowY: 'auto'
    }}>
      <div className="glass-card" style={{
        width: '100%',
        maxWidth: '620px',
        maxHeight: '92vh',
        display: 'flex',
        flexDirection: 'column',
        animation: 'slideUp 0.25s ease',
        border: '1px solid rgba(200,146,42,0.3)',
        overflow: 'hidden'
      }}>
        {/* Header */}
        <div style={{
          padding: '1.25rem 1.5rem',
          borderBottom: '1px solid var(--border-color)',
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
              backgroundColor: 'rgba(200,146,42,0.15)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--color-orange)',
              border: '1px solid rgba(200,146,42,0.3)'
            }}>
              {isSubmitMode ? <Send size={20} /> : <CheckSquare size={20} />}
            </div>
            <div>
              <h2 style={{ fontSize: '1.15rem', margin: 0, fontWeight: 700 }}>
                {isSubmitMode ? (isReworkResubmit ? 'Correct & Resubmit Task' : 'Submit Completed Task') : isEditMode ? 'Edit Assigned Task' : 'Assign New Task'}
              </h2>
              <p style={{ margin: '2px 0 0 0', fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
                {isSubmitMode
                  ? isReworkResubmit
                    ? 'Address reviewer feedback below and resubmit for review'
                    : 'Send deliverable to your reviewing lead for review & approval'
                  : 'TOSBS Task Management System'}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="btn btn-secondary" style={{ padding: '6px 10px', borderRadius: '8px' }}>
            <X size={18} />
          </button>
        </div>

        {/* Content Body */}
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
              <AlertCircle size={18} />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* SUBMIT MODE (FOR EMPLOYEE) */}
          {isSubmitMode ? (
            <form onSubmit={handleSubmitTask}>
              <div style={{
                padding: '1rem 1.25rem',
                backgroundColor: '#f8fafc',
                borderRadius: '10px',
                border: '1px solid #e2e8f0',
                marginBottom: '1.25rem'
              }}>
                <div style={{ fontSize: '0.78rem', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: 600 }}>
                  Task Deliverable
                </div>
                <div style={{ fontSize: '1.05rem', fontWeight: 700, color: '#0f172a', marginTop: '2px' }}>
                  {task.title}
                </div>
                <div style={{ display: 'flex', gap: '0.75rem', marginTop: '8px', flexWrap: 'wrap', fontSize: '0.78rem', color: '#475569' }}>
                  <span>Category: <strong style={{ color: '#b45309' }}>{task.category}</strong></span>
                  <span>•</span>
                  <span>Due: <strong style={{ color: '#0f172a' }}>{task.due_date}</strong></span>
                  <span>•</span>
                  <span>Reviewer: <strong style={{ color: '#0f172a' }}>{normReview?.current_reviewer || task.assigned_by || 'Task Lead'}</strong></span>
                  {(normReview?.revision_count || 0) > 0 && (
                    <>
                      <span>•</span>
                      <span>Revisions: <strong style={{ color: '#c2410c' }}>{normReview.revision_count}</strong></span>
                    </>
                  )}
                </div>
                {task.description && (
                  <p style={{ margin: '8px 0 0', fontSize: '0.82rem', color: '#475569', lineHeight: 1.4 }}>
                    {task.description}
                  </p>
                )}
              </div>

              {/* Active Rework Feedback & Checklist (when returned for corrections) */}
              {isReworkResubmit && task.review?.active_rework && (
                <div style={{
                  padding: '1rem',
                  backgroundColor: '#fffbeb',
                  border: '1px solid #fde68a',
                  borderRadius: '10px',
                  marginBottom: '1.25rem'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', flexWrap: 'wrap', gap: '6px' }}>
                    <span style={{ fontSize: '0.76rem', fontWeight: 800, color: '#b45309', textTransform: 'uppercase' }}>
                      ↩ Rework Requested by {task.review.active_rework.requested_by || 'Reviewer'}
                    </span>
                    <span style={{ fontSize: '0.72rem', color: '#92400e' }}>
                      {task.review.active_rework.requested_at ? new Date(task.review.active_rework.requested_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}
                    </span>
                  </div>
                  <p style={{ margin: '0 0 6px', fontSize: '0.84rem', color: '#0f172a' }}>
                    <strong>Correction Reason:</strong> {task.review.active_rework.reason}
                  </p>
                  {task.review.active_rework.instructions && (
                    <p style={{ margin: '0 0 8px', fontSize: '0.8rem', color: '#78350f' }}>
                      <strong>Instructions:</strong> {task.review.active_rework.instructions}
                    </p>
                  )}
                  {reworkChecklist.length > 0 && (
                    <div style={{ paddingTop: '8px', borderTop: '1px solid #fde68a' }}>
                      <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#b45309', marginBottom: '6px' }}>
                        Mark Correction Checklist Items Complete:
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                        {reworkChecklist.map((chk) => (
                          <label key={chk.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.82rem', color: '#0f172a', cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={Boolean(chk.done)}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setReworkChecklist(prev =>
                                  prev.map(item =>
                                    item.id === chk.id
                                      ? { ...item, done: checked, done_at: checked ? new Date().toISOString() : null }
                                      : item
                                  )
                                );
                              }}
                            />
                            <span style={{ textDecoration: chk.done ? 'line-through' : 'none', color: chk.done ? '#059669' : '#0f172a' }}>
                              {chk.text}
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="form-group" style={{ marginBottom: '1.25rem' }}>
                <label className="form-label">
                  Completion Summary & Handover Notes *
                </label>
                <textarea
                  rows={4}
                  className="form-input"
                  required
                  placeholder="Detail the actions taken, milestones completed, and where files/deliverables are saved..."
                  value={submissionNotes}
                  onChange={(e) => setSubmissionNotes(e.target.value)}
                />
              </div>

              <div className="form-group" style={{ marginBottom: '1.5rem' }}>
                <label className="form-label">
                  Deliverable Link / File URL (Optional)
                </label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="e.g. Google Drive link, GitHub repository, Sheet link, or shared folder"
                  value={deliverableUrl}
                  onChange={(e) => setDeliverableUrl(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end', paddingTop: '1rem', borderTop: '1px solid var(--border-color)' }}>
                <button type="button" onClick={onClose} className="btn btn-secondary">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isLoading}
                  className="btn btn-primary"
                  style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  <Send size={16} /> {isLoading ? 'Submitting...' : isReworkResubmit ? `Resubmit for Review` : (normReview?.current_reviewer ? `Submit to ${normReview.current_reviewer}` : 'Submit Deliverable')}
                </button>
              </div>
            </form>
          ) : (
            /* CREATE / EDIT MODE (ALL 4 LEAD & HR LOGINS) */
            <form onSubmit={handleSaveTask}>
              {/* Employee Selector: single assignee on Edit; 1 or multiple assignees on Create */}
              {isEditMode ? (
                <div className="form-group" style={{ marginBottom: '0.85rem' }}>
                  <label className="form-label">Assign To Employee *</label>
                  <select
                    className="form-input"
                    value={selectedEmpId}
                    onChange={(e) => setSelectedEmpId(e.target.value)}
                    required
                  >
                    {assignableEmployees.map(emp => (
                      <option key={emp.id} value={emp.id}>
                        {emp.full_name} ({resolveEmployeeCode(emp) || emp.short_code || 'EMP'}) — {emp.position || 'Associate'}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="form-group" style={{ marginBottom: '0.85rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '6px' }}>
                    <label className="form-label" style={{ margin: 0 }}>
                      Assign To Employee(s) * <span style={{ fontWeight: 700, color: '#b45309' }}>({selectedEmpIds.length} selected)</span>
                    </label>
                    <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                      <button
                        type="button"
                        onClick={() => setSelectedEmpIds(assignableEmployees.map(emp => emp.id))}
                        style={{ padding: '2px 8px', fontSize: '0.72rem', fontWeight: 700, borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#f8fafc', color: '#0f172a', cursor: 'pointer' }}
                      >
                        Select All ({assignableEmployees.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedEmpIds([])}
                        style={{ padding: '2px 8px', fontSize: '0.72rem', fontWeight: 700, borderRadius: '6px', border: '1px solid #e2e8f0', backgroundColor: '#ffffff', color: '#64748b', cursor: 'pointer' }}
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="Filter team members by name or code..."
                    value={assigneeSearch}
                    onChange={(e) => setAssigneeSearch(e.target.value)}
                    style={{ marginBottom: '6px', fontSize: '0.82rem', padding: '0.45rem 0.7rem' }}
                  />
                  <div style={{
                    maxHeight: '165px',
                    overflowY: 'auto',
                    border: '1px solid #cbd5e1',
                    borderRadius: '10px',
                    padding: '0.45rem',
                    backgroundColor: '#f8fafc',
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
                    gap: '0.4rem'
                  }}>
                    {assignableEmployees
                      .filter(emp => {
                        if (!assigneeSearch.trim()) return true;
                        const q = assigneeSearch.toLowerCase().trim();
                        const code = (resolveEmployeeCode(emp) || emp.short_code || '').toLowerCase();
                        return String(emp.full_name || '').toLowerCase().includes(q) || code.includes(q);
                      })
                      .map(emp => {
                        const checked = selectedEmpIds.includes(emp.id);
                        const empCode = resolveEmployeeCode(emp) || emp.short_code || 'EMP';
                        return (
                          <label
                            key={emp.id}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              padding: '6px 9px',
                              borderRadius: '8px',
                              border: `1px solid ${checked ? '#c8922a' : '#e2e8f0'}`,
                              backgroundColor: checked ? '#fffbeb' : '#ffffff',
                              cursor: 'pointer',
                              fontSize: '0.8rem',
                              color: '#0f172a'
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                const isChecked = e.target.checked;
                                setSelectedEmpIds(prev =>
                                  isChecked
                                    ? Array.from(new Set([...prev, emp.id]))
                                    : prev.filter(id => id !== emp.id)
                                );
                              }}
                            />
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {emp.full_name}
                              </div>
                              <div style={{ fontSize: '0.68rem', color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {empCode} • {emp.position || 'Associate'}
                              </div>
                            </div>
                          </label>
                        );
                      })}
                  </div>
                </div>
              )}

              {/* Phase 5: Live Workload Check & Overload Indicator before Assignment */}
              {(isEditMode ? [selectedEmpId] : selectedEmpIds.slice(0, 3)).filter(Boolean).map((eid) => (
                <WorkloadAssignmentBanner
                  key={`wl_${eid}`}
                  employeeId={eid}
                  employees={employees}
                  performanceTasks={performanceTasks}
                  excludeTaskId={task?.id}
                  newEstimatedHours={estimatedHours}
                />
              ))}
              {!isEditMode && selectedEmpIds.length > 3 && (
                <div style={{ fontSize: '0.74rem', color: '#64748b', marginTop: '-0.5rem', marginBottom: '0.85rem' }}>
                  Showing workload checks for first 3 of {selectedEmpIds.length} selected employees. See Workload Radar for all members.
                </div>
              )}

              {/* Task Title */}
              <div className="form-group" style={{ marginBottom: '1.1rem' }}>
                <label className="form-label">Task Title / Deliverable *</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="e.g. Q3 Vendor Reconciliation & Audit"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </div>

              {/* Row: Category & Priority */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1.1rem' }}>
                <div className="form-group">
                  <label className="form-label">Category / Department</label>
                  <select
                    className="form-input"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                  >
                    <option value="Operations">Operations</option>
                    <option value="Accounts & Finance">Accounts & Finance</option>
                    <option value="Client Servicing">Client Servicing</option>
                    <option value="Technical & Development">Technical & Development</option>
                    <option value="Sales & Marketing">Sales & Marketing</option>
                    <option value="HR & Compliance">HR & Compliance</option>
                    <option value="GST">GST Compliance</option>
                    <option value="Income Tax">Income Tax / ITR</option>
                    <option value="TDS">TDS Compliance</option>
                    <option value="Audit">Audit</option>
                    <option value="Other Compliance">Other Compliance</option>
                    <option value="General">General Deliverable</option>
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">Priority</label>
                  <select
                    className="form-input"
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                  >
                    <option value="Urgent">🚨 Urgent</option>
                    <option value="High">⚡ High</option>
                    <option value="Medium">🔹 Medium</option>
                    <option value="Low">☕ Low</option>
                  </select>
                </div>
              </div>

              {/* Row: Due Date & Estimated Hours */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1.1rem' }}>
                <div className="form-group">
                  <label className="form-label">Due Date *</label>
                  <input
                    type="date"
                    className="form-input"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    required
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Est. Hours</label>
                  <input
                    type="number"
                    className="form-input"
                    placeholder="8"
                    value={estimatedHours}
                    onChange={(e) => setEstimatedHours(e.target.value)}
                  />
                </div>
              </div>

              {/* Description & Deliverables */}
              <div className="form-group" style={{ marginBottom: '1.1rem' }}>
                <label className="form-label">Task Objective & Instructions</label>
                <textarea
                  rows={3}
                  className="form-input"
                  placeholder="Clearly outline the scope, deliverables expected, and any key links or instructions..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>

              {/* Assigned By & Default Reviewer */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1.5rem' }}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Assigned By</label>
                  <input
                    type="text"
                    className="form-input"
                    value={assignedBy}
                    onChange={(e) => setAssignedBy(e.target.value)}
                    placeholder="e.g. Amar, Ruchi, Riya, or HR Admin"
                  />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Reviewing Lead</label>
                  <select
                    className="form-input"
                    value={reviewerName}
                    onChange={(e) => setReviewerName(e.target.value)}
                  >
                    {AUTHORIZED_REVIEWER_NAMES.map(r => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                    {!AUTHORIZED_REVIEWER_NAMES.includes(reviewerName) && (
                      <option value={reviewerName}>{reviewerName}</option>
                    )}
                  </select>
                </div>
              </div>

              {/* Actions */}
              <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end', paddingTop: '1rem', borderTop: '1px solid var(--border-color)' }}>
                <button type="button" onClick={onClose} className="btn btn-secondary">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isLoading}
                  className="btn btn-primary"
                  style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  <Plus size={16} /> {isLoading ? 'Saving...' : isEditMode ? 'Update Task' : 'Assign Task'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export default TaskModal;
