export const DEACTIVATED_ACCOUNT_STATUSES = [
  'inactive',
  'deactivated',
  'disabled',
  'terminated',
  'offboarded',
  'resigned'
];

/**
 * Returns true if the employee account is deactivated/offboarded and must be
 * blocked from login, attendance sheets, and salary sheets.
 */
export const isProfileDeactivated = (profile, resignationRecord = null) => {
  if (!profile) return false;
  if (profile.is_active === false) return true;

  const st = String(profile.status || '').toLowerCase().trim();
  if (DEACTIVATED_ACCOUNT_STATUSES.includes(st)) return true;

  if (
    resignationRecord &&
    String(resignationRecord.status || '').toLowerCase().trim() === 'deactivated'
  ) {
    return true;
  }

  return false;
};

/**
 * Determines whether an employee should appear in Attendance Sheets & dropdowns.
 * Excludes HR/announcement placeholders and all deactivated accounts.
 */
export const isEmployeeEligibleForAttendanceSheet = (profile, resignationRecord = null) => {
  if (!profile) return false;
  if (profile.role === 'announcement' || profile.status === 'announcement' || profile.role === 'hr') {
    return false;
  }
  if (isProfileDeactivated(profile, resignationRecord)) {
    return false;
  }
  return true;
};

/**
 * Determines whether an employee should appear in Salary Sheets & payroll runs.
 * Excludes all deactivated/offboarded accounts and employees without active CTC.
 */
export const isEmployeeEligibleForSalarySheet = (
  profile,
  config = null,
  resignationRecord = null,
  salaryMonth = ''
) => {
  if (!profile) return false;
  if (profile.role === 'announcement' || profile.status === 'announcement' || profile.role === 'hr') {
    return false;
  }
  if (isProfileDeactivated(profile, resignationRecord)) {
    return false;
  }
  if (!config || !config.monthly_ctc || Number(config.monthly_ctc) <= 0) {
    return false;
  }

  const st = String(profile.status || '').toLowerCase().trim();
  if (st !== 'approved' && st !== 'digilocker_verified') {
    return false;
  }

  // Employees currently serving active notice period stay eligible through their notice month
  if (
    resignationRecord &&
    ['notice_period', 'approved'].includes(String(resignationRecord.status || '').toLowerCase().trim()) &&
    salaryMonth &&
    resignationRecord.notice_end_date
  ) {
    return resignationRecord.notice_end_date >= `${salaryMonth}-01`;
  }

  return true;
};
