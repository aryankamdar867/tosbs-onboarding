import { AlertTriangle, Clock, CheckCircle2, Info } from 'lucide-react';
import { computeEmployeeWorkloadSummary } from '../utils/workloadHelpers';

/**
 * WorkloadAssignmentBanner
 * Inline advisory preview inside TaskModal & ComplianceCalendarModal.
 * Surfaces selected employee's current active workload & potential overload BEFORE assignment
 * without blocking or auto-reassigning work.
 */
export const WorkloadAssignmentBanner = ({
  employee,
  employeeId,
  employees = [],
  performanceTasks = [],
  excludeTaskId = null,
  newEstimatedHours = null
}) => {
  const targetEmp = employee || employees.find(e => e.id === employeeId);
  if (!targetEmp) return null;

  const filteredTasks = excludeTaskId
    ? (performanceTasks || []).filter(t => t.id !== excludeTaskId)
    : performanceTasks || [];

  const summary = computeEmployeeWorkloadSummary(targetEmp, filteredTasks);
  const lvl = summary.level;
  const parsedNewHours =
    newEstimatedHours !== null && newEstimatedHours !== undefined && newEstimatedHours !== ''
      ? Number(newEstimatedHours)
      : null;
  const projectedHours =
    parsedNewHours !== null && !Number.isNaN(parsedNewHours)
      ? Math.round((summary.knownEstimatedHours + parsedNewHours) * 10) / 10
      : null;

  const potentialOverload =
    lvl.isHigh ||
    summary.activeCount + 1 >= 6 ||
    (projectedHours !== null && projectedHours >= 40);

  return (
    <div style={{
      padding: '0.85rem 1rem',
      borderRadius: '10px',
      backgroundColor: potentialOverload ? '#fef2f2' : lvl.bg,
      border: `1px solid ${potentialOverload ? '#fecaca' : lvl.border}`,
      marginBottom: '1rem',
      fontSize: '0.78rem',
      color: '#0f172a'
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '6px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          {potentialOverload ? (
            <AlertTriangle size={15} color="#dc2626" />
          ) : lvl.hasCapacity ? (
            <CheckCircle2 size={15} color="#059669" />
          ) : (
            <Info size={15} color="#b45309" />
          )}
          <strong style={{ color: '#0f172a', fontSize: '0.8rem' }}>
            Workload Check: {targetEmp.full_name}
          </strong>
        </div>

        <span style={{
          padding: '2px 8px',
          borderRadius: '10px',
          fontSize: '0.7rem',
          fontWeight: 800,
          backgroundColor: potentialOverload ? '#fee2e2' : '#ffffff',
          color: potentialOverload ? '#dc2626' : lvl.color,
          border: `1px solid ${potentialOverload ? '#fca5a5' : lvl.border}`
        }}>
          {potentialOverload && !lvl.isHigh ? 'Near Overload Threshold' : lvl.label}
        </span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(115px, 1fr))', gap: '6px', marginBottom: '6px' }}>
        <div style={{ backgroundColor: '#ffffff', padding: '5px 8px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
          <div style={{ fontSize: '0.66rem', color: '#64748b', fontWeight: 600 }}>Active Tasks</div>
          <div style={{ fontWeight: 800, color: '#0f172a' }}>{summary.activeCount}</div>
        </div>
        <div style={{ backgroundColor: '#ffffff', padding: '5px 8px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
          <div style={{ fontSize: '0.66rem', color: '#64748b', fontWeight: 600 }}>Upcoming (≤7d)</div>
          <div style={{ fontWeight: 800, color: '#0369a1' }}>{summary.upcomingDeadlinesCount}</div>
        </div>
        <div style={{ backgroundColor: '#ffffff', padding: '5px 8px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
          <div style={{ fontSize: '0.66rem', color: '#64748b', fontWeight: 600 }}>Overdue</div>
          <div style={{ fontWeight: 800, color: summary.overdueCount > 0 ? '#dc2626' : '#059669' }}>{summary.overdueCount}</div>
        </div>
        <div style={{ backgroundColor: '#ffffff', padding: '5px 8px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
          <div style={{ fontSize: '0.66rem', color: '#64748b', fontWeight: 600 }}>Est. Hours</div>
          <div style={{ fontWeight: 800, color: '#b45309' }}>
            {summary.tasksWithEstimateCount > 0 ? `${summary.knownEstimatedHours}h` : 'Missing est.'}
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', fontSize: '0.72rem', color: '#475569' }}>
        <span>
          In Progress: <strong>{summary.inProgressCount}</strong> • Review: <strong>{summary.awaitingReviewCount}</strong> • Rework: <strong>{summary.reworkRequiredCount}</strong> • Client Docs: <strong>{summary.waitingClientDocsCount}</strong>
        </span>
        {summary.tasksMissingEstimateCount > 0 && (
          <span style={{ color: '#64748b', fontStyle: 'italic', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
            <Clock size={11} /> {summary.tasksMissingEstimateCount} task(s) missing estimate
          </span>
        )}
      </div>

      {potentialOverload && (
        <div style={{ marginTop: '6px', paddingTop: '6px', borderTop: '1px solid #fecaca', fontSize: '0.73rem', color: '#b91c1c', fontWeight: 600 }}>
          Heads up: Assigning this task places {targetEmp.full_name} at {summary.activeCount + 1} active tasks{projectedHours !== null ? ` (~${projectedHours}h est.)` : ''}. Please review capacity or proceed if priority requires.
        </div>
      )}
    </div>
  );
};

export default WorkloadAssignmentBanner;
