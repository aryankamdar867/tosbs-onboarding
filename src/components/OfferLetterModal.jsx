import React, { useState, useEffect, useRef } from 'react';
import { X, Printer, Download, Edit3, Eye, CheckCircle2, Save, FileText, Mail, Loader2 } from 'lucide-react';
import OfferLetterDocument from './OfferLetterDocument';
import supabase from '../lib/supabaseClient';
import { sendOfferLetterEmail } from '../utils/letterEmailService';
import {
  resolveEmployeeCode,
  resolveEmployeeName,
  syncOfferLetterWithEmployee
} from '../utils/letterHelpers';

export const OfferLetterModal = ({
  isOpen,
  onClose,
  employee,
  offerData = null,
  initialOfferData = null,
  isHrMode = false,
  autoPrint = false,
  onAutoPrintHandled = null,
  onSaveOfferLetter = null,
  onSaveSuccess = null
}) => {
  if (!isOpen || !employee) return null;

  const [mode, setMode] = useState('preview'); // 'preview' or 'edit'
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState('');
  const [saveError, setSaveError] = useState('');

  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [emailSuccessMsg, setEmailSuccessMsg] = useState('');
  const [emailErrorMsg, setEmailErrorMsg] = useState('');

  // Default initial fields
  const defaultLetterDate = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' }).replace(/ /g, '.');

  const [formData, setFormData] = useState({
    candidateCode: resolveEmployeeCode(employee),
    fullName: resolveEmployeeName(employee),
    candidateName: resolveEmployeeName(employee),
    designation: employee.position || employee.job_title || 'Software Engineer',
    department: employee.department || 'Operations',
    joiningDate: employee.date_of_joining || employee.dob || new Date().toISOString().split('T')[0],
    location: 'Pune',
    reportingTo: 'Amar Talwar',
    probationPeriod: '3 months',
    includeTds: false,
    annualCtc: 600000,
    monthlyCtc: 50000,
    letterDate: defaultLetterDate,
    salaryBreakdown: null,
  });

  const effectiveOfferData = offerData || initialOfferData;

  useEffect(() => {
    const empCode = resolveEmployeeCode(employee);
    const empName = resolveEmployeeName(employee);
    if (effectiveOfferData) {
      const synced = syncOfferLetterWithEmployee(employee, effectiveOfferData);
      const annual = Number(synced.annualCtc) || (Number(synced.monthlyCtc) ? synced.monthlyCtc * 12 : 600000);
      const monthly = Number(synced.monthlyCtc) || Math.round(annual / 12);

      setFormData({
        candidateCode: empCode || synced.candidateCode || 'TOSBS01',
        fullName: empName || synced.fullName || synced.candidateName || '',
        candidateName: empName || synced.candidateName || synced.fullName || '',
        designation: synced.designation || employee?.position || employee?.job_title || 'Software Engineer',
        department: synced.department || employee?.department || 'Operations',
        joiningDate: synced.joiningDate || employee?.date_of_joining || employee?.dob || new Date().toISOString().split('T')[0],
        location: synced.location || synced.workLocation || 'Pune',
        reportingTo: synced.reportingTo || synced.reportingManager || 'Amar Talwar',
        probationPeriod: synced.probationPeriod || '3 months',
        includeTds: synced.includeTds !== undefined ? Boolean(synced.includeTds) : false,
        annualCtc: annual,
        monthlyCtc: monthly,
        letterDate: synced.letterDate || defaultLetterDate,
        salaryBreakdown: synced.salaryBreakdown || null,
        ...synced,
        fullName: empName || synced.fullName || synced.candidateName || '',
        candidateName: empName || synced.candidateName || synced.fullName || '',
        candidateCode: empCode || synced.candidateCode || 'TOSBS01',
      });
    } else if (employee) {
      const monthly = employee.monthly_ctc || 50000;
      const annual = employee.annual_ctc || monthly * 12;

      setFormData(prev => ({
        ...prev,
        candidateCode: empCode,
        fullName: empName,
        candidateName: empName,
        designation: employee.position || employee.job_title || prev.designation,
        department: employee.department || prev.department,
        joiningDate: employee.date_of_joining || prev.joiningDate,
        monthlyCtc: monthly,
        annualCtc: annual,
      }));
    }
  }, [employee, effectiveOfferData]);

  useEffect(() => {
    document.body.classList.add('has-offer-letter-modal');
    return () => {
      document.body.classList.remove('has-offer-letter-modal');
    };
  }, []);

  const handlePrint = () => {
    const prevTitle = document.title;
    const safeName = (formData.fullName || employee?.full_name || 'Employee').replace(/[^a-zA-Z0-9]+/g, '_');
    document.title = `TOSBS_Offer_Letter_${safeName}`;
    const restore = () => {
      document.title = prevTitle;
      window.removeEventListener('afterprint', restore);
    };
    window.addEventListener('afterprint', restore);
    window.print();
    setTimeout(restore, 1500);
  };

  useEffect(() => {
    if (!autoPrint || !isOpen || mode !== 'preview') return;
    const t = setTimeout(() => {
      handlePrint();
      if (onAutoPrintHandled) onAutoPrintHandled();
    }, 180);
    return () => clearTimeout(t);
  }, [autoPrint, isOpen, mode]);

  const handleCtcChange = (annual) => {
    const annualVal = Math.round(Number(annual) || 0);
    const monthlyVal = Math.round(annualVal / 12);
    setFormData(prev => ({
      ...prev,
      annualCtc: annualVal,
      monthlyCtc: monthlyVal,
    }));
  };

  const handleSaveOfferLetter = async () => {
    setIsSaving(true);
    setSaveError('');
    setSaveSuccessMsg('');

    try {
      const payload = {
        ...formData,
        fullName: (formData.fullName || resolveEmployeeName(employee)).trim(),
        candidateName: (formData.fullName || resolveEmployeeName(employee)).trim(),
        candidateCode: (formData.candidateCode || resolveEmployeeCode(employee)).trim().toUpperCase(),
        employee_id: employee.id,
        generated_at: new Date().toISOString(),
        generated_by: 'HR Admin'
      };

      const safeName = (employee.full_name || 'Employee').replace(/[^a-zA-Z0-9]/g, '_');
      const docRecord = {
        employee_id: employee.id,
        document_type: 'offer_letter',
        file_name: `TOSBS_Offer_Letter_${safeName}.pdf`,
        file_url: JSON.stringify(payload),
        uploaded_at: new Date().toISOString()
      };

      if (onSaveOfferLetter) {
        await onSaveOfferLetter(payload);
      } else {
        // Check if offer letter already exists for this employee
        const { data: existing } = await supabase
          .from('employee_documents')
          .select('id')
          .eq('employee_id', employee.id)
          .eq('document_type', 'offer_letter');

        if (existing && existing.length > 0) {
          const ids = existing.map(e => e.id);
          await supabase.from('employee_documents').delete().in('id', ids);
        }

        const { error: insErr } = await supabase
          .from('employee_documents')
          .insert([docRecord]);

        if (insErr) throw insErr;
      }

      setSaveSuccessMsg('✓ Offer letter saved and published to employee portal successfully!');
      if (onSaveSuccess) onSaveSuccess(payload);
      setMode('preview');
    } catch (err) {
      console.error('Save offer letter error:', err);
      setSaveError(err.message || 'Failed to save offer letter.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleEmailOfferLetter = async () => {
    const targetEmail = employee?.email || formData?.email;
    if (!targetEmail) {
      setEmailErrorMsg('Employee has no email address on file.');
      return;
    }

    if (!window.confirm(`Send official Appointment cum Offer Letter directly to ${formData.fullName || employee.full_name} (${targetEmail})?`)) {
      return;
    }

    setIsSendingEmail(true);
    setEmailErrorMsg('');
    setEmailSuccessMsg('');

    try {
      const res = await sendOfferLetterEmail(employee, formData);
      if (res.success) {
        setEmailSuccessMsg(`✓ Offer letter successfully delivered to ${targetEmail}!`);
        setTimeout(() => setEmailSuccessMsg(''), 7000);
      } else {
        setEmailErrorMsg(res.error || 'Failed to send email via Resend.');
      }
    } catch (err) {
      setEmailErrorMsg(err.message || 'Unexpected error while sending email.');
    } finally {
      setIsSendingEmail(false);
    }
  };

  return (
    <div className="offer-letter-modal-overlay" style={{
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: 'rgba(0, 0, 0, 0.75)',
      zIndex: 99999,
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      padding: '1rem',
      overflowY: 'auto'
    }}>
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 0;
          }
          html, body {
            background: #ffffff !important;
            background-color: #ffffff !important;
            margin: 0 !important;
            padding: 0 !important;
            width: 100% !important;
            height: auto !important;
            overflow: visible !important;
          }
          body.has-offer-letter-modal .app-container {
            display: block !important;
            background: #ffffff !important;
            min-height: 0 !important;
            padding: 0 !important;
            margin: 0 !important;
          }
          body.has-offer-letter-modal .app-container > *:not(.offer-letter-modal-overlay) {
            display: none !important;
          }
          body.has-offer-letter-modal .offer-letter-modal-overlay {
            position: static !important;
            inset: auto !important;
            background: #ffffff !important;
            padding: 0 !important;
            margin: 0 !important;
            display: block !important;
            overflow: visible !important;
          }
          body.has-offer-letter-modal .offer-letter-modal-body {
            width: 100% !important;
            max-width: none !important;
            min-height: 0 !important;
            background: #ffffff !important;
            padding: 0 !important;
            margin: 0 !important;
            border: none !important;
            border-radius: 0 !important;
            box-shadow: none !important;
          }
        }
      `}</style>
      {/* Top Header Bar */}
      <div className="no-print" style={{
        width: '100%',
        maxWidth: '920px',
        backgroundColor: '#111827',
        border: '1px solid rgba(200,146,42,0.3)',
        borderRadius: '12px 12px 0 0',
        padding: '0.85rem 1.25rem',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        boxShadow: '0 4px 15px rgba(0,0,0,0.4)',
        position: 'sticky',
        top: 0,
        zIndex: 10
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <div style={{
            width: '34px',
            height: '34px',
            borderRadius: '8px',
            backgroundColor: 'rgba(200,146,42,0.15)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#c8922a'
          }}>
            <FileText size={20} />
          </div>
          <div>
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: '#ffffff' }}>
              Appointment cum Offer Letter — {formData.fullName}
            </h3>
            <p style={{ margin: 0, fontSize: '0.75rem', color: '#9ca3af' }}>
              Code: {formData.candidateCode} | Position: {formData.designation}
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
          {isHrMode && (
            <div style={{ display: 'flex', backgroundColor: '#1f2937', borderRadius: '8px', padding: '3px', border: '1px solid #374151', marginRight: '0.5rem' }}>
              <button
                type="button"
                onClick={() => setMode('preview')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  padding: '4px 10px',
                  borderRadius: '6px',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  border: 'none',
                  cursor: 'pointer',
                  backgroundColor: mode === 'preview' ? 'var(--color-orange, #c8922a)' : 'transparent',
                  color: mode === 'preview' ? '#ffffff' : '#9ca3af'
                }}
              >
                <Eye size={14} /> Preview
              </button>
              <button
                type="button"
                onClick={() => setMode('edit')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  padding: '4px 10px',
                  borderRadius: '6px',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  border: 'none',
                  cursor: 'pointer',
                  backgroundColor: mode === 'edit' ? 'var(--color-orange, #c8922a)' : 'transparent',
                  color: mode === 'edit' ? '#ffffff' : '#9ca3af'
                }}
              >
                <Edit3 size={14} /> Edit Details
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleEmailOfferLetter}
            disabled={isSendingEmail}
            className="btn btn-secondary"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem',
              fontSize: '0.82rem',
              padding: '0.5rem 0.95rem',
              borderColor: 'rgba(59,130,246,0.4)',
              color: '#3b82f6',
              backgroundColor: 'rgba(59,130,246,0.1)'
            }}
            title={`Directly email this offer letter to ${employee?.email || 'employee'}`}
          >
            {isSendingEmail ? <Loader2 size={15} className="spin" /> : <Mail size={15} />}
            <span>{isSendingEmail ? 'Sending...' : 'Email to Employee'}</span>
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="btn btn-primary"
            style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.82rem', padding: '0.5rem 1rem' }}
            title="Download as PDF / Print"
          >
            <Download size={15} /> <span>Download PDF</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#9ca3af',
              cursor: 'pointer',
              padding: '6px',
              borderRadius: '6px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
            title="Close"
          >
            <X size={20} />
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="offer-letter-modal-body" style={{
        width: '100%',
        maxWidth: '920px',
        backgroundColor: '#f3f4f6',
        borderRadius: '0 0 12px 12px',
        padding: '1.5rem',
        overflowY: 'auto'
      }}>
        {saveSuccessMsg && (
          <div className="no-print" style={{
            padding: '0.75rem 1rem',
            backgroundColor: 'rgba(16,185,129,0.15)',
            border: '1px solid rgba(16,185,129,0.4)',
            borderRadius: '8px',
            color: '#065f46',
            fontSize: '0.88rem',
            fontWeight: 600,
            marginBottom: '1rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem'
          }}>
            <CheckCircle2 size={18} color="#10b981" /> {saveSuccessMsg}
          </div>
        )}

        {saveError && (
          <div className="no-print" style={{
            padding: '0.75rem 1rem',
            backgroundColor: 'rgba(239,68,68,0.15)',
            border: '1px solid rgba(239,68,68,0.4)',
            borderRadius: '8px',
            color: '#991b1b',
            fontSize: '0.88rem',
            marginBottom: '1rem'
          }}>
            {saveError}
          </div>
        )}

        {emailSuccessMsg && (
          <div className="no-print" style={{
            padding: '0.75rem 1rem',
            backgroundColor: 'rgba(16,185,129,0.15)',
            border: '1px solid rgba(16,185,129,0.4)',
            borderRadius: '8px',
            color: '#065f46',
            fontSize: '0.88rem',
            fontWeight: 600,
            marginBottom: '1rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem'
          }}>
            <CheckCircle2 size={18} color="#10b981" /> {emailSuccessMsg}
          </div>
        )}

        {emailErrorMsg && (
          <div className="no-print" style={{
            padding: '0.75rem 1rem',
            backgroundColor: 'rgba(239,68,68,0.15)',
            border: '1px solid rgba(239,68,68,0.4)',
            borderRadius: '8px',
            color: '#991b1b',
            fontSize: '0.88rem',
            marginBottom: '1rem'
          }}>
            ⚠️ {emailErrorMsg}
          </div>
        )}

        {mode === 'edit' && isHrMode ? (
          /* EDIT FORM */
          <div className="glass-card no-print" style={{ backgroundColor: '#ffffff', color: '#111827', padding: '1.5rem' }}>
            <h3 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: '1.25rem', borderBottom: '1px solid #e5e7eb', paddingBottom: '0.75rem' }}>
              Configure Offer Letter Details
            </h3>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1.25rem' }}>
              <div className="form-group">
                <label className="form-label" style={{ color: '#374151' }}>Candidate Full Name *</label>
                <input
                  type="text"
                  className="form-input"
                  style={{ color: '#111827', backgroundColor: '#f9fafb', borderColor: '#d1d5db' }}
                  value={formData.fullName}
                  onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label className="form-label" style={{ color: '#374151' }}>Candidate Code *</label>
                <input
                  type="text"
                  className="form-input"
                  style={{ color: '#111827', backgroundColor: '#f9fafb', borderColor: '#d1d5db' }}
                  value={formData.candidateCode}
                  onChange={(e) => setFormData({ ...formData, candidateCode: e.target.value })}
                  placeholder="e.g. TOSBS34"
                />
              </div>

              <div className="form-group">
                <label className="form-label" style={{ color: '#374151' }}>Designation / Job Title *</label>
                <input
                  type="text"
                  className="form-input"
                  style={{ color: '#111827', backgroundColor: '#f9fafb', borderColor: '#d1d5db' }}
                  value={formData.designation}
                  onChange={(e) => setFormData({ ...formData, designation: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label className="form-label" style={{ color: '#374151' }}>Department</label>
                <input
                  type="text"
                  className="form-input"
                  style={{ color: '#111827', backgroundColor: '#f9fafb', borderColor: '#d1d5db' }}
                  value={formData.department}
                  onChange={(e) => setFormData({ ...formData, department: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label className="form-label" style={{ color: '#374151' }}>Date of Joining *</label>
                <input
                  type="date"
                  className="form-input"
                  style={{ color: '#111827', backgroundColor: '#f9fafb', borderColor: '#d1d5db' }}
                  value={formData.joiningDate}
                  onChange={(e) => setFormData({ ...formData, joiningDate: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label className="form-label" style={{ color: '#374151' }}>Work Location</label>
                <input
                  type="text"
                  className="form-input"
                  style={{ color: '#111827', backgroundColor: '#f9fafb', borderColor: '#d1d5db' }}
                  value={formData.location}
                  onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label className="form-label" style={{ color: '#374151' }}>Reporting Manager *</label>
                <input
                  type="text"
                  className="form-input"
                  style={{ color: '#111827', backgroundColor: '#f9fafb', borderColor: '#d1d5db' }}
                  value={formData.reportingTo}
                  onChange={(e) => setFormData({ ...formData, reportingTo: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label className="form-label" style={{ color: '#374151' }}>Letter Issuance Date</label>
                <input
                  type="text"
                  className="form-input"
                  style={{ color: '#111827', backgroundColor: '#f9fafb', borderColor: '#d1d5db' }}
                  value={formData.letterDate}
                  onChange={(e) => setFormData({ ...formData, letterDate: e.target.value })}
                  placeholder="e.g. 21.September.2026"
                />
              </div>

              <div className="form-group">
                <label className="form-label" style={{ color: '#374151' }}>Probation Period *</label>
                <input
                  type="text"
                  className="form-input"
                  style={{ color: '#111827', backgroundColor: '#f9fafb', borderColor: '#d1d5db' }}
                  value={formData.probationPeriod || '3 months'}
                  onChange={(e) => setFormData({ ...formData, probationPeriod: e.target.value })}
                  placeholder="e.g. 3 months, 6 months"
                />
              </div>

              <div className="form-group">
                <label className="form-label" style={{ color: '#374151' }}>Annual CTC (₹) *</label>
                <input
                  type="number"
                  className="form-input"
                  style={{ color: '#111827', backgroundColor: '#f9fafb', borderColor: '#d1d5db' }}
                  value={formData.annualCtc}
                  onChange={(e) => handleCtcChange(e.target.value)}
                  step="1000"
                />
              </div>

              <div className="form-group">
                <label className="form-label" style={{ color: '#374151' }}>Monthly Compensation (₹) *</label>
                <input
                  type="number"
                  className="form-input"
                  style={{ color: '#111827', backgroundColor: '#f9fafb', borderColor: '#d1d5db' }}
                  value={formData.monthlyCtc}
                  onChange={(e) => {
                    const m = Number(e.target.value) || 0;
                    setFormData({ ...formData, monthlyCtc: m, annualCtc: m * 12 });
                  }}
                  step="500"
                />
              </div>

              <div className="form-group" style={{ gridColumn: '1 / -1', marginTop: '0.25rem' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', cursor: 'pointer', color: '#111827', fontWeight: 600, fontSize: '0.85rem' }}>
                  <input
                    type="checkbox"
                    checked={formData.includeTds || false}
                    onChange={(e) => setFormData({ ...formData, includeTds: e.target.checked })}
                    style={{ width: '16px', height: '16px', accentColor: '#c8922a' }}
                  />
                  <span>Apply 2% TDS Deduction in Salary Computation Annexure (Optional for HR)</span>
                </label>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.5rem', borderTop: '1px solid #e5e7eb', paddingTop: '1rem' }}>
              <button
                type="button"
                onClick={() => setMode('preview')}
                className="btn btn-secondary"
                style={{ color: '#374151', borderColor: '#d1d5db' }}
              >
                Preview Document
              </button>
              <button
                type="button"
                onClick={handleSaveOfferLetter}
                disabled={isSaving}
                className="btn btn-primary"
                style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}
              >
                <Save size={16} /> {isSaving ? 'Saving & Generating...' : 'Save & Generate Offer Letter'}
              </button>
            </div>
          </div>
        ) : (
          /* PREVIEW MODE */
          <div>
            {isHrMode && (
              <div className="no-print" style={{
                backgroundColor: '#ffffff',
                padding: '0.85rem 1.25rem',
                borderRadius: '8px',
                marginBottom: '1.25rem',
                border: '1px solid #e5e7eb',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center'
              }}>
                <div>
                  <p style={{ margin: 0, fontSize: '0.85rem', fontWeight: 600, color: '#111827' }}>
                    Offer Letter Document Preview
                  </p>
                  <p style={{ margin: '2px 0 0 0', fontSize: '0.75rem', color: '#6b7280' }}>
                    Verify candidate details and CTC bifurcation across all 5 pages.
                  </p>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button
                    type="button"
                    onClick={() => setMode('edit')}
                    className="btn btn-secondary"
                    style={{ fontSize: '0.8rem', padding: '0.45rem 0.85rem', color: '#374151', borderColor: '#d1d5db' }}
                  >
                    <Edit3 size={14} style={{ marginRight: '4px' }} /> Edit Info
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveOfferLetter}
                    disabled={isSaving}
                    className="btn btn-primary"
                    style={{ fontSize: '0.8rem', padding: '0.45rem 1rem' }}
                  >
                    <Save size={14} style={{ marginRight: '4px' }} /> {isSaving ? 'Saving...' : 'Save to Employee Record'}
                  </button>
                </div>
              </div>
            )}

            <OfferLetterDocument data={formData} />
          </div>
        )}
      </div>
    </div>
  );
};

export default OfferLetterModal;
