import { useState } from 'react';
import { X, Settings, Plus, Trash2, CheckCircle, AlertCircle, Bell, Tag, RotateCcw } from 'lucide-react';
import { DEFAULT_COMPLIANCE_CATEGORIES, DEFAULT_REMINDER_SETTINGS } from '../utils/complianceHelpers';

/**
 * ComplianceConfigModal
 * Allows authorized admins/leads to configure compliance categories, subcategories,
 * and non-indefinite compliance reminder settings.
 */
export const ComplianceConfigModal = ({
  isOpen,
  onClose,
  config,
  onSaveConfig = async () => {}
}) => {
  const [activeTab, setActiveTab] = useState('categories'); // 'categories' | 'reminders'
  const [categories, setCategories] = useState(() =>
    JSON.parse(JSON.stringify(config?.categories || DEFAULT_COMPLIANCE_CATEGORIES))
  );
  const [reminderSettings, setReminderSettings] = useState(() => ({
    ...DEFAULT_REMINDER_SETTINGS,
    ...(config?.reminder_settings || {})
  }));

  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryColor, setNewCategoryColor] = useState('#06b6d4');
  const [newSubInputs, setNewSubInputs] = useState({});
  const [internalDaysText, setInternalDaysText] = useState(() =>
    (config?.reminder_settings?.internal_days_before || DEFAULT_REMINDER_SETTINGS.internal_days_before).join(', ')
  );
  const [taskDaysText, setTaskDaysText] = useState(() =>
    (config?.reminder_settings?.task_days_before || DEFAULT_REMINDER_SETTINGS.task_days_before).join(', ')
  );
  const [statutoryDaysText, setStatutoryDaysText] = useState(() =>
    (config?.reminder_settings?.statutory_days_before || DEFAULT_REMINDER_SETTINGS.statutory_days_before).join(', ')
  );

  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const handleAddCategory = () => {
    const clean = newCategoryName.trim();
    if (!clean) return;
    if (categories.some(c => c.name.toLowerCase() === clean.toLowerCase())) {
      setErrorMsg(`Category "${clean}" already exists.`);
      return;
    }
    setErrorMsg('');
    setCategories(prev => [
      ...prev,
      {
        id: `cat_${Date.now()}`,
        name: clean,
        color: newCategoryColor,
        subcategories: []
      }
    ]);
    setNewCategoryName('');
  };

  const handleRemoveCategory = (catId) => {
    if (categories.length <= 1) {
      setErrorMsg('At least one compliance category must remain.');
      return;
    }
    setCategories(prev => prev.filter(c => c.id !== catId));
  };

  const handleAddSubcategory = (catId) => {
    const val = (newSubInputs[catId] || '').trim();
    if (!val) return;
    setCategories(prev =>
      prev.map(c => {
        if (c.id !== catId) return c;
        if (c.subcategories.some(s => s.toLowerCase() === val.toLowerCase())) return c;
        return { ...c, subcategories: [...c.subcategories, val] };
      })
    );
    setNewSubInputs(prev => ({ ...prev, [catId]: '' }));
  };

  const handleRemoveSubcategory = (catId, subName) => {
    setCategories(prev =>
      prev.map(c => {
        if (c.id !== catId) return c;
        return { ...c, subcategories: c.subcategories.filter(s => s !== subName) };
      })
    );
  };

  const handleResetDefaults = () => {
    if (!window.confirm('Reset categories and reminder settings back to TOSBS defaults?')) return;
    setCategories(JSON.parse(JSON.stringify(DEFAULT_COMPLIANCE_CATEGORIES)));
    setReminderSettings({ ...DEFAULT_REMINDER_SETTINGS });
    setInternalDaysText(DEFAULT_REMINDER_SETTINGS.internal_days_before.join(', '));
    setTaskDaysText(DEFAULT_REMINDER_SETTINGS.task_days_before.join(', '));
    setStatutoryDaysText(DEFAULT_REMINDER_SETTINGS.statutory_days_before.join(', '));
  };

  const parseDaysList = (str) =>
    str
      .split(',')
      .map(s => parseInt(s.trim(), 10))
      .filter(n => !Number.isNaN(n) && n >= 0 && n <= 180)
      .sort((a, b) => b - a);

  const handleSave = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const parsedInternal = parseDaysList(internalDaysText);
    const parsedTask = parseDaysList(taskDaysText);
    const parsedStatutory = parseDaysList(statutoryDaysText);

    const payload = {
      categories,
      reminder_settings: {
        ...reminderSettings,
        task_days_before: parsedTask.length ? parsedTask : [3, 1],
        internal_days_before: parsedInternal.length ? parsedInternal : [7, 3, 1],
        statutory_days_before: parsedStatutory.length ? parsedStatutory : [15, 7, 3, 1],
        overdue_max_reminders: Math.max(0, Math.min(20, Number(reminderSettings.overdue_max_reminders ?? 3))),
        overdue_interval_days: Math.max(1, Math.min(30, Number(reminderSettings.overdue_interval_days ?? 3))),
        review_sla_hours: Math.max(1, Math.min(720, Number(reminderSettings.review_sla_hours ?? 48))),
        rework_followup_hours: Math.max(1, Math.min(720, Number(reminderSettings.rework_followup_hours ?? 48)))
      },
      updated_at: new Date().toISOString()
    };

    setIsSaving(true);
    try {
      await onSaveConfig(payload);
      setSuccessMsg('Compliance settings saved successfully!');
      setTimeout(() => onClose(), 650);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to save settings.');
    } finally {
      setIsSaving(false);
    }
  };

  const darkInputStyle = {
    width: '100%',
    padding: '0.6rem 0.85rem',
    backgroundColor: '#ffffff',
    color: '#0f172a',
    border: '1px solid #cbd5e1',
    borderRadius: '8px',
    fontSize: '0.86rem',
    outline: 'none'
  };

  if (!isOpen) return null;

  return (
    <div style={{
      position: 'fixed',
      inset: 0,
      backgroundColor: 'rgba(15,23,42,0.55)',
      backdropFilter: 'blur(4px)',
      zIndex: 10050,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '1rem',
      overflowY: 'auto'
    }}>
      <div style={{
        width: '100%',
        maxWidth: '720px',
        maxHeight: '90vh',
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
              backgroundColor: '#fffbeb',
              border: '1px solid #fde68a',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#b45309'
            }}>
              <Settings size={20} />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: '#0f172a' }}>
                Compliance Calendar Configuration
              </h2>
              <p style={{ margin: '2px 0 0', fontSize: '0.76rem', color: '#64748b' }}>
                Customize compliance categories, subcategories & automated reminder timing
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} style={{ background: '#ffffff', border: '1px solid #cbd5e1', color: '#475569', borderRadius: '8px', padding: '6px 10px', cursor: 'pointer' }}>
            <X size={18} />
          </button>
        </div>

        {/* Tabs */}
        <div style={{ display: 'flex', gap: '0.5rem', padding: '0 1.5rem', borderBottom: '1px solid #e2e8f0', backgroundColor: '#f8fafc' }}>
          <button
            type="button"
            onClick={() => setActiveTab('categories')}
            style={{
              padding: '0.75rem 1rem',
              fontSize: '0.84rem',
              fontWeight: activeTab === 'categories' ? 700 : 500,
              color: activeTab === 'categories' ? '#b45309' : '#64748b',
              background: 'none',
              border: 'none',
              borderBottom: activeTab === 'categories' ? '2px solid #c8922a' : '2px solid transparent',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px'
            }}
          >
            <Tag size={15} /> Categories & Subcategories
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('reminders')}
            style={{
              padding: '0.75rem 1rem',
              fontSize: '0.84rem',
              fontWeight: activeTab === 'reminders' ? 700 : 500,
              color: activeTab === 'reminders' ? '#b45309' : '#64748b',
              background: 'none',
              border: 'none',
              borderBottom: activeTab === 'reminders' ? '2px solid #c8922a' : '2px solid transparent',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px'
            }}
          >
            <Bell size={15} /> Reminder & Notification Timing
          </button>
        </div>

        <form onSubmit={handleSave} style={{ flex: 1, overflowY: 'auto', padding: '1.35rem 1.5rem' }}>
          {successMsg && (
            <div style={{ padding: '0.75rem 1rem', backgroundColor: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: '8px', color: '#047857', fontSize: '0.85rem', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <CheckCircle size={16} /> {successMsg}
            </div>
          )}
          {errorMsg && (
            <div style={{ padding: '0.75rem 1rem', backgroundColor: '#fef2f2', border: '1px solid #fecaca', borderRadius: '8px', color: '#dc2626', fontSize: '0.85rem', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <AlertCircle size={16} /> {errorMsg}
            </div>
          )}

          {activeTab === 'categories' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {/* Add Category Box */}
              <div style={{ padding: '1rem', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px' }}>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '0.5rem' }}>
                  Add New Compliance Category
                </label>
                <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center' }}>
                  <input
                    type="color"
                    value={newCategoryColor}
                    onChange={(e) => setNewCategoryColor(e.target.value)}
                    style={{ width: '40px', height: '38px', border: '1px solid #cbd5e1', borderRadius: '6px', backgroundColor: '#ffffff', cursor: 'pointer' }}
                    title="Category Badge Color"
                  />
                  <input
                    type="text"
                    placeholder="e.g. FEMA / RBI Compliance"
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    style={{ ...darkInputStyle, flex: 1 }}
                  />
                  <button type="button" onClick={handleAddCategory} className="btn btn-primary" style={{ padding: '0.55rem 1rem', fontSize: '0.82rem' }}>
                    <Plus size={15} /> Add Category
                  </button>
                </div>
              </div>

              {/* Existing Categories */}
              {categories.map((cat) => (
                <div key={cat.id} style={{ padding: '1rem', backgroundColor: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '10px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ width: '12px', height: '12px', borderRadius: '50%', backgroundColor: cat.color || '#c8922a' }} />
                      <strong style={{ fontSize: '0.96rem', color: '#0f172a' }}>{cat.name}</strong>
                      <span style={{ fontSize: '0.72rem', color: '#64748b' }}>({cat.subcategories.length} subcategories)</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveCategory(cat.id)}
                      style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#dc2626', borderRadius: '6px', padding: '4px 8px', cursor: 'pointer', fontSize: '0.74rem', display: 'flex', alignItems: 'center', gap: '4px', fontWeight: 600 }}
                    >
                      <Trash2 size={12} /> Remove
                    </button>
                  </div>

                  {/* Subcategory chips */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '0.75rem' }}>
                    {cat.subcategories.map((sub) => (
                      <span key={sub} style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '4px 10px',
                        borderRadius: '6px',
                        fontSize: '0.76rem',
                        backgroundColor: '#f1f5f9',
                        color: '#1e293b',
                        border: '1px solid #cbd5e1'
                      }}>
                        {sub}
                        <button
                          type="button"
                          onClick={() => handleRemoveSubcategory(cat.id, sub)}
                          style={{ background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', padding: 0, lineHeight: 1 }}
                          title="Remove subcategory"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>

                  {/* Add subcategory */}
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <input
                      type="text"
                      placeholder={`Add subcategory to ${cat.name}...`}
                      value={newSubInputs[cat.id] || ''}
                      onChange={(e) => setNewSubInputs(prev => ({ ...prev, [cat.id]: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddSubcategory(cat.id);
                        }
                      }}
                      style={{ ...darkInputStyle, padding: '0.45rem 0.75rem', fontSize: '0.8rem' }}
                    />
                    <button
                      type="button"
                      onClick={() => handleAddSubcategory(cat.id)}
                      style={{ padding: '0.45rem 0.85rem', backgroundColor: '#fffbeb', border: '1px solid #fde68a', color: '#b45309', borderRadius: '8px', cursor: 'pointer', fontSize: '0.78rem', fontWeight: 600, whiteSpace: 'nowrap' }}
                    >
                      + Add Sub
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '0.85rem 1rem', backgroundColor: '#f8fafc', borderRadius: '10px', border: '1px solid #e2e8f0', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={!!reminderSettings.enabled}
                  onChange={(e) => setReminderSettings(prev => ({ ...prev, enabled: e.target.checked }))}
                />
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.88rem', color: '#0f172a' }}>Enable Automated Compliance Reminders</div>
                  <div style={{ fontSize: '0.76rem', color: '#64748b' }}>Deduplicated reminders pushed to the notifications feed for upcoming & overdue tasks</div>
                </div>
              </label>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                    Internal Target Reminder Days Before
                  </label>
                  <input
                    type="text"
                    value={internalDaysText}
                    onChange={(e) => setInternalDaysText(e.target.value)}
                    placeholder="e.g. 7, 3, 1"
                    style={darkInputStyle}
                  />
                  <span style={{ fontSize: '0.72rem', color: '#64748b' }}>Comma-separated days before internal target date</span>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                    Statutory Deadline Reminder Days Before
                  </label>
                  <input
                    type="text"
                    value={statutoryDaysText}
                    onChange={(e) => setStatutoryDaysText(e.target.value)}
                    placeholder="e.g. 15, 7, 3, 1"
                    style={darkInputStyle}
                  />
                  <span style={{ fontSize: '0.72rem', color: '#64748b' }}>Comma-separated days before statutory due date</span>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                    Max Overdue Reminders Per Task (Cap)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    value={reminderSettings.overdue_max_reminders ?? 3}
                    onChange={(e) => setReminderSettings(prev => ({ ...prev, overdue_max_reminders: Number(e.target.value) }))}
                    style={darkInputStyle}
                  />
                  <span style={{ fontSize: '0.72rem', color: '#64748b' }}>Prevents indefinite reminders (0 disables overdue alerts)</span>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                    Days Between Overdue Reminders
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={reminderSettings.overdue_interval_days ?? 3}
                    onChange={(e) => setReminderSettings(prev => ({ ...prev, overdue_interval_days: Number(e.target.value) }))}
                    style={darkInputStyle}
                  />
                  <span style={{ fontSize: '0.72rem', color: '#64748b' }}>Minimum cooldown days between overdue alerts</span>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                    Pending Lead Review SLA Alert (Hours)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={720}
                    value={reminderSettings.review_sla_hours ?? 48}
                    onChange={(e) => setReminderSettings(prev => ({ ...prev, review_sla_hours: Number(e.target.value) }))}
                    style={darkInputStyle}
                  />
                  <span style={{ fontSize: '0.72rem', color: '#64748b' }}>Alert lead if submitted work awaits review longer than these hours</span>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                    Pending Resubmission Follow-up (Hours)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={720}
                    value={reminderSettings.rework_followup_hours ?? 48}
                    onChange={(e) => setReminderSettings(prev => ({ ...prev, rework_followup_hours: Number(e.target.value) }))}
                    style={darkInputStyle}
                  />
                  <span style={{ fontSize: '0.72rem', color: '#64748b' }}>Alert employee if returned rework remains unsubmitted beyond these hours</span>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                  Standard Task Due-Soon Reminder Days Before
                </label>
                <input
                  type="text"
                  value={taskDaysText}
                  onChange={(e) => setTaskDaysText(e.target.value)}
                  placeholder="e.g. 3, 1"
                  style={darkInputStyle}
                />
                <span style={{ fontSize: '0.72rem', color: '#64748b' }}>Comma-separated days before non-compliance task internal due date</span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '0.85rem 1rem', backgroundColor: '#f8fafc', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.82rem', color: '#1e293b', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={!!reminderSettings.notify_on_assignment}
                    onChange={(e) => setReminderSettings(prev => ({ ...prev, notify_on_assignment: e.target.checked }))}
                  />
                  Notify assigned employee on new compliance task assignment
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.82rem', color: '#1e293b', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={!!reminderSettings.notify_on_deadline_change}
                    onChange={(e) => setReminderSettings(prev => ({ ...prev, notify_on_deadline_change: e.target.checked }))}
                  />
                  Notify assigned employee when statutory or internal deadline is modified/extended
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.82rem', color: '#1e293b', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={!!reminderSettings.notify_on_submission_approval}
                    onChange={(e) => setReminderSettings(prev => ({ ...prev, notify_on_submission_approval: e.target.checked }))}
                  />
                  Notify reviewing lead on submission & employee on scorecard approval
                </label>
              </div>
            </div>
          )}

          {/* Footer */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '1.5rem', paddingTop: '1rem', borderTop: '1px solid #e2e8f0' }}>
            <button
              type="button"
              onClick={handleResetDefaults}
              style={{ background: '#ffffff', border: '1px solid #cbd5e1', color: '#475569', padding: '0.5rem 0.9rem', borderRadius: '8px', cursor: 'pointer', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '5px', fontWeight: 600 }}
            >
              <RotateCcw size={14} /> Reset Defaults
            </button>
            <div style={{ display: 'flex', gap: '0.65rem' }}>
              <button type="button" onClick={onClose} style={{ background: '#ffffff', border: '1px solid #cbd5e1', color: '#334155', padding: '0.55rem 1.1rem', borderRadius: '8px', cursor: 'pointer', fontSize: '0.84rem', fontWeight: 600 }}>
                Cancel
              </button>
              <button type="submit" disabled={isSaving} className="btn btn-primary" style={{ padding: '0.55rem 1.25rem', fontSize: '0.84rem' }}>
                {isSaving ? 'Saving...' : 'Save Configuration'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ComplianceConfigModal;
