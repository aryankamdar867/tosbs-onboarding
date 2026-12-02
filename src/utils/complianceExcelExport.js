import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';
import {
  getTodayISTString,
  getEffectiveDeadlineStatus,
  buildComplianceReportData
} from './complianceHelpers';

/**
 * Exports Compliance Register & Reports to a multi-sheet .xlsx file using xlsx + file-saver.
 */
export const exportComplianceReportToExcel = (items = [], reportData = null) => {
  const report = reportData || buildComplianceReportData(items);
  const workbook = XLSX.utils.book_new();

  // Sheet 1: Full Register
  const registerRows = items.map((item) => {
    const eff = getEffectiveDeadlineStatus(item);
    return {
      'Compliance Name': item.compliance_name,
      'Client Name': item.client_name,
      'Category': item.category,
      'Subcategory': item.subcategory || '',
      'Financial Year': item.financial_year || '',
      'Assessment Year': item.assessment_year || 'N/A',
      'Statutory Due Date': item.statutory_due_date || '',
      'Date Origin': item.statutory_date_source === 'imported' ? 'Imported' : 'Manual Entry',
      'Source / Notification Ref': item.statutory_source_ref || '',
      'Internal Target Date': item.internal_target_date || '',
      'Assigned Employee': item.assigned_employee_name || 'Unassigned',
      'Reviewing Lead': item.reviewing_lead || '',
      'Task Status': item.task_status,
      'Deadline Alert': eff.isOverdue
        ? 'OVERDUE'
        : eff.isDueWithin7
        ? 'Due <= 7 Days'
        : eff.isDueWithin15
        ? 'Due <= 15 Days'
        : eff.isCompleted
        ? 'Completed'
        : 'On Track',
      'Client Delay Hours': Number(item.client_delay?.total_blocked_hours || 0),
      'Deadline Changes Count': (item.deadline_history || []).length
    };
  });
  const wsRegister = XLSX.utils.json_to_sheet(
    registerRows.length ? registerRows : [{ Info: 'No compliance entries available' }]
  );
  XLSX.utils.book_append_sheet(workbook, wsRegister, 'Compliance Register');

  // Sheet 2: Category Summary
  const catRows = report.categorySummary.map(c => ({
    'Category': c.category,
    'Total': c.total,
    'Completed': c.completed,
    'Active': c.active,
    'Overdue': c.overdue,
    'Blocked (Client Docs)': c.blocked,
    'Awaiting Review': c.awaiting_review,
    'Completion %': `${c.completionPct}%`
  }));
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.json_to_sheet(catRows.length ? catRows : [{ Info: 'No data' }]),
    'Category Summary'
  );

  // Sheet 3: Employee Allocation
  const empRows = report.employeeAllocation.map(e => ({
    'Employee': e.employee,
    'Code': e.code,
    'Total Assigned': e.total,
    'Completed': e.completed,
    'Active / Pending': e.in_progress,
    'Blocked (Client)': e.blocked,
    'Overdue': e.overdue
  }));
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.json_to_sheet(empRows.length ? empRows : [{ Info: 'No data' }]),
    'Employee Allocation'
  );

  // Sheet 4: Client Pending
  const clientRows = report.clientPending.map(cl => ({
    'Client Name': cl.client,
    'Categories': cl.categories,
    'Pending Items': cl.pending,
    'Overdue Items': cl.overdue,
    'Completed Items': cl.completed
  }));
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.json_to_sheet(clientRows.length ? clientRows : [{ Info: 'No pending clients' }]),
    'Client Pending'
  );

  // Sheet 5: Monthly Summary
  const monthRows = report.monthlySummary.map(m => ({
    'Month': m.month,
    'Total Deadlines': m.total,
    'Completed': m.completed,
    'Pending': m.pending,
    'Overdue': m.overdue
  }));
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.json_to_sheet(monthRows.length ? monthRows : [{ Info: 'No data' }]),
    'Monthly Summary'
  );

  const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([excelBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  saveAs(blob, `TOSBS_Compliance_Report_${getTodayISTString()}.xlsx`);
};
