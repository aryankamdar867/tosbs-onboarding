/**
 * Resolves the canonical TOSBS employee code for an employee profile row.
 * Supports `short_code`, `employee_code`, `invite_token` (`TOSBSxx` or `tok0xx`),
 * and suffix codes inside `position` (e.g. `Sr. Accountant - TOSBS08`).
 */
export const resolveEmployeeCode = (emp) => {
  if (!emp) return 'TOSBS01';

  const explicit = String(emp.short_code || emp.employee_code || '').trim();
  if (explicit) return explicit.toUpperCase();

  const token = String(emp.invite_token || '').trim();
  if (token) {
    if (/^TOSBS/i.test(token)) {
      return token.toUpperCase();
    }
    const tokMatch = token.match(/^tok(\d+)$/i);
    if (tokMatch) {
      const num = parseInt(tokMatch[1], 10);
      if (!Number.isNaN(num)) {
        return `TOSBS${num >= 100 ? String(num) : String(num).padStart(2, '0')}`;
      }
    }
  }

  const pos = String(emp.position || emp.job_title || '');
  const posMatch = pos.match(/\b(TOSBS[-]?\d+)\b/i);
  if (posMatch) {
    return posMatch[1].toUpperCase();
  }

  if (emp.id) {
    return `TOSBS-${String(emp.id).slice(0, 4).toUpperCase()}`;
  }

  return 'TOSBS01';
};

export const resolveEmployeeName = (emp) => {
  return String(emp?.full_name || '').trim();
};

/**
 * Ensures an Offer Letter payload always displays and stores the respective
 * employee's own name and code instead of stale/default values.
 */
export const syncOfferLetterWithEmployee = (emp, rawData) => {
  if (!rawData) return null;
  if (!emp) return rawData;

  const empName = resolveEmployeeName(emp);
  const empCode = resolveEmployeeCode(emp);

  return {
    ...rawData,
    employee_id: emp.id || rawData.employee_id,
    fullName: empName || rawData.fullName || rawData.candidateName || '',
    candidateName: empName || rawData.candidateName || rawData.fullName || '',
    candidateCode: empCode || rawData.candidateCode || ''
  };
};

/**
 * Ensures a Relieving / Experience Letter payload stays matched to its employee.
 */
export const syncExitLetterWithEmployee = (emp, rawData) => {
  if (!rawData) return null;
  if (!emp) return rawData;

  const empName = resolveEmployeeName(emp);
  const empCode = resolveEmployeeCode(emp);

  return {
    ...rawData,
    employee_id: emp.id || rawData.employee_id,
    fullName: empName || rawData.fullName || rawData.employeeName || '',
    candidateCode: empCode || rawData.candidateCode || rawData.employeeCode || ''
  };
};
