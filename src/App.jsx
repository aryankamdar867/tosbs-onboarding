import React, { useState, useEffect, useRef } from 'react';
import * as XLSX from "xlsx";
import supabase from './lib/supabaseClient';
import LineChart from './components/LineChart';
import DigiLockerModal from './components/DigiLockerModal';
import OfferLetterModal from './components/OfferLetterModal';
import OfferLetterDocument from './components/OfferLetterDocument';
import ExitLetterModal from './components/ExitLetterModal';
import RelievingLetterDocument from './components/RelievingLetterDocument';
import ExperienceLetterDocument from './components/ExperienceLetterDocument';
import PayslipModal from './components/PayslipModal';
import TaskModal from './components/TaskModal';
import ScorecardModal from './components/ScorecardModal';
import ScorecardDocument from './components/ScorecardDocument';
import PerformanceDashboard from './components/PerformanceDashboard';
import ClientDelayModal from './components/ClientDelayModal';
import ComplianceCalendarModal from './components/ComplianceCalendarModal';
import ComplianceConfigModal from './components/ComplianceConfigModal';
import ReviewModal from './components/ReviewModal';
import MonthlyReportModal from './components/MonthlyReportModal';
import MonthlyReportsView from './components/MonthlyReportsView';
import NotificationCenterModal from './components/NotificationCenterModal';
import WorkloadRadarView from './components/WorkloadRadarView';
import {
  DEFAULT_COMPLIANCE_CATEGORIES,
  DEFAULT_REMINDER_SETTINGS,
  getTodayISTString,
  getEffectiveDeadlineStatus,
  formatDisplayDate,
  mergeCalendarAndTasks
} from './utils/complianceHelpers';
import {
  canReviewTask,
  normalizeTaskReview,
  buildMarkUnderReviewPayload,
  buildLeadReviewDecisionPayload,
  buildReassignReviewerPayload,
  REVIEWABLE_STATUSES,
  isAuthorizedLeadOrAdmin
} from './utils/reviewHelpers';
import {
  NOTIFICATION_EVENTS,
  DEFAULT_NOTIFICATION_PREFS,
  dispatchNotification,
  isNotificationVisibleToActor,
  normalizeNotificationRecord,
  validateNotificationTargetAccess,
  evaluateAllScheduledReminders
} from './utils/notificationHelpers';
import {
  sendResendEmail,
  sendOfferLetterEmail,
  sendRelievingLetterEmail,
  sendExperienceLetterEmail,
  sendResignationAcceptanceEmail
} from './utils/letterEmailService';
import { escapeHtml } from './utils/escapeHtml.js';
import {
  isProfileDeactivated,
  isEmployeeEligibleForAttendanceSheet,
  isEmployeeEligibleForSalarySheet
} from './utils/accountStatus';
import {
  resolveEmployeeCode,
  syncOfferLetterWithEmployee,
  syncExitLetterWithEmployee
} from './utils/letterHelpers';
import {
  establishStaffSupabaseSession,
  establishEmployeeSupabaseSession,
  registerAndClaimInvitedEmployee,
  lookupPortalLoginTarget
} from './utils/authSession';
import {
  computeMonthlyEmployeeReport,
  getPreviousMonthStr,
  getPendingMonthEndAutoMonths,
  canManageMonthlyReports,
  canFinalizeMonthlyReport,
  canAcknowledgeMonthlyReport
} from './utils/monthlyReportHelpers';
import { saveAs } from "file-saver";
import {
  Users, UserCheck, ShieldAlert, Award,
  Plus, Search, Copy, Check, X, Clock, Eye, Trash2,
  LogOut, LayoutDashboard, FileText, CheckCircle2,
  Lock, ArrowRight, MapPin, Building, CreditCard, Bell, CalendarDays, Gift,
  UserMinus, AlertCircle, Calendar, FileCheck, Printer, Download,
  StickyNote, Pin, Tag, Edit3, TrendingUp, Target, CheckSquare, Star, Send,
  Mail, Loader2, History, RotateCcw, BarChart2, Activity
} from 'lucide-react';
// Festival calendar — auto-checked against today's date, no manual entry needed.
// Fixed-date festivals repeat every year. Movable ones (Holi, Eid, Diwali, etc.)
// follow the lunar/lunisolar calendar and must be updated each year — dates below are for 2026.
const FESTIVALS = [
  // Fixed national days
  { month: '01', day: '01', name: "New Year's Day", emoji: '🎊' },
  { month: '01', day: '26', name: 'Republic Day', emoji: '🇮🇳' },
  { month: '08', day: '15', name: 'Independence Day', emoji: '🇮🇳' },
  { month: '10', day: '02', name: 'Gandhi Jayanti', emoji: '🕊️' },
  { month: '12', day: '25', name: 'Christmas', emoji: '🎄' },
  // Movable festivals — 2026 dates
  { month: '03', day: '04', name: 'Holi', emoji: '🎨' },
  { month: '03', day: '21', name: 'Eid al-Fitr', emoji: '🌙' },
  { month: '05', day: '28', name: 'Eid al-Adha', emoji: '🐐' },
  { month: '08', day: '28', name: 'Raksha Bandhan', emoji: '🎗️' },
  { month: '09', day: '14', name: 'Ganesh Chaturthi', emoji: '🐘' },
  { month: '10', day: '19', name: 'Dussehra', emoji: '🏹' },
  { month: '11', day: '06', name: 'Dhanteras', emoji: '🪔' },
  { month: '11', day: '08', name: 'Diwali', emoji: '🪔' },
  { month: '11', day: '10', name: 'Bhai Dooj', emoji: '🎗️' },
];

// Threshold constants for attendance hours & leave allowances
export const HALF_DAY_HOURS = 4;
export const FULL_DAY_HOURS = 8;
export const FREE_LEAVE_DAYS_PER_MONTH = 1.0;
export const SUNDAY_WORK_POLICY = 'none'; // 'comp_off' | 'extra_pay' | 'none'

// Shared IST date helper (UTC + 5:30)
export const istDate = (d = new Date()) =>
  new Date(d.getTime() + 5.5 * 3600 * 1000).toISOString().split('T')[0];

// Default / fallback holidays (Maharashtra + National)
// Dussehra in 2026 is 20 October 2026
export const DEFAULT_HOLIDAYS = [
  { date: '2026-01-01', name: "New Year's Day", is_paid: true, recurring: true },
  { date: '2026-01-26', name: 'Republic Day', is_paid: true, recurring: true },
  { date: '2026-02-19', name: 'Chhatrapati Shivaji Maharaj Jayanti', is_paid: true, recurring: true },
  { date: '2026-03-04', name: 'Holi', is_paid: true, recurring: false },
  { date: '2026-03-20', name: 'Gudi Padwa', is_paid: true, recurring: false },
  { date: '2026-03-21', name: 'Eid al-Fitr', is_paid: true, recurring: false },
  { date: '2026-04-14', name: 'Dr. Babasaheb Ambedkar Jayanti', is_paid: true, recurring: true },
  { date: '2026-05-01', name: 'Maharashtra Day / Labour Day', is_paid: true, recurring: true },
  { date: '2026-05-28', name: 'Eid al-Adha', is_paid: true, recurring: false },
  { date: '2026-08-15', name: 'Independence Day', is_paid: true, recurring: true },
  { date: '2026-08-28', name: 'Raksha Bandhan', is_paid: true, recurring: false },
  { date: '2026-09-14', name: 'Ganesh Chaturthi', is_paid: true, recurring: false },
  { date: '2026-10-02', name: 'Gandhi Jayanti', is_paid: true, recurring: true },
  { date: '2026-10-20', name: 'Dussehra', is_paid: true, recurring: false },
  { date: '2026-11-06', name: 'Dhanteras', is_paid: true, recurring: false },
  { date: '2026-11-08', name: 'Diwali', is_paid: true, recurring: false },
  { date: '2026-11-10', name: 'Bhai Dooj', is_paid: true, recurring: false },
  { date: '2026-12-25', name: 'Christmas', is_paid: true, recurring: true },
];

export const isDateHoliday = (dateStr, holidayList = DEFAULT_HOLIDAYS) => {
  if (!dateStr || !holidayList || !holidayList.length) return false;
  const mmdd = dateStr.slice(5);
  return holidayList.some(h => {
    // Unpaid holidays must NOT be classified as 'H' (treat as normal working day)
    if (h.is_paid === false) return false;
    // Exact full date match
    if (h.date === dateStr) return true;
    // Recurring fixed holiday match
    if (h.recurring && (h.date?.slice(5) === mmdd || (h.month && h.day && `${h.month}-${h.day}` === mmdd))) {
      return true;
    }
    return false;
  });
};

export const getTodaysFestivals = (d = new Date(), holidayList = DEFAULT_HOLIDAYS) => {
  const dateStr = istDate(d);
  const mmdd = dateStr.slice(5);
  return (holidayList || DEFAULT_HOLIDAYS).filter(h => {
    if (h.date === dateStr) return true;
    if (h.recurring && (h.date?.slice(5) === mmdd || (h.month && h.day && `${h.month}-${h.day}` === mmdd))) {
      return true;
    }
    return false;
  });
};

// Paginated Supabase fetch helper
export const fetchAll = async (build) => {
  let from = 0, out = [];
  for (;;) {
    const { data, error } = await build().range(from, from + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
    from += 1000;
  }
  return out;
};

// Shared day classifier for Salary calculation & Attendance Master Sheet export
// Rules, in this order:
// - doj exists and dateStr < doj -> 'NA'
// - if an attendance record exists, check rec.status FIRST (absent->'A', leave->'L', half_day->'HD', holiday->'H', weekly_off->'WO', comp_off->'CO', tour or work_type==='on_tour'->'T', otherwise 'P'). work_type must NEVER override status.
// - no record: Sunday -> 'WO'; festival -> 'H'; approved leave covers date -> 'L'; dateStr >= todayStr -> '' (not counted); otherwise 'A'
export const classifyDay = ({ rec, dateStr, dow, isFestival, onLeave, doj, todayStr }) => {
  // 1. doj exists and dateStr < doj -> 'NA'
  if (doj && dateStr < doj) return 'NA';

  // 2. if an attendance record exists, check rec.status FIRST
  if (rec) {
    const st = (rec.status || '').toLowerCase().trim();
    const wt = (rec.work_type || '').toLowerCase().trim();

    // Sunday with a present record returns 'WO' so it doesn't inflate presentDays and doesn't break sandwich blocks
    if (dow === 0) return 'WO';

    if (st === 'leave' || st === 'l' || wt === 'leave') {
      if (isFestival) return 'H';
      return 'L';
    }

    if (st === 'absent' || st === 'a') return 'A';
    if (st === 'half_day' || st === 'hd') return 'HD';
    if (st === 'holiday' || st === 'h') return 'H';
    if (st === 'weekly_off' || st === 'wo') return 'WO';
    if (st === 'comp_off' || st === 'co') return 'CO';
    if (st === 'tour' || st === 'on_tour' || wt === 'on_tour') return 'T';
    return 'P';
  }

  // 3. no record:
  if (dow === 0) return 'WO';
  if (isFestival) return 'H';
  if (onLeave) return 'L';
  if (dateStr >= todayStr) return '';
  return 'A';
};

const getAnnouncementDates = (ann) => {
  if (!ann) return { startDate: '', endDate: '', cleanMessage: '' };
  let startDate = ann.scheduled_date || ann.start_date || (ann.created_at ? ann.created_at.split('T')[0] : '');
  let endDate = ann.end_date || '';
  let rawMsg = ann.message || '';
  if (!endDate && rawMsg.includes('<!--END_DATE:')) {
    const match = rawMsg.match(/<!--END_DATE:(.*?)-->/);
    if (match) endDate = match[1];
  }
  const cleanMessage = rawMsg.replace(/<!--END_DATE:.*?-->/g, '').trim();
  return { startDate, endDate, cleanMessage };
};

function App() {
  const [currentView, setCurrentView] = useState(() => {
    if (typeof window === 'undefined') return 'splash';
    const p = new URLSearchParams(window.location.search);
    if (p.get('hr') === '1') return 'hr-login';
    if (p.get('perf') === '1' || p.get('pms') === '1' || p.get('performance') === '1') return 'performance-login';
    return 'splash';
  });
  const [inviteToken, setInviteToken] = useState(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('token') || '';
  });
  const [showAnnouncement, setShowAnnouncement] = useState(false);
  const [announcementForm, setAnnouncementForm] = useState({ title: '', message: '', start_date: '', end_date: '', scheduled_date: '', image_url: '' });
  const [announcementImageFile, setAnnouncementImageFile] = useState(null);
  const [announcementSubmitting, setAnnouncementSubmitting] = useState(false);
  const [announcementSuccessMsg, setAnnouncementSuccessMsg] = useState('');
  const [showAnnouncementPopup, setShowAnnouncementPopup] = useState(false);
  const [currentPopupAnnouncement, setCurrentPopupAnnouncement] = useState(null);
  const [announcementFilter, setAnnouncementFilter] = useState('all'); // 'all' | 'active' | 'scheduled' | 'expired'
  const [announcementSearch, setAnnouncementSearch] = useState(''); 
  const [hrUser, setHrUser] = useState(null);
  const [activeEmployee, setActiveEmployee] = useState(null);
  const [employees, setEmployees] = useState([]);
  const [stats, setStats] = useState({ total: 0, completed: 0, pendingVerify: 0, pendingReview: 0 });
  const [hrEmail, setHrEmail] = useState('');
  const [hrPassword, setHrPassword] = useState('');
  const [hrLoginError, setHrLoginError] = useState('');
  const [isAddingEmployee, setIsAddingEmployee] = useState(false);
  const [newEmpName, setNewEmpName] = useState('');
  const [newEmpEmail, setNewEmpEmail] = useState('');
  const [newEmpPersonalEmail, setNewEmpPersonalEmail] = useState('');
  const [newEmpDept, setNewEmpDept] = useState('Engineering');
  const [newEmpDesg, setNewEmpDesg] = useState('Software Engineer');
  const [newEmpTempPassword, setNewEmpTempPassword] = useState('');
  const [newEmpShortCode, setNewEmpShortCode] = useState('');
  const [newEmpPin, setNewEmpPin] = useState('');
  const [generatedInviteLink, setGeneratedInviteLink] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [selectedEmp, setSelectedEmp] = useState(null);
  const [selectedEmpDetails, setSelectedEmpDetails] = useState(null);
  const [selectedEmpVerification, setSelectedEmpVerification] = useState(null);
  const [selectedEmpDocs, setSelectedEmpDocs] = useState([]);
  const [isEditingEmp, setIsEditingEmp] = useState(false);
  const [editEmpForm, setEditEmpForm] = useState({
    position: '', phone_number: '', dob: '', gender: 'Male',
    permanent_address: '', current_address: '', father_name: '', mother_name: '',
    marital_status: 'Single', spouse_name: '', emergency_contact1: '', emergency_contact2: '',
    aadhaar_masked: '', pan_number: '', name_on_aadhaar: '', dob_on_aadhaar: '',
  });
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [regTempPassword, setRegTempPassword] = useState('');
  const [regError, setRegError] = useState('');
  const [declaration, setDeclaration] = useState({
    authenticityInitial: '', conflictType: 'none', conflictDetails: '',
    ndaInitial: '', codeInitial: '', medicalInitial: '', place: '', agreed: false,
  });
  const [empLoginEmail, setEmpLoginEmail] = useState('');
  const [empLoginPassword, setEmpLoginPassword] = useState('');
  const [empLoginError, setEmpLoginError] = useState('');
  // Short code + PIN login
  const [shortCode, setShortCode] = useState('');
  const [shortCodePin, setShortCodePin] = useState('');
  const [shortCodeError, setShortCodeError] = useState('');
  const [shortCodeLoading, setShortCodeLoading] = useState(false);
  const [activeEmpDetails, setActiveEmpDetails] = useState(null);
  const [wizardStep, setWizardStep] = useState(1);
  const [wizardPersonal, setWizardPersonal] = useState({
    phone: '', personalEmail: '', dob: '', dateOfJoining: '', gender: 'Male',
    permanentAddress: '', currentAddress: '', fatherName: '', fatherDob: '',
    motherName: '', motherDob: '', maritalStatus: 'Single', spouseName: '', spouseDob: '',
    numberOfKids: '0', child1Name: '', child1Dob: '', child2Name: '', child2Dob: '',
    emergencyContact1: '', emergencyContact2: '',
  });
  const [educationHistory, setEducationHistory] = useState([{ degree: 'B.Tech Computer Science', institution: 'State Tech University', year: '2018', grade: 'A+' }]);
  const [addressCoords, setAddressCoords] = useState(null);
  const [employmentHistory, setEmploymentHistory] = useState([{ company: 'Innovate Tech Labs', role: 'Junior Web Developer', startDate: '2019-06-01', endDate: '2022-12-31' }]);
  const [locationVerified, setLocationVerified] = useState(false);
  const [locationVerifyStatus, setLocationVerifyStatus] = useState('idle');
  const [addressSuggestions, setAddressSuggestions] = useState([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [addressSearchTimeout, setAddressSearchTimeout] = useState(null);
  const [locationDistance, setLocationDistance] = useState(null);
  const [bankDetails, setBankDetails] = useState({ bankName: '', accountNumber: '', ifscCode: '', branchName: '', uanNumber: '', pfNumber: '' });
  const [digiLockerDetails, setDigiLockerDetails] = useState(null);
  const [isDigiModalOpen, setIsDigiModalOpen] = useState(false);
  const [uploadedDocs, setUploadedDocs] = useState([]);
  const [docUploadState, setDocUploadState] = useState({ photo: null, signature: null, degree: null });
  const [selfieImage, setSelfieImage] = useState(null);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [stream, setStream] = useState(null);
  const videoRef = React.useRef(null);
  const canvasRef = React.useRef(null);
  const [hrSearchQuery, setHrSearchQuery] = useState('');
  const [hrActiveTab, setHrActiveTab] = useState('analytics');

  // Offer Letter State
  const [isOfferLetterModalOpen, setIsOfferLetterModalOpen] = useState(false);
  const [selectedOfferLetterEmployee, setSelectedOfferLetterEmployee] = useState(null);
  const [selectedOfferLetterData, setSelectedOfferLetterData] = useState(null);
  const [isOfferLetterHrMode, setIsOfferLetterHrMode] = useState(false);
  const [offerLetterAutoPrint, setOfferLetterAutoPrint] = useState(false);
  const [offerLettersMap, setOfferLettersMap] = useState({});
  const [myOfferLetter, setMyOfferLetter] = useState(null);
  const [offerLetterSearch, setOfferLetterSearch] = useState('');
  const [offerLetterFilter, setOfferLetterFilter] = useState('new_joiners'); // 'new_joiners' | 'pending' | 'issued' | 'all'

  // Relieving & Experience Letter State
  const [isExitLetterModalOpen, setIsExitLetterModalOpen] = useState(false);
  const [exitLetterType, setExitLetterType] = useState('relieving'); // 'relieving' | 'experience'
  const [selectedExitLetterEmployee, setSelectedExitLetterEmployee] = useState(null);
  const [selectedExitLetterData, setSelectedExitLetterData] = useState(null);
  const [isExitLetterHrMode, setIsExitLetterHrMode] = useState(false);
  const [exitLetterAutoPrint, setExitLetterAutoPrint] = useState(false);
  const [relievingLettersMap, setRelievingLettersMap] = useState({});
  const [experienceLettersMap, setExperienceLettersMap] = useState({});
  const [myRelievingLetter, setMyRelievingLetter] = useState(null);
  const [myExperienceLetter, setMyExperienceLetter] = useState(null);
  const [relievingLetterSearch, setRelievingLetterSearch] = useState('');
  const [relievingLetterFilter, setRelievingLetterFilter] = useState('all'); // 'all' | 'issued' | 'pending' | 'resigned'
  const [experienceLetterSearch, setExperienceLetterSearch] = useState('');
  const [experienceLetterFilter, setExperienceLetterFilter] = useState('all'); // 'all' | 'issued' | 'pending' | 'resigned'
  const [emailSendingMap, setEmailSendingMap] = useState({});

  // Payslip Modal State
  const [isPayslipModalOpen, setIsPayslipModalOpen] = useState(false);
  const [selectedPayslipData, setSelectedPayslipData] = useState({ emp: null, breakdown: null, monthStr: '' });

  // HR Notes State
  const [hrNotes, setHrNotes] = useState([]);
  const [hrNotesLoading, setHrNotesLoading] = useState(false);
  const [hrNotesSearch, setHrNotesSearch] = useState('');
  const [hrNotesCategoryFilter, setHrNotesCategoryFilter] = useState('all');
  const [hrNotesPriorityFilter, setHrNotesPriorityFilter] = useState('all');
  const [showAddNoteModal, setShowAddNoteModal] = useState(false);
  const [editingNote, setEditingNote] = useState(null);
  const [noteForm, setNoteForm] = useState({
    title: '',
    content: '',
    category: 'General',
    employee_id: '',
    priority: 'normal',
    is_pinned: false,
    tags: ''
  });

  // Performance Management System State (Tasks & Scorecards by Ruchi)
  const [performanceTasks, setPerformanceTasks] = useState([]);
  const [performanceLoading, setPerformanceLoading] = useState(false);
  const [performanceFilter, setPerformanceFilter] = useState('all'); // 'all' | 'assigned' | 'in_progress' | 'submitted' | 'completed'
  const [performanceEmployeeFilter, setPerformanceEmployeeFilter] = useState('all');
  const [performanceSearch, setPerformanceSearch] = useState('');
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [taskModalMode, setTaskModalMode] = useState('create'); // 'create' | 'edit' | 'submit'
  const [selectedPerformanceTask, setSelectedPerformanceTask] = useState(null);
  const [isScorecardModalOpen, setIsScorecardModalOpen] = useState(false);
  const [scorecardModalMode, setScorecardModalMode] = useState('view'); // 'view' | 'evaluate'
  const [isClientDelayModalOpen, setIsClientDelayModalOpen] = useState(false);
  const [selectedDelayTask, setSelectedDelayTask] = useState(null);
  const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);
  const [selectedReviewTask, setSelectedReviewTask] = useState(null);
  const [reviewModalInitialTab, setReviewModalInitialTab] = useState('review');
  const [employeeTasks, setEmployeeTasks] = useState([]);
  const [employeePerformanceLoading, setEmployeePerformanceLoading] = useState(false);

  // Phase 4: Monthly Employee Performance Report Cards State
  const [monthlyReports, setMonthlyReports] = useState([]);
  const [monthlyReportsLoading, setMonthlyReportsLoading] = useState(false);
  const [isMonthlyReportModalOpen, setIsMonthlyReportModalOpen] = useState(false);
  const [selectedMonthlyReport, setSelectedMonthlyReport] = useState(null);
  const [monthlyReportAutoPrint, setMonthlyReportAutoPrint] = useState(false);
  const autoMonthEndCheckedRef = useRef('');

  // Compliance Calendar & Deadlines State (Phase 2)
  const [complianceEntries, setComplianceEntries] = useState([]);
  const [complianceConfig, setComplianceConfig] = useState({
    doc_id: null,
    categories: DEFAULT_COMPLIANCE_CATEGORIES,
    reminder_settings: DEFAULT_REMINDER_SETTINGS
  });
  const [leadNotifications, setLeadNotifications] = useState([]);
  const [isComplianceCalendarModalOpen, setIsComplianceCalendarModalOpen] = useState(false);
  const [selectedComplianceEntry, setSelectedComplianceEntry] = useState(null);
  const [calendarDefaultDate, setCalendarDefaultDate] = useState('');
  const [isComplianceConfigModalOpen, setIsComplianceConfigModalOpen] = useState(false);

  // Phase 5: Centralized Notification Centre, Read Tracking & Preferences State
  const [allSystemNotifications, setAllSystemNotifications] = useState([]);
  const [isNotificationCenterOpen, setIsNotificationCenterOpen] = useState(false);
  const [notificationReadMap, setNotificationReadMap] = useState({});
  const [notificationPrefs, setNotificationPrefs] = useState(DEFAULT_NOTIFICATION_PREFS);
  const autoReminderCheckedRef = useRef('');

  // Performance Lead Portal State (Amar, Ruchi, Riya, HR)
  const [leadUser, setLeadUser] = useState(null);
  const [perfEmail, setPerfEmail] = useState('');
  const [perfPassword, setPerfPassword] = useState('');
  const [perfLoginError, setPerfLoginError] = useState('');

  // Attendance state
  const [attendanceTab, setAttendanceTab] = useState('overview');
  const [showWfhOption, setShowWfhOption] = useState(false);
  const [wfhPendingData, setWfhPendingData] = useState(null);
  const [todayAttendance, setTodayAttendance] = useState(null);
  const [attendanceHistory, setAttendanceHistory] = useState([]);
  const [attendancePhoto, setAttendancePhoto] = useState(null);
  const [isAttendanceCameraOpen, setIsAttendanceCameraOpen] = useState(false);
  const [attendanceStream, setAttendanceStream] = useState(null);
  const [attendanceLoading, setAttendanceLoading] = useState(false);
  const [attendanceError, setAttendanceError] = useState('');
  const attendanceVideoRef = React.useRef(null);
  const attendanceCanvasRef = React.useRef(null);
  const [isMarkingManual, setIsMarkingManual] = useState(false);
  const [manualAttendance, setManualAttendance] = useState({ employeeId: '', date: istDate(), status: 'present', work_type: 'office', note: '' });
  const [hrAttendanceDate, setHrAttendanceDate] = useState(istDate());
  const [hrAttendanceData, setHrAttendanceData] = useState([]);
  const [viewingPhotoModal, setViewingPhotoModal] = useState(null);
  const [hrAttendanceEmployee, setHrAttendanceEmployee] = useState('all');

  // Leave state
  const [leaveApplications, setLeaveApplications] = useState([]);
  const [salaryMonth, setSalaryMonth] = useState(istDate().slice(0, 7));
  const [salaryConfig, setSalaryConfig] = useState({ monthly_ctc: 0, overtime_multiplier: 1.5, tds_enabled: false, tds_rate: 2 });
  const [salaryBreakdown, setSalaryBreakdown] = useState(null);
  const [hrSalaryEmployee, setHrSalaryEmployee] = useState('');
  const [salaryLoading, setSalaryLoading] = useState(false);

  // Holidays state (managed in DB holidays table with fallback)
  const [holidays, setHolidays] = useState(DEFAULT_HOLIDAYS);
  const [newHoliday, setNewHoliday] = useState({ from_date: istDate(), to_date: istDate(), name: '', is_paid: true, recurring: false });
  const [holidaySyncing, setHolidaySyncing] = useState(false);

  // Payroll snapshots state (payroll_runs table)
  const [payrollSnapshots, setPayrollSnapshots] = useState({});
  const [isFinalizingPayroll, setIsFinalizingPayroll] = useState(false);
  const [hrLeaveApplications, setHrLeaveApplications] = useState([]);
  const [leaveForm, setLeaveForm] = useState({ leave_type: 'CL', from_date: '', to_date: '', reason: '' });
  const [leaveFormError, setLeaveFormError] = useState('');
  const [leaveSubmitting, setLeaveSubmitting] = useState(false);
  // Reimbursement state
  const [reimbursements, setReimbursements] = useState([]);
  const [hrReimbursements, setHrReimbursements] = useState([]);
  const [reimbForm, setReimbForm] = useState({
    date: istDate(),
    client_name: '',
    work_description: '',
    start_time: '',
    end_time: '',
    expenses: [{ category: 'Travel', description: '', amount: '' }],
    receipt_url: '',
  });
  const [reimbFormError, setReimbFormError] = useState('');
  const [reimbSubmitting, setReimbSubmitting] = useState(false);
  const [reimbReceiptFile, setReimbReceiptFile] = useState(null);

  // Notifications & Wishes state
  const [celebrations, setCelebrations] = useState([]);
  const [sentWishesToday, setSentWishesToday] = useState([]);
  const [wishesReceived, setWishesReceived] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [festivalsToday, setFestivalsToday] = useState([]);

  // Resignation state
  const [hrResignations, setHrResignations] = useState([]);
  const [myResignation, setMyResignation] = useState(null);
  const [resignationForm, setResignationForm] = useState({ reason: '', requested_last_day: '', notes: '' });
  const [resignationSubmitting, setResignationSubmitting] = useState(false);
  const [resignationError, setResignationError] = useState('');
  const [hrResignFilter, setHrResignFilter] = useState('all');
  const [hrResignActions, setHrResignActions] = useState({});

  const isEmployeeDeactivated = (profile) => {
    if (!profile) return false;
    const latestRes = (hrResignations || []).find(r => r.employee_id === profile.id) || null;
    return isProfileDeactivated(profile, latestRes);
  };

  const verifyActiveAccountBeforeLogin = async (profile) => {
    if (!profile) return { blocked: false };
    if (isProfileDeactivated(profile)) {
      return {
        blocked: true,
        message: 'Your employee account has been deactivated. Please contact HR for assistance.'
      };
    }

    try {
      const { data: latestRes } = await supabase
        .from('resignations')
        .select('id, status, notice_end_date')
        .eq('employee_id', profile.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (latestRes) {
        if (latestRes.status === 'deactivated') {
          return {
            blocked: true,
            message: 'Your account has been deactivated as your notice period and offboarding are complete. Please contact HR for assistance.'
          };
        }

        // Enforce 5-day post-notice auto-deactivation at login time too
        if ((latestRes.status === 'notice_period' || latestRes.status === 'approved') && latestRes.notice_end_date) {
          const endD = new Date(latestRes.notice_end_date);
          const autoDeactD = new Date(endD);
          autoDeactD.setDate(autoDeactD.getDate() + 5);
          if (istDate() >= istDate(autoDeactD)) {
            await supabase.from('resignations').update({ status: 'deactivated', deactivated_at: new Date().toISOString() }).eq('id', latestRes.id);
            await supabase.from('profiles').update({ status: 'resigned' }).eq('id', profile.id);
            return {
              blocked: true,
              message: 'Your notice period has completed and your account has been deactivated. Thank you for your service at TOSBS.'
            };
          }
        }
      }
    } catch (e) {
      console.warn('Could not verify resignation deactivation state during login:', e);
    }

    return { blocked: false };
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);

    // Handle DigiLocker OAuth callback first (preserves same-tab employee session for RLS upsert)
    const code = params.get('code');
    const state = params.get('state');
    if (code && state) {
      handleDigiLockerCallback(code, state);
      return;
    }

    // Explicit login routes must always land on login screens and never be bypassed by cached tokens
    if (params.get('hr') === '1' || params.get('perf') === '1' || params.get('pms') === '1' || params.get('performance') === '1') {
      Promise.resolve(supabase.auth?.signOut({ scope: 'local' })).catch(() => {});
      return;
    }

    // Handle invite token
    const token = params.get('token');
    if (token) {
      validateInviteToken(token);
      return;
    }

    let cancelled = false;
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (cancelled || !session) return;

      // Derive trusted role strictly from server-side portal_role_assignments / profiles RPC (never user_metadata)
      let serverSession = null;
      try {
        const { data: rpcRows, error: rpcErr } = await supabase.rpc('get_my_portal_role');
        if (!rpcErr) {
          serverSession = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
        }
      } catch (err) {
        console.warn('Portal role lookup skipped:', err);
      }

      if (cancelled) return;
      const role = String(serverSession?.portal_role || '').toLowerCase();

      // Security requirement: NEVER auto-login into HR/Admin portal when the web app opens.
      // Clear any cached HR/admin session so users always authenticate explicitly via the HR login form.
      if (role === 'hr' || role === 'admin') {
        setHrUser(null);
        setLeadUser(null);
        setCurrentView('splash');
        try {
          sessionStorage.clear();
          Object.keys(localStorage).forEach(key => {
            if (key && key.startsWith('sb-') && key.includes('-auth-token')) {
              localStorage.removeItem(key);
            }
          });
          await supabase.auth.signOut({ scope: 'local' });
        } catch (err) {
          console.warn('HR session cleanup warning:', err);
        }
        return;
      }

      if (['lead_amar', 'lead_ruchi', 'lead_riya', 'lead_hr'].includes(role)) {
        const idMap = { lead_amar: 'amar', lead_ruchi: 'ruchi', lead_riya: 'riya', lead_hr: 'hr' };
        setLeadUser({
          id: idMap[role] || 'lead',
          username: idMap[role] || 'lead',
          name: serverSession?.display_name || 'Task Lead',
          role
        });
        setCurrentView('performance-dashboard');
        loadPerformanceData();
        loadComplianceData();
        loadMonthlyReports();
        loadEmployees();
      } else if (serverSession?.profile_id) {
        const { data } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', serverSession.profile_id)
          .maybeSingle();
        if (cancelled) return;
        if (data) {
          const blockCheck = await verifyActiveAccountBeforeLogin(data);
          if (blockCheck.blocked) {
            await supabase.auth.signOut({ scope: 'local' });
            alert(blockCheck.message);
            return;
          }
          if (['digilocker_verified', 'approved'].includes(data.status)) {
            setActiveEmployee(data);
            loadActiveEmployeeDetails(data.id);
            setCurrentView('employee-status');
            loadTodayAttendance(data.id);
            loadAttendanceHistory(data.id);
            loadEmployeeLeaves(data.id);
            loadCelebrationsAndNotifications(data.id);
            loadEmployeeResignation(data.id);
            loadEmployeePerformanceData(data.id);
          }
        }
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const loadEmployees = async () => {
    try {
      const { data, error } = await supabase.from('profiles').select('*').order('created_at', { ascending: false });
      if (error) throw error;
      const filtered = (data || []).filter(e => e.role !== 'announcement' && e.status !== 'announcement');
      setEmployees(filtered);
      const total = filtered.length;
      const completed = filtered.filter(e => e.status === 'approved').length;
      const pendingVerify = filtered.filter(e => e.status === 'registered' || e.status === 'details_filled').length;
      const pendingReview = filtered.filter(e => e.status === 'digilocker_verified').length;
      setStats({ total, completed, pendingVerify, pendingReview });
    } catch (err) { console.error('Error loading employees:', err); }
  };

  useEffect(() => {
    loadHolidays();
    loadPayrollSnapshots();
  }, []);

  useEffect(() => { if (hrUser) { loadEmployees(); loadHrResignations(); loadAllOfferLetters(); loadAllExitLetters(); loadHrNotes(); loadPerformanceData(); loadComplianceData(); loadMonthlyReports(); loadHrCelebrations(); loadHolidays(); loadPayrollSnapshots(); } }, [hrUser]);

  useEffect(() => {
    if (activeEmployee?.id) {
      loadEmployeeOfferLetter(activeEmployee.id);
      loadEmployeeExitLetters(activeEmployee.id);
      loadEmployeePerformanceData(activeEmployee.id);
      loadMonthlyReports(activeEmployee.id);
    }
  }, [activeEmployee?.id]);

  // Phase 4: Automatic month-end Draft report generation (runs once per authorized session when data finishes loading)
  useEffect(() => {
    const actor = leadUser || hrUser;
    if (!actor || !canManageMonthlyReports(actor)) return;
    if (performanceLoading || monthlyReportsLoading) return;
    if (!employees || employees.length === 0) return;

    const sessionKey = `${actor.email || actor.name}_${getPendingMonthEndAutoMonths().join(',')}`;
    if (autoMonthEndCheckedRef.current === sessionKey) return;

    const timer = setTimeout(() => {
      if (autoMonthEndCheckedRef.current === sessionKey) return;
      autoMonthEndCheckedRef.current = sessionKey;
      handleRunAutoMonthEndReports({ silent: true });
    }, 900);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadUser, hrUser, employees.length, performanceLoading, monthlyReportsLoading]);

  // Phase 5: Load unified notifications & per-user preferences
  const getNotificationActorKey = (actor) => {
    if (!actor) return 'anon';
    return String(actor.id || actor.email || actor.name || 'anon').toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  };

  const getUnreadCountForActor = (actor) => {
    if (!actor) return 0;
    const relevantTasks = actor.id === activeEmployee?.id && !leadUser && !hrUser ? employeeTasks : performanceTasks;
    return (allSystemNotifications || []).filter(raw => {
      if (!raw || raw.is_announcement) return false;
      if (!isNotificationVisibleToActor(raw, actor, relevantTasks)) return false;
      const norm = normalizeNotificationRecord(raw, notificationReadMap);
      return Boolean(norm && !norm.is_read);
    }).length;
  };

  const loadPhase5NotificationsAndPrefs = async (actorOverride = null) => {
    const actor = actorOverride || leadUser || hrUser || activeEmployee;
    if (!actor) return [];

    const actorKey = getNotificationActorKey(actor);
    try {
      const cachedReads = localStorage.getItem(`tosbs_p5_reads_${actorKey}`);
      if (cachedReads) setNotificationReadMap(JSON.parse(cachedReads));
    } catch {}

    try {
      const cachedPrefs = localStorage.getItem(`tosbs_p5_prefs_${actorKey}`);
      if (cachedPrefs) {
        setNotificationPrefs({ ...DEFAULT_NOTIFICATION_PREFS, ...JSON.parse(cachedPrefs) });
      }
    } catch {}

    try {
      const { data: notifsData, error: notifsErr } = await supabase
        .from('notifications')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);

      if (!notifsErr && Array.isArray(notifsData)) {
        setAllSystemNotifications(notifsData);
        setLeadNotifications(notifsData.filter(n => !n.is_announcement));
      }

      // Load user preferences stored in employee_documents
      const { data: prefDocs } = await supabase
        .from('employee_documents')
        .select('*')
        .eq('document_type', 'notification_preferences')
        .order('uploaded_at', { ascending: false })
        .limit(30);

      if (Array.isArray(prefDocs)) {
        const matched = prefDocs.find(d => {
          try {
            const p = typeof d.file_url === 'string' && d.file_url.startsWith('{') ? JSON.parse(d.file_url) : {};
            return p.actor_key === actorKey;
          } catch {
            return false;
          }
        });
        if (matched) {
          const parsed = JSON.parse(matched.file_url);
          if (parsed.prefs) {
            setNotificationPrefs({ ...DEFAULT_NOTIFICATION_PREFS, ...parsed.prefs });
          }
        }
      }

      return notifsData || [];
    } catch (err) {
      console.error('Error loading Phase 5 notifications:', err);
      return [];
    }
  };

  useEffect(() => {
    const actor = leadUser || hrUser || activeEmployee;
    if (!actor) return;
    loadPhase5NotificationsAndPrefs(actor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadUser?.name, hrUser?.email, activeEmployee?.id]);

  // Phase 5: Sync reminders idempotently once per manager session when tasks/config settle
  useEffect(() => {
    const actor = leadUser || hrUser;
    if (!actor || performanceLoading) return;
    if (!performanceTasks || performanceTasks.length === 0) return;
    const key = `${getNotificationActorKey(actor)}_${getTodayISTString()}`;
    if (autoReminderCheckedRef.current === key) return;

    const timer = setTimeout(() => {
      if (autoReminderCheckedRef.current === key) return;
      autoReminderCheckedRef.current = key;
      handleRunComplianceReminderCheck({ silent: true });
    }, 1200);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadUser, hrUser, performanceTasks.length, performanceLoading]);

  const handleMarkNotificationRead = async (notif) => {
    if (!notif?.id) return;
    const actor = leadUser || hrUser || activeEmployee;
    const actorKey = getNotificationActorKey(actor);
    const now = new Date().toISOString();

    setNotificationReadMap(prev => {
      const next = { ...prev, [notif.id]: now };
      try {
        localStorage.setItem(`tosbs_p5_reads_${actorKey}`, JSON.stringify(next));
      } catch {}
      return next;
    });

    setAllSystemNotifications(prev =>
      prev.map(n => (n.id === notif.id ? { ...n, is_read: true, read_at: n.read_at || now } : n))
    );
    setNotifications(prev =>
      prev.map(n => (n.id === notif.id ? { ...n, is_read: true, read_at: n.read_at || now } : n))
    );
    setLeadNotifications(prev =>
      prev.map(n => (n.id === notif.id ? { ...n, is_read: true, read_at: n.read_at || now } : n))
    );

    try {
      await supabase
        .from('notifications')
        .update({ is_read: true, read_at: now, read_by_actor: actor?.name || actor?.full_name || actorKey })
        .eq('id', notif.id);
    } catch {
      // Safe fallback if SQL migration columns are not applied yet
    }
  };

  const handleMarkAllNotificationsRead = async (scopedList = []) => {
    const actor = leadUser || hrUser || activeEmployee;
    const actorKey = getNotificationActorKey(actor);
    const now = new Date().toISOString();
    const unreadIds = (scopedList || []).filter(n => !n.is_read && n.id).map(n => n.id);
    if (unreadIds.length === 0) return;

    setNotificationReadMap(prev => {
      const next = { ...prev };
      for (const id of unreadIds) next[id] = now;
      try {
        localStorage.setItem(`tosbs_p5_reads_${actorKey}`, JSON.stringify(next));
      } catch {}
      return next;
    });

    const idSet = new Set(unreadIds);
    const patchFn = list => list.map(n => (idSet.has(n.id) ? { ...n, is_read: true, read_at: n.read_at || now } : n));
    setAllSystemNotifications(patchFn);
    setNotifications(patchFn);
    setLeadNotifications(patchFn);

    try {
      await supabase
        .from('notifications')
        .update({ is_read: true, read_at: now, read_by_actor: actor?.name || actor?.full_name || actorKey })
        .in('id', unreadIds);
    } catch {
      // Safe fallback
    }
  };

  const handleSaveNotificationPrefs = async (newPrefs) => {
    const actor = leadUser || hrUser || activeEmployee;
    if (!actor) throw new Error('No signed-in user session.');
    const actorKey = getNotificationActorKey(actor);
    const mergedPrefs = { ...DEFAULT_NOTIFICATION_PREFS, ...(newPrefs || {}) };
    setNotificationPrefs(mergedPrefs);

    try {
      localStorage.setItem(`tosbs_p5_prefs_${actorKey}`, JSON.stringify(mergedPrefs));
    } catch {}

    const anchorEmpId = activeEmployee?.id || employees?.[0]?.id;
    if (!anchorEmpId) return;

    const now = new Date().toISOString();
    const docPayload = { actor_key: actorKey, prefs: mergedPrefs, updated_at: now };

    const { data: existingDocs } = await supabase
      .from('employee_documents')
      .select('*')
      .eq('document_type', 'notification_preferences')
      .order('uploaded_at', { ascending: false })
      .limit(30);

    const existingDoc = (existingDocs || []).find(d => {
      try {
        const p = typeof d.file_url === 'string' && d.file_url.startsWith('{') ? JSON.parse(d.file_url) : {};
        return p.actor_key === actorKey;
      } catch {
        return false;
      }
    });

    if (existingDoc) {
      await supabase
        .from('employee_documents')
        .update({ file_url: JSON.stringify(docPayload), uploaded_at: now })
        .eq('id', existingDoc.id);
    } else {
      await supabase.from('employee_documents').insert([
        {
          employee_id: anchorEmpId,
          document_type: 'notification_preferences',
          file_name: `TOSBS_Notif_Prefs_${actorKey}.json`,
          file_url: JSON.stringify(docPayload),
          uploaded_at: now
        }
      ]);
    }
  };

  const handleNavigateFromNotification = async (rawNotif) => {
    const actor = leadUser || hrUser || activeEmployee;
    const access = validateNotificationTargetAccess(rawNotif, actor, {
      tasks: activeEmployee ? employeeTasks : performanceTasks,
      monthlyReports
    });
    if (!access.allowed) {
      alert(access.reason || 'You do not have permission to access this item.');
      return;
    }

    setIsNotificationCenterOpen(false);

    if (access.targetType === 'monthly_report') {
      if (hrUser && !leadUser) {
        setHrActiveTab('monthly-reports');
      }
      if (access.report) {
        handleOpenMonthlyReportModal(access.report, false);
      } else if (activeEmployee) {
        setAttendanceTab('performance');
      }
      return;
    }

    if (activeEmployee && !leadUser && !hrUser) {
      setAttendanceTab('performance');
      if (access.task) {
        if (access.task.status === 'rework_required') {
          setSelectedPerformanceTask(access.task);
          setTaskModalMode('submit');
          setIsTaskModalOpen(true);
        } else if (access.task.status === 'waiting_client_docs') {
          setSelectedDelayTask(access.task);
          setIsClientDelayModalOpen(true);
        } else if (access.task.scorecard) {
          setSelectedPerformanceTask(access.task);
          setScorecardModalMode('view');
          setIsScorecardModalOpen(true);
        }
      }
      return;
    }

    if (hrUser && !leadUser) {
      setCurrentView('performance-dashboard');
      setLeadUser(hrUser);
    }

    if (access.task) {
      if (REVIEWABLE_STATUSES.includes(access.task.status)) {
        setSelectedReviewTask(access.task);
        setReviewModalInitialTab('review');
        setIsReviewModalOpen(true);
      } else if (access.task.status === 'waiting_client_docs') {
        setSelectedDelayTask(access.task);
        setIsClientDelayModalOpen(true);
      } else {
        setSelectedPerformanceTask(access.task);
        setTaskModalMode('edit');
        setIsTaskModalOpen(true);
      }
    }
  };

  const validateInviteToken = async (tokenInput) => {
    if (!tokenInput) return;
    let cleanToken = tokenInput.trim();
    if (cleanToken.includes('?token=')) {
      try { const u = new URLSearchParams(cleanToken.substring(cleanToken.indexOf('?'))); cleanToken = u.get('token') || cleanToken; } catch (e) {}
    } else if (cleanToken.includes('token=')) {
      cleanToken = cleanToken.split('token=')[1]?.split('&')[0] || cleanToken;
    }
    setRegError('');
    try {
      // Minimal pre-login RPC: never reads profiles anonymously and never returns passwords/PINs/secrets
      const { data: rows, error: rpcErr } = await supabase.rpc('validate_portal_invite_token', {
        p_token: cleanToken
      });
      if (rpcErr) throw rpcErr;

      const inv = Array.isArray(rows) ? rows[0] : rows;
      if (!inv || !inv.profile_id) {
        setRegError('Invalid or expired Short Code / Invite Token. Please check with HR.');
        return;
      }

      const profile = {
        id: inv.profile_id,
        email: inv.email,
        full_name: inv.full_name,
        position: inv.position,
        status: inv.status,
        invite_token: cleanToken
      };

      const blockCheck = await verifyActiveAccountBeforeLogin(profile);
      if (blockCheck.blocked) {
        setRegError(blockCheck.message);
        return;
      }

      if (profile.status !== 'invited') {
        setRegError('This invitation has already been claimed. Please sign in using your email and password.');
        setCurrentView('employee-login');
        return;
      }

      if (inv.invite_expired) {
        setRegError('This invitation token has expired. Please contact HR for a new invite.');
        return;
      }

      setActiveEmployee(profile);
      setCurrentView('employee-register');
    } catch (err) {
      console.error('Error validating token:', err);
      setRegError('Failed to validate code. Please try again.');
    }
  };
  const handlePerformanceLogin = async (e) => {
    e.preventDefault();
    setPerfLoginError('');
    const userClean = (perfEmail || '').trim().toLowerCase();
    const passClean = (perfPassword || '').trim();
    if (!userClean || !passClean) {
      setPerfLoginError('Please enter your email/username and password.');
      return;
    }

    try {
      const staff = await establishStaffSupabaseSession(supabase, {
        emailOrUsername: userClean,
        password: passClean,
        portalScope: 'performance'
      });

      const idMap = { lead_amar: 'amar', lead_ruchi: 'ruchi', lead_riya: 'riya', lead_hr: 'hr', hr: 'hr', admin: 'hr' };
      const titleMap = {
        lead_amar: 'Task Lead (Amar)',
        lead_ruchi: 'Task Lead (Ruchi)',
        lead_riya: 'Task Lead (Riya)',
        lead_hr: 'HR / Task Lead',
        hr: 'HR / Task Lead',
        admin: 'HR / Task Lead'
      };
      setLeadUser({
        id: idMap[staff.portalRole] || staff.user.id,
        username: idMap[staff.portalRole] || staff.user.email,
        name: staff.displayName,
        role: staff.portalRole,
        title: titleMap[staff.portalRole] || 'Task Lead',
        avatar: String(staff.displayName || 'TL').slice(0, 2).toUpperCase()
      });
      setPerfLoginError('');
      setCurrentView('performance-dashboard');
      loadPerformanceData();
      loadComplianceData();
      loadMonthlyReports();
      loadEmployees();
    } catch (authErr) {
      console.error('Lead Auth Session error:', authErr);
      setPerfLoginError(authErr.message || 'Invalid credentials or missing Lead role assignment.');
    }
  };

  const handleHrLogin = async (e) => {
    e.preventDefault();
    setHrLoginError('');
    const emailClean = (hrEmail || '').trim().toLowerCase();
    const passClean = (hrPassword || '').trim();

    if (!emailClean || !passClean) {
      setHrLoginError('Please enter your HR email/username and password.');
      return;
    }

    try {
      const staff = await establishStaffSupabaseSession(supabase, {
        emailOrUsername: emailClean,
        password: passClean,
        portalScope: 'hr'
      });

      setHrUser({
        email: staff.user.email || 'hr@tosbs.com',
        name: staff.displayName || 'HR Admin',
        role: staff.portalRole
      });
      setHrLoginError('');
      setCurrentView('hr-dashboard');
      loadHrCelebrations();
      loadPerformanceData();
      loadMonthlyReports();
    } catch (authErr) {
      console.error('HR Auth Session error:', authErr);
      setHrLoginError(authErr.message || 'Access denied or invalid HR credentials.');
    }
  };

  const handleShortCodeLogin = async () => {
    const code = shortCode.trim().toUpperCase();
    const pin = shortCodePin.trim();
    if (!code || !pin) { setShortCodeError('Please enter both your short code and password.'); return; }
    setShortCodeLoading(true);
    setShortCodeError('');
    try {
      const { data: rows, error: lookupErr } = await supabase.rpc('lookup_portal_login_target', {
        p_identifier: code,
        p_mode: 'short_code'
      });
      if (lookupErr) throw lookupErr;

      const target = Array.isArray(rows) ? rows[0] : rows;
      if (!target || !target.login_email) {
        setShortCodeError('Short code not found. Please check with HR.');
        setShortCodeLoading(false);
        return;
      }

      const authSession = await establishEmployeeSupabaseSession(supabase, {
        email: target.login_email,
        password: pin
      });

      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', authSession.profileId)
        .single();

      if (error || !data) {
        setShortCodeError('Could not load authenticated employee profile.');
        setShortCodeLoading(false);
        return;
      }

      const blockCheck = await verifyActiveAccountBeforeLogin(data);
      if (blockCheck.blocked) {
        await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
        setShortCodeError(blockCheck.message);
        setShortCodeLoading(false);
        return;
      }

      setActiveEmployee(data);

      if (['digilocker_verified', 'approved'].includes(data.status)) {
        loadActiveEmployeeDetails(data.id);
        setCurrentView('employee-status');
        loadTodayAttendance(data.id);
        loadAttendanceHistory(data.id);
        loadEmployeeLeaves(data.id);
        loadCelebrationsAndNotifications(data.id);
        loadEmployeePerformanceData(data.id);
      } else {
        // First-time or mid-wizard employee → go to onboarding wizard
        const { data: details } = await supabase.from('employee_details').select('*').eq('employee_id', data.id).maybeSingle();
        if (details) {
          if (details.education_history) setEducationHistory(details.education_history);
          if (details.employment_history) setEmploymentHistory(details.employment_history);
          setWizardPersonal({
            phone: details.phone_number || '', personalEmail: details.personal_email || '',
            dob: details.dob || '', dateOfJoining: details.date_of_joining || '',
            gender: details.gender || 'Male', permanentAddress: details.permanent_address || '',
            currentAddress: details.current_address || '', fatherName: details.father_name || '',
            fatherDob: details.father_dob || '', motherName: details.mother_name || '',
            motherDob: details.mother_dob || '', maritalStatus: details.marital_status || 'Single',
            spouseName: details.spouse_name || '', spouseDob: details.spouse_dob || '',
            numberOfKids: details.number_of_kids?.toString() || '0',
            child1Name: details.child1_name || '', child1Dob: details.child1_dob || '',
            child2Name: details.child2_name || '', child2Dob: details.child2_dob || '',
            emergencyContact1: details.emergency_contact1 || '', emergencyContact2: details.emergency_contact2 || '',
          });
          if (data.status === 'details_filled') setWizardStep(4);
          else setWizardStep(2);
        }
        setCurrentView('employee-wizard');
      }
    } catch (err) {
      console.error(err);
      setShortCodeError(err?.message || 'Something went wrong. Please try again.');
    }
    setShortCodeLoading(false);
  };

  const handleEmployeeLogin = async (e) => {
  e.preventDefault();
  setEmpLoginError('');
  const cleanEmail = (empLoginEmail || '').trim().toLowerCase();
  const rawPassword = String(empLoginPassword ?? '');
  if (!cleanEmail || !rawPassword.trim()) { setEmpLoginError('Please enter your email and password.'); return; }

  try {
    const loginTarget = await lookupPortalLoginTarget(supabase, {
      identifier: cleanEmail,
      mode: 'email'
    });

    if (!loginTarget) {
      setEmpLoginError('No employee profile matches this email. For Lead or HR login, use the Task Portal or HR Portal.');
      return;
    }

    if (loginTarget.status === 'invited') {
      setEmpLoginError('This account is not activated yet. Enter your Short Code / Invite Token above to complete registration first.');
      return;
    }

    if (['inactive', 'deactivated', 'disabled', 'terminated', 'offboarded', 'resigned'].includes(String(loginTarget.status || '').toLowerCase())) {
      setEmpLoginError('Your account has been deactivated. Please contact HR for assistance.');
      return;
    }

    const authSession = await establishEmployeeSupabaseSession(supabase, {
      email: loginTarget.login_email || cleanEmail,
      password: rawPassword
    });

    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', authSession.profileId)
      .single();

    if (error || !data) { setEmpLoginError(error?.message || 'Unable to load authenticated employee profile.'); return; }
    if (data.status === 'invited') { setEmpLoginError('Please use your invite link to register first.'); return; }

    const blockCheck = await verifyActiveAccountBeforeLogin(data);
    if (blockCheck.blocked) {
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      setEmpLoginError(blockCheck.message);
      return;
    }
    setActiveEmployee(data);
    const { data: details } = await supabase.from('employee_details').select('*').eq('employee_id', data.id).maybeSingle();

    if (details) {
      if (['digilocker_verified', 'approved'].includes(data.status)) {
        loadActiveEmployeeDetails(data.id);
        setCurrentView('employee-status');
        loadTodayAttendance(data.id);
        loadAttendanceHistory(data.id);
        loadEmployeeLeaves(data.id);
        loadCelebrationsAndNotifications(data.id);
        loadEmployeeResignation(data.id);
      } else {
        setWizardPersonal({
          phone: details.phone_number || '', personalEmail: details.personal_email || '', dob: details.dob || '',
          dateOfJoining: details.date_of_joining || '', gender: details.gender || 'Male',
          permanentAddress: details.permanent_address || '', currentAddress: details.current_address || '',
          fatherName: details.father_name || '', fatherDob: details.father_dob || '',
          motherName: details.mother_name || '', motherDob: details.mother_dob || '',
          maritalStatus: details.marital_status || 'Single', spouseName: details.spouse_name || '', spouseDob: details.spouse_dob || '',
          numberOfKids: details.number_of_kids?.toString() || '0',
          child1Name: details.child1_name || '', child1Dob: details.child1_dob || '',
          child2Name: details.child2_name || '', child2Dob: details.child2_dob || '',
          emergencyContact1: details.emergency_contact1 || '', emergencyContact2: details.emergency_contact2 || '',
        });
        if (details.education_history) setEducationHistory(details.education_history);
        if (details.employment_history) setEmploymentHistory(details.employment_history);
        if (details.location_verified != null) {
          setLocationVerified(details.location_verified);
          setLocationVerifyStatus(details.location_verified ? 'success' : 'skipped');
        }
        if (details.location_distance_m) setLocationDistance(details.location_distance_m);
        if (data.status === 'details_filled') setWizardStep(4);
        else setWizardStep(2);
        setCurrentView('employee-wizard');
      }
    } else {
      setCurrentView('employee-wizard');
    }
  } catch (err) {
    console.error(err);
    setEmpLoginError(err?.message || 'Unable to sign in. Please verify your email and password.');
  }
};

  const handleCreateEmployee = async (e) => {
    e.preventDefault();
    if (!hrUser) { alert('Unauthorized: HR Admin access required.'); return; }
    if (!newEmpName || !newEmpEmail) { alert('Please fill in Name and Email.'); return; }
    const generatedUuid = window.crypto.randomUUID().toLowerCase();
    const code = (newEmpShortCode.trim() || `TOSBS${Math.floor(10 + Math.random() * 90)}`).toUpperCase();
    const tempPass = newEmpTempPassword.trim() || 'Welcome@123';
    try {
      const newRecord = {
        id: generatedUuid,
        full_name: newEmpName,
        email: newEmpEmail.trim().toLowerCase(),
        position: `${newEmpDept} - ${newEmpDesg}`,
        role: 'employee',
        status: 'invited',
        short_code: code,
        invite_token: code,
        invite_expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
        temp_password: tempPass,
        created_at: new Date().toISOString(),
      };
      let { error } = await supabase.from('profiles').insert([newRecord]);
      if (error && error.message?.includes('short_code')) {
        // Fallback without short_code column (invite_token stores the short code)
        const recordWithoutShortCode = { ...newRecord };
        delete recordWithoutShortCode.short_code;
        const res = await supabase.from('profiles').insert([recordWithoutShortCode]);
        error = res.error;
      }
      if (error) throw error;
      setGeneratedInviteLink(code);
      setNewEmpName(''); setNewEmpEmail(''); setNewEmpPersonalEmail('');
      setNewEmpShortCode(''); setNewEmpTempPassword('');
      loadEmployees();
    } catch (err) {
      console.error('Error creating employee:', err);
      alert('Failed to create employee. If the short code is already taken, please choose another.');
    }
  };

  const copyInviteLink = () => { navigator.clipboard.writeText(generatedInviteLink); setCopiedLink(true); setTimeout(() => setCopiedLink(false), 2000); };

  const handleDeleteEmployee = async (id, e) => {
    e.stopPropagation();
    if (!hrUser) { alert('Unauthorized: HR Admin access required.'); return; }
    if (window.confirm('Are you sure you want to delete this employee onboarding profile?')) {
      try {
        const { error } = await supabase.from('profiles').delete().eq('id', id);
        if (error) {
          console.error('Error deleting employee:', error);
          alert('Failed to delete employee: ' + error.message);
          return;
        }
        loadEmployees();
        if (selectedEmp?.id === id) setCurrentView('hr-dashboard');
      } catch (err) {
        console.error('Error deleting employee:', err);
        alert('Failed to delete employee: ' + (err.message || 'Unknown error'));
      }
    }
  };

  const loadActiveEmployeeDetails = async (empId) => {
    try {
      const { data: details } = await supabase.from('employee_details').select('*').eq('employee_id', empId).single();
      const { data: verify } = await supabase.from('digilocker_verifications').select('*').eq('employee_id', empId).single();
      const { data: docs } = await supabase.from('employee_documents').select('*').eq('employee_id', empId);
      setActiveEmpDetails({ ...details, digilocker: verify, docs: docs || [] });
    } catch (err) { console.error(err); }
  };

  const handleInspectEmployee = async (emp) => {
    setSelectedEmp(emp); setCurrentView('hr-employee-detail');
    try {
      const { data: details } = await supabase.from('employee_details').select('*').eq('employee_id', emp.id).single();
      setSelectedEmpDetails(details);
      const { data: verify } = await supabase.from('digilocker_verifications').select('*').eq('employee_id', emp.id).single();
      setSelectedEmpVerification(verify);
      const { data: docs } = await supabase.from('employee_documents').select('*').eq('employee_id', emp.id);
      setSelectedEmpDocs(docs || []);
    } catch (err) { console.error('Error loading inspector details:', err); }
  };

  const handlePhotoVerdict = async (id, verdict) => {
    if (!hrUser) { alert('Unauthorized: HR Admin access required.'); return; }
    try {
      await supabase.from('profiles').update({ photo_status: verdict }).eq('id', id);
      setSelectedEmp(prev => prev ? { ...prev, photo_status: verdict } : null);
      alert(verdict === 'photo_approved' ? 'Photo approved successfully.' : 'Photo rejected. Employee will be notified.');
    } catch (err) { console.error(err); }
  };

  const startEditingEmployee = () => {
    setEditEmpForm({
      position: selectedEmp.position || '',
      date_of_joining: selectedEmpDetails?.date_of_joining || '',
      phone_number: selectedEmpDetails?.phone_number || '',
      dob: selectedEmpDetails?.dob || '',
      gender: selectedEmpDetails?.gender || 'Male',
      permanent_address: selectedEmpDetails?.permanent_address || '',
      current_address: selectedEmpDetails?.current_address || '',
      father_name: selectedEmpDetails?.father_name || '',
      mother_name: selectedEmpDetails?.mother_name || '',
      marital_status: selectedEmpDetails?.marital_status || 'Single',
      spouse_name: selectedEmpDetails?.spouse_name || '',
      emergency_contact1: selectedEmpDetails?.emergency_contact1 || '',
      emergency_contact2: selectedEmpDetails?.emergency_contact2 || '',
      aadhaar_masked: selectedEmpVerification?.aadhaar_masked || '',
      pan_number: selectedEmpVerification?.pan_number || '',
      name_on_aadhaar: selectedEmpVerification?.name_on_aadhaar || '',
      dob_on_aadhaar: selectedEmpVerification?.dob_on_aadhaar || '',
    });
    setIsEditingEmp(true);
  };

  const handleSaveEmployeeEdits = async () => {
    if (!hrUser) { alert('Unauthorized: HR Admin access required.'); return; }
    try {
      const { error: err1 } = await supabase.from('profiles').update({ position: editEmpForm.position }).eq('id', selectedEmp.id);
      if (err1) {
        console.error('Error updating profile position:', err1);
        alert('Failed to save profile: ' + err1.message);
        return;
      }

      const { error: err2 } = await supabase.from('employee_details').upsert({
        employee_id: selectedEmp.id,
        date_of_joining: editEmpForm.date_of_joining || null,
        phone_number: editEmpForm.phone_number,
        dob: editEmpForm.dob || null,
        gender: editEmpForm.gender,
        permanent_address: editEmpForm.permanent_address,
        current_address: editEmpForm.current_address,
        father_name: editEmpForm.father_name,
        mother_name: editEmpForm.mother_name,
        marital_status: editEmpForm.marital_status,
        spouse_name: editEmpForm.spouse_name,
        emergency_contact1: editEmpForm.emergency_contact1,
        emergency_contact2: editEmpForm.emergency_contact2,
      }, { onConflict: 'employee_id' });
      if (err2) {
        console.error('Error updating employee details:', err2);
        alert('Failed to save employee details: ' + err2.message);
        return;
      }

      const { error: err3 } = await supabase.from('digilocker_verifications').upsert({
        employee_id: selectedEmp.id,
        aadhaar_masked: editEmpForm.aadhaar_masked,
        pan_number: editEmpForm.pan_number,
        name_on_aadhaar: editEmpForm.name_on_aadhaar,
        dob_on_aadhaar: editEmpForm.dob_on_aadhaar || null,
      }, { onConflict: 'employee_id' });
      if (err3) {
        console.error('Error updating verifications:', err3);
        alert('Failed to save verifications: ' + err3.message);
        return;
      }

      setSelectedEmp(prev => ({ ...prev, position: editEmpForm.position }));
      setIsEditingEmp(false);
      handleInspectEmployee({ ...selectedEmp, position: editEmpForm.position });
      loadEmployees();
      alert('Employee changes saved successfully.');
    } catch (err) {
      console.error('Error saving employee edits:', err);
      alert('Failed to save changes: ' + (err.message || 'Unknown error'));
    }
  };

  const handleApproveOnboarding = async (id) => {
    if (!hrUser) { alert('Unauthorized: HR Admin access required.'); return; }
    try {
      const { error } = await supabase.from('profiles').update({ status: 'approved' }).eq('id', id);
      if (error) {
        console.error('Error approving onboarding profile:', error);
        alert('Failed to approve employee profile: ' + error.message);
        return;
      }
      setSelectedEmp(prev => prev ? { ...prev, status: 'approved' } : null);
      loadEmployees();
      alert('Employee Onboarding Profile has been approved successfully!');
    } catch (err) {
      console.error('Error approving onboarding profile:', err);
      alert('Failed to approve employee profile: ' + (err.message || 'Unknown error'));
    }
  };

  const handleEmployeeRegister = async (e) => {
    e.preventDefault();
    setRegError('');
    if (!regTempPassword && !inviteToken) { setRegError('Please enter your invitation token or temporary password.'); return; }
    if (regPassword !== regConfirmPassword) { setRegError('Passwords do not match.'); return; }
    if (regPassword.length < 6) { setRegError('Password must be at least 6 characters.'); return; }

    try {
      await registerAndClaimInvitedEmployee(supabase, {
        profileId: activeEmployee.id,
        email: activeEmployee.email,
        password: regPassword,
        inviteToken: inviteToken || activeEmployee.invite_token || regTempPassword.trim()
      });

      const { data: claimedProfile, error: profFetchErr } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', activeEmployee.id)
        .single();
      if (profFetchErr) throw profFetchErr;

      setActiveEmployee(claimedProfile);
      setCurrentView('employee-wizard');
    } catch (err) {
      console.error('Registration error:', err);
      setRegError(err.message || 'Something went wrong creating your account. Try again.');
    }
  };

  const addEducationRow = () => setEducationHistory([...educationHistory, { degree: '', institution: '', year: '', grade: '' }]);
  const removeEducationRow = (i) => setEducationHistory(educationHistory.filter((_, idx) => idx !== i));
  const addEmploymentRow = () => setEmploymentHistory([...employmentHistory, { company: '', role: '', startDate: '', endDate: '' }]);
  const removeEmploymentRow = (i) => setEmploymentHistory(employmentHistory.filter((_, idx) => idx !== i));

  const startCamera = async () => {
    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 640, height: 480 } });
      setStream(mediaStream);
      setIsCameraOpen(true);
      setTimeout(() => { if (videoRef.current) videoRef.current.srcObject = mediaStream; }, 100);
    } catch (err) {
      alert('Could not access camera. Please allow camera permission and try again.');
      console.error(err);
    }
  };

  const stopCamera = () => {
    if (stream) { stream.getTracks().forEach(t => t.stop()); setStream(null); }
    setIsCameraOpen(false);
  };

  const captureSelfie = () => {
    if (!videoRef.current || !canvasRef.current) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    setSelfieImage(canvas.toDataURL('image/jpeg', 0.85));
    stopCamera();
  };

  const handleFileUpload = (type, e) => {
    const file = e.target.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onloadend = () => {
      setDocUploadState(prev => ({ ...prev, [type]: file.name }));
      const newDoc = { employee_id: activeEmployee.id, document_type: type, file_name: file.name, file_url: reader.result };
      setUploadedDocs(prev => [...prev.filter(d => d.document_type !== type), newDoc]);
    };
    reader.readAsDataURL(file);
  };

  const geocodeAddress = async (addressString) => {
    const attempts = [
      addressString,
      addressString.replace(/^[^,]+,?\s*/, ''),
      addressString.split(' ').slice(-3).join(' '),
      addressString.split(' ').slice(-2).join(' '),
    ];
    for (const query of attempts) {
      if (!query || query.trim().length < 4) continue;
      try {
        const res = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query.trim())}&format=json&limit=1&countrycodes=in`, { headers: { 'Accept-Language': 'en', 'User-Agent': 'TOSBS-Onboarding/1.0' } });
        const data = await res.json();
        if (data?.length > 0) return { lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon) };
      } catch { continue; }
    }
    return null;
  };

  const searchAddressSuggestions = async (query) => {
    if (!query || query.trim().length < 3) { setAddressSuggestions([]); return; }
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&limit=5&countrycodes=in&addressdetails=1`, { headers: { 'Accept-Language': 'en', 'User-Agent': 'TOSBS-Onboarding/1.0' } });
      const data = await res.json();
      setAddressSuggestions(data || []);
      setShowSuggestions(true);
    } catch { setAddressSuggestions([]); }
  };

  const handleAddressInputChange = (value) => {
    setWizardPersonal(prev => ({ ...prev, currentAddress: value }));
    setAddressCoords(null);
    if (addressSearchTimeout) clearTimeout(addressSearchTimeout);
    setAddressSearchTimeout(setTimeout(() => searchAddressSuggestions(value), 400));
  };

  const selectAddressSuggestion = (suggestion) => {
    setWizardPersonal(prev => ({ ...prev, currentAddress: suggestion.display_name }));
    setAddressCoords({ lat: parseFloat(suggestion.lat), lng: parseFloat(suggestion.lon) });
    setShowSuggestions(false);
    setAddressSuggestions([]);
  };

  const haversineDistance = (a, b) => {
    const R = 6371000, toRad = x => (x * Math.PI) / 180;
    const dLat = toRad(b.lat - a.lat), dLng = toRad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.asin(Math.sqrt(h));
  };

  const handleVerifyLocation = async () => {
    setLocationVerifyStatus('checking');
    if (!wizardPersonal.currentAddress) { alert('No current address found. Go back to Step 1.'); setLocationVerifyStatus('idle'); return; }
    const geocoded = await geocodeAddress(wizardPersonal.currentAddress);
    if (!geocoded) { alert('Could not find your address. Please be more specific.'); setLocationVerifyStatus('failed'); return; }
    setAddressCoords(geocoded);
    if (!navigator.geolocation) { alert('Your browser does not support location access.'); setLocationVerifyStatus('failed'); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const gps = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        const dist = haversineDistance(geocoded, gps);
        setLocationDistance(Math.round(dist));
        if (dist <= 15000) { setLocationVerifyStatus('success'); setLocationVerified(true); }
        else { setLocationVerifyStatus('failed'); setLocationVerified(false); }
      },
      (err) => {
        if (err.code === 1) alert('Location permission denied. Allow location access or use Skip.');
        else if (window.location.protocol !== 'https:') alert('GPS requires HTTPS. Use Skip for localhost testing.');
        setLocationVerifyStatus('failed');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const saveProgressToSupabase = async (step) => {
    if (!activeEmployee?.id) return;
    try {
      if (step >= 1) {
        await supabase.from('employee_details').upsert({
          employee_id: activeEmployee.id,
          phone_number: wizardPersonal.phone, personal_email: wizardPersonal.personalEmail,
          dob: wizardPersonal.dob || null, date_of_joining: wizardPersonal.dateOfJoining || null, gender: wizardPersonal.gender,
          permanent_address: wizardPersonal.permanentAddress, current_address: wizardPersonal.currentAddress,
          father_name: wizardPersonal.fatherName, father_dob: wizardPersonal.fatherDob || null,
          mother_name: wizardPersonal.motherName, mother_dob: wizardPersonal.motherDob || null,
          marital_status: wizardPersonal.maritalStatus, spouse_name: wizardPersonal.spouseName, spouse_dob: wizardPersonal.spouseDob || null,
          number_of_kids: parseInt(wizardPersonal.numberOfKids) || 0,
          child1_name: wizardPersonal.child1Name, child1_dob: wizardPersonal.child1Dob || null,
          child2_name: wizardPersonal.child2Name, child2_dob: wizardPersonal.child2Dob || null,
          emergency_contact1: wizardPersonal.emergencyContact1, emergency_contact2: wizardPersonal.emergencyContact2,
        }, { onConflict: 'employee_id' });
      }
      if (step >= 2) {
        await supabase.from('employee_details').upsert({ employee_id: activeEmployee.id, education_history: educationHistory, employment_history: employmentHistory }, { onConflict: 'employee_id' });
      }
      if (step >= 3) {
        await supabase.from('employee_details').upsert({ employee_id: activeEmployee.id, location_verified: locationVerified, location_distance_m: locationDistance }, { onConflict: 'employee_id' });
      }
      if (step >= 4 && digiLockerDetails) {
        await supabase.from('digilocker_verifications').upsert({
          employee_id: activeEmployee.id, aadhaar_masked: digiLockerDetails.aadhaarMasked, pan_number: digiLockerDetails.panNumber,
          name_on_aadhaar: digiLockerDetails.nameOnAadhaar, dob_on_aadhaar: digiLockerDetails.dobOnAadhaar, gender_on_aadhaar: digiLockerDetails.genderOnAadhaar,
        }, { onConflict: 'employee_id' });
      }
      const statusMap = { 1: 'registered', 2: 'registered', 3: 'details_filled', 4: 'details_filled', 5: 'digilocker_verified' };
      await supabase.from('profiles').update({ status: statusMap[step] || 'registered' }).eq('id', activeEmployee.id);
      setActiveEmployee(prev => ({ ...prev, status: statusMap[step] || 'registered' }));
    } catch (err) { console.error('Error saving progress:', err); }
  };

  const handleDigiLockerCallback = async (code, state) => {
    try {
      const savedEmployeeId = sessionStorage.getItem('digilocker_employee_id');
      if (!savedEmployeeId) { setCurrentView('splash'); return; }
      const { data: empData } = await supabase.from('profiles').select('*').eq('id', savedEmployeeId).single();
      if (empData) setActiveEmployee(empData);

      const res = await fetch(`${import.meta.env.VITE_SUPABASE_FUNCTIONS_URL}/digilocker-token`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code })
      });
      const data = await res.json();
      if (data.error) { alert('DigiLocker verification failed: ' + data.error); setCurrentView('employee-wizard'); return; }

      const user = data.user || {};
      const verifiedDetails = {
        aadhaarMasked: user.masked_aadhaar || user.sub?.slice(-4).padStart(12, 'X') || 'XXXX-XXXX-XXXX',
        panNumber: user.pan || '', nameOnAadhaar: user.name || user.given_name || '',
        dobOnAadhaar: user.birthdate || '', genderOnAadhaar: user.gender || '', verifiedAt: new Date().toISOString(),
      };
      await supabase.from('digilocker_verifications').upsert({
        employee_id: savedEmployeeId, aadhaar_masked: verifiedDetails.aadhaarMasked, pan_number: verifiedDetails.panNumber,
        name_on_aadhaar: verifiedDetails.nameOnAadhaar, dob_on_aadhaar: verifiedDetails.dobOnAadhaar, gender_on_aadhaar: verifiedDetails.genderOnAadhaar,
      }, { onConflict: 'employee_id' });

      window.history.replaceState({}, '', window.location.pathname);
      sessionStorage.removeItem('digilocker_employee_id');
      setDigiLockerDetails(verifiedDetails);
      setWizardStep(5);
      setCurrentView('employee-wizard');
    } catch (err) {
      console.error('DigiLocker callback error:', err);
      setCurrentView('splash');
    }
  };

  const startAttendanceCamera = async () => {
    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 640, height: 480 } });
      setAttendanceStream(mediaStream);
      setIsAttendanceCameraOpen(true);
      setTimeout(() => { if (attendanceVideoRef.current) attendanceVideoRef.current.srcObject = mediaStream; }, 100);
    } catch (err) { setAttendanceError('Could not access camera. Please allow camera permission.'); }
  };

  const stopAttendanceCamera = () => {
    if (attendanceStream) { attendanceStream.getTracks().forEach(t => t.stop()); setAttendanceStream(null); }
    setIsAttendanceCameraOpen(false);
  };

  const captureAttendancePhoto = () => {
    if (!attendanceVideoRef.current || !attendanceCanvasRef.current) return;
    const video = attendanceVideoRef.current;
    const canvas = attendanceCanvasRef.current;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    setAttendancePhoto(canvas.toDataURL('image/jpeg', 0.85));
    stopAttendanceCamera();
  };

  const stopAllCameras = () => {
    try {
      if (stream) {
        stream.getTracks().forEach(t => t.stop());
        setStream(null);
      }
      setIsCameraOpen(false);
    } catch (e) {}
    try {
      if (attendanceStream) {
        attendanceStream.getTracks().forEach(t => t.stop());
        setAttendanceStream(null);
      }
      setIsAttendanceCameraOpen(false);
    } catch (e) {}
    try {
      if (videoRef.current && videoRef.current.srcObject) {
        const s = videoRef.current.srcObject;
        if (s && s.getTracks) s.getTracks().forEach(t => t.stop());
        videoRef.current.srcObject = null;
      }
    } catch (e) {}
    try {
      if (attendanceVideoRef.current && attendanceVideoRef.current.srcObject) {
        const s = attendanceVideoRef.current.srcObject;
        if (s && s.getTracks) s.getTracks().forEach(t => t.stop());
        attendanceVideoRef.current.srcObject = null;
      }
    } catch (e) {}
  };

  const handleEmployeeLogout = () => {
    // Stop camera streams
    stopAllCameras();

    // 1. Reset all session-scoped state first
    setActiveEmployee(null);
    setHrUser(null);
    setLeadUser(null);
    setActiveEmpDetails(null);
    setTodayAttendance(null);
    setAttendanceHistory([]);
    setLeaveApplications([]);
    setSalaryBreakdown(null);
    setMyOfferLetter(null);
    setMyRelievingLetter(null);
    setMyExperienceLetter(null);
    setMyResignation(null);
    setEmployeeTasks([]);
    setNotifications([]);
    setCelebrations([]);
    setWishesReceived([]);
    setAttendanceTab('overview');

    // Reset login form fields
    setEmpLoginEmail('');
    setEmpLoginPassword('');
    setEmpLoginError('');
    setShortCode('');
    setShortCodePin('');
    setShortCodeError('');
    setHrEmail('');
    setHrPassword('');
    setHrLoginError('');
    setPerfEmail('');
    setPerfPassword('');
    setPerfLoginError('');

    setCurrentView('splash');

    try {
      sessionStorage.clear();
    } catch (err) {
      console.error('Error clearing sessionStorage:', err);
    }

    // 2. Remove leftover localStorage keys starting with 'sb-' and ending with '-auth-token'
    try {
      Object.keys(localStorage).forEach(key => {
        if (key && key.startsWith('sb-') && key.endsWith('-auth-token')) {
          localStorage.removeItem(key);
        }
      });
    } catch (err) {
      console.error('Error removing auth tokens from localStorage:', err);
    }

    // 3. Call supabase.auth.signOut({ scope: 'local' }) inside try/catch without blocking UI
    try {
      Promise.resolve(supabase.auth.signOut({ scope: 'local' })).catch(err => {
        console.warn('supabase.auth.signOut error ignored:', err);
      });
    } catch (err) {
      console.warn('supabase.auth.signOut error ignored:', err);
    }
  };

  const handleHrLogout = () => {
    // Stop camera streams
    stopAllCameras();

    // 1. Reset all session-scoped state first
    setHrUser(null);
    setLeadUser(null);
    setActiveEmployee(null);
    setActiveEmpDetails(null);
    setTodayAttendance(null);
    setAttendanceHistory([]);
    setLeaveApplications([]);
    setSalaryBreakdown(null);
    setMyOfferLetter(null);
    setMyRelievingLetter(null);
    setMyExperienceLetter(null);
    setMyResignation(null);
    setEmployeeTasks([]);
    setNotifications([]);
    setCelebrations([]);
    setWishesReceived([]);
    setAttendanceTab('overview');

    // Reset login form fields
    setHrEmail('');
    setHrPassword('');
    setHrLoginError('');
    setEmpLoginEmail('');
    setEmpLoginPassword('');
    setEmpLoginError('');
    setShortCode('');
    setShortCodePin('');
    setShortCodeError('');
    setPerfEmail('');
    setPerfPassword('');
    setPerfLoginError('');

    setCurrentView('splash');

    try {
      sessionStorage.clear();
    } catch (err) {
      console.error('Error clearing sessionStorage:', err);
    }

    // 2. Remove leftover localStorage keys starting with 'sb-' and ending with '-auth-token'
    try {
      Object.keys(localStorage).forEach(key => {
        if (key && key.startsWith('sb-') && key.endsWith('-auth-token')) {
          localStorage.removeItem(key);
        }
      });
    } catch (err) {
      console.error('Error removing auth tokens from localStorage:', err);
    }

    // 3. Call supabase.auth.signOut({ scope: 'local' }) inside try/catch without blocking UI
    try {
      Promise.resolve(supabase.auth.signOut({ scope: 'local' })).catch(err => {
        console.warn('supabase.auth.signOut error ignored:', err);
      });
    } catch (err) {
      console.warn('supabase.auth.signOut error ignored:', err);
    }
  };

  const loadTodayAttendance = async (empId) => {
    try {
      const today = istDate();
      const { data } = await supabase.from('attendance').select('*').eq('employee_id', empId).eq('date', today).maybeSingle();
      setTodayAttendance(data || null);
    } catch { setTodayAttendance(null); }
  };
  const escapeHtml = (str) => {
  if (!str) return '';
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
};

  const loadAttendanceHistory = async (empId) => {
    try {
      const { data, error } = await supabase.from('attendance').select('*').eq('employee_id', empId).order('date', { ascending: false }).limit(30);
      if (error) {
        console.error('Error loading attendance history:', error);
        return;
      }
      setAttendanceHistory(data || []);
    } catch (err) {
      console.error('Error loading attendance history:', err);
    }
  };

  const loadHrAttendance = async () => {
    try {
      console.log('Loading attendance for date:', hrAttendanceDate);
      let query = supabase
        .from('attendance')
        .select('id, employee_id, date, status, work_type, wfh_reason, check_in_time, check_out_time, work_hours, check_in_distance_m, check_out_distance_m, created_at, profiles(id, full_name, email, position, status, role)')
        .eq('date', hrAttendanceDate)
        .order('created_at', { ascending: true });
      if (hrAttendanceEmployee !== 'all') query = query.eq('employee_id', hrAttendanceEmployee);
      const { data, error } = await query;
      if (error) {
        console.error('Error loading HR attendance:', error);
        return;
      }

      // Exclude deactivated/offboarded employee accounts from attendance sheet display
      let resList = hrResignations;
      if (!resList || resList.length === 0) {
        try {
          const { data: resRows } = await supabase
            .from('resignations')
            .select('employee_id, status')
            .eq('status', 'deactivated');
          resList = resRows || [];
        } catch (re) {
          resList = [];
        }
      }
      const resMap = {};
      (resList || []).forEach(r => {
        if (r.employee_id) resMap[r.employee_id] = r;
      });

      const filteredData = (data || []).filter(rec => {
        const prof = rec.profiles || employees.find(e => e.id === rec.employee_id) || { id: rec.employee_id };
        return isEmployeeEligibleForAttendanceSheet(prof, resMap[rec.employee_id]);
      });

      console.log('Attendance data received:', filteredData);
      setHrAttendanceData(filteredData);
   } catch (err) { console.error('Catch error loading HR attendance:', err); }
  };

  const handleViewAttendancePhoto = async (attendanceId, photoType, label) => {
    setViewingPhotoModal({ title: `${label} Photo`, loading: true, url: null });
    try {
      const { data, error } = await supabase
        .from('attendance')
        .select(photoType)
        .eq('id', attendanceId)
        .single();
      if (error || !data || !data[photoType]) {
        alert('Photo not available for this record.');
        setViewingPhotoModal(null);
        return;
      }
      setViewingPhotoModal({ title: `${label} Photo`, loading: false, url: data[photoType] });
    } catch (err) {
      console.error(err);
      alert('Failed to load photo.');
      setViewingPhotoModal(null);
    }
  };

  const isMissingHolidaysTableError = (err) => {
    const msg = String(err?.message || '').toLowerCase();
    return msg.includes('schema cache') || msg.includes('does not exist') || err?.code === 'PGRST205' || err?.code === '42P01';
  };

  const saveHolidaysToEmployeeDocs = async (holidaysList) => {
    const sorted = [...holidaysList].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    const now = new Date().toISOString();

    const { data: existingCfg } = await supabase
      .from('employee_documents')
      .select('id, employee_id')
      .eq('document_type', 'company_holiday_config')
      .order('uploaded_at', { ascending: false })
      .limit(1);

    if (existingCfg && existingCfg[0]) {
      const { error: updErr } = await supabase
        .from('employee_documents')
        .update({
          file_name: 'TOSBS_Company_Holidays.json',
          file_url: JSON.stringify(sorted),
          uploaded_at: now
        })
        .eq('id', existingCfg[0].id);
      if (updErr) throw updErr;
      return sorted;
    }

    let anchorEmpId = employees && employees.length > 0 ? employees[0].id : null;
    if (!anchorEmpId) {
      const { data: profRows } = await supabase.from('profiles').select('id').limit(1);
      anchorEmpId = profRows?.[0]?.id || null;
    }
    if (!anchorEmpId) {
      throw new Error('No employee profile available to store holiday configuration.');
    }

    const { error: insErr } = await supabase
      .from('employee_documents')
      .insert([{
        employee_id: anchorEmpId,
        document_type: 'company_holiday_config',
        file_name: 'TOSBS_Company_Holidays.json',
        file_url: JSON.stringify(sorted),
        uploaded_at: now
      }]);
    if (insErr) throw insErr;
    return sorted;
  };

  const loadHolidays = async () => {
    try {
      const { data, error } = await supabase
        .from('holidays')
        .select('*')
        .order('date', { ascending: true });
      if (!error && data) {
        setHolidays(data);
        return;
      }
      // Fallback: load holidays from employee_documents if public.holidays table does not exist yet
      const { data: docRows, error: docErr } = await supabase
        .from('employee_documents')
        .select('*')
        .eq('document_type', 'company_holiday_config')
        .order('uploaded_at', { ascending: false })
        .limit(1);
      if (!docErr && docRows && docRows[0]?.file_url) {
        try {
          const parsed = JSON.parse(docRows[0].file_url);
          if (Array.isArray(parsed)) {
            setHolidays(parsed);
            return;
          }
        } catch (parseErr) {
          console.warn('Could not parse company_holiday_config JSON:', parseErr);
        }
      }
      if (error) {
        console.warn('Could not load holidays from database, using defaults:', error);
      }
    } catch (e) {
      console.warn('Could not load holidays from database, using defaults:', e);
    }
  };

  const expandHolidayDateRange = (fromStr, toStr) => {
    const startStr = fromStr;
    const endStr = toStr || fromStr;
    const start = new Date(`${startStr}T00:00:00Z`);
    const end = new Date(`${endStr}T00:00:00Z`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return [];
    const dates = [];
    const cur = new Date(start);
    while (cur <= end && dates.length <= 62) {
      dates.push(cur.toISOString().split('T')[0]);
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
    return dates;
  };

  const syncPaidHolidayDatesToAttendance = async (dateToNameMap) => {
    const datesList = Object.keys(dateToNameMap || {});
    if (datesList.length === 0) return { markedCount: 0, skippedWorked: 0 };

    // Determine active employees eligible for attendance marking
    let empList = employees;
    if (!empList || empList.length === 0) {
      const { data: profData } = await supabase.from('profiles').select('*');
      empList = (profData || []).filter(e => e.role !== 'announcement' && e.status !== 'announcement');
    }
    const activeEmps = (empList || []).filter(
      e => ['approved', 'digilocker_verified'].includes(e.status) && e.role !== 'hr' && e.role !== 'announcement' && !isEmployeeDeactivated(e)
    );
    if (activeEmps.length === 0) return { markedCount: 0, skippedWorked: 0 };

    // Fetch joining dates so pre-joining days are not marked
    const dojMap = {};
    try {
      const { data: detailsData } = await supabase
        .from('employee_details')
        .select('employee_id, date_of_joining');
      for (const d of (detailsData || [])) {
        if (d.employee_id && d.date_of_joining) {
          dojMap[d.employee_id] = String(d.date_of_joining).split('T')[0];
        }
      }
    } catch (e) {
      console.warn('Could not fetch joining dates while syncing holiday attendance:', e);
    }

    // Fetch existing attendance rows across these holiday dates so we never overwrite worked days
    const { data: existingRows, error: fetchAttErr } = await supabase
      .from('attendance')
      .select('employee_id, date, status')
      .in('date', datesList);
    if (fetchAttErr) throw fetchAttErr;

    const existingMap = new Map();
    for (const r of (existingRows || [])) {
      existingMap.set(`${r.employee_id}_${r.date}`, (r.status || '').toLowerCase().trim());
    }

    const upsertPayloads = [];
    let skippedWorked = 0;
    const workedStatuses = new Set(['present', 'p', 'half_day', 'hd', 'tour', 'on_tour', 'comp_off', 'co']);

    for (const dateStr of datesList) {
      const hName = dateToNameMap[dateStr] || 'Company Holiday';
      for (const emp of activeEmps) {
        const doj = dojMap[emp.id];
        if (doj && dateStr < doj) continue;

        const existingSt = existingMap.get(`${emp.id}_${dateStr}`);
        if (existingSt && workedStatuses.has(existingSt)) {
          skippedWorked += 1;
          continue;
        }

        upsertPayloads.push({
          employee_id: emp.id,
          date: dateStr,
          status: 'holiday',
          work_type: null,
          wfh_reason: `Paid Holiday: ${hName}`
        });
      }
    }

    if (upsertPayloads.length > 0) {
      const { error: upsertErr } = await supabase
        .from('attendance')
        .upsert(upsertPayloads, { onConflict: 'employee_id,date' });
      if (upsertErr) throw upsertErr;
    }

    return { markedCount: upsertPayloads.length, skippedWorked };
  };

  const handleAddHoliday = async () => {
    if (!hrUser) { alert('Unauthorized: HR Admin access required.'); return; }
    const fromDate = newHoliday.from_date;
    const toDate = newHoliday.to_date || newHoliday.from_date;
    const holidayName = newHoliday.name.trim();

    if (!fromDate || !holidayName) {
      alert('Please provide From Date and Holiday Name.');
      return;
    }
    if (toDate < fromDate) {
      alert('To Date cannot be earlier than From Date.');
      return;
    }

    const dates = expandHolidayDateRange(fromDate, toDate);
    if (dates.length === 0) {
      alert('Invalid holiday date range.');
      return;
    }
    if (dates.length > 60) {
      alert('Holiday range cannot exceed 60 consecutive days.');
      return;
    }

    setHolidaySyncing(true);
    try {
      const holidayRows = dates.map(d => ({
        date: d,
        name: holidayName,
        is_paid: Boolean(newHoliday.is_paid),
        recurring: Boolean(newHoliday.recurring),
      }));

      const { error } = await supabase
        .from('holidays')
        .upsert(holidayRows, { onConflict: 'date' });

      let usedDocFallback = false;
      if (error) {
        if (isMissingHolidaysTableError(error)) {
          const byDate = new Map((holidays || []).map(h => [h.date, h]));
          for (const hr of holidayRows) {
            byDate.set(hr.date, { ...hr, id: byDate.get(hr.date)?.id || `hol_${hr.date}` });
          }
          const savedSorted = await saveHolidaysToEmployeeDocs(Array.from(byDate.values()));
          setHolidays(savedSorted);
          usedDocFallback = true;
        } else {
          console.error('Error saving holiday:', error);
          alert('Failed to save holiday: ' + error.message);
          return;
        }
      }

      let syncNote = '';
      if (newHoliday.is_paid) {
        try {
          const dateToNameMap = {};
          for (const d of dates) dateToNameMap[d] = holidayName;
          const { markedCount } = await syncPaidHolidayDatesToAttendance(dateToNameMap);
          syncNote = ` Attendance marked as Holiday (${markedCount} employee-day record(s)).`;
        } catch (syncErr) {
          console.error('Holiday saved, but failed to mark attendance:', syncErr);
          syncNote = ` (Warning: attendance sync failed — ${syncErr.message})`;
        }
      } else {
        syncNote = ' (Unpaid holiday: attendance not marked as paid holiday.)';
      }

      alert(`Saved ${dates.length} holiday date(s) for "${holidayName}".${syncNote}`);
      setNewHoliday({ from_date: istDate(), to_date: istDate(), name: '', is_paid: true, recurring: false });
      if (!usedDocFallback) {
        await loadHolidays();
      }
      await loadHrAttendance();
      if (hrSalaryEmployee) {
        await computeSalary(hrSalaryEmployee, salaryMonth);
      }
    } catch (err) {
      console.error('Error saving holiday:', err);
      alert('Failed to save holiday: ' + (err.message || 'Unknown error'));
    } finally {
      setHolidaySyncing(false);
    }
  };

  const handleSyncAllPaidHolidaysToAttendance = async () => {
    if (!hrUser) { alert('Unauthorized: HR Admin access required.'); return; }
    const paidHolidays = (holidays || []).filter(h => h.is_paid !== false && h.date);
    if (paidHolidays.length === 0) {
      alert('No paid holidays found to sync.');
      return;
    }
    if (!window.confirm(`Sync attendance status to "Holiday" for all ${paidHolidays.length} configured paid holiday date(s)? Already-worked (Present/Half Day/Tour) records will NOT be overwritten.`)) {
      return;
    }
    setHolidaySyncing(true);
    try {
      const dateToNameMap = {};
      for (const h of paidHolidays) {
        dateToNameMap[h.date] = h.name || 'Paid Holiday';
      }
      const { markedCount, skippedWorked } = await syncPaidHolidayDatesToAttendance(dateToNameMap);
      await loadHrAttendance();
      alert(`Synced ${paidHolidays.length} paid holiday date(s) to Attendance (${markedCount} record(s) marked, ${skippedWorked} worked record(s) preserved).`);
    } catch (err) {
      console.error('Error syncing paid holidays to attendance:', err);
      alert('Failed to sync paid holidays: ' + (err.message || 'Unknown error'));
    } finally {
      setHolidaySyncing(false);
    }
  };

  const handleDeleteHoliday = async (id, date) => {
    if (!hrUser) { alert('Unauthorized: HR Admin access required.'); return; }
    if (!window.confirm(`Are you sure you want to delete the holiday for ${date}? Auto-marked "Holiday" attendance rows for this date will also be cleared.`)) return;
    try {
      let q = supabase.from('holidays').delete();
      if (id) q = q.eq('id', id);
      else q = q.eq('date', date);
      const { error } = await q;

      if (error) {
        if (isMissingHolidaysTableError(error)) {
          const remaining = (holidays || []).filter(h => (date ? h.date !== date : h.id !== id));
          const savedSorted = await saveHolidaysToEmployeeDocs(remaining);
          setHolidays(savedSorted);
        } else {
          console.error('Error deleting holiday:', error);
          alert('Failed to delete holiday: ' + error.message);
          return;
        }
      }

      // Clean up holiday-marked attendance rows for that date (never touches Present/Absent/Leave)
      if (date) {
        try {
          await supabase
            .from('attendance')
            .delete()
            .eq('date', date)
            .eq('status', 'holiday');
        } catch (attDelErr) {
          console.warn('Could not clean up holiday attendance rows:', attDelErr);
        }
      }

      setHolidays(prev => prev.filter(h => (id ? h.id !== id : h.date !== date)));
      alert('Holiday removed.');
      await loadHrAttendance();
      if (hrSalaryEmployee) {
        await computeSalary(hrSalaryEmployee, salaryMonth);
      }
    } catch (err) {
      console.error('Error deleting holiday:', err);
      alert('Failed to delete holiday: ' + (err.message || 'Unknown error'));
    }
  };

  const loadPayrollSnapshots = async (month) => {
    try {
      const targetMonth = month || salaryMonth;
      const { data, error } = await supabase
        .from('payroll_runs')
        .select('*')
        .eq('month', targetMonth);
      if (error) {
        console.error('Error loading payroll snapshots:', error);
        return payrollSnapshots;
      }
      const map = {};
      (data || []).forEach(r => { map[r.employee_id] = r; });
      setPayrollSnapshots(map);
      return map;
    } catch (err) {
      console.error('Error loading payroll snapshots:', err);
      return payrollSnapshots;
    }
  };

  const handleFinalizePayrollMonth = async () => {
    if (!hrUser) { alert('Unauthorized: HR Admin access required.'); return; }
    const hasExisting = payrollSnapshots && Object.keys(payrollSnapshots).length > 0;
    const confirmMsg = hasExisting
      ? `Warning: Finalized payroll snapshots already exist for ${salaryMonth}. Re-finalizing will overwrite existing snapshots for all employees. Do you wish to proceed?`
      : `Are you sure you want to finalize payroll for ${salaryMonth}? This will compute and snapshot the salary breakdown for all active employees, and unlock official payslip downloads.`;

    if (!window.confirm(confirmMsg)) return;

    try {
      setIsFinalizingPayroll(true);
      const activeEmps = employees.filter(e => (e.status === 'approved' || e.status === 'digilocker_verified') && !isEmployeeDeactivated(e));
      if (!activeEmps.length) {
        alert('No active employees found to finalize payroll.');
        setIsFinalizingPayroll(false);
        return;
      }

      let count = 0;
      for (const emp of activeEmps) {
        const breakdown = await calculateSalaryForEmployee(emp.id, salaryMonth);
        if (breakdown) {
          const { error } = await supabase.from('payroll_runs').upsert({
            employee_id: emp.id,
            month: salaryMonth,
            breakdown: breakdown,
            finalized_at: new Date().toISOString(),
            finalized_by: hrUser?.email || 'HR Admin',
          }, { onConflict: 'employee_id,month' });
          if (!error) count++;
        }
      }

      await loadPayrollSnapshots(salaryMonth);
      if (hrSalaryEmployee) {
        await computeSalary(hrSalaryEmployee, salaryMonth);
      }
      alert(`Payroll for ${salaryMonth} finalized successfully for ${count} employee(s).`);
    } catch (err) {
      console.error('Error finalizing payroll:', err);
      alert('Failed to finalize payroll: ' + (err.message || 'Unknown error'));
    } finally {
      setIsFinalizingPayroll(false);
    }
  };

  const handleManualAttendance = async () => {
    if (!hrUser) { alert('Unauthorized: HR Admin access required.'); return; }
    if (!manualAttendance.employeeId) { alert('Please select an employee.'); return; }
    try {
      const isPresent = manualAttendance.status === 'present';
      const workType = isPresent 
        ? (manualAttendance.work_type || 'office') 
        : (manualAttendance.status === 'leave' ? 'leave' : null);
      const checkInTime = isPresent ? `${manualAttendance.date}T03:30:00Z` : null;

      const { error } = await supabase
        .from('attendance')
        .upsert({
          employee_id: manualAttendance.employeeId,
          date: manualAttendance.date,
          status: manualAttendance.status,
          work_type: workType,
          wfh_reason: manualAttendance.note || null,
          check_in_time: checkInTime,
        }, { onConflict: 'employee_id,date' });

      if (error) {
        console.error('Error updating manual attendance:', error);
        alert('Failed to update attendance: ' + error.message);
        return;
      }
      alert('Attendance updated successfully.');
      setIsMarkingManual(false);
      loadHrAttendance();
      if (hrSalaryEmployee) {
        computeSalary(hrSalaryEmployee, salaryMonth);
      }
    } catch (err) {
      console.error('Error updating manual attendance:', err);
      alert('Failed to update attendance: ' + (err.message || 'Unknown error'));
    }
  };

  const handleMarkAttendance = async (type, forceWfh = false) => {
    if (!attendancePhoto) { setAttendanceError('Please take a photo first.'); return; }
    setAttendanceLoading(true);
    setAttendanceError('');
    setShowWfhOption(false);

    const OFFICE_LAT = parseFloat(import.meta.env.VITE_OFFICE_LAT || '18.49808');
    const OFFICE_LNG = parseFloat(import.meta.env.VITE_OFFICE_LNG || '73.85377');
    const OFFICE_RADIUS = parseInt(import.meta.env.VITE_OFFICE_RADIUS_M || '250');

    try {
      const position = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0
      }));
      const lat = position.coords.latitude;
      const lng = position.coords.longitude;
      const accuracy = Math.round(position.coords.accuracy || 0);
      console.log(`Browser reports at: (${lat}, ${lng}), accuracy: ±${accuracy}m`);
      console.log(`Office coords: (${OFFICE_LAT}, ${OFFICE_LNG}), geofence radius: ${OFFICE_RADIUS}m`);

      if (isNaN(lat) || isNaN(lng) || isNaN(OFFICE_LAT) || isNaN(OFFICE_LNG)) {
        throw new Error('Invalid GPS coordinates received.');
      }

      const dist = Math.round(haversineDistance({ lat: OFFICE_LAT, lng: OFFICE_LNG }, { lat, lng }));
      const now = new Date().toISOString();
      const today = istDate();

      if (isNaN(dist)) {
        throw new Error('Could not calculate distance to office.');
      }

      if (accuracy > 100 && !forceWfh) {
        setWfhPendingData({ lat, lng, dist, effectiveDist: dist, accuracy, now, today, type, lowAccuracy: true });
        setShowWfhOption(true);
        setAttendanceLoading(false);
        return;
      }

      // Geofence check using max(0, distance - accuracy)
      const effectiveDist = Math.max(0, dist - accuracy);
      if (effectiveDist > OFFICE_RADIUS && !forceWfh) {
        setWfhPendingData({ lat, lng, dist, effectiveDist, accuracy, now, today, type });
        setShowWfhOption(true);
        setAttendanceLoading(false);
        return;
      }

      const workType = forceWfh ? 'wfh' : 'office';
      const pendingData = forceWfh ? wfhPendingData : { lat, lng, dist, now, today, type };

      if (pendingData.type === 'in') {
        const checkInPayload = {
          employee_id: activeEmployee.id,
          date: pendingData.today,
          check_in_time: pendingData.now,
          check_in_photo: attendancePhoto,
          check_in_lat: pendingData.lat,
          check_in_lng: pendingData.lng,
          check_in_distance_m: pendingData.dist,
          status: 'present',
          work_type: workType,
          wfh_reason: pendingData.reason || null,
        };
        const { data, error } = await supabase
          .from('attendance')
          .upsert(checkInPayload, { onConflict: 'employee_id,date' })
          .select()
          .single();
        if (error || !data) {
          console.error('Attendance check-in error:', error);
          setAttendanceError('Attendance not saved: ' + (error?.message || 'permission or row not found. Contact HR.'));
          setAttendanceLoading(false);
          return;
        }
        setTodayAttendance(data);

        if (forceWfh) {
          try {
            await sendResendEmail({
              to: import.meta.env.VITE_HR_EMAIL || 'hrtosbs@gmail.com',
              subject: `WFH Alert — ${escapeHtml(activeEmployee.full_name)} is working from home today`,
              html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
                <div style="background: #1a2d4a; padding: 24px; border-radius: 8px 8px 0 0;">
                  <h1 style="color: #c8922a; margin: 0; font-size: 22px;">TOSBS Attendance Alert</h1>
                </div>
                <div style="background: #f8fafc; padding: 24px; border-radius: 0 0 8px 8px; border: 1px solid #e2e8f0;">
                  <h2 style="color: #1a2d4a; margin-top: 0;">Work From Home — Check In</h2>
                  <table style="width: 100%; border-collapse: collapse;">
                    <tr><td style="padding: 8px 0; color: #64748b; width: 140px;">Employee</td><td style="padding: 8px 0; font-weight: 600; color: #0f172a;">${escapeHtml(activeEmployee.full_name)}</td></tr>
                    <tr><td style="padding: 8px 0; color: #64748b;">Email</td><td style="padding: 8px 0; color: #0f172a;">${escapeHtml(activeEmployee.email)}</td></tr>
                    <tr><td style="padding: 8px 0; color: #64748b;">Distance from Office</td><td style="padding: 8px 0; color: #0f172a;">${escapeHtml(pendingData.dist)}m away</td></tr>
                    <tr><td style="padding: 8px 0; color: #64748b;">Reason</td><td style="padding: 8px 0; color: #0f172a;">${escapeHtml(pendingData.reason || 'No reason provided')}</td></tr>
                  </table>
                </div>
              </div>`
            });
          } catch (emailErr) { console.error('WFH email failed:', emailErr); }
        }
      } else {
        if (!todayAttendance) { setAttendanceError('No check-in found for today.'); setAttendanceLoading(false); return; }

        // If outside office on checkout and not already WFH — show WFH prompt
        const checkoutEffectiveDist = Math.max(0, dist - accuracy);
        if (checkoutEffectiveDist > OFFICE_RADIUS && !forceWfh && todayAttendance.work_type !== 'wfh') {
          setWfhPendingData({ lat, lng, dist, effectiveDist: checkoutEffectiveDist, accuracy, now, today, type: 'out' });
          setShowWfhOption(true);
          setAttendanceLoading(false);
          return;
        }

        const checkInTime = todayAttendance?.check_in_time || pendingData.now;
        const workHours = parseFloat(((new Date(pendingData.now) - new Date(checkInTime)) / (1000 * 60 * 60)).toFixed(2));
        const checkoutStatus = workHours < HALF_DAY_HOURS ? 'half_day' : 'present';

        const checkOutPayload = {
          employee_id: activeEmployee.id,
          date: pendingData.today,
          ...(todayAttendance?.check_in_time ? { check_in_time: todayAttendance.check_in_time } : {}),
          ...(todayAttendance?.check_in_photo ? { check_in_photo: todayAttendance.check_in_photo } : {}),
          ...(todayAttendance?.check_in_lat ? { check_in_lat: todayAttendance.check_in_lat } : {}),
          ...(todayAttendance?.check_in_lng ? { check_in_lng: todayAttendance.check_in_lng } : {}),
          ...(todayAttendance?.check_in_distance_m ? { check_in_distance_m: todayAttendance.check_in_distance_m } : {}),
          check_out_time: pendingData.now,
          check_out_photo: attendancePhoto,
          check_out_lat: pendingData.lat,
          check_out_lng: pendingData.lng,
          check_out_distance_m: pendingData.dist,
          work_hours: workHours,
          work_type: forceWfh ? 'wfh' : (todayAttendance?.work_type || 'office'),
          status: checkoutStatus,
        };

        const { data, error } = await supabase
          .from('attendance')
          .upsert(checkOutPayload, { onConflict: 'employee_id,date' })
          .select()
          .single();
        if (error || !data) {
          console.error('Attendance check-out error:', error);
          setAttendanceError('Attendance not saved: ' + (error?.message || 'permission or row not found. Contact HR.'));
          setAttendanceLoading(false);
          return;
        }
        setTodayAttendance(data);
      }

      setAttendancePhoto(null);
      setWfhPendingData(null);
      setShowWfhOption(false);
      loadAttendanceHistory(activeEmployee.id);
    } catch (err) {
      console.error('Error marking attendance:', err);
      if (err.code === 1) {
        setAttendanceError('Location permission denied. Please allow location access.');
      } else if (err.message && err.message.toLowerCase().includes('no unique or exclusion constraint')) {
        setAttendanceError('Attendance setup incomplete — contact HR/admin');
      } else {
        setAttendanceError('Attendance not saved: ' + (err?.message || 'permission or row not found. Contact HR.'));
      }
    }
    setAttendanceLoading(false);
  };

  // ---------- Leave ----------
  const loadEmployeeLeaves = async (empId) => {
    try {
      const { data, error } = await supabase.from('leave_applications').select('*').eq('employee_id', empId).order('applied_at', { ascending: false });
      if (error) {
        console.error('Error loading employee leaves:', error);
        return;
      }
      setLeaveApplications(data || []);
    } catch (err) {
      console.error('Error loading employee leaves:', err);
    }
  };
  const handleAnnouncementImageUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;
        const maxDim = 800;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.7);
        setAnnouncementImageFile(file.name);
        setAnnouncementForm(prev => ({ ...prev, image_url: compressedDataUrl }));
      };
      img.src = event.target.result;
    };
    reader.readAsDataURL(file);
  };

  const sendAnnouncement = async () => {
    if (!hrUser) { alert('Unauthorized: HR Admin access required.'); return; }
    if (!announcementForm.title.trim()) {
      alert('Please enter an announcement title.');
      return;
    }
    setAnnouncementSubmitting(true);
    setAnnouncementSuccessMsg('');
    try {
      const today = istDate();
      const startDate = announcementForm.start_date || announcementForm.scheduled_date || today;
      const endDate = announcementForm.end_date || null;

      if (endDate && endDate < startDate) {
        alert('End date cannot be before start date.');
        setAnnouncementSubmitting(false);
        return;
      }

      const rawMessage = announcementForm.message || '';
      const uniqueId = `ann_${Date.now()}`;

      // Insert into profiles table with role: 'announcement' (RLS-friendly)
      const announcementProfile = {
        full_name: announcementForm.title.trim(),
        email: `${uniqueId}@announcement.tosbs.local`,
        role: 'announcement',
        status: 'announcement',
        job_title: rawMessage,
        dob: startDate,
        employee_code: endDate || null,
        photo_status: announcementForm.image_url || null,
        invite_token: uniqueId
      };

      const { error: profErr } = await supabase.from('profiles').insert([announcementProfile]);
      if (profErr) {
        console.error('Announcement profile insert error:', profErr);
        throw profErr;
      }

      // Also try inserting to notifications table if available
      try {
        const payload = {
          employee_id: null,
          type: 'announcement',
          title: announcementForm.title.trim(),
          message: endDate ? `${rawMessage}\n<!--END_DATE:${endDate}-->` : rawMessage,
          scheduled_date: startDate,
          image_url: announcementForm.image_url || null,
          is_announcement: true,
          created_at: new Date().toISOString(),
        };
        await supabase.from('notifications').insert(payload);
      } catch (ne) {}

      setAnnouncementForm({ title: '', message: '', start_date: '', end_date: '', scheduled_date: '', image_url: '' });
      setAnnouncementImageFile(null);
      setAnnouncementSuccessMsg(startDate > today ? `✓ Announcement scheduled from ${startDate}${endDate ? ` to ${endDate}` : ''}!` : `✓ Announcement published successfully!`);
      await loadHrCelebrations();
    } catch (err) {
      console.error('Error sending announcement:', err);
      alert('Failed to send announcement: ' + (err.message || err));
    } finally {
      setAnnouncementSubmitting(false);
    }
  };

  const deleteAnnouncement = async (id) => {
    if (!hrUser) { alert('Unauthorized: HR Admin access required.'); return; }
    if (!window.confirm('Delete this announcement?')) return;
    try {
      await supabase.from('profiles').delete().eq('id', id);
    } catch (e) {}
    try {
      await supabase.from('notifications').delete().eq('id', id);
    } catch (e) {}
    loadHrCelebrations();
  };
  const loadHrLeaves = async () => {
    try {
      const { data, error } = await supabase.from('leave_applications').select('*, profiles(full_name, email, position)').order('applied_at', { ascending: false });
      if (error) {
        console.error('Error loading HR leaves:', error);
        return;
      }
      setHrLeaveApplications(data || []);
    } catch (err) {
      console.error('Error loading HR leaves:', err);
    }
  };

  const computeSalaryBreakdownFromData = ({
    employeeId,
    monthlyCtc,
    config,
    doj,
    offerData,
    attendanceRecords = [],
    approvedLeaves = [],
    holidaysList = DEFAULT_HOLIDAYS,
    monthStr,
    todayStr = istDate()
  }) => {
    const [year, month] = monthStr.split('-');
    const daysInMonth = new Date(parseInt(year), parseInt(month), 0).getDate();
    const startDate = `${year}-${month}-01`;
    const endDate = `${year}-${month}-${String(daysInMonth).padStart(2, '0')}`;

    const dateMap = {};
    attendanceRecords.forEach(r => { dateMap[r.date] = r; });

    // Task G: TDS applies only if salary_config.tds_enabled is true, no name-based fallbacks
    const includeTds = Boolean(config?.tds_enabled);

    // Count working days in month (Mon-Sat, excluding Sundays)
    let workingDaysInMonth = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      const day = new Date(parseInt(year), parseInt(month) - 1, d).getDay();
      if (day !== 0) workingDaysInMonth++;
    }

    let presentDays = 0;
    let absentDays = 0;
    let halfDays = 0;
    let leaveDays = 0;
    let weeklyOffDays = 0;
    let holidayDays = 0;
    let onTourDays = 0;
    let sundayWorkedDays = 0;
    let compOffUsed = 0;
    let naDays = 0;

    const dailyCodes = {};
    const absentDates = [];
    const halfDayDates = [];
    const sandwichDates = [];

    // Loop every calendar day and classify via shared classifyDay
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${year}-${month}-${String(d).padStart(2, '0')}`;
      const dow = new Date(parseInt(year), parseInt(month) - 1, d).getDay();
      const isFestival = isDateHoliday(dateStr, holidaysList);
      const onLeave = approvedLeaves.some(l => dateStr >= l.from_date && dateStr <= l.to_date);
      const rec = dateMap[dateStr];

      // Sunday worked tracking
      if (dow === 0 && rec && (rec.status === 'present' || rec.status === 'p')) {
        sundayWorkedDays++;
      }

      const code = classifyDay({ rec, dateStr, dow, isFestival, onLeave, doj, todayStr });
      dailyCodes[d] = code;

      if (code === 'NA') {
        naDays++;
      } else if (code === 'P') {
        presentDays++;
      } else if (code === 'A') {
        absentDays++;
        absentDates.push(dateStr);
      } else if (code === 'HD') {
        halfDays++;
        halfDayDates.push(dateStr);
      } else if (code === 'L') {
        leaveDays++;
      } else if (code === 'H') {
        holidayDays++;
      } else if (code === 'T') {
        onTourDays++;
        presentDays++;
      } else if (code === 'WO') {
        weeklyOffDays++;
      } else if (code === 'CO') {
        compOffUsed++;
      }
    }

    // Sandwich rule algorithm
    let sandwichPenaltyDays = 0;
    let inBlock = false;
    let blockStart = 0;

    for (let d = 1; d <= daysInMonth; d++) {
      const isNonWorking = dailyCodes[d] === 'WO' || dailyCodes[d] === 'H';
      if (isNonWorking) {
        if (!inBlock) {
          inBlock = true;
          blockStart = d;
        }
      }

      if (inBlock && (!isNonWorking || d === daysInMonth)) {
        const blockEnd = isNonWorking ? d : d - 1;
        inBlock = false;

        let beforeCode = null;
        for (let b = blockStart - 1; b >= 1; b--) {
          if (dailyCodes[b] !== 'WO' && dailyCodes[b] !== 'H') {
            beforeCode = dailyCodes[b];
            break;
          }
        }

        let afterCode = null;
        for (let a = blockEnd + 1; a <= daysInMonth; a++) {
          if (dailyCodes[a] !== 'WO' && dailyCodes[a] !== 'H') {
            afterCode = dailyCodes[a];
            break;
          }
        }

        const isAbsentOrLeave = (c) => c === 'A' || c === 'L';
        if (beforeCode && afterCode && isAbsentOrLeave(beforeCode) && isAbsentOrLeave(afterCode)) {
          sandwichPenaltyDays += (blockEnd - blockStart + 1);
          for (let s = blockStart; s <= blockEnd; s++) {
            sandwichDates.push(`${year}-${month}-${String(s).padStart(2, '0')}`);
          }
        }
      }
    }

    const leavesAllowed = FREE_LEAVE_DAYS_PER_MONTH;
    const baseLeavesTaken = absentDays + leaveDays + (halfDays * 0.5);
    const leavesTaken = baseLeavesTaken + sandwichPenaltyDays;
    const rawExcessLeaves = Math.max(0, leavesTaken - leavesAllowed);

    // Task L: Sunday work policy ('comp_off' | 'extra_pay' | 'none')
    const compOffCredit = (SUNDAY_WORK_POLICY === 'comp_off') ? sundayWorkedDays : 0;
    const excessLeaves = Math.max(0, rawExcessLeaves - compOffCredit);
    const extraDaysWorked = (SUNDAY_WORK_POLICY === 'extra_pay') ? sundayWorkedDays : 0;

    // Task D.1: Billable Absents = excess leave days (after free allowance and Sunday comp-off), keeping naDays out of it
    const billableAbsents = excessLeaves;
    const sandwichDays = Math.min(billableAbsents, sandwichPenaltyDays);
    const plainBillableAbsents = Math.max(0, billableAbsents - sandwichDays);

    const eligibleDays = Math.max(0, daysInMonth - naDays);
    const netPayDays = Math.max(0, eligibleDays - excessLeaves + extraDaysWorked);
    const payableDays = parseFloat(netPayDays.toFixed(2));

    const perDayRate = daysInMonth > 0 ? monthlyCtc / daysInMonth : 0;
    const grossEarned = Math.round(perDayRate * netPayDays);

    // Task D.2: plainAbsenceDeduction + sandwichDeduction === leaveDeduction exactly
    const sandwichDeduction = Math.round(sandwichDays * perDayRate);
    const plainAbsenceDeduction = Math.round(plainBillableAbsents * perDayRate);
    const leaveDeduction = plainAbsenceDeduction + sandwichDeduction;
    const absenceDeduction = plainAbsenceDeduction;

    let tds = 0;
    if (includeTds) {
      const tdsRate = config?.tds_rate !== undefined && config?.tds_rate !== null ? (config.tds_rate / 100) : 0.02;
      tds = Math.round(grossEarned * tdsRate);
    }

    const totalDeduction = leaveDeduction + tds;
    const netSalary = Math.max(0, grossEarned - tds);

    return {
      employeeId,
      month: monthStr,
      monthlyCtc,
      perDayRate: parseFloat(perDayRate.toFixed(2)),
      workingDaysInMonth,
      daysInMonth,
      presentDays,
      absentDays,
      absentDates,
      halfDayDates,
      sandwichDates,
      leavesTaken,
      leavesAllowed,
      excessLeaves,
      netPayDays: parseFloat(netPayDays.toFixed(2)),
      payableDays,
      extraDaysWorked,
      eligibleDays,
      naDays,
      billableAbsents: parseFloat(billableAbsents.toFixed(2)),
      plainBillableAbsents: parseFloat(plainBillableAbsents.toFixed(2)),
      sandwichPenaltyDays,
      absenceDeduction,
      plainAbsenceDeduction,
      sandwichDeduction,
      leaveDeduction,
      freeLeaveAllowance: leavesAllowed,
      halfDays,
      leaveDays,
      holidayDays,
      onTourDays,
      weeklyOffDays,
      sundayWorkedDays,
      compOffUsed: compOffCredit,
      includeTds,
      tds: parseFloat(tds.toFixed(2)),
      leaveDeduction: parseFloat(leaveDeduction.toFixed(2)),
      deduction: parseFloat(totalDeduction.toFixed(2)),
      netSalary: parseFloat(netSalary.toFixed(2)),
      offerBreakdown: offerData ? {
        basicMonthly: offerData.basicMonthly,
        hraMonthly: offerData.hraMonthly,
        convMonthly: offerData.convMonthly,
        medMonthly: offerData.medMonthly,
        specialMonthly: offerData.specialMonthly,
      } : null,
      overtimeHours: 0,
      overtimePay: 0,
    };
  };

  const calculateSalaryForEmployee = async (employeeId, monthStr) => {
    if (!employeeId || !monthStr) return null;
    try {
      const { data: config } = await supabase.from('salary_config').select('*').eq('employee_id', employeeId).maybeSingle();
      const monthlyCtc = config?.monthly_ctc || 0;

      const { data: empDetails } = await supabase.from('employee_details').select('date_of_joining').eq('employee_id', employeeId).maybeSingle();
      const doj = empDetails?.date_of_joining || null;

      const { data: offerDoc } = await supabase
        .from('employee_documents')
        .select('*')
        .eq('employee_id', employeeId)
        .eq('document_type', 'offer_letter')
        .order('uploaded_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      let offerData = null;
      if (offerDoc?.file_url) {
        try {
          offerData = typeof offerDoc.file_url === 'string' && offerDoc.file_url.startsWith('{')
            ? JSON.parse(offerDoc.file_url)
            : null;
        } catch (e) {}
      }

      const [year, month] = monthStr.split('-');
      const daysInMonth = new Date(parseInt(year), parseInt(month), 0).getDate();
      const startDate = `${year}-${month}-01`;
      const endDate = `${year}-${month}-${String(daysInMonth).padStart(2, '0')}`;

      const { data: rows } = await supabase
        .from('attendance')
        .select('*')
        .eq('employee_id', employeeId)
        .gte('date', startDate)
        .lte('date', endDate)
        .order('date', { ascending: true });

      const { data: leaveRows } = await supabase
        .from('leave_applications')
        .select('from_date, to_date')
        .eq('employee_id', employeeId)
        .eq('status', 'approved')
        .lte('from_date', endDate)
        .gte('to_date', startDate);

      return computeSalaryBreakdownFromData({
        employeeId,
        monthlyCtc,
        config,
        doj,
        offerData,
        attendanceRecords: rows || [],
        approvedLeaves: leaveRows || [],
        holidaysList: holidays,
        monthStr,
        todayStr: istDate()
      });
    } catch (err) {
      console.error('Error calculating salary for employee:', employeeId, err);
      return null;
    }
  };

  const exportSalaryMasterSheet = async () => {
    try {
      const [year, month] = salaryMonth.split('-');
      const daysInMonth = new Date(parseInt(year), parseInt(month), 0).getDate();
      const startDate = `${year}-${month}-01`;
      const endDate = `${year}-${month}-${String(daysInMonth).padStart(2, '0')}`;

      // Task F: Fetch all data for export in batches instead of per-employee queries
      const [configs, details, profiles, resignations, leaves, attendances, payrollRuns] = await Promise.all([
        fetchAll(() => supabase.from('salary_config').select('*')),
        fetchAll(() => supabase.from('employee_details').select('*')),
        fetchAll(() => supabase.from('profiles').select('*')),
        fetchAll(() => supabase.from('resignations').select('*')),
        fetchAll(() => supabase.from('leave_applications').select('employee_id, from_date, to_date').eq('status', 'approved').lte('from_date', endDate).gte('to_date', startDate)),
        fetchAll(() => supabase.from('attendance').select('employee_id, date, status, work_type').gte('date', startDate).lte('date', endDate)),
        fetchAll(() => supabase.from('payroll_runs').select('*').eq('month', salaryMonth)),
      ]);

      const configMap = Object.fromEntries(configs.map(c => [c.employee_id, c]));
      const detailMap = Object.fromEntries(details.map(d => [d.employee_id, d]));
      const payrollMap = Object.fromEntries(payrollRuns.map(p => [p.employee_id, p]));

      // Latest resignation record per employee
      const resignMap = {};
      resignations.forEach(r => {
        if (!resignMap[r.employee_id] || (r.created_at && r.created_at > (resignMap[r.employee_id].created_at || ''))) {
          resignMap[r.employee_id] = r;
        }
      });

      // Attendance and leave grouped by employee_id
      const attMap = {};
      attendances.forEach(a => {
        if (!attMap[a.employee_id]) attMap[a.employee_id] = [];
        attMap[a.employee_id].push(a);
      });

      const leaveMap = {};
      leaves.forEach(l => {
        if (!leaveMap[l.employee_id]) leaveMap[l.employee_id] = [];
        leaveMap[l.employee_id].push(l);
      });

      // Exclude deactivated/offboarded employee accounts and employees without CTC
      const eligibleEmployees = profiles.filter(p => (
        isEmployeeEligibleForSalarySheet(p, configMap[p.id], resignMap[p.id], salaryMonth)
      )).sort((a, b) => (a.full_name || '').trim().localeCompare((b.full_name || '').trim()));

      if (eligibleEmployees.length === 0) {
        alert('No eligible employees with salary configuration found for ' + salaryMonth);
        return;
      }

      const salarySheetRows = [
        ['Sr No.', 'Employee Name', 'Dept.', 'Basic Salary', 'TDS 2%', 'Leaves Taken', 'Leaves Allowed', 'Extra Days Worked', 'Net Pay Days', 'Net Salary For the Month', 'Advance / Other Adjustments', 'Total Salary Payable', 'Bonus Payable', 'Bank', 'Status']
      ];

      const bankPayoutRows = [
        ['Name as per Bank', 'Other Bank Account Number', 'IFSC Code', 'Final Amount']
      ];

      let totalBasic = 0;
      let totalTds = 0;
      let totalNetForMonth = 0;
      let totalSalaryPayable = 0;

      const todayStr = istDate();

      for (let idx = 0; idx < eligibleEmployees.length; idx++) {
        const emp = eligibleEmployees[idx];
        const cfg = configMap[emp.id] || {};
        const basic = Number(cfg.monthly_ctc) || 0;
        const det = detailMap[emp.id] || {};

        // Use finalized payroll snapshot if exists, else compute in-memory
        let breakdown = payrollMap[emp.id]?.breakdown;
        if (!breakdown) {
          breakdown = computeSalaryBreakdownFromData({
            employeeId: emp.id,
            monthlyCtc: basic,
            config: cfg,
            doj: det.date_of_joining || null,
            offerData: null,
            attendanceRecords: attMap[emp.id] || [],
            approvedLeaves: leaveMap[emp.id] || [],
            holidaysList: holidays,
            monthStr: salaryMonth,
            todayStr
          });
        }

        const tds = Number(breakdown?.tds) || 0;
        const netPayDays = breakdown ? Number(breakdown.netPayDays) : daysInMonth;
        const netSalaryMonth = breakdown ? Math.round(Number(breakdown.netSalary)) : basic;
        const totalPayable = breakdown ? Number(breakdown.netSalary) : basic;

        totalBasic += basic;
        totalTds += tds;
        totalNetForMonth += netSalaryMonth;
        totalSalaryPayable += totalPayable;

        // Task F: Use department field from profiles/employee_details instead of guessing from names
        const dept = emp.department || det.department || emp.position || 'General';

        let bankName = det.bank_name || 'Federal';
        const bankUpper = bankName.toUpperCase();
        if (bankUpper.includes('FED')) bankName = 'Federal';
        else if (bankUpper.includes('KOTAK')) bankName = 'Kotak Mahindra Bank';
        else if (bankUpper.includes('STATE') || bankUpper.includes('SBI')) bankName = 'State Bank of India';

        const isResigned = emp.status === 'resigned' || (resignMap[emp.id] && resignMap[emp.id].notice_end_date);

        // Task F: Write numeric cells as numbers with number formats (no toFixed/toLocaleString strings)
        salarySheetRows.push([
          idx + 1,
          emp.full_name || '—',
          dept,
          basic,
          tds,
          Number(breakdown?.leavesTaken) || 0,
          Number(breakdown?.freeLeaveAllowance ?? FREE_LEAVE_DAYS_PER_MONTH),
          Number(breakdown?.extraDaysWorked) || 0,
          netPayDays,
          netSalaryMonth,
          0,
          totalPayable,
          0,
          bankName,
          isResigned ? 'Resigned' : 'Active'
        ]);

        const accNo = (det.account_number || '').replace(/[^0-9]/g, '');
        bankPayoutRows.push([
          (det.bank_account_name || emp.full_name || '').toUpperCase(),
          accNo,
          det.ifsc_code || '',
          totalPayable
        ]);
      }

      // Summary Row for Salary Sheet (raw numbers)
      salarySheetRows.push([
        '',
        '',
        'TOTAL',
        totalBasic,
        totalTds,
        '',
        '',
        '',
        '',
        totalNetForMonth,
        '',
        totalSalaryPayable,
        '',
        '',
        ''
      ]);

      // Summary Row for Bank Payout Sheet (raw numbers)
      bankPayoutRows.push([
        '',
        '',
        'TOTAL:',
        totalSalaryPayable
      ]);

      const workbook = XLSX.utils.book_new();

      // Sheet 1: Salary Sheet
      const ws1 = XLSX.utils.aoa_to_sheet(salarySheetRows);
      ws1['!cols'] = [
        { wch: 8 }, { wch: 25 }, { wch: 14 }, { wch: 14 }, { wch: 10 },
        { wch: 14 }, { wch: 14 }, { wch: 16 }, { wch: 14 }, { wch: 22 },
        { wch: 26 }, { wch: 20 }, { wch: 14 }, { wch: 20 }, { wch: 12 }
      ];
      for (const cellRef in ws1) {
        if (cellRef.startsWith('!')) continue;
        const cell = ws1[cellRef];
        if (cell && typeof cell.v === 'number') {
          cell.t = 'n';
          cell.z = '#,##0.00';
        }
      }
      XLSX.utils.book_append_sheet(workbook, ws1, 'Salary Sheet');

      // Sheet 2: Bank Payout
      const ws2 = XLSX.utils.aoa_to_sheet(bankPayoutRows);
      ws2['!cols'] = [
        { wch: 32 }, { wch: 28 }, { wch: 16 }, { wch: 18 }
      ];
      for (const cellRef in ws2) {
        if (cellRef.startsWith('!')) continue;
        const cell = ws2[cellRef];
        if (cell && typeof cell.v === 'number') {
          cell.t = 'n';
          cell.z = '#,##0.00';
        }
      }
      XLSX.utils.book_append_sheet(workbook, ws2, 'Bank Payout');

      const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
      const blob = new Blob([excelBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=UTF-8' });
      saveAs(blob, `TOSBS_Salary_Master_${salaryMonth}.xlsx`);
    } catch (err) {
      console.error('exportSalaryMasterSheet error:', err);
      alert('Unable to export Salary Master Sheet: ' + (err.message || 'Unknown error'));
    }
  };

  const isPayslipAvailableForMonth = (monthStr, isSnapshotFinalized = false) => {
    if (isSnapshotFinalized) {
      return { available: true, message: 'Official Finalized Payslip' };
    }
    return {
      available: false,
      message: `Salary slips for ${new Date(monthStr + '-01').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })} will be unlocked once HR finalizes monthly payroll.`
    };
  };

  const downloadEmployeePayslip = async (emp, breakdown, monthStr, isProvisional = false) => {
    try {
      if (!breakdown || !emp) {
        alert('No salary calculation available for this month.');
        return;
      }

      let empWithDetails = { ...emp };
      try {
        const { data: details } = await supabase.from('employee_details').select('*').eq('employee_id', emp.id).maybeSingle();
        if (details) {
          empWithDetails = { ...empWithDetails, ...details };
        }
      } catch (e) {}

      setSelectedPayslipData({ emp: empWithDetails, breakdown, monthStr, isProvisional });
      setIsPayslipModalOpen(true);
    } catch (err) {
      console.error(err);
      alert('Unable to open salary slip.');
    }
  };

  const computeSalary = async (employeeId, monthStr) => {
    if (!employeeId) return null;
    const targetMonth = monthStr || salaryMonth;
    setSalaryLoading(true);
    try {
      // 1. Load payrollSnapshots for monthStr if not already loaded for that month
      let snapRow = payrollSnapshots[employeeId];
      if (!snapRow || snapRow.month !== targetMonth) {
        const { data: snapData, error: snapErr } = await supabase
          .from('payroll_runs')
          .select('*')
          .eq('employee_id', employeeId)
          .eq('month', targetMonth)
          .maybeSingle();
        if (snapErr) {
          console.error('Error loading snapshot in computeSalary:', snapErr);
        }
        snapRow = snapData || null;
      }

      // 2. Fetch salary_config row
      const { data: cfgData, error: cfgErr } = await supabase
        .from('salary_config')
        .select('*')
        .eq('employee_id', employeeId)
        .maybeSingle();

      if (cfgErr) {
        console.error('Error loading salary config in computeSalary:', cfgErr);
      }

      if (cfgData) {
        setSalaryConfig(prev => ({
          ...prev,
          monthly_ctc: cfgData.monthly_ctc !== undefined && cfgData.monthly_ctc !== null ? cfgData.monthly_ctc : 0,
          tds_enabled: Boolean(cfgData.tds_enabled),
          tds_rate: cfgData.tds_rate !== undefined && cfgData.tds_rate !== null ? cfgData.tds_rate : 2,
          overtime_multiplier: cfgData.overtime_multiplier !== undefined && cfgData.overtime_multiplier !== null ? cfgData.overtime_multiplier : (prev.overtime_multiplier ?? 1.5),
        }));
      }

      // 3. Determine breakdown and isFinalized
      let result = null;
      if (snapRow && snapRow.breakdown) {
        result = {
          ...snapRow.breakdown,
          isFinalized: true,
          finalized_at: snapRow.finalized_at,
          finalized_by: snapRow.finalized_by,
        };
        // If snapshot breakdown was saved without absentDates, compute live so UI displays them
        if ((!result.absentDates || !result.absentDates.length) && (result.absentDays > 0 || result.halfDays > 0)) {
          const liveCalc = await calculateSalaryForEmployee(employeeId, targetMonth);
          if (liveCalc) {
            result.absentDates = liveCalc.absentDates || [];
            result.halfDayDates = liveCalc.halfDayDates || [];
            result.sandwichDates = liveCalc.sandwichDates || [];
          }
        }
      } else {
        const calculated = await calculateSalaryForEmployee(employeeId, targetMonth);
        if (calculated) {
          result = {
            ...calculated,
            isFinalized: false,
          };
        }
      }

      setSalaryBreakdown(result);
      return result;
    } catch (err) {
      console.error('Error in computeSalary:', err);
      setSalaryBreakdown(null);
      return null;
    } finally {
      setSalaryLoading(false);
    }
  };

  const saveSalaryConfig = async (employeeId) => {
    try {
      const rateVal = salaryConfig.tds_rate !== '' && salaryConfig.tds_rate !== null && !isNaN(parseFloat(salaryConfig.tds_rate))
        ? parseFloat(salaryConfig.tds_rate)
        : 2;

      const { error } = await supabase.from('salary_config').upsert({
        employee_id: employeeId,
        monthly_ctc: parseFloat(salaryConfig.monthly_ctc) || 0,
        tds_enabled: Boolean(salaryConfig.tds_enabled),
        tds_rate: rateVal,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'employee_id' });

      if (error) {
        console.error('Error saving salary config:', error);
        alert('Save failed: ' + error.message);
        return;
      }

      alert('Salary settings saved.');
      await computeSalary(employeeId, salaryMonth);
    } catch (err) {
      console.error('Error saving salary config:', err);
      alert('Save failed: ' + (err.message || 'Unknown error'));
    }
  };

  const handleApplyLeave = async () => {
    setLeaveFormError('');
    if (!leaveForm.from_date || !leaveForm.to_date) { setLeaveFormError('Please select from and to dates.'); return; }
    if (!leaveForm.reason.trim()) { setLeaveFormError('Please provide a reason.'); return; }
    if (new Date(leaveForm.from_date) > new Date(leaveForm.to_date)) { setLeaveFormError('From date cannot be after to date.'); return; }

    // Task K: Allow past from_date up to 30 days back
    const minLeaveDate = istDate(new Date(Date.now() - 30 * 24 * 3600 * 1000));
    if (leaveForm.from_date < minLeaveDate) {
      setLeaveFormError('Leave application cannot be dated more than 30 days in the past.');
      return;
    }

    setLeaveSubmitting(true);
    try {
      const { error } = await supabase.from('leave_applications').insert({
        employee_id: activeEmployee.id, leave_type: leaveForm.leave_type, from_date: leaveForm.from_date,
        to_date: leaveForm.to_date, reason: leaveForm.reason, status: 'pending',
      });
      if (error) throw error;

      try {
        await sendResendEmail({
          to: import.meta.env.VITE_HR_EMAIL || 'hrtosbs@gmail.com',
          subject: `Leave Application — ${escapeHtml(activeEmployee.full_name)}`,
          html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <div style="background: #1a2d4a; padding: 24px; border-radius: 8px 8px 0 0;">
              <h1 style="color: #c8922a; margin: 0; font-size: 22px;">TOSBS Leave Application</h1>
            </div>
            <div style="background: #f8fafc; padding: 24px; border-radius: 0 0 8px 8px; border: 1px solid #e2e8f0;">
              <table style="width: 100%; border-collapse: collapse;">
                <tr><td style="padding: 8px 0; color: #64748b; width: 140px;">Employee</td><td style="padding: 8px 0; font-weight: 600; color: #0f172a;">${escapeHtml(activeEmployee.full_name)}</td></tr>
                <tr><td style="padding: 8px 0; color: #64748b;">Leave Type</td><td style="padding: 8px 0; color: #0f172a;">${escapeHtml(leaveForm.leave_type)}</td></tr>
                <tr><td style="padding: 8px 0; color: #64748b;">From</td><td style="padding: 8px 0; color: #0f172a;">${escapeHtml(leaveForm.from_date)}</td></tr>
                <tr><td style="padding: 8px 0; color: #64748b;">To</td><td style="padding: 8px 0; color: #0f172a;">${escapeHtml(leaveForm.to_date)}</td></tr>
                <tr><td style="padding: 8px 0; color: #64748b;">Reason</td><td style="padding: 8px 0; color: #0f172a;">${escapeHtml(leaveForm.reason)}</td></tr>
              </table>
            </div>
          </div>`
        });
      } catch (e) { console.error('Leave email failed:', e); }

      setLeaveForm({ leave_type: 'CL', from_date: '', to_date: '', reason: '' });
      loadEmployeeLeaves(activeEmployee.id);
      // Task K: Deleted stray loadReimbursements call
      alert('Leave application submitted successfully. HR will review it shortly.');
    } catch (err) {
      console.error(err);
      setLeaveFormError('Failed to submit. Please try again.');
    }
    setLeaveSubmitting(false);
  };

  const handleLeaveVerdict = async (leave, verdict, hrNote = '') => {
    if (!hrUser) { alert('Unauthorized: HR Admin access required.'); return; }
    try {
      const { error: appErr } = await supabase.from('leave_applications').update({
        status: verdict,
        hr_note: hrNote,
        reviewed_at: new Date().toISOString()
      }).eq('id', leave.id);

      if (appErr) {
        console.error('Error updating leave application:', appErr);
        alert('Failed to update leave application: ' + appErr.message);
        return;
      }

      const failedDates = [];

      if (verdict === 'approved') {
        const start = new Date(leave.from_date);
        const end = new Date(leave.to_date);
        const dates = [];
        for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) dates.push(istDate(d));

        for (const date of dates) {
          try {
            const dow = new Date(date + 'T00:00:00').getDay();
            const isHoliday = isDateHoliday(date, holidays);

            // Rule A: Do NOT write 'leave' attendance rows for Sundays or holidays
            if (dow === 0 || isHoliday) continue;

            // Rule A: Skip dates where the employee already has status 'present' (do not overwrite worked days)
            const { data: existing, error: fetchErr } = await supabase
              .from('attendance')
              .select('id, status')
              .eq('employee_id', leave.employee_id)
              .eq('date', date)
              .maybeSingle();

            if (fetchErr) throw fetchErr;

            if (existing) {
              const exSt = (existing.status || '').toLowerCase().trim();
              if (exSt === 'present' || exSt === 'p') continue; // Do not overwrite worked days
              const { error: updateErr } = await supabase
                .from('attendance')
                .update({ status: 'leave', work_type: 'leave' })
                .eq('id', existing.id);
              if (updateErr) throw updateErr;
            } else {
              const { error: insertErr } = await supabase
                .from('attendance')
                .insert({ employee_id: leave.employee_id, date, status: 'leave', work_type: 'leave' });
              if (insertErr) throw insertErr;
            }
          } catch (dateErr) {
            console.error(`Failed to record leave attendance on ${date}:`, dateErr);
            failedDates.push(`${date}: ${dateErr.message || 'failed'}`);
          }
        }

        try {
          const { data: empData } = await supabase.from('profiles').select('email, full_name').eq('id', leave.employee_id).single();
          if (empData?.email) {
            await sendResendEmail({
              to: empData.email,
              subject: `Leave Approved ✓ — TOSBS`,
              html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
                <div style="background: #1a2d4a; padding: 24px; border-radius: 8px 8px 0 0;"><h1 style="color: #c8922a; margin: 0; font-size: 22px;">TOSBS Leave Update</h1></div>
                <div style="background: #f8fafc; padding: 24px; border-radius: 0 0 8px 8px; border: 1px solid #e2e8f0;">
                  <p style="color: #475569;">Dear ${escapeHtml(empData.full_name)}, your leave from <strong>${escapeHtml(leave.from_date)}</strong> to <strong>${escapeHtml(leave.to_date)}</strong> has been approved.</p>
                  ${hrNote ? `<p style="color: #475569;"><strong>HR Note:</strong> ${escapeHtml(hrNote)}</p>` : ''}
                </div>
              </div>`
            });
          }
        } catch (e) { console.error('Verdict email failed:', e); }
      }

      loadHrLeaves();
      if (failedDates.length > 0) {
        alert(`Leave ${verdict}, but attendance row updates failed for:\n` + failedDates.join('\n'));
      } else {
        alert(`Leave ${verdict} successfully.`);
      }

      if (hrSalaryEmployee) {
        computeSalary(hrSalaryEmployee, salaryMonth);
      }
    } catch (err) {
      console.error('Error handling leave verdict:', err);
      alert('Failed to process leave decision: ' + (err.message || 'Unknown error'));
    }
  };

  // ---------- Celebrations & Notifications ----------
  const fetchAllAnnouncements = async (empId = null) => {
    try {
      const { data: profAnns } = await supabase.from('profiles').select('*').eq('role', 'announcement').order('created_at', { ascending: false });
      
      let notifAnns = [];
      try {
        let notifQuery = supabase.from('notifications').select('*');
        if (empId) {
          notifQuery = notifQuery.or(`employee_id.eq.${empId},employee_id.is.null`);
        } else {
          notifQuery = notifQuery.is('employee_id', null);
        }
        const res = await notifQuery.order('created_at', { ascending: false }).limit(30);
        notifAnns = res.data || [];
      } catch (e) {}

      const mappedProfAnns = (profAnns || []).map(p => ({
        id: p.id,
        title: p.full_name,
        message: p.job_title || '',
        start_date: p.dob || (p.created_at ? p.created_at.split('T')[0] : ''),
        scheduled_date: p.dob || (p.created_at ? p.created_at.split('T')[0] : ''),
        end_date: p.employee_code || null,
        image_url: p.photo_status || null,
        is_announcement: true,
        created_at: p.created_at
      }));

      const rawNotifs = (notifAnns || [])
        .filter(n => {
          // Do not expose lead-only compliance alerts in employee notification feeds
          if (empId && !n.employee_id && n.is_announcement === false && String(n.message || '').includes('<!--LEAD_ONLY:')) {
            return false;
          }
          return true;
        })
        .map(n => ({
          ...n,
          is_announcement: n.is_announcement !== false,
        }));

      const combined = [...mappedProfAnns];
      for (const n of rawNotifs) {
        if (!combined.some(c => c.id === n.id)) {
          combined.push(n);
        }
      }
      combined.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      return combined;
    } catch (err) {
      console.error('Error fetching announcements:', err);
      return [];
    }
  };

  const loadCelebrationsAndNotifications = async (empId) => {
    try {
      const today = new Date();
      const todayISO = istDate();

      try {
        const { data: rpcData } = await supabase.rpc('get_todays_celebrations');
        const todays = (rpcData || []).map(r => ({ employeeId: r.employee_id, name: r.full_name, position: r.position, type: r.celebration_type }));
        setCelebrations(todays);
      } catch (e) {}
      setFestivalsToday(getTodaysFestivals());

      try {
        const { data: wishesToday } = await supabase.from('wishes').select('to_employee_id').eq('from_employee_id', empId).eq('occasion_date', todayISO);
        setSentWishesToday((wishesToday || []).map(w => w.to_employee_id));

        const { data: myWishes } = await supabase.from('wishes').select('*').eq('to_employee_id', empId).eq('occasion_date', todayISO);
        let wishesWithNames = myWishes || [];
        if (wishesWithNames.length) {
          const fromIds = [...new Set(wishesWithNames.map(w => w.from_employee_id))];
          const { data: fromProfiles } = await supabase.from('profiles').select('id, full_name').in('id', fromIds);
          const fromMap = Object.fromEntries((fromProfiles || []).map(p => [p.id, p.full_name]));
          wishesWithNames = wishesWithNames.map(w => ({ ...w, from_name: fromMap[w.from_employee_id] || 'A colleague' }));
        }
        setWishesReceived(wishesWithNames);
      } catch (e) {}

      const allNotifs = await fetchAllAnnouncements(empId);
      setNotifications(allNotifs || []);

      // Show popup for latest unseen active announcement
      const latestAnnouncement = (allNotifs || []).find(n => {
        if (!n.is_announcement) return false;
        const { startDate, endDate } = getAnnouncementDates(n);
        if (startDate && startDate > todayISO) return false;
        if (endDate && endDate < todayISO) return false;
        return true;
      });
      if (latestAnnouncement) {
        const seenKey = `seen_ann_${latestAnnouncement.id}`;
        if (!sessionStorage.getItem(seenKey)) {
          setCurrentPopupAnnouncement(latestAnnouncement);
          setShowAnnouncementPopup(true);
          sessionStorage.setItem(seenKey, 'true');
        }
      }
    } catch (err) { console.error('Error loading celebrations:', err); }
  };

  const loadHrCelebrations = async () => {
    try {
      try {
        const { data: rpcData } = await supabase.rpc('get_todays_celebrations');
        const todays = (rpcData || []).map(r => ({ employeeId: r.employee_id, name: r.full_name, position: r.position, type: r.celebration_type }));
        setCelebrations(todays);
      } catch (e) {}
      setFestivalsToday(getTodaysFestivals());

      const allNotifs = await fetchAllAnnouncements();
      setNotifications(allNotifs || []);
    } catch (err) { console.error('Error loading HR celebrations:', err); }
  };

  const sendWish = async (toEmployeeId, occasionType) => {
    try {
      const todayISO = istDate();
      const message = occasionType === 'birthday' ? '🎉 Happy Birthday! Wishing you a fantastic year ahead!' : '🎊 Happy Work Anniversary! Congrats on another great year!';
      const { error } = await supabase.from('wishes').insert({
        to_employee_id: toEmployeeId, from_employee_id: activeEmployee.id, occasion_type: occasionType, occasion_date: todayISO, message,
      });
      if (error) {
        if (error.code === '23505') { alert('You already wished them today! 🎉'); return; }
        throw error;
      }
      setSentWishesToday(prev => [...prev, toEmployeeId]);
    } catch (err) { console.error(err); alert('Failed to send wish.'); }
  };
const loadReimbursements = async (empId) => {
    try {
      const { data } = await supabase.from('reimbursements').select('*').eq('employee_id', empId).order('submitted_at', { ascending: false });
      setReimbursements(data || []);
    } catch (err) { console.error(err); }
  };

  const loadHrReimbursements = async () => {
    try {
      const { data, error } = await supabase.from('reimbursements').select('*, profiles(full_name, email, position)').order('submitted_at', { ascending: false });
      if (error) {
        console.error('Error loading HR reimbursements:', error);
        return;
      }
      setHrReimbursements(data || []);
    } catch (err) {
      console.error('Error loading HR reimbursements:', err);
    }
  };

  const handleReimbReceiptUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = () => {
      setReimbReceiptFile(file.name);
      setReimbForm(prev => ({ ...prev, receipt_url: reader.result }));
    };
    reader.readAsDataURL(file);
  };

  const addExpenseRow = () => setReimbForm(prev => ({ ...prev, expenses: [...prev.expenses, { category: 'Travel', description: '', amount: '' }] }));
  const removeExpenseRow = (i) => setReimbForm(prev => ({ ...prev, expenses: prev.expenses.filter((_, idx) => idx !== i) }));
  const updateExpenseRow = (i, field, value) => setReimbForm(prev => {
    const updated = [...prev.expenses];
    updated[i] = { ...updated[i], [field]: value };
    return { ...prev, expenses: updated };
  });

  const getTotalAmount = () => reimbForm.expenses.reduce((sum, e) => sum + (parseFloat(e.amount) || 0), 0);

  const handleSubmitReimbursement = async () => {
    setReimbFormError('');
    if (!reimbForm.client_name.trim()) { setReimbFormError('Please enter client/place name.'); return; }
    if (!reimbForm.work_description.trim()) { setReimbFormError('Please describe the work done.'); return; }
    if (!reimbForm.date) { setReimbFormError('Please select the date.'); return; }
    if (reimbForm.expenses.some(e => !e.description.trim() || !e.amount)) { setReimbFormError('Please fill all expense details.'); return; }
    const total = getTotalAmount();
    if (total <= 0) { setReimbFormError('Total amount must be greater than 0.'); return; }

    setReimbSubmitting(true);
    try {
      const { error } = await supabase.from('reimbursements').insert({
        employee_id: activeEmployee.id,
        date: reimbForm.date,
        client_name: reimbForm.client_name,
        work_description: reimbForm.work_description,
        start_time: reimbForm.start_time,
        end_time: reimbForm.end_time,
        expenses: reimbForm.expenses,
        total_amount: total,
        receipt_url: reimbForm.receipt_url || null,
        status: 'pending',
      });
      if (error) throw error;

      // Email HR
      try {
        await sendResendEmail({
          to: import.meta.env.VITE_HR_EMAIL || 'hrtosbs@gmail.com',
          subject: `Reimbursement Request — ${escapeHtml(activeEmployee.full_name)} — ₹${total.toFixed(2)}`,
          html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto">
            <div style="background:#1a2d4a;padding:24px;border-radius:8px 8px 0 0">
              <h1 style="color:#c8922a;margin:0;font-size:22px">TOSBS Reimbursement Request</h1>
            </div>
            <div style="background:#f8fafc;padding:24px;border-radius:0 0 8px 8px;border:1px solid #e2e8f0">
              <table style="width:100%;border-collapse:collapse">
                <tr><td style="padding:8px 0;color:#64748b;width:160px">Employee</td><td style="padding:8px 0;font-weight:600;color:#0f172a">${escapeHtml(activeEmployee.full_name)}</td></tr>
                <tr><td style="padding:8px 0;color:#64748b">Date</td><td style="padding:8px 0;color:#0f172a">${escapeHtml(reimbForm.date)}</td></tr>
                <tr><td style="padding:8px 0;color:#64748b">Client / Place</td><td style="padding:8px 0;color:#0f172a">${escapeHtml(reimbForm.client_name)}</td></tr>
                <tr><td style="padding:8px 0;color:#64748b">Work Done</td><td style="padding:8px 0;color:#0f172a">${escapeHtml(reimbForm.work_description)}</td></tr>
                <tr><td style="padding:8px 0;color:#64748b">Total Amount</td><td style="padding:8px 0;font-weight:700;color:#c8922a;font-size:18px">₹${total.toFixed(2)}</td></tr>
              </table>
              <div style="margin-top:16px;padding:12px;background:#fef3c7;border-radius:6px;border-left:4px solid #c8922a">
                <p style="margin:0;color:#92400e;font-size:14px">Please log in to approve or reject this reimbursement request.</p>
              </div>
            </div>
          </div>`
        });
      } catch (e) { console.error('Reimb email failed:', e); }

      setReimbForm({ date: istDate(), client_name: '', work_description: '', start_time: '', end_time: '', expenses: [{ category: 'Travel', description: '', amount: '' }], receipt_url: '' });
      setReimbReceiptFile(null);
      loadReimbursements(activeEmployee.id);
      alert('Reimbursement request submitted! HR will review it shortly.');
    } catch (err) {
      console.error(err);
      setReimbFormError('Failed to submit. Please try again.');
    }
    setReimbSubmitting(false);
  };

  const handleReimbVerdict = async (reimb, verdict, hrNote = '') => {
    if (!hrUser) { alert('Unauthorized: HR Admin access required.'); return; }
    try {
      const { error } = await supabase.from('reimbursements').update({
        status: verdict,
        hr_note: hrNote,
        reviewed_at: new Date().toISOString(),
        paid_date: verdict === 'approved' ? istDate() : null,
      }).eq('id', reimb.id);

      if (error) {
        console.error('Error updating reimbursement:', error);
        alert('Failed to update reimbursement: ' + error.message);
        return;
      }

      loadHrReimbursements();
      if (hrSalaryEmployee) {
        computeSalary(hrSalaryEmployee, salaryMonth);
      }
      alert(`Reimbursement ${verdict} successfully.`);
    } catch (err) {
      console.error('Error in handleReimbVerdict:', err);
      alert('Failed to update reimbursement: ' + (err.message || 'Unknown error'));
    }
  };

  const exportReimbursementsExcel = () => {
    try {
      const rows = hrReimbursements.map(r => ({
        'Employee': r.profiles?.full_name || '—',
        'Email': r.profiles?.email || '—',
        'Position': r.profiles?.position || '—',
        'Date': r.date,
        'Client / Place': r.client_name,
        'Work Description': r.work_description,
        'Start Time': r.start_time || '—',
        'End Time': r.end_time || '—',
        'Expenses': (r.expenses || []).map(e => `${e.category}: ${e.description} (₹${e.amount})`).join(' | '),
        'Total Amount (₹)': r.total_amount,
        'Status': r.status,
        'HR Note': r.hr_note || '—',
        'Paid Date': r.paid_date || '—',
        'Submitted At': r.submitted_at ? new Date(r.submitted_at).toLocaleDateString('en-IN') : '—',
      }));
      const ws = XLSX.utils.json_to_sheet(rows);
      ws['!cols'] = [{ wch: 22 }, { wch: 28 }, { wch: 22 }, { wch: 12 }, { wch: 22 }, { wch: 35 }, { wch: 12 }, { wch: 12 }, { wch: 50 }, { wch: 16 }, { wch: 12 }, { wch: 25 }, { wch: 14 }, { wch: 18 }];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Reimbursements');
      XLSX.writeFile(wb, `TOSBS_Reimbursements_${istDate()}.xlsx`);
    } catch (err) { console.error(err); alert('Export failed.'); }
  };

  // ---------- Resignation Handlers ----------
  const loadEmployeeResignation = async (empId) => {
    if (!empId) return;
    try {
      const { data, error } = await supabase
        .from('resignations')
        .select('*')
        .eq('employee_id', empId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error && error.code !== 'PGRST116') {
        console.error('Error loading resignation:', error);
        return;
      }

      if (data) {
        const todayStr = istDate();
        // Check 5-day auto-deactivation
        if ((data.status === 'notice_period' || data.status === 'approved') && data.notice_end_date) {
          const endD = new Date(data.notice_end_date);
          const autoDeactD = new Date(endD);
          autoDeactD.setDate(autoDeactD.getDate() + 5);
          const autoDeactStr = istDate(autoDeactD);

          if (todayStr >= autoDeactStr) {
            await supabase.from('resignations').update({ status: 'deactivated', deactivated_at: new Date().toISOString() }).eq('id', data.id);
            await supabase.from('profiles').update({ status: 'resigned' }).eq('id', empId);
            data.status = 'deactivated';
            alert('Your notice period has completed and your account has been deactivated. Thank you for your service at TOSBS.');
            await supabase.auth.signOut();
            setActiveEmployee(null);
            setCurrentView('splash');
            return;
          }
        }
        setMyResignation(data);
      } else {
        setMyResignation(null);
      }
    } catch (err) {
      console.error('Error loading resignation:', err);
    }
  };

  const loadHrResignations = async () => {
    try {
      const { data, error } = await supabase
        .from('resignations')
        .select('*, profiles(id, full_name, email, position, status)')
        .order('created_at', { ascending: false });

      if (error) {
        console.error('Error loading HR resignations:', error);
        return;
      }

      const todayStr = istDate();
      const updatedList = [];

      for (const r of (data || [])) {
        // Check 5-day auto-deactivation
        if ((r.status === 'notice_period' || r.status === 'approved') && r.notice_end_date) {
          const endD = new Date(r.notice_end_date);
          const autoDeactD = new Date(endD);
          autoDeactD.setDate(autoDeactD.getDate() + 5);
          const autoDeactStr = istDate(autoDeactD);

          if (todayStr >= autoDeactStr) {
            await supabase.from('resignations').update({ status: 'deactivated', deactivated_at: new Date().toISOString() }).eq('id', r.id);
            await supabase.from('profiles').update({ status: 'resigned' }).eq('id', r.employee_id);
            r.status = 'deactivated';
          }
        }
        updatedList.push(r);
      }

      setHrResignations(updatedList);
    } catch (err) {
      console.error('Error in loadHrResignations:', err);
    }
  };

  const handleApplyResignation = async () => {
    setResignationError('');
    if (!resignationForm.reason.trim()) {
      setResignationError('Please provide a reason for resignation.');
      return;
    }
    if (!resignationForm.requested_last_day) {
      setResignationError('Please select your desired last working day.');
      return;
    }

    setResignationSubmitting(true);
    try {
      const { error } = await supabase.from('resignations').insert({
        employee_id: activeEmployee.id,
        reason: resignationForm.reason.trim(),
        requested_last_day: resignationForm.requested_last_day,
        notes: resignationForm.notes?.trim() || null,
        status: 'pending',
      });

      if (error) throw error;

      // Broadcast notification to HR
      try {
        await supabase.from('notifications').insert({
          employee_id: null,
          type: 'resignation',
          title: `📄 New Resignation Request — ${activeEmployee.full_name}`,
          message: `${activeEmployee.full_name} (${activeEmployee.position || 'Employee'}) has submitted a resignation request with desired last day ${resignationForm.requested_last_day}. Reason: ${resignationForm.reason}`,
          is_announcement: false,
        });
      } catch (ne) { console.error('Notification insert failed:', ne); }

      alert('Resignation request submitted successfully. HR will review and assign your notice period.');
      setResignationForm({ reason: '', requested_last_day: '', notes: '' });
      loadEmployeeResignation(activeEmployee.id);
    } catch (err) {
      console.error(err);
      setResignationError(err.message || 'Failed to submit resignation. Please try again.');
    }
    setResignationSubmitting(false);
  };

  const handleApproveResignation = async (resignationId, employeeId, noticeDays, startDate, hrNote = '') => {
    if (!hrUser) { alert('Unauthorized: HR Admin access required.'); return; }
    const days = (noticeDays !== undefined && noticeDays !== null && noticeDays !== '' && !isNaN(parseInt(noticeDays))) ? parseInt(noticeDays) : 30;
    const start = startDate || istDate();
    const startD = new Date(start);
    const endD = new Date(startD);
    endD.setDate(endD.getDate() + days);
    const endDate = istDate(endD);

    try {
      const { error } = await supabase.from('resignations').update({
        status: 'notice_period',
        notice_period_days: days,
        notice_start_date: start,
        notice_end_date: endDate,
        hr_note: hrNote || null,
        approved_at: new Date().toISOString(),
      }).eq('id', resignationId);

      if (error) throw error;

      // Notify employee
      try {
        const noticeDesc = days === 0 ? 'Immediate Exit (0 Days Notice)' : `${days} Days Notice (from ${start} to ${endDate})`;
        await supabase.from('notifications').insert({
          employee_id: employeeId,
          type: 'resignation',
          title: '📋 Resignation Approved & Notice Period Assigned',
          message: `Your resignation has been approved. Notice period: ${noticeDesc}.`,
          is_announcement: false,
        });
      } catch (ne) { console.error('Notify emp failed:', ne); }

      // Send official Resignation Acceptance Email directly via Resend
      let emailSentSuccess = false;
      try {
        const emp = employees.find(e => e.id === employeeId);
        if (emp?.email) {
          const emailRes = await sendResignationAcceptanceEmail(emp, {
            notice_period_days: days,
            notice_start_date: start,
            notice_end_date: endDate,
            hr_note: hrNote
          });
          if (emailRes.success) emailSentSuccess = true;
        }
      } catch (emErr) {
        console.error('Failed to dispatch resignation acceptance email:', emErr);
      }

      alert(days === 0
        ? `Resignation approved! Immediate exit assigned (Last Working Day: ${endDate}). Account will auto-deactivate 5 days after.${emailSentSuccess ? '\n✉️ Formal acceptance email delivered to employee.' : ''}`
        : `Resignation approved! Notice period set to ${days} days (Ends on ${endDate}). Account will auto-deactivate 5 days after notice ends.${emailSentSuccess ? '\n✉️ Formal acceptance email delivered to employee.' : ''}`
      );
      loadHrResignations();
      loadEmployees();
    } catch (err) {
      console.error(err);
      alert('Failed to approve resignation: ' + err.message);
    }
  };

  const handleRejectResignation = async (resignationId, employeeId, hrNote = '') => {
    if (!hrUser) { alert('Unauthorized: HR Admin access required.'); return; }
    try {
      const { error } = await supabase.from('resignations').update({
        status: 'rejected',
        hr_note: hrNote || null,
        reviewed_at: new Date().toISOString(),
      }).eq('id', resignationId);

      if (error) throw error;

      // Notify employee
      try {
        await supabase.from('notifications').insert({
          employee_id: employeeId,
          type: 'resignation',
          title: '❌ Resignation Request Rejected',
          message: `Your resignation request has been rejected by HR.${hrNote ? ' Note: ' + hrNote : ''} Please contact HR for discussion.`,
          is_announcement: false,
        });
      } catch (ne) { console.error('Notify emp failed:', ne); }

      alert('Resignation request rejected.');
      loadHrResignations();
    } catch (err) {
      console.error(err);
      alert('Failed to reject resignation.');
    }
  };

  const handleDeactivateResignedEmployee = async (resignationId, employeeId) => {
    if (!hrUser) { alert('Unauthorized: HR Admin access required.'); return; }
    if (!confirm('Are you sure you want to deactivate this employee account? They will no longer be able to log in or appear in attendance/salary sheets.')) return;
    try {
      await supabase.from('profiles').update({ status: 'resigned' }).eq('id', employeeId);
      await supabase.from('resignations').update({
        status: 'deactivated',
        deactivated_at: new Date().toISOString(),
      }).eq('id', resignationId);

      if (hrSalaryEmployee === employeeId) {
        setHrSalaryEmployee('');
        setSalaryBreakdown(null);
      }
      if (hrAttendanceEmployee === employeeId) {
        setHrAttendanceEmployee('all');
      }

      alert('Employee account has been deactivated successfully.');
      await Promise.all([loadHrResignations(), loadEmployees()]);
      loadHrAttendance();
    } catch (err) {
      console.error(err);
      alert('Failed to deactivate account.');
    }
  };

  const handleToggleEmployeeActiveStatus = async (emp) => {
    if (!hrUser) { alert('Unauthorized: HR Admin access required.'); return; }
    if (!emp) return;
    const currentlyDeactivated = isEmployeeDeactivated(emp);
    const nextStatus = currentlyDeactivated ? 'approved' : 'inactive';
    const confirmMsg = currentlyDeactivated
      ? `Reactivate ${emp.full_name}'s account? They will regain login access and appear in attendance and salary sheets.`
      : `Deactivate ${emp.full_name}'s account? They will be blocked from logging in and removed from attendance and salary sheets.`;

    if (!window.confirm(confirmMsg)) return;
    try {
      const { error } = await supabase.from('profiles').update({ status: nextStatus }).eq('id', emp.id);
      if (error) throw error;

      if (!currentlyDeactivated) {
        if (hrSalaryEmployee === emp.id) {
          setHrSalaryEmployee('');
          setSalaryBreakdown(null);
        }
        if (hrAttendanceEmployee === emp.id) {
          setHrAttendanceEmployee('all');
        }
      }

      if (selectedEmp?.id === emp.id) {
        setSelectedEmp({ ...selectedEmp, status: nextStatus });
      }
      await loadEmployees();
      loadHrAttendance();
      alert(currentlyDeactivated ? `${emp.full_name}'s account has been reactivated.` : `${emp.full_name}'s account has been deactivated.`);
    } catch (err) {
      console.error('Error toggling employee active status:', err);
      alert('Failed to update employee status: ' + (err.message || 'Unknown error'));
    }
  };

  const exportResignationsExcel = () => {
    try {
      const rows = hrResignations.map(r => ({
        'Employee': r.profiles?.full_name || '—',
        'Email': r.profiles?.email || '—',
        'Position': r.profiles?.position || '—',
        'Reason': r.reason || '—',
        'Requested Last Day': r.requested_last_day || '—',
        'Notice Period (Days)': r.notice_period_days || '—',
        'Notice Start Date': r.notice_start_date || '—',
        'Notice End Date': r.notice_end_date || '—',
        'Status': r.status,
        'HR Note': r.hr_note || '—',
        'Approved At': r.approved_at ? new Date(r.approved_at).toLocaleDateString('en-IN') : '—',
        'Deactivated At': r.deactivated_at ? new Date(r.deactivated_at).toLocaleDateString('en-IN') : '—',
        'Applied At': r.created_at ? new Date(r.created_at).toLocaleDateString('en-IN') : '—',
      }));
      const ws = XLSX.utils.json_to_sheet(rows);
      ws['!cols'] = [{ wch: 22 }, { wch: 28 }, { wch: 22 }, { wch: 30 }, { wch: 18 }, { wch: 18 }, { wch: 16 }, { wch: 16 }, { wch: 14 }, { wch: 25 }, { wch: 16 }, { wch: 16 }, { wch: 16 }];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Resignations');
      XLSX.writeFile(wb, `TOSBS_Resignations_${istDate()}.xlsx`);
    } catch (err) { console.error(err); alert('Export failed.'); }
  };
  
  const isNewJoiner = (emp) => {
    if (!emp) return false;
    if (offerLettersMap && offerLettersMap[emp.id]) return true;
    if (['invited', 'registered', 'details_filled', 'digilocker_verified'].includes(emp.status)) return true;
    if (emp.id && !emp.id.startsWith('a1000001-')) return true;
    if (emp.created_at && new Date(emp.created_at) > new Date('2026-08-15T00:00:00Z')) return true;
    return false;
  };

  const loadAllOfferLetters = async () => {
    try {
      const { data, error } = await supabase
        .from('employee_documents')
        .select('*')
        .eq('document_type', 'offer_letter');
      if (error) throw error;
      const map = {};
      (data || []).forEach(doc => {
        try {
          map[doc.employee_id] = {
            id: doc.id,
            data: typeof doc.file_url === 'string' && doc.file_url.startsWith('{') ? JSON.parse(doc.file_url) : null,
            created_at: doc.uploaded_at || doc.created_at
          };
        } catch (e) {
          console.error("Error parsing offer letter payload:", e);
        }
      });
      setOfferLettersMap(map);
    } catch (err) {
      console.error('Error loading offer letters:', err);
    }
  };

  const loadAllExitLetters = async () => {
    try {
      const { data, error } = await supabase
        .from('employee_documents')
        .select('*')
        .in('document_type', ['relieving_letter', 'experience_letter']);
      if (error) throw error;
      const relMap = {};
      const expMap = {};
      (data || []).forEach(doc => {
        try {
          const parsed = typeof doc.file_url === 'string' && doc.file_url.startsWith('{') ? JSON.parse(doc.file_url) : null;
          const rec = {
            id: doc.id,
            data: parsed,
            created_at: doc.uploaded_at || doc.created_at
          };
          if (doc.document_type === 'relieving_letter') {
            relMap[doc.employee_id] = rec;
          } else if (doc.document_type === 'experience_letter') {
            expMap[doc.employee_id] = rec;
          }
        } catch (e) {
          console.error("Error parsing exit letter payload:", e);
        }
      });
      setRelievingLettersMap(relMap);
      setExperienceLettersMap(expMap);
    } catch (err) {
      console.error('Error loading exit letters:', err);
    }
  };

  const loadHrNotes = async () => {
    setHrNotesLoading(true);
    try {
      const { data, error } = await supabase
        .from('employee_documents')
        .select('*')
        .eq('document_type', 'hr_note')
        .order('created_at', { ascending: false });

      if (error) throw error;

      const parsedNotes = (data || []).map(doc => {
        let noteData = {};
        try {
          noteData = typeof doc.file_url === 'string' && doc.file_url.startsWith('{')
            ? JSON.parse(doc.file_url)
            : { title: doc.file_name || 'HR Note', content: doc.file_url || '' };
        } catch (e) {
          noteData = { title: doc.file_name || 'HR Note', content: doc.file_url || '' };
        }
        return {
          id: doc.id,
          employee_id: doc.employee_id,
          title: noteData.title || doc.file_name || 'Untitled Note',
          content: noteData.content || '',
          category: noteData.category || 'General',
          priority: noteData.priority || 'normal',
          is_pinned: !!noteData.is_pinned,
          tags: Array.isArray(noteData.tags) ? noteData.tags : (typeof noteData.tags === 'string' && noteData.tags ? noteData.tags.split(',').map(t => t.trim()) : []),
          created_at: doc.uploaded_at || doc.created_at,
          updated_at: noteData.updated_at || doc.uploaded_at || doc.created_at,
          created_by: noteData.created_by || 'HR Admin'
        };
      });

      setHrNotes(parsedNotes);
    } catch (err) {
      console.error('Error loading HR notes:', err);
    } finally {
      setHrNotesLoading(false);
    }
  };

  const handleSaveHrNote = async (e) => {
    if (e) e.preventDefault();
    if (!hrUser) { alert('Unauthorized: HR Admin access required.'); return; }
    if (!noteForm.title.trim() || !noteForm.content.trim()) {
      alert('Please fill in both title and content for the note.');
      return;
    }

    const notePayload = {
      title: noteForm.title.trim(),
      content: noteForm.content.trim(),
      category: noteForm.category || 'General',
      priority: noteForm.priority || 'normal',
      is_pinned: !!noteForm.is_pinned,
      tags: typeof noteForm.tags === 'string'
        ? noteForm.tags.split(',').map(t => t.trim()).filter(Boolean)
        : (noteForm.tags || []),
      created_by: hrUser?.email || 'HR Admin',
      updated_at: new Date().toISOString()
    };

    const empIdToUse = noteForm.employee_id || (employees && employees.length > 0 ? employees[0].id : null);

    try {
      if (editingNote) {
        const { error } = await supabase
          .from('employee_documents')
          .update({
            employee_id: empIdToUse,
            file_name: notePayload.title,
            file_url: JSON.stringify(notePayload)
          })
          .eq('id', editingNote.id);

        if (error) throw error;
      } else {
        const { error } = await supabase
          .from('employee_documents')
          .insert({
            employee_id: empIdToUse,
            document_type: 'hr_note',
            file_name: notePayload.title,
            file_url: JSON.stringify(notePayload)
          });

        if (error) throw error;
      }

      setShowAddNoteModal(false);
      setEditingNote(null);
      setNoteForm({
        title: '',
        content: '',
        category: 'General',
        employee_id: '',
        priority: 'normal',
        is_pinned: false,
        tags: ''
      });
      loadHrNotes();
    } catch (err) {
      console.error('Error saving HR note:', err);
      alert('Failed to save HR note: ' + (err.message || 'Unknown error'));
    }
  };

  const handleDeleteHrNote = async (noteId) => {
    if (!hrUser) { alert('Unauthorized: HR Admin access required.'); return; }
    if (!window.confirm('Are you sure you want to delete this confidential HR note?')) return;
    try {
      const { error } = await supabase
        .from('employee_documents')
        .delete()
        .eq('id', noteId);

      if (error) throw error;
      setHrNotes(prev => prev.filter(n => n.id !== noteId));
    } catch (err) {
      console.error('Error deleting HR note:', err);
      alert('Failed to delete note: ' + err.message);
    }
  };

  const handleTogglePinNote = async (note) => {
    if (!hrUser) { alert('Unauthorized: HR Admin access required.'); return; }
    const updatedPayload = {
      title: note.title,
      content: note.content,
      category: note.category,
      priority: note.priority,
      is_pinned: !note.is_pinned,
      tags: note.tags,
      created_by: note.created_by,
      updated_at: new Date().toISOString()
    };

    try {
      const { error } = await supabase
        .from('employee_documents')
        .update({
          file_url: JSON.stringify(updatedPayload)
        })
        .eq('id', note.id);

      if (error) throw error;
      setHrNotes(prev => prev.map(n => n.id === note.id ? { ...n, is_pinned: !n.is_pinned } : n));
    } catch (err) {
      console.error('Error updating pin status:', err);
    }
  };

  // Performance Management System Handlers (Ruchi & HR)
  const loadPerformanceData = async () => {
    setPerformanceLoading(true);
    try {
      const { data, error } = await supabase
        .from('employee_documents')
        .select('*')
        .eq('document_type', 'performance_task')
        .order('uploaded_at', { ascending: false });

      if (error) throw error;

      const parsedTasks = (data || []).map(doc => {
        let taskData = {};
        try {
          taskData = typeof doc.file_url === 'string' && doc.file_url.startsWith('{')
            ? JSON.parse(doc.file_url)
            : { title: doc.file_name || 'Assigned Task' };
        } catch (e) {
          taskData = { title: doc.file_name || 'Assigned Task' };
        }
        return {
          ...taskData,
          doc_id: doc.id,
          employee_id: doc.employee_id,
          id: taskData.id || doc.id
        };
      });

      setPerformanceTasks(parsedTasks);
    } catch (err) {
      console.error('Error loading performance tasks:', err);
    } finally {
      setPerformanceLoading(false);
    }
  };

  const loadEmployeePerformanceData = async (empId) => {
    if (!empId) return;
    setEmployeePerformanceLoading(true);
    try {
      const { data, error } = await supabase
        .from('employee_documents')
        .select('*')
        .eq('employee_id', empId)
        .eq('document_type', 'performance_task')
        .order('uploaded_at', { ascending: false });

      if (error) throw error;

      const parsed = (data || []).map(doc => {
        let taskData = {};
        try {
          taskData = typeof doc.file_url === 'string' && doc.file_url.startsWith('{')
            ? JSON.parse(doc.file_url)
            : { title: doc.file_name };
        } catch (e) {
          taskData = { title: doc.file_name };
        }
        return {
          ...taskData,
          doc_id: doc.id,
          employee_id: doc.employee_id,
          id: taskData.id || doc.id
        };
      });

      setEmployeeTasks(parsed);
    } catch (err) {
      console.error('Error loading employee performance tasks:', err);
    } finally {
      setEmployeePerformanceLoading(false);
    }
  };

  const handleUpdateTaskStatus = async (taskItem, newStatus) => {
    try {
      const actor = leadUser || hrUser || activeEmployee;
      const isLeadActor = Boolean(leadUser || hrUser);

      // Guard review-gated statuses & prevent self-approval / unauthorized status jumps
      if (newStatus === 'completed') {
        if (!isLeadActor || !canReviewTask(actor, taskItem)) {
          alert('Unauthorized: Only an authorized Team Lead / HR Admin (non-assignee) can approve and complete a task through the Lead Review workflow.');
          return;
        }
        if (taskItem.status !== 'completed') {
          if (REVIEWABLE_STATUSES.includes(taskItem.status)) {
            setSelectedReviewTask(taskItem);
            setReviewModalInitialTab('review');
            setIsReviewModalOpen(true);
          } else {
            alert('Task cannot be marked Completed directly. It must first be submitted by the employee and approved via Lead Review.');
          }
          return;
        }
      }

      if (newStatus === 'under_review') {
        await handleMarkUnderReview(taskItem);
        return;
      }

      if (newStatus === 'rework_required') {
        if (!isLeadActor || !canReviewTask(actor, taskItem)) {
          alert('Unauthorized: Only an authorized Lead / HR Admin can request rework.');
          return;
        }
        setSelectedReviewTask(taskItem);
        setReviewModalInitialTab('review');
        setIsReviewModalOpen(true);
        return;
      }

      if (!isLeadActor && activeEmployee && taskItem.employee_id !== activeEmployee.id) {
        alert('Unauthorized: You may only update tasks assigned to you.');
        return;
      }

      const now = new Date().toISOString();
      const updated = {
        ...taskItem,
        status: newStatus,
        updated_at: now
      };

      if (taskItem.doc_id) {
        const { error: updateErr } = await supabase
          .from('employee_documents')
          .update({
            file_url: JSON.stringify(updated),
            uploaded_at: now
          })
          .eq('id', taskItem.doc_id);
        if (updateErr) throw updateErr;
      }

      setPerformanceTasks(prev => prev.map(t => t.id === taskItem.id ? updated : t));
      if (activeEmployee) {
        setEmployeeTasks(prev => prev.map(t => t.id === taskItem.id ? updated : t));
      }
    } catch (err) {
      console.error('Error updating task status:', err);
      alert('Failed to update task status: ' + (err?.message || 'Permission or database error'));
    }
  };

  const handleMarkUnderReview = async (taskItem) => {
    const actor = leadUser || hrUser;
    if (!canReviewTask(actor, taskItem)) {
      alert('Unauthorized: Only an authorized Team Lead / HR Admin can claim or review this deliverable.');
      return;
    }
    try {
      const now = new Date().toISOString();
      const updated = buildMarkUnderReviewPayload({
        task: taskItem,
        reviewerName: actor?.name || 'Task Lead',
        now
      });

      if (taskItem.doc_id) {
        const { error } = await supabase
          .from('employee_documents')
          .update({
            file_url: JSON.stringify(updated),
            uploaded_at: now
          })
          .eq('id', taskItem.doc_id);
        if (error) throw error;
      }

      setPerformanceTasks(prev => prev.map(t => t.id === taskItem.id ? updated : t));
      setEmployeeTasks(prev => prev.map(t => t.id === taskItem.id ? updated : t));
      setSelectedReviewTask(prev => (prev?.id === updated.id ? updated : prev));
    } catch (err) {
      console.error('Error marking task under review:', err);
      alert('Failed to mark task Under Review: ' + err.message);
    }
  };

  const handleReviewDecision = async (taskItem, { decision, comments, instructions = '', correctionChecklist = [] }) => {
    const actor = leadUser || hrUser;
    if (!canReviewTask(actor, taskItem)) {
      throw new Error('Unauthorized: Only an authorized Team Lead / HR Admin can approve or request rework.');
    }
    const now = new Date().toISOString();
    const reviewerName = actor?.name || 'Task Lead';
    const updated = buildLeadReviewDecisionPayload({
      task: taskItem,
      decision,
      reviewerName,
      comments,
      instructions,
      correctionChecklist,
      now
    });

    if (taskItem.doc_id) {
      const { error } = await supabase
        .from('employee_documents')
        .update({
          file_url: JSON.stringify(updated),
          uploaded_at: now
        })
        .eq('id', taskItem.doc_id);
      if (error) throw error;
    }

    setPerformanceTasks(prev => prev.map(t => t.id === taskItem.id ? updated : t));
    setEmployeeTasks(prev => prev.map(t => t.id === taskItem.id ? updated : t));
    setSelectedReviewTask(updated);

    // Notify employee of review outcome (Phase 5 deduplicated + compliance/task routing)
    if (updated.employee_id) {
      try {
        const isComp = Boolean(updated.is_compliance || updated.compliance);
        const revNum = updated.review?.revision_count || 0;
        const subNum = updated.review?.submission_count || 1;
        if (decision === 'approved') {
          await dispatchNotification(
            supabase,
            {
              employee_id: updated.employee_id,
              title: isComp ? `✅ Compliance Approved — ${updated.title}` : `✅ Deliverable Approved — ${updated.title}`,
              message: `Your deliverable was reviewed and approved by ${reviewerName}. Status is now Completed and will be reflected on your Monthly Performance Report Card.`,
              category: isComp ? 'compliance' : 'tasks',
              event_type: isComp ? NOTIFICATION_EVENTS.COMPLIANCE_APPROVED : NOTIFICATION_EVENTS.TASK_APPROVED,
              dedupe_key: `approve_${updated.id}_sub${subNum}`,
              target_type: isComp ? 'compliance' : 'task',
              target_id: updated.id,
              target_lead: reviewerName,
              recipient_scope: 'employee',
              created_at: now
            },
            { existingNotifications: allSystemNotifications }
          );
        } else {
          const chkCount = Array.isArray(correctionChecklist) ? correctionChecklist.length : 0;
          await dispatchNotification(
            supabase,
            {
              employee_id: updated.employee_id,
              title: `↩️ Rework Requested — ${updated.title}`,
              message: `Lead ${reviewerName} requested revisions: ${comments}${chkCount > 0 ? ` (${chkCount} checklist item(s))` : ''}. Please review instructions and resubmit.`,
              category: isComp ? 'compliance' : 'tasks',
              event_type: NOTIFICATION_EVENTS.REWORK_REQUESTED,
              dedupe_key: `rework_${updated.id}_rev${revNum}`,
              target_type: isComp ? 'compliance' : 'task',
              target_id: updated.id,
              target_lead: reviewerName,
              recipient_scope: 'employee',
              is_critical: true,
              created_at: now
            },
            { existingNotifications: allSystemNotifications }
          );
        }
      } catch (ne) {
        console.error('Failed to send review decision notification:', ne);
      }
    }

    setIsReviewModalOpen(false);
    setSelectedReviewTask(null);
    return updated;
  };

  const handleApproveTask = async (taskItem, { comments = '', openScorecard = false } = {}) => {
    const updated = await handleReviewDecision(taskItem, {
      decision: 'approved',
      comments
    });
    if (openScorecard && updated) {
      setSelectedPerformanceTask(updated);
      setScorecardModalMode('evaluate');
      setIsScorecardModalOpen(true);
    }
  };

  const handleRequestRework = async (taskItem, { reason = '', instructions = '', correctionChecklist = [] } = {}) => {
    await handleReviewDecision(taskItem, {
      decision: 'rework_required',
      comments: reason,
      instructions,
      correctionChecklist
    });
  };

  const handleReassignReviewer = async (taskItem, newReviewer) => {
    const actor = leadUser || hrUser;
    if (!isAuthorizedLeadOrAdmin(actor)) {
      throw new Error('Unauthorized: Only authorized Leads / HR Admin can reassign reviewers.');
    }
    const now = new Date().toISOString();
    const updated = buildReassignReviewerPayload({
      task: taskItem,
      newReviewer,
      reassignedBy: actor?.name || 'Task Lead',
      now
    });

    if (taskItem.doc_id) {
      const { error } = await supabase
        .from('employee_documents')
        .update({
          file_url: JSON.stringify(updated),
          uploaded_at: now
        })
        .eq('id', taskItem.doc_id);
      if (error) throw error;
    }

    setPerformanceTasks(prev => prev.map(t => t.id === taskItem.id ? updated : t));
    setEmployeeTasks(prev => prev.map(t => t.id === taskItem.id ? updated : t));
    setSelectedReviewTask(updated);

    try {
      await dispatchNotification(
        supabase,
        {
          employee_id: null,
          title: `👤 Reviewer Assigned — ${updated.title}`,
          message: `${actor?.name || 'Lead'} assigned "${updated.title}" (${updated.employee_name}) to ${newReviewer} for Lead Review.`,
          category: updated.is_compliance ? 'compliance' : 'tasks',
          event_type: NOTIFICATION_EVENTS.TASK_REASSIGNED,
          dedupe_key: `rev_reassign_${updated.id}_${newReviewer}_${now.slice(0, 16)}`,
          target_type: updated.is_compliance ? 'compliance' : 'task',
          target_id: updated.id,
          target_lead: newReviewer,
          recipient_scope: 'lead',
          created_at: now
        },
        { existingNotifications: allSystemNotifications }
      );
    } catch (ne) {
      console.error('Failed to notify reassigned reviewer:', ne);
    }
  };

  const handleSaveClientDelay = async (updatedTaskPayload, meta = {}) => {
    try {
      const now = new Date().toISOString();
      const updated = {
        ...updatedTaskPayload,
        updated_at: now
      };

      if (updated.doc_id) {
        const { error } = await supabase
          .from('employee_documents')
          .update({
            file_url: JSON.stringify(updated),
            uploaded_at: now
          })
          .eq('id', updated.doc_id);

        if (error) {
          console.error('Error saving client delay to database:', error);
          alert('Failed to save client delay update: ' + error.message);
          return;
        }
      }

      // Update in-memory state
      setPerformanceTasks(prev => prev.map(t => t.id === updated.id ? updated : t));
      setEmployeeTasks(prev => prev.map(t => t.id === updated.id ? updated : t));
      setSelectedDelayTask(updated);

      // Phase 5: Notify on Waiting for Client Docs, Follow-up Recorded, and Docs Received & Resumed
      const isReport = meta.action === 'report' || meta.type === 'delay_reported';
      const isResolve = meta.action === 'resolve' || meta.type === 'delay_resolved';
      const isFollowup = meta.type === 'followup_added';
      const targetLead = updated.review?.current_reviewer || updated.compliance?.reviewing_lead || updated.assigned_by || 'Lead';
      const targetType = updated.is_compliance || updated.compliance ? 'compliance' : 'task';
      try {
        if (isReport) {
          const desc = meta.description || meta.delayRecord?.description || 'Missing client records';
          await dispatchNotification(
            supabase,
            {
              employee_id: null,
              title: `⏳ Waiting for Client Docs — ${updated.title}`,
              message: `Task "${updated.title}" (${updated.employee_name || 'Employee'}) is paused waiting for client documents: ${desc}.`,
              category: 'tasks',
              event_type: NOTIFICATION_EVENTS.CLIENT_DELAY_REPORTED,
              dedupe_key: `cdelay_rep_${updated.id}_${now.slice(0, 16)}`,
              target_type: targetType,
              target_id: updated.id,
              target_lead: targetLead,
              recipient_scope: 'lead',
              created_at: now
            },
            { existingNotifications: allSystemNotifications }
          );
        } else if (isFollowup) {
          const method = meta.newFollowup?.method || 'Follow-up';
          const isActorManager = Boolean(leadUser || hrUser);
          await dispatchNotification(
            supabase,
            {
              employee_id: isActorManager ? updated.employee_id : null,
              title: `📞 Client Follow-Up Logged — ${updated.title}`,
              message: `${meta.loggerName || 'Team Member'} logged a ${method} client follow-up for "${updated.title}".`,
              category: 'tasks',
              event_type: NOTIFICATION_EVENTS.CLIENT_FOLLOWUP_RECORDED,
              dedupe_key: `cdelay_fu_${updated.id}_${meta.newFollowup?.id || now.slice(0, 16)}`,
              target_type: targetType,
              target_id: updated.id,
              target_lead: targetLead,
              recipient_scope: isActorManager ? 'employee' : 'lead',
              created_at: now
            },
            { existingNotifications: allSystemNotifications }
          );
        } else if (isResolve) {
          await dispatchNotification(
            supabase,
            {
              employee_id: null,
              title: `✓ Client Docs Received & Task Resumed — ${updated.title}`,
              message: `Client documents received for task "${updated.title}" (${updated.employee_name || 'Employee'}). Task has resumed to In Progress.`,
              category: 'tasks',
              event_type: NOTIFICATION_EVENTS.CLIENT_DOCS_RECEIVED,
              dedupe_key: `cdelay_res_${updated.id}_${now.slice(0, 16)}`,
              target_type: targetType,
              target_id: updated.id,
              target_lead: targetLead,
              recipient_scope: 'lead',
              created_at: now
            },
            { existingNotifications: allSystemNotifications }
          );
        }
      } catch (notifErr) {
        console.error('Failed to dispatch client delay notification:', notifErr);
      }

      if (isReport || isResolve) {
        setIsClientDelayModalOpen(false);
        setSelectedDelayTask(null);
      }
    } catch (err) {
      console.error('Error in handleSaveClientDelay:', err);
      alert('Error updating client delay: ' + (err.message || 'Please try again.'));
    }
  };

  // ---------- Phase 4: Monthly Employee Performance Report Cards Handlers ----------
  const loadMonthlyReports = async (empId = null) => {
    setMonthlyReportsLoading(true);
    try {
      let query = supabase
        .from('employee_documents')
        .select('*')
        .eq('document_type', 'monthly_report')
        .order('uploaded_at', { ascending: false });

      if (empId) {
        query = query.eq('employee_id', empId);
      }

      const { data, error } = await query;
      if (error) throw error;

      const parsed = [];
      for (const doc of (data || [])) {
        try {
          if (typeof doc.file_url === 'string' && doc.file_url.startsWith('{')) {
            const payload = JSON.parse(doc.file_url);
            // Enforce employee-side security: employees only receive finalized reports
            if (empId && payload.status !== 'finalized') continue;
            parsed.push({
              ...payload,
              doc_id: doc.id,
              employee_id: payload.employee_id || doc.employee_id
            });
          }
        } catch (e) {
          console.error('Error parsing monthly report JSON:', e);
        }
      }

      setMonthlyReports(parsed);
      return parsed;
    } catch (err) {
      console.error('Error loading monthly reports:', err);
      return [];
    } finally {
      setMonthlyReportsLoading(false);
    }
  };

  const upsertMonthlyReportDoc = async (reportPayload) => {
    const now = new Date().toISOString();
    const fileName = `TOSBS_Monthly_Report_${reportPayload.month}_${reportPayload.employee_id}.json`;

    // Check existing record by employee_id + document_type + file_name
    const { data: existingRows } = await supabase
      .from('employee_documents')
      .select('id, file_url')
      .eq('employee_id', reportPayload.employee_id)
      .eq('document_type', 'monthly_report')
      .eq('file_name', fileName);

    const serialized = JSON.stringify({
      ...reportPayload,
      doc_id: existingRows?.[0]?.id || reportPayload.doc_id || null
    });

    if (existingRows && existingRows.length > 0) {
      const { error } = await supabase
        .from('employee_documents')
        .update({
          file_url: serialized,
          uploaded_at: now
        })
        .eq('id', existingRows[0].id);
      if (error) throw error;
      return { ...reportPayload, doc_id: existingRows[0].id };
    }

    const { data: insData, error: insErr } = await supabase
      .from('employee_documents')
      .insert([{
        employee_id: reportPayload.employee_id,
        document_type: 'monthly_report',
        file_name: fileName,
        file_url: serialized,
        uploaded_at: now
      }])
      .select();
    if (insErr) throw insErr;
    return { ...reportPayload, doc_id: insData?.[0]?.id || null };
  };

  const handleGenerateMonthlyReport = async (
    emp,
    monthStr,
    { mode = 'manual', tasksOverride = null, reportsOverride = null } = {}
  ) => {
    const actor = leadUser || hrUser;
    if (!canManageMonthlyReports(actor)) {
      alert('Unauthorized: Only authorized Leads or HR Admin can generate monthly performance reports.');
      return null;
    }

    const currentReports = reportsOverride || monthlyReports;
    const tasksList = tasksOverride || performanceTasks;
    const existing = currentReports.find(r => r.employee_id === emp.id && r.month === monthStr);
    if (existing?.status === 'finalized') {
      alert(`Monthly report for ${emp.full_name} (${monthStr}) is already finalized and locked.`);
      return existing;
    }

    const prevMonthStr = getPreviousMonthStr(monthStr);
    const savedPrev = currentReports.find(r => r.employee_id === emp.id && r.month === prevMonthStr) || null;
    const computedPrev =
      savedPrev ||
      computeMonthlyEmployeeReport({
        employee: emp,
        monthStr: prevMonthStr,
        tasks: tasksList,
        generatedBy: 'Comparison Lookup'
      });

    const draftPayload = computeMonthlyEmployeeReport({
      employee: emp,
      monthStr,
      tasks: tasksList,
      previousReport: computedPrev,
      generatedBy: mode === 'auto' ? 'System Auto (Month-End)' : (actor?.name || 'Lead / HR Admin'),
      generationMode: mode,
      existingReport: existing
    });

    const saved = await upsertMonthlyReportDoc(draftPayload);
    setMonthlyReports(prev => {
      const idx = prev.findIndex(r => r.employee_id === saved.employee_id && r.month === saved.month);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = saved;
        return next;
      }
      return [saved, ...prev];
    });

    // Notify assigned Lead / HR Admin only when a Draft report is generated (never expose Drafts to Employee)
    if (!existing && saved.status === 'draft') {
      try {
        await dispatchNotification(
          supabase,
          {
            employee_id: null,
            title: `📊 Monthly Draft Report Generated — ${saved.employee_name} (${saved.month_label})`,
            message: `Draft performance report card for ${saved.employee_name} (${saved.month_label}) generated (${saved.generation_mode}). Review & add lead feedback before finalizing.`,
            category: 'reports',
            event_type: NOTIFICATION_EVENTS.MONTHLY_REPORT_GENERATED,
            dedupe_key: `mr_gen_${saved.report_id}`,
            target_type: 'monthly_report',
            target_id: saved.report_id,
            target_lead: saved.reporting_lead || actor?.name || 'Lead',
            recipient_scope: 'lead',
            created_at: new Date().toISOString()
          },
          { existingNotifications: allSystemNotifications }
        );
      } catch (ne) {
        console.error('Failed to notify lead of draft monthly report:', ne);
      }
    }

    return saved;
  };

  const handleGenerateAllMonthlyReports = async (monthStr, targetEmployees = []) => {
    const actor = leadUser || hrUser;
    if (!canManageMonthlyReports(actor)) {
      alert('Unauthorized: Only authorized Leads or HR Admin can generate monthly reports.');
      return;
    }
    let createdOrUpdated = 0;
    let skippedFinalized = 0;
    const updatedList = [...monthlyReports];

    for (const emp of targetEmployees) {
      const existing = updatedList.find(r => r.employee_id === emp.id && r.month === monthStr);
      if (existing?.status === 'finalized') {
        skippedFinalized += 1;
        continue;
      }
      const saved = await handleGenerateMonthlyReport(emp, monthStr, {
        mode: 'manual',
        reportsOverride: updatedList
      });
      if (saved) {
        const idx = updatedList.findIndex(r => r.employee_id === saved.employee_id && r.month === saved.month);
        if (idx >= 0) updatedList[idx] = saved;
        else updatedList.unshift(saved);
        createdOrUpdated += 1;
      }
    }

    alert(
      `Generated/updated ${createdOrUpdated} draft monthly report(s) for ${monthStr}.${skippedFinalized > 0 ? ` Skipped ${skippedFinalized} already finalized snapshot(s).` : ''}`
    );
  };

  const handleRunAutoMonthEndReports = async ({ silent = false } = {}) => {
    const actor = leadUser || hrUser;
    if (!canManageMonthlyReports(actor)) return;

    const dueMonths = getPendingMonthEndAutoMonths();
    if (dueMonths.length === 0) return;

    const eligible = (employees || []).filter(
      e => e && e.role !== 'hr' && e.role !== 'announcement' && !isEmployeeDeactivated(e)
    );
    const currentReports = await loadMonthlyReports();
    const updatedList = [...currentReports];
    let createdCount = 0;

    for (const mStr of dueMonths) {
      for (const emp of eligible) {
        const exists = updatedList.some(r => r.employee_id === emp.id && r.month === mStr);
        if (exists) continue;
        const saved = await handleGenerateMonthlyReport(emp, mStr, {
          mode: 'auto',
          reportsOverride: updatedList
        });
        if (saved) {
          updatedList.unshift(saved);
          createdCount += 1;
        }
      }
    }

    if (!silent) {
      alert(
        createdCount > 0
          ? `Auto-generated ${createdCount} draft month-end report(s) for ${dueMonths.join(', ')}.`
          : `All completed month-end draft reports (${dueMonths.join(', ')}) already exist.`
      );
    }
  };

  const handleSaveMonthlyReportFeedback = async (report, feedbackFields) => {
    const actor = leadUser || hrUser;
    if (!canFinalizeMonthlyReport(actor, report, performanceTasks)) {
      throw new Error('Unauthorized or report already finalized.');
    }
    const now = new Date().toISOString();
    const { monthlyRating, ...restFeedback } = feedbackFields || {};
    const emp = employees.find(e => e.id === report.employee_id) || {
      id: report.employee_id,
      full_name: report.employee_name,
      position: report.employee_position
    };
    const prevMonthStr = getPreviousMonthStr(report.month);
    const prevReport =
      monthlyReports.find(r => r.employee_id === emp.id && r.month === prevMonthStr) ||
      computeMonthlyEmployeeReport({ employee: emp, monthStr: prevMonthStr, tasks: performanceTasks });

    const mergedReport = {
      ...report,
      monthly_evaluation: monthlyRating !== undefined ? monthlyRating : (report.monthly_evaluation || null),
      feedback: {
        ...(report.feedback || {}),
        ...restFeedback,
        updated_by: actor?.name || 'Lead / HR Admin',
        updated_at: now
      }
    };
    const updated = computeMonthlyEmployeeReport({
      employee: emp,
      monthStr: report.month,
      tasks: performanceTasks,
      previousReport: prevReport,
      generatedBy: report.generated_by || actor?.name || 'Lead / HR Admin',
      generationMode: report.generation_mode || 'manual',
      existingReport: mergedReport
    });
    const saved = await upsertMonthlyReportDoc(updated);
    setMonthlyReports(prev => prev.map(r => (r.employee_id === saved.employee_id && r.month === saved.month ? saved : r)));
    setSelectedMonthlyReport(prev => (prev?.report_id === saved.report_id ? saved : prev));

    // Notify reporting lead / HR admin when Lead Feedback is added on draft report
    try {
      await dispatchNotification(
        supabase,
        {
          employee_id: null,
          title: `📝 Monthly Rating & Feedback Saved — ${saved.employee_name} (${saved.month_label})`,
          message: `${actor?.name || 'Lead'} updated monthly evaluation & feedback on ${saved.employee_name}'s ${saved.month_label} report card.`,
          category: 'reports',
          event_type: NOTIFICATION_EVENTS.MONTHLY_REPORT_FEEDBACK_ADDED,
          dedupe_key: `mr_fb_${saved.report_id}_${now.slice(0, 16)}`,
          target_type: 'monthly_report',
          target_id: saved.report_id,
          target_lead: saved.reporting_lead || actor?.name || 'Lead',
          recipient_scope: 'lead',
          created_at: now
        },
        { existingNotifications: allSystemNotifications }
      );
    } catch (ne) {
      console.error('Failed to notify lead feedback addition:', ne);
    }
  };

  const handleRecalculateMonthlyDraft = async (report, feedbackFields) => {
    const actor = leadUser || hrUser;
    if (!canFinalizeMonthlyReport(actor, report, performanceTasks)) {
      throw new Error('Unauthorized or report already finalized.');
    }
    const { monthlyRating, ...restFeedback } = feedbackFields || {};
    const emp = employees.find(e => e.id === report.employee_id) || {
      id: report.employee_id,
      full_name: report.employee_name,
      position: report.employee_position
    };
    const prevMonthStr = getPreviousMonthStr(report.month);
    const prevReport =
      monthlyReports.find(r => r.employee_id === emp.id && r.month === prevMonthStr) ||
      computeMonthlyEmployeeReport({ employee: emp, monthStr: prevMonthStr, tasks: performanceTasks });

    const recomputed = computeMonthlyEmployeeReport({
      employee: emp,
      monthStr: report.month,
      tasks: performanceTasks,
      previousReport: prevReport,
      generatedBy: actor?.name || report.generated_by,
      generationMode: report.generation_mode || 'manual',
      existingReport: {
        ...report,
        monthly_evaluation: monthlyRating !== undefined ? monthlyRating : (report.monthly_evaluation || null),
        feedback: {
          ...(report.feedback || {}),
          ...restFeedback,
          updated_by: actor?.name || 'Lead / HR Admin',
          updated_at: new Date().toISOString()
        }
      }
    });

    const saved = await upsertMonthlyReportDoc(recomputed);
    setMonthlyReports(prev => prev.map(r => (r.employee_id === saved.employee_id && r.month === saved.month ? saved : r)));
    setSelectedMonthlyReport(saved);
  };

  const handleFinalizeMonthlyReport = async (report, feedbackFields = null) => {
    const actor = leadUser || hrUser;
    if (!canFinalizeMonthlyReport(actor, report, performanceTasks)) {
      throw new Error('Unauthorized or report already finalized.');
    }

    const now = new Date().toISOString();
    const { monthlyRating, ...restFeedback } = feedbackFields || {};
    const emp = employees.find(e => e.id === report.employee_id) || {
      id: report.employee_id,
      full_name: report.employee_name,
      position: report.employee_position
    };
    const prevMonthStr = getPreviousMonthStr(report.month);
    const prevReport =
      monthlyReports.find(r => r.employee_id === emp.id && r.month === prevMonthStr) ||
      computeMonthlyEmployeeReport({ employee: emp, monthStr: prevMonthStr, tasks: performanceTasks });

    const mergedExisting = {
      ...report,
      monthly_evaluation: monthlyRating !== undefined ? monthlyRating : (report.monthly_evaluation || null),
      feedback: {
        ...(report.feedback || {}),
        ...restFeedback,
        updated_by: actor?.name || 'Lead / HR Admin',
        updated_at: now
      }
    };

    const refreshedSnapshot = computeMonthlyEmployeeReport({
      employee: emp,
      monthStr: report.month,
      tasks: performanceTasks,
      previousReport: prevReport,
      generatedBy: report.generated_by || actor?.name,
      generationMode: report.generation_mode || 'manual',
      existingReport: mergedExisting
    });

    const finalized = {
      ...refreshedSnapshot,
      status: 'finalized',
      snapshot_locked: true,
      finalized_at: now,
      finalized_by: actor?.name || 'Lead / HR Admin'
    };

    const saved = await upsertMonthlyReportDoc(finalized);
    setMonthlyReports(prev => prev.map(r => (r.employee_id === saved.employee_id && r.month === saved.month ? saved : r)));
    setSelectedMonthlyReport(prev => (prev?.report_id === saved.report_id ? saved : prev));

    // Notify employee that their Monthly Performance Report Card has been finalized
    try {
      await dispatchNotification(
        supabase,
        {
          employee_id: saved.employee_id,
          title: `📊 Monthly Performance Report Published — ${saved.month_label}`,
          message: `Your Monthly Performance Report Card for ${saved.month_label} has been finalized by ${saved.finalized_by}. Open to inspect or download PDF.`,
          category: 'reports',
          event_type: NOTIFICATION_EVENTS.MONTHLY_REPORT_FINALIZED,
          dedupe_key: `mr_pub_${saved.report_id}`,
          target_type: 'monthly_report',
          target_id: saved.report_id,
          target_lead: saved.reporting_lead || saved.finalized_by || 'Lead',
          recipient_scope: 'employee',
          created_at: now
        },
        { existingNotifications: allSystemNotifications }
      );
    } catch (ne) {
      console.error('Failed to notify employee of finalized monthly report:', ne);
    }
  };

  const handleAcknowledgeMonthlyReport = async (report, comment = '') => {
    if (!canAcknowledgeMonthlyReport(activeEmployee, report)) {
      throw new Error('Unauthorized: Only the report owner can acknowledge a finalized report.');
    }
    const now = new Date().toISOString();
    const updated = {
      ...report,
      employee_acknowledgement: {
        acknowledged: true,
        acknowledged_at: now,
        acknowledged_by: activeEmployee.full_name,
        employee_comment: comment
      }
    };
    const saved = await upsertMonthlyReportDoc(updated);
    setMonthlyReports(prev => prev.map(r => (r.employee_id === saved.employee_id && r.month === saved.month ? saved : r)));
    setSelectedMonthlyReport(saved);
  };

  const handleOpenMonthlyReportModal = (report, autoPrint = false) => {
    setSelectedMonthlyReport(report);
    setMonthlyReportAutoPrint(Boolean(autoPrint));
    setIsMonthlyReportModalOpen(true);
  };

  // ---------- Phase 2: Compliance Calendar & Statutory Deadlines Handlers ----------
  const loadComplianceData = async () => {
    try {
      const [entriesRes, configRes, notifsRes] = await Promise.all([
        supabase
          .from('employee_documents')
          .select('*')
          .eq('document_type', 'compliance_calendar_entry')
          .order('uploaded_at', { ascending: false }),
        supabase
          .from('employee_documents')
          .select('*')
          .eq('document_type', 'compliance_config')
          .order('uploaded_at', { ascending: false })
          .limit(1),
        supabase
          .from('notifications')
          .select('*')
          .eq('is_announcement', false)
          .order('created_at', { ascending: false })
          .limit(30)
      ]);

      if (!entriesRes.error && Array.isArray(entriesRes.data)) {
        const parsedEntries = entriesRes.data.map(doc => {
          let payload = {};
          try {
            payload = typeof doc.file_url === 'string' && doc.file_url.startsWith('{')
              ? JSON.parse(doc.file_url)
              : { compliance_name: doc.file_name || 'Compliance Entry' };
          } catch {
            payload = { compliance_name: doc.file_name || 'Compliance Entry' };
          }
          return {
            ...payload,
            doc_id: doc.id,
            id: payload.id || doc.id
          };
        });
        setComplianceEntries(parsedEntries);
      }

      if (!configRes.error && Array.isArray(configRes.data) && configRes.data[0]) {
        const cfgDoc = configRes.data[0];
        try {
          const parsedCfg = typeof cfgDoc.file_url === 'string' && cfgDoc.file_url.startsWith('{')
            ? JSON.parse(cfgDoc.file_url)
            : {};
          setComplianceConfig({
            doc_id: cfgDoc.id,
            categories: Array.isArray(parsedCfg.categories) && parsedCfg.categories.length > 0
              ? parsedCfg.categories
              : DEFAULT_COMPLIANCE_CATEGORIES,
            reminder_settings: {
              ...DEFAULT_REMINDER_SETTINGS,
              ...(parsedCfg.reminder_settings || {})
            }
          });
        } catch (e) {
          console.warn('Could not parse compliance_config, using defaults:', e);
        }
      }

      if (!notifsRes.error && Array.isArray(notifsRes.data)) {
        setLeadNotifications(notifsRes.data);
      }
    } catch (err) {
      console.error('Error loading compliance calendar data:', err);
    }
  };

  const handleSaveComplianceEntry = async (payload) => {
    if (!leadUser && !hrUser) {
      throw new Error('Unauthorized: Only leads or admins can modify compliance deadlines.');
    }

    const now = new Date().toISOString();
    const anchorEmployeeId =
      payload.assigned_employee_id ||
      payload.existingEntry?.assigned_employee_id ||
      (employees && employees.length > 0 ? employees[0].id : null);

    if (!anchorEmployeeId) {
      throw new Error('At least one employee profile is required in the system before saving a calendar entry.');
    }

    const calId = payload.existingEntry?.id || `comp_${Date.now()}`;
    const existingTask = payload.existingEntry?.linked_task || null;
    let linkedTaskId = existingTask?.id || payload.existingEntry?.linked_task_id || null;
    let linkedTaskDocId = existingTask?.doc_id || null;

    const targetAssigneeIds = Array.isArray(payload.assigned_employee_ids) && payload.assigned_employee_ids.length > 0
      ? Array.from(new Set(payload.assigned_employee_ids.filter(Boolean)))
      : payload.assigned_employee_id
      ? [payload.assigned_employee_id]
      : [];

    // 1. Create or update linked task(s) safely (supports 1 or multiple assignees on creation)
    if (payload.should_create_task && !existingTask && targetAssigneeIds.length > 0) {
      const baseCompTs = Date.now();
      for (let idx = 0; idx < targetAssigneeIds.length; idx += 1) {
        const targetEmpId = targetAssigneeIds[idx];
        const assignedEmp = employees.find(e => e.id === targetEmpId);
        const newTaskId = targetAssigneeIds.length === 1
          ? `task_${baseCompTs}`
          : `task_${baseCompTs}_${idx + 1}_${Math.random().toString(36).slice(2, 5)}`;
        const newTaskPayload = {
          id: newTaskId,
          employee_id: targetEmpId,
          employee_name: assignedEmp?.full_name || 'Employee',
          employee_code: resolveEmployeeCode(assignedEmp) || assignedEmp?.short_code || 'TOSBS',
          employee_position: assignedEmp?.position || 'Associate',
          title: payload.compliance_name,
          category: payload.category,
          priority: payload.priority || 'High',
          due_date: payload.internal_target_date || payload.statutory_due_date,
          description: payload.description || `${payload.category}${payload.subcategory ? ' — ' + payload.subcategory : ''} for ${payload.client_name}`,
          estimated_hours: payload.estimated_hours || '6',
          assigned_by: payload.reviewing_lead || leadUser?.name || 'Task Lead',
          assigned_at: now,
          status: 'assigned',
          submission_notes: '',
          deliverable_url: '',
          submitted_at: null,
          completed_at: null,
          scorecard: null,
          client_delay: null,
          is_compliance: true,
          compliance: {
            calendar_entry_id: calId,
            client_name: payload.client_name,
            category: payload.category,
            subcategory: payload.subcategory,
            financial_year: payload.financial_year,
            assessment_year: payload.assessment_year,
            statutory_due_date: payload.statutory_due_date,
            statutory_date_source: payload.statutory_date_source || 'manual',
            statutory_source_ref: payload.statutory_source_ref || '',
            internal_target_date: payload.internal_target_date,
            reviewing_lead: payload.reviewing_lead || leadUser?.name || 'Task Lead',
            required_docs_checklist: payload.required_docs_checklist || [],
            deadline_history: payload.deadline_history || [],
            reminder_log: { sent_keys: [], overdue_count: 0, last_overdue_date: null },
            created_by: payload.modifier_name,
            created_at: now
          },
          updated_at: now
        };

        const { data: taskInsData, error: taskInsErr } = await supabase
          .from('employee_documents')
          .insert([{
            employee_id: targetEmpId,
            document_type: 'performance_task',
            file_name: `TOSBS_Task_${newTaskId}.json`,
            file_url: JSON.stringify(newTaskPayload),
            uploaded_at: now
          }])
          .select();

        if (taskInsErr) throw taskInsErr;
        if (idx === 0) {
          linkedTaskId = newTaskId;
          linkedTaskDocId = taskInsData?.[0]?.id || null;
        }

        // Notify assigned employee (if enabled)
        if (complianceConfig?.reminder_settings?.notify_on_assignment !== false) {
          try {
            await dispatchNotification(
              supabase,
              {
                employee_id: targetEmpId,
                title: `📌 New Compliance Task Assigned — ${payload.compliance_name}`,
                message: `"${payload.compliance_name}" (${payload.category}${payload.subcategory ? ' / ' + payload.subcategory : ''}). Statutory Due: ${formatDisplayDate(payload.statutory_due_date)} | Internal Target: ${formatDisplayDate(payload.internal_target_date)}.`,
                category: 'compliance',
                event_type: NOTIFICATION_EVENTS.TASK_ASSIGNED,
                dedupe_key: `comp_assign_${newTaskId}`,
                target_type: 'compliance',
                target_id: newTaskId,
                target_lead: payload.reviewing_lead || 'Lead',
                recipient_scope: 'employee',
                created_at: now
              },
              { existingNotifications: allSystemNotifications }
            );
          } catch (ne) {
            console.error('Failed to notify employee of new compliance task:', ne);
          }
        }
      }
    } else if (existingTask && existingTask.doc_id) {
      // Existing linked task: preserve status, scorecards, Phase 1 client_delay, and ONLY update deadlines if explicitly confirmed
      const prevComp = existingTask.compliance || {};
      const updatedTaskPayload = {
        ...existingTask,
        title: payload.compliance_name,
        category: payload.category,
        priority: payload.priority || existingTask.priority,
        estimated_hours: payload.estimated_hours ?? existingTask.estimated_hours,
        description: payload.description ?? existingTask.description,
        assigned_by: payload.reviewing_lead || existingTask.assigned_by,
        due_date: payload.sync_task_deadlines
          ? (payload.internal_target_date || payload.statutory_due_date || existingTask.due_date)
          : existingTask.due_date,
        is_compliance: true,
        compliance: {
          ...prevComp,
          calendar_entry_id: calId,
          client_name: payload.client_name,
          category: payload.category,
          subcategory: payload.subcategory,
          financial_year: payload.financial_year,
          assessment_year: payload.assessment_year,
          statutory_due_date: payload.sync_task_deadlines
            ? payload.statutory_due_date
            : (prevComp.statutory_due_date || payload.statutory_due_date),
          statutory_date_source: payload.statutory_date_source || prevComp.statutory_date_source || 'manual',
          statutory_source_ref: payload.statutory_source_ref || prevComp.statutory_source_ref || '',
          internal_target_date: payload.sync_task_deadlines
            ? payload.internal_target_date
            : (prevComp.internal_target_date || payload.internal_target_date),
          reviewing_lead: payload.reviewing_lead || prevComp.reviewing_lead,
          required_docs_checklist: payload.required_docs_checklist || prevComp.required_docs_checklist || [],
          deadline_history: payload.deadline_history || prevComp.deadline_history || [],
          updated_by: payload.modifier_name,
          updated_at: now
        },
        updated_at: now
      };

      const { error: taskUpdErr } = await supabase
        .from('employee_documents')
        .update({
          file_url: JSON.stringify(updatedTaskPayload),
          uploaded_at: now
        })
        .eq('id', existingTask.doc_id);

      if (taskUpdErr) throw taskUpdErr;

      // Notify assigned employee if deadline was modified/extended
      if (
        payload.deadline_changed &&
        existingTask.employee_id &&
        complianceConfig?.reminder_settings?.notify_on_deadline_change !== false
      ) {
        try {
          await dispatchNotification(
            supabase,
            {
              employee_id: existingTask.employee_id,
              title: `📅 Compliance Deadline Updated — ${payload.compliance_name}`,
              message: `Calendar deadline updated for "${payload.compliance_name}". Statutory Due: ${formatDisplayDate(payload.statutory_due_date)} | Internal Target: ${formatDisplayDate(payload.internal_target_date)}.${payload.change_reason ? ` Reason: ${payload.change_reason}` : ''}`,
              category: 'compliance',
              event_type: NOTIFICATION_EVENTS.COMPLIANCE_DEADLINE_MODIFIED,
              dedupe_key: `comp_dl_${existingTask.id}_${now.slice(0, 16)}`,
              target_type: 'compliance',
              target_id: existingTask.id,
              target_lead: payload.reviewing_lead || 'Lead',
              recipient_scope: 'employee',
              created_at: now
            },
            { existingNotifications: allSystemNotifications }
          );
        } catch (ne) {
          console.error('Failed to notify employee of deadline change:', ne);
        }
      }
    }

    // 2. Save or update the Compliance Calendar Entry document
    const calendarDocPayload = {
      id: calId,
      compliance_name: payload.compliance_name,
      client_name: payload.client_name,
      category: payload.category,
      subcategory: payload.subcategory,
      financial_year: payload.financial_year,
      assessment_year: payload.assessment_year,
      statutory_due_date: payload.statutory_due_date,
      statutory_date_source: payload.statutory_date_source || 'manual',
      statutory_source_ref: payload.statutory_source_ref || '',
      internal_target_date: payload.internal_target_date,
      reviewing_lead: payload.reviewing_lead || leadUser?.name || 'Task Lead',
      assigned_employee_id: payload.assigned_employee_id || '',
      assigned_employee_name: assignedEmp?.full_name || payload.existingEntry?.assigned_employee_name || 'Unassigned',
      assigned_employee_code: assignedEmp?.short_code || payload.existingEntry?.assigned_employee_code || '',
      priority: payload.priority || 'High',
      estimated_hours: payload.estimated_hours || '',
      description: payload.description || '',
      required_docs_checklist: payload.required_docs_checklist || [],
      deadline_history: payload.deadline_history || [],
      linked_task_id: linkedTaskId,
      linked_task_doc_id: linkedTaskDocId,
      created_by: payload.existingEntry?.created_by || payload.modifier_name,
      created_at: payload.existingEntry?.created_at || now,
      updated_by: payload.modifier_name,
      updated_at: now
    };

    if (payload.existingEntry?.calendar_doc_id) {
      const { error: calUpdErr } = await supabase
        .from('employee_documents')
        .update({
          employee_id: anchorEmployeeId,
          file_name: `TOSBS_Compliance_${calId}.json`,
          file_url: JSON.stringify(calendarDocPayload),
          uploaded_at: now
        })
        .eq('id', payload.existingEntry.calendar_doc_id);
      if (calUpdErr) throw calUpdErr;
    } else {
      const { error: calInsErr } = await supabase
        .from('employee_documents')
        .insert([{
          employee_id: anchorEmployeeId,
          document_type: 'compliance_calendar_entry',
          file_name: `TOSBS_Compliance_${calId}.json`,
          file_url: JSON.stringify(calendarDocPayload),
          uploaded_at: now
        }]);
      if (calInsErr) throw calInsErr;
    }

    await Promise.all([loadPerformanceData(), loadComplianceData()]);
  };

  const handleDeleteCalendarEntry = async (item) => {
    if (!leadUser && !hrUser) return;
    if (!item?.calendar_doc_id) return;
    const msg = item.linked_task
      ? `Delete calendar entry "${item.compliance_name}"? The linked employee task & any scorecard/delay history will remain preserved in My Tasks.`
      : `Delete compliance calendar entry "${item.compliance_name}"?`;
    if (!window.confirm(msg)) return;

    try {
      const { error } = await supabase
        .from('employee_documents')
        .delete()
        .eq('id', item.calendar_doc_id);
      if (error) throw error;
      setComplianceEntries(prev => prev.filter(e => e.doc_id !== item.calendar_doc_id));
    } catch (err) {
      console.error('Error deleting compliance entry:', err);
      alert('Failed to delete calendar entry: ' + err.message);
    }
  };

  const handleSaveComplianceConfig = async (newConfig) => {
    if (!leadUser && !hrUser) {
      throw new Error('Unauthorized: Only admins or leads can change compliance configuration.');
    }
    const anchorEmployeeId = employees && employees.length > 0 ? employees[0].id : null;
    if (!anchorEmployeeId) {
      throw new Error('An employee profile is required in the database before saving configuration.');
    }
    const now = new Date().toISOString();

    if (complianceConfig?.doc_id) {
      const { error } = await supabase
        .from('employee_documents')
        .update({
          file_url: JSON.stringify(newConfig),
          uploaded_at: now
        })
        .eq('id', complianceConfig.doc_id);
      if (error) throw error;
      setComplianceConfig({ ...newConfig, doc_id: complianceConfig.doc_id });
    } else {
      const { data, error } = await supabase
        .from('employee_documents')
        .insert([{
          employee_id: anchorEmployeeId,
          document_type: 'compliance_config',
          file_name: 'TOSBS_Compliance_Config.json',
          file_url: JSON.stringify(newConfig),
          uploaded_at: now
        }])
        .select();
      if (error) throw error;
      setComplianceConfig({ ...newConfig, doc_id: data?.[0]?.id || null });
    }
  };

  const handleToggleEmployeeComplianceDoc = async (taskItem, docId) => {
    if (!taskItem?.compliance?.required_docs_checklist) return;
    try {
      const now = new Date().toISOString();
      const updatedChecklist = taskItem.compliance.required_docs_checklist.map(d =>
        d.id === docId ? { ...d, received: !d.received, updated_at: now } : d
      );
      const updatedTask = {
        ...taskItem,
        compliance: {
          ...taskItem.compliance,
          required_docs_checklist: updatedChecklist
        },
        updated_at: now
      };

      if (taskItem.doc_id) {
        const { error } = await supabase
          .from('employee_documents')
          .update({
            file_url: JSON.stringify(updatedTask),
            uploaded_at: now
          })
          .eq('id', taskItem.doc_id);
        if (error) throw error;
      }

      setEmployeeTasks(prev => prev.map(t => t.id === taskItem.id ? updatedTask : t));
      setPerformanceTasks(prev => prev.map(t => t.id === taskItem.id ? updatedTask : t));
    } catch (err) {
      console.error('Error toggling compliance document checklist:', err);
      alert('Failed to update checklist: ' + err.message);
    }
  };

  const handleRunComplianceReminderCheck = async ({ silent = false } = {}) => {
    if (!leadUser && !hrUser) return;
    try {
      const merged = mergeCalendarAndTasks(complianceEntries, performanceTasks);
      const todayStr = getTodayISTString();
      const allReminders = evaluateAllScheduledReminders({
        mergedCompliance: merged,
        performanceTasks,
        reminderSettings: complianceConfig?.reminder_settings,
        todayStr,
        existingNotifications: allSystemNotifications
      });

      if (allReminders.length === 0) {
        if (!silent) alert('All task, compliance, review SLA & rework reminders are up to date (no new alerts due).');
        return;
      }

      const now = new Date().toISOString();
      let sentCount = 0;

      for (const rem of allReminders) {
        try {
          const res = await dispatchNotification(
            supabase,
            {
              employee_id: rem.employee_id ?? null,
              title: rem.title,
              message: rem.message,
              category: rem.category || 'tasks',
              event_type: rem.event_type,
              dedupe_key: rem.key,
              target_type: rem.target_type || 'task',
              target_id: rem.target_id || rem.task?.id || null,
              target_lead: rem.target_lead || 'Lead',
              recipient_scope: rem.recipient_scope || 'auto',
              is_critical: Boolean(rem.is_critical),
              created_at: now
            },
            { existingNotifications: allSystemNotifications }
          );

          if (!res?.inserted) continue;

          // Record dedupe key on task document so reminders will not repeat indefinitely
          const t = rem.task;
          if (t && t.doc_id) {
            let updatedTask = t;
            if (rem.category === 'compliance' && ['internal_upcoming', 'statutory_upcoming', 'overdue'].includes(rem.kind)) {
              const prevLog = t.compliance?.reminder_log || { sent_keys: [], overdue_count: 0, last_overdue_date: null };
              updatedTask = {
                ...t,
                compliance: {
                  ...(t.compliance || {}),
                  reminder_log: {
                    sent_keys: [...(prevLog.sent_keys || []), rem.key],
                    overdue_count: rem.kind === 'overdue' ? (rem.overdueNum || Number(prevLog.overdue_count || 0) + 1) : (prevLog.overdue_count || 0),
                    last_overdue_date: rem.kind === 'overdue' ? todayStr : prevLog.last_overdue_date
                  }
                }
              };
            } else if (['review_sla_pending', 'rework_resubmission_pending'].includes(rem.event_type)) {
              const prevReview = normalizeTaskReview(t);
              const prevKeys = prevReview.sla_reminder_log?.sent_keys || [];
              updatedTask = {
                ...t,
                review: {
                  ...prevReview,
                  sla_reminder_log: {
                    sent_keys: [...prevKeys, rem.key]
                  }
                }
              };
            }

            if (updatedTask !== t) {
              await supabase
                .from('employee_documents')
                .update({
                  file_url: JSON.stringify(updatedTask),
                  uploaded_at: now
                })
                .eq('id', t.doc_id);
            }
          }

          sentCount += 1;
        } catch (err) {
          console.error('Error dispatching Phase 5 reminder:', err);
        }
      }

      await Promise.all([loadPerformanceData(), loadComplianceData(), loadPhase5NotificationsAndPrefs()]);
      if (!silent) {
        alert(`Dispatched ${sentCount} reminder notification(s) cleanly without duplicates.`);
      }
    } catch (err) {
      console.error('Reminder check failed:', err);
      if (!silent) alert('Failed to run reminder check: ' + err.message);
    }
  };

  const handleDeleteTask = async (taskItem, e) => {
    if (e) e.stopPropagation();
    if (!leadUser && !hrUser) {
      alert('Unauthorized: Only authorized Leads or HR Admin can delete tasks.');
      return;
    }
    if (!window.confirm(`Are you sure you want to delete task "${taskItem.title}"?`)) return;

    try {
      if (taskItem.doc_id) {
        const { error: delErr } = await supabase.from('employee_documents').delete().eq('id', taskItem.doc_id);
        if (delErr) throw delErr;
      }
      setPerformanceTasks(prev => prev.filter(t => t.id !== taskItem.id));
    } catch (err) {
      console.error('Error deleting task:', err);
      alert('Failed to delete task: ' + (err?.message || 'Permission error'));
    }
  };

  const loadEmployeeOfferLetter = async (empId) => {
    if (!empId) return;
    try {
      const { data, error } = await supabase
        .from('employee_documents')
        .select('*')
        .eq('employee_id', empId)
        .eq('document_type', 'offer_letter')
        .order('uploaded_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      if (data) {
        try {
          const parsed = typeof data.file_url === 'string' && data.file_url.startsWith('{') ? JSON.parse(data.file_url) : null;
          setMyOfferLetter({
            id: data.id,
            data: parsed,
            created_at: data.uploaded_at || data.created_at
          });
        } catch (e) {
          setMyOfferLetter(null);
        }
      } else {
        setMyOfferLetter(null);
      }
    } catch (err) {
      console.error('Error loading employee offer letter:', err);
      setMyOfferLetter(null);
    }
  };

  const openHrOfferLetterModal = async (emp) => {
    setOfferLetterAutoPrint(false);
    setSelectedOfferLetterEmployee(emp);
    setIsOfferLetterHrMode(true);
    const existing = offerLettersMap[emp.id];
    if (existing && existing.data) {
      setSelectedOfferLetterData(syncOfferLetterWithEmployee(emp, existing.data));
    } else {
      let details = null;
      try {
        const { data } = await supabase.from('employee_details').select('*').eq('employee_id', emp.id).maybeSingle();
        details = data;
      } catch (e) {}

      // Auto compute initial CTC from salary_config if present
      let ctc = 300000;
      try {
        const { data: sCfg } = await supabase.from('salary_config').select('monthly_ctc').eq('employee_id', emp.id).maybeSingle();
        if (sCfg && sCfg.monthly_ctc) {
          ctc = sCfg.monthly_ctc * 12;
        }
      } catch (e) {}

      const cleanName = (emp.full_name || '').trim();
      setSelectedOfferLetterData({
        fullName: cleanName,
        candidateName: cleanName,
        candidateCode: resolveEmployeeCode(emp),
        designation: emp.position || emp.designation || 'Associate',
        department: emp.department || 'Operations',
        workLocation: details?.current_address || 'Gurugram, Haryana',
        reportingManager: 'Amar Talwar',
        probationPeriod: '3 months',
        includeTds: false,
        joiningDate: details?.date_of_joining || istDate(),
        employmentType: 'Full-Time',
        annualCtc: ctc,
        signatoryName: 'Amar Talwar',
        signatoryDesignation: 'Director / Authorized Signatory',
        companyName: 'TOSBS Private Limited',
        companyAddress: 'Plot No. 42, Sector 18, Gurugram, Haryana - 122002',
      });
    }
    setIsOfferLetterModalOpen(true);
  };

  const handleSaveOfferLetter = async (savedData) => {
    if (!selectedOfferLetterEmployee) return;
    try {
      const safeName = (selectedOfferLetterEmployee.full_name || 'Employee').trim().replace(/[^a-zA-Z0-9]/g, '_');
      const fileName = `TOSBS_Offer_Letter_${safeName}.pdf`;
      const payloadToSave = syncOfferLetterWithEmployee(selectedOfferLetterEmployee, savedData);

      const { data: existingDocs } = await supabase
        .from('employee_documents')
        .select('id')
        .eq('employee_id', selectedOfferLetterEmployee.id)
        .eq('document_type', 'offer_letter');

      if (existingDocs && existingDocs.length > 0) {
        const { error } = await supabase
          .from('employee_documents')
          .update({
            file_name: fileName,
            file_url: JSON.stringify(payloadToSave),
            uploaded_at: new Date().toISOString()
          })
          .eq('id', existingDocs[0].id);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from('employee_documents')
          .insert({
            employee_id: selectedOfferLetterEmployee.id,
            document_type: 'offer_letter',
            file_name: fileName,
            file_url: JSON.stringify(payloadToSave),
            uploaded_at: new Date().toISOString()
          });
        if (error) throw error;
      }

      // Single source of truth for CTC: upsert salary_config with monthly_ctc = annualCtc / 12
      const annualCtc = Number(savedData?.annualCtc) || (Number(savedData?.monthlyCtc) ? Number(savedData.monthlyCtc) * 12 : 0);
      if (annualCtc > 0) {
        const monthlyCtc = Math.round(annualCtc / 12);
        await supabase
          .from('salary_config')
          .upsert({
            employee_id: selectedOfferLetterEmployee.id,
            monthly_ctc: monthlyCtc,
            tds_enabled: savedData?.includeTds !== undefined ? Boolean(savedData.includeTds) : false,
            updated_at: new Date().toISOString()
          }, { onConflict: 'employee_id' });
      }

      await loadAllOfferLetters();
    } catch (err) {
      console.error('Error saving offer letter:', err);
      throw err;
    }
  };

  const loadEmployeeExitLetters = async (empId) => {
    if (!empId) return;
    try {
      const { data, error } = await supabase
        .from('employee_documents')
        .select('*')
        .eq('employee_id', empId)
        .in('document_type', ['relieving_letter', 'experience_letter']);
      if (error) throw error;
      (data || []).forEach(doc => {
        try {
          const parsed = typeof doc.file_url === 'string' && doc.file_url.startsWith('{') ? JSON.parse(doc.file_url) : null;
          const rec = {
            id: doc.id,
            data: parsed,
            created_at: doc.uploaded_at || doc.created_at
          };
          if (doc.document_type === 'relieving_letter') {
            setMyRelievingLetter(rec);
          } else if (doc.document_type === 'experience_letter') {
            setMyExperienceLetter(rec);
          }
        } catch (e) {}
      });
    } catch (err) {
      console.error('Error loading employee exit letters:', err);
    }
  };

  const handleDirectDownloadOfferLetter = (emp, letterData) => {
    setSelectedOfferLetterEmployee(emp);
    setSelectedOfferLetterData(syncOfferLetterWithEmployee(emp, letterData));
    setIsOfferLetterHrMode(false);
    setOfferLetterAutoPrint(true);
    setIsOfferLetterModalOpen(true);
  };

  const openHrExitLetterModal = async (emp, type = 'relieving') => {
    setExitLetterAutoPrint(false);
    setSelectedExitLetterEmployee(emp);
    setExitLetterType(type);
    setIsExitLetterHrMode(true);

    const existing = type === 'relieving' ? relievingLettersMap[emp.id] : experienceLettersMap[emp.id];
    if (existing && existing.data) {
      setSelectedExitLetterData(syncExitLetterWithEmployee(emp, existing.data));
    } else {
      let resignationRec = null;
      try {
        const { data: resData } = await supabase
          .from('resignations')
          .select('*')
          .eq('employee_id', emp.id)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        resignationRec = resData;
      } catch (e) {}

      let details = null;
      try {
        const { data: dData } = await supabase
          .from('employee_details')
          .select('*')
          .eq('employee_id', emp.id)
          .maybeSingle();
        details = dData;
      } catch (e) {}

      const d = new Date();
      const day = String(d.getDate()).padStart(2, '0');
      const monthNames = [
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December'
      ];
      const defaultLetterDate = `${day}.${monthNames[d.getMonth()]}.${d.getFullYear()}`;

      const formatDateSlash = (dStr) => {
        if (!dStr) return '';
        try {
          const dt = new Date(dStr);
          if (isNaN(dt.getTime())) return dStr;
          const dy = String(dt.getDate()).padStart(2, '0');
          return `${dy}/${monthNames[dt.getMonth()]}/${dt.getFullYear()}`;
        } catch { return dStr; }
      };

      const formatDateDash = (dStr) => {
        if (!dStr) return '';
        try {
          const dt = new Date(dStr);
          if (isNaN(dt.getTime())) return dStr;
          const dy = String(dt.getDate()).padStart(2, '0');
          const shortMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
          return `${dy}-${shortMonths[dt.getMonth()]}-${dt.getFullYear()}`;
        } catch { return dStr; }
      };

      const doj = details?.date_of_joining || emp.date_of_joining;
      const lwd = resignationRec?.notice_end_date;
      const resDate = resignationRec?.resignation_date || resignationRec?.created_at;

      setSelectedExitLetterData({
        candidateCode: resolveEmployeeCode(emp),
        fullName: (emp.full_name || '').trim(),
        designation: emp.position || emp.job_title || 'Associate',
        department: emp.department || 'Operations',
        joiningDate: type === 'experience' ? (doj ? formatDateDash(doj) : '24-Nov-2025') : (doj ? formatDateSlash(doj) : '24/November/2025'),
        lastWorkingDay: type === 'experience' ? (lwd ? formatDateDash(lwd) : formatDateDash(new Date())) : (lwd ? formatDateSlash(lwd) : formatDateSlash(new Date())),
        resignationDate: resDate ? formatDateSlash(resDate) : formatDateSlash(new Date()),
        pronoun: details?.gender === 'male' ? 'He' : details?.gender === 'female' ? 'She' : 'She',
        letterDate: defaultLetterDate,
        signatoryTitle: 'Manager – Human Resource',
      });
    }

    setIsExitLetterModalOpen(true);
  };

  const handleDirectDownloadExitLetter = (emp, type, letterData) => {
    setSelectedExitLetterEmployee(emp);
    setSelectedExitLetterData(syncExitLetterWithEmployee(emp, letterData));
    setExitLetterType(type);
    setIsExitLetterHrMode(false);
    setExitLetterAutoPrint(true);
    setIsExitLetterModalOpen(true);
  };

  const handleSendOfferLetterEmailDirect = async (emp, letterData) => {
    const syncedData = syncOfferLetterWithEmployee(emp, letterData);
    const key = `offer_${emp.id}`;
    const targetEmail = emp.email || syncedData?.email;
    if (!targetEmail) {
      alert('This employee does not have an email address on file.');
      return;
    }
    if (!window.confirm(`Send official Appointment cum Offer Letter directly to ${emp.full_name} (${targetEmail}) via Resend?`)) return;

    setEmailSendingMap(prev => ({ ...prev, [key]: true }));
    try {
      const res = await sendOfferLetterEmail(emp, syncedData);
      if (res.success) {
        alert(`✓ Official Offer Letter successfully delivered to ${targetEmail}!`);
      } else {
        alert(`Failed to send email: ${res.error}`);
      }
    } catch (e) {
      alert(`Error sending email: ${e.message}`);
    } finally {
      setEmailSendingMap(prev => ({ ...prev, [key]: false }));
    }
  };

  const handleSendRelievingLetterEmailDirect = async (emp, letterData) => {
    const key = `relieving_${emp.id}`;
    const targetEmail = emp.email || letterData?.email;
    if (!targetEmail) {
      alert('This employee does not have an email address on file.');
      return;
    }
    if (!window.confirm(`Send official Relieving Letter directly to ${emp.full_name} (${targetEmail}) via Resend?`)) return;

    setEmailSendingMap(prev => ({ ...prev, [key]: true }));
    try {
      const res = await sendRelievingLetterEmail(emp, letterData);
      if (res.success) {
        alert(`✓ Official Relieving Letter successfully delivered to ${targetEmail}!`);
      } else {
        alert(`Failed to send email: ${res.error}`);
      }
    } catch (e) {
      alert(`Error sending email: ${e.message}`);
    } finally {
      setEmailSendingMap(prev => ({ ...prev, [key]: false }));
    }
  };

  const handleSendExperienceLetterEmailDirect = async (emp, letterData) => {
    const key = `exp_${emp.id}`;
    const targetEmail = emp.email || letterData?.email;
    if (!targetEmail) {
      alert('This employee does not have an email address on file.');
      return;
    }
    if (!window.confirm(`Send official Service Experience Certificate directly to ${emp.full_name} (${targetEmail}) via Resend?`)) return;

    setEmailSendingMap(prev => ({ ...prev, [key]: true }));
    try {
      const res = await sendExperienceLetterEmail(emp, letterData);
      if (res.success) {
        alert(`✓ Official Experience Letter successfully delivered to ${targetEmail}!`);
      } else {
        alert(`Failed to send email: ${res.error}`);
      }
    } catch (e) {
      alert(`Error sending email: ${e.message}`);
    } finally {
      setEmailSendingMap(prev => ({ ...prev, [key]: false }));
    }
  };

  const handleSendResignationAcceptanceEmailDirect = async (resignationRec, employeeObj) => {
    const key = `resign_${resignationRec.id}`;
    const emp = employeeObj || employees.find(e => e.id === resignationRec.employee_id) || {
      id: resignationRec.employee_id,
      full_name: resignationRec.profiles?.full_name,
      email: resignationRec.profiles?.email,
      position: resignationRec.profiles?.position
    };

    const targetEmail = emp?.email || resignationRec?.profiles?.email;
    if (!targetEmail) {
      alert('This employee does not have an email address on file.');
      return;
    }

    if (!window.confirm(`Send official Resignation Acceptance & Notice Period Details to ${emp.full_name || 'employee'} (${targetEmail}) via Resend?`)) return;

    setEmailSendingMap(prev => ({ ...prev, [key]: true }));
    try {
      const res = await sendResignationAcceptanceEmail(emp, resignationRec);
      if (res.success) {
        alert(`✓ Formal Resignation Acceptance Letter successfully delivered to ${targetEmail}!`);
      } else {
        alert(`Failed to send email: ${res.error}`);
      }
    } catch (e) {
      alert(`Error sending email: ${e.message}`);
    } finally {
      setEmailSendingMap(prev => ({ ...prev, [key]: false }));
    }
  };

  const handleDigiLockerSuccess = (verifiedData) => setDigiLockerDetails(verifiedData);

  const handleWizardSubmit = async () => {
    if (!digiLockerDetails) { alert('Please complete DigiLocker verification before submitting.'); return; }
    try {
      const detailRecord = {
        employee_id: activeEmployee.id,
        phone_number: wizardPersonal.phone, personal_email: wizardPersonal.personalEmail,
        dob: wizardPersonal.dob || null, date_of_joining: wizardPersonal.dateOfJoining || null, gender: wizardPersonal.gender,
        permanent_address: wizardPersonal.permanentAddress, current_address: wizardPersonal.currentAddress,
        father_name: wizardPersonal.fatherName, father_dob: wizardPersonal.fatherDob || null,
        mother_name: wizardPersonal.motherName, mother_dob: wizardPersonal.motherDob || null,
        marital_status: wizardPersonal.maritalStatus, spouse_name: wizardPersonal.spouseName, spouse_dob: wizardPersonal.spouseDob || null,
        number_of_kids: parseInt(wizardPersonal.numberOfKids) || 0,
        child1_name: wizardPersonal.child1Name, child1_dob: wizardPersonal.child1Dob || null,
        child2_name: wizardPersonal.child2Name, child2_dob: wizardPersonal.child2Dob || null,
        emergency_contact1: wizardPersonal.emergencyContact1, emergency_contact2: wizardPersonal.emergencyContact2,
        bank_name: bankDetails.bankName, account_number: bankDetails.accountNumber, ifsc_code: bankDetails.ifscCode,
        branch_name: bankDetails.branchName, uan_number: bankDetails.uanNumber, pf_number: bankDetails.pfNumber,
        education_history: educationHistory, employment_history: employmentHistory,
        location_verified: locationVerified, location_distance_m: locationDistance,
      };
      const { error: detErr } = await supabase.from('employee_details').upsert(detailRecord, { onConflict: 'employee_id' });
      if (detErr) throw detErr;

      for (const doc of uploadedDocs) {
        const { error: docErr } = await supabase.from('employee_documents').insert(doc);
        if (docErr) throw docErr;
      }
      if (selfieImage) {
        const { error: selfieErr } = await supabase.from('employee_documents').insert({ employee_id: activeEmployee.id, document_type: 'selfie', file_name: 'live_selfie.jpg', file_url: selfieImage });
        if (selfieErr) throw selfieErr;
      }
      const { error: profErr } = await supabase.from('profiles').update({ status: 'digilocker_verified', declaration: declaration }).eq('id', activeEmployee.id);
      if (profErr) throw profErr;
      setActiveEmployee(prev => ({ ...prev, status: 'digilocker_verified' }));

      // Automatically post a welcome announcement to the Announcements tab
      try {
        const empName = activeEmployee.full_name || 'A new colleague';
        const empPos = activeEmployee.position ? ` as ${activeEmployee.position}` : '';
        const todayISO = istDate();
        await supabase.from('notifications').insert({
          employee_id: null,
          type: 'announcement',
          title: `🎉 Welcome ${empName} to TOSBS!`,
          message: `${empName} has completed their onboarding and joined the team${empPos}! Please give them a warm welcome! 👏✨`,
          scheduled_date: todayISO,
          is_announcement: true,
          created_at: new Date().toISOString(),
        });
      } catch (annErr) {
        console.error('Error posting welcome announcement:', annErr);
      }

      setCurrentView('employee-status');
      loadActiveEmployeeDetails(activeEmployee.id);
      loadTodayAttendance(activeEmployee.id);
      loadEmployeeLeaves(activeEmployee.id);
      loadAttendanceHistory(activeEmployee.id);
      loadCelebrationsAndNotifications(activeEmployee.id);
    } catch (err) { console.error('Error submitting:', err); }
  };

  const getStatusBadge = (status) => {
    const map = {
      invited: 'badge-info',
      registered: 'badge-info',
      details_filled: 'badge-pending',
      digilocker_verified: 'badge-pending',
      approved: 'badge-success',
      inactive: 'badge-danger',
      deactivated: 'badge-danger',
      resigned: 'badge-danger',
    };
    const labels = {
      invited: 'Invited',
      registered: 'Registered',
      details_filled: 'Details Filled',
      digilocker_verified: 'DigiLocker Verified',
      approved: 'Completed',
      inactive: 'Inactive',
      deactivated: 'Deactivated',
      resigned: 'Resigned',
    };
    return (
      <span
        className={`badge ${map[status] || 'badge-info'}`}
        style={['inactive', 'deactivated', 'resigned'].includes(status) ? { backgroundColor: 'rgba(239,68,68,0.15)', color: '#ef4444', border: '1px solid rgba(239,68,68,0.3)' } : {}}
      >
        {labels[status] || status}
      </span>
    );
  };

  const filteredEmployees = employees.filter(emp =>
    emp.full_name?.toLowerCase().includes(hrSearchQuery.toLowerCase()) ||
    emp.email?.toLowerCase().includes(hrSearchQuery.toLowerCase()) ||
    emp.position?.toLowerCase().includes(hrSearchQuery.toLowerCase())
  );

  const exportEmployeeMasterSheet = async () => {
    try {
      const { data: profiles, error: profileError } = await supabase.from("profiles").select("*");
      if (profileError) throw profileError;
      const { data: details, error: detailsError } = await supabase.from("employee_details").select("*");
      if (detailsError) throw detailsError;
      const { data: verifications, error: verificationsError } = await supabase.from("digilocker_verifications").select("*");
      if (verificationsError) throw verificationsError;
      const { data: docs, error: docsError } = await supabase.from("employee_documents").select("*");
      if (docsError) throw docsError;

      const exportData = profiles.map((emp) => {
        const detail = details.find((d) => d.employee_id === emp.id) || {};
        const verify = verifications.find((v) => v.employee_id === emp.id) || {};
        const empDocs = docs.filter((d) => d.employee_id === emp.id);
        const educationSummary = (detail.education_history || []).map((edu) => `${edu.degree || ''} - ${edu.institution || ''} (${edu.year || ''})`).join(' | ');
        const employmentSummary = (detail.employment_history || []).map((job) => `${job.role || ''} @ ${job.company || ''} (${job.startDate || '?'} to ${job.endDate || '?'})`).join(' | ');

        return {
          "Employee Name": emp.full_name || "", "Official Email": emp.email || "", "Designation": emp.position || "", "Status": emp.status || "",
          "Phone Number": detail.phone_number || "", "Personal Email": detail.personal_email || "",
          "Date of Birth": detail.dob || "", "Date of Joining": detail.date_of_joining || "", "Gender": detail.gender || "",
          "Permanent Address": detail.permanent_address || "", "Current Address": detail.current_address || "",
          "Father Name": detail.father_name || "", "Mother Name": detail.mother_name || "", "Marital Status": detail.marital_status || "",
          "Emergency Contact 1": detail.emergency_contact1 || "", "Emergency Contact 2": detail.emergency_contact2 || "",
          "Location Verified": detail.location_verified ? "Yes" : "No", "Distance From Address (m)": detail.location_distance_m ?? "",
          "Bank Name": detail.bank_name || "", "Account Number": detail.account_number || "", "IFSC Code": detail.ifsc_code || "",
          "Branch Name": detail.branch_name || "", "UAN Number": detail.uan_number || "", "PF Number": detail.pf_number || "",
          "Aadhaar (Masked)": verify.aadhaar_masked || "", "PAN Number": verify.pan_number || "",
          "Name on Aadhaar": verify.name_on_aadhaar || "", "DOB on Aadhaar": verify.dob_on_aadhaar || "",
          "Education History": educationSummary, "Employment History": employmentSummary,
          "Documents Uploaded": empDocs.length, "Photo Status": emp.photo_status || "", "Created At": emp.created_at || ""
        };
      });

      const worksheet = XLSX.utils.json_to_sheet(exportData);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Employees");
      worksheet["!cols"] = [
        { wch: 25 }, { wch: 30 }, { wch: 25 }, { wch: 18 }, { wch: 18 }, { wch: 30 }, { wch: 15 }, { wch: 18 }, { wch: 12 },
        { wch: 35 }, { wch: 35 }, { wch: 25 }, { wch: 25 }, { wch: 15 }, { wch: 20 }, { wch: 20 }, { wch: 16 }, { wch: 20 },
        { wch: 20 }, { wch: 22 }, { wch: 16 }, { wch: 22 }, { wch: 16 }, { wch: 16 }, { wch: 20 }, { wch: 18 }, { wch: 25 },
        { wch: 20 }, { wch: 50 }, { wch: 50 }, { wch: 16 }, { wch: 16 }, { wch: 25 }
      ];

      const excelBuffer = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
      const blob = new Blob([excelBuffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=UTF-8" });
      saveAs(blob, `Employee_Master_Sheet_${istDate()}.xlsx`);
    } catch (err) { console.error(err); alert("Unable to export Excel sheet."); }
  };
  const exportAttendanceMasterSheet = async () => {
    try {
      const { data: profiles, error: profErr } = await supabase
        .from('profiles')
        .select('id, full_name, created_at, position, status, role')
        .order('full_name', { ascending: true });

      if (profErr) throw profErr;

      // Fetch resignations to include resigned employees whose notice end date >= 2026-08-01
      const resignations = await fetchAll(() => supabase.from('resignations').select('employee_id, notice_end_date, status'));
      const resignMap = {};
      resignations.forEach(r => {
        if (!resignMap[r.employee_id] || (r.notice_end_date && r.notice_end_date > (resignMap[r.employee_id].notice_end_date || ''))) {
          resignMap[r.employee_id] = r;
        }
      });

      const validEmployees = (profiles || [])
        .filter(p => isEmployeeEligibleForAttendanceSheet(p, resignMap[p.id]))
        .sort((a, b) => (a.full_name || '').trim().localeCompare((b.full_name || '').trim()));

      if (validEmployees.length === 0) {
        alert('No active employees found to export attendance master sheet.');
        return;
      }

      const { data: details } = await supabase
        .from('employee_details')
        .select('employee_id, date_of_joining');
      const dojMap = Object.fromEntries((details || []).map(d => [d.employee_id, d.date_of_joining]));

      const leaves = await fetchAll(() =>
        supabase
          .from('leave_applications')
          .select('*')
          .eq('status', 'approved')
      );

      // Paginated attendance fetching (>= 2026-08-01, ordered by date)
      const allAttendance = await fetchAll(() =>
        supabase
          .from('attendance')
          .select('employee_id, date, status, work_type')
          .gte('date', '2026-08-01')
          .order('date', { ascending: true })
      );

      const workbook = XLSX.utils.book_new();
      const todayStr = istDate();
      const dayNames = ['SUN', 'MON', 'TUE', 'WED', 'THUR', 'FRI', 'SAT'];
      const monthNamesShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

      // Start exporting from August 2026 (2026-08) up to current month
      const startYear = 2026;
      const startMonth = 8;
      const [curYearStr, curMonthStr] = todayStr.split('-');
      const currentYear = parseInt(curYearStr);
      const currentMonth = parseInt(curMonthStr);

      const monthsToExport = [];
      let y = startYear;
      let m = startMonth;
      while (y < currentYear || (y === currentYear && m <= currentMonth)) {
        monthsToExport.push({ year: y, month: m });
        m++;
        if (m > 12) {
          m = 1;
          y++;
        }
      }

      for (const { year, month } of monthsToExport) {
        const monthStr = String(month).padStart(2, '0');
        const daysInMonth = new Date(year, month, 0).getDate();
        const monthPrefix = `${year}-${monthStr}`;

        const attendanceForMonth = (allAttendance || []).filter(r => r.date && String(r.date).startsWith(monthPrefix));

        const attMap = {};
        attendanceForMonth.forEach(r => {
          if (r.date) {
            const formattedDate = String(r.date).split('T')[0];
            attMap[`${r.employee_id}_${formattedDate}`] = r;
          }
        });

        const monthHeaderLabel = `${monthNamesShort[month - 1]}-${String(year).slice(-2)}`;

        // Row 1: Month Year label (e.g. Aug-26)
        const row1 = ['', monthHeaderLabel];
        // Row 2: Legend
        const row2 = ['', 'H - HOLIDAY    NA - NOT APPLICABLE    HD - HALF DAY    A - ABSENT    P - PRESENT    TOUR - TOUR'];
        // Row 3: Day numbers (SR.NO., Name, 1, 2, 3...)
        const row3 = ['SR.NO.', 'Name'];
        // Row 4: Day names of week (SAT, SUN, MON, TUE, WED, THUR, FRI...)
        const row4 = ['', ''];

        for (let d = 1; d <= daysInMonth; d++) {
          row3.push(d);
          const dayOfWeek = new Date(year, month - 1, d).getDay();
          row4.push(dayNames[dayOfWeek]);
        }

        const sheetRows = [row1, row2, row3, row4];

        validEmployees.forEach((emp, idx) => {
          const row = [idx + 1, (emp.full_name || 'EMPLOYEE').trim().toUpperCase()];
          const doj = dojMap[emp.id] || null;

          for (let d = 1; d <= daysInMonth; d++) {
            const dateStr = `${year}-${monthStr}-${String(d).padStart(2, '0')}`;
            const dow = new Date(year, month - 1, d).getDay();
            const rec = attMap[`${emp.id}_${dateStr}`];
            const isFestival = isDateHoliday(dateStr, holidays);
            const onLeave = (leaves || []).some(l => l.employee_id === emp.id && dateStr >= l.from_date && dateStr <= l.to_date);

            const code = classifyDay({ rec, dateStr, dow, isFestival, onLeave, doj, todayStr });

            const cellMap = {
              'P': 'P',
              'A': 'A',
              'L': 'Leave',
              'HD': 'HD',
              'H': 'H',
              'WO': '',
              'CO': 'Leave',
              'T': 'Tour',
              'NA': 'NA',
              '': ''
            };

            row.push(cellMap[code] ?? '');
          }
          sheetRows.push(row);
        });

        const worksheet = XLSX.utils.aoa_to_sheet(sheetRows);
        const cols = [{ wch: 8 }, { wch: 30 }];
        for (let i = 0; i < daysInMonth; i++) {
          cols.push({ wch: 5 });
        }
        worksheet['!cols'] = cols;

        const sheetTabName = `${monthNamesShort[month - 1]} ${year}`;
        XLSX.utils.book_append_sheet(workbook, worksheet, sheetTabName);
      }

      const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
      const blob = new Blob([excelBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=UTF-8' });
      saveAs(blob, `Attendance_Master_Sheet_${todayStr}.xlsx`);
    } catch (err) {
      console.error(err);
      alert('Unable to export attendance master sheet.');
    }
  };

  const exportSingleEmployeeSheet = (emp, details, verification, docs) => {
    try {
      const workbook = XLSX.utils.book_new();
      const profileRows = [
        ["Employee Name", emp.full_name || ""], ["Official Email", emp.email || ""], ["Designation", emp.position || ""],
        ["Status", emp.status || ""], ["Employee ID", emp.id || ""], [],
        ["Phone Number", details?.phone_number || ""], ["Personal Email", details?.personal_email || ""],
        ["Date of Birth", details?.dob || ""], ["Date of Joining", details?.date_of_joining || ""], ["Gender", details?.gender || ""],
        ["Permanent Address", details?.permanent_address || ""], ["Current Address", details?.current_address || ""], [],
        ["Father Name", details?.father_name || ""], ["Father DOB", details?.father_dob || ""],
        ["Mother Name", details?.mother_name || ""], ["Mother DOB", details?.mother_dob || ""],
        ["Marital Status", details?.marital_status || ""], ["Spouse Name", details?.spouse_name || ""], ["Spouse DOB", details?.spouse_dob || ""],
        ["Number of Kids", details?.number_of_kids ?? ""], ["Emergency Contact 1", details?.emergency_contact1 || ""],
        ["Emergency Contact 2", details?.emergency_contact2 || ""], [],
        ["Location Verified", details?.location_verified ? "Yes" : "No"], ["Distance From Address (m)", details?.location_distance_m ?? ""], [],
        ["Bank Name", details?.bank_name || ""], ["Account Number", details?.account_number || ""], ["IFSC Code", details?.ifsc_code || ""],
        ["Branch Name", details?.branch_name || ""], ["UAN Number", details?.uan_number || ""], ["PF Number", details?.pf_number || ""], [],
        ["Aadhaar (Masked)", verification?.aadhaar_masked || ""], ["PAN Number", verification?.pan_number || ""],
        ["Name on Aadhaar", verification?.name_on_aadhaar || ""], ["DOB on Aadhaar", verification?.dob_on_aadhaar || ""],
        ["Gender on Aadhaar", verification?.gender_on_aadhaar || ""], [],
        ["Photo Status", emp.photo_status || ""], ["Created At", emp.created_at || ""],
      ];
      const profileSheet = XLSX.utils.aoa_to_sheet(profileRows);
      profileSheet["!cols"] = [{ wch: 26 }, { wch: 45 }];
      XLSX.utils.book_append_sheet(workbook, profileSheet, "Profile");

      const educationRows = (details?.education_history || []).map((edu) => ({ "Degree": edu.degree || "", "Institution": edu.institution || "", "Year": edu.year || "", "Grade": edu.grade || "" }));
      const educationSheet = XLSX.utils.json_to_sheet(educationRows.length ? educationRows : [{ "Degree": "", "Institution": "", "Year": "", "Grade": "" }]);
      educationSheet["!cols"] = [{ wch: 30 }, { wch: 30 }, { wch: 12 }, { wch: 12 }];
      XLSX.utils.book_append_sheet(workbook, educationSheet, "Education History");

      const employmentRows = (details?.employment_history || []).map((job) => ({ "Company": job.company || "", "Role": job.role || "", "Start Date": job.startDate || "", "End Date": job.endDate || "" }));
      const employmentSheet = XLSX.utils.json_to_sheet(employmentRows.length ? employmentRows : [{ "Company": "", "Role": "", "Start Date": "", "End Date": "" }]);
      employmentSheet["!cols"] = [{ wch: 30 }, { wch: 25 }, { wch: 14 }, { wch: 14 }];
      XLSX.utils.book_append_sheet(workbook, employmentSheet, "Employment History");

      const documentRows = (docs || []).map((doc) => ({ "Document Type": doc.document_type?.toUpperCase() || "", "File Name": doc.file_name || "", "Uploaded At": doc.uploaded_at || "" }));
      const documentsSheet = XLSX.utils.json_to_sheet(documentRows.length ? documentRows : [{ "Document Type": "", "File Name": "", "Uploaded At": "" }]);
      documentsSheet["!cols"] = [{ wch: 18 }, { wch: 30 }, { wch: 22 }];
      XLSX.utils.book_append_sheet(workbook, documentsSheet, "Documents");

      const excelBuffer = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
      const blob = new Blob([excelBuffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=UTF-8" });
      const safeName = (emp.full_name || "Employee").replace(/[^a-z0-9]/gi, "_");
      saveAs(blob, `${safeName}_Onboarding_Data.xlsx`);
    } catch (err) { console.error(err); alert("Unable to export this employee's Excel sheet."); }
  };

  return (
    <div className="app-container">
      {showAnnouncementPopup && currentPopupAnnouncement && (() => {
        const { startDate, endDate, cleanMessage } = getAnnouncementDates(currentPopupAnnouncement);
        return (
          <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.75)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem', animation: 'fadeIn 0.3s ease' }}>
            <div style={{ backgroundColor: '#0f1f3d', border: '2px solid rgba(200,146,42,0.4)', borderRadius: '20px', maxWidth: '520px', width: '100%', overflow: 'hidden', boxShadow: '0 25px 60px rgba(0,0,0,0.6)', animation: 'slideUp 0.4s cubic-bezier(0.34,1.56,0.64,1)' }}>
              <div style={{ background: 'linear-gradient(135deg, #1a2d4a, #0f1f3d)', padding: '1.25rem 1.5rem', borderBottom: '1px solid rgba(200,146,42,0.2)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                  <div style={{ width: '42px', height: '42px', borderRadius: '10px', background: 'linear-gradient(135deg, #c8922a, #e0a832)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.3rem', animation: 'pulse 2s ease infinite' }}>📢</div>
                  <div>
                    <p style={{ margin: 0, fontSize: '0.7rem', color: 'var(--color-orange)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em' }}>TOSBS Announcement</p>
                    <p style={{ margin: 0, fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>
                      {startDate ? new Date(startDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : ''}
                      {endDate ? ` → ${new Date(endDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}` : ''}
                    </p>
                  </div>
                </div>
                <button onClick={() => setShowAnnouncementPopup(false)} style={{ background: 'none', border: 'none', color: 'var(--color-text-muted)', cursor: 'pointer', fontSize: '1.5rem', lineHeight: 1 }}>×</button>
              </div>
              {currentPopupAnnouncement.image_url && (
                <img src={currentPopupAnnouncement.image_url} alt="Announcement" style={{ width: '100%', maxHeight: '220px', objectFit: 'cover', display: 'block' }} />
              )}
              <div style={{ padding: '1.5rem' }}>
                <h2 style={{ fontSize: '1.3rem', fontWeight: 800, color: '#fff', marginBottom: '0.75rem', lineHeight: 1.3 }}>{currentPopupAnnouncement.title}</h2>
                {cleanMessage && <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.9rem', lineHeight: 1.7, margin: 0 }}>{cleanMessage}</p>}
              </div>
              <div style={{ padding: '1rem 1.5rem', borderTop: '1px solid rgba(200,146,42,0.1)', display: 'flex', justifyContent: 'flex-end' }}>
                <button onClick={() => setShowAnnouncementPopup(false)} className="btn btn-primary" style={{ padding: '0.6rem 1.5rem' }}>Got it 👍</button>
              </div>
            </div>
          </div>
        );
      })()}
      {/* VIEW 1: SPLASH — Dual Portals: Employee Portal & Performance Management Portal */}
      {currentView === 'splash' && (
        <div style={splashContainerStyle}>
          <div style={{ backgroundColor: '#ffffff', padding: '10px 24px', borderRadius: '14px', display: 'inline-flex', alignItems: 'center', marginBottom: '1.25rem', boxShadow: '0 8px 30px rgba(0,0,0,0.35)' }}>
            <img src="/Capture.JPG" alt="TOSBS Logo" style={{ height: '70px', objectFit: 'contain' }} />
          </div>
          <div style={{ textAlign: 'center', marginBottom: '2.5rem' }}>
            <h1 style={splashLogoStyle}>TOSBS PORTALS</h1>
            <p style={{ color: 'var(--color-text-secondary)', fontSize: '1rem', marginTop: '0.4rem', fontFamily: 'var(--font-display)', letterSpacing: '0.03em' }}>
              The Other Side Business Services — Internal Workspaces
            </p>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.5rem', width: '100%' }}>
            {/* CARD 1: EMPLOYEE PORTAL */}
            <div
              className="glass-card"
              style={{ ...splashCardStyle, cursor: 'pointer', border: '1px solid rgba(59,130,246,0.3)', transition: 'all 0.2s ease' }}
              onClick={() => setCurrentView('employee-login')}
            >
              <div style={{ ...splashIconWrapperStyle, background: 'rgba(59,130,246,0.12)', borderColor: 'rgba(59,130,246,0.25)' }}>
                <Users size={32} color="#3b82f6" />
              </div>
              <h2 style={{ fontSize: '1.4rem', marginBottom: '0.5rem', fontWeight: 700 }}>Employee Portal</h2>
              <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.88rem', lineHeight: 1.55, marginBottom: '1.75rem', flexGrow: 1 }}>
                Complete onboarding, manage credentials, mark attendance, view salary slips, and submit assigned task deliverables & review official scorecards.
              </p>
              <div style={{ ...splashLinkStyle, color: '#3b82f6' }}>
                <span>Continue as Employee</span>
                <ArrowRight size={16} />
              </div>
            </div>

            {/* CARD 2: TASK MANAGEMENT PORTAL */}
            <div
              className="glass-card"
              style={{ ...splashCardStyle, cursor: 'pointer', border: '1px solid rgba(200,146,42,0.35)', transition: 'all 0.2s ease' }}
              onClick={() => setCurrentView('performance-login')}
            >
              <div style={{ ...splashIconWrapperStyle, background: 'rgba(200,146,42,0.12)', borderColor: 'rgba(200,146,42,0.3)' }}>
                <CheckSquare size={32} color="#c8922a" />
              </div>
              <h2 style={{ fontSize: '1.4rem', marginBottom: '0.5rem', fontWeight: 700 }}>Task Portal</h2>
              <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.88rem', lineHeight: 1.55, marginBottom: '1.75rem', flexGrow: 1 }}>
                Dedicated team lead workspace for <strong>Amar, Ruchi, Riya & HR</strong>. Assign deliverables, review submissions, and manage tasks.
              </p>
              <div style={splashLinkStyle}>
                <span>Lead Sign In</span>
                <ArrowRight size={16} />
              </div>
            </div>
          </div>

          <button
            onClick={() => setCurrentView('hr-login')}
            style={{ marginTop: '2.5rem', background: 'none', border: 'none', color: 'var(--color-text-muted)', fontSize: '0.78rem', cursor: 'pointer', textDecoration: 'underline' }}
          >
            HR Administration Login
          </button>
        </div>
      )}

      {/* VIEW 1b: EMPLOYEE LOGIN */}
      {currentView === 'employee-login' && (
        <div style={loginWrapperStyle}>
          <div className="glass-card" style={{ width: '100%', maxWidth: '440px', padding: '2.5rem' }}>
            <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
              <h2 style={{ fontSize: '1.8rem', marginBottom: '0.5rem' }}>Employee Onboarding</h2>
              <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.875rem' }}>New here? Enter your Short Code or Invite Token below.</p>
            </div>
            <div className="form-group">
              <label className="form-label">Short Code / Invite Token</label>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <input
                  type="text"
                  placeholder="e.g. TOSBS28 or token..."
                  value={inviteToken}
                  onChange={(e) => { setInviteToken(e.target.value); setRegError(''); }}
                  onKeyDown={(e) => e.key === 'Enter' && validateInviteToken(inviteToken)}
                  style={{ flexGrow: 1, textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600 }}
                  className="form-input"
                  autoFocus
                />
                <button onClick={() => validateInviteToken(inviteToken)} className="btn btn-primary" style={{ padding: '0 1.25rem' }}>Go</button>
              </div>
              {regError && <p style={{ color: 'var(--color-danger)', fontSize: '0.8rem', marginTop: '0.5rem' }}>{regError}</p>}
            </div>
            <div style={{ margin: '1.75rem 0', paddingTop: '1.75rem', borderTop: '1px solid var(--border-color)' }}>
              <p style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary)', marginBottom: '1rem', fontWeight: 600 }}>Already registered? Log back in:</p>
              <form onSubmit={handleEmployeeLogin}>
                <div className="form-group">
                  <label className="form-label">Work Email</label>
                  <input type="email" placeholder="you@tosbs.com" value={empLoginEmail} onChange={(e) => { setEmpLoginEmail(e.target.value); setEmpLoginError(''); }} className="form-input" />
                </div>
                <div className="form-group" style={{ marginBottom: '1rem' }}>
                  <label className="form-label">Password</label>
                  <input type="password" placeholder="••••••••" value={empLoginPassword} onChange={(e) => { setEmpLoginPassword(e.target.value); setEmpLoginError(''); }} className="form-input" />
                </div>
                {empLoginError && <p style={{ color: 'var(--color-danger)', fontSize: '0.8rem', marginBottom: '1rem' }}>{empLoginError}</p>}
                <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>Login →</button>
              </form>
            </div>
            <button onClick={() => setCurrentView('splash')} className="btn btn-secondary" style={{ width: '100%' }}>← Back</button>
          </div>
        </div>
      )}

      {/* VIEW 2: HR LOGIN */}
      {currentView === 'hr-login' && (
        <div style={loginWrapperStyle}>
          <div className="glass-card" style={{ width: '100%', maxWidth: '420px', padding: '2.5rem' }}>
            <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
              <h2 style={{ fontSize: '1.8rem', marginBottom: '0.5rem' }}>HR Portal Login</h2>
              <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.875rem' }}>Authorized HR personnel only</p>
            </div>
            <form onSubmit={handleHrLogin}>
              <div className="form-group">
                <label className="form-label">HR Username or Email</label>
                <input type="text" value={hrEmail} onChange={(e) => { setHrEmail(e.target.value); setHrLoginError(''); }} className="form-input" placeholder="hrtosbs or hr@tosbs.com" required autoFocus />
              </div>
              <div className="form-group" style={{ marginBottom: '1.75rem' }}>
                <label className="form-label">Password</label>
                <input type="password" value={hrPassword} onChange={(e) => { setHrPassword(e.target.value); setHrLoginError(''); }} className="form-input" placeholder="••••••••" required />
              </div>
              {hrLoginError && (
                <div style={{ padding: '0.75rem', backgroundColor: 'var(--color-danger-bg)', border: '1px solid rgba(239,68,68,0.2)', color: 'var(--color-danger)', borderRadius: '8px', fontSize: '0.8rem', marginBottom: '1rem', display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                  <ShieldAlert size={16} /><span>{hrLoginError}</span>
                </div>
              )}
              <div style={{ display: 'flex', gap: '1rem', marginTop: '2rem' }}>
                <button type="button" onClick={() => { setHrLoginError(''); setCurrentView('splash'); }} className="btn btn-secondary" style={{ flex: 1 }}>Back</button>
                <button type="submit" className="btn btn-primary" style={{ flex: 2 }}>Log In <Lock size={16} /></button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* VIEW 2b: TASK MANAGEMENT LOGIN (LEADS: AMAR, RUCHI, RIYA, HR) */}
      {currentView === 'performance-login' && (
        <div style={loginWrapperStyle}>
          <div className="glass-card" style={{ width: '100%', maxWidth: '440px', padding: '2.5rem' }}>
            <div style={{ textAlign: 'center', marginBottom: '1.75rem' }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '56px', height: '56px', borderRadius: '14px', background: 'rgba(200,146,42,0.15)', border: '1px solid rgba(200,146,42,0.3)', marginBottom: '1rem', color: '#e0a832' }}>
                <CheckSquare size={28} />
              </div>
              <h2 style={{ fontSize: '1.6rem', marginBottom: '0.35rem', fontWeight: 800 }}>Task Portal</h2>
              <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.85rem' }}>
                Sign in to assign deliverables, review employee submissions, and manage tasks.
              </p>
            </div>

            {/* Quick lead badges */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '0.4rem', marginBottom: '1.5rem', padding: '0.6rem', backgroundColor: '#f8fafc', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
              {[
                { name: 'Amar', role: 'Tech & Ops', user: 'amar' },
                { name: 'Ruchi', role: 'Ops & Business', user: 'ruchi' },
                { name: 'Riya', role: 'Ops & Delivery', user: 'riya' },
                { name: 'HR', role: 'Admin', user: 'hr' }
              ].map(lead => (
                <button
                  key={lead.name}
                  type="button"
                  onClick={() => setPerfEmail(lead.user)}
                  style={{
                    background: perfEmail === lead.user ? 'rgba(200,146,42,0.14)' : 'transparent',
                    border: perfEmail === lead.user ? '1px solid rgba(200,146,42,0.5)' : '1px solid transparent',
                    borderRadius: '8px',
                    padding: '6px 4px',
                    textAlign: 'center',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <div style={{ fontSize: '0.82rem', fontWeight: 700, color: perfEmail === lead.user ? '#b45309' : 'var(--color-text-primary)' }}>{lead.name}</div>
                  <div style={{ fontSize: '0.62rem', color: 'var(--color-text-muted)' }}>{lead.role}</div>
                </button>
              ))}
            </div>

            <form onSubmit={handlePerformanceLogin}>
              <div className="form-group">
                <label className="form-label">Lead Username</label>
                <input
                  type="text"
                  value={perfEmail}
                  onChange={(e) => { setPerfEmail(e.target.value); setPerfLoginError(''); }}
                  className="form-input"
                  placeholder="amar / ruchi / riya / hr"
                  required
                  autoFocus
                />
              </div>

              <div className="form-group" style={{ marginBottom: '1.5rem' }}>
                <label className="form-label">Password</label>
                <input
                  type="password"
                  value={perfPassword}
                  onChange={(e) => { setPerfPassword(e.target.value); setPerfLoginError(''); }}
                  className="form-input"
                  placeholder="••••••••"
                  required
                />
              </div>

              {perfLoginError && (
                <div style={{ padding: '0.75rem', backgroundColor: 'var(--color-danger-bg)', border: '1px solid rgba(239,68,68,0.2)', color: 'var(--color-danger)', borderRadius: '8px', fontSize: '0.8rem', marginBottom: '1.25rem', display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                  <ShieldAlert size={16} /><span>{perfLoginError}</span>
                </div>
              )}

              <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.5rem' }}>
                <button
                  type="button"
                  onClick={() => { setPerfLoginError(''); setCurrentView('splash'); }}
                  className="btn btn-secondary"
                  style={{ flex: 1 }}
                >
                  Back
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  style={{ flex: 2, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                >
                  Sign In <ArrowRight size={16} />
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* VIEW 2c: PERFORMANCE MANAGEMENT DASHBOARD */}
      {currentView === 'performance-dashboard' && leadUser && (
        <PerformanceDashboard
          leadUser={leadUser}
          onSignOut={() => {
            setLeadUser(null);
            setCurrentView('splash');
            try {
              sessionStorage.clear();
              Object.keys(localStorage).forEach(key => {
                if (key && key.startsWith('sb-') && key.endsWith('-auth-token')) {
                  localStorage.removeItem(key);
                }
              });
              Promise.resolve(supabase.auth.signOut({ scope: 'local' })).catch(() => {});
            } catch {}
          }}
          performanceTasks={performanceTasks}
          performanceLoading={performanceLoading}
          employees={employees}
          mergedComplianceItems={mergeCalendarAndTasks(complianceEntries, performanceTasks)}
          complianceConfig={complianceConfig}
          leadNotifications={leadNotifications}
          unreadNotificationCount={getUnreadCountForActor(leadUser)}
          onOpenNotificationCenter={() => setIsNotificationCenterOpen(true)}
          onOpenTaskModal={(task, mode) => {
            setSelectedPerformanceTask(task);
            setTaskModalMode(mode);
            setIsTaskModalOpen(true);
          }}
          onOpenScorecardModal={(task, mode) => {
            setSelectedPerformanceTask(task);
            setScorecardModalMode(mode);
            setIsScorecardModalOpen(true);
          }}
          onOpenDelayModal={(task) => {
            setSelectedDelayTask(task);
            setIsClientDelayModalOpen(true);
          }}
          onOpenReviewModal={(task, tab = 'review') => {
            setSelectedReviewTask(task);
            setReviewModalInitialTab(tab);
            setIsReviewModalOpen(true);
          }}
          onMarkUnderReview={handleMarkUnderReview}
          monthlyReports={monthlyReports}
          monthlyReportsLoading={monthlyReportsLoading}
          onGenerateMonthlyReport={(emp, mStr) => handleGenerateMonthlyReport(emp, mStr, { mode: 'manual' })}
          onGenerateAllMonthlyReports={handleGenerateAllMonthlyReports}
          onRunAutoMonthEndReports={() => handleRunAutoMonthEndReports({ silent: false })}
          onOpenMonthlyReportModal={(rep) => handleOpenMonthlyReportModal(rep, false)}
          onDownloadMonthlyReportPdf={(rep) => handleOpenMonthlyReportModal(rep, true)}
          onFinalizeMonthlyReport={handleFinalizeMonthlyReport}
          onOpenCalendarModal={(entry = null, defaultDateStr = '') => {
            setSelectedComplianceEntry(entry);
            setCalendarDefaultDate(defaultDateStr || '');
            setIsComplianceCalendarModalOpen(true);
          }}
          onOpenConfigModal={() => setIsComplianceConfigModalOpen(true)}
          onDeleteCalendarEntry={handleDeleteCalendarEntry}
          onRunReminderCheck={() => handleRunComplianceReminderCheck({ silent: false })}
          onUpdateTaskStatus={handleUpdateTaskStatus}
          onDeleteTask={handleDeleteTask}
          onRefreshTasks={() => {
            loadPerformanceData();
            loadComplianceData();
            loadEmployees();
          }}
        />
      )}

      {/* VIEW 3: HR DASHBOARD */}
      {currentView === 'hr-dashboard' && hrUser && (
        <div className="portal-shell" style={{ display: 'flex', width: '100%' }}>
          <div className="portal-sidebar" style={sidebarStyle}>
            <div style={sidebarHeaderStyle}>
              <div style={{ backgroundColor: '#ffffff', padding: '6px 12px', borderRadius: '8px', display: 'inline-flex', alignItems: 'center' }}>
                <img src="/Capture.JPG" alt="TOSBS" style={{ height: '32px', objectFit: 'contain' }} />
              </div>
            </div>
            <nav className="sidebar-nav" style={sidebarNavStyle}>
              <button onClick={() => setHrActiveTab('analytics')} className={hrActiveTab === 'analytics' ? 'sidebar-btn sidebar-btn-active' : 'sidebar-btn'} style={hrActiveTab === 'analytics' ? sidebarLinkActiveStyle : sidebarLinkStyle}>
                <LayoutDashboard size={18} /><span>Dashboard</span>
              </button>
              <button onClick={() => setHrActiveTab('employees')} className={hrActiveTab === 'employees' ? 'sidebar-btn sidebar-btn-active' : 'sidebar-btn'} style={hrActiveTab === 'employees' ? sidebarLinkActiveStyle : sidebarLinkStyle}>
                <Users size={18} /><span>Employees</span>
                {stats.pendingReview > 0 && <span style={badgeCountStyle}>{stats.pendingReview}</span>}
              </button>
              <button onClick={() => { setHrActiveTab('attendance'); loadHrAttendance(); }} className={hrActiveTab === 'attendance' ? 'sidebar-btn sidebar-btn-active' : 'sidebar-btn'} style={hrActiveTab === 'attendance' ? sidebarLinkActiveStyle : sidebarLinkStyle}>
                <Clock size={18} /><span>Attendance</span>
              </button>
              <button onClick={() => { setHrActiveTab('leaves'); loadHrLeaves(); }} className={hrActiveTab === 'leaves' ? 'sidebar-btn sidebar-btn-active' : 'sidebar-btn'} style={hrActiveTab === 'leaves' ? sidebarLinkActiveStyle : sidebarLinkStyle}>
                <CalendarDays size={18} /><span>Leave Requests</span>
                {hrLeaveApplications.filter(l => l.status === 'pending').length > 0 && <span style={badgeCountStyle}>{hrLeaveApplications.filter(l => l.status === 'pending').length}</span>}
              </button>
              <button onClick={() => setHrActiveTab('salary')} className={hrActiveTab === 'salary' ? 'sidebar-btn sidebar-btn-active' : 'sidebar-btn'} style={hrActiveTab === 'salary' ? sidebarLinkActiveStyle : sidebarLinkStyle}>
                <Award size={18} /><span>Salary</span>
              </button>
              <button onClick={() => { setHrActiveTab('reimbursements'); loadHrReimbursements(); }} className={hrActiveTab === 'reimbursements' ? 'sidebar-btn sidebar-btn-active' : 'sidebar-btn'} style={hrActiveTab === 'reimbursements' ? sidebarLinkActiveStyle : sidebarLinkStyle}>
                <CreditCard size={18} /><span>Reimbursements</span>
                {hrReimbursements.filter(r => r.status === 'pending').length > 0 && <span style={badgeCountStyle}>{hrReimbursements.filter(r => r.status === 'pending').length}</span>}
              </button>
              <button onClick={() => { setHrActiveTab('resignations'); loadHrResignations(); }} className={hrActiveTab === 'resignations' ? 'sidebar-btn sidebar-btn-active' : 'sidebar-btn'} style={hrActiveTab === 'resignations' ? sidebarLinkActiveStyle : sidebarLinkStyle}>
                <UserMinus size={18} /><span>Resignations</span>
                {hrResignations.filter(r => r.status === 'pending').length > 0 && <span style={badgeCountStyle}>{hrResignations.filter(r => r.status === 'pending').length}</span>}
              </button>
              <button onClick={() => { setHrActiveTab('holidays'); loadHolidays(); }} className={hrActiveTab === 'holidays' ? 'sidebar-btn sidebar-btn-active' : 'sidebar-btn'} style={hrActiveTab === 'holidays' ? sidebarLinkActiveStyle : sidebarLinkStyle}>
                <CalendarDays size={18} /><span>Holidays</span>
              </button>
              <button onClick={() => { setHrActiveTab('offer-letters'); loadAllOfferLetters(); }} className={hrActiveTab === 'offer-letters' ? 'sidebar-btn sidebar-btn-active' : 'sidebar-btn'} style={hrActiveTab === 'offer-letters' ? sidebarLinkActiveStyle : sidebarLinkStyle}>
                <FileCheck size={18} /><span>Offer Letters</span>
              </button>
              <button onClick={() => { setHrActiveTab('relieving-letters'); loadAllExitLetters(); }} className={hrActiveTab === 'relieving-letters' ? 'sidebar-btn sidebar-btn-active' : 'sidebar-btn'} style={hrActiveTab === 'relieving-letters' ? sidebarLinkActiveStyle : sidebarLinkStyle}>
                <FileText size={18} /><span>Relieving Letters</span>
              </button>
              <button onClick={() => { setHrActiveTab('experience-letters'); loadAllExitLetters(); }} className={hrActiveTab === 'experience-letters' ? 'sidebar-btn sidebar-btn-active' : 'sidebar-btn'} style={hrActiveTab === 'experience-letters' ? sidebarLinkActiveStyle : sidebarLinkStyle}>
                <Award size={18} /><span>Experience Letters</span>
              </button>
              <button onClick={() => { setHrActiveTab('notes'); loadHrNotes(); }} className={hrActiveTab === 'notes' ? 'sidebar-btn sidebar-btn-active' : 'sidebar-btn'} style={hrActiveTab === 'notes' ? sidebarLinkActiveStyle : sidebarLinkStyle}>
                <StickyNote size={18} /><span>HR Notes</span>
              </button>
              <button 
                onClick={() => { setHrActiveTab('announcements'); loadHrCelebrations(); }} 
                className={hrActiveTab === 'announcements' ? 'sidebar-btn sidebar-btn-active' : 'sidebar-btn'} 
                style={hrActiveTab === 'announcements' ? sidebarLinkActiveStyle : sidebarLinkStyle}
              >
                <Bell size={18} /><span>Announcements</span>
                {notifications.filter(n => n.is_announcement).length > 0 && (
                  <span style={badgeCountStyle}>{notifications.filter(n => n.is_announcement).length}</span>
                )}
              </button>
              <button
                onClick={() => { setHrActiveTab('monthly-reports'); loadMonthlyReports(); if (performanceTasks.length === 0 && !performanceLoading) loadPerformanceData(); }}
                className={hrActiveTab === 'monthly-reports' ? 'sidebar-btn sidebar-btn-active' : 'sidebar-btn'}
                style={hrActiveTab === 'monthly-reports' ? sidebarLinkActiveStyle : sidebarLinkStyle}
              >
                <BarChart2 size={18} /><span>Monthly Reports</span>
              </button>
              <button
                onClick={() => { setHrActiveTab('workload-radar'); if (performanceTasks.length === 0 && !performanceLoading) loadPerformanceData(); if (complianceEntries.length === 0) loadComplianceData(); }}
                className={hrActiveTab === 'workload-radar' ? 'sidebar-btn sidebar-btn-active' : 'sidebar-btn'}
                style={hrActiveTab === 'workload-radar' ? sidebarLinkActiveStyle : sidebarLinkStyle}
              >
                <Activity size={18} /><span>Workload Radar</span>
              </button>
            </nav>
            <div style={sidebarUserStyle}>
              <div className="avatar-circle" style={{ width: '32px', height: '32px', fontSize: '0.8rem', fontWeight: 700 }}>
                HR
              </div>
              <div style={{ flexGrow: 1, minWidth: 0, marginLeft: '0.75rem' }}>
                <p style={{ margin: 0, fontSize: '0.85rem', fontWeight: 600, color: '#fff' }}>{hrUser?.name || 'HR Admin'}</p>
                <p style={{ margin: 0, fontSize: '0.7rem', color: 'var(--color-text-secondary)', fontWeight: 500 }}>
                  HR Officer
                </p>
              </div>
              <button onClick={handleHrLogout} style={logoutButtonStyle} title="Sign Out"><LogOut size={16} /></button>
            </div>
          </div>

          <div className="main-content">
            <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2.5rem', gap: '1rem', flexWrap: 'wrap' }}>
              <div>
                <h1 style={{ fontSize: '2rem', fontWeight: 800 }}>
                  {hrActiveTab === 'analytics' ? 'HR Dashboard' 
                    : hrActiveTab === 'attendance' ? 'Attendance Records' 
                    : hrActiveTab === 'leaves' ? 'Leave Requests' 
                    : hrActiveTab === 'salary' ? 'Salary & Payroll' 
                    : hrActiveTab === 'reimbursements' ? 'Reimbursements' 
                    : hrActiveTab === 'resignations' ? 'Resignations & Offboarding' 
                    : hrActiveTab === 'offer-letters' ? 'Offer Letters & Contracts' 
                    : hrActiveTab === 'relieving-letters' ? 'Relieving Letters'
                    : hrActiveTab === 'experience-letters' ? 'Experience Letters'
                    : hrActiveTab === 'holidays' ? 'Company Holidays & Festivals'
                    : hrActiveTab === 'notes' ? 'Confidential HR Notes' 
                    : hrActiveTab === 'announcements' ? 'Company Announcements'
                    : hrActiveTab === 'monthly-reports' ? 'Monthly Performance Report Cards'
                    : hrActiveTab === 'workload-radar' ? 'Firm-Wide Workload & Compliance Radar'
                    : 'Employee Profiles'}
                </h1>
                <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.9rem', marginTop: '0.25rem' }}>
                  {hrActiveTab === 'analytics' ? 'Real-time workforce efficiency and onboarding tracking metrics.'
                    : hrActiveTab === 'attendance' ? 'Review daily check-in/check-out records across the team.'
                    : hrActiveTab === 'leaves' ? 'Approve or reject employee leave applications.'
                    : hrActiveTab === 'salary' ? 'Monthly CTC configuration and compensation breakdowns.'
                    : hrActiveTab === 'reimbursements' ? 'Review and process employee expense claims.'
                    : hrActiveTab === 'resignations' ? 'Manage employee resignation requests, notice periods, and automated 5-day deactivation.'
                    : hrActiveTab === 'offer-letters' ? 'Generate, customize, and manage official TOSBS appointment and offer letters with CTC Annexure.'
                    : hrActiveTab === 'relieving-letters' ? 'Official TOSBS relieving letters with last working day and employment confirmation.'
                    : hrActiveTab === 'experience-letters' ? 'Service experience certificates and conduct appraisal records.'
                    : hrActiveTab === 'holidays' ? 'Configure company public holidays and festival calendar for salary calculation and master sheet.'
                    : hrActiveTab === 'notes' ? 'Internal confidential HR memos, employee notes, and policy logs.'
                    : hrActiveTab === 'announcements' ? 'Broadcast notices, events, and company-wide updates to employee portals.'
                    : hrActiveTab === 'monthly-reports' ? 'Firm-wide monthly employee performance report cards, review analytics, and PDF snapshots.'
                    : hrActiveTab === 'workload-radar' ? 'Monitor active firm-wide workload capacity, overdue escalations, compliance filings, and lead/category balance.'
                    : 'Manage registrations and monitor your global human capital pipelines.'}
                </p>
              </div>
              <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
                {(() => {
                  const hrUnread = getUnreadCountForActor(hrUser);
                  return (
                    <button
                      type="button"
                      onClick={() => setIsNotificationCenterOpen(true)}
                      className="btn btn-secondary"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', borderColor: hrUnread > 0 ? '#f59e0b' : undefined }}
                    >
                      <Bell size={16} color={hrUnread > 0 ? '#d97706' : undefined} />
                      <span>Notifications</span>
                      {hrUnread > 0 && (
                        <span style={{ padding: '1px 7px', borderRadius: '10px', fontSize: '0.72rem', fontWeight: 800, backgroundColor: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca' }}>
                          {hrUnread}
                        </span>
                      )}
                    </button>
                  );
                })()}
              {hrActiveTab === 'employees' && (
                <div style={{ display: 'flex', gap: '0.75rem' }}>
                  <button onClick={exportEmployeeMasterSheet} className="btn btn-secondary"><FileText size={16} /> Master Sheet</button>
                  <button onClick={() => setIsAddingEmployee(true)} className="btn btn-primary"><Plus size={18} /> Add Employee</button>
                </div>
              )}
              {hrActiveTab === 'notes' && (
                <div style={{ display: 'flex', gap: '0.75rem' }}>
                  <button onClick={() => { setEditingNote(null); setNoteForm({ title: '', content: '', category: 'General', employee_id: '', priority: 'normal', is_pinned: false, tags: '' }); setShowAddNoteModal(true); }} className="btn btn-primary" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <Plus size={18} /> Create HR Note
                  </button>
                </div>
              )}
              {hrActiveTab === 'announcements' && (
                <div style={{ display: 'flex', gap: '0.75rem' }}>
                  <button 
                    onClick={() => {
                      const formElem = document.getElementById('new-announcement-card');
                      if (formElem) formElem.scrollIntoView({ behavior: 'smooth' });
                    }} 
                    className="btn btn-primary" 
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                  >
                    <Plus size={18} /> New Announcement
                  </button>
                </div>
              )}
              </div>
            </header>

            {hrActiveTab === 'analytics' && (
              <div>
                <div className="stats-grid">
                  {[
                    { label: 'Total Pipeline', val: stats.total, sub: 'Active accounts created', icon: <Users size={20} color="var(--color-orange)" /> },
                    { label: 'Onboarding Completed', val: stats.completed, sub: 'Credentials approved by HR', icon: <UserCheck size={20} color="var(--color-success)" /> },
                    { label: 'Under Review', val: stats.pendingReview, sub: 'Verified via DigiLocker', icon: <Clock size={20} color="var(--color-pending)" /> },
                    { label: 'Pending Submission', val: stats.pendingVerify, sub: 'Hires filling forms', icon: <FileText size={20} color="#3b82f6" /> },
                  ].map((s, i) => (
                    <div key={i} className="glass-card" style={statCardStyle}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1rem' }}><span style={statLabelStyle}>{s.label}</span>{s.icon}</div>
                      <h3 style={statValStyle}>{s.val}</h3>
                      <p style={statSubStyle}>{s.sub}</p>
                    </div>
                  ))}
                </div>
                <div style={analyticsGridStyle}>
                  <div className="glass-card" style={{ flexGrow: 2 }}>
                    <h3 style={{ fontSize: '1.15rem', marginBottom: '1.5rem' }}>Workforce Onboarding Trend</h3>
                    <div style={{ height: '220px', width: '100%' }}>
                      <LineChart data={[15, 30, 25, 45, 55, 70, stats.total * 3.5 || 60, 75, 90]} labels={['Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun']} />
                    </div>
                  </div>
                  <div className="glass-card" style={{ width: '100%', maxWidth: '400px' }}>
                    <h3 style={{ fontSize: '1.15rem', marginBottom: '1.25rem' }}>Onboarding Alerts</h3>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                      {employees.filter(e => e.status === 'digilocker_verified').length === 0
                        ? <div style={{ padding: '2rem 1rem', textAlign: 'center', color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>No pending verifications to review.</div>
                        : employees.filter(e => e.status === 'digilocker_verified').map(emp => (
                          <div key={emp.id} style={actionItemStyle} onClick={() => handleInspectEmployee(emp)}>
                            <div className="avatar-circle" style={{ width: '30px', height: '30px', fontSize: '0.75rem', flexShrink: 0 }}>{emp.full_name?.charAt(0) || 'E'}</div>
                            <div style={{ flexGrow: 1, minWidth: 0 }}>
                              <p style={{ margin: 0, fontSize: '0.85rem', fontWeight: 600 }}>{emp.full_name}</p>
                              <p style={{ margin: 0, fontSize: '0.7rem', color: 'var(--color-text-secondary)' }}>DigiLocker ID Verified</p>
                            </div>
                            <button className="btn btn-secondary" style={{ padding: '4px 8px', fontSize: '0.7rem' }}>Audit</button>
                          </div>
                        ))
                      }
                    </div>
                  </div>
                </div>
              </div>
            )}

            {hrActiveTab === 'employees' && (
              <div>
                <div style={{ display: 'flex', gap: '1rem', marginBottom: '1.5rem' }}>
                  <div style={{ position: 'relative', flexGrow: 1, display: 'flex', alignItems: 'center' }}>
                    <Search size={18} color="var(--color-text-muted)" style={{ position: 'absolute', left: '12px' }} />
                    <input type="text" placeholder="Search employees by name, position..." value={hrSearchQuery} onChange={(e) => setHrSearchQuery(e.target.value)} style={{ paddingLeft: '2.5rem' }} className="form-input" />
                  </div>
                </div>

                {isAddingEmployee && (
                  <div className="glass-card" style={{ marginBottom: '2rem', border: '1px solid var(--color-orange)' }}>
                    <div className="flex-between" style={{ marginBottom: '1.5rem' }}>
                      <h3 style={{ fontSize: '1.25rem' }}>Register New Employee</h3>
                      <button onClick={() => { setIsAddingEmployee(false); setGeneratedInviteLink(''); }} className="btn btn-secondary" style={{ padding: '4px 8px' }}><X size={16} /></button>
                    </div>
                    <form onSubmit={handleCreateEmployee}>
                      <div className="form-row">
                        <div className="form-group">
                          <label className="form-label">Full Name</label>
                          <input type="text" placeholder="e.g. Shivaji Kharat" value={newEmpName} onChange={(e) => setNewEmpName(e.target.value)} className="form-input" required />
                        </div>
                        <div className="form-group">
                          <label className="form-label">Work Email</label>
                          <input type="email" placeholder="e.g. shivaji.k@tosbs.com" value={newEmpEmail} onChange={(e) => setNewEmpEmail(e.target.value)} className="form-input" required />
                        </div>
                        <div className="form-group">
                          <label className="form-label">Department</label>
                          <input type="text" placeholder="e.g. Engineering" value={newEmpDept} onChange={(e) => setNewEmpDept(e.target.value)} className="form-input" required />
                        </div>
                      </div>
                      <div className="form-row" style={{ marginTop: '1rem' }}>
                        <div className="form-group">
                          <label className="form-label">Designation</label>
                          <input type="text" placeholder="e.g. Software Engineer" value={newEmpDesg} onChange={(e) => setNewEmpDesg(e.target.value)} className="form-input" required />
                        </div>
                        <div className="form-group">
                          <label className="form-label">Short Code (e.g. TOSBS28)</label>
                          <input type="text" placeholder="e.g. TOSBS28 (auto-generated if blank)" value={newEmpShortCode} onChange={(e) => setNewEmpShortCode(e.target.value.toUpperCase())} className="form-input" style={{ textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600 }} />
                        </div>
                        <div className="form-group">
                          <label className="form-label">Temporary Password</label>
                          <input type="text" placeholder="e.g. Welcome@123" value={newEmpTempPassword} onChange={(e) => setNewEmpTempPassword(e.target.value)} className="form-input" required />
                        </div>
                      </div>
                      {generatedInviteLink && (
                        <div style={{ marginTop: '1.5rem', padding: '1rem', backgroundColor: 'rgba(249,115,22,0.05)', border: '1px solid rgba(249,115,22,0.2)', borderRadius: '8px' }}>
                          <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--color-orange)', fontWeight: 600, marginBottom: '0.5rem' }}>Employee Short Code Created:</p>
                          <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.75rem' }}>
                            <input type="text" readOnly value={generatedInviteLink} className="form-input" style={{ fontSize: '1rem', fontFamily: 'monospace', fontWeight: 700, letterSpacing: '0.08em', color: 'var(--color-primary)' }} />
                            <button type="button" onClick={copyInviteLink} className="btn btn-secondary">{copiedLink ? <Check size={16} color="var(--color-success)" /> : <Copy size={16} />}</button>
                          </div>
                          <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                            Share this <strong style={{ color: 'var(--color-text-primary)' }}>Short Code ({generatedInviteLink})</strong> with the employee. They simply enter this code into the <strong style={{ color: 'var(--color-text-primary)' }}>Short Code / Invite Token</strong> field on the Employee login screen to start onboarding!
                          </p>
                        </div>
                      )}
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '1rem', marginTop: '2rem' }}>
                        <button type="button" onClick={() => { setIsAddingEmployee(false); setGeneratedInviteLink(''); }} className="btn btn-secondary">Cancel</button>
                        <button type="submit" className="btn btn-primary">Create Employee & Generate Short Code</button>
                      </div>
                    </form>
                  </div>
                )}

                <div className="glass-card" style={{ padding: 0, overflow: 'hidden' }}>
                  <table className="custom-table">
                    <thead><tr><th>Employee</th><th>Short Code</th><th>Position</th><th>Status</th><th>Created</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
                    <tbody>
                      {filteredEmployees.length === 0
                        ? <tr><td colSpan="6" style={{ textAlign: 'center', padding: '3rem', color: 'var(--color-text-muted)' }}>No employees found.</td></tr>
                        : filteredEmployees.map(emp => (
                          <tr key={emp.id} onClick={() => handleInspectEmployee(emp)} style={{ cursor: 'pointer' }}>
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                <div className="avatar-circle" style={{ width: '32px', height: '32px' }}>{emp.full_name?.charAt(0) || 'E'}</div>
                                <div>
                                  <p style={{ margin: 0, fontWeight: 600 }}>{emp.full_name}</p>
                                  <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>{emp.email}</p>
                                </div>
                              </div>
                            </td>
                            <td>
                              {emp.short_code || emp.invite_token ? (
                                <span style={{ fontFamily: 'monospace', fontWeight: 700, color: 'var(--color-primary)', background: 'rgba(59,130,246,0.1)', padding: '3px 8px', borderRadius: '4px', fontSize: '0.85rem' }}>
                                  {emp.short_code || emp.invite_token}
                                </span>
                              ) : (
                                <span style={{ color: 'var(--color-text-muted)', fontSize: '0.8rem' }}>-</span>
                              )}
                            </td>
                            <td style={{ fontSize: '0.8rem' }}>{emp.position || 'General Staff'}</td>
                            <td>{getStatusBadge(emp.status)}</td>
                            <td style={{ color: 'var(--color-text-secondary)', fontSize: '0.8rem' }}>{emp.created_at ? new Date(emp.created_at).toLocaleDateString() : 'Recent'}</td>
                            <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                                <button onClick={() => handleInspectEmployee(emp)} className="btn btn-secondary" style={{ padding: '6px' }} title="Inspect Employee"><Eye size={14} /></button>
                                <button
                                  type="button"
                                  onClick={() => handleToggleEmployeeActiveStatus(emp)}
                                  className="btn btn-secondary"
                                  style={{
                                    padding: '4px 8px',
                                    fontSize: '0.72rem',
                                    borderColor: isEmployeeDeactivated(emp) ? 'rgba(16,185,129,0.4)' : 'rgba(245,158,11,0.45)',
                                    color: isEmployeeDeactivated(emp) ? '#10b981' : '#f59e0b'
                                  }}
                                  title={isEmployeeDeactivated(emp) ? 'Reactivate employee account' : 'Deactivate employee account'}
                                >
                                  {isEmployeeDeactivated(emp) ? 'Reactivate' : 'Deactivate'}
                                </button>
                                <button onClick={(e) => handleDeleteEmployee(emp.id, e)} className="btn btn-danger" style={{ padding: '6px' }} title="Delete Employee"><Trash2 size={14} /></button>
                              </div>
                            </td>
                          </tr>
                        ))
                      }
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {hrActiveTab === 'attendance' && (
              <div>
                <div style={{ display: 'flex', gap: '1rem', marginBottom: '1.5rem', flexWrap: 'wrap' }}>
                  <input type="date" value={hrAttendanceDate} onChange={(e) => setHrAttendanceDate(e.target.value)} className="form-input" style={{ maxWidth: '180px' }} />
                  <select value={hrAttendanceEmployee} onChange={(e) => setHrAttendanceEmployee(e.target.value)} className="form-select" style={{ maxWidth: '220px' }}>
                    <option value="all">All Active Employees</option>
                    {employees.filter(e => e.role !== 'hr' && e.role !== 'announcement' && !isEmployeeDeactivated(e)).map(emp => <option key={emp.id} value={emp.id}>{emp.full_name}</option>)}
                  </select>
                  <button onClick={loadHrAttendance} className="btn btn-primary">Load Attendance</button>
                  <button onClick={exportAttendanceMasterSheet} className="btn btn-secondary"><FileText size={16} /> Download Master Sheet</button>
                </div>

                <div style={{ marginBottom: '1.5rem' }}>
                  {!isMarkingManual ? (
                    <button onClick={() => setIsMarkingManual(true)} className="btn btn-secondary" style={{ fontSize: '0.85rem' }}>✏️ Manual Attendance Entry</button>
                  ) : (
                    <div className="glass-card" style={{ border: '1px solid rgba(200,146,42,0.3)' }}>
                      <h3 style={{ fontSize: '0.95rem', marginBottom: '1rem' }}>Manual Attendance Override</h3>
                      <div className="form-row">
                        <div className="form-group">
                          <label className="form-label">Employee</label>
                          <select className="form-select" value={manualAttendance.employeeId} onChange={(e) => setManualAttendance({ ...manualAttendance, employeeId: e.target.value })} style={{ maxWidth: '260px' }}>
                            <option value="">Select employee...</option>
                            {employees.filter(e => e.role !== 'hr' && e.role !== 'announcement' && !isEmployeeDeactivated(e)).map(emp => <option key={emp.id} value={emp.id}>{emp.full_name}</option>)}
                          </select>
                        </div>
                        <div className="form-group">
                          <label className="form-label">Date</label>
                          <input type="date" className="form-input" value={manualAttendance.date} onChange={(e) => setManualAttendance({ ...manualAttendance, date: e.target.value })} />
                        </div>
                        <div className="form-group">
                          <label className="form-label">Status</label>
                          <select className="form-select" value={manualAttendance.status} onChange={(e) => setManualAttendance({ ...manualAttendance, status: e.target.value })}>
                            <option value="present">Present</option><option value="absent">Absent</option>
                            <option value="half_day">Half Day</option><option value="leave">On Leave</option><option value="holiday">Holiday</option>
                          </select>
                        </div>
                        <div className="form-group">
                          <label className="form-label">Work Type</label>
                          <select className="form-select" value={manualAttendance.work_type} onChange={(e) => setManualAttendance({ ...manualAttendance, work_type: e.target.value })}>
                            <option value="office">Office</option><option value="wfh">WFH</option>
                          </select>
                        </div>
                      </div>
                      <div className="form-group">
                        <label className="form-label">Note (optional)</label>
                        <input type="text" className="form-input" placeholder="e.g. Medical leave, approved WFH..." value={manualAttendance.note} onChange={(e) => setManualAttendance({ ...manualAttendance, note: e.target.value })} />
                      </div>
                      <div style={{ display: 'flex', gap: '0.75rem', marginTop: '0.5rem' }}>
                        <button onClick={() => setIsMarkingManual(false)} className="btn btn-secondary">Cancel</button>
                        <button onClick={handleManualAttendance} className="btn btn-primary">Save Attendance</button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="stats-grid" style={{ marginBottom: '1.5rem' }}>
                  {[
                   { label: 'Present', val: hrAttendanceData.filter(r => r.status === 'present').length, color: 'var(--color-success)' },
                    { label: 'Absent', val: hrAttendanceData.filter(r => r.status === 'absent').length, color: 'var(--color-danger)' },
                    { label: 'Holidays', val: hrAttendanceData.filter(r => r.status === 'holiday').length, color: 'var(--color-info)' },
                    { label: 'WFH', val: hrAttendanceData.filter(r => r.work_type === 'wfh').length, color: 'var(--color-pending)' },
                    { label: 'Avg Hours', val: hrAttendanceData.filter(r => r.work_hours).length > 0 ? (hrAttendanceData.reduce((s, r) => s + (r.work_hours || 0), 0) / hrAttendanceData.filter(r => r.work_hours).length).toFixed(1) + 'h' : '—', color: 'var(--color-orange)' },
                  ].map((s, i) => (
                    <div key={i} className="glass-card" style={{ padding: '1.25rem' }}>
                      <p style={{ margin: '0 0 0.5rem', fontSize: '0.75rem', color: 'var(--color-text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>{s.label}</p>
                      <h3 style={{ margin: 0, fontSize: '2rem', fontWeight: 800, color: s.color }}>{s.val}</h3>
                    </div>
                  ))}
                </div>

                {(() => {
                  const matchedHol = (holidays || []).find(h => h.date === hrAttendanceDate || (h.recurring && h.date?.slice(5) === hrAttendanceDate?.slice(5)));
                  if (!matchedHol) return null;
                  return (
                    <div style={{ marginBottom: '1rem', padding: '0.8rem 1rem', borderRadius: '10px', backgroundColor: matchedHol.is_paid !== false ? 'rgba(59,130,246,0.08)' : 'rgba(245,158,11,0.08)', border: `1px solid ${matchedHol.is_paid !== false ? 'rgba(59,130,246,0.25)' : 'rgba(245,158,11,0.25)'}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                      <span style={{ fontSize: '0.85rem', fontWeight: 700, color: matchedHol.is_paid !== false ? 'var(--color-info)' : 'var(--color-pending)' }}>
                        🎉 {matchedHol.name} ({matchedHol.is_paid !== false ? 'Paid Holiday — Linked to Attendance' : 'Unpaid Holiday'})
                      </span>
                      {matchedHol.is_paid !== false && hrAttendanceData.filter(r => r.status === 'holiday').length === 0 && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await syncPaidHolidayDatesToAttendance({ [hrAttendanceDate]: matchedHol.name });
                              await loadHrAttendance();
                            } catch (e) {
                              alert('Failed to mark holiday attendance: ' + e.message);
                            }
                          }}
                          className="btn btn-secondary"
                          style={{ padding: '4px 10px', fontSize: '0.76rem' }}
                        >
                          Mark Holiday for Active Employees
                        </button>
                      )}
                    </div>
                  );
                })()}

                <div className="glass-card" style={{ padding: 0, overflow: 'hidden' }}>
                  <table className="custom-table">
                    <thead><tr><th>Employee</th><th>Check In</th><th>Check Out</th><th>Hours</th><th>Distance</th><th>Photos</th><th>Status</th></tr></thead>
                    <tbody>
                      {hrAttendanceData.length === 0
                        ? <tr><td colSpan="7" style={{ textAlign: 'center', padding: '3rem', color: 'var(--color-text-muted)' }}>No attendance records for this date.</td></tr>
                        : hrAttendanceData.map((rec, i) => (
                          <tr key={i}>
                            <td>
                              <p style={{ margin: 0, fontWeight: 600, fontSize: '0.88rem' }}>{rec.profiles?.full_name || '—'}</p>
                              <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>{rec.profiles?.position || ''}</p>
                            </td>
                            <td>{rec.check_in_time ? new Date(rec.check_in_time).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                            <td>{rec.check_out_time ? new Date(rec.check_out_time).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                            <td style={{ fontWeight: 600 }}>{rec.work_hours ? `${rec.work_hours}h` : '—'}</td>
                            <td style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>{rec.check_in_distance_m ? `${rec.check_in_distance_m}m` : '—'}</td>
                            <td>
                              <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                                {rec.check_in_time ? (
                                  <button
                                    type="button"
                                    onClick={() => handleViewAttendancePhoto(rec.id, 'check_in_photo', `${rec.profiles?.full_name || 'Employee'} Check-In`)}
                                    className="btn btn-secondary btn-sm"
                                    style={{ padding: '2px 8px', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '2px' }}
                                    title="View Check-In Photo"
                                  >
                                    📷 In
                                  </button>
                                ) : null}
                                {rec.check_out_time ? (
                                  <button
                                    type="button"
                                    onClick={() => handleViewAttendancePhoto(rec.id, 'check_out_photo', `${rec.profiles?.full_name || 'Employee'} Check-Out`)}
                                    className="btn btn-secondary btn-sm"
                                    style={{ padding: '2px 8px', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '2px' }}
                                    title="View Check-Out Photo"
                                  >
                                    📷 Out
                                  </button>
                                ) : null}
                                {!rec.check_in_time && !rec.check_out_time && (
                                  <span style={{ color: 'var(--color-text-muted)', fontSize: '0.8rem' }}>—</span>
                                )}
                              </div>
                            </td>
                            <td>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                               {rec.work_type === 'wfh' && <span className="badge badge-pending">🏠 WFH</span>}
                                {rec.work_type === 'on_tour' && <span className="badge badge-info">🚗 On Tour</span>}
                                {rec.status === 'present' && rec.work_type === 'office' && !rec.work_type?.includes('wfh') && !rec.work_type?.includes('tour') && <span className="badge badge-success">✓ Present</span>}
                                {rec.status === 'absent' && <span className="badge badge-danger">✗ Absent</span>}
                                {rec.status === 'holiday' && <span className="badge badge-info">🎉 Holiday</span>}
                                {rec.status === 'holiday' && rec.wfh_reason && <span style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>{rec.wfh_reason}</span>}
                                {rec.status === 'leave' && <span className="badge badge-pending">📋 Leave</span>}
                                {rec.work_hours > 0 && <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>{rec.work_hours}h</span>}
                              </div>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            {hrActiveTab === 'salary' && (
              <div>
                <div style={{ display: 'flex', gap: '1rem', marginBottom: '1.5rem', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'center' }}>
                    <select className="form-select" value={hrSalaryEmployee} onChange={(e) => { setHrSalaryEmployee(e.target.value); setSalaryBreakdown(null); if (e.target.value) computeSalary(e.target.value, salaryMonth); }} style={{ maxWidth: '260px' }}>
                      <option value="">Select employee...</option>
                      {(() => {
                        const noticeEmpIds = new Set(hrResignations.filter(r => r.status === 'notice_period').map(r => r.employee_id));
                        return employees.filter(e => {
                          if (!e || e.role === 'hr' || e.role === 'announcement') return false;
                          if (isEmployeeDeactivated(e)) return false;
                          if (e.status === 'approved' || e.status === 'digilocker_verified') return true;
                          if (noticeEmpIds.has(e.id)) return true;
                          return false;
                        }).map(emp => {
                          const tag = noticeEmpIds.has(emp.id) ? ' (Notice Period)' : emp.status === 'digilocker_verified' ? ' (Verified)' : '';
                          return <option key={emp.id} value={emp.id}>{emp.full_name}{tag}</option>;
                        });
                      })()}
                    </select>
                    <input type="month" className="form-input" value={salaryMonth} onChange={(e) => { setSalaryMonth(e.target.value); loadPayrollSnapshots(e.target.value); if (hrSalaryEmployee) computeSalary(hrSalaryEmployee, e.target.value); }} style={{ maxWidth: '180px' }} />
                    <button onClick={() => hrSalaryEmployee && computeSalary(hrSalaryEmployee, salaryMonth)} className="btn btn-primary" disabled={!hrSalaryEmployee || salaryLoading}>
                      {salaryLoading ? 'Calculating...' : 'Calculate Salary'}
                    </button>
                    <button onClick={exportSalaryMasterSheet} className="btn btn-secondary" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <FileText size={16} /> Export Salary Master Sheet
                    </button>
                  </div>

                  <div>
                    <button
                      onClick={handleFinalizePayrollMonth}
                      disabled={isFinalizingPayroll}
                      className="btn btn-primary"
                      style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', backgroundColor: Object.keys(payrollSnapshots).length > 0 ? '#10b981' : 'var(--color-primary)' }}
                      title="Snapshot payroll calculations for all active employees and unlock official payslips"
                    >
                      <CheckCircle2 size={16} />
                      {isFinalizingPayroll ? 'Finalizing Payroll...' : Object.keys(payrollSnapshots).length > 0 ? `✓ Finalized (${Object.keys(payrollSnapshots).length}) — Re-finalize` : '🔒 Finalize Month'}
                    </button>
                  </div>
                </div>

                {hrSalaryEmployee && (
                  <div className="glass-card" style={{ marginBottom: '1.5rem' }}>
                    <h3 style={{ fontSize: '1rem', marginBottom: '1rem' }}>Salary & Tax Settings</h3>
                    <div className="form-row" style={{ display: 'flex', gap: '1.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                      <div className="form-group" style={{ marginBottom: 0 }}>
                        <label className="form-label">Monthly CTC (₹)</label>
                        <input type="number" className="form-input" value={salaryConfig.monthly_ctc} onChange={(e) => setSalaryConfig({ ...salaryConfig, monthly_ctc: e.target.value })} placeholder="e.g. 45000" />
                      </div>
                      <div className="form-group" style={{ marginBottom: 0, display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '1.5rem' }}>
                        <input type="checkbox" id="tds_enabled_chk" checked={Boolean(salaryConfig.tds_enabled)} onChange={(e) => setSalaryConfig({ ...salaryConfig, tds_enabled: e.target.checked })} style={{ width: '18px', height: '18px', cursor: 'pointer' }} />
                        <label htmlFor="tds_enabled_chk" className="form-label" style={{ marginBottom: 0, cursor: 'pointer', fontWeight: 600 }}>Deduct TDS on Payslip</label>
                      </div>
                      <div className="form-group" style={{ marginBottom: 0 }}>
                        <label className="form-label">TDS Rate (%)</label>
                        <input
                          type="number"
                          className="form-input"
                          style={{ width: '110px' }}
                          min="0"
                          max="100"
                          step="0.1"
                          value={salaryConfig.tds_rate !== undefined && salaryConfig.tds_rate !== null ? salaryConfig.tds_rate : 2}
                          onChange={(e) => setSalaryConfig({ ...salaryConfig, tds_rate: e.target.value })}
                          placeholder="2"
                        />
                      </div>
                    </div>
                    <button onClick={() => saveSalaryConfig(hrSalaryEmployee)} className="btn btn-primary" style={{ marginTop: '1rem' }}>Save Settings</button>
                  </div>
                )}

                                {salaryBreakdown && (
                  <div className="glass-card" style={{ marginTop: '1.5rem' }}>
                    <h3 style={{ fontSize: '1rem', marginBottom: '1.25rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem' }}>
                      Salary Breakdown — {employees.find(e => e.id === hrSalaryEmployee)?.full_name} · {new Date(salaryMonth + '-01').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}
                    </h3>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '1rem', marginBottom: '1.5rem' }}>
                      <div><p style={detailLabelStyle}>Monthly CTC</p><p style={detailValueStyle}>₹{salaryBreakdown.monthlyCtc.toLocaleString('en-IN')}</p></div>
                      <div><p style={detailLabelStyle}>Per-Day Rate</p><p style={detailValueStyle}>₹{salaryBreakdown.perDayRate.toFixed(2)}</p></div>
                      <div><p style={detailLabelStyle}>Working Days</p><p style={detailValueStyle}>{salaryBreakdown.workingDaysInMonth}</p></div>
                      <div><p style={detailLabelStyle}>Present Days</p><p style={detailValueStyle}>{salaryBreakdown.presentDays}</p></div>
                      <div><p style={detailLabelStyle}>Total Absents</p><p style={{ ...detailValueStyle, color: 'var(--color-danger)' }}>{salaryBreakdown.absentDays}</p></div>
                      <div><p style={detailLabelStyle}>Free Leave ({FREE_LEAVE_DAYS_PER_MONTH}d)</p><p style={{ ...detailValueStyle, color: 'var(--color-success)' }}>{salaryBreakdown.freeLeaveAllowance}</p></div>
                      <div><p style={detailLabelStyle}>Billable Absents</p><p style={{ ...detailValueStyle, color: 'var(--color-danger)' }}>{salaryBreakdown.billableAbsents}</p></div>
                      {salaryBreakdown.naDays > 0 && (
                        <div><p style={detailLabelStyle}>Pre-joining Days (NA)</p><p style={{ ...detailValueStyle, color: 'var(--color-text-secondary)' }}>{salaryBreakdown.naDays}</p></div>
                      )}
                      <div><p style={detailLabelStyle}>Half Days</p><p style={{ ...detailValueStyle, color: 'var(--color-pending)' }}>{salaryBreakdown.halfDays}</p></div>
                      <div><p style={detailLabelStyle}>Sandwich Penalty</p><p style={{ ...detailValueStyle, color: salaryBreakdown.sandwichPenaltyDays > 0 ? 'var(--color-danger)' : 'inherit' }}>{salaryBreakdown.sandwichPenaltyDays || 0} day(s)</p></div>
                      <div><p style={detailLabelStyle}>Leave Days</p><p style={detailValueStyle}>{salaryBreakdown.leaveDays}</p></div>
                      <div><p style={detailLabelStyle}>Holidays</p><p style={detailValueStyle}>{salaryBreakdown.holidayDays}</p></div>
                      <div><p style={detailLabelStyle}>Sunday Worked</p><p style={{ ...detailValueStyle, color: 'var(--color-success)' }}>{salaryBreakdown.sundayWorkedDays}</p></div>
                    </div>

                    {salaryBreakdown.absentDates && salaryBreakdown.absentDates.length > 0 && (
                      <div style={{
                        marginBottom: '1.25rem',
                        padding: '1rem 1.25rem',
                        backgroundColor: 'rgba(239, 68, 68, 0.06)',
                        border: '1px solid rgba(239, 68, 68, 0.25)',
                        borderRadius: '10px'
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.6rem' }}>
                          <AlertCircle size={16} color="var(--color-danger)" />
                          <span style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--color-danger)' }}>
                            Absent Dates ({salaryBreakdown.absentDates.length} day{salaryBreakdown.absentDates.length > 1 ? 's' : ''}):
                          </span>
                        </div>
                        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                          {salaryBreakdown.absentDates.map(dateStr => {
                            const d = new Date(dateStr + 'T00:00:00');
                            const formatted = d.toLocaleDateString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                              weekday: 'short'
                            });
                            return (
                              <span
                                key={dateStr}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  padding: '4px 10px',
                                  backgroundColor: 'rgba(239, 68, 68, 0.12)',
                                  color: 'var(--color-danger)',
                                  border: '1px solid rgba(239, 68, 68, 0.3)',
                                  borderRadius: '6px',
                                  fontSize: '0.8rem',
                                  fontWeight: 600
                                }}
                              >
                                {formatted}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {salaryBreakdown.sandwichPenaltyDays > 0 && salaryBreakdown.sandwichDates && salaryBreakdown.sandwichDates.length > 0 && (
                      <div style={{
                        marginBottom: '1.25rem',
                        padding: '0.85rem 1.25rem',
                        backgroundColor: 'rgba(239, 68, 68, 0.04)',
                        border: '1px dashed rgba(239, 68, 68, 0.3)',
                        borderRadius: '10px'
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
                          <AlertCircle size={15} color="var(--color-danger)" />
                          <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--color-danger)' }}>
                            Sandwich Penalty Dates ({salaryBreakdown.sandwichDates.length} day{salaryBreakdown.sandwichDates.length > 1 ? 's' : ''}):
                          </span>
                        </div>
                        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                          {salaryBreakdown.sandwichDates.map(dateStr => {
                            const d = new Date(dateStr + 'T00:00:00');
                            const formatted = d.toLocaleDateString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                              weekday: 'short'
                            });
                            return (
                              <span
                                key={dateStr}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  padding: '3px 8px',
                                  backgroundColor: 'rgba(239, 68, 68, 0.08)',
                                  color: 'var(--color-danger)',
                                  border: '1px solid rgba(239, 68, 68, 0.2)',
                                  borderRadius: '6px',
                                  fontSize: '0.78rem',
                                  fontWeight: 600
                                }}
                              >
                                {formatted}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {salaryBreakdown.halfDayDates && salaryBreakdown.halfDayDates.length > 0 && (
                      <div style={{
                        marginBottom: '1.25rem',
                        padding: '0.85rem 1.25rem',
                        backgroundColor: 'rgba(245, 158, 11, 0.06)',
                        border: '1px solid rgba(245, 158, 11, 0.25)',
                        borderRadius: '10px'
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
                          <Clock size={15} color="var(--color-pending)" />
                          <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--color-pending)' }}>
                            Half-Day Dates ({salaryBreakdown.halfDayDates.length} day{salaryBreakdown.halfDayDates.length > 1 ? 's' : ''}):
                          </span>
                        </div>
                        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                          {salaryBreakdown.halfDayDates.map(dateStr => {
                            const d = new Date(dateStr + 'T00:00:00');
                            const formatted = d.toLocaleDateString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                              weekday: 'short'
                            });
                            return (
                              <span
                                key={dateStr}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  padding: '3px 8px',
                                  backgroundColor: 'rgba(245, 158, 11, 0.12)',
                                  color: 'var(--color-pending)',
                                  border: '1px solid rgba(245, 158, 11, 0.3)',
                                  borderRadius: '6px',
                                  fontSize: '0.78rem',
                                  fontWeight: 600
                                }}
                              >
                                {formatted}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '1rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ fontSize: '0.9rem' }}>Monthly CTC</span><span style={{ fontSize: '0.9rem' }}>₹{salaryBreakdown.monthlyCtc.toLocaleString('en-IN')}</span></div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ fontSize: '0.9rem', color: 'var(--color-danger)' }}>− Absence Deduction ({salaryBreakdown.plainBillableAbsents} day{salaryBreakdown.plainBillableAbsents === 1 ? '' : 's'})</span>
                        <span style={{ fontSize: '0.9rem', color: 'var(--color-danger)' }}>− ₹{salaryBreakdown.plainAbsenceDeduction.toLocaleString('en-IN')}</span>
                      </div>
                      {salaryBreakdown.sandwichPenaltyDays > 0 && (
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ fontSize: '0.9rem', color: 'var(--color-danger)' }}>− Sandwich Rule Penalty ({salaryBreakdown.sandwichPenaltyDays} day{salaryBreakdown.sandwichPenaltyDays > 1 ? 's' : ''})</span>
                          <span style={{ fontSize: '0.9rem', color: 'var(--color-danger)' }}>− ₹{salaryBreakdown.sandwichDeduction.toLocaleString('en-IN')}</span>
                        </div>
                      )}
                      {salaryBreakdown.includeTds && (
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ fontSize: '0.9rem', color: 'var(--color-danger)' }}>− TDS</span><span style={{ fontSize: '0.9rem', color: 'var(--color-danger)' }}>− ₹{salaryBreakdown.tds.toLocaleString('en-IN')}</span></div>
                      )}
                      <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '2px solid var(--color-orange)', paddingTop: '0.75rem', marginTop: '0.25rem' }}>
                        <span style={{ fontSize: '1rem', fontWeight: 800 }}>Net Salary</span>
                        <span style={{ fontSize: '1.3rem', fontWeight: 800, color: 'var(--color-orange)' }}>₹{salaryBreakdown.netSalary.toLocaleString('en-IN')}</span>
                      </div>
                    </div>
                    {salaryBreakdown.sundayWorkedDays > 0 && (
                      <div style={{ marginTop: '1rem', padding: '0.75rem 1rem', backgroundColor: 'rgba(16,185,129,0.08)', borderRadius: '8px', border: '1px solid rgba(16,185,129,0.2)', fontSize: '0.85rem', color: 'var(--color-success)' }}>
                        ℹ️ {salaryBreakdown.sundayWorkedDays} Sunday(s) worked this month.
                      </div>
                    )}
                    <div style={{ marginTop: '1.25rem', paddingTop: '1rem', borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'flex-end' }}>
                      <button
                        onClick={() => {
                          const targetEmp = employees.find(e => e.id === hrSalaryEmployee);
                          if (targetEmp) downloadEmployeePayslip(targetEmp, salaryBreakdown, salaryMonth);
                        }}
                        className="btn btn-primary"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem' }}
                      >
                        <FileText size={16} /> Download Payslip (PDF)
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {hrActiveTab === 'leaves' && (
              <div>
                <div className="stats-grid" style={{ marginBottom: '1.5rem' }}>
                  {[
                    { label: 'Pending', val: hrLeaveApplications.filter(l => l.status === 'pending').length, color: 'var(--color-pending)' },
                    { label: 'Approved', val: hrLeaveApplications.filter(l => l.status === 'approved').length, color: 'var(--color-success)' },
                    { label: 'Rejected', val: hrLeaveApplications.filter(l => l.status === 'rejected').length, color: 'var(--color-danger)' },
                  ].map((s, i) => (
                    <div key={i} className="glass-card" style={{ padding: '1.25rem' }}>
                      <p style={{ margin: '0 0 0.5rem', fontSize: '0.75rem', color: 'var(--color-text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>{s.label}</p>
                      <h3 style={{ margin: 0, fontSize: '2rem', fontWeight: 800, color: s.color }}>{s.val}</h3>
                    </div>
                  ))}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  {hrLeaveApplications.length === 0
                    ? <div className="glass-card"><p style={noDataStyle}>No leave applications yet.</p></div>
                    : hrLeaveApplications.map((leave) => (
                      <div key={leave.id} className="glass-card">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
                          <div>
                            <p style={{ margin: 0, fontWeight: 700, fontSize: '0.95rem' }}>{leave.profiles?.full_name || '—'}</p>
                            <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: 'var(--color-text-muted)' }}>{leave.profiles?.position || ''}</p>
                            <p style={{ margin: '8px 0 0', fontSize: '0.85rem', color: 'var(--color-text-primary)' }}>
                              {leave.leave_type === 'CL' ? 'Casual Leave' : leave.leave_type === 'SL' ? 'Sick Leave' : 'Earned Leave'} · {leave.from_date} → {leave.to_date}
                            </p>
                            <p style={{ margin: '4px 0 0', fontSize: '0.82rem', color: 'var(--color-text-secondary)' }}>{leave.reason}</p>
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.5rem' }}>
                            <span className={`badge ${leave.status === 'approved' ? 'badge-success' : leave.status === 'rejected' ? 'badge-danger' : 'badge-pending'}`}>
                              {leave.status === 'approved' ? '✓ Approved' : leave.status === 'rejected' ? '✗ Rejected' : '⏳ Pending'}
                            </span>
                            {leave.status === 'pending' && (
                              <div style={{ display: 'flex', gap: '0.5rem' }}>
                                <button onClick={() => handleLeaveVerdict(leave, 'approved')} className="btn btn-primary" style={{ fontSize: '0.78rem', padding: '0.4rem 0.8rem' }}>Approve</button>
                                <button onClick={() => { const note = window.prompt('Reason for rejection (optional):') || ''; handleLeaveVerdict(leave, 'rejected', note); }} className="btn btn-danger" style={{ fontSize: '0.78rem', padding: '0.4rem 0.8rem' }}>Reject</button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {hrActiveTab === 'reimbursements' && (
              <div>
                {/* Stats */}
                <div className="stats-grid" style={{ marginBottom: '1.5rem' }}>
                  {[
                    { label: 'Pending', val: hrReimbursements.filter(r => r.status === 'pending').length, color: 'var(--color-pending)' },
                    { label: 'Approved', val: hrReimbursements.filter(r => r.status === 'approved').length, color: 'var(--color-success)' },
                    { label: 'Rejected', val: hrReimbursements.filter(r => r.status === 'rejected').length, color: 'var(--color-danger)' },
                    { label: 'Total Pending (₹)', val: `₹${hrReimbursements.filter(r => r.status === 'pending').reduce((s, r) => s + parseFloat(r.total_amount || 0), 0).toFixed(2)}`, color: 'var(--color-orange)' },
                  ].map((s, i) => (
                    <div key={i} className="glass-card" style={{ padding: '1.25rem' }}>
                      <p style={{ margin: '0 0 0.5rem', fontSize: '0.75rem', color: 'var(--color-text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>{s.label}</p>
                      <h3 style={{ margin: 0, fontSize: s.label.includes('₹') ? '1.5rem' : '2rem', fontWeight: 800, color: s.color }}>{s.val}</h3>
                    </div>
                  ))}
                </div>

                {/* Export button */}
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '1.25rem' }}>
                  <button onClick={exportReimbursementsExcel} className="btn btn-secondary"><FileText size={16} /> Export to Excel</button>
                </div>

                {/* Reimbursement cards */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  {hrReimbursements.length === 0 ? (
                    <div className="glass-card"><p style={noDataStyle}>No reimbursement requests yet.</p></div>
                  ) : hrReimbursements.map((r, i) => (
                    <div key={i} className="glass-card" style={{ border: `1px solid ${r.status === 'approved' ? 'rgba(16,185,129,0.2)' : r.status === 'rejected' ? 'rgba(239,68,68,0.2)' : 'rgba(200,146,42,0.2)'}` }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>

                        {/* Left */}
                        <div style={{ flexGrow: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.75rem' }}>
                            <div className="avatar-circle" style={{ width: '32px', height: '32px', fontSize: '0.8rem', flexShrink: 0 }}>{r.profiles?.full_name?.charAt(0)}</div>
                            <div>
                              <p style={{ margin: 0, fontWeight: 700, fontSize: '0.9rem' }}>{r.profiles?.full_name}</p>
                              <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>{r.profiles?.position}</p>
                            </div>
                          </div>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.5rem', marginBottom: '0.75rem' }}>
                            <div><p style={detailLabelStyle}>Date</p><p style={detailValueStyle}>{r.date}</p></div>
                            <div><p style={detailLabelStyle}>Client / Place</p><p style={detailValueStyle}>{r.client_name}</p></div>
                            {r.start_time && <div><p style={detailLabelStyle}>Timing</p><p style={detailValueStyle}>{r.start_time} – {r.end_time}</p></div>}
                          </div>
                          <div style={{ marginBottom: '0.75rem' }}>
                            <p style={detailLabelStyle}>Work Description</p>
                            <p style={{ margin: '3px 0 0', fontSize: '0.85rem', color: 'var(--color-text-secondary)' }}>{r.work_description}</p>
                          </div>
                          <div>
                            <p style={detailLabelStyle}>Expenses</p>
                            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '4px' }}>
                              {(r.expenses || []).map((e, j) => (
                                <span key={j} style={{ fontSize: '0.78rem', padding: '3px 10px', backgroundColor: 'rgba(200,146,42,0.08)', borderRadius: '20px', border: '1px solid rgba(200,146,42,0.15)', color: 'var(--color-text-primary)' }}>
                                  {e.category}: {e.description} — ₹{e.amount}
                                </span>
                              ))}
                            </div>
                          </div>
                          {r.receipt_url && (
                            <a href={r.receipt_url} download="receipt" className="btn btn-secondary" style={{ fontSize: '0.78rem', padding: '0.4rem 0.8rem', marginTop: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                              <FileText size={13} /> View Receipt
                            </a>
                          )}
                          {r.hr_note && <p style={{ margin: '6px 0 0', fontSize: '0.8rem', color: 'var(--color-pending)' }}>HR Note: {r.hr_note}</p>}
                          {r.paid_date && <p style={{ margin: '4px 0 0', fontSize: '0.78rem', color: 'var(--color-success)' }}>✓ Paid on: {r.paid_date}</p>}
                        </div>

                        {/* Right */}
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.75rem', minWidth: '160px' }}>
                          <span style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--color-orange)' }}>₹{parseFloat(r.total_amount).toFixed(2)}</span>
                          <span className={`badge ${r.status === 'approved' ? 'badge-success' : r.status === 'rejected' ? 'badge-danger' : 'badge-pending'}`}>
                            {r.status === 'approved' ? '✓ Approved & Paid' : r.status === 'rejected' ? '✗ Rejected' : '⏳ Pending'}
                          </span>
                          {r.status === 'pending' && (
                            <>
                              <input type="text" placeholder="Add note (optional)..." className="form-input" style={{ fontSize: '0.78rem', padding: '0.4rem 0.6rem', width: '100%' }} id={`reimb-note-${r.id}`} />
                              <div style={{ display: 'flex', gap: '0.5rem' }}>
                                <button onClick={() => handleReimbVerdict(r, 'rejected', document.getElementById(`reimb-note-${r.id}`)?.value)} className="btn btn-danger" style={{ fontSize: '0.78rem', padding: '0.4rem 0.75rem' }}>✗ Reject</button>
                                <button onClick={() => handleReimbVerdict(r, 'approved', document.getElementById(`reimb-note-${r.id}`)?.value)} className="btn btn-primary" style={{ fontSize: '0.78rem', padding: '0.4rem 0.75rem' }}>✓ Approve & Pay</button>
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {hrActiveTab === 'resignations' && (
              <div>
                {/* Stats */}
                <div className="stats-grid" style={{ marginBottom: '1.5rem' }}>
                  {[
                    { label: 'Pending Requests', val: hrResignations.filter(r => r.status === 'pending').length, color: 'var(--color-pending)', icon: <Clock size={20} color="var(--color-pending)" /> },
                    { label: 'Serving Notice', val: hrResignations.filter(r => (r.status === 'notice_period' || r.status === 'approved') && (!r.notice_end_date || r.notice_end_date >= istDate())).length, color: 'var(--color-orange)', icon: <CalendarDays size={20} color="var(--color-orange)" /> },
                    { label: 'Notice Over (5d Grace)', val: hrResignations.filter(r => (r.status === 'notice_period' || r.status === 'approved') && r.notice_end_date && r.notice_end_date < istDate()).length, color: '#f59e0b', icon: <AlertCircle size={20} color="#f59e0b)" /> },
                    { label: 'Deactivated Accounts', val: hrResignations.filter(r => r.status === 'deactivated').length, color: 'var(--color-text-muted)', icon: <UserMinus size={20} color="var(--color-text-muted)" /> },
                  ].map((s, i) => (
                    <div key={i} className="glass-card" style={{ padding: '1.25rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                        <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>{s.label}</p>
                        {s.icon}
                      </div>
                      <h3 style={{ margin: 0, fontSize: '2rem', fontWeight: 800, color: s.color }}>{s.val}</h3>
                    </div>
                  ))}
                </div>

                {/* Filters & Export */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '0.75rem' }}>
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    {[
                      { id: 'all', label: 'All Requests' },
                      { id: 'pending', label: 'Pending Review' },
                      { id: 'notice_period', label: 'Serving Notice' },
                      { id: 'notice_over', label: 'Notice Ended (5d Grace)' },
                      { id: 'deactivated', label: 'Deactivated' },
                    ].map(f => (
                      <button
                        key={f.id}
                        onClick={() => setHrResignFilter(f.id)}
                        className={hrResignFilter === f.id ? 'btn btn-primary' : 'btn btn-secondary'}
                        style={{ fontSize: '0.8rem', padding: '0.4rem 0.85rem' }}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <button onClick={exportResignationsExcel} className="btn btn-secondary" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <FileText size={16} /> Export Resignations to Excel
                  </button>
                </div>

                {/* Resignation Cards */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                  {(() => {
                    const todayStr = istDate();
                    const filtered = hrResignations.filter(r => {
                      if (hrResignFilter === 'pending') return r.status === 'pending';
                      if (hrResignFilter === 'notice_period') return (r.status === 'notice_period' || r.status === 'approved') && (!r.notice_end_date || r.notice_end_date >= todayStr);
                      if (hrResignFilter === 'notice_over') return (r.status === 'notice_period' || r.status === 'approved') && r.notice_end_date && r.notice_end_date < todayStr;
                      if (hrResignFilter === 'deactivated') return r.status === 'deactivated';
                      return true;
                    });

                    if (filtered.length === 0) {
                      return (
                        <div className="glass-card" style={{ textAlign: 'center', padding: '2.5rem' }}>
                          <p style={{ ...noDataStyle, fontSize: '0.95rem' }}>No resignation records found in this category.</p>
                        </div>
                      );
                    }

                    return filtered.map((r, i) => {
                      const empName = r.profiles?.full_name || 'Employee';
                      const empEmail = r.profiles?.email || '—';
                      const empPos = r.profiles?.position || 'Employee';
                      const isPending = r.status === 'pending';
                      const isServingNotice = (r.status === 'notice_period' || r.status === 'approved') && (!r.notice_end_date || r.notice_end_date >= todayStr);
                      const isNoticeOver = (r.status === 'notice_period' || r.status === 'approved') && r.notice_end_date && r.notice_end_date < todayStr;
                      const isDeactivated = r.status === 'deactivated';

                      // Calculations for notice period
                      let daysRemaining = 0;
                      let daysElapsed = 0;
                      let progressPercent = 0;
                      let autoDeactivateDaysLeft = 5;

                      if (r.notice_start_date && r.notice_end_date) {
                        const startD = new Date(r.notice_start_date);
                        const endD = new Date(r.notice_end_date);
                        const todayD = new Date(todayStr);
                        const totalDays = Math.max(1, Math.round((endD - startD) / (1000 * 60 * 60 * 24)));

                        if (todayD <= endD) {
                          daysRemaining = Math.max(0, Math.round((endD - todayD) / (1000 * 60 * 60 * 24)));
                          daysElapsed = totalDays - daysRemaining;
                          progressPercent = Math.min(100, Math.max(0, Math.round((daysElapsed / totalDays) * 100)));
                        } else {
                          // Notice ended, calculate 5-day grace window
                          const daysSinceEnd = Math.round((todayD - endD) / (1000 * 60 * 60 * 24));
                          autoDeactivateDaysLeft = Math.max(0, 5 - daysSinceEnd);
                        }
                      }

                      const currentAction = hrResignActions[r.id] || {
                        notice_period_days: 30,
                        notice_start_date: todayStr,
                        hr_note: '',
                      };

                      return (
                        <div
                          key={r.id || i}
                          className="glass-card"
                          style={{
                            border: `1px solid ${isPending ? 'rgba(200,146,42,0.3)' : isServingNotice ? 'rgba(59,130,246,0.3)' : isNoticeOver ? 'rgba(245,158,11,0.4)' : isDeactivated ? 'rgba(100,116,139,0.2)' : 'var(--border-color)'}`,
                            backgroundColor: isNoticeOver ? 'rgba(245,158,11,0.03)' : 'var(--bg-card)',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem', marginBottom: '1rem' }}>
                            {/* Employee Info Header */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                              <div className="avatar-circle" style={{ width: '42px', height: '42px', fontSize: '1rem', flexShrink: 0, backgroundColor: isDeactivated ? '#64748b' : '#c8922a' }}>
                                {empName.charAt(0)}
                              </div>
                              <div>
                                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>{empName}</h3>
                                <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: 'var(--color-text-muted)' }}>
                                  {empPos} • {empEmail}
                                </p>
                              </div>
                            </div>

                            {/* Status Badge */}
                            <div>
                              {isPending && <span className="badge badge-pending">⏳ Awaiting HR Review</span>}
                              {isServingNotice && <span className="badge" style={{ backgroundColor: 'rgba(59,130,246,0.15)', color: '#3b82f6', border: '1px solid rgba(59,130,246,0.3)' }}>📋 Serving Notice ({daysRemaining} days left)</span>}
                              {isNoticeOver && <span className="badge" style={{ backgroundColor: 'rgba(245,158,11,0.15)', color: '#d97706', border: '1px solid rgba(245,158,11,0.3)' }}>⚠️ Notice Over (Auto-deactivation in {autoDeactivateDaysLeft}d)</span>}
                              {isDeactivated && <span className="badge" style={{ backgroundColor: 'rgba(100,116,139,0.15)', color: '#64748b', border: '1px solid rgba(100,116,139,0.3)' }}>🔒 Account Deactivated</span>}
                              {r.status === 'rejected' && <span className="badge badge-danger">✗ Rejected</span>}
                            </div>
                          </div>

                          {/* Submission Details */}
                          <div style={{ padding: '1rem', backgroundColor: 'rgba(0,0,0,0.02)', borderRadius: '10px', border: '1px solid var(--border-color)', marginBottom: '1rem' }}>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.75rem', marginBottom: '0.5rem' }}>
                              <div>
                                <p style={detailLabelStyle}>Reason for Resignation</p>
                                <p style={{ ...detailValueStyle, fontWeight: 600 }}>{r.reason || '—'}</p>
                              </div>
                              <div>
                                <p style={detailLabelStyle}>Requested Last Day</p>
                                <p style={detailValueStyle}>{r.requested_last_day || '—'}</p>
                              </div>
                              <div>
                                <p style={detailLabelStyle}>Applied On</p>
                                <p style={detailValueStyle}>{r.created_at ? new Date(r.created_at).toLocaleDateString('en-IN') : '—'}</p>
                              </div>
                              {r.notice_period_days !== undefined && r.notice_period_days !== null && (
                                <div>
                                  <p style={detailLabelStyle}>Approved Notice Period</p>
                                  <p style={{ ...detailValueStyle, color: r.notice_period_days === 0 ? '#ef4444' : 'var(--color-orange)', fontWeight: 700 }}>
                                    {r.notice_period_days === 0 ? '⚡ Immediate (0 Days)' : `${r.notice_period_days} Days`}
                                  </p>
                                </div>
                              )}
                            </div>
                            {r.notes && (
                              <div style={{ marginTop: '0.5rem', paddingTop: '0.5rem', borderTop: '1px dashed var(--border-color)' }}>
                                <p style={detailLabelStyle}>Employee Notes</p>
                                <p style={{ margin: '2px 0 0', fontSize: '0.83rem', color: 'var(--color-text-secondary)' }}>{r.notes}</p>
                              </div>
                            )}
                          </div>

                          {/* Notice Period Timeline Bar */}
                          {(isServingNotice || isNoticeOver) && r.notice_start_date && r.notice_end_date && (
                            <div style={{ padding: '1rem', backgroundColor: 'rgba(59,130,246,0.04)', borderRadius: '10px', border: '1px solid rgba(59,130,246,0.15)', marginBottom: '1rem' }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                  <CalendarDays size={16} color="#3b82f6" />
                                  <span style={{ fontSize: '0.85rem', fontWeight: 700 }}>Notice Timeline: {r.notice_start_date} → {r.notice_end_date}</span>
                                </div>
                                <span style={{ fontSize: '0.8rem', fontWeight: 700, color: isNoticeOver ? '#d97706' : '#3b82f6' }}>
                                  {isNoticeOver ? 'Notice Completed ✓' : `${daysRemaining} days remaining`}
                                </span>
                              </div>

                              <div style={{ width: '100%', height: '8px', backgroundColor: 'rgba(0,0,0,0.06)', borderRadius: '4px', overflow: 'hidden', marginBottom: '0.5rem' }}>
                                <div style={{ width: `${progressPercent}%`, height: '100%', backgroundColor: isNoticeOver ? '#10b981' : '#3b82f6', transition: 'width 0.3s ease' }} />
                              </div>

                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginTop: '0.75rem' }}>
                                <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--color-text-muted)' }}>
                                  💰 Normal salary calculation continues during notice period based on daily attendance.
                                </p>
                                <button
                                  onClick={() => {
                                    setHrActiveTab('salary');
                                    setHrSalaryEmployee(r.employee_id);
                                    computeSalary(r.employee_id, salaryMonth);
                                  }}
                                  className="btn btn-secondary"
                                  style={{ fontSize: '0.75rem', padding: '0.35rem 0.75rem' }}
                                >
                                  View Notice Salary ➔
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Notice Over 5-Day Auto-Deactivation Warning Banner */}
                          {isNoticeOver && (
                            <div style={{ padding: '0.85rem 1rem', backgroundColor: 'rgba(245,158,11,0.1)', borderRadius: '8px', border: '1px solid rgba(245,158,11,0.3)', marginBottom: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                                <AlertCircle size={18} color="#d97706" />
                                <div>
                                  <p style={{ margin: 0, fontSize: '0.85rem', fontWeight: 700, color: '#92400e' }}>
                                    Notice Period Ended on {r.notice_end_date}
                                  </p>
                                  <p style={{ margin: '2px 0 0', fontSize: '0.75rem', color: '#b45309' }}>
                                    Account will automatically deactivate in <strong>{autoDeactivateDaysLeft} day(s)</strong>, or you can deactivate it now.
                                  </p>
                                </div>
                              </div>
                              <button
                                onClick={() => handleDeactivateResignedEmployee(r.id, r.employee_id)}
                                className="btn btn-danger"
                                style={{ fontSize: '0.78rem', padding: '0.45rem 0.9rem' }}
                              >
                                🔒 Deactivate Account Now
                              </button>
                            </div>
                          )}

                          {/* HR Note */}
                          {r.hr_note && (
                            <div style={{ marginBottom: '0.75rem', fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                              <strong>HR Note:</strong> {r.hr_note}
                            </div>
                          )}

                          {/* Action Forms */}
                          {isPending && (
                            <div style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid var(--border-color)', backgroundColor: 'rgba(200,146,42,0.03)', padding: '1rem', borderRadius: '8px' }}>
                              <h4 style={{ margin: '0 0 0.75rem', fontSize: '0.88rem', fontWeight: 700, color: 'var(--color-orange)' }}>
                                Assign Notice Period & Decision
                              </h4>

                              {/* Quick notice period preset buttons */}
                              <div style={{ marginBottom: '0.75rem' }}>
                                <label className="form-label" style={{ fontSize: '0.75rem' }}>Notice Period Duration (Days)</label>
                                <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem', flexWrap: 'wrap' }}>
                                  {[
                                    { label: '⚡ Immediate (0d)', days: 0 },
                                    { label: '15 Days', days: 15 },
                                    { label: '30 Days', days: 30 },
                                    { label: '45 Days', days: 45 },
                                    { label: '60 Days', days: 60 },
                                    { label: '90 Days', days: 90 }
                                  ].map(item => (
                                    <button
                                      key={item.days}
                                      type="button"
                                      onClick={() => {
                                        setHrResignActions(prev => ({
                                          ...prev,
                                          [r.id]: { ...(prev[r.id] || currentAction), notice_period_days: item.days }
                                        }));
                                      }}
                                      className={currentAction.notice_period_days === item.days ? 'btn btn-primary' : 'btn btn-secondary'}
                                      style={{ fontSize: '0.75rem', padding: '0.3rem 0.65rem' }}
                                    >
                                      {item.label}
                                    </button>
                                  ))}
                                </div>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem' }}>
                                  <div>
                                    <label className="form-label" style={{ fontSize: '0.72rem' }}>Custom Notice Days</label>
                                    <input
                                      type="number"
                                      min="0"
                                      max="180"
                                      className="form-input"
                                      value={currentAction.notice_period_days !== undefined ? currentAction.notice_period_days : 30}
                                      onChange={(e) => {
                                        const val = e.target.value === '' ? 0 : Math.max(0, parseInt(e.target.value) || 0);
                                        setHrResignActions(prev => ({
                                          ...prev,
                                          [r.id]: { ...(prev[r.id] || currentAction), notice_period_days: val }
                                        }));
                                      }}
                                      style={{ fontSize: '0.85rem' }}
                                    />
                                  </div>
                                  <div>
                                    <label className="form-label" style={{ fontSize: '0.72rem' }}>Notice Start Date</label>
                                    <input
                                      type="date"
                                      className="form-input"
                                      value={currentAction.notice_start_date}
                                      onChange={(e) => {
                                        setHrResignActions(prev => ({
                                          ...prev,
                                          [r.id]: { ...(prev[r.id] || currentAction), notice_start_date: e.target.value }
                                        }));
                                      }}
                                      style={{ fontSize: '0.85rem' }}
                                    />
                                  </div>
                                </div>
                              </div>

                              {/* Calculated End Date Preview */}
                              {(() => {
                                const nDays = (currentAction.notice_period_days !== undefined && currentAction.notice_period_days !== null && !isNaN(parseInt(currentAction.notice_period_days))) ? parseInt(currentAction.notice_period_days) : 30;
                                const sDate = new Date(currentAction.notice_start_date || todayStr);
                                const eDate = new Date(sDate);
                                eDate.setDate(eDate.getDate() + nDays);
                                const lastDayStr = istDate(eDate);
                                return (
                                  <div style={{ marginBottom: '0.75rem', padding: '0.5rem 0.75rem', backgroundColor: nDays === 0 ? 'rgba(239,68,68,0.08)' : 'rgba(59,130,246,0.06)', borderRadius: '6px', fontSize: '0.78rem', color: nDays === 0 ? '#b91c1c' : '#1e40af', border: nDays === 0 ? '1px solid rgba(239,68,68,0.2)' : 'none' }}>
                                    📅 <strong>{nDays === 0 ? '⚡ Immediate Exit (0 Days Notice):' : 'Calculated Last Working Day:'}</strong> {lastDayStr} {nDays === 0 ? '(Last Day Today)' : ''} (Account will auto-deactivate 5 days later)
                                  </div>
                                );
                              })()}

                              <div style={{ marginBottom: '0.75rem' }}>
                                <label className="form-label" style={{ fontSize: '0.72rem' }}>HR Note / Instructions (Optional)</label>
                                <input
                                  type="text"
                                  placeholder="e.g. Please handover client credentials to team lead"
                                  className="form-input"
                                  value={currentAction.hr_note || ''}
                                  onChange={(e) => {
                                    setHrResignActions(prev => ({
                                      ...prev,
                                      [r.id]: { ...(prev[r.id] || currentAction), hr_note: e.target.value }
                                    }));
                                  }}
                                  style={{ fontSize: '0.85rem' }}
                                />
                              </div>

                              <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
                                <button
                                  onClick={() => handleRejectResignation(r.id, r.employee_id, currentAction.hr_note)}
                                  className="btn btn-danger"
                                  style={{ fontSize: '0.8rem', padding: '0.45rem 1rem' }}
                                >
                                  ✗ Reject Request
                                </button>
                                <button
                                  onClick={() => handleApproveResignation(r.id, r.employee_id, currentAction.notice_period_days, currentAction.notice_start_date, currentAction.hr_note)}
                                  className="btn btn-primary"
                                  style={{ fontSize: '0.8rem', padding: '0.45rem 1.25rem' }}
                                >
                                  ✓ Approve & Start Notice Period
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Quick Generate Relieving & Experience Letter buttons */}
                          {(isServingNotice || isNoticeOver || r.status === 'approved' || r.status === 'deactivated') && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem', marginTop: '0.75rem', paddingTop: '0.75rem', borderTop: '1px solid var(--border-color)' }}>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
                                {/* Relieving Letter Button */}
                                {relievingLettersMap[r.employee_id]?.data ? (
                                  <>
                                    <button
                                      onClick={() => {
                                        const empObj = employees.find(e => e.id === r.employee_id) || { id: r.employee_id, full_name: r.profiles?.full_name, position: r.profiles?.position, notice_end_date: r.notice_end_date, resignation_date: r.resignation_date || r.created_at };
                                        openHrExitLetterModal(empObj, 'relieving');
                                      }}
                                      className="btn btn-secondary"
                                      style={{ fontSize: '0.75rem', padding: '0.35rem 0.75rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                      title="View or Edit Relieving Letter"
                                    >
                                      <FileText size={13} color="var(--color-success)" /> Relieving Letter (Issued ✓)
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const empObj = employees.find(e => e.id === r.employee_id) || { id: r.employee_id, full_name: r.profiles?.full_name, position: r.profiles?.position, notice_end_date: r.notice_end_date, resignation_date: r.resignation_date || r.created_at };
                                        handleDirectDownloadExitLetter(empObj, 'relieving', relievingLettersMap[r.employee_id].data);
                                      }}
                                      className="btn btn-primary"
                                      style={{ fontSize: '0.75rem', padding: '0.35rem 0.65rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                      title="Download Relieving Letter PDF"
                                    >
                                      <Download size={13} /> Download Relieving
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    onClick={() => {
                                      const empObj = employees.find(e => e.id === r.employee_id) || { id: r.employee_id, full_name: r.profiles?.full_name, position: r.profiles?.position, notice_end_date: r.notice_end_date, resignation_date: r.resignation_date || r.created_at };
                                      openHrExitLetterModal(empObj, 'relieving');
                                    }}
                                    className="btn btn-primary"
                                    style={{ fontSize: '0.75rem', padding: '0.35rem 0.75rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                  >
                                    <FileText size={13} /> + Relieving Letter
                                  </button>
                                )}

                                {/* Experience Letter Button */}
                                {experienceLettersMap[r.employee_id]?.data ? (
                                  <>
                                    <button
                                      onClick={() => {
                                        const empObj = employees.find(e => e.id === r.employee_id) || { id: r.employee_id, full_name: r.profiles?.full_name, position: r.profiles?.position, notice_end_date: r.notice_end_date };
                                        openHrExitLetterModal(empObj, 'experience');
                                      }}
                                      className="btn btn-secondary"
                                      style={{ fontSize: '0.75rem', padding: '0.35rem 0.75rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                      title="View or Edit Experience Letter"
                                    >
                                      <Award size={13} color="var(--color-success)" /> Experience Letter (Issued ✓)
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const empObj = employees.find(e => e.id === r.employee_id) || { id: r.employee_id, full_name: r.profiles?.full_name, position: r.profiles?.position, notice_end_date: r.notice_end_date };
                                        handleDirectDownloadExitLetter(empObj, 'experience', experienceLettersMap[r.employee_id].data);
                                      }}
                                      className="btn btn-primary"
                                      style={{ fontSize: '0.75rem', padding: '0.35rem 0.65rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                      title="Download Experience Letter PDF"
                                    >
                                      <Download size={13} /> Download Experience
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    onClick={() => {
                                      const empObj = employees.find(e => e.id === r.employee_id) || { id: r.employee_id, full_name: r.profiles?.full_name, position: r.profiles?.position, notice_end_date: r.notice_end_date };
                                      openHrExitLetterModal(empObj, 'experience');
                                    }}
                                    className="btn btn-primary"
                                    style={{ fontSize: '0.75rem', padding: '0.35rem 0.75rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                  >
                                    <Award size={13} /> + Experience Letter
                                  </button>
                                )}

                                {/* Email Resignation Acceptance Letter Button */}
                                <button
                                  type="button"
                                  onClick={() => {
                                    const empObj = employees.find(e => e.id === r.employee_id) || { id: r.employee_id, full_name: r.profiles?.full_name, email: r.profiles?.email, position: r.profiles?.position };
                                    handleSendResignationAcceptanceEmailDirect(r, empObj);
                                  }}
                                  disabled={emailSendingMap[`resign_${r.id}`]}
                                  className="btn btn-secondary"
                                  style={{
                                    fontSize: '0.75rem',
                                    padding: '0.35rem 0.75rem',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    color: '#3b82f6',
                                    borderColor: 'rgba(59,130,246,0.35)',
                                    backgroundColor: 'rgba(59,130,246,0.08)'
                                  }}
                                  title={`Email official resignation acceptance & notice period details to ${r.profiles?.email || 'employee'}`}
                                >
                                  {emailSendingMap[`resign_${r.id}`] ? <Loader2 size={13} className="spin" /> : <Mail size={13} />}
                                  <span>{emailSendingMap[`resign_${r.id}`] ? 'Sending...' : 'Email Acceptance Letter'}</span>
                                </button>
                              </div>

                              {(isServingNotice || isNoticeOver) && (
                                <button
                                  onClick={() => handleDeactivateResignedEmployee(r.id, r.employee_id)}
                                  className="btn btn-danger"
                                  style={{ fontSize: '0.75rem', padding: '0.35rem 0.85rem' }}
                                >
                                  🔒 Early Deactivate Account
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    });
                  })()}
                </div>
              </div>
            )}

            {hrActiveTab === 'offer-letters' && (() => {
              const newJoiners = employees.filter(e => isNewJoiner(e));
              const pendingNewJoiners = newJoiners.filter(e => !offerLettersMap[e.id]);
              const issuedCount = Object.keys(offerLettersMap).length;

              const displayedEmployees = employees.filter(emp => {
                if (offerLetterSearch) {
                  const q = offerLetterSearch.toLowerCase();
                  const matchesSearch = (emp.full_name || '').toLowerCase().includes(q) ||
                    (emp.short_code || '').toLowerCase().includes(q) ||
                    resolveEmployeeCode(emp).toLowerCase().includes(q) ||
                    (emp.position || '').toLowerCase().includes(q) ||
                    (emp.email || '').toLowerCase().includes(q);
                  if (!matchesSearch) return false;
                }

                const isNew = isNewJoiner(emp);
                const hasLetter = !!(offerLettersMap[emp.id]?.data);

                if (offerLetterFilter === 'new_joiners') return isNew;
                if (offerLetterFilter === 'pending') return isNew && !hasLetter;
                if (offerLetterFilter === 'issued') return hasLetter;
                return true; // 'all'
              });

              return (
                <div>
                  {/* Letter Category Sub-tabs */}
                  <div style={{ display: 'flex', gap: '0.6rem', marginBottom: '1.5rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => { setHrActiveTab('offer-letters'); loadAllOfferLetters(); }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '0.45rem 0.9rem',
                        borderRadius: '8px',
                        fontSize: '0.85rem',
                        fontWeight: 600,
                        border: 'none',
                        cursor: 'pointer',
                        backgroundColor: 'var(--color-orange, #c8922a)',
                        color: '#0a1628'
                      }}
                    >
                      <FileCheck size={16} /> Offer Letters ({issuedCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => { setHrActiveTab('relieving-letters'); loadAllExitLetters(); }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '0.45rem 0.9rem',
                        borderRadius: '8px',
                        fontSize: '0.85rem',
                        fontWeight: 600,
                        border: 'none',
                        cursor: 'pointer',
                        backgroundColor: 'var(--bg-secondary)',
                        color: 'var(--color-text-secondary)'
                      }}
                    >
                      <FileText size={16} /> Relieving Letters ({Object.keys(relievingLettersMap).length})
                    </button>
                    <button
                      type="button"
                      onClick={() => { setHrActiveTab('experience-letters'); loadAllExitLetters(); }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '0.45rem 0.9rem',
                        borderRadius: '8px',
                        fontSize: '0.85rem',
                        fontWeight: 600,
                        border: 'none',
                        cursor: 'pointer',
                        backgroundColor: 'var(--bg-secondary)',
                        color: 'var(--color-text-secondary)'
                      }}
                    >
                      <Award size={16} /> Experience Letters ({Object.keys(experienceLettersMap).length})
                    </button>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1.25rem', marginBottom: '2rem' }}>
                    <div className="glass-card" style={statCardStyle}>
                      <p style={statLabelStyle}>ELIGIBLE NEW JOINERS</p>
                      <p style={{ ...statValStyle, color: 'var(--color-text-primary)' }}>{newJoiners.length}</p>
                      <p style={statSubStyle}>New onboarding candidates</p>
                    </div>
                    <div className="glass-card" style={statCardStyle}>
                      <p style={statLabelStyle}>OFFER LETTERS ISSUED</p>
                      <p style={{ ...statValStyle, color: 'var(--color-success)' }}>{issuedCount}</p>
                      <p style={statSubStyle}>Generated & stored in database</p>
                    </div>
                    <div className="glass-card" style={statCardStyle}>
                      <p style={statLabelStyle}>PENDING GENERATION</p>
                      <p style={{ ...statValStyle, color: 'var(--color-orange)' }}>{pendingNewJoiners.length}</p>
                      <p style={statSubStyle}>New joiners awaiting letter</p>
                    </div>
                  </div>

                  <div className="glass-card" style={{ padding: '1.5rem', marginBottom: '1.5rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '1rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flex: 1, minWidth: '260px', flexWrap: 'wrap' }}>
                        <div style={{ position: 'relative', width: '100%', maxWidth: '320px' }}>
                          <Search size={16} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-muted)' }} />
                          <input
                            type="text"
                            placeholder="Search employee name, code, or role..."
                            value={offerLetterSearch}
                            onChange={(e) => setOfferLetterSearch(e.target.value)}
                            className="form-input"
                            style={{ paddingLeft: '2.5rem', width: '100%' }}
                          />
                        </div>

                        {/* Filter Tabs */}
                        <div style={{ display: 'flex', backgroundColor: 'var(--bg-tertiary)', padding: '3px', borderRadius: '8px', border: '1px solid var(--border-color)', gap: '4px' }}>
                          {[
                            { id: 'new_joiners', label: `✨ New Joiners (${newJoiners.length})` },
                            { id: 'pending', label: `⏳ Pending (${pendingNewJoiners.length})` },
                            { id: 'issued', label: `✓ Issued (${issuedCount})` },
                            { id: 'all', label: `👥 All (${employees.length})` }
                          ].map(tab => (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setOfferLetterFilter(tab.id)}
                              style={{
                                padding: '5px 12px',
                                fontSize: '0.78rem',
                                fontWeight: offerLetterFilter === tab.id ? 700 : 500,
                                borderRadius: '6px',
                                border: 'none',
                                cursor: 'pointer',
                                backgroundColor: offerLetterFilter === tab.id ? '#c8922a' : 'transparent',
                                color: offerLetterFilter === tab.id ? '#0a1628' : 'var(--color-text-secondary)',
                                transition: 'all 0.15s ease'
                              }}
                            >
                              {tab.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <button
                        onClick={loadAllOfferLetters}
                        className="btn btn-secondary"
                        style={{ fontSize: '0.85rem' }}
                      >
                        ↻ Refresh Records
                      </button>
                    </div>

                    <div className="table-container">
                      <table>
                        <thead>
                          <tr>
                            <th>Candidate / Employee</th>
                            <th>Candidate Code</th>
                            <th>Designation & Dept</th>
                            <th>Type</th>
                            <th>Onboarding Status</th>
                            <th>Offer Letter Status</th>
                            <th>Last Generated</th>
                            <th style={{ textAlign: 'right' }}>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {displayedEmployees.length === 0 ? (
                            <tr>
                              <td colSpan={8} style={{ textAlign: 'center', padding: '2.5rem 1rem', color: 'var(--color-text-muted)' }}>
                                No employees match the selected filter.
                              </td>
                            </tr>
                          ) : (
                            displayedEmployees.map(emp => {
                              const letter = offerLettersMap[emp.id];
                              const hasLetter = !!(letter && letter.data);
                              const isNew = isNewJoiner(emp);
                              return (
                                <tr key={emp.id}>
                                  <td>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                      <div className="avatar-circle" style={{ width: '36px', height: '36px', fontSize: '0.9rem' }}>
                                        {emp.full_name?.charAt(0) || 'E'}
                                      </div>
                                      <div>
                                        <p style={{ margin: 0, fontWeight: 600, fontSize: '0.9rem' }}>{emp.full_name}</p>
                                        <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>{emp.email}</p>
                                      </div>
                                    </div>
                                  </td>
                                  <td>
                                    <span style={{ fontFamily: 'monospace', fontWeight: 700, color: 'var(--color-orange)', backgroundColor: 'rgba(200,146,42,0.1)', padding: '2px 8px', borderRadius: '4px', fontSize: '0.85rem' }}>
                                      {resolveEmployeeCode(emp)}
                                    </span>
                                  </td>
                                  <td>
                                    <p style={{ margin: 0, fontSize: '0.88rem', fontWeight: 500 }}>{emp.position || '—'}</p>
                                  </td>
                                  <td>
                                    {isNew ? (
                                      <span className="badge" style={{ backgroundColor: 'rgba(200,146,42,0.15)', color: '#c8922a', border: '1px solid rgba(200,146,42,0.3)', fontSize: '0.72rem' }}>
                                        ✨ New Joiner
                                      </span>
                                    ) : (
                                      <span className="badge" style={{ backgroundColor: 'rgba(100,116,139,0.12)', color: '#64748b', fontSize: '0.72rem' }}>
                                        Already Joined
                                      </span>
                                    )}
                                  </td>
                                  <td>
                                    <span className={`badge ${emp.status === 'approved' ? 'badge-success' : emp.status === 'digilocker_verified' ? 'badge-info' : 'badge-pending'}`}>
                                      {emp.status === 'approved' ? '✓ Approved' : emp.status === 'digilocker_verified' ? 'DigiLocker Verified' : emp.status || 'Pending'}
                                    </span>
                                  </td>
                                  <td>
                                    {hasLetter ? (
                                      <span className="badge badge-success" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                        <CheckCircle2 size={13} /> Generated
                                      </span>
                                    ) : (
                                      <span className="badge" style={{ backgroundColor: 'rgba(100,116,139,0.15)', color: '#64748b' }}>
                                        Not Generated
                                      </span>
                                    )}
                                  </td>
                                  <td>
                                    <span style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
                                      {letter?.created_at ? new Date(letter.created_at).toLocaleDateString('en-IN') : '—'}
                                    </span>
                                  </td>
                                  <td style={{ textAlign: 'right' }}>
                                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                                      {hasLetter ? (
                                        <>
                                          <button
                                            type="button"
                                            onClick={() => handleSendOfferLetterEmailDirect(emp, letter.data)}
                                            disabled={emailSendingMap[`offer_${emp.id}`]}
                                            className="btn btn-secondary"
                                            style={{
                                              fontSize: '0.75rem',
                                              padding: '0.35rem 0.7rem',
                                              display: 'inline-flex',
                                              alignItems: 'center',
                                              gap: '4px',
                                              color: '#3b82f6',
                                              borderColor: 'rgba(59,130,246,0.35)'
                                            }}
                                            title={`Directly email official offer letter to ${emp.email}`}
                                          >
                                            {emailSendingMap[`offer_${emp.id}`] ? <Loader2 size={13} className="spin" /> : <Mail size={13} />}
                                            <span>{emailSendingMap[`offer_${emp.id}`] ? 'Sending...' : 'Email'}</span>
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => handleDirectDownloadOfferLetter(emp, letter.data)}
                                            className="btn btn-primary"
                                            style={{ fontSize: '0.75rem', padding: '0.35rem 0.75rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                            title="Directly download Offer Letter PDF"
                                          >
                                            <Download size={14} /> Download
                                          </button>
                                          <button
                                            onClick={() => {
                                              setOfferLetterAutoPrint(false);
                                              setSelectedOfferLetterEmployee(emp);
                                              setSelectedOfferLetterData(syncOfferLetterWithEmployee(emp, letter.data));
                                              setIsOfferLetterHrMode(false);
                                              setIsOfferLetterModalOpen(true);
                                            }}
                                            className="btn btn-secondary"
                                            style={{ fontSize: '0.75rem', padding: '0.35rem 0.75rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                            title="View, Print & Download"
                                          >
                                            <Eye size={14} /> View / Print
                                          </button>
                                          <button
                                            onClick={() => openHrOfferLetterModal(emp)}
                                            className="btn btn-secondary"
                                            style={{ fontSize: '0.75rem', padding: '0.35rem 0.75rem' }}
                                            title="Edit details and regenerate"
                                          >
                                            Edit ✎
                                          </button>
                                        </>
                                      ) : (
                                        <button
                                          onClick={() => openHrOfferLetterModal(emp)}
                                          className="btn btn-primary"
                                          style={{ fontSize: '0.75rem', padding: '0.35rem 0.85rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                        >
                                          <Plus size={14} /> Generate
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              );
            })()}

            {hrActiveTab === 'relieving-letters' && (() => {
              const resignedEmpIds = new Set([
                ...employees.filter(e => e.status === 'resigned').map(e => e.id),
                ...hrResignations.map(r => r.employee_id)
              ]);
              const resignedEmployees = employees.filter(e => resignedEmpIds.has(e.id));
              const issuedCount = Object.keys(relievingLettersMap).length;
              const pendingCount = resignedEmployees.filter(e => !relievingLettersMap[e.id]?.data).length;

              const displayedEmployees = employees.filter(emp => {
                if (relievingLetterSearch) {
                  const q = relievingLetterSearch.toLowerCase();
                  const matchesSearch = (emp.full_name || '').toLowerCase().includes(q) ||
                    (emp.short_code || '').toLowerCase().includes(q) ||
                    resolveEmployeeCode(emp).toLowerCase().includes(q) ||
                    (emp.position || '').toLowerCase().includes(q) ||
                    (emp.email || '').toLowerCase().includes(q);
                  if (!matchesSearch) return false;
                }

                const isResigned = resignedEmpIds.has(emp.id);
                const hasLetter = !!(relievingLettersMap[emp.id]?.data);

                if (relievingLetterFilter === 'resigned') return isResigned;
                if (relievingLetterFilter === 'pending') return isResigned && !hasLetter;
                if (relievingLetterFilter === 'issued') return hasLetter;
                return true; // 'all'
              });

              return (
                <div>
                  {/* Letter Category Sub-tabs */}
                  <div style={{ display: 'flex', gap: '0.6rem', marginBottom: '1.5rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => { setHrActiveTab('offer-letters'); loadAllOfferLetters(); }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '0.45rem 0.9rem',
                        borderRadius: '8px',
                        fontSize: '0.85rem',
                        fontWeight: 600,
                        border: 'none',
                        cursor: 'pointer',
                        backgroundColor: 'var(--bg-secondary)',
                        color: 'var(--color-text-secondary)'
                      }}
                    >
                      <FileCheck size={16} /> Offer Letters ({Object.keys(offerLettersMap).length})
                    </button>
                    <button
                      type="button"
                      onClick={() => { setHrActiveTab('relieving-letters'); loadAllExitLetters(); }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '0.45rem 0.9rem',
                        borderRadius: '8px',
                        fontSize: '0.85rem',
                        fontWeight: 600,
                        border: 'none',
                        cursor: 'pointer',
                        backgroundColor: 'var(--color-orange, #c8922a)',
                        color: '#0a1628'
                      }}
                    >
                      <FileText size={16} /> Relieving Letters ({issuedCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => { setHrActiveTab('experience-letters'); loadAllExitLetters(); }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '0.45rem 0.9rem',
                        borderRadius: '8px',
                        fontSize: '0.85rem',
                        fontWeight: 600,
                        border: 'none',
                        cursor: 'pointer',
                        backgroundColor: 'var(--bg-secondary)',
                        color: 'var(--color-text-secondary)'
                      }}
                    >
                      <Award size={16} /> Experience Letters ({Object.keys(experienceLettersMap).length})
                    </button>
                  </div>

                  {/* Summary Metric Cards */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1.25rem', marginBottom: '2rem' }}>
                    <div className="glass-card" style={statCardStyle}>
                      <p style={statLabelStyle}>RESIGNED / OFFBOARDING</p>
                      <p style={{ ...statValStyle, color: 'var(--color-text-primary)' }}>{resignedEmployees.length}</p>
                      <p style={statSubStyle}>Employees with resignation records</p>
                    </div>
                    <div className="glass-card" style={statCardStyle}>
                      <p style={statLabelStyle}>RELIEVING LETTERS ISSUED</p>
                      <p style={{ ...statValStyle, color: 'var(--color-success)' }}>{issuedCount}</p>
                      <p style={statSubStyle}>Official letters stored in database</p>
                    </div>
                    <div className="glass-card" style={statCardStyle}>
                      <p style={statLabelStyle}>PENDING ISSUANCE</p>
                      <p style={{ ...statValStyle, color: 'var(--color-orange)' }}>{pendingCount}</p>
                      <p style={statSubStyle}>Resigned staff awaiting relieving letter</p>
                    </div>
                  </div>

                  <div className="glass-card" style={{ padding: '1.5rem', marginBottom: '1.5rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '1rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flex: 1, minWidth: '260px', flexWrap: 'wrap' }}>
                        <div style={{ position: 'relative', width: '100%', maxWidth: '320px' }}>
                          <Search size={16} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-muted)' }} />
                          <input
                            type="text"
                            placeholder="Search employee name, code, or role..."
                            value={relievingLetterSearch}
                            onChange={(e) => setRelievingLetterSearch(e.target.value)}
                            className="form-input"
                            style={{ paddingLeft: '2.5rem', width: '100%' }}
                          />
                        </div>

                        {/* Filter Tabs */}
                        <div style={{ display: 'flex', backgroundColor: 'var(--bg-tertiary)', padding: '3px', borderRadius: '8px', border: '1px solid var(--border-color)', gap: '4px' }}>
                          {[
                            { id: 'resigned', label: `📋 Resigned (${resignedEmployees.length})` },
                            { id: 'pending', label: `⏳ Pending (${pendingCount})` },
                            { id: 'issued', label: `✓ Issued (${issuedCount})` },
                            { id: 'all', label: `👥 All (${employees.length})` }
                          ].map(tab => (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setRelievingLetterFilter(tab.id)}
                              style={{
                                padding: '5px 12px',
                                fontSize: '0.78rem',
                                fontWeight: relievingLetterFilter === tab.id ? 700 : 500,
                                borderRadius: '6px',
                                border: 'none',
                                cursor: 'pointer',
                                backgroundColor: relievingLetterFilter === tab.id ? '#c8922a' : 'transparent',
                                color: relievingLetterFilter === tab.id ? '#0a1628' : 'var(--color-text-secondary)',
                                transition: 'all 0.15s ease'
                              }}
                            >
                              {tab.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <button
                        onClick={loadAllExitLetters}
                        className="btn btn-secondary"
                        style={{ fontSize: '0.85rem' }}
                      >
                        ↻ Refresh Records
                      </button>
                    </div>

                    <div className="table-container">
                      <table>
                        <thead>
                          <tr>
                            <th>Candidate / Employee</th>
                            <th>Employee Code</th>
                            <th>Designation & Dept</th>
                            <th>Status</th>
                            <th>Relieving Letter Status</th>
                            <th>Last Generated</th>
                            <th style={{ textAlign: 'right' }}>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {displayedEmployees.length === 0 ? (
                            <tr>
                              <td colSpan={7} style={{ textAlign: 'center', padding: '2.5rem 1rem', color: 'var(--color-text-muted)' }}>
                                No employees match the selected filter.
                              </td>
                            </tr>
                          ) : (
                            displayedEmployees.map(emp => {
                              const letter = relievingLettersMap[emp.id];
                              const hasLetter = !!(letter && letter.data);
                              const isResigned = resignedEmpIds.has(emp.id);
                              return (
                                <tr key={emp.id}>
                                  <td>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                      <div className="avatar-circle" style={{ width: '36px', height: '36px', fontSize: '0.9rem' }}>
                                        {emp.full_name?.charAt(0) || 'E'}
                                      </div>
                                      <div>
                                        <p style={{ margin: 0, fontWeight: 600, fontSize: '0.9rem' }}>{emp.full_name}</p>
                                        <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>{emp.email}</p>
                                      </div>
                                    </div>
                                  </td>
                                  <td>
                                    <span style={{ fontFamily: 'monospace', fontWeight: 700, color: 'var(--color-orange)', backgroundColor: 'rgba(200,146,42,0.1)', padding: '2px 8px', borderRadius: '4px', fontSize: '0.85rem' }}>
                                      {resolveEmployeeCode(emp)}
                                    </span>
                                  </td>
                                  <td>
                                    <p style={{ margin: 0, fontSize: '0.88rem', fontWeight: 500 }}>{emp.position || '—'}</p>
                                    <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>{emp.department || 'Operations'}</p>
                                  </td>
                                  <td>
                                    {isResigned ? (
                                      <span className="badge" style={{ backgroundColor: 'rgba(239,68,68,0.15)', color: '#ef4444', border: '1px solid rgba(239,68,68,0.3)', fontSize: '0.72rem' }}>
                                        Resigned / Relieved
                                      </span>
                                    ) : (
                                      <span className="badge badge-success" style={{ fontSize: '0.72rem' }}>
                                        Active
                                      </span>
                                    )}
                                  </td>
                                  <td>
                                    {hasLetter ? (
                                      <span className="badge badge-success" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                        <CheckCircle2 size={13} /> Issued
                                      </span>
                                    ) : (
                                      <span className="badge" style={{ backgroundColor: 'rgba(100,116,139,0.15)', color: '#64748b' }}>
                                        Not Generated
                                      </span>
                                    )}
                                  </td>
                                  <td>
                                    <span style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
                                      {letter?.created_at ? new Date(letter.created_at).toLocaleDateString('en-IN') : '—'}
                                    </span>
                                  </td>
                                  <td style={{ textAlign: 'right' }}>
                                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                                      {hasLetter ? (
                                        <>
                                          <button
                                            type="button"
                                            onClick={() => handleSendRelievingLetterEmailDirect(emp, letter.data)}
                                            disabled={emailSendingMap[`relieving_${emp.id}`]}
                                            className="btn btn-secondary"
                                            style={{
                                              fontSize: '0.75rem',
                                              padding: '0.35rem 0.7rem',
                                              display: 'inline-flex',
                                              alignItems: 'center',
                                              gap: '4px',
                                              color: '#3b82f6',
                                              borderColor: 'rgba(59,130,246,0.35)'
                                            }}
                                            title={`Directly email official relieving letter to ${emp.email}`}
                                          >
                                            {emailSendingMap[`relieving_${emp.id}`] ? <Loader2 size={13} className="spin" /> : <Mail size={13} />}
                                            <span>{emailSendingMap[`relieving_${emp.id}`] ? 'Sending...' : 'Email'}</span>
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => handleDirectDownloadExitLetter(emp, 'relieving', letter.data)}
                                            className="btn btn-primary"
                                            style={{ fontSize: '0.75rem', padding: '0.35rem 0.75rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                            title="Directly download Relieving Letter PDF"
                                          >
                                            <Download size={14} /> Download
                                          </button>
                                          <button
                                            onClick={() => {
                                              setExitLetterAutoPrint(false);
                                              setSelectedExitLetterEmployee(emp);
                                              setSelectedExitLetterData(letter.data);
                                              setExitLetterType('relieving');
                                              setIsExitLetterHrMode(false);
                                              setIsExitLetterModalOpen(true);
                                            }}
                                            className="btn btn-secondary"
                                            style={{ fontSize: '0.75rem', padding: '0.35rem 0.75rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                            title="View, Print & Download"
                                          >
                                            <Eye size={14} /> View / Print
                                          </button>
                                          <button
                                            onClick={() => openHrExitLetterModal(emp, 'relieving')}
                                            className="btn btn-secondary"
                                            style={{ fontSize: '0.75rem', padding: '0.35rem 0.75rem' }}
                                            title="Edit details and regenerate"
                                          >
                                            Edit ✎
                                          </button>
                                        </>
                                      ) : (
                                        <button
                                          onClick={() => openHrExitLetterModal(emp, 'relieving')}
                                          className="btn btn-primary"
                                          style={{ fontSize: '0.75rem', padding: '0.35rem 0.85rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                        >
                                          <Plus size={14} /> Generate
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              );
            })()}

            {hrActiveTab === 'experience-letters' && (() => {
              const resignedEmpIds = new Set([
                ...employees.filter(e => e.status === 'resigned').map(e => e.id),
                ...hrResignations.map(r => r.employee_id)
              ]);
              const resignedEmployees = employees.filter(e => resignedEmpIds.has(e.id));
              const issuedCount = Object.keys(experienceLettersMap).length;
              const pendingCount = resignedEmployees.filter(e => !experienceLettersMap[e.id]?.data).length;

              const displayedEmployees = employees.filter(emp => {
                if (experienceLetterSearch) {
                  const q = experienceLetterSearch.toLowerCase();
                  const matchesSearch = (emp.full_name || '').toLowerCase().includes(q) ||
                    (emp.short_code || '').toLowerCase().includes(q) ||
                    resolveEmployeeCode(emp).toLowerCase().includes(q) ||
                    (emp.position || '').toLowerCase().includes(q) ||
                    (emp.email || '').toLowerCase().includes(q);
                  if (!matchesSearch) return false;
                }

                const isResigned = resignedEmpIds.has(emp.id);
                const hasLetter = !!(experienceLettersMap[emp.id]?.data);

                if (experienceLetterFilter === 'resigned') return isResigned;
                if (experienceLetterFilter === 'pending') return isResigned && !hasLetter;
                if (experienceLetterFilter === 'issued') return hasLetter;
                return true; // 'all'
              });

              return (
                <div>
                  {/* Letter Category Sub-tabs */}
                  <div style={{ display: 'flex', gap: '0.6rem', marginBottom: '1.5rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => { setHrActiveTab('offer-letters'); loadAllOfferLetters(); }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '0.45rem 0.9rem',
                        borderRadius: '8px',
                        fontSize: '0.85rem',
                        fontWeight: 600,
                        border: 'none',
                        cursor: 'pointer',
                        backgroundColor: 'var(--bg-secondary)',
                        color: 'var(--color-text-secondary)'
                      }}
                    >
                      <FileCheck size={16} /> Offer Letters ({Object.keys(offerLettersMap).length})
                    </button>
                    <button
                      type="button"
                      onClick={() => { setHrActiveTab('relieving-letters'); loadAllExitLetters(); }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '0.45rem 0.9rem',
                        borderRadius: '8px',
                        fontSize: '0.85rem',
                        fontWeight: 600,
                        border: 'none',
                        cursor: 'pointer',
                        backgroundColor: 'var(--bg-secondary)',
                        color: 'var(--color-text-secondary)'
                      }}
                    >
                      <FileText size={16} /> Relieving Letters ({Object.keys(relievingLettersMap).length})
                    </button>
                    <button
                      type="button"
                      onClick={() => { setHrActiveTab('experience-letters'); loadAllExitLetters(); }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '0.45rem 0.9rem',
                        borderRadius: '8px',
                        fontSize: '0.85rem',
                        fontWeight: 600,
                        border: 'none',
                        cursor: 'pointer',
                        backgroundColor: 'var(--color-orange, #c8922a)',
                        color: '#0a1628'
                      }}
                    >
                      <Award size={16} /> Experience Letters ({issuedCount})
                    </button>
                  </div>

                  {/* Summary Metric Cards */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1.25rem', marginBottom: '2rem' }}>
                    <div className="glass-card" style={statCardStyle}>
                      <p style={statLabelStyle}>TOTAL EMPLOYEES</p>
                      <p style={{ ...statValStyle, color: 'var(--color-text-primary)' }}>{employees.length}</p>
                      <p style={statSubStyle}>Active and offboarded staff</p>
                    </div>
                    <div className="glass-card" style={statCardStyle}>
                      <p style={statLabelStyle}>EXPERIENCE LETTERS ISSUED</p>
                      <p style={{ ...statValStyle, color: 'var(--color-success)' }}>{issuedCount}</p>
                      <p style={statSubStyle}>Official certificates stored in database</p>
                    </div>
                    <div className="glass-card" style={statCardStyle}>
                      <p style={statLabelStyle}>RESIGNED AWAITING CERTIFICATE</p>
                      <p style={{ ...statValStyle, color: 'var(--color-orange)' }}>{pendingCount}</p>
                      <p style={statSubStyle}>Pending experience letter generation</p>
                    </div>
                  </div>

                  <div className="glass-card" style={{ padding: '1.5rem', marginBottom: '1.5rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '1rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flex: 1, minWidth: '260px', flexWrap: 'wrap' }}>
                        <div style={{ position: 'relative', width: '100%', maxWidth: '320px' }}>
                          <Search size={16} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-muted)' }} />
                          <input
                            type="text"
                            placeholder="Search employee name, code, or role..."
                            value={experienceLetterSearch}
                            onChange={(e) => setExperienceLetterSearch(e.target.value)}
                            className="form-input"
                            style={{ paddingLeft: '2.5rem', width: '100%' }}
                          />
                        </div>

                        {/* Filter Tabs */}
                        <div style={{ display: 'flex', backgroundColor: 'var(--bg-tertiary)', padding: '3px', borderRadius: '8px', border: '1px solid var(--border-color)', gap: '4px' }}>
                          {[
                            { id: 'resigned', label: `📋 Resigned (${resignedEmployees.length})` },
                            { id: 'pending', label: `⏳ Pending (${pendingCount})` },
                            { id: 'issued', label: `✓ Issued (${issuedCount})` },
                            { id: 'all', label: `👥 All (${employees.length})` }
                          ].map(tab => (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setExperienceLetterFilter(tab.id)}
                              style={{
                                padding: '5px 12px',
                                fontSize: '0.78rem',
                                fontWeight: experienceLetterFilter === tab.id ? 700 : 500,
                                borderRadius: '6px',
                                border: 'none',
                                cursor: 'pointer',
                                backgroundColor: experienceLetterFilter === tab.id ? '#c8922a' : 'transparent',
                                color: experienceLetterFilter === tab.id ? '#0a1628' : 'var(--color-text-secondary)',
                                transition: 'all 0.15s ease'
                              }}
                            >
                              {tab.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <button
                        onClick={loadAllExitLetters}
                        className="btn btn-secondary"
                        style={{ fontSize: '0.85rem' }}
                      >
                        ↻ Refresh Records
                      </button>
                    </div>

                    <div className="table-container">
                      <table>
                        <thead>
                          <tr>
                            <th>Candidate / Employee</th>
                            <th>Employee Code</th>
                            <th>Designation & Dept</th>
                            <th>Status</th>
                            <th>Experience Letter Status</th>
                            <th>Last Generated</th>
                            <th style={{ textAlign: 'right' }}>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {displayedEmployees.length === 0 ? (
                            <tr>
                              <td colSpan={7} style={{ textAlign: 'center', padding: '2.5rem 1rem', color: 'var(--color-text-muted)' }}>
                                No employees match the selected filter.
                              </td>
                            </tr>
                          ) : (
                            displayedEmployees.map(emp => {
                              const letter = experienceLettersMap[emp.id];
                              const hasLetter = !!(letter && letter.data);
                              const isResigned = resignedEmpIds.has(emp.id);
                              return (
                                <tr key={emp.id}>
                                  <td>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                      <div className="avatar-circle" style={{ width: '36px', height: '36px', fontSize: '0.9rem' }}>
                                        {emp.full_name?.charAt(0) || 'E'}
                                      </div>
                                      <div>
                                        <p style={{ margin: 0, fontWeight: 600, fontSize: '0.9rem' }}>{emp.full_name}</p>
                                        <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>{emp.email}</p>
                                      </div>
                                    </div>
                                  </td>
                                  <td>
                                    <span style={{ fontFamily: 'monospace', fontWeight: 700, color: 'var(--color-orange)', backgroundColor: 'rgba(200,146,42,0.1)', padding: '2px 8px', borderRadius: '4px', fontSize: '0.85rem' }}>
                                      {resolveEmployeeCode(emp)}
                                    </span>
                                  </td>
                                  <td>
                                    <p style={{ margin: 0, fontSize: '0.88rem', fontWeight: 500 }}>{emp.position || '—'}</p>
                                    <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>{emp.department || 'Operations'}</p>
                                  </td>
                                  <td>
                                    {isResigned ? (
                                      <span className="badge" style={{ backgroundColor: 'rgba(239,68,68,0.15)', color: '#ef4444', border: '1px solid rgba(239,68,68,0.3)', fontSize: '0.72rem' }}>
                                        Resigned / Relieved
                                      </span>
                                    ) : (
                                      <span className="badge badge-success" style={{ fontSize: '0.72rem' }}>
                                        Active
                                      </span>
                                    )}
                                  </td>
                                  <td>
                                    {hasLetter ? (
                                      <span className="badge badge-success" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                        <CheckCircle2 size={13} /> Issued
                                      </span>
                                    ) : (
                                      <span className="badge" style={{ backgroundColor: 'rgba(100,116,139,0.15)', color: '#64748b' }}>
                                        Not Generated
                                      </span>
                                    )}
                                  </td>
                                  <td>
                                    <span style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
                                      {letter?.created_at ? new Date(letter.created_at).toLocaleDateString('en-IN') : '—'}
                                    </span>
                                  </td>
                                  <td style={{ textAlign: 'right' }}>
                                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                                      {hasLetter ? (
                                        <>
                                          <button
                                            type="button"
                                            onClick={() => handleSendExperienceLetterEmailDirect(emp, letter.data)}
                                            disabled={emailSendingMap[`exp_${emp.id}`]}
                                            className="btn btn-secondary"
                                            style={{
                                              fontSize: '0.75rem',
                                              padding: '0.35rem 0.7rem',
                                              display: 'inline-flex',
                                              alignItems: 'center',
                                              gap: '4px',
                                              color: '#3b82f6',
                                              borderColor: 'rgba(59,130,246,0.35)'
                                            }}
                                            title={`Directly email official experience letter to ${emp.email}`}
                                          >
                                            {emailSendingMap[`exp_${emp.id}`] ? <Loader2 size={13} className="spin" /> : <Mail size={13} />}
                                            <span>{emailSendingMap[`exp_${emp.id}`] ? 'Sending...' : 'Email'}</span>
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => handleDirectDownloadExitLetter(emp, 'experience', letter.data)}
                                            className="btn btn-primary"
                                            style={{ fontSize: '0.75rem', padding: '0.35rem 0.75rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                            title="Directly download Experience Letter PDF"
                                          >
                                            <Download size={14} /> Download
                                          </button>
                                          <button
                                            onClick={() => {
                                              setExitLetterAutoPrint(false);
                                              setSelectedExitLetterEmployee(emp);
                                              setSelectedExitLetterData(letter.data);
                                              setExitLetterType('experience');
                                              setIsExitLetterHrMode(false);
                                              setIsExitLetterModalOpen(true);
                                            }}
                                            className="btn btn-secondary"
                                            style={{ fontSize: '0.75rem', padding: '0.35rem 0.75rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                            title="View, Print & Download"
                                          >
                                            <Eye size={14} /> View / Print
                                          </button>
                                          <button
                                            onClick={() => openHrExitLetterModal(emp, 'experience')}
                                            className="btn btn-secondary"
                                            style={{ fontSize: '0.75rem', padding: '0.35rem 0.75rem' }}
                                            title="Edit details and regenerate"
                                          >
                                            Edit ✎
                                          </button>
                                        </>
                                      ) : (
                                        <button
                                          onClick={() => openHrExitLetterModal(emp, 'experience')}
                                          className="btn btn-primary"
                                          style={{ fontSize: '0.75rem', padding: '0.35rem 0.85rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                        >
                                          <Plus size={14} /> Generate
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              );
            })()}

            {hrActiveTab === 'holidays' && (
              <div>
                <div className="glass-card" style={{ marginBottom: '1.5rem' }}>
                  <h3 style={{ fontSize: '1rem', marginBottom: '1rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem' }}>
                    📅 Add Company Holiday / Festival (Single Date or Date Range)
                  </h3>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '1rem', alignItems: 'flex-end' }}>
                    <div className="form-group" style={{ margin: 0 }}>
                      <label className="form-label">From Date</label>
                      <input
                        type="date"
                        className="form-input"
                        value={newHoliday.from_date}
                        onChange={(e) => {
                          const val = e.target.value;
                          setNewHoliday(prev => ({
                            ...prev,
                            from_date: val,
                            to_date: !prev.to_date || prev.to_date < val ? val : prev.to_date
                          }));
                        }}
                      />
                    </div>
                    <div className="form-group" style={{ margin: 0 }}>
                      <label className="form-label">To Date</label>
                      <input
                        type="date"
                        className="form-input"
                        min={newHoliday.from_date}
                        value={newHoliday.to_date}
                        onChange={(e) => setNewHoliday({ ...newHoliday, to_date: e.target.value })}
                      />
                    </div>
                    <div className="form-group" style={{ margin: 0, gridColumn: 'span 2' }}>
                      <label className="form-label">Holiday Name</label>
                      <input
                        type="text"
                        className="form-input"
                        placeholder="e.g. Diwali Break / Maharashtra Day"
                        value={newHoliday.name}
                        onChange={(e) => setNewHoliday({ ...newHoliday, name: e.target.value })}
                      />
                    </div>
                    <div className="form-group" style={{ margin: 0 }}>
                      <label className="form-label">Paid Holiday</label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', height: '38px', fontSize: '0.85rem' }}>
                        <input
                          type="checkbox"
                          checked={newHoliday.is_paid}
                          onChange={(e) => setNewHoliday({ ...newHoliday, is_paid: e.target.checked })}
                        />
                        <span>Paid (Mark Attendance)</span>
                      </label>
                    </div>
                    <div className="form-group" style={{ margin: 0 }}>
                      <label className="form-label">Recurring</label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', height: '38px', fontSize: '0.85rem' }}>
                        <input
                          type="checkbox"
                          checked={Boolean(newHoliday.recurring)}
                          onChange={(e) => setNewHoliday({ ...newHoliday, recurring: e.target.checked })}
                        />
                        <span>Yearly</span>
                      </label>
                    </div>
                    <button
                      onClick={handleAddHoliday}
                      disabled={holidaySyncing}
                      className="btn btn-primary"
                      style={{ height: '38px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem' }}
                    >
                      <Plus size={16} /> {holidaySyncing ? 'Saving...' : 'Add Holiday'}
                    </button>
                  </div>
                  <p style={{ margin: '0.85rem 0 0', fontSize: '0.78rem', color: 'var(--color-text-muted)' }}>
                    When <strong>Paid</strong> is checked, attendance is automatically marked as <strong>Holiday</strong> across the selected date range for all active employees (existing Present/Worked records are preserved).
                  </p>
                </div>

                <div className="glass-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <h3 style={{ fontSize: '1rem', margin: 0 }}>Official Company Holidays ({holidays.length})</h3>
                    <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                      <button
                        type="button"
                        onClick={handleSyncAllPaidHolidaysToAttendance}
                        disabled={holidaySyncing}
                        className="btn btn-primary"
                        style={{ fontSize: '0.75rem', padding: '0.35rem 0.75rem' }}
                      >
                        🔄 {holidaySyncing ? 'Syncing...' : 'Sync Paid Holidays to Attendance'}
                      </button>
                      <button onClick={loadHolidays} className="btn btn-secondary" style={{ fontSize: '0.75rem', padding: '0.35rem 0.7rem' }}>
                        Refresh
                      </button>
                    </div>
                  </div>
                  <table className="custom-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Holiday Name</th>
                        <th>Type</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {holidays.map((h, idx) => (
                        <tr key={h.id || idx}>
                          <td style={{ fontWeight: 600 }}>{h.date ? new Date(h.date + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '-'}</td>
                          <td>{h.name}</td>
                          <td>
                            {h.is_paid !== false ? (
                              <span className="badge badge-success">Paid</span>
                            ) : (
                              <span className="badge badge-pending">Unpaid</span>
                            )}
                          </td>
                          <td>
                            <button
                              onClick={() => handleDeleteHoliday(h.id, h.date)}
                              className="btn btn-danger"
                              style={{ padding: '0.3rem 0.6rem', fontSize: '0.75rem' }}
                            >
                              Delete
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {hrActiveTab === 'notes' && (() => {
              const filteredNotes = hrNotes.filter(note => {
                const searchLower = hrNotesSearch.toLowerCase().trim();
                const matchedEmp = employees.find(e => e.id === note.employee_id);
                const empName = matchedEmp ? matchedEmp.full_name.toLowerCase() : '';

                const matchesSearch = !searchLower || (
                  note.title.toLowerCase().includes(searchLower) ||
                  note.content.toLowerCase().includes(searchLower) ||
                  note.category.toLowerCase().includes(searchLower) ||
                  empName.includes(searchLower) ||
                  (Array.isArray(note.tags) && note.tags.some(t => t.toLowerCase().includes(searchLower)))
                );

                const matchesCategory = hrNotesCategoryFilter === 'all' || note.category === hrNotesCategoryFilter;
                const matchesPriority = hrNotesPriorityFilter === 'all' || note.priority === hrNotesPriorityFilter;

                return matchesSearch && matchesCategory && matchesPriority;
              });

              const sortedNotes = [...filteredNotes].sort((a, b) => {
                if (a.is_pinned && !b.is_pinned) return -1;
                if (!a.is_pinned && b.is_pinned) return 1;
                return new Date(b.created_at) - new Date(a.created_at);
              });

              const totalNotes = hrNotes.length;
              const pinnedCount = hrNotes.filter(n => n.is_pinned).length;
              const highPriorityCount = hrNotes.filter(n => n.priority === 'high' || n.priority === 'urgent').length;

              const categoriesList = ['General', 'Performance', 'Disciplinary', 'Interview', 'Policy', 'Onboarding', 'Offboarding', 'Salary/Bonus', 'Other'];

              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                  {/* Stats Overview Header */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
                    <div className="glass-card" style={{ padding: '1rem 1.25rem', display: 'flex', alignItems: 'center', gap: '1rem' }}>
                      <div style={{ width: '42px', height: '42px', borderRadius: '10px', backgroundColor: 'rgba(59, 130, 246, 0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#3b82f6' }}>
                        <StickyNote size={22} />
                      </div>
                      <div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)', textTransform: 'uppercase', fontWeight: 600 }}>Total Notes</div>
                        <div style={{ fontSize: '1.4rem', fontWeight: 700 }}>{totalNotes}</div>
                      </div>
                    </div>
                    <div className="glass-card" style={{ padding: '1rem 1.25rem', display: 'flex', alignItems: 'center', gap: '1rem' }}>
                      <div style={{ width: '42px', height: '42px', borderRadius: '10px', backgroundColor: 'rgba(234, 179, 8, 0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#eab308' }}>
                        <Pin size={22} />
                      </div>
                      <div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)', textTransform: 'uppercase', fontWeight: 600 }}>Pinned Memos</div>
                        <div style={{ fontSize: '1.4rem', fontWeight: 700 }}>{pinnedCount}</div>
                      </div>
                    </div>
                    <div className="glass-card" style={{ padding: '1rem 1.25rem', display: 'flex', alignItems: 'center', gap: '1rem' }}>
                      <div style={{ width: '42px', height: '42px', borderRadius: '10px', backgroundColor: 'rgba(239, 68, 68, 0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#ef4444' }}>
                        <ShieldAlert size={22} />
                      </div>
                      <div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)', textTransform: 'uppercase', fontWeight: 600 }}>High / Urgent</div>
                        <div style={{ fontSize: '1.4rem', fontWeight: 700 }}>{highPriorityCount}</div>
                      </div>
                    </div>
                  </div>

                  {/* Search and Filters Toolbar */}
                  <div className="glass-card" style={{ padding: '1rem 1.25rem', display: 'flex', flexWrap: 'wrap', gap: '1rem', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', gap: '0.75rem', flex: 1, minWidth: '280px' }}>
                      <div style={{ position: 'relative', flex: 1 }}>
                        <Search size={16} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-secondary)' }} />
                        <input
                          type="text"
                          placeholder="Search notes by title, content, employee, or #tag..."
                          value={hrNotesSearch}
                          onChange={(e) => setHrNotesSearch(e.target.value)}
                          className="form-input"
                          style={{ paddingLeft: '36px', fontSize: '0.85rem' }}
                        />
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
                      <select
                        value={hrNotesCategoryFilter}
                        onChange={(e) => setHrNotesCategoryFilter(e.target.value)}
                        className="form-input"
                        style={{ fontSize: '0.85rem', width: 'auto' }}
                      >
                        <option value="all">All Categories</option>
                        {categoriesList.map(cat => (
                          <option key={cat} value={cat}>{cat}</option>
                        ))}
                      </select>

                      <select
                        value={hrNotesPriorityFilter}
                        onChange={(e) => setHrNotesPriorityFilter(e.target.value)}
                        className="form-input"
                        style={{ fontSize: '0.85rem', width: 'auto' }}
                      >
                        <option value="all">All Priorities</option>
                        <option value="urgent">Urgent</option>
                        <option value="high">High</option>
                        <option value="normal">Normal</option>
                        <option value="low">Low</option>
                      </select>
                    </div>
                  </div>

                  {/* Notes Grid Display */}
                  {hrNotesLoading ? (
                    <div className="glass-card" style={{ padding: '3rem', textAlign: 'center', color: 'var(--color-text-secondary)' }}>
                      Loading confidential HR notes...
                    </div>
                  ) : sortedNotes.length === 0 ? (
                    <div className="glass-card" style={{ padding: '3rem 2rem', textAlign: 'center' }}>
                      <StickyNote size={48} style={{ color: 'var(--color-text-secondary)', opacity: 0.5, marginBottom: '1rem' }} />
                      <h3 style={{ fontSize: '1.1rem', marginBottom: '0.5rem' }}>No HR Notes Found</h3>
                      <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.85rem', maxWidth: '400px', margin: '0 auto 1.5rem' }}>
                        {hrNotesSearch || hrNotesCategoryFilter !== 'all' || hrNotesPriorityFilter !== 'all'
                          ? 'No notes match your current filter or search criteria.'
                          : 'Create your first confidential HR note or internal memo.'}
                      </p>
                      <button
                        onClick={() => {
                          setEditingNote(null);
                          setNoteForm({ title: '', content: '', category: 'General', employee_id: '', priority: 'normal', is_pinned: false, tags: '' });
                          setShowAddNoteModal(true);
                        }}
                        className="btn btn-primary"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                      >
                        <Plus size={16} /> Create HR Note
                      </button>
                    </div>
                  ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '1.25rem' }}>
                      {sortedNotes.map(note => {
                        const linkedEmp = employees.find(e => e.id === note.employee_id);

                        const priorityColor = note.priority === 'urgent' ? '#ef4444'
                          : note.priority === 'high' ? '#f97316'
                          : note.priority === 'low' ? '#6b7280'
                          : '#3b82f6';

                        return (
                          <div
                            key={note.id}
                            className="glass-card"
                            style={{
                              position: 'relative',
                              display: 'flex',
                              flexDirection: 'column',
                              justify: 'space-between',
                              padding: '1.25rem',
                              border: note.is_pinned ? '1px solid rgba(234, 179, 8, 0.5)' : '1px solid var(--border-color)',
                              backgroundColor: note.is_pinned ? 'rgba(234, 179, 8, 0.03)' : undefined,
                              transition: 'all 0.2s ease'
                            }}
                          >
                            <div>
                              {/* Header Pill Badges & Pin Button */}
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem' }}>
                                <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap' }}>
                                  <span style={{
                                    fontSize: '0.7rem',
                                    fontWeight: 600,
                                    padding: '0.2rem 0.55rem',
                                    borderRadius: '12px',
                                    backgroundColor: 'rgba(200, 146, 42, 0.15)',
                                    color: 'var(--color-primary)',
                                    border: '1px solid rgba(200, 146, 42, 0.3)'
                                  }}>
                                    {note.category}
                                  </span>

                                  <span style={{
                                    fontSize: '0.65rem',
                                    fontWeight: 700,
                                    textTransform: 'uppercase',
                                    padding: '0.15rem 0.45rem',
                                    borderRadius: '10px',
                                    backgroundColor: `${priorityColor}20`,
                                    color: priorityColor,
                                    border: `1px solid ${priorityColor}40`
                                  }}>
                                    {note.priority}
                                  </span>
                                </div>

                                <button
                                  onClick={() => handleTogglePinNote(note)}
                                  style={{
                                    background: 'none',
                                    border: 'none',
                                    cursor: 'pointer',
                                    color: note.is_pinned ? '#eab308' : 'var(--color-text-secondary)',
                                    padding: '4px',
                                    display: 'flex',
                                    alignItems: 'center'
                                  }}
                                  title={note.is_pinned ? 'Unpin note' : 'Pin note to top'}
                                >
                                  <Pin size={16} fill={note.is_pinned ? '#eab308' : 'none'} />
                                </button>
                              </div>

                              {/* Note Title */}
                              <h3 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: '0.5rem', color: '#fff' }}>
                                {note.title}
                              </h3>

                              {/* Linked Employee Identifier */}
                              {linkedEmp && (
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.75rem', padding: '0.4rem 0.6rem', borderRadius: '6px', backgroundColor: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-color)' }}>
                                  <div className="avatar-circle" style={{ width: '22px', height: '22px', fontSize: '0.65rem' }}>
                                    {linkedEmp.full_name?.charAt(0)}
                                  </div>
                                  <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                                    {linkedEmp.full_name}
                                  </span>
                                  <span style={{ fontSize: '0.7rem', color: 'var(--color-text-secondary)', marginLeft: 'auto' }}>
                                    {linkedEmp.position || 'Employee'}
                                  </span>
                                </div>
                              )}

                              {/* Note Content Text */}
                              <div style={{
                                fontSize: '0.85rem',
                                color: 'rgba(255, 255, 255, 0.85)',
                                lineHeight: '1.5',
                                whiteSpace: 'pre-wrap',
                                wordBreak: 'break-word',
                                marginBottom: '1rem',
                                maxHeight: '180px',
                                overflowY: 'auto',
                                paddingRight: '4px'
                              }}>
                                {note.content}
                              </div>

                              {/* Tags Chips */}
                              {Array.isArray(note.tags) && note.tags.length > 0 && (
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', marginBottom: '1rem' }}>
                                  {note.tags.map((tag, idx) => (
                                    <span key={idx} style={{ fontSize: '0.7rem', color: 'var(--color-text-secondary)', backgroundColor: 'rgba(255,255,255,0.05)', padding: '0.15rem 0.45rem', borderRadius: '4px' }}>
                                      #{tag.replace(/^#/, '')}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>

                            {/* Card Footer Info & Actions */}
                            <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '0.75rem', marginTop: '0.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <div style={{ fontSize: '0.7rem', color: 'var(--color-text-secondary)' }}>
                                {new Date(note.created_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })} • {note.created_by.split('@')[0]}
                              </div>

                              <div style={{ display: 'flex', gap: '0.4rem' }}>
                                <button
                                  onClick={() => {
                                    setEditingNote(note);
                                    setNoteForm({
                                      title: note.title,
                                      content: note.content,
                                      category: note.category,
                                      employee_id: note.employee_id || '',
                                      priority: note.priority,
                                      is_pinned: note.is_pinned,
                                      tags: Array.isArray(note.tags) ? note.tags.join(', ') : ''
                                    });
                                    setShowAddNoteModal(true);
                                  }}
                                  style={{ background: 'none', border: 'none', color: 'var(--color-text-secondary)', cursor: 'pointer', padding: '4px' }}
                                  title="Edit Note"
                                >
                                  <Edit3 size={15} />
                                </button>
                                <button
                                  onClick={() => handleDeleteHrNote(note.id)}
                                  style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', padding: '4px' }}
                                  title="Delete Note"
                                >
                                  <Trash2 size={15} />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Add / Edit Note Modal */}
                  {showAddNoteModal && (
                    <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.7)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1.5rem' }}>
                      <div className="glass-card" style={{ width: '100%', maxWidth: '650px', border: '1px solid rgba(200,146,42,0.4)', animation: 'slideUp 0.25s ease', maxHeight: '90vh', overflowY: 'auto' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.85rem' }}>
                          <h2 style={{ fontSize: '1.2rem', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <StickyNote size={20} style={{ color: 'var(--color-primary)' }} />
                            {editingNote ? 'Edit Confidential HR Note' : 'Create New HR Note'}
                          </h2>
                          <button onClick={() => { setShowAddNoteModal(false); setEditingNote(null); }} className="btn btn-secondary" style={{ padding: '4px 10px' }}>✕</button>
                        </div>

                        <form onSubmit={handleSaveHrNote} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                          <div>
                            <label className="form-label">Note Title *</label>
                            <input
                              type="text"
                              required
                              placeholder="e.g. Q3 Performance Review Feedback / Special Policy Approval"
                              value={noteForm.title}
                              onChange={(e) => setNoteForm({ ...noteForm, title: e.target.value })}
                              className="form-input"
                            />
                          </div>

                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                            <div>
                              <label className="form-label">Category</label>
                              <select
                                value={noteForm.category}
                                onChange={(e) => setNoteForm({ ...noteForm, category: e.target.value })}
                                className="form-input"
                              >
                                {categoriesList.map(cat => (
                                  <option key={cat} value={cat}>{cat}</option>
                                ))}
                              </select>
                            </div>

                            <div>
                              <label className="form-label">Priority Level</label>
                              <select
                                value={noteForm.priority}
                                onChange={(e) => setNoteForm({ ...noteForm, priority: e.target.value })}
                                className="form-input"
                              >
                                <option value="low">Low Priority</option>
                                <option value="normal">Normal Priority</option>
                                <option value="high">High Priority</option>
                                <option value="urgent">Urgent Priority</option>
                              </select>
                            </div>
                          </div>

                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                            <div>
                              <label className="form-label">Associated Employee (Optional)</label>
                              <select
                                value={noteForm.employee_id}
                                onChange={(e) => setNoteForm({ ...noteForm, employee_id: e.target.value })}
                                className="form-input"
                              >
                                <option value="">-- General Memo (No specific employee) --</option>
                                {employees.map(emp => (
                                  <option key={emp.id} value={emp.id}>
                                    {emp.full_name} ({emp.position || 'Staff'})
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div>
                              <label className="form-label">Tags (Comma-separated)</label>
                              <input
                                type="text"
                                placeholder="e.g. review, confidential, bonus"
                                value={noteForm.tags}
                                onChange={(e) => setNoteForm({ ...noteForm, tags: e.target.value })}
                                className="form-input"
                              />
                            </div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.25rem' }}>
                            <input
                              type="checkbox"
                              id="is_pinned_checkbox"
                              checked={noteForm.is_pinned}
                              onChange={(e) => setNoteForm({ ...noteForm, is_pinned: e.target.checked })}
                              style={{ width: '16px', height: '16px', accentColor: 'var(--color-primary)', cursor: 'pointer' }}
                            />
                            <label htmlFor="is_pinned_checkbox" style={{ fontSize: '0.85rem', cursor: 'pointer', userSelect: 'none' }}>
                              📌 Pin note to top of HR dashboard
                            </label>
                          </div>

                          <div>
                            <label className="form-label">Confidential Content *</label>
                            <textarea
                              rows={5}
                              required
                              placeholder="Write confidential HR notes, discussions, performance points, or background context here..."
                              value={noteForm.content}
                              onChange={(e) => setNoteForm({ ...noteForm, content: e.target.value })}
                              className="form-input"
                              style={{ resize: 'vertical' }}
                            ></textarea>
                          </div>

                          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '0.5rem' }}>
                            <button
                              type="button"
                              onClick={() => { setShowAddNoteModal(false); setEditingNote(null); }}
                              className="btn btn-secondary"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              className="btn btn-primary"
                              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                            >
                              <CheckCircle2 size={16} /> Save HR Note
                            </button>
                          </div>
                        </form>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* ANNOUNCEMENTS TAB */}
            {hrActiveTab === 'announcements' && (() => {
              const annList = notifications.filter(n => n.is_announcement);
              const todayStr = istDate();

              const processedList = annList.map(ann => {
                const { startDate, endDate, cleanMessage } = getAnnouncementDates(ann);
                const isFuture = startDate && startDate > todayStr;
                const isExpired = endDate && endDate < todayStr;
                const isActive = !isFuture && !isExpired;
                return {
                  ...ann,
                  startDate,
                  endDate,
                  cleanMessage,
                  isFuture,
                  isExpired,
                  isActive
                };
              });

              const totalCount = processedList.length;
              const activeCount = processedList.filter(a => a.isActive).length;
              const scheduledCount = processedList.filter(a => a.isFuture).length;
              const expiredCount = processedList.filter(a => a.isExpired).length;

              const filteredList = processedList.filter(a => {
                if (announcementFilter === 'active' && !a.isActive) return false;
                if (announcementFilter === 'scheduled' && !a.isFuture) return false;
                if (announcementFilter === 'expired' && !a.isExpired) return false;
                if (announcementSearch.trim()) {
                  const q = announcementSearch.toLowerCase().trim();
                  const matchTitle = (a.title || '').toLowerCase().includes(q);
                  const matchMsg = (a.cleanMessage || '').toLowerCase().includes(q);
                  if (!matchTitle && !matchMsg) return false;
                }
                return true;
              });

              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.75rem' }}>
                  {/* KPI Counters */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
                    <div className="glass-card" style={{ padding: '1.25rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                          <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Total Broadcasts</p>
                          <h3 style={{ margin: '4px 0 0', fontSize: '1.8rem', fontWeight: 800 }}>{totalCount}</h3>
                        </div>
                        <div style={{ width: '42px', height: '42px', borderRadius: '10px', backgroundColor: 'rgba(200,146,42,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-orange)' }}>
                          <Bell size={22} />
                        </div>
                      </div>
                    </div>

                    <div className="glass-card" style={{ padding: '1.25rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                          <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Active & Live</p>
                          <h3 style={{ margin: '4px 0 0', fontSize: '1.8rem', fontWeight: 800, color: 'var(--color-success)' }}>{activeCount}</h3>
                        </div>
                        <div style={{ width: '42px', height: '42px', borderRadius: '10px', backgroundColor: 'rgba(16,185,129,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-success)' }}>
                          <CheckCircle2 size={22} />
                        </div>
                      </div>
                    </div>

                    <div className="glass-card" style={{ padding: '1.25rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                          <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Scheduled Ahead</p>
                          <h3 style={{ margin: '4px 0 0', fontSize: '1.8rem', fontWeight: 800, color: '#3b82f6' }}>{scheduledCount}</h3>
                        </div>
                        <div style={{ width: '42px', height: '42px', borderRadius: '10px', backgroundColor: 'rgba(59,130,246,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#3b82f6' }}>
                          <Calendar size={22} />
                        </div>
                      </div>
                    </div>

                    <div className="glass-card" style={{ padding: '1.25rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                          <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Past / Expired</p>
                          <h3 style={{ margin: '4px 0 0', fontSize: '1.8rem', fontWeight: 800, color: '#94a3b8' }}>{expiredCount}</h3>
                        </div>
                        <div style={{ width: '42px', height: '42px', borderRadius: '10px', backgroundColor: 'rgba(148,163,184,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8' }}>
                          <Clock size={22} />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Main Grid: Form + Feed */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'minmax(340px, 440px) 1fr', gap: '1.75rem', alignItems: 'start' }}>
                    {/* Left: Broadcast Form */}
                    <div id="new-announcement-card" className="glass-card" style={{ padding: '1.75rem', position: 'sticky', top: '2rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1.25rem', paddingBottom: '1rem', borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
                        <div style={{ width: '38px', height: '38px', borderRadius: '10px', backgroundColor: 'rgba(200,146,42,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-orange)' }}>
                          <Send size={18} />
                        </div>
                        <div>
                          <h3 style={{ fontSize: '1.1rem', fontWeight: 700, margin: 0 }}>New Broadcast</h3>
                          <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>Publish to all employee portals</p>
                        </div>
                      </div>

                      {announcementSuccessMsg && (
                        <div style={{ padding: '0.85rem 1rem', backgroundColor: 'rgba(16,185,129,0.15)', border: '1px solid rgba(16,185,129,0.3)', borderRadius: '10px', color: 'var(--color-success)', fontSize: '0.85rem', marginBottom: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <CheckCircle2 size={18} />
                          <span><strong>{announcementSuccessMsg}</strong></span>
                        </div>
                      )}

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
                        <div className="form-group" style={{ margin: 0 }}>
                          <label className="form-label" style={{ fontSize: '0.8rem', fontWeight: 600 }}>Announcement Title *</label>
                          <input
                            type="text"
                            placeholder="e.g. Office Closed on Diwali Festival"
                            value={announcementForm.title}
                            onChange={(e) => setAnnouncementForm({ ...announcementForm, title: e.target.value })}
                            className="form-input"
                            required
                          />
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                          <div className="form-group" style={{ margin: 0 }}>
                            <label className="form-label" style={{ fontSize: '0.8rem', fontWeight: 600 }}>Start Date</label>
                            <input
                              type="date"
                              value={announcementForm.start_date || announcementForm.scheduled_date || ''}
                              onChange={(e) => setAnnouncementForm({ ...announcementForm, start_date: e.target.value, scheduled_date: e.target.value })}
                              className="form-input"
                            />
                            <span style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)' }}>Blank = goes live today</span>
                          </div>
                          <div className="form-group" style={{ margin: 0 }}>
                            <label className="form-label" style={{ fontSize: '0.8rem', fontWeight: 600 }}>End Date</label>
                            <input
                              type="date"
                              value={announcementForm.end_date || ''}
                              onChange={(e) => setAnnouncementForm({ ...announcementForm, end_date: e.target.value })}
                              className="form-input"
                              min={announcementForm.start_date || announcementForm.scheduled_date || todayStr}
                            />
                            <span style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)' }}>Optional expiry date</span>
                          </div>
                        </div>

                        <div className="form-group" style={{ margin: 0 }}>
                          <label className="form-label" style={{ fontSize: '0.8rem', fontWeight: 600 }}>Announcement Message</label>
                          <textarea
                            placeholder="Provide details, event schedule, instructions, or festive wishes..."
                            value={announcementForm.message}
                            onChange={(e) => setAnnouncementForm({ ...announcementForm, message: e.target.value })}
                            className="form-input"
                            style={{ minHeight: '110px', resize: 'vertical' }}
                          />
                        </div>

                        <div className="form-group" style={{ margin: 0 }}>
                          <label className="form-label" style={{ fontSize: '0.8rem', fontWeight: 600 }}>Image Attachment (Optional)</label>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={handleAnnouncementImageUpload}
                            className="form-input"
                            style={{ padding: '0.45rem' }}
                          />
                          {announcementImageFile && (
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '0.5rem', padding: '0.4rem 0.6rem', backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: '6px' }}>
                              <span style={{ fontSize: '0.75rem', color: 'var(--color-success)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                ✓ {announcementImageFile}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setAnnouncementImageFile(null);
                                  setAnnouncementForm(prev => ({ ...prev, image_url: '' }));
                                }}
                                style={{ background: 'none', border: 'none', color: '#ef4444', fontSize: '0.75rem', cursor: 'pointer', padding: '2px 4px' }}
                              >
                                Remove
                              </button>
                            </div>
                          )}
                          {announcementForm.image_url && (
                            <img
                              src={announcementForm.image_url}
                              alt="Preview"
                              style={{ width: '100%', maxHeight: '180px', objectFit: 'cover', borderRadius: '8px', marginTop: '0.6rem', border: '1px solid rgba(255,255,255,0.1)' }}
                            />
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={sendAnnouncement}
                          className="btn btn-primary"
                          disabled={announcementSubmitting}
                          style={{ width: '100%', padding: '0.75rem', fontSize: '0.9rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', marginTop: '0.5rem' }}
                        >
                          {announcementSubmitting ? (
                            <>
                              <Loader2 size={16} className="animate-spin" /> Publishing...
                            </>
                          ) : (announcementForm.start_date || announcementForm.scheduled_date) && (announcementForm.start_date || announcementForm.scheduled_date) > todayStr ? (
                            <>
                              <Calendar size={16} /> Schedule Broadcast
                            </>
                          ) : (
                            <>
                              <Send size={16} /> Publish Announcement
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Right: Broadcast Feed */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                      {/* Search & Filters */}
                      <div className="glass-card" style={{ padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                        <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                          <Search size={16} color="var(--color-text-muted)" style={{ position: 'absolute', left: '12px' }} />
                          <input
                            type="text"
                            placeholder="Search broadcasts by title or keyword..."
                            value={announcementSearch}
                            onChange={(e) => setAnnouncementSearch(e.target.value)}
                            style={{ paddingLeft: '2.4rem', fontSize: '0.85rem' }}
                            className="form-input"
                          />
                          {announcementSearch && (
                            <button
                              onClick={() => setAnnouncementSearch('')}
                              style={{ position: 'absolute', right: '10px', background: 'none', border: 'none', color: 'var(--color-text-muted)', cursor: 'pointer' }}
                            >
                              ✕
                            </button>
                          )}
                        </div>

                        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                          {[
                            { id: 'all', label: 'All', count: totalCount },
                            { id: 'active', label: 'Active / Live', count: activeCount },
                            { id: 'scheduled', label: 'Scheduled', count: scheduledCount },
                            { id: 'expired', label: 'Expired', count: expiredCount }
                          ].map(f => (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => setAnnouncementFilter(f.id)}
                              className={announcementFilter === f.id ? 'btn btn-primary' : 'btn btn-secondary'}
                              style={{
                                padding: '4px 12px',
                                fontSize: '0.78rem',
                                borderRadius: '20px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px'
                              }}
                            >
                              <span>{f.label}</span>
                              <span style={{
                                fontSize: '0.7rem',
                                padding: '1px 6px',
                                borderRadius: '10px',
                                backgroundColor: announcementFilter === f.id ? 'rgba(0,0,0,0.25)' : 'rgba(255,255,255,0.08)'
                              }}>
                                {f.count}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Feed cards list */}
                      {filteredList.length === 0 ? (
                        <div className="glass-card" style={{ textAlign: 'center', padding: '3.5rem 1.5rem' }}>
                          <div style={{ width: '56px', height: '56px', borderRadius: '14px', backgroundColor: 'rgba(200,146,42,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-orange)', margin: '0 auto 1rem' }}>
                            <Bell size={28} />
                          </div>
                          <h3 style={{ fontSize: '1.2rem', marginBottom: '0.5rem' }}>No Announcements Found</h3>
                          <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.85rem', maxWidth: '380px', margin: '0 auto' }}>
                            {announcementSearch || announcementFilter !== 'all'
                              ? 'No broadcasts match your search or filter criteria. Try resetting the filters.'
                              : 'No company announcements have been broadcasted yet. Use the form on the left to publish your first announcement.'}
                          </p>
                        </div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                          {filteredList.map((ann, idx) => {
                            const borderColor = ann.isActive
                              ? 'rgba(200,146,42,0.35)'
                              : ann.isFuture
                              ? 'rgba(59,130,246,0.35)'
                              : 'rgba(100,116,139,0.2)';

                            const badgeStyle = ann.isActive
                              ? { backgroundColor: 'rgba(16,185,129,0.15)', color: '#10b981', border: '1px solid rgba(16,185,129,0.3)' }
                              : ann.isFuture
                              ? { backgroundColor: 'rgba(59,130,246,0.15)', color: '#60a5fa', border: '1px solid rgba(59,130,246,0.3)' }
                              : { backgroundColor: 'rgba(100,116,139,0.15)', color: '#94a3b8', border: '1px solid rgba(100,116,139,0.25)' };

                            const badgeText = ann.isActive ? '● Live' : ann.isFuture ? '📅 Scheduled' : '⌛ Expired';

                            return (
                              <div
                                key={ann.id || idx}
                                className="glass-card"
                                style={{
                                  padding: '1.35rem',
                                  border: `1px solid ${borderColor}`,
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: '0.9rem',
                                  transition: 'all 0.2s ease'
                                }}
                              >
                                {/* Top Header */}
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                                    <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '3px 9px', borderRadius: '20px', ...badgeStyle }}>
                                      {badgeText}
                                    </span>
                                    <span style={{ fontSize: '0.74rem', color: 'var(--color-text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                      <CalendarDays size={13} />
                                      {ann.startDate ? new Date(ann.startDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Immediate'}
                                      {ann.endDate ? ` → ${new Date(ann.endDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}` : ' (No expiry)'}
                                    </span>
                                  </div>

                                  <button
                                    onClick={() => deleteAnnouncement(ann.id)}
                                    className="btn btn-danger"
                                    style={{ padding: '4px 9px', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                    title="Delete Announcement"
                                  >
                                    <Trash2 size={13} /> Delete
                                  </button>
                                </div>

                                {/* Title */}
                                <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, color: '#fff', lineHeight: 1.35 }}>
                                  {ann.title}
                                </h3>

                                {/* Image Preview */}
                                {ann.image_url && (
                                  <div style={{ width: '100%', maxHeight: '220px', borderRadius: '10px', overflow: 'hidden', border: '1px solid rgba(255,255,255,0.08)' }}>
                                    <img
                                      src={ann.image_url}
                                      alt={ann.title}
                                      style={{ width: '100%', height: '100%', maxHeight: '220px', objectFit: 'cover', display: 'block' }}
                                    />
                                  </div>
                                )}

                                {/* Message */}
                                {ann.cleanMessage && (
                                  <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--color-text-secondary)', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
                                    {ann.cleanMessage}
                                  </p>
                                )}

                                {/* Footer meta */}
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '0.6rem', borderTop: '1px solid rgba(255,255,255,0.05)', fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>
                                  <span>TOSBS Internal Broadcast</span>
                                  <span>{ann.created_at ? new Date(ann.created_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''}</span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}

            {hrActiveTab === 'monthly-reports' && (
              <MonthlyReportsView
                leadUser={hrUser}
                performanceTasks={performanceTasks}
                employees={employees}
                monthlyReports={monthlyReports}
                loading={monthlyReportsLoading}
                onGenerateSingleReport={(emp, mStr) => handleGenerateMonthlyReport(emp, mStr, { mode: 'manual' })}
                onGenerateAllForMonth={handleGenerateAllMonthlyReports}
                onRunAutoMonthEnd={() => handleRunAutoMonthEndReports({ silent: false })}
                onOpenReportModal={(rep) => handleOpenMonthlyReportModal(rep, false)}
                onDownloadReportPdf={(rep) => handleOpenMonthlyReportModal(rep, true)}
                onFinalizeReport={handleFinalizeMonthlyReport}
              />
            )}

            {hrActiveTab === 'workload-radar' && (
              <WorkloadRadarView
                leadUser={hrUser}
                isHrFirmWide={true}
                employees={employees}
                performanceTasks={performanceTasks}
                mergedComplianceItems={mergeCalendarAndTasks(complianceEntries, performanceTasks)}
                onAssignTaskForEmployee={(empWorkload) => {
                  setSelectedPerformanceTask({
                    employee_id: empWorkload.employee_id,
                    employee_name: empWorkload.employee_name,
                    employee_code: empWorkload.employee_code,
                    employee_position: empWorkload.position,
                    assigned_by: hrUser?.name || 'HR Admin'
                  });
                  setTaskModalMode('create');
                  setIsTaskModalOpen(true);
                }}
              />
            )}

          </div>
        </div>
      )}

      {/* VIEW 4: HR EMPLOYEE DETAIL INSPECTOR */}
      {currentView === 'hr-employee-detail' && selectedEmp && (
        <div style={{ padding: '2rem', maxWidth: '1200px', margin: '0 auto', width: '100%' }}>
          <div className="flex-between" style={{ marginBottom: '2rem' }}>
            <button onClick={() => setCurrentView('hr-dashboard')} className="btn btn-secondary">← Back to Panel</button>
            <div style={{ display: 'flex', gap: '0.75rem' }}>
              <button onClick={() => exportSingleEmployeeSheet(selectedEmp, selectedEmpDetails, selectedEmpVerification, selectedEmpDocs)} className="btn btn-secondary"><FileText size={16} /> Download as Excel</button>
              <button onClick={() => openHrOfferLetterModal(selectedEmp)} className="btn btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}><FileCheck size={16} /> Offer Letter</button>
              {offerLettersMap[selectedEmp.id]?.data && (
                <button onClick={() => handleDirectDownloadOfferLetter(selectedEmp, offerLettersMap[selectedEmp.id].data)} className="btn btn-primary" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }} title="Download Offer Letter PDF"><Download size={15} /></button>
              )}
              <button onClick={() => openHrExitLetterModal(selectedEmp, 'relieving')} className="btn btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}><FileText size={16} /> Relieving Letter</button>
              {relievingLettersMap[selectedEmp.id]?.data && (
                <button onClick={() => handleDirectDownloadExitLetter(selectedEmp, 'relieving', relievingLettersMap[selectedEmp.id].data)} className="btn btn-primary" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }} title="Download Relieving Letter PDF"><Download size={15} /></button>
              )}
              <button onClick={() => openHrExitLetterModal(selectedEmp, 'experience')} className="btn btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}><Award size={16} /> Experience Letter</button>
              {experienceLettersMap[selectedEmp.id]?.data && (
                <button onClick={() => handleDirectDownloadExitLetter(selectedEmp, 'experience', experienceLettersMap[selectedEmp.id].data)} className="btn btn-primary" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }} title="Download Experience Letter PDF"><Download size={15} /></button>
              )}
              <button 
                onClick={() => { 
                  setSelectedPerformanceTask({ employee_id: selectedEmp.id, employee_name: selectedEmp.full_name, employee_code: selectedEmp.short_code, employee_position: selectedEmp.position }); 
                  setTaskModalMode('create'); 
                  setIsTaskModalOpen(true); 
                }} 
                className="btn btn-secondary" 
                style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
              >
                <CheckSquare size={16} /> Assign Task
              </button>
              {selectedEmp.status === 'digilocker_verified' && (
                <button onClick={() => handleApproveOnboarding(selectedEmp.id)} className="btn btn-primary">Approve Onboarding ✓</button>
              )}
              <button
                type="button"
                onClick={() => handleToggleEmployeeActiveStatus(selectedEmp)}
                className="btn btn-secondary"
                style={{
                  borderColor: isEmployeeDeactivated(selectedEmp) ? 'rgba(16,185,129,0.4)' : 'rgba(245,158,11,0.45)',
                  color: isEmployeeDeactivated(selectedEmp) ? '#10b981' : '#f59e0b'
                }}
              >
                {isEmployeeDeactivated(selectedEmp) ? 'Reactivate Account' : 'Deactivate Account'}
              </button>
              {!isEditingEmp ? (
                <button onClick={startEditingEmployee} className="btn btn-secondary">Edit Details ✎</button>
              ) : (
                <>
                  <button onClick={() => setIsEditingEmp(false)} className="btn btn-secondary">Cancel</button>
                  <button onClick={handleSaveEmployeeEdits} className="btn btn-primary">Save Changes ✓</button>
                </>
              )}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '280px 1fr', gap: '2rem' }}>
            <div className="glass-card" style={{ height: 'fit-content' }}>
              <div style={{ textAlign: 'center', paddingBottom: '1.5rem', borderBottom: '1px solid var(--border-color)' }}>
                <div className="avatar-circle" style={{ width: '80px', height: '80px', fontSize: '2rem', margin: '0 auto 1rem' }}>{selectedEmp.full_name?.charAt(0)}</div>
                <h2 style={{ fontSize: '1.2rem' }}>{selectedEmp.full_name}</h2>
                <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.85rem' }}>{selectedEmp.email}</p>
                <div style={{ marginTop: '1rem' }}>{getStatusBadge(selectedEmp.status)}</div>
              </div>
              <div style={{ marginTop: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <div>
                  <p style={detailLabelStyle}>Position</p>
                  {isEditingEmp ? (
                    <input type="text" value={editEmpForm.position} onChange={(e) => setEditEmpForm({ ...editEmpForm, position: e.target.value })} className="form-input" style={{ fontSize: '0.85rem', padding: '0.4rem 0.6rem' }} />
                  ) : (<p style={detailValueStyle}>{selectedEmp.position || 'Unassigned'}</p>)}
                </div>
                <div>
                  <p style={detailLabelStyle}>Employee ID</p>
                  <p style={{ margin: 0, fontSize: '0.7rem', fontFamily: 'monospace', color: 'var(--color-text-secondary)', wordBreak: 'break-all' }}>{selectedEmp.id}</p>
                </div>
                {(selectedEmp.short_code || selectedEmp.invite_token) && (
                  <div>
                    <p style={detailLabelStyle}>Short Code</p>
                    <p style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700, color: 'var(--color-primary)', fontFamily: 'monospace' }}>
                      {selectedEmp.short_code || selectedEmp.invite_token}
                    </p>
                  </div>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
              <div className="glass-card">
                <h3 style={cardTitleStyle}>Personal Information</h3>
                {isEditingEmp ? (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <div className="form-group" style={{ marginBottom: 0 }}><label className="form-label">Date of Joining</label><input type="date" value={editEmpForm.date_of_joining || ''} onChange={(e) => setEditEmpForm({ ...editEmpForm, date_of_joining: e.target.value })} className="form-input" /></div>
                    <div className="form-group" style={{ marginBottom: 0 }}><label className="form-label">Phone</label><input type="tel" value={editEmpForm.phone_number} onChange={(e) => setEditEmpForm({ ...editEmpForm, phone_number: e.target.value })} className="form-input" /></div>
                    <div className="form-group" style={{ marginBottom: 0 }}><label className="form-label">Date of Birth</label><input type="date" value={editEmpForm.dob} onChange={(e) => setEditEmpForm({ ...editEmpForm, dob: e.target.value })} className="form-input" /></div>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <label className="form-label">Gender</label>
                      <select value={editEmpForm.gender} onChange={(e) => setEditEmpForm({ ...editEmpForm, gender: e.target.value })} className="form-select"><option>Male</option><option>Female</option><option>Other</option></select>
                    </div>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <label className="form-label">Marital Status</label>
                      <select value={editEmpForm.marital_status} onChange={(e) => setEditEmpForm({ ...editEmpForm, marital_status: e.target.value })} className="form-select"><option>Single</option><option>Married</option><option>Divorced</option><option>Widowed</option></select>
                    </div>
                    <div className="form-group" style={{ marginBottom: 0 }}><label className="form-label">Father's Name</label><input type="text" value={editEmpForm.father_name} onChange={(e) => setEditEmpForm({ ...editEmpForm, father_name: e.target.value })} className="form-input" /></div>
                    <div className="form-group" style={{ marginBottom: 0 }}><label className="form-label">Mother's Name</label><input type="text" value={editEmpForm.mother_name} onChange={(e) => setEditEmpForm({ ...editEmpForm, mother_name: e.target.value })} className="form-input" /></div>
                    {editEmpForm.marital_status === 'Married' && (
                      <div className="form-group" style={{ marginBottom: 0 }}><label className="form-label">Spouse Name</label><input type="text" value={editEmpForm.spouse_name} onChange={(e) => setEditEmpForm({ ...editEmpForm, spouse_name: e.target.value })} className="form-input" /></div>
                    )}
                    <div className="form-group" style={{ marginBottom: 0 }}><label className="form-label">Emergency Contact 1</label><input type="tel" value={editEmpForm.emergency_contact1} onChange={(e) => setEditEmpForm({ ...editEmpForm, emergency_contact1: e.target.value })} className="form-input" /></div>
                    <div className="form-group" style={{ marginBottom: 0 }}><label className="form-label">Emergency Contact 2</label><input type="tel" value={editEmpForm.emergency_contact2} onChange={(e) => setEditEmpForm({ ...editEmpForm, emergency_contact2: e.target.value })} className="form-input" /></div>
                    <div className="form-group" style={{ marginBottom: 0 }}><label className="form-label">Permanent Address</label><input type="text" value={editEmpForm.permanent_address} onChange={(e) => setEditEmpForm({ ...editEmpForm, permanent_address: e.target.value })} className="form-input" /></div>
                    <div className="form-group" style={{ marginBottom: 0, gridColumn: '1 / -1' }}><label className="form-label">Current Address</label><input type="text" value={editEmpForm.current_address} onChange={(e) => setEditEmpForm({ ...editEmpForm, current_address: e.target.value })} className="form-input" /></div>
                  </div>
                ) : selectedEmpDetails ? (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <div><p style={detailLabelStyle}>Date of Joining</p><p style={detailValueStyle}>{selectedEmpDetails.date_of_joining || '—'}</p></div>
                    <div><p style={detailLabelStyle}>Phone</p><p style={detailValueStyle}>{selectedEmpDetails.phone_number || '—'}</p></div>
                    <div><p style={detailLabelStyle}>Date of Birth</p><p style={detailValueStyle}>{selectedEmpDetails.dob || '—'}</p></div>
                    <div><p style={detailLabelStyle}>Gender</p><p style={detailValueStyle}>{selectedEmpDetails.gender || '—'}</p></div>
                    <div><p style={detailLabelStyle}>Permanent Address</p><p style={detailValueStyle}>{selectedEmpDetails.permanent_address || '—'}</p></div>
                    <div style={{ gridColumn: '1 / -1' }}><p style={detailLabelStyle}>Current Address</p><p style={detailValueStyle}>{selectedEmpDetails.current_address || '—'}</p></div>
                  </div>
                ) : <p style={noDataStyle}>No personal details submitted yet.</p>}
              </div>

              <div className="glass-card">
                <h3 style={cardTitleStyle}>Location Verification</h3>
                {selectedEmpDetails ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                      <p style={{ ...detailLabelStyle, minWidth: '140px', margin: 0 }}>GPS Status</p>
                      {selectedEmpDetails.location_verified ? <span className="badge badge-success">✓ GPS Verified</span> : <span className="badge badge-pending">Skipped / Unverified</span>}
                    </div>
                    {selectedEmpDetails.location_distance_m != null && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                        <p style={{ ...detailLabelStyle, minWidth: '140px', margin: 0 }}>Distance from Address</p>
                        <p style={detailValueStyle}>{selectedEmpDetails.location_distance_m}m</p>
                      </div>
                    )}
                    {selectedEmpDetails.current_address && (
                      <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(selectedEmpDetails.current_address)}`} target="_blank" rel="noopener noreferrer" className="btn btn-secondary" style={{ fontSize: '0.8rem', padding: '0.5rem 1rem', width: 'fit-content', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                        <MapPin size={14} /> View on Google Maps
                      </a>
                    )}
                  </div>
                ) : <p style={noDataStyle}>No location data submitted yet.</p>}
              </div>

              <div className="glass-card">
                <h3 style={cardTitleStyle}>Banking Details</h3>
                {selectedEmpDetails ? (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <div><p style={detailLabelStyle}>Bank Name</p><p style={detailValueStyle}>{selectedEmpDetails.bank_name || '—'}</p></div>
                    <div><p style={detailLabelStyle}>Account Number</p><p style={detailValueStyle}>{selectedEmpDetails.account_number || '—'}</p></div>
                    <div><p style={detailLabelStyle}>IFSC Code</p><p style={detailValueStyle}>{selectedEmpDetails.ifsc_code || '—'}</p></div>
                  </div>
                ) : <p style={noDataStyle}>No banking details submitted yet.</p>}
              </div>

              <div className="glass-card">
                <h3 style={cardTitleStyle}>Education History</h3>
                {selectedEmpDetails?.education_history?.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    {selectedEmpDetails.education_history.map((edu, i) => (
                      <div key={i} style={{ padding: '0.75rem', backgroundColor: 'rgba(0,0,0,0.025)', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                        <p style={{ margin: 0, fontWeight: 600, fontSize: '0.9rem' }}>{edu.degree}</p>
                        <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>{edu.institution} · {edu.year} · {edu.grade}</p>
                      </div>
                    ))}
                  </div>
                ) : <p style={noDataStyle}>No education records submitted yet.</p>}
              </div>

              <div className="glass-card">
                <h3 style={cardTitleStyle}>Employment History</h3>
                {selectedEmpDetails?.employment_history?.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    {selectedEmpDetails.employment_history.map((job, i) => (
                      <div key={i} style={{ padding: '0.75rem', backgroundColor: 'rgba(0,0,0,0.025)', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                        <p style={{ margin: 0, fontWeight: 600, fontSize: '0.9rem' }}>{job.role} @ {job.company}</p>
                        <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>{job.startDate} → {job.endDate}</p>
                      </div>
                    ))}
                  </div>
                ) : <p style={noDataStyle}>No employment records submitted yet.</p>}
              </div>

              <div className="glass-card">
                <h3 style={cardTitleStyle}>DigiLocker Verification</h3>
                {isEditingEmp ? (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <div className="form-group" style={{ marginBottom: 0 }}><label className="form-label">Aadhaar (Masked)</label><input type="text" placeholder="XXXX-XXXX-1234" value={editEmpForm.aadhaar_masked} onChange={(e) => setEditEmpForm({ ...editEmpForm, aadhaar_masked: e.target.value })} className="form-input" /></div>
                    <div className="form-group" style={{ marginBottom: 0 }}><label className="form-label">PAN</label><input type="text" value={editEmpForm.pan_number} onChange={(e) => setEditEmpForm({ ...editEmpForm, pan_number: e.target.value.toUpperCase() })} className="form-input" /></div>
                    <div className="form-group" style={{ marginBottom: 0 }}><label className="form-label">Name on Aadhaar</label><input type="text" value={editEmpForm.name_on_aadhaar} onChange={(e) => setEditEmpForm({ ...editEmpForm, name_on_aadhaar: e.target.value })} className="form-input" /></div>
                    <div className="form-group" style={{ marginBottom: 0 }}><label className="form-label">DOB on Aadhaar</label><input type="date" value={editEmpForm.dob_on_aadhaar} onChange={(e) => setEditEmpForm({ ...editEmpForm, dob_on_aadhaar: e.target.value })} className="form-input" /></div>
                  </div>
                ) : selectedEmpVerification ? (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <div><p style={detailLabelStyle}>Aadhaar</p><p style={detailValueStyle}>{selectedEmpVerification.aadhaar_masked}</p></div>
                    <div><p style={detailLabelStyle}>PAN</p><p style={detailValueStyle}>{selectedEmpVerification.pan_number || '—'}</p></div>
                    <div><p style={detailLabelStyle}>Name on Aadhaar</p><p style={detailValueStyle}>{selectedEmpVerification.name_on_aadhaar}</p></div>
                    <div><p style={detailLabelStyle}>DOB on Aadhaar</p><p style={detailValueStyle}>{selectedEmpVerification.dob_on_aadhaar}</p></div>
                  </div>
                ) : <p style={noDataStyle}>No DigiLocker verification completed yet.</p>}
              </div>

              <div className="glass-card">
                <h3 style={cardTitleStyle}>Live Selfie Verification</h3>
                {(() => {
                  const selfie = selectedEmpDocs.find(d => d.document_type === 'selfie');
                  return selfie ? (
                    <div style={{ display: 'flex', gap: '1.5rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
                      <img src={selfie.file_url} alt="Employee Selfie" style={{ width: '160px', height: '200px', objectFit: 'cover', borderRadius: '12px', border: '2px solid rgba(200,146,42,0.3)', transform: 'scaleX(-1)' }} />
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', flex: 1 }}>
                        <p style={detailLabelStyle}>Captured During Onboarding</p>
                        <p style={{ ...detailValueStyle, fontSize: '0.8rem' }}>{new Date(selfie.uploaded_at).toLocaleString()}</p>
                        <p style={detailLabelStyle}>Cross-check with DigiLocker</p>
                        <p style={detailValueStyle}>{selectedEmpVerification?.name_on_aadhaar || '—'}</p>
                        <div style={{ display: 'flex', gap: '0.75rem', marginTop: '0.5rem' }}>
                          <button onClick={() => handlePhotoVerdict(selectedEmp.id, 'photo_approved')} className="btn btn-primary" style={{ fontSize: '0.8rem', padding: '0.5rem 1rem' }}>✓ Approve Photo</button>
                          <button onClick={() => handlePhotoVerdict(selectedEmp.id, 'photo_rejected')} className="btn btn-danger" style={{ fontSize: '0.8rem', padding: '0.5rem 1rem' }}>✗ Reject Photo</button>
                        </div>
                        {selectedEmp.photo_status && (
                          <span className={`badge ${selectedEmp.photo_status === 'photo_approved' ? 'badge-success' : 'badge-danger'}`}>{selectedEmp.photo_status === 'photo_approved' ? '✓ Photo Approved' : '✗ Photo Rejected'}</span>
                        )}
                      </div>
                    </div>
                  ) : <p style={noDataStyle}>No selfie submitted yet.</p>;
                })()}
              </div>

              <div className="glass-card">
                <h3 style={cardTitleStyle}>Uploaded Documents</h3>
                {selectedEmpDocs.filter(d => d.document_type !== 'selfie').length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                    {selectedEmpDocs.filter(d => d.document_type !== 'selfie').map(doc => (
                      <div key={doc.id} className="flex-between" style={{ padding: '0.75rem', backgroundColor: 'rgba(0,0,0,0.025)', borderRadius: '6px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <FileText size={16} color="var(--color-orange)" />
                          <span style={{ fontSize: '0.85rem', fontWeight: 500 }}>{doc.document_type?.toUpperCase()}: {doc.file_name}</span>
                        </div>
                        <a href={doc.file_url} download={doc.file_name} className="btn btn-secondary" style={{ padding: '4px 8px', fontSize: '0.75rem' }}>Download</a>
                      </div>
                    ))}
                  </div>
                ) : <p style={noDataStyle}>No documents uploaded yet.</p>}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 5: EMPLOYEE REGISTRATION */}
      {currentView === 'employee-register' && activeEmployee && (
        <div style={loginWrapperStyle}>
          <div className="glass-card" style={{ width: '100%', maxWidth: '420px', padding: '2.5rem' }}>
            <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
              <h2 style={{ fontSize: '1.6rem', marginBottom: '0.5rem' }}>Create Account</h2>
              <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.85rem' }}>Welcome, <strong style={{ color: 'var(--color-text-primary)' }}>{activeEmployee.full_name}</strong>. Set a password to get started.</p><br></br>
            </div>
            <form onSubmit={handleEmployeeRegister}>
              <div className="form-group">
                <label className="form-label">Temporary Password (shared by HR)</label>
                <input type="password" value={regTempPassword} onChange={(e) => setRegTempPassword(e.target.value)} className="form-input" required placeholder="Enter the password HR shared" />
              </div>
              <div className="form-group" style={{ marginTop: '1rem' }}>
                <label className="form-label">Create Your Own Password</label>
                <input type="password" value={regPassword} onChange={(e) => setRegPassword(e.target.value)} className="form-input" required placeholder="••••••••" />
              </div>
              <div className="form-group" style={{ marginTop: '1rem' }}>
                <label className="form-label">Confirm Your Password</label>
                <input type="password" value={regConfirmPassword} onChange={(e) => setRegConfirmPassword(e.target.value)} className="form-input" required placeholder="••••••••" />
              </div>
              {regError && <p style={{ color: 'var(--color-danger)', fontSize: '0.8rem', marginTop: '0.5rem' }}>{regError}</p>}
              <button type="submit" className="btn btn-primary" style={{ width: '100%', marginTop: '1.5rem' }}>Set Password & Continue</button>
            </form>
          </div>
        </div>
      )}

      {/* VIEW 6: EMPLOYEE ONBOARDING WIZARD */}
      {currentView === 'employee-wizard' && activeEmployee && (
        <div style={{ padding: '2rem', maxWidth: '800px', margin: '0 auto', width: '100%' }}>
          <div className="glass-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border-color)', paddingBottom: '1rem', marginBottom: '2rem' }}>
              <div>
                <h2>Employee Onboarding</h2>
                <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.85rem' }}>Step {wizardStep} of 7</p>
              </div>
              <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                {[1, 2, 3, 4, 5, 6, 7].map(s => (<span key={s} style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: wizardStep >= s ? 'var(--color-orange)' : '#d8dee6' }} />))}
              </div>
            </div>

            {wizardStep === 1 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                <h4 style={{ color: 'var(--color-orange)', fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 700 }}>Basic Information</h4>
                <div className="form-row">
                  <div className="form-group"><label className="form-label">Phone Number</label><input type="tel" value={wizardPersonal.phone} onChange={(e) => setWizardPersonal({ ...wizardPersonal, phone: e.target.value })} className="form-input" placeholder="+91 XXXXX XXXXX" /></div>
                  <div className="form-group"><label className="form-label">Personal Email</label><input type="email" value={wizardPersonal.personalEmail} onChange={(e) => setWizardPersonal({ ...wizardPersonal, personalEmail: e.target.value })} className="form-input" placeholder="personal@email.com" /></div>
                </div>
                <div className="form-row">
                  <div className="form-group"><label className="form-label">Date of Birth</label><input type="date" value={wizardPersonal.dob} onChange={(e) => setWizardPersonal({ ...wizardPersonal, dob: e.target.value })} className="form-input" /></div>
                  <div className="form-group">
                    <label className="form-label">Date of Joining (Official)</label>
                    <input
                      type="text"
                      readOnly
                      disabled
                      value={wizardPersonal.dateOfJoining ? new Date(wizardPersonal.dateOfJoining + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Assigned by HR'}
                      className="form-input"
                      style={{ backgroundColor: 'rgba(0,0,0,0.03)', cursor: 'not-allowed', color: 'var(--color-text-secondary)' }}
                    />
                  </div>
                  <div className="form-group"><label className="form-label">Gender</label><select value={wizardPersonal.gender} onChange={(e) => setWizardPersonal({ ...wizardPersonal, gender: e.target.value })} className="form-select"><option>Male</option><option>Female</option><option>Other</option></select></div>
                </div>
                <div className="form-group"><label className="form-label">Permanent Address</label><input type="text" value={wizardPersonal.permanentAddress} onChange={(e) => setWizardPersonal({ ...wizardPersonal, permanentAddress: e.target.value })} className="form-input" placeholder="Your permanent address" /></div>
                <div className="form-group" style={{ position: 'relative' }}>
                  <label className="form-label">Current Address</label>
                  <input type="text" value={wizardPersonal.currentAddress} onChange={(e) => handleAddressInputChange(e.target.value)} onFocus={() => addressSuggestions.length > 0 && setShowSuggestions(true)} onBlur={() => setTimeout(() => setShowSuggestions(false), 200)} className="form-input" placeholder="Start typing your address..." autoComplete="off" />
                  {addressCoords && <p style={{ fontSize: '0.72rem', color: 'var(--color-success)', marginTop: '0.3rem' }}>✓ Address confirmed and located on map</p>}
                  {showSuggestions && addressSuggestions.length > 0 && (
                    <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 50, backgroundColor: '#ffffff', border: '1px solid rgba(200,146,42,0.3)', borderRadius: '8px', marginTop: '4px', maxHeight: '220px', overflowY: 'auto', boxShadow: '0 8px 24px rgba(16,24,40,0.15)' }}>
                      {addressSuggestions.map((s, i) => (
                        <div key={i} onClick={() => selectAddressSuggestion(s)} style={{ padding: '0.65rem 0.85rem', fontSize: '0.82rem', cursor: 'pointer', borderBottom: i < addressSuggestions.length - 1 ? '1px solid rgba(0,0,0,0.06)' : 'none', color: 'var(--color-text-primary)' }} onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'rgba(200,146,42,0.08)'} onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}>
                          <MapPin size={12} style={{ marginRight: '6px', display: 'inline', color: 'var(--color-orange)' }} />{s.display_name}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <h4 style={{ color: 'var(--color-orange)', fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 700, marginTop: '0.5rem' }}>Family Information</h4>
                <div className="form-row">
                  <div className="form-group"><label className="form-label">Father's Name</label><input type="text" value={wizardPersonal.fatherName} onChange={(e) => setWizardPersonal({ ...wizardPersonal, fatherName: e.target.value })} className="form-input" placeholder="Father's full name" /></div>
                  <div className="form-group"><label className="form-label">Father's Date of Birth</label><input type="date" value={wizardPersonal.fatherDob} onChange={(e) => setWizardPersonal({ ...wizardPersonal, fatherDob: e.target.value })} className="form-input" /></div>
                </div>
                <div className="form-row">
                  <div className="form-group"><label className="form-label">Mother's Name</label><input type="text" value={wizardPersonal.motherName} onChange={(e) => setWizardPersonal({ ...wizardPersonal, motherName: e.target.value })} className="form-input" placeholder="Mother's full name" /></div>
                  <div className="form-group"><label className="form-label">Mother's Date of Birth</label><input type="date" value={wizardPersonal.motherDob} onChange={(e) => setWizardPersonal({ ...wizardPersonal, motherDob: e.target.value })} className="form-input" /></div>
                </div>
                <div className="form-row">
                  <div className="form-group"><label className="form-label">Marital Status</label><select value={wizardPersonal.maritalStatus} onChange={(e) => setWizardPersonal({ ...wizardPersonal, maritalStatus: e.target.value })} className="form-select"><option>Single</option><option>Married</option><option>Divorced</option><option>Widowed</option></select></div>
                  {wizardPersonal.maritalStatus === 'Married' && (
                    <>
                      <div className="form-group"><label className="form-label">Spouse Name</label><input type="text" value={wizardPersonal.spouseName} onChange={(e) => setWizardPersonal({ ...wizardPersonal, spouseName: e.target.value })} className="form-input" placeholder="Spouse's full name" /></div>
                      <div className="form-group"><label className="form-label">Spouse Date of Birth</label><input type="date" value={wizardPersonal.spouseDob} onChange={(e) => setWizardPersonal({ ...wizardPersonal, spouseDob: e.target.value })} className="form-input" /></div>
                    </>
                  )}
                </div>
                <div className="form-row">
                  <div className="form-group"><label className="form-label">Number of Kids</label><select value={wizardPersonal.numberOfKids} onChange={(e) => setWizardPersonal({ ...wizardPersonal, numberOfKids: e.target.value })} className="form-select"><option value="0">0</option><option value="1">1</option><option value="2">2</option><option value="3+">3+</option></select></div>
                </div>
                {parseInt(wizardPersonal.numberOfKids) >= 1 && (
                  <div className="form-row">
                    <div className="form-group"><label className="form-label">Child 1 Name</label><input type="text" value={wizardPersonal.child1Name} onChange={(e) => setWizardPersonal({ ...wizardPersonal, child1Name: e.target.value })} className="form-input" placeholder="Child 1 full name" /></div>
                    <div className="form-group"><label className="form-label">Child 1 Date of Birth</label><input type="date" value={wizardPersonal.child1Dob} onChange={(e) => setWizardPersonal({ ...wizardPersonal, child1Dob: e.target.value })} className="form-input" /></div>
                  </div>
                )}
                {parseInt(wizardPersonal.numberOfKids) >= 2 && (
                  <div className="form-row">
                    <div className="form-group"><label className="form-label">Child 2 Name</label><input type="text" value={wizardPersonal.child2Name} onChange={(e) => setWizardPersonal({ ...wizardPersonal, child2Name: e.target.value })} className="form-input" placeholder="Child 2 full name" /></div>
                    <div className="form-group"><label className="form-label">Child 2 Date of Birth</label><input type="date" value={wizardPersonal.child2Dob} onChange={(e) => setWizardPersonal({ ...wizardPersonal, child2Dob: e.target.value })} className="form-input" /></div>
                  </div>
                )}

                <h4 style={{ color: 'var(--color-orange)', fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 700, marginTop: '0.5rem' }}>Emergency Contacts</h4>
                <div className="form-row">
                  <div className="form-group"><label className="form-label">Emergency Contact 1</label><input type="tel" value={wizardPersonal.emergencyContact1} onChange={(e) => setWizardPersonal({ ...wizardPersonal, emergencyContact1: e.target.value })} className="form-input" placeholder="+91 XXXXX XXXXX" /></div>
                  <div className="form-group"><label className="form-label">Emergency Contact 2</label><input type="tel" value={wizardPersonal.emergencyContact2} onChange={(e) => setWizardPersonal({ ...wizardPersonal, emergencyContact2: e.target.value })} className="form-input" placeholder="+91 XXXXX XXXXX" /></div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '1.5rem' }}>
                  <button onClick={async () => { await saveProgressToSupabase(1); setWizardStep(2); }} className="btn btn-primary">Next →</button>
                </div>
              </div>
            )}

            {wizardStep === 2 && (
              <div>
                <h3 style={{ marginBottom: '1rem' }}>Education History</h3>
                {educationHistory.map((edu, index) => (
                  <div key={index} className="form-row" style={{ marginBottom: '0.75rem' }}>
                    <input type="text" placeholder="Degree" value={edu.degree} onChange={(e) => { const u = [...educationHistory]; u[index].degree = e.target.value; setEducationHistory(u); }} className="form-input" />
                    <input type="text" placeholder="Institution" value={edu.institution} onChange={(e) => { const u = [...educationHistory]; u[index].institution = e.target.value; setEducationHistory(u); }} className="form-input" />
                    <input type="text" placeholder="Year" value={edu.year} onChange={(e) => { const u = [...educationHistory]; u[index].year = e.target.value; setEducationHistory(u); }} className="form-input" style={{ maxWidth: '100px' }} />
                    <button onClick={() => removeEducationRow(index)} className="btn btn-danger" style={{ padding: '8px' }}><X size={16} /></button>
                  </div>
                ))}
                <button onClick={addEducationRow} className="btn btn-secondary" style={{ fontSize: '0.8rem', marginBottom: '2rem' }}>+ Add Education</button>

                <h3 style={{ marginBottom: '1rem' }}>Employment History</h3>
                {employmentHistory.map((job, index) => (
                  <div key={index} className="form-row" style={{ marginBottom: '0.75rem' }}>
                    <input type="text" placeholder="Company" value={job.company} onChange={(e) => { const u = [...employmentHistory]; u[index].company = e.target.value; setEmploymentHistory(u); }} className="form-input" />
                    <input type="text" placeholder="Role" value={job.role} onChange={(e) => { const u = [...employmentHistory]; u[index].role = e.target.value; setEmploymentHistory(u); }} className="form-input" />
                    <input type="date" placeholder="Start Date" value={job.startDate || ''} onChange={(e) => { const u = [...employmentHistory]; u[index].startDate = e.target.value; setEmploymentHistory(u); }} className="form-input" />
                    <input type="date" placeholder="End Date" value={job.endDate || ''} onChange={(e) => { const u = [...employmentHistory]; u[index].endDate = e.target.value; setEmploymentHistory(u); }} className="form-input" />
                    <button onClick={() => removeEmploymentRow(index)} className="btn btn-danger" style={{ padding: '8px' }}><X size={16} /></button>
                  </div>
                ))}
                <button onClick={addEmploymentRow} className="btn btn-secondary" style={{ fontSize: '0.8rem' }}>+ Add Employment</button>

                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '2.5rem' }}>
                  <button onClick={() => setWizardStep(1)} className="btn btn-secondary">← Back</button>
                  <button onClick={async () => { await saveProgressToSupabase(2); setWizardStep(3); }} className="btn btn-primary">Next →</button>
                </div>
              </div>
            )}

            {wizardStep === 3 && (
              <div style={{ textAlign: 'center', padding: '0.5rem 0' }}>
                <h3 style={{ fontSize: '1.25rem', marginBottom: '0.75rem' }}>Address & Location Verification</h3>
                <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.85rem', maxWidth: '500px', margin: '0 auto 1.5rem', lineHeight: 1.6 }}>We'll show your entered address on the map, then cross-check it with your device GPS.</p>
                <div style={{ padding: '0.75rem 1rem', backgroundColor: 'rgba(0,0,0,0.025)', border: '1px solid var(--border-color)', borderRadius: '10px', marginBottom: '1.5rem', textAlign: 'left' }}>
                  <p style={{ margin: 0, fontSize: '0.7rem', color: 'var(--color-text-secondary)', textTransform: 'uppercase', fontWeight: 600 }}>Address Being Verified</p>
                  <p style={{ margin: '4px 0 0', fontSize: '0.95rem', color: 'var(--color-text-primary)' }}>{wizardPersonal.currentAddress || '—'}</p>
                  {addressCoords && <p style={{ margin: '4px 0 0', fontSize: '0.7rem', color: 'var(--color-text-muted)' }}>📍 {addressCoords.lat.toFixed(4)}, {addressCoords.lng.toFixed(4)}</p>}
                </div>
                <div style={{ width: '100%', height: '240px', borderRadius: '12px', overflow: 'hidden', border: '1px solid var(--border-color)', marginBottom: '1.5rem' }}>
                  {wizardPersonal.currentAddress ? (
                    <iframe title="Map" width="100%" height="100%" style={{ border: 0, display: 'block' }} src={addressCoords ? `https://www.openstreetmap.org/export/embed.html?bbox=${addressCoords.lng - 0.01},${addressCoords.lat - 0.01},${addressCoords.lng + 0.01},${addressCoords.lat + 0.01}&layer=mapnik&marker=${addressCoords.lat},${addressCoords.lng}` : `https://www.openstreetmap.org/export/embed.html?layer=mapnik&query=${encodeURIComponent(wizardPersonal.currentAddress)}`} allowFullScreen />
                  ) : (<div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>No address entered</div>)}
                </div>
                {locationVerifyStatus === 'idle' && (
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1rem' }}>
                    {!addressCoords && <div style={{ padding: '0.75rem 1rem', backgroundColor: 'var(--color-pending-bg)', borderRadius: '8px', fontSize: '0.8rem', color: 'var(--color-pending)', maxWidth: '380px' }}>⚠️ Please go back to Step 1 and select your address from the suggestions dropdown for accurate map placement.</div>}
                    <button onClick={handleVerifyLocation} className="btn btn-primary" style={{ padding: '0.8rem 2rem' }}><MapPin size={18} /> Verify My Location via GPS</button>
                    <p style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', margin: 0 }}>⚠️ GPS requires HTTPS. On localhost, use Skip below.</p>
                    <button onClick={() => { setLocationVerifyStatus('skipped'); setLocationVerified(true); }} style={{ background: 'none', border: 'none', color: 'var(--color-pending)', fontSize: '0.8rem', cursor: 'pointer', textDecoration: 'underline' }}>Skip — Testing on localhost / Remote Worker</button>
                  </div>
                )}
                {locationVerifyStatus === 'checking' && (<div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem' }}><div style={{ width: '32px', height: '32px', border: '3px solid var(--border-color)', borderTop: '3px solid var(--color-orange)', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} /><p style={{ color: 'var(--color-text-secondary)', fontSize: '0.875rem' }}>Fetching GPS and geocoding address…</p></div>)}
                {locationVerifyStatus === 'success' && (<div style={{ padding: '1.25rem', backgroundColor: 'var(--color-success-bg)', border: '1px solid rgba(16,185,129,0.25)', borderRadius: '12px', maxWidth: '380px', margin: '0 auto' }}><CheckCircle2 size={32} color="var(--color-success)" style={{ marginBottom: '0.5rem' }} /><h4 style={{ color: 'var(--color-text-primary)', marginBottom: '0.4rem' }}>Location Verified ✓</h4><p style={{ color: 'var(--color-text-secondary)', fontSize: '0.8rem', margin: 0 }}>Your GPS is <strong style={{ color: 'var(--color-text-primary)' }}>{locationDistance}m</strong> from entered address.</p></div>)}
                {locationVerifyStatus === 'failed' && (
                  <div style={{ padding: '1.25rem', backgroundColor: 'var(--color-danger-bg)', border: '1px solid rgba(239,68,68,0.25)', borderRadius: '12px', maxWidth: '380px', margin: '0 auto' }}>
                    <ShieldAlert size={32} color="var(--color-danger)" style={{ marginBottom: '0.5rem' }} />
                    <h4 style={{ color: 'var(--color-text-primary)', marginBottom: '0.4rem' }}>Verification Failed</h4>
                    <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.8rem', marginBottom: '1rem' }}>{locationDistance ? `GPS is ${locationDistance}m away (limit: 15km).` : 'Could not access GPS. Allow location permission and retry.'}</p>
                    <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center' }}>
                      <button onClick={() => { setLocationVerifyStatus('idle'); setLocationDistance(null); }} className="btn btn-secondary" style={{ fontSize: '0.8rem', padding: '0.5rem 1rem' }}>Retry</button>
                      <button onClick={() => { setLocationVerifyStatus('skipped'); setLocationVerified(true); }} className="btn btn-secondary" style={{ fontSize: '0.8rem', padding: '0.5rem 1rem', color: 'var(--color-pending)' }}>Skip (Remote Worker)</button>
                    </div>
                  </div>
                )}
                {locationVerifyStatus === 'skipped' && (<div style={{ padding: '1.25rem', backgroundColor: 'var(--color-pending-bg)', border: '1px solid rgba(245,158,11,0.25)', borderRadius: '12px', maxWidth: '380px', margin: '0 auto' }}><Clock size={32} color="var(--color-pending)" style={{ marginBottom: '0.5rem' }} /><h4 style={{ color: 'var(--color-text-primary)', marginBottom: '0.4rem' }}>Skipped — Remote Worker</h4><p style={{ color: 'var(--color-text-secondary)', fontSize: '0.8rem', margin: 0 }}>HR will manually verify your address.</p></div>)}
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '2.5rem' }}>
                  <button onClick={() => setWizardStep(2)} className="btn btn-secondary">← Back</button>
                  <button onClick={async () => { if (!locationVerified) { alert('Please verify or skip your location.'); return; } await saveProgressToSupabase(3); setWizardStep(4); }} className={locationVerified ? 'btn btn-primary' : 'btn btn-disabled'} disabled={!locationVerified}>Next →</button>
                </div>
              </div>
            )}

            {wizardStep === 4 && (
              <div style={{ textAlign: 'center', padding: '1.5rem' }}>
                <CheckCircle2 size={48} color={digiLockerDetails ? 'var(--color-success)' : 'var(--color-orange)'} style={{ marginBottom: '1rem' }} />
                <h3>Government Identity Verification</h3>
                <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.85rem', maxWidth: '500px', margin: '0.5rem auto 1.5rem' }}>Verify your Aadhaar & PAN via DigiLocker.</p>
                {digiLockerDetails ? (
                  <div style={{ maxWidth: '400px', margin: '0 auto', textAlign: 'left', backgroundColor: 'rgba(0,0,0,0.025)', padding: '1rem', borderRadius: '8px', border: '1px solid var(--color-success)' }}>
                    <p style={{ margin: 0, color: 'var(--color-success)', fontWeight: 600 }}>✓ Verification Successful</p>
                    <p style={{ margin: '4px 0 0', fontSize: '0.85rem' }}><strong>Name:</strong> {digiLockerDetails.nameOnAadhaar}</p>
                    <p style={{ margin: '2px 0 0', fontSize: '0.85rem' }}><strong>Aadhaar:</strong> {digiLockerDetails.aadhaarMasked}</p>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem' }}>
                    <button onClick={() => {
                      sessionStorage.setItem('digilocker_employee_id', activeEmployee.id);
                      const params = new URLSearchParams({ response_type: 'code', client_id: import.meta.env.VITE_DIGILOCKER_CLIENT_ID, redirect_uri: import.meta.env.VITE_DIGILOCKER_REDIRECT_URI, state: Math.random().toString(36).substring(2), scope: 'openid profile' });
                      window.location.href = `https://api.digitallocker.gov.in/public/oauth2/1/authorize?${params}`;
                    }} className="btn btn-primary">Verify with DigiLocker</button>
                    <button onClick={() => { setDigiLockerDetails({ aadhaarMasked: 'XXXX-XXXX-1234', panNumber: 'ABCDE1234F', nameOnAadhaar: activeEmployee.full_name, dobOnAadhaar: wizardPersonal.dob || '', genderOnAadhaar: wizardPersonal.gender || '', verifiedAt: new Date().toISOString(), skipped: true }); }} style={{ background: 'none', border: 'none', color: 'var(--color-pending)', fontSize: '0.8rem', cursor: 'pointer', textDecoration: 'underline' }}>Skip — DigiLocker verification pending activation</button>
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '2.5rem' }}>
                  <button onClick={() => setWizardStep(3)} className="btn btn-secondary">← Back</button>
                  <button onClick={async () => { await saveProgressToSupabase(4); setWizardStep(5); }} className={digiLockerDetails ? 'btn btn-primary' : 'btn btn-disabled'} disabled={!digiLockerDetails}>Next →</button>
                </div>
              </div>
            )}

            {wizardStep === 5 && (
              <div style={{ textAlign: 'center', padding: '0.5rem 0' }}>
                <h3 style={{ fontSize: '1.25rem', marginBottom: '0.5rem' }}>Live Photo Verification</h3>
                <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.85rem', maxWidth: '480px', margin: '0 auto 1.5rem', lineHeight: 1.6 }}>Take a live selfie to verify your identity. This will be reviewed by HR to prevent proxy registrations.</p>
                <div style={{ width: '100%', maxWidth: '400px', margin: '0 auto 1.5rem', borderRadius: '16px', overflow: 'hidden', border: '2px solid rgba(200,146,42,0.3)', backgroundColor: '#0a1628', aspectRatio: '4/3', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
                  {isCameraOpen && <video ref={videoRef} autoPlay playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }} />}
                  {selfieImage && !isCameraOpen && <img src={selfieImage} alt="Selfie" style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }} />}
                  {!isCameraOpen && !selfieImage && (<div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem', color: 'var(--color-text-muted)' }}><div style={{ width: '64px', height: '64px', borderRadius: '50%', border: '2px dashed rgba(200,146,42,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Users size={28} color="rgba(200,146,42,0.5)" /></div><p style={{ fontSize: '0.85rem', margin: 0 }}>Camera preview will appear here</p></div>)}
                  {isCameraOpen && (<div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}><div style={{ width: '180px', height: '220px', border: '2px solid rgba(200,146,42,0.6)', borderRadius: '50%', boxShadow: '0 0 0 9999px rgba(0,0,0,0.3)' }} /></div>)}
                </div>
                <canvas ref={canvasRef} style={{ display: 'none' }} />
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem' }}>
                  {!isCameraOpen && !selfieImage && <button onClick={startCamera} className="btn btn-primary" style={{ padding: '0.8rem 2rem' }}>Open Camera</button>}
                  {isCameraOpen && (<div style={{ display: 'flex', gap: '1rem' }}><button onClick={stopCamera} className="btn btn-secondary">Cancel</button><button onClick={captureSelfie} className="btn btn-primary" style={{ padding: '0.8rem 2rem' }}>📸 Take Photo</button></div>)}
                  {selfieImage && !isCameraOpen && (<div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem' }}><div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.5rem 1rem', backgroundColor: 'var(--color-success-bg)', borderRadius: '8px', border: '1px solid rgba(16,185,129,0.3)' }}><CheckCircle2 size={16} color="var(--color-success)" /><span style={{ fontSize: '0.85rem', color: 'var(--color-success)', fontWeight: 600 }}>Selfie captured successfully</span></div><button onClick={() => { setSelfieImage(null); startCamera(); }} className="btn btn-secondary" style={{ fontSize: '0.8rem' }}>Retake Photo</button></div>)}
                  <p style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)', margin: 0, maxWidth: '320px' }}>⚠️ Camera requires HTTPS on deployed site. On localhost this may not work — you can skip for testing.</p>
                  {!selfieImage && <button onClick={() => setWizardStep(6)} style={{ background: 'none', border: 'none', color: 'var(--color-pending)', fontSize: '0.8rem', cursor: 'pointer', textDecoration: 'underline' }}>Skip — Testing on localhost</button>}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '2.5rem' }}>
                  <button onClick={() => setWizardStep(4)} className="btn btn-secondary">← Back</button>
                  <button onClick={() => { stopCamera(); setWizardStep(6); }} className={selfieImage ? 'btn btn-primary' : 'btn btn-disabled'} disabled={!selfieImage}>Next →</button>
                </div>
              </div>
            )}

            {wizardStep === 6 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                <h3>Upload Documents</h3>
                <div className="form-group">
                  <label className="form-label" style={{ color: 'var(--color-orange)', textTransform: 'uppercase', fontSize: '0.75rem', letterSpacing: '0.08em' }}>Banking Details</label>
                  <div className="form-row">
                    <input type="text" placeholder="Bank Name" value={bankDetails.bankName} onChange={(e) => setBankDetails({ ...bankDetails, bankName: e.target.value })} className="form-input" />
                    <input type="text" placeholder="Account Number" value={bankDetails.accountNumber} onChange={(e) => setBankDetails({ ...bankDetails, accountNumber: e.target.value })} className="form-input" />
                    <input type="text" placeholder="IFSC Code" value={bankDetails.ifscCode} onChange={(e) => setBankDetails({ ...bankDetails, ifscCode: e.target.value })} className="form-input" />
                    <input type="text" placeholder="Branch Name" value={bankDetails.branchName} onChange={(e) => setBankDetails({ ...bankDetails, branchName: e.target.value })} className="form-input" />
                    <input type="text" placeholder="UAN Number" value={bankDetails.uanNumber} onChange={(e) => setBankDetails({ ...bankDetails, uanNumber: e.target.value })} className="form-input" />
                    <input type="text" placeholder="PF Number" value={bankDetails.pfNumber} onChange={(e) => setBankDetails({ ...bankDetails, pfNumber: e.target.value })} className="form-input" />
                  </div>
                </div>
                <div className="form-group"><label className="form-label">Degree Certificate (PDF/Image)</label><input type="file" onChange={(e) => handleFileUpload('degree', e)} className="form-input" />{docUploadState.degree && <p style={{ fontSize: '0.75rem', color: 'var(--color-success)', marginTop: '0.25rem' }}>✓ {docUploadState.degree}</p>}</div>
                <div className="form-group"><label className="form-label">Bank Proof (Passbook / Cancelled Cheque)</label><input type="file" onChange={(e) => handleFileUpload('bank_proof', e)} className="form-input" />{docUploadState.bank_proof && <p style={{ fontSize: '0.75rem', color: 'var(--color-success)', marginTop: '0.25rem' }}>✓ {docUploadState.bank_proof}</p>}</div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '2.5rem' }}>
                  <button onClick={() => setWizardStep(5)} className="btn btn-secondary">← Back</button>
                  <button onClick={() => setWizardStep(7)} className="btn btn-primary">Next →</button>
                </div>
              </div>
            )}

            {wizardStep === 7 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                <div style={{ textAlign: 'center', marginBottom: '0.5rem' }}>
                  <h3 style={{ fontSize: '1.2rem', marginBottom: '0.4rem' }}>Employee Self-Declaration Form</h3>
                  <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.82rem' }}>Please read carefully, initial each section, and submit.</p>
                </div>
                <div style={declSectionStyle}>
                  <h4 style={declTitleStyle}>1. Personal & Employment Details</h4>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                    <div><span style={declLabelStyle}>Full Name</span><p style={declValueStyle}>{activeEmployee.full_name}</p></div>
                    <div><span style={declLabelStyle}>Position</span><p style={declValueStyle}>{activeEmployee.position || '—'}</p></div>
                    <div><span style={declLabelStyle}>Date of Joining</span><p style={declValueStyle}>{wizardPersonal.dateOfJoining || '—'}</p></div>
                    <div><span style={declLabelStyle}>Work Email</span><p style={declValueStyle}>{activeEmployee.email}</p></div>
                  </div>
                </div>
                <div style={declSectionStyle}>
                  <h4 style={declTitleStyle}>2. Declaration of Authenticity</h4>
                  <p style={declTextStyle}>I hereby declare that all information, certificates, academic degrees, and employment history documents submitted by me during the recruitment and onboarding process are genuine, accurate, and true to the best of my knowledge.</p>
                  <div className="form-group" style={{ marginTop: '0.75rem', marginBottom: 0 }}><label className="form-label">Initial here to confirm</label><input type="text" maxLength={5} placeholder="e.g. A.K." value={declaration.authenticityInitial} onChange={(e) => setDeclaration({ ...declaration, authenticityInitial: e.target.value })} className="form-input" style={{ maxWidth: '120px' }} /></div>
                </div>
                <div style={declSectionStyle}>
                  <h4 style={declTitleStyle}>3. Conflict of Interest Declaration</h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '0.5rem' }}>
                    <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem', cursor: 'pointer' }}><input type="radio" name="conflict" value="none" checked={declaration.conflictType === 'none'} onChange={() => setDeclaration({ ...declaration, conflictType: 'none', conflictDetails: '' })} style={{ marginTop: '3px', accentColor: 'var(--color-orange)' }} /><span style={{ fontSize: '0.85rem', color: 'var(--color-text-primary)', lineHeight: 1.5 }}><strong>No Conflict:</strong> I declare that I do not have any direct or indirect business, financial, or personal interests that conflict with the interests of TOSBS, nor do I hold any secondary employment that impacts my role here.</span></label>
                    <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem', cursor: 'pointer' }}><input type="radio" name="conflict" value="potential" checked={declaration.conflictType === 'potential'} onChange={() => setDeclaration({ ...declaration, conflictType: 'potential' })} style={{ marginTop: '3px', accentColor: 'var(--color-orange)' }} /><span style={{ fontSize: '0.85rem', color: 'var(--color-text-primary)', lineHeight: 1.5 }}><strong>Potential Conflict:</strong> I have an interest or secondary engagement that might be perceived as a conflict of interest, detailed below.</span></label>
                    {declaration.conflictType === 'potential' && (<textarea placeholder="Describe the conflict of interest..." value={declaration.conflictDetails} onChange={(e) => setDeclaration({ ...declaration, conflictDetails: e.target.value })} className="form-input" style={{ minHeight: '80px', resize: 'vertical' }} />)}
                  </div>
                </div>
                <div style={declSectionStyle}>
                  <h4 style={declTitleStyle}>4. Confidentiality & NDA Acknowledgement</h4>
                  <p style={declTextStyle}>I acknowledge that during my employment, I will have access to confidential, proprietary, and trade secret information belonging to TOSBS. I declare that I will maintain strict confidentiality and will not disclose, misappropriate, or use this information outside of my official duties, both during and after my employment.</p>
                  <div className="form-group" style={{ marginTop: '0.75rem', marginBottom: 0 }}><label className="form-label">Initial here to confirm</label><input type="text" maxLength={5} placeholder="e.g. A.K." value={declaration.ndaInitial} onChange={(e) => setDeclaration({ ...declaration, ndaInitial: e.target.value })} className="form-input" style={{ maxWidth: '120px' }} /></div>
                </div>
                <div style={declSectionStyle}>
                  <h4 style={declTitleStyle}>5. Code of Conduct & Company Policies</h4>
                  <p style={declTextStyle}>I declare that I have received, read, and understood the TOSBS Employee Handbook, IT Usage Policy, and Code of Conduct. I agree to abide by all company rules, regulations, and workplace ethics policies.</p>
                  <div className="form-group" style={{ marginTop: '0.75rem', marginBottom: 0 }}><label className="form-label">Initial here to confirm</label><input type="text" maxLength={5} placeholder="e.g. A.K." value={declaration.codeInitial} onChange={(e) => setDeclaration({ ...declaration, codeInitial: e.target.value })} className="form-input" style={{ maxWidth: '120px' }} /></div>
                </div>
                <div style={declSectionStyle}>
                  <h4 style={declTitleStyle}>6. Medical & Fitness Declaration</h4>
                  <p style={declTextStyle}>I declare that I am physically and mentally fit to perform the essential duties of my assigned role. If you require any reasonable workplace accommodations due to a medical condition, please contact HR directly.</p>
                  <div className="form-group" style={{ marginTop: '0.75rem', marginBottom: 0 }}><label className="form-label">Initial here to confirm</label><input type="text" maxLength={5} placeholder="e.g. A.K." value={declaration.medicalInitial} onChange={(e) => setDeclaration({ ...declaration, medicalInitial: e.target.value })} className="form-input" style={{ maxWidth: '120px' }} /></div>
                </div>
                <div style={declSectionStyle}>
                  <h4 style={declTitleStyle}>7. Final Authorization & Sign-Off</h4>
                  <p style={declTextStyle}>I explicitly understand that if any declaration made in this form or any document provided by me is found to be false, misleading, or deliberately misrepresented, TOSBS reserves the right to take disciplinary action, up to and including immediate termination of employment without notice or compensation.</p>
                  <div style={{ marginTop: '1rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    <div className="form-group" style={{ marginBottom: 0 }}><label className="form-label">Place</label><input type="text" placeholder="City where you are signing" value={declaration.place} onChange={(e) => setDeclaration({ ...declaration, place: e.target.value })} className="form-input" style={{ maxWidth: '220px' }} /></div>
                    <div className="form-group" style={{ marginBottom: 0 }}><label className="form-label">Date</label><p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--color-text-primary)', fontWeight: 500 }}>{new Date().toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' })}</p></div>
                    <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem', cursor: 'pointer', marginTop: '0.5rem' }}><input type="checkbox" checked={declaration.agreed} onChange={(e) => setDeclaration({ ...declaration, agreed: e.target.checked })} style={{ marginTop: '3px', accentColor: 'var(--color-orange)', width: '16px', height: '16px' }} /><span style={{ fontSize: '0.85rem', color: 'var(--color-text-primary)', lineHeight: 1.6 }}>I, <strong style={{ color: 'var(--color-text-primary)' }}>{activeEmployee.full_name}</strong>, hereby confirm that all declarations made above are true and accurate. I understand the consequences of providing false information.</span></label>
                  </div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '1rem' }}>
                  <button onClick={() => setWizardStep(6)} className="btn btn-secondary">← Back</button>
                  <button onClick={() => {
                    if (!declaration.authenticityInitial || !declaration.ndaInitial || !declaration.codeInitial || !declaration.medicalInitial) { alert('Please initial all required sections before submitting.'); return; }
                    if (!declaration.place) { alert('Please enter the place of signing.'); return; }
                    if (!declaration.agreed) { alert('Please check the final authorization checkbox.'); return; }
                    if (declaration.conflictType === 'potential' && !declaration.conflictDetails) { alert('Please describe the conflict of interest details.'); return; }
                    handleWizardSubmit();
                  }} className="btn btn-primary">Submit Onboarding ✓</button>
                </div>
              </div>
            )}
          </div>
          <DigiLockerModal isOpen={isDigiModalOpen} onClose={() => setIsDigiModalOpen(false)} onVerifySuccess={handleDigiLockerSuccess} employeeName={activeEmployee.full_name} />
        </div>
      )}

      {/* VIEW 7: EMPLOYEE DASHBOARD */}
      {currentView === 'employee-status' && activeEmployee && (
        <div className="portal-shell" style={{ display: 'flex', width: '100%' }}>
          <div className="portal-sidebar" style={sidebarStyle}>
            <div style={sidebarHeaderStyle}>
              <div style={{ backgroundColor: '#ffffff', padding: '6px 12px', borderRadius: '8px', display: 'inline-flex', alignItems: 'center' }}>
                <img src="/Capture.JPG" alt="TOSBS" style={{ height: '32px', objectFit: 'contain' }} />
              </div>
            </div>
            <nav className="sidebar-nav" style={sidebarNavStyle}>
              <button onClick={() => { setAttendanceTab('overview'); loadTodayAttendance(activeEmployee.id); loadAttendanceHistory(activeEmployee.id); loadEmployeeLeaves(activeEmployee.id); computeSalary(activeEmployee.id, salaryMonth); }} className={attendanceTab === 'overview' ? 'sidebar-btn sidebar-btn-active' : 'sidebar-btn'} style={attendanceTab === 'overview' ? sidebarLinkActiveStyle : sidebarLinkStyle}><LayoutDashboard size={18} /><span>Overview</span></button>
              <button onClick={() => { setAttendanceTab('attendance'); loadTodayAttendance(activeEmployee.id); loadAttendanceHistory(activeEmployee.id); loadEmployeeLeaves(activeEmployee.id); computeSalary(activeEmployee.id, salaryMonth); }} className={attendanceTab === 'attendance' ? 'sidebar-btn sidebar-btn-active' : 'sidebar-btn'} style={attendanceTab === 'attendance' ? sidebarLinkActiveStyle : sidebarLinkStyle}><Clock size={18} /><span>Attendance</span></button>
              <button onClick={() => { setAttendanceTab('leave'); loadEmployeeLeaves(activeEmployee.id); loadTodayAttendance(activeEmployee.id); loadAttendanceHistory(activeEmployee.id); computeSalary(activeEmployee.id, salaryMonth); }} className={attendanceTab === 'leave' ? 'sidebar-btn sidebar-btn-active' : 'sidebar-btn'} style={attendanceTab === 'leave' ? sidebarLinkActiveStyle : sidebarLinkStyle}><CalendarDays size={18} /><span>Leave</span></button>
              <button onClick={() => { setAttendanceTab('salary'); computeSalary(activeEmployee.id, salaryMonth); loadTodayAttendance(activeEmployee.id); loadEmployeeLeaves(activeEmployee.id); }} className={attendanceTab === 'salary' ? 'sidebar-btn sidebar-btn-active' : 'sidebar-btn'} style={attendanceTab === 'salary' ? sidebarLinkActiveStyle : sidebarLinkStyle}><Award size={18} /><span>Salary</span></button>
              <button onClick={() => { setAttendanceTab('reimbursement'); loadReimbursements(activeEmployee.id); }} className={attendanceTab === 'reimbursement' ? 'sidebar-btn sidebar-btn-active' : 'sidebar-btn'} style={attendanceTab === 'reimbursement' ? sidebarLinkActiveStyle : sidebarLinkStyle}><CreditCard size={18} /><span>Reimbursement</span></button>
              <button onClick={() => { setAttendanceTab('resignation'); loadEmployeeResignation(activeEmployee.id); }} className={attendanceTab === 'resignation' ? 'sidebar-btn sidebar-btn-active' : 'sidebar-btn'} style={attendanceTab === 'resignation' ? sidebarLinkActiveStyle : sidebarLinkStyle}><UserMinus size={18} /><span>Resignation</span></button>
              {(isNewJoiner(activeEmployee) || myOfferLetter?.data) && (
                <button onClick={() => { setAttendanceTab('offer-letter'); loadEmployeeOfferLetter(activeEmployee.id); }} className={attendanceTab === 'offer-letter' ? 'sidebar-btn sidebar-btn-active' : 'sidebar-btn'} style={attendanceTab === 'offer-letter' ? sidebarLinkActiveStyle : sidebarLinkStyle}><FileCheck size={18} /><span>Offer Letter</span></button>
              )}
              {myRelievingLetter?.data && (
                <button onClick={() => { setAttendanceTab('relieving-letter'); }} className={attendanceTab === 'relieving-letter' ? 'sidebar-btn sidebar-btn-active' : 'sidebar-btn'} style={attendanceTab === 'relieving-letter' ? sidebarLinkActiveStyle : sidebarLinkStyle}><FileText size={18} /><span>Relieving Letter</span></button>
              )}
              {myExperienceLetter?.data && (
                <button onClick={() => { setAttendanceTab('experience-letter'); }} className={attendanceTab === 'experience-letter' ? 'sidebar-btn sidebar-btn-active' : 'sidebar-btn'} style={attendanceTab === 'experience-letter' ? sidebarLinkActiveStyle : sidebarLinkStyle}><Award size={18} /><span>Experience Letter</span></button>
              )}
              <button 
                onClick={() => { setAttendanceTab('performance'); loadEmployeePerformanceData(activeEmployee.id); }} 
                className={attendanceTab === 'performance' ? 'sidebar-btn sidebar-btn-active' : 'sidebar-btn'} 
                style={attendanceTab === 'performance' ? sidebarLinkActiveStyle : sidebarLinkStyle}
              >
                <CheckSquare size={18} /><span>My Tasks</span>
                {employeeTasks.filter(t => t.status === 'assigned').length > 0 && (
                  <span style={badgeCountStyle}>{employeeTasks.filter(t => t.status === 'assigned').length}</span>
                )}
              </button>
            </nav>
            <div style={sidebarUserStyle}>
              <div className="avatar-circle" style={{ width: '32px', height: '32px', fontSize: '0.8rem' }}>{activeEmployee.full_name?.charAt(0)}</div>
              <div style={{ flexGrow: 1, minWidth: 0, marginLeft: '0.75rem' }}>
                <p style={{ margin: 0, fontSize: '0.85rem', fontWeight: 600, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{activeEmployee.full_name}</p>
                <p style={{ margin: 0, fontSize: '0.7rem', color: 'var(--color-text-secondary)' }}>{activeEmployee.position || 'Employee'}</p>
              </div>
              <button onClick={handleEmployeeLogout} style={logoutButtonStyle} title="Sign Out"><LogOut size={16} /></button>
            </div>
          </div>

          <div className="main-content">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '2rem' }}>
              <div>
                <h1 style={{ fontSize: '1.8rem', fontWeight: 800 }}>My Dashboard</h1>
                <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.9rem', marginTop: '0.25rem' }}>Track your onboarding progress and submitted details</p>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', position: 'relative' }}>
                {(() => {
                  const empUnread = getUnreadCountForActor(activeEmployee);
                  return (
                    <button
                      type="button"
                      onClick={() => setIsNotificationCenterOpen(true)}
                      className="btn btn-secondary"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '0.45rem 0.85rem', fontSize: '0.8rem', borderColor: empUnread > 0 ? '#f59e0b' : undefined }}
                      title="Open Notification Centre"
                    >
                      <Bell size={15} color={empUnread > 0 ? '#d97706' : undefined} />
                      <span>Notifications</span>
                      {empUnread > 0 && (
                        <span style={{ padding: '1px 7px', borderRadius: '10px', fontSize: '0.7rem', fontWeight: 800, backgroundColor: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca' }}>
                          {empUnread}
                        </span>
                      )}
                    </button>
                  );
                })()}
                <button
                  onClick={() => setShowNotifications(!showNotifications)}
                  className={(celebrations.length > 0 || notifications.length > 0 || wishesReceived.length > 0) ? 'notif-bell-active' : ''}
                  style={{ ...logoutButtonStyle, position: 'relative', color: 'var(--color-text-primary)', backgroundColor: 'var(--bg-tertiary)', padding: '0.6rem' }}
                  title="Celebrations & Announcements"
                >
                  <Bell size={20} />
                  {(celebrations.length > 0 || notifications.length > 0 || wishesReceived.length > 0) && (
                    <span className="notif-dot" style={{ position: 'absolute', top: '-2px', right: '-2px', width: '10px', height: '10px', borderRadius: '50%', backgroundColor: 'var(--color-danger)', border: '2px solid var(--bg-secondary)' }} />
                  )}
                </button>
                {showNotifications && (
                  <div style={notifPanelStyle}>
                    <div style={{ padding: '1rem 1.25rem', borderBottom: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <Bell size={16} color="var(--color-orange)" /><h4 style={{ margin: 0, fontSize: '0.95rem' }}>Celebrations & Alerts</h4>
                      </div>
                      <button
                        type="button"
                        onClick={() => { setShowNotifications(false); setIsNotificationCenterOpen(true); }}
                        style={{ padding: '3px 8px', fontSize: '0.72rem', fontWeight: 700, borderRadius: '6px', backgroundColor: '#fffbeb', border: '1px solid #fde68a', color: '#b45309', cursor: 'pointer' }}
                      >
                        Notification Centre
                      </button>
                    </div>
                    <div style={{ maxHeight: '420px', overflowY: 'auto', padding: '0.75rem' }}>
                      {festivalsToday.map((f, i) => (
                        <div key={`hfest-${i}`} className="notif-card notif-celebration-bg" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.85rem', borderRadius: '10px', border: '1px solid rgba(200,146,42,0.3)', marginBottom: '0.6rem' }}>
                          <span style={{ fontSize: '1.5rem' }} className="notif-gift-icon">{f.emoji}</span>
                          <p style={{ margin: 0, fontSize: '0.85rem', fontWeight: 700 }}>Happy {f.name}! 🎉</p>
                        </div>
                      ))}
                      {celebrations.filter(c => c.employeeId !== activeEmployee.id).length === 0 && wishesReceived.length === 0 && notifications.length === 0 && festivalsToday.length === 0 ? (
                        <p style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--color-text-muted)', fontSize: '0.85rem', margin: 0 }}>No new notifications right now.</p>
                      ) : (
                        <>
                          {celebrations.filter(c => c.employeeId !== activeEmployee.id).map((c, i) => (
                            <div key={`cel-${i}`} style={celebrationCardStyle}>
                              <div style={{ fontSize: '1.5rem' }}>{c.type === 'birthday' ? '🎂' : '🎊'}</div>
                              <div style={{ flexGrow: 1 }}>
                                <p style={{ margin: 0, fontWeight: 700, fontSize: '0.85rem' }}>{c.name}</p>
                                <p style={{ margin: '2px 0 0', fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
                                  {c.type === 'birthday' ? "🎉 It's their birthday today!" : "🎉 Work anniversary today!"}
                                </p>
                              </div>
                              <button
                                onClick={() => sendWish(c.employeeId, c.type)}
                                disabled={sentWishesToday.includes(c.employeeId)}
                                className={sentWishesToday.includes(c.employeeId) ? 'btn btn-disabled' : 'btn btn-primary'}
                                style={{ fontSize: '0.72rem', padding: '0.4rem 0.7rem', whiteSpace: 'nowrap' }}
                              >
                                {sentWishesToday.includes(c.employeeId) ? '✓ Wished' : 'Wish 🎉'}
                              </button>
                            </div>
                          ))}
                          {celebrations.some(c => c.employeeId === activeEmployee.id) && (
                            <div style={{ ...celebrationCardStyle, background: 'linear-gradient(135deg, rgba(200,146,42,0.12), rgba(200,146,42,0.04))' }}>
                              <div style={{ fontSize: '1.5rem' }}><Gift size={22} color="var(--color-orange)" /></div>
                              <p style={{ margin: 0, fontSize: '0.85rem', fontWeight: 600 }}>It's your special day today! 🎉 Happy Celebrations from TOSBS!</p>
                            </div>
                          )}
                          {wishesReceived.map((w, i) => (
                            <div key={`wish-${i}`} style={wishCardStyle}>
                              <p style={{ margin: 0, fontSize: '0.82rem' }}><strong>{w.from_name}</strong> wished you:</p>
                              <p style={{ margin: '4px 0 0', fontSize: '0.85rem', color: 'var(--color-orange)', fontWeight: 600 }}>{w.message}</p>
                            </div>
                          ))}
                          {notifications
                            .filter(n => {
                              if (!n.is_announcement) return true;
                              const { startDate, endDate } = getAnnouncementDates(n);
                              const todayStr = istDate();
                              if (startDate && startDate > todayStr) return false;
                              if (endDate && endDate < todayStr) return false;
                              return true;
                            })
                            .map((n, i) => {
                              const { startDate, endDate, cleanMessage } = getAnnouncementDates(n);
                              return (
                                <div key={`notif-${i}`} style={announcementCardStyle}>
                                  <p style={{ margin: 0, fontWeight: 700, fontSize: '0.85rem' }}>{n.title}</p>
                                  {cleanMessage && <p style={{ margin: '4px 0 0', fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>{cleanMessage}</p>}
                                  <p style={{ margin: '6px 0 0', fontSize: '0.7rem', color: 'var(--color-text-muted)' }}>
                                    {n.is_announcement && startDate ? `${new Date(startDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}${endDate ? ` – ${new Date(endDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}` : ''}` : new Date(n.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
                                  </p>
                                </div>
                              );
                            })
                          }
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {attendanceTab === 'overview' && (
              <>
                {/* TOSBS Logo Banner */}
                <div className="glass-card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1rem', marginBottom: '1.5rem', padding: '1.5rem' }}>
                  <img src="/Capture.JPG" alt="TOSBS" style={{ height: '48px' }} />
                  <div style={{ borderLeft: '1px solid var(--border-color)', paddingLeft: '1rem' }}>
                    <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, color: 'var(--color-orange)' }}>TOSBS</h2>
                    <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>Employee Onboarding & Workforce Portal</p>
                  </div>
                </div>

                {/* Notifications Bar — festivals, birthdays, wishes, announcements */}
                <div className="glass-card" style={{ marginBottom: '1.5rem' }}>
                  <h3 style={{ fontSize: '1rem', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <Bell size={16} color="var(--color-orange)" /> Celebrations & Announcements
                  </h3>
                  {festivalsToday.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', marginBottom: '0.85rem' }}>
                      {festivalsToday.map((f, i) => (
                        <div key={`fest-${i}`} className="notif-card notif-celebration-bg" style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', padding: '1rem', borderRadius: '10px', border: '1px solid rgba(200,146,42,0.3)' }}>
                          <span style={{ fontSize: '1.8rem' }} className="notif-gift-icon">{f.emoji}</span>
                          <p style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700 }}>Happy {f.name}! 🎉 Wishing everyone at TOSBS a joyful celebration.</p>
                        </div>
                      ))}
                    </div>
                  )}
                  {celebrations.length === 0 && wishesReceived.length === 0 && notifications.length === 0 && festivalsToday.length === 0 ? (
                    <p style={{ margin: 0, color: 'var(--color-text-muted)', fontSize: '0.85rem', textAlign: 'center', padding: '0.5rem 0' }}>No celebrations or announcements today. Check back tomorrow! 🎉</p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>

                      {celebrations.some(c => c.employeeId === activeEmployee.id) && (
                        <div className="notif-card notif-celebration-bg" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.9rem', borderRadius: '10px', border: '1px solid rgba(200,146,42,0.3)' }}>
                          <Gift size={22} color="var(--color-orange)" className="notif-gift-icon" />
                          <p style={{ margin: 0, fontSize: '0.9rem', fontWeight: 700 }}>It's your special day today! 🎉 Happy Celebrations from TOSBS!</p>
                        </div>
                      )}

                      {celebrations.filter(c => c.employeeId !== activeEmployee.id).map((c, i) => (
                        <div key={`ov-cel-${i}`} className="notif-card" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.9rem', borderRadius: '10px', backgroundColor: 'rgba(0,0,0,0.02)', border: '1px solid var(--border-color)', animationDelay: `${i * 0.06}s` }}>
                          <div style={{ fontSize: '1.4rem' }}>{c.type === 'birthday' ? '🎂' : '🎊'}</div>
                          <div style={{ flexGrow: 1 }}>
                            <p style={{ margin: 0, fontWeight: 700, fontSize: '0.87rem' }}>{c.name}</p>
                            <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>{c.type === 'birthday' ? "It's their birthday today!" : "Work anniversary today!"}</p>
                          </div>
                          <button
                            onClick={() => sendWish(c.employeeId, c.type)}
                            disabled={sentWishesToday.includes(c.employeeId)}
                            className={(sentWishesToday.includes(c.employeeId) ? 'btn btn-disabled' : 'btn btn-primary') + ' notif-wish-btn'}
                            style={{ fontSize: '0.75rem', padding: '0.45rem 0.8rem', whiteSpace: 'nowrap' }}
                          >
                            {sentWishesToday.includes(c.employeeId) ? '✓ Wished' : 'Wish 🎉'}
                          </button>
                        </div>
                      ))}

                      {wishesReceived.map((w, i) => (
                        <div key={`ov-wish-${i}`} className="notif-card" style={{ padding: '0.9rem', borderRadius: '10px', backgroundColor: 'rgba(16,185,129,0.06)', border: '1px solid rgba(16,185,129,0.15)', animationDelay: `${(celebrations.length + i) * 0.06}s` }}>
                          <p style={{ margin: 0, fontSize: '0.85rem' }}><strong>{w.from_name}</strong> wished you:</p>
                          <p style={{ margin: '4px 0 0', fontSize: '0.88rem', color: 'var(--color-orange)', fontWeight: 600 }}>{w.message}</p>
                        </div>
                      ))}

                      {notifications
                        .filter(n => {
                          if (!n.is_announcement) return false;
                          const { startDate, endDate } = getAnnouncementDates(n);
                          const todayStr = istDate();
                          if (startDate && startDate > todayStr) return false;
                          if (endDate && endDate < todayStr) return false;
                          return true;
                        })
                        .map((ann, i) => {
                          const { startDate, endDate, cleanMessage } = getAnnouncementDates(ann);
                          return (
                            <div key={`ann-${i}`} style={{ borderRadius: '12px', overflow: 'hidden', border: '1px solid rgba(200,146,42,0.25)', animation: `slideUp 0.${i+3}s ease both`, marginBottom: '0.75rem' }}>
                              {ann.image_url && <img src={ann.image_url} alt={ann.title} style={{ width: '100%', maxHeight: '180px', objectFit: 'cover', display: 'block' }} />}
                              <div style={{ padding: '0.85rem 1rem', backgroundColor: 'rgba(200,146,42,0.06)' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.3rem' }}>
                                  <span style={{ fontSize: '1rem', animation: 'pulse 2s infinite' }}>📢</span>
                                  <p style={{ margin: 0, fontWeight: 700, fontSize: '0.9rem', color: '#fff' }}>{ann.title}</p>
                                </div>
                                {cleanMessage && <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>{cleanMessage}</p>}
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '6px' }}>
                                  <p style={{ margin: 0, fontSize: '0.7rem', color: 'var(--color-orange)' }}>
                                    {startDate ? new Date(startDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : ''}
                                    {endDate ? ` – ${new Date(endDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}` : ''}
                                  </p>
                                </div>
                              </div>
                            </div>
                          );
                        })
                      }
                      {notifications.filter(n => !n.is_announcement).map((n, i) => (
                        <div key={`ov-notif-${i}`} className="notif-card" style={{ padding: '0.9rem', borderRadius: '10px', backgroundColor: 'rgba(59,130,246,0.06)', border: '1px solid rgba(59,130,246,0.15)', animationDelay: `${(celebrations.length + wishesReceived.length + i) * 0.06}s` }}>
                          <p style={{ margin: 0, fontWeight: 700, fontSize: '0.87rem' }}>{n.title}</p>
                          {n.message && <p style={{ margin: '4px 0 0', fontSize: '0.82rem', color: 'var(--color-text-secondary)' }}>{n.message}</p>}
                          <p style={{ margin: '6px 0 0', fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>{new Date(n.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="glass-card" style={{ display: 'flex', alignItems: 'center', gap: '1.5rem', marginBottom: '1.5rem', padding: '1.5rem' }}>
                  <div className="avatar-circle" style={{ width: '64px', height: '64px', fontSize: '1.5rem', flexShrink: 0 }}>{activeEmployee.full_name?.charAt(0)}</div>
                  <div style={{ flexGrow: 1 }}>
                    <h2 style={{ fontSize: '1.25rem', marginBottom: '0.2rem' }}>{activeEmployee.full_name}</h2>
                    <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.85rem', margin: 0 }}>{activeEmployee.email}</p>
                    <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.85rem', margin: '2px 0 0' }}>{activeEmployee.position || 'Position not assigned'}</p>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <p style={{ margin: 0, fontSize: '0.72rem', color: 'var(--color-text-muted)', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.04em' }}>Onboarding Status</p>
                    <div style={{ marginTop: '0.4rem' }}>{getStatusBadge(activeEmployee.status)}</div>
                  </div>
                </div>

                {/* Offer Letter Quick Access Card (New Joiners & Issued Letters Only) */}
                {(isNewJoiner(activeEmployee) || myOfferLetter?.data) && (
                  <div className="glass-card" style={{ marginBottom: '1.5rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem', background: myOfferLetter?.data ? 'linear-gradient(135deg, rgba(200,146,42,0.1), rgba(200,146,42,0.02))' : 'var(--bg-secondary)', border: '1px solid rgba(200,146,42,0.25)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                      <div style={{ width: '44px', height: '44px', borderRadius: '10px', backgroundColor: 'rgba(200,146,42,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <FileCheck size={24} color="#c8922a" />
                      </div>
                      <div>
                        <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>Appointment Cum Offer Letter</h3>
                        <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                          {myOfferLetter?.data ? 'Official 5-page employment contract with CTC computation issued.' : 'Awaiting HR generation and issuance.'}
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => {
                        setAttendanceTab('offer-letter');
                        loadEmployeeOfferLetter(activeEmployee.id);
                      }}
                      className="btn btn-primary"
                      style={{ fontSize: '0.85rem', padding: '0.5rem 1rem' }}
                    >
                      {myOfferLetter?.data ? 'View & Download Offer Letter ➔' : 'Check Offer Letter Status ➔'}
                    </button>
                  </div>
                )}

                {/* Official Exit Documents Banner (If Issued) */}
                {(myRelievingLetter?.data || myExperienceLetter?.data) && (
                  <div className="glass-card" style={{ marginBottom: '1.5rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem', background: 'linear-gradient(135deg, rgba(16,185,129,0.08), rgba(16,185,129,0.02))', border: '1px solid rgba(16,185,129,0.25)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                      <div style={{ width: '44px', height: '44px', borderRadius: '10px', backgroundColor: 'rgba(16,185,129,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <Award size={24} color="#10b981" />
                      </div>
                      <div>
                        <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>Official Exit Documents Issued</h3>
                        <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                          {[myRelievingLetter?.data && 'Relieving Letter', myExperienceLetter?.data && 'Experience Letter'].filter(Boolean).join(' & ')} available for viewing and PDF download.
                        </p>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      {myRelievingLetter?.data && (
                        <button
                          onClick={() => setAttendanceTab('relieving-letter')}
                          className="btn btn-secondary"
                          style={{ fontSize: '0.82rem', padding: '0.45rem 0.9rem' }}
                        >
                          Relieving Letter ➔
                        </button>
                      )}
                      {myExperienceLetter?.data && (
                        <button
                          onClick={() => setAttendanceTab('experience-letter')}
                          className="btn btn-primary"
                          style={{ fontSize: '0.82rem', padding: '0.45rem 0.9rem' }}
                        >
                          Experience Letter ➔
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="glass-card" style={{ marginBottom: '1.5rem' }}>
                  <h3 style={{ fontSize: '1rem', marginBottom: '1.25rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem' }}>Onboarding Checklist</h3>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    {[
                      { label: 'Account Created', done: true },
                      { label: 'Personal Details Submitted', done: ['details_filled', 'digilocker_verified', 'approved'].includes(activeEmployee.status) },
                      { label: 'Location Verified', done: ['details_filled', 'digilocker_verified', 'approved'].includes(activeEmployee.status) },
                      { label: 'DigiLocker Identity Verified', done: ['digilocker_verified', 'approved'].includes(activeEmployee.status) },
                      { label: 'Documents Uploaded', done: ['digilocker_verified', 'approved'].includes(activeEmployee.status) },
                      { label: 'HR Approval', done: activeEmployee.status === 'approved' },
                    ].map((item, i) => (
                      <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                        <div style={{ width: '22px', height: '22px', borderRadius: '50%', backgroundColor: item.done ? 'var(--color-success-bg)' : 'var(--bg-tertiary)', border: `2px solid ${item.done ? 'var(--color-success)' : 'var(--border-color)'}`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                          {item.done && <Check size={12} color="var(--color-success)" />}
                        </div>
                        <span style={{ fontSize: '0.9rem', color: item.done ? 'var(--color-text-primary)' : 'var(--color-text-muted)', fontWeight: item.done ? 500 : 400 }}>{item.label}</span>
                        {i === 5 && !item.done && <span className="badge badge-pending" style={{ marginLeft: 'auto', fontSize: '0.65rem' }}>Awaiting HR</span>}
                        {i === 5 && item.done && <span className="badge badge-success" style={{ marginLeft: 'auto', fontSize: '0.65rem' }}>Approved ✓</span>}
                      </div>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem' }}>
                  <div className="glass-card">
                    <h3 style={{ fontSize: '0.95rem', marginBottom: '1rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem' }}>Personal Details</h3>
                    <EmpDetailRow label="Phone" value={activeEmpDetails?.phone_number} />
                    <EmpDetailRow label="Date of Birth" value={activeEmpDetails?.dob} />
                    <EmpDetailRow label="Gender" value={activeEmpDetails?.gender} />
                    <EmpDetailRow label="Permanent Address" value={activeEmpDetails?.permanent_address} />
                    <EmpDetailRow label="Current Address" value={activeEmpDetails?.current_address} />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                    <div className="glass-card">
                      <h3 style={{ fontSize: '0.95rem', marginBottom: '1rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem' }}>Location Verification</h3>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.5rem' }}>
                        {activeEmpDetails?.location_verified ? <span className="badge badge-success">✓ GPS Verified</span> : <span className="badge badge-pending">Skipped / Unverified</span>}
                        {activeEmpDetails?.location_distance_m != null && <span style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>{activeEmpDetails.location_distance_m}m from address</span>}
                      </div>
                    </div>
                    <div className="glass-card">
                      <h3 style={{ fontSize: '0.95rem', marginBottom: '1rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem' }}>Banking Details</h3>
                      <EmpDetailRow label="Bank" value={activeEmpDetails?.bank_name} />
                      <EmpDetailRow label="Account No." value={activeEmpDetails?.account_number} />
                      <EmpDetailRow label="IFSC" value={activeEmpDetails?.ifsc_code} />
                    </div>
                  </div>
                  <div className="glass-card">
                    <h3 style={{ fontSize: '0.95rem', marginBottom: '1rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem' }}>DigiLocker Verification</h3>
                    <EmpDetailRow label="Aadhaar" value={activeEmpDetails?.digilocker?.aadhaar_masked} />
                    <EmpDetailRow label="PAN" value={activeEmpDetails?.digilocker?.pan_number} />
                    <EmpDetailRow label="Name on Aadhaar" value={activeEmpDetails?.digilocker?.name_on_aadhaar} />
                  </div>
                  <div className="glass-card">
                    <h3 style={{ fontSize: '0.95rem', marginBottom: '1rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem' }}>Uploaded Documents</h3>
                    {activeEmpDetails?.docs?.length > 0 ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                        {activeEmpDetails.docs.map((doc, i) => (
                          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.5rem', backgroundColor: 'rgba(0,0,0,0.025)', borderRadius: '6px' }}>
                            <FileText size={14} color="var(--color-orange)" /><span style={{ fontSize: '0.82rem' }}>{doc.document_type?.toUpperCase()}: {doc.file_name}</span>
                          </div>
                        ))}
                      </div>
                    ) : <p style={{ color: 'var(--color-text-muted)', fontSize: '0.85rem', margin: 0 }}>No documents uploaded.</p>}
                  </div>
                </div>
              </>
            )}

            {attendanceTab === 'attendance' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                <div className="glass-card">
                  <h3 style={{ fontSize: '1rem', marginBottom: '1.25rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem' }}>Today — {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })}</h3>
                  {(() => {
                    const isCheckedIn = Boolean(todayAttendance && todayAttendance.check_in_time);
                    const isCheckedOut = Boolean(todayAttendance && todayAttendance.check_out_time);

                    return (
                      <>
                        {isCheckedIn ? (
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem' }}>
                            <div style={{ padding: '1rem', backgroundColor: todayAttendance.work_type === 'wfh' ? 'rgba(245,158,11,0.08)' : 'rgba(16,185,129,0.08)', borderRadius: '10px', border: `1px solid ${todayAttendance.work_type === 'wfh' ? 'rgba(245,158,11,0.25)' : 'rgba(16,185,129,0.2)'}` }}>
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
                                <p style={{ margin: 0, fontSize: '0.72rem', color: todayAttendance.work_type === 'wfh' ? 'var(--color-pending)' : 'var(--color-success)', fontWeight: 700, textTransform: 'uppercase' }}>
                                  {todayAttendance.work_type === 'wfh' ? '🏠 Checked In (WFH)' : '🏢 Checked In (Office)'}
                                </p>
                                <span className={`badge ${todayAttendance.work_type === 'wfh' ? 'badge-pending' : 'badge-success'}`} style={{ fontSize: '0.7rem' }}>
                                  {todayAttendance.work_type === 'wfh' ? 'WFH' : 'In Office'}
                                </span>
                              </div>
                              <p style={{ margin: 0, fontSize: '1.5rem', fontWeight: 800, color: 'var(--color-text-primary)' }}>
                                {todayAttendance.check_in_time ? new Date(todayAttendance.check_in_time).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—'}
                              </p>
                              {todayAttendance.check_in_distance_m !== null && todayAttendance.check_in_distance_m !== undefined && (
                                <p style={{ margin: '4px 0 0', fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>{todayAttendance.check_in_distance_m}m from office</p>
                              )}
                              {todayAttendance.wfh_reason && <p style={{ margin: '4px 0 0', fontSize: '0.73rem', color: 'var(--color-pending)' }}>Reason: {todayAttendance.wfh_reason}</p>}
                              {todayAttendance.check_in_photo && <img src={todayAttendance.check_in_photo} alt="In" style={{ width: '60px', height: '60px', borderRadius: '8px', objectFit: 'cover', marginTop: '0.75rem', transform: 'scaleX(-1)' }} />}
                            </div>
                            <div style={{ padding: '1rem', backgroundColor: isCheckedOut ? 'rgba(59,130,246,0.08)' : 'rgba(0,0,0,0.025)', borderRadius: '10px', border: `1px solid ${isCheckedOut ? 'rgba(59,130,246,0.2)' : 'var(--border-color)'}` }}>
                              {isCheckedOut ? (
                                <>
                                  <p style={{ margin: '0 0 0.5rem', fontSize: '0.72rem', color: 'var(--color-info)', fontWeight: 700, textTransform: 'uppercase' }}>✓ Checked Out</p>
                                  <p style={{ margin: 0, fontSize: '1.5rem', fontWeight: 800, color: 'var(--color-text-primary)' }}>{new Date(todayAttendance.check_out_time).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</p>
                                  <p style={{ margin: '4px 0 0', fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>{todayAttendance.work_hours}h worked</p>
                                  {todayAttendance.check_out_photo && <img src={todayAttendance.check_out_photo} alt="Out" style={{ width: '60px', height: '60px', borderRadius: '8px', objectFit: 'cover', marginTop: '0.75rem', transform: 'scaleX(-1)' }} />}
                                </>
                              ) : (<><p style={{ margin: '0 0 0.5rem', fontSize: '0.72rem', color: 'var(--color-text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>Not Checked Out</p><p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>Check out when you leave</p></>)}
                            </div>
                          </div>
                        ) : todayAttendance && todayAttendance.status === 'holiday' ? (
                          <div style={{ padding: '1rem', backgroundColor: 'rgba(59,130,246,0.08)', borderRadius: '10px', border: '1px solid rgba(59,130,246,0.25)' }}>
                            <p style={{ margin: 0, fontSize: '0.9rem', fontWeight: 700, color: 'var(--color-info)' }}>🎉 Paid Holiday Today</p>
                            <p style={{ margin: '4px 0 0', fontSize: '0.78rem', color: 'var(--color-text-muted)' }}>
                              {todayAttendance.wfh_reason || 'Marked as a paid company holiday.'}
                            </p>
                          </div>
                        ) : todayAttendance && todayAttendance.status === 'leave' ? (
                          <div style={{ padding: '1rem', backgroundColor: 'rgba(59,130,246,0.08)', borderRadius: '10px', border: '1px solid rgba(59,130,246,0.2)' }}>
                            <p style={{ margin: 0, fontSize: '0.88rem', fontWeight: 600, color: 'var(--color-info)' }}>🏖️ On Leave Today</p>
                            <p style={{ margin: '4px 0 0', fontSize: '0.78rem', color: 'var(--color-text-muted)' }}>Approved leave recorded for today.</p>
                          </div>
                        ) : todayAttendance && todayAttendance.status === 'absent' ? (
                          <div style={{ padding: '1rem', backgroundColor: 'rgba(239,68,68,0.08)', borderRadius: '10px', border: '1px solid rgba(239,68,68,0.2)' }}>
                            <p style={{ margin: 0, fontSize: '0.88rem', fontWeight: 600, color: 'var(--color-danger)' }}>Marked as Absent</p>
                            <p style={{ margin: '4px 0 0', fontSize: '0.78rem', color: 'var(--color-text-muted)' }}>You haven't checked in yet today. Use the button below to check in.</p>
                          </div>
                        ) : isDateHoliday(istDate(), holidays) ? (
                          <div style={{ padding: '1rem', backgroundColor: 'rgba(59,130,246,0.08)', borderRadius: '10px', border: '1px solid rgba(59,130,246,0.25)' }}>
                            <p style={{ margin: 0, fontSize: '0.9rem', fontWeight: 700, color: 'var(--color-info)' }}>🎉 Paid Company Holiday Today</p>
                            <p style={{ margin: '4px 0 0', fontSize: '0.78rem', color: 'var(--color-text-muted)' }}>Today is configured as a paid company holiday.</p>
                          </div>
                        ) : <p style={{ color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>No attendance marked today.</p>}
                      </>
                    );
                  })()}
                </div>

                {(!todayAttendance || !todayAttendance.check_in_time || !todayAttendance.check_out_time) && (
                  <div className="glass-card">
                    <h3 style={{ fontSize: '1rem', marginBottom: '1.25rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem' }}>
                      {(!todayAttendance || !todayAttendance.check_in_time) ? '📍 Mark Check In' : '📍 Mark Check Out'}
                    </h3>
                    <div style={{ width: '100%', maxWidth: '320px', margin: '0 auto 1.25rem', borderRadius: '12px', overflow: 'hidden', border: '2px solid rgba(200,146,42,0.3)', backgroundColor: '#0a1628', aspectRatio: '4/3', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
                      {isAttendanceCameraOpen && <video ref={attendanceVideoRef} autoPlay playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }} />}
                      {attendancePhoto && !isAttendanceCameraOpen && <img src={attendancePhoto} alt="Attendance" style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }} />}
                      {!isAttendanceCameraOpen && !attendancePhoto && (<div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem', color: 'var(--color-text-muted)' }}><Users size={28} color="rgba(200,146,42,0.5)" /><p style={{ fontSize: '0.8rem', margin: 0 }}>Take a selfie to mark attendance</p></div>)}
                      {isAttendanceCameraOpen && (<div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}><div style={{ width: '140px', height: '170px', border: '2px solid rgba(200,146,42,0.6)', borderRadius: '50%', boxShadow: '0 0 0 9999px rgba(0,0,0,0.3)' }} /></div>)}
                    </div>
                    <canvas ref={attendanceCanvasRef} style={{ display: 'none' }} />
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem' }}>
                      {!isAttendanceCameraOpen && !attendancePhoto && <button onClick={startAttendanceCamera} className="btn btn-primary">Open Camera</button>}
                      {isAttendanceCameraOpen && (<div style={{ display: 'flex', gap: '0.75rem' }}><button onClick={stopAttendanceCamera} className="btn btn-secondary">Cancel</button><button onClick={captureAttendancePhoto} className="btn btn-primary">📸 Take Photo</button></div>)}
                      {attendancePhoto && !isAttendanceCameraOpen && !showWfhOption && (
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem' }}>
                          <span style={{ fontSize: '0.82rem', color: 'var(--color-success)' }}>✓ Photo taken</span>
                          <div style={{ display: 'flex', gap: '0.75rem' }}>
                            <button onClick={() => { setAttendancePhoto(null); startAttendanceCamera(); }} className="btn btn-secondary" style={{ fontSize: '0.8rem' }}>Retake</button>
                            <button onClick={() => handleMarkAttendance((todayAttendance && todayAttendance.check_in_time) ? 'out' : 'in')} className="btn btn-primary" disabled={attendanceLoading} style={{ fontSize: '0.9rem', padding: '0.7rem 1.5rem' }}>
                              {attendanceLoading ? 'Verifying...' : (todayAttendance && todayAttendance.check_in_time) ? '✓ Mark Check Out' : '✓ Mark Check In'}
                            </button>
                          </div>
                        </div>
                      )}
                      {showWfhOption && (
                        <div style={{ padding: '1.25rem', backgroundColor: 'var(--color-pending-bg)', border: '1px solid rgba(245,158,11,0.3)', borderRadius: '12px', maxWidth: '380px', textAlign: 'center' }}>
                          <p style={{ margin: '0 0 0.5rem', fontSize: '0.9rem', fontWeight: 700 }}>
                            {wfhPendingData?.lowAccuracy ? '📍 Could not verify office location' : "📍 You're outside office range"}
                          </p>
                          <p style={{ margin: '0 0 0.75rem', fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                            {wfhPendingData?.lowAccuracy
                              ? `Your location accuracy is low (±${wfhPendingData.accuracy}m). Retry with Wi-Fi/location on, or mark as WFH.`
                              : <>You are <strong>{wfhPendingData?.dist}m</strong> away from the office. Working from home today?</>}
                          </p>
                          <textarea placeholder="Reason for WFH..." value={wfhPendingData?.reason || ''} onChange={(e) => setWfhPendingData(prev => ({ ...prev, reason: e.target.value }))} className="form-input" style={{ minHeight: '70px', resize: 'vertical', marginBottom: '1rem', fontSize: '0.82rem', textAlign: 'left' }} />
                          <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center' }}>
                            <button onClick={() => { setShowWfhOption(false); setAttendancePhoto(null); setWfhPendingData(null); setAttendanceError(''); }} className="btn btn-secondary" style={{ fontSize: '0.85rem' }}>Cancel</button>
                            <button onClick={() => handleMarkAttendance(wfhPendingData?.type, true)} className="btn btn-primary" disabled={attendanceLoading} style={{ fontSize: '0.85rem' }}>{attendanceLoading ? 'Submitting...' : '🏠 Yes, Mark as WFH'}</button>
                          </div>
                          <p style={{ margin: '0.75rem 0 0', fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>HR will be notified automatically via email.</p>
                        </div>
                      )}
                      {attendanceError && !showWfhOption && <div style={{ padding: '0.75rem 1rem', backgroundColor: 'var(--color-danger-bg)', border: '1px solid rgba(239,68,68,0.25)', borderRadius: '8px', color: 'var(--color-danger)', fontSize: '0.82rem', maxWidth: '380px', textAlign: 'center' }}>{attendanceError}</div>}
                    </div>
                  </div>
                )}

                <div className="glass-card">
                  <h3 style={{ fontSize: '1rem', marginBottom: '1.25rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem' }}>Last 30 Days</h3>
                  {attendanceHistory.length > 0 ? (
                    <table className="custom-table">
                      <thead><tr><th>Date</th><th>Check In</th><th>Check Out</th><th>Hours</th><th>Status</th></tr></thead>
                      <tbody>
                        {attendanceHistory.map((rec, i) => (
                          <tr key={i}>
                            <td>{new Date(rec.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</td>
                            <td>{rec.check_in_time ? new Date(rec.check_in_time).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                            <td>{rec.check_out_time ? new Date(rec.check_out_time).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                            <td>{rec.work_hours ? `${rec.work_hours}h` : '—'}</td>
                            <td>
                              <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap' }}>
                                {rec.work_type === 'wfh' && <span className="badge badge-pending">🏠 WFH</span>}
                                {(() => {
                                  const st = (rec.status || '').toLowerCase().trim();
                                  if (st === 'leave') return <span className="badge badge-pending">🏖️ Leave</span>;
                                  if (st === 'holiday') return <span className="badge badge-info">🎉 Holiday</span>;
                                  if (st === 'weekly_off') return <span className="badge badge-info">Weekly Off</span>;
                                  if (st === 'absent') return <span className="badge badge-danger">✕ Absent</span>;
                                  if (st === 'half_day') return <span className="badge badge-pending">Half Day</span>;
                                  if (st === 'tour' || st === 'on_tour' || rec.work_type === 'on_tour') return <span className="badge badge-info">✈️ On Tour</span>;
                                  if (st === 'present') {
                                    if (rec.work_hours != null && rec.work_hours > 0) {
                                      return rec.work_hours < HALF_DAY_HOURS ? <span className="badge badge-pending">Half Day</span> : <span className="badge badge-success">Present</span>;
                                    }
                                    return rec.check_in_time && !rec.check_out_time ? <span className="badge badge-info">In Progress</span> : <span className="badge badge-success">Present</span>;
                                  }
                                  // Fallback to work_hours if status is unspecified
                                  if (rec.work_hours >= FULL_DAY_HOURS) return <span className="badge badge-success">Full Day</span>;
                                  if (rec.work_hours > 0) return <span className="badge badge-pending">Half Day</span>;
                                  if (rec.check_in_time) return <span className="badge badge-info">In Progress</span>;
                                  return <span className="badge badge-danger">Absent</span>;
                                })()}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : <p style={{ color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>No attendance records yet.</p>}
                </div>
              </div>
            )}

            {attendanceTab === 'leave' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                <div className="glass-card">
                  <h3 style={{ fontSize: '1rem', marginBottom: '1.25rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem' }}>Apply for Leave</h3>
                  <div className="form-row">
                    <div className="form-group">
                      <label className="form-label">Leave Type</label>
                      <select className="form-select" value={leaveForm.leave_type} onChange={(e) => setLeaveForm({ ...leaveForm, leave_type: e.target.value })}>
                        <option value="CL">Casual Leave (CL)</option><option value="SL">Sick Leave (SL)</option><option value="EL">Earned Leave (EL)</option>
                      </select>
                    </div>
                    <div className="form-group"><label className="form-label">From Date</label><input type="date" className="form-input" value={leaveForm.from_date} onChange={(e) => setLeaveForm({ ...leaveForm, from_date: e.target.value })} min={istDate(new Date(Date.now() - 30 * 24 * 3600 * 1000))} /></div>
                    <div className="form-group"><label className="form-label">To Date</label><input type="date" className="form-input" value={leaveForm.to_date} onChange={(e) => setLeaveForm({ ...leaveForm, to_date: e.target.value })} min={leaveForm.from_date || istDate(new Date(Date.now() - 30 * 24 * 3600 * 1000))} /></div>
                  </div>
                  <div className="form-group"><label className="form-label">Reason</label><textarea className="form-input" placeholder="Describe your reason for leave..." value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} style={{ minHeight: '80px', resize: 'vertical' }} /></div>
                  {leaveFormError && <p style={{ color: 'var(--color-danger)', fontSize: '0.82rem', marginBottom: '0.75rem' }}>{leaveFormError}</p>}
                  <button onClick={handleApplyLeave} className="btn btn-primary" disabled={leaveSubmitting}>{leaveSubmitting ? 'Submitting...' : 'Submit Leave Application'}</button>
                </div>

                <div className="glass-card">
                  <h3 style={{ fontSize: '1rem', marginBottom: '1.25rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem' }}>My Leave Applications</h3>
                  {leaveApplications.length > 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                      {leaveApplications.map((leave, i) => (
                        <div key={i} style={{ padding: '1rem', backgroundColor: 'rgba(0,0,0,0.02)', borderRadius: '10px', border: `1px solid ${leave.status === 'approved' ? 'rgba(16,185,129,0.2)' : leave.status === 'rejected' ? 'rgba(239,68,68,0.2)' : 'var(--border-color)'}` }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem', flexWrap: 'wrap' }}>
                            <div>
                              <p style={{ margin: 0, fontWeight: 700, fontSize: '0.9rem' }}>{leave.leave_type === 'CL' ? 'Casual Leave' : leave.leave_type === 'SL' ? 'Sick Leave' : 'Earned Leave'}</p>
                              <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>{leave.from_date} → {leave.to_date}</p>
                              <p style={{ margin: '4px 0 0', fontSize: '0.82rem', color: 'var(--color-text-secondary)' }}>{leave.reason}</p>
                              {leave.hr_note && <p style={{ margin: '4px 0 0', fontSize: '0.8rem', color: 'var(--color-pending)' }}>HR Note: {leave.hr_note}</p>}
                            </div>
                            <span className={`badge ${leave.status === 'approved' ? 'badge-success' : leave.status === 'rejected' ? 'badge-danger' : 'badge-pending'}`}>
                              {leave.status === 'approved' ? '✓ Approved' : leave.status === 'rejected' ? '✗ Rejected' : '⏳ Pending'}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                                    ) : <p style={{ color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>No leave applications yet.</p>}
                </div>
              </div>
            )}

            {attendanceTab === 'salary' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                <div style={{ display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap' }}>
                  <input type="month" className="form-input" value={salaryMonth} onChange={(e) => { setSalaryMonth(e.target.value); computeSalary(activeEmployee.id, e.target.value); }} style={{ maxWidth: '180px' }} />
                  <button onClick={() => computeSalary(activeEmployee.id, salaryMonth)} className="btn btn-secondary" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    Refresh
                  </button>
                </div>
                {salaryLoading ? (
                  <p style={{ color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>Calculating...</p>
                ) : salaryBreakdown ? (
                  <div className="glass-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem' }}>
                      <h3 style={{ fontSize: '1.1rem', margin: 0 }}>
                        My Salary — {new Date(salaryMonth + '-01').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}
                      </h3>
                      {salaryBreakdown?.isFinalized ? (
                        <span className="badge badge-success">✓ Finalized</span>
                      ) : (
                        <span className="badge badge-pending">⚠️ Provisional (Unfinalized)</span>
                      )}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '1rem', marginBottom: '1.5rem' }}>
                      <div><p style={detailLabelStyle}>Present Days</p><p style={detailValueStyle}>{salaryBreakdown.presentDays}</p></div>
                      <div><p style={detailLabelStyle}>Absent Days</p><p style={{ ...detailValueStyle, color: 'var(--color-danger)' }}>{salaryBreakdown.absentDays}</p></div>
                      <div><p style={detailLabelStyle}>Half Days</p><p style={{ ...detailValueStyle, color: 'var(--color-pending)' }}>{salaryBreakdown.halfDays}</p></div>
                      <div><p style={detailLabelStyle}>Leave Days (deductible beyond free allowance)</p><p style={detailValueStyle}>{salaryBreakdown.leaveDays}</p></div>
                      <div><p style={detailLabelStyle}>Holidays</p><p style={detailValueStyle}>{salaryBreakdown.holidayDays}</p></div>
                      <div><p style={detailLabelStyle}>Sandwich Penalty</p><p style={{ ...detailValueStyle, color: salaryBreakdown.sandwichPenaltyDays > 0 ? 'var(--color-danger)' : 'inherit' }}>{salaryBreakdown.sandwichPenaltyDays || 0} day(s)</p></div>
                    </div>

                    {salaryBreakdown.absentDates && salaryBreakdown.absentDates.length > 0 && (
                      <div style={{
                        marginBottom: '1.25rem',
                        padding: '0.85rem 1.15rem',
                        backgroundColor: 'rgba(239, 68, 68, 0.06)',
                        border: '1px solid rgba(239, 68, 68, 0.25)',
                        borderRadius: '10px'
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
                          <AlertCircle size={15} color="var(--color-danger)" />
                          <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--color-danger)' }}>
                            Absent Dates ({salaryBreakdown.absentDates.length} day{salaryBreakdown.absentDates.length > 1 ? 's' : ''}):
                          </span>
                        </div>
                        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                          {salaryBreakdown.absentDates.map(dateStr => {
                            const d = new Date(dateStr + 'T00:00:00');
                            const formatted = d.toLocaleDateString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                              weekday: 'short'
                            });
                            return (
                              <span
                                key={dateStr}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  padding: '3px 8px',
                                  backgroundColor: 'rgba(239, 68, 68, 0.12)',
                                  color: 'var(--color-danger)',
                                  border: '1px solid rgba(239, 68, 68, 0.3)',
                                  borderRadius: '6px',
                                  fontSize: '0.78rem',
                                  fontWeight: 600
                                }}
                              >
                                {formatted}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', padding: '1.25rem', backgroundColor: 'rgba(0,0,0,0.02)', borderRadius: '10px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ fontSize: '0.9rem' }}>Monthly CTC</span><span style={{ fontSize: '0.9rem' }}>₹{salaryBreakdown.monthlyCtc.toLocaleString('en-IN')}</span></div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ fontSize: '0.9rem', color: 'var(--color-danger)' }}>− Absence Deduction ({salaryBreakdown.plainBillableAbsents} day{salaryBreakdown.plainBillableAbsents === 1 ? '' : 's'})</span>
                        <span style={{ fontSize: '0.9rem', color: 'var(--color-danger)' }}>− ₹{salaryBreakdown.plainAbsenceDeduction.toLocaleString('en-IN')}</span>
                      </div>
                      {salaryBreakdown.sandwichPenaltyDays > 0 && (
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ fontSize: '0.9rem', color: 'var(--color-danger)' }}>− Sandwich Penalty ({salaryBreakdown.sandwichPenaltyDays} day{salaryBreakdown.sandwichPenaltyDays === 1 ? '' : 's'})</span>
                          <span style={{ fontSize: '0.9rem', color: 'var(--color-danger)' }}>− ₹{salaryBreakdown.sandwichDeduction.toLocaleString('en-IN')}</span>
                        </div>
                      )}
                      {salaryBreakdown.includeTds && (
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ fontSize: '0.9rem', color: 'var(--color-danger)' }}>− TDS</span><span style={{ fontSize: '0.9rem', color: 'var(--color-danger)' }}>− ₹{salaryBreakdown.tds.toLocaleString('en-IN')}</span></div>
                      )}
                      <div style={{ borderTop: '1px solid var(--border-color)', marginTop: '0.4rem', paddingTop: '0.6rem', display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ fontSize: '1rem', fontWeight: 800 }}>Net Salary</span>
                        <span style={{ fontSize: '1.3rem', fontWeight: 800, color: 'var(--color-orange)' }}>₹{salaryBreakdown.netSalary.toLocaleString('en-IN')}</span>
                      </div>
                    </div>

                    {/* Monthly Payslip Download Section */}
                    {(() => {
                      const isFinalized = Boolean(salaryBreakdown?.isFinalized);
                      const status = isPayslipAvailableForMonth(salaryMonth, isFinalized);
                      return (
                        <div style={{ marginTop: '1.5rem', paddingTop: '1.25rem', borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                              <FileText size={18} color="var(--color-orange)" />
                              <p style={{ margin: 0, fontWeight: 700, fontSize: '0.95rem' }}>Monthly Salary Slip</p>
                              {isFinalized ? (
                                <span className="badge badge-success" style={{ fontSize: '0.72rem' }}>✓ Finalized</span>
                              ) : (
                                <span className="badge badge-pending" style={{ fontSize: '0.72rem' }}>⚠️ Provisional</span>
                              )}
                            </div>
                            <p style={{ margin: '3px 0 0', fontSize: '0.8rem', color: status.available ? 'var(--color-text-secondary)' : 'var(--color-pending)' }}>
                              {status.available ? 'Your official salary slip for this month has been approved by HR and is ready to download.' : status.message}
                            </p>
                          </div>
                          {status.available ? (
                            <button
                              onClick={() => downloadEmployeePayslip(activeEmployee, salaryBreakdown, salaryMonth, false)}
                              className="btn btn-primary"
                              style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.6rem 1.25rem', fontSize: '0.85rem' }}
                            >
                              <FileText size={16} /> Download Payslip (PDF)
                            </button>
                          ) : (
                            <button
                              disabled
                              className="btn btn-disabled"
                              style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.6rem 1.25rem', fontSize: '0.85rem', cursor: 'not-allowed', opacity: 0.6 }}
                              title={status.message}
                            >
                              <Clock size={16} /> Locked (Pending HR Finalization)
                            </button>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                ) : <p style={{ color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>No salary data available for this month yet — contact HR if this seems wrong.</p>}
              </div>
            )}

            {attendanceTab === 'reimbursement' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>

                {/* Submit Form */}
                <div className="glass-card">
                  <h3 style={{ fontSize: '1rem', marginBottom: '1.25rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem' }}>
                    💼 New Reimbursement Request
                  </h3>

                  <div className="form-row">
                    <div className="form-group">
                      <label className="form-label">Date of Visit</label>
                      <input type="date" className="form-input" value={reimbForm.date} onChange={(e) => setReimbForm({...reimbForm, date: e.target.value})} max={istDate()} />
                    </div>
                    <div className="form-group">
                      <label className="form-label">Start Time</label>
                      <input type="time" className="form-input" value={reimbForm.start_time} onChange={(e) => setReimbForm({...reimbForm, start_time: e.target.value})} />
                    </div>
                    <div className="form-group">
                      <label className="form-label">End Time</label>
                      <input type="time" className="form-input" value={reimbForm.end_time} onChange={(e) => setReimbForm({...reimbForm, end_time: e.target.value})} />
                    </div>
                  </div>

                  <div className="form-group">
                    <label className="form-label">Client Name / Place Visited</label>
                    <input type="text" className="form-input" placeholder="e.g. Raj Electricals, Pune" value={reimbForm.client_name} onChange={(e) => setReimbForm({...reimbForm, client_name: e.target.value})} />
                  </div>

                  <div className="form-group">
                    <label className="form-label">Work Description</label>
                    <textarea className="form-input" placeholder="Describe the work done at the client place..." value={reimbForm.work_description} onChange={(e) => setReimbForm({...reimbForm, work_description: e.target.value})} style={{ minHeight: '80px', resize: 'vertical' }} />
                  </div>

                  {/* Expense rows */}
                  <div style={{ marginBottom: '1.25rem' }}>
                    <label className="form-label" style={{ color: 'var(--color-orange)', textTransform: 'uppercase', fontSize: '0.75rem', letterSpacing: '0.08em' }}>Expense Breakdown</label>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', marginTop: '0.5rem' }}>
                      {reimbForm.expenses.map((exp, i) => (
                        <div key={i} style={{ display: 'grid', gridTemplateColumns: '140px 1fr 110px 36px', gap: '0.5rem', alignItems: 'center' }}>
                          <select className="form-select" value={exp.category} onChange={(e) => updateExpenseRow(i, 'category', e.target.value)} style={{ fontSize: '0.82rem' }}>
                            <option value="Travel">🚗 Travel</option>
                            <option value="Food">🍱 Food & Meals</option>
                            <option value="Stationery">📋 Stationery</option>
                            <option value="Other">📦 Other</option>
                          </select>
                          <input type="text" className="form-input" placeholder="Description (e.g. Ola cab to client)" value={exp.description} onChange={(e) => updateExpenseRow(i, 'description', e.target.value)} style={{ fontSize: '0.82rem' }} />
                          <div style={{ position: 'relative' }}>
                            <span style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>₹</span>
                            <input type="number" className="form-input" placeholder="0.00" value={exp.amount} onChange={(e) => updateExpenseRow(i, 'amount', e.target.value)} style={{ paddingLeft: '24px', fontSize: '0.82rem' }} min="0" />
                          </div>
                          {reimbForm.expenses.length > 1 && (
                            <button onClick={() => removeExpenseRow(i)} className="btn btn-danger" style={{ padding: '7px', height: '36px', width: '36px' }}><X size={14} /></button>
                          )}
                        </div>
                      ))}
                    </div>
                    <button onClick={addExpenseRow} className="btn btn-secondary" style={{ fontSize: '0.8rem', marginTop: '0.75rem' }}>+ Add Expense</button>
                  </div>

                  {/* Total */}
                  <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '0.75rem 1rem', backgroundColor: 'rgba(200,146,42,0.08)', borderRadius: '8px', border: '1px solid rgba(200,146,42,0.2)', marginBottom: '1.25rem' }}>
                    <span style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary)', marginRight: '1rem' }}>Total Amount</span>
                    <span style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--color-orange)' }}>₹{getTotalAmount().toFixed(2)}</span>
                  </div>

                  {/* Receipt Upload */}
                  <div className="form-group">
                    <label className="form-label">Upload Receipt / Bill (optional)</label>
                    <input type="file" accept="image/*,application/pdf" onChange={handleReimbReceiptUpload} className="form-input" />
                    {reimbReceiptFile && <p style={{ fontSize: '0.75rem', color: 'var(--color-success)', marginTop: '0.25rem' }}>✓ {reimbReceiptFile}</p>}
                  </div>

                  {reimbFormError && <p style={{ color: 'var(--color-danger)', fontSize: '0.82rem', marginBottom: '0.75rem' }}>{reimbFormError}</p>}
                  <button onClick={handleSubmitReimbursement} className="btn btn-primary" disabled={reimbSubmitting} style={{ marginTop: '0.5rem' }}>
                    {reimbSubmitting ? 'Submitting...' : '📤 Submit Reimbursement Request'}
                  </button>
                </div>

                {/* History */}
                <div className="glass-card">
                  <h3 style={{ fontSize: '1rem', marginBottom: '1.25rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem' }}>My Reimbursement Requests</h3>
                  {reimbursements.length > 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                      {reimbursements.map((r, i) => (
                        <div key={i} style={{ padding: '1rem', backgroundColor: 'rgba(255,255,255,0.02)', borderRadius: '10px', border: `1px solid ${r.status === 'approved' ? 'rgba(16,185,129,0.2)' : r.status === 'rejected' ? 'rgba(239,68,68,0.2)' : 'var(--border-color)'}` }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.5rem' }}>
                            <div style={{ flexGrow: 1 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.4rem' }}>
                                <p style={{ margin: 0, fontWeight: 700, fontSize: '0.92rem' }}>{r.client_name}</p>
                                <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>{r.date}</span>
                                {r.start_time && <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>{r.start_time} – {r.end_time}</span>}
                              </div>
                              <p style={{ margin: '0 0 0.5rem', fontSize: '0.82rem', color: 'var(--color-text-secondary)' }}>{r.work_description}</p>
                              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                                {(r.expenses || []).map((e, j) => (
                                  <span key={j} style={{ fontSize: '0.72rem', padding: '2px 8px', backgroundColor: 'rgba(200,146,42,0.08)', borderRadius: '20px', color: 'var(--color-text-secondary)', border: '1px solid rgba(200,146,42,0.15)' }}>
                                    {e.category}: ₹{e.amount}
                                  </span>
                                ))}
                              </div>
                              {r.hr_note && <p style={{ margin: '6px 0 0', fontSize: '0.8rem', color: 'var(--color-pending)' }}>HR Note: {r.hr_note}</p>}
                              {r.paid_date && <p style={{ margin: '4px 0 0', fontSize: '0.78rem', color: 'var(--color-success)' }}>Paid on: {r.paid_date}</p>}
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.4rem' }}>
                              <span style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--color-orange)' }}>₹{parseFloat(r.total_amount).toFixed(2)}</span>
                              <span className={`badge ${r.status === 'approved' ? 'badge-success' : r.status === 'rejected' ? 'badge-danger' : 'badge-pending'}`}>
                                {r.status === 'approved' ? '✓ Approved' : r.status === 'rejected' ? '✗ Rejected' : '⏳ Pending'}
                              </span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : <p style={{ color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>No reimbursement requests yet.</p>}
                </div>

              </div>
            )}

            {attendanceTab === 'resignation' && (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
                  <div>
                    <h2 style={{ fontSize: '1.4rem', fontWeight: 800, margin: 0 }}>Resignation & Offboarding</h2>
                    <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.85rem', margin: '4px 0 0' }}>
                      Submit your resignation request, track notice period countdown, and view offboarding details.
                    </p>
                  </div>
                  {myResignation && (
                    <div>
                      {myResignation.status === 'pending' && <span className="badge badge-pending">⏳ Pending HR Review</span>}
                      {(myResignation.status === 'notice_period' || myResignation.status === 'approved') && (
                        <span className="badge" style={{ backgroundColor: 'rgba(59,130,246,0.15)', color: '#3b82f6', border: '1px solid rgba(59,130,246,0.3)' }}>
                          📋 Notice Period Active
                        </span>
                      )}
                      {myResignation.status === 'deactivated' && <span className="badge" style={{ backgroundColor: 'rgba(100,116,139,0.15)', color: '#64748b' }}>🔒 Offboarded / Deactivated</span>}
                      {myResignation.status === 'rejected' && <span className="badge badge-danger">✗ Request Rejected</span>}
                    </div>
                  )}
                </div>

                {/* CASE 1: No resignation submitted yet or rejected */}
                {(!myResignation || myResignation.status === 'rejected') && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.5rem' }}>
                    {/* Resignation Form */}
                    <div className="glass-card">
                      <h3 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: '1rem', color: 'var(--color-orange)' }}>
                        Submit Resignation Request
                      </h3>

                      {resignationError && (
                        <div style={{ padding: '0.75rem', backgroundColor: 'var(--color-danger-bg)', border: '1px solid rgba(239,68,68,0.2)', color: 'var(--color-danger)', borderRadius: '8px', fontSize: '0.8rem', marginBottom: '1rem', display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                          <AlertCircle size={16} /><span>{resignationError}</span>
                        </div>
                      )}

                      <div className="form-group">
                        <label className="form-label">Reason for Resignation *</label>
                        <textarea
                          rows={4}
                          className="form-input"
                          placeholder="Please share the reason for your resignation (e.g. Higher studies, Better opportunity, Personal reasons, Relocation, etc.)"
                          value={resignationForm.reason}
                          onChange={(e) => setResignationForm({ ...resignationForm, reason: e.target.value })}
                          required
                        />
                      </div>

                      <div className="form-group">
                        <label className="form-label">Desired / Requested Last Working Day *</label>
                        <input
                          type="date"
                          min={istDate()}
                          className="form-input"
                          value={resignationForm.requested_last_day}
                          onChange={(e) => setResignationForm({ ...resignationForm, requested_last_day: e.target.value })}
                          required
                        />
                      </div>

                      <div className="form-group" style={{ marginBottom: '1.5rem' }}>
                        <label className="form-label">Handover Notes / Feedback (Optional)</label>
                        <textarea
                          rows={3}
                          className="form-input"
                          placeholder="Any preliminary handover details, current project status, or comments for HR"
                          value={resignationForm.notes}
                          onChange={(e) => setResignationForm({ ...resignationForm, notes: e.target.value })}
                        />
                      </div>

                      <button
                        onClick={handleApplyResignation}
                        disabled={resignationSubmitting}
                        className="btn btn-primary"
                        style={{ width: '100%', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.5rem', padding: '0.75rem' }}
                      >
                        {resignationSubmitting ? 'Submitting Request...' : 'Submit Resignation Request ➔'}
                      </button>
                    </div>

                    {/* Policy & Guidance Info */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                      <div className="glass-card" style={{ border: '1px solid rgba(200,146,42,0.2)' }}>
                        <h4 style={{ margin: '0 0 0.75rem', fontSize: '0.9rem', color: 'var(--color-orange)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                          📋 Resignation & Notice Process
                        </h4>
                        <ul style={{ margin: 0, paddingLeft: '1.2rem', color: 'var(--color-text-secondary)', fontSize: '0.85rem', lineHeight: 1.8 }}>
                          <li><strong>HR Review:</strong> HR will review your request and assign the official notice period duration.</li>
                          <li><strong>Normal Salary:</strong> Your salary during the notice period is calculated as normal based on your working attendance.</li>
                          <li><strong>Asset & Work Handover:</strong> Ensure all company credentials, project files, and hardware assets are handed over.</li>
                          <li><strong>5-Day Auto-Deactivation:</strong> Your employee portal account will automatically deactivate 5 days after your notice period ends.</li>
                        </ul>
                      </div>

                      <div className="glass-card" style={{ backgroundColor: 'rgba(59,130,246,0.04)', border: '1px solid rgba(59,130,246,0.2)' }}>
                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.65rem' }}>
                          <AlertCircle size={20} color="#3b82f6" style={{ flexShrink: 0, marginTop: '2px' }} />
                          <div>
                            <h5 style={{ margin: '0 0 0.25rem', fontSize: '0.85rem', fontWeight: 700, color: '#1e40af' }}>Need to discuss before resigning?</h5>
                            <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>
                              You can always reach out directly to HR or your team lead for any guidance or confidential discussions.
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* CASE 2: Pending HR Approval */}
                {myResignation && myResignation.status === 'pending' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', maxWidth: '750px' }}>
                    <div className="glass-card" style={{ border: '1px solid rgba(200,146,42,0.3)', backgroundColor: 'rgba(200,146,42,0.03)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
                        <div style={{ width: '40px', height: '40px', borderRadius: '50%', backgroundColor: 'rgba(200,146,42,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <Clock size={20} color="var(--color-orange)" />
                        </div>
                        <div>
                          <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>Resignation Request Submitted</h3>
                          <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
                            Applied on {myResignation.created_at ? new Date(myResignation.created_at).toLocaleDateString('en-IN') : '—'}
                          </p>
                        </div>
                      </div>

                      <div style={{ padding: '1rem', backgroundColor: 'rgba(0,0,0,0.02)', borderRadius: '8px', border: '1px solid var(--border-color)', marginBottom: '1rem' }}>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.75rem' }}>
                          <div>
                            <p style={detailLabelStyle}>Reason Submitted</p>
                            <p style={{ ...detailValueStyle, fontWeight: 600 }}>{myResignation.reason}</p>
                          </div>
                          <div>
                            <p style={detailLabelStyle}>Requested Last Day</p>
                            <p style={detailValueStyle}>{myResignation.requested_last_day}</p>
                          </div>
                        </div>
                        {myResignation.notes && (
                          <div style={{ marginTop: '0.75rem', paddingTop: '0.75rem', borderTop: '1px dashed var(--border-color)' }}>
                            <p style={detailLabelStyle}>Handover Notes</p>
                            <p style={{ margin: '3px 0 0', fontSize: '0.85rem', color: 'var(--color-text-secondary)' }}>{myResignation.notes}</p>
                          </div>
                        )}
                      </div>

                      <div style={{ padding: '0.75rem 1rem', backgroundColor: 'rgba(59,130,246,0.06)', borderRadius: '6px', fontSize: '0.82rem', color: '#1e40af', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <Clock size={16} />
                        <span>HR is reviewing your request. Once approved, your official notice period duration and last working day will appear here.</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* CASE 3: In Notice Period */}
                {myResignation && (myResignation.status === 'notice_period' || myResignation.status === 'approved') && (() => {
                  const todayStr = istDate();
                  const startD = new Date(myResignation.notice_start_date || todayStr);
                  const endD = new Date(myResignation.notice_end_date || todayStr);
                  const todayD = new Date(todayStr);
                  const totalDays = Math.max(1, Math.round((endD - startD) / (1000 * 60 * 60 * 24)));
                  const isNoticeOver = todayD > endD;

                  let daysRemaining = 0;
                  let daysElapsed = 0;
                  let progressPercent = 0;
                  let autoDeactDaysLeft = 5;

                  if (!isNoticeOver) {
                    daysRemaining = Math.max(0, Math.round((endD - todayD) / (1000 * 60 * 60 * 24)));
                    daysElapsed = totalDays - daysRemaining;
                    progressPercent = Math.min(100, Math.max(0, Math.round((daysElapsed / totalDays) * 100)));
                  } else {
                    const daysSinceEnd = Math.round((todayD - endD) / (1000 * 60 * 60 * 24));
                    autoDeactDaysLeft = Math.max(0, 5 - daysSinceEnd);
                  }

                  const autoDeactDateObj = new Date(endD);
                  autoDeactDateObj.setDate(autoDeactDateObj.getDate() + 5);
                  const autoDeactDateStr = autoDeactDateObj.toLocaleDateString('en-IN');

                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', maxWidth: '850px' }}>
                      {/* Notice Countdown Banner */}
                      <div className="glass-card" style={{ border: '1px solid rgba(59,130,246,0.3)', background: 'linear-gradient(135deg, rgba(59,130,246,0.06), rgba(200,146,42,0.03))' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.25rem' }}>
                          <div>
                            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#3b82f6', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                              Official Notice Period
                            </span>
                            <h2 style={{ fontSize: '1.8rem', fontWeight: 800, margin: '4px 0 0', color: isNoticeOver ? '#10b981' : '#1e3a8a' }}>
                              {isNoticeOver ? 'Notice Period Completed ✓' : `${daysRemaining} Days Remaining`}
                            </h2>
                          </div>
                          <div style={{ textAlign: 'right' }}>
                            <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>Notice Duration</span>
                            <h3 style={{ margin: '2px 0 0', fontSize: '1.3rem', fontWeight: 800, color: myResignation.notice_period_days === 0 ? '#ef4444' : 'var(--color-orange)' }}>
                              {myResignation.notice_period_days === 0 ? '⚡ Immediate (0 Days)' : `${myResignation.notice_period_days} Days`}
                            </h3>
                          </div>
                        </div>

                        {/* Progress Bar */}
                        <div style={{ marginBottom: '1rem' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--color-text-muted)', marginBottom: '4px' }}>
                            <span>Started: {myResignation.notice_start_date}</span>
                            <span>Last Day: {myResignation.notice_end_date}</span>
                          </div>
                          <div style={{ width: '100%', height: '10px', backgroundColor: 'rgba(0,0,0,0.06)', borderRadius: '5px', overflow: 'hidden' }}>
                            <div style={{ width: `${isNoticeOver ? 100 : progressPercent}%`, height: '100%', backgroundColor: isNoticeOver ? '#10b981' : '#3b82f6', transition: 'width 0.4s ease' }} />
                          </div>
                        </div>

                        {/* Key Dates Grid */}
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem', padding: '1rem', backgroundColor: 'rgba(255,255,255,0.7)', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                          <div>
                            <p style={detailLabelStyle}>Notice Start Date</p>
                            <p style={detailValueStyle}>{myResignation.notice_start_date || '—'}</p>
                          </div>
                          <div>
                            <p style={detailLabelStyle}>Official Last Working Day</p>
                            <p style={{ ...detailValueStyle, fontWeight: 700, color: '#1e40af' }}>{myResignation.notice_end_date || '—'}</p>
                          </div>
                          <div>
                            <p style={detailLabelStyle}>Account Deactivation Date</p>
                            <p style={{ ...detailValueStyle, color: '#d97706', fontWeight: 700 }}>{autoDeactDateStr}</p>
                          </div>
                        </div>
                      </div>

                      {/* Notice Over Grace Warning */}
                      {isNoticeOver && (
                        <div style={{ padding: '1rem 1.25rem', backgroundColor: 'rgba(245,158,11,0.1)', borderRadius: '10px', border: '1px solid rgba(245,158,11,0.3)', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                          <AlertCircle size={22} color="#d97706" style={{ flexShrink: 0 }} />
                          <div>
                            <p style={{ margin: 0, fontSize: '0.9rem', fontWeight: 700, color: '#92400e' }}>
                              Notice period ended on {myResignation.notice_end_date}
                            </p>
                            <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: '#b45309' }}>
                              Your account is in the 5-day grace period and will automatically deactivate in <strong>{autoDeactDaysLeft} day(s)</strong>.
                            </p>
                          </div>
                        </div>
                      )}

                      {/* Salary & Payout Info Card */}
                      <div className="glass-card" style={{ border: '1px solid rgba(200,146,42,0.2)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.75rem' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <Award size={18} color="var(--color-orange)" />
                            <h4 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700 }}>Notice Period Salary</h4>
                          </div>
                          <button
                            onClick={() => {
                              setAttendanceTab('salary');
                              computeSalary(activeEmployee.id, salaryMonth);
                            }}
                            className="btn btn-secondary"
                            style={{ fontSize: '0.78rem', padding: '0.35rem 0.8rem' }}
                          >
                            Open Salary View ➔
                          </button>
                        </div>
                        <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
                          Your compensation during the notice period is calculated as normal based on your monthly CTC, regular working days, and marked daily attendance. Any excess leave taken will be deducted accordingly as per company policy.
                        </p>
                      </div>

                      {/* HR Note */}
                      {myResignation.hr_note && (
                        <div className="glass-card">
                          <p style={detailLabelStyle}>HR Instructions / Notes</p>
                          <p style={{ margin: '4px 0 0', fontSize: '0.88rem', color: 'var(--color-text-primary)' }}>{myResignation.hr_note}</p>
                        </div>
                      )}

                      {/* Official Relieving & Experience Letters (If Issued) */}
                      {(myRelievingLetter?.data || myExperienceLetter?.data) && (
                        <div className="glass-card" style={{ border: '1px solid rgba(16,185,129,0.3)', backgroundColor: 'rgba(16,185,129,0.03)' }}>
                          <h4 style={{ margin: '0 0 1rem 0', fontSize: '1rem', fontWeight: 700, color: 'var(--color-success)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <CheckCircle2 size={18} /> Official Exit Documents
                          </h4>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem' }}>
                            {myRelievingLetter?.data && (
                              <div style={{ padding: '1rem', backgroundColor: 'var(--bg-secondary)', borderRadius: '8px', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                                <p style={{ margin: 0, fontWeight: 700, fontSize: '0.9rem' }}>📋 Relieving Letter</p>
                                <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>Issued: {new Date(myRelievingLetter.created_at).toLocaleDateString('en-IN')}</p>
                                <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem' }}>
                                  <button
                                    onClick={() => {
                                      setSelectedExitLetterEmployee(activeEmployee);
                                      setSelectedExitLetterData(myRelievingLetter.data);
                                      setExitLetterType('relieving');
                                      setIsExitLetterHrMode(false);
                                      setIsExitLetterModalOpen(true);
                                    }}
                                    className="btn btn-primary"
                                    style={{ fontSize: '0.75rem', padding: '0.35rem 0.8rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                  >
                                    <Eye size={13} /> View / Print
                                  </button>
                                </div>
                              </div>
                            )}
                            {myExperienceLetter?.data && (
                              <div style={{ padding: '1rem', backgroundColor: 'var(--bg-secondary)', borderRadius: '8px', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                                <p style={{ margin: 0, fontWeight: 700, fontSize: '0.9rem' }}>📜 Experience Letter</p>
                                <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>Issued: {new Date(myExperienceLetter.created_at).toLocaleDateString('en-IN')}</p>
                                <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem' }}>
                                  <button
                                    onClick={() => {
                                      setSelectedExitLetterEmployee(activeEmployee);
                                      setSelectedExitLetterData(myExperienceLetter.data);
                                      setExitLetterType('experience');
                                      setIsExitLetterHrMode(false);
                                      setIsExitLetterModalOpen(true);
                                    }}
                                    className="btn btn-primary"
                                    style={{ fontSize: '0.75rem', padding: '0.35rem 0.8rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                  >
                                    <Eye size={13} /> View / Print
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* CASE 4: Deactivated */}
                {myResignation && myResignation.status === 'deactivated' && (
                  <div className="glass-card" style={{ textAlign: 'center', padding: '3rem 1.5rem', maxWidth: '600px', margin: '0 auto' }}>
                    <div style={{ width: '56px', height: '56px', borderRadius: '50%', backgroundColor: 'rgba(100,116,139,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1rem' }}>
                      <UserMinus size={28} color="#64748b" />
                    </div>
                    <h3 style={{ fontSize: '1.25rem', fontWeight: 800, marginBottom: '0.5rem' }}>Offboarding Complete</h3>
                    <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.88rem', margin: '0 0 1rem', lineHeight: 1.6 }}>
                      Your notice period has completed and your account has been deactivated. Thank you for your service and contributions at TOSBS!
                    </p>

                    {(myRelievingLetter?.data || myExperienceLetter?.data) && (
                      <div style={{ marginTop: '1.5rem', textAlign: 'left' }}>
                        <h4 style={{ margin: '0 0 0.75rem 0', fontSize: '0.95rem', fontWeight: 700, color: 'var(--color-text-primary)' }}>Your Official Exit Documents</h4>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', justifyContent: 'center' }}>
                          {myRelievingLetter?.data && (
                            <button
                              onClick={() => {
                                setSelectedExitLetterEmployee(activeEmployee);
                                setSelectedExitLetterData(myRelievingLetter.data);
                                setExitLetterType('relieving');
                                setIsExitLetterHrMode(false);
                                setIsExitLetterModalOpen(true);
                              }}
                              className="btn btn-secondary"
                              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem' }}
                            >
                              <FileText size={16} /> Relieving Letter
                            </button>
                          )}
                          {myExperienceLetter?.data && (
                            <button
                              onClick={() => {
                                setSelectedExitLetterEmployee(activeEmployee);
                                setSelectedExitLetterData(myExperienceLetter.data);
                                setExitLetterType('experience');
                                setIsExitLetterHrMode(false);
                                setIsExitLetterModalOpen(true);
                              }}
                              className="btn btn-secondary"
                              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem' }}
                            >
                              <Award size={16} /> Experience Letter
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {attendanceTab === 'offer-letter' && (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
                  <div>
                    <h2 style={{ fontSize: '1.4rem', fontWeight: 800, margin: 0 }}>Appointment & Offer Letter</h2>
                    <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.85rem', margin: '4px 0 0' }}>
                      Review your official employment contract, terms of appointment, and CTC Annexure breakdown.
                    </p>
                  </div>
                  {myOfferLetter?.data && (
                    <div style={{ display: 'flex', gap: '0.75rem' }}>
                      <button
                        onClick={() => {
                          setOfferLetterAutoPrint(false);
                          setSelectedOfferLetterEmployee(activeEmployee);
                          setSelectedOfferLetterData(syncOfferLetterWithEmployee(activeEmployee, myOfferLetter.data));
                          setIsOfferLetterHrMode(false);
                          setIsOfferLetterModalOpen(true);
                        }}
                        className="btn btn-secondary"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem' }}
                      >
                        <Eye size={16} /> Fullscreen View
                      </button>
                      <button
                        onClick={() => handleDirectDownloadOfferLetter(activeEmployee, myOfferLetter.data)}
                        className="btn btn-primary"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem' }}
                      >
                        <Printer size={16} /> Print / Save PDF
                      </button>
                    </div>
                  )}
                </div>

                {myOfferLetter?.data ? (() => {
                  const syncedMyOffer = syncOfferLetterWithEmployee(activeEmployee, myOfferLetter.data);
                  return (
                  <div>
                    {/* Summary Info Banner */}
                    <div className="glass-card" style={{ padding: '1.25rem', marginBottom: '1.5rem', background: 'linear-gradient(135deg, rgba(200,146,42,0.08), rgba(200,146,42,0.02))', border: '1px solid rgba(200,146,42,0.2)' }}>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', alignItems: 'center' }}>
                        <div>
                          <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>Candidate Code</p>
                          <p style={{ margin: '3px 0 0', fontSize: '1rem', fontWeight: 800, color: 'var(--color-orange)', fontFamily: 'monospace' }}>
                            {syncedMyOffer.candidateCode || resolveEmployeeCode(activeEmployee)}
                          </p>
                        </div>
                        <div>
                          <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>Designation</p>
                          <p style={{ margin: '3px 0 0', fontSize: '0.95rem', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                            {syncedMyOffer.designation || activeEmployee.position}
                          </p>
                        </div>
                        <div>
                          <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>Annual CTC</p>
                          <p style={{ margin: '3px 0 0', fontSize: '1.1rem', fontWeight: 800, color: 'var(--color-success)' }}>
                            ₹{Number(syncedMyOffer.annualCtc || 0).toLocaleString('en-IN')}
                          </p>
                        </div>
                        <div>
                          <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>Joining Date</p>
                          <p style={{ margin: '3px 0 0', fontSize: '0.95rem', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                            {syncedMyOffer.joiningDate}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Embedded 5-Page Document Preview */}
                    <div style={{ maxHeight: '750px', overflowY: 'auto', padding: '1rem', backgroundColor: '#525659', borderRadius: '12px', border: '1px solid var(--border-color)', boxShadow: 'inset 0 2px 8px rgba(0,0,0,0.2)' }}>
                      <OfferLetterDocument data={syncedMyOffer} />
                    </div>
                  </div>
                  );
                })() : isNewJoiner(activeEmployee) ? (
                  <div className="glass-card" style={{ textAlign: 'center', padding: '4rem 2rem', maxWidth: '650px', margin: '2rem auto' }}>
                    <div style={{ width: '64px', height: '64px', borderRadius: '50%', backgroundColor: 'rgba(200,146,42,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.5rem' }}>
                      <FileText size={32} color="#c8922a" />
                    </div>
                    <h3 style={{ fontSize: '1.3rem', fontWeight: 800, marginBottom: '0.5rem' }}>Offer Letter in Preparation</h3>
                    <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.9rem', lineHeight: 1.6, margin: '0 0 1.5rem' }}>
                      Your official appointment cum offer letter is currently being prepared by the HR team. Once issued, you will be able to preview all 5 pages, verify your CTC Annexure breakdown, and download/print your official contract here.
                    </p>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '6px 14px', borderRadius: '20px', backgroundColor: 'rgba(200,146,42,0.1)', color: 'var(--color-orange)', fontSize: '0.8rem', fontWeight: 600 }}>
                      ⏳ Status: Awaiting HR Issuance
                    </div>
                  </div>
                ) : (
                  <div className="glass-card" style={{ textAlign: 'center', padding: '4rem 2rem', maxWidth: '650px', margin: '2rem auto' }}>
                    <div style={{ width: '64px', height: '64px', borderRadius: '50%', backgroundColor: 'rgba(59,130,246,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.5rem' }}>
                      <CheckCircle2 size={32} color="#3b82f6" />
                    </div>
                    <h3 style={{ fontSize: '1.3rem', fontWeight: 800, marginBottom: '0.5rem' }}>Existing Employee Profile</h3>
                    <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.9rem', lineHeight: 1.6, margin: '0 0 1.5rem' }}>
                      Digital offer letter generation is configured for new joiners onwards. As an existing active employee, your profile, daily attendance, leave management, and payroll records are active in the system.
                    </p>
                    <button
                      onClick={() => setAttendanceTab('overview')}
                      className="btn btn-secondary"
                      style={{ fontSize: '0.85rem', padding: '0.5rem 1.25rem' }}
                    >
                      ← Back to Overview
                    </button>
                  </div>
                )}
              </div>
            )}

            {attendanceTab === 'relieving-letter' && (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
                  <div>
                    <h2 style={{ fontSize: '1.4rem', fontWeight: 800, margin: 0 }}>Official Relieving Letter</h2>
                    <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.85rem', margin: '4px 0 0' }}>
                      Official relieving confirmation and employment record issued by TOSBS Private Limited.
                    </p>
                  </div>
                  {myRelievingLetter?.data && (
                    <div style={{ display: 'flex', gap: '0.75rem' }}>
                      <button
                        onClick={() => {
                          setSelectedExitLetterEmployee(activeEmployee);
                          setSelectedExitLetterData(myRelievingLetter.data);
                          setExitLetterType('relieving');
                          setIsExitLetterHrMode(false);
                          setIsExitLetterModalOpen(true);
                        }}
                        className="btn btn-secondary"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem' }}
                      >
                        <Eye size={16} /> Fullscreen View
                      </button>
                      <button
                        onClick={() => {
                          setSelectedExitLetterEmployee(activeEmployee);
                          setSelectedExitLetterData(myRelievingLetter.data);
                          setExitLetterType('relieving');
                          setIsExitLetterHrMode(false);
                          setIsExitLetterModalOpen(true);
                          setTimeout(() => { window.print(); }, 400);
                        }}
                        className="btn btn-primary"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem' }}
                      >
                        <Printer size={16} /> Print / Save PDF
                      </button>
                    </div>
                  )}
                </div>

                {myRelievingLetter?.data ? (
                  <div>
                    {/* Summary Info Banner */}
                    <div className="glass-card" style={{ padding: '1.25rem', marginBottom: '1.5rem', background: 'linear-gradient(135deg, rgba(200,146,42,0.08), rgba(200,146,42,0.02))', border: '1px solid rgba(200,146,42,0.2)' }}>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', alignItems: 'center' }}>
                        <div>
                          <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>Employee Code</p>
                          <p style={{ margin: '3px 0 0', fontSize: '1rem', fontWeight: 800, color: 'var(--color-orange)', fontFamily: 'monospace' }}>
                            {myRelievingLetter.data.candidateCode || activeEmployee.short_code}
                          </p>
                        </div>
                        <div>
                          <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>Designation</p>
                          <p style={{ margin: '3px 0 0', fontSize: '0.95rem', fontWeight: 600 }}>{myRelievingLetter.data.designation}</p>
                        </div>
                        <div>
                          <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>Last Working Day</p>
                          <p style={{ margin: '3px 0 0', fontSize: '0.95rem', fontWeight: 600, color: 'var(--color-success)' }}>{myRelievingLetter.data.lastWorkingDay}</p>
                        </div>
                        <div>
                          <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>Issued Date</p>
                          <p style={{ margin: '3px 0 0', fontSize: '0.95rem', fontWeight: 600 }}>{myRelievingLetter.data.letterDate || new Date(myRelievingLetter.created_at).toLocaleDateString('en-IN')}</p>
                        </div>
                      </div>
                    </div>

                    <div style={{ background: '#f3f4f6', padding: '2rem 1rem', borderRadius: '12px' }}>
                      <RelievingLetterDocument data={myRelievingLetter.data} />
                    </div>
                  </div>
                ) : (
                  <div className="glass-card" style={{ textAlign: 'center', padding: '4rem 2rem', maxWidth: '650px', margin: '2rem auto' }}>
                    <div style={{ width: '64px', height: '64px', borderRadius: '50%', backgroundColor: 'rgba(200,146,42,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.5rem' }}>
                      <FileText size={32} color="#c8922a" />
                    </div>
                    <h3 style={{ fontSize: '1.3rem', fontWeight: 800, marginBottom: '0.5rem' }}>Relieving Letter Pending</h3>
                    <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.9rem', lineHeight: 1.6, margin: '0 0 1.5rem' }}>
                      Your official relieving letter has not been issued yet. Once generated and authorized by the HR department upon completion of formalities, your letter will appear here for viewing and instant download.
                    </p>
                    <button
                      onClick={() => setAttendanceTab('overview')}
                      className="btn btn-secondary"
                      style={{ fontSize: '0.85rem', padding: '0.5rem 1.25rem' }}
                    >
                      ← Back to Overview
                    </button>
                  </div>
                )}
              </div>
            )}

            {attendanceTab === 'experience-letter' && (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
                  <div>
                    <h2 style={{ fontSize: '1.4rem', fontWeight: 800, margin: 0 }}>Official Experience Letter</h2>
                    <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.85rem', margin: '4px 0 0' }}>
                      Official experience certificate and tenure verification issued by TOSBS Private Limited.
                    </p>
                  </div>
                  {myExperienceLetter?.data && (
                    <div style={{ display: 'flex', gap: '0.75rem' }}>
                      <button
                        onClick={() => {
                          setSelectedExitLetterEmployee(activeEmployee);
                          setSelectedExitLetterData(myExperienceLetter.data);
                          setExitLetterType('experience');
                          setIsExitLetterHrMode(false);
                          setIsExitLetterModalOpen(true);
                        }}
                        className="btn btn-secondary"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem' }}
                      >
                        <Eye size={16} /> Fullscreen View
                      </button>
                      <button
                        onClick={() => {
                          setSelectedExitLetterEmployee(activeEmployee);
                          setSelectedExitLetterData(myExperienceLetter.data);
                          setExitLetterType('experience');
                          setIsExitLetterHrMode(false);
                          setIsExitLetterModalOpen(true);
                          setTimeout(() => { window.print(); }, 400);
                        }}
                        className="btn btn-primary"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem' }}
                      >
                        <Printer size={16} /> Print / Save PDF
                      </button>
                    </div>
                  )}
                </div>

                {myExperienceLetter?.data ? (
                  <div>
                    {/* Summary Info Banner */}
                    <div className="glass-card" style={{ padding: '1.25rem', marginBottom: '1.5rem', background: 'linear-gradient(135deg, rgba(200,146,42,0.08), rgba(200,146,42,0.02))', border: '1px solid rgba(200,146,42,0.2)' }}>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', alignItems: 'center' }}>
                        <div>
                          <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>Employee Code</p>
                          <p style={{ margin: '3px 0 0', fontSize: '1rem', fontWeight: 800, color: 'var(--color-orange)', fontFamily: 'monospace' }}>
                            {myExperienceLetter.data.candidateCode || activeEmployee.short_code}
                          </p>
                        </div>
                        <div>
                          <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>Designation</p>
                          <p style={{ margin: '3px 0 0', fontSize: '0.95rem', fontWeight: 600 }}>{myExperienceLetter.data.designation}</p>
                        </div>
                        <div>
                          <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>Tenure</p>
                          <p style={{ margin: '3px 0 0', fontSize: '0.95rem', fontWeight: 600, color: 'var(--color-success)' }}>{myExperienceLetter.data.joiningDate} to {myExperienceLetter.data.lastWorkingDay}</p>
                        </div>
                        <div>
                          <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>Issued Date</p>
                          <p style={{ margin: '3px 0 0', fontSize: '0.95rem', fontWeight: 600 }}>{myExperienceLetter.data.letterDate || new Date(myExperienceLetter.created_at).toLocaleDateString('en-IN')}</p>
                        </div>
                      </div>
                    </div>

                    <div style={{ background: '#f3f4f6', padding: '2rem 1rem', borderRadius: '12px' }}>
                      <ExperienceLetterDocument data={myExperienceLetter.data} />
                    </div>
                  </div>
                ) : (
                  <div className="glass-card" style={{ textAlign: 'center', padding: '4rem 2rem', maxWidth: '650px', margin: '2rem auto' }}>
                    <div style={{ width: '64px', height: '64px', borderRadius: '50%', backgroundColor: 'rgba(200,146,42,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.5rem' }}>
                      <Award size={32} color="#c8922a" />
                    </div>
                    <h3 style={{ fontSize: '1.3rem', fontWeight: 800, marginBottom: '0.5rem' }}>Experience Letter Pending</h3>
                    <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.9rem', lineHeight: 1.6, margin: '0 0 1.5rem' }}>
                      Your official experience certificate has not been issued yet. Once generated and authorized by the HR department upon completion of formalities, your certificate will appear here for viewing and instant download.
                    </p>
                    <button
                      onClick={() => setAttendanceTab('overview')}
                      className="btn btn-secondary"
                      style={{ fontSize: '0.85rem', padding: '0.5rem 1.25rem' }}
                    >
                      ← Back to Overview
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* VIEW: EMPLOYEE TASKS & PERFORMANCE (ASSIGNED BY RUCHI) */}
            {attendanceTab === 'performance' && (() => {
              const myTasks = employeeTasks;
              const totalAssigned = myTasks.length;
              const inProgress = myTasks.filter(t => t.status === 'in_progress').length;
              const blockedClientDocs = myTasks.filter(t => t.status === 'waiting_client_docs').length;
              const awaitingReviewCount = myTasks.filter(t => REVIEWABLE_STATUSES.includes(t.status)).length;
              const reworkCount = myTasks.filter(t => t.status === 'rework_required').length;
              const completedTasksCount = myTasks.filter(t => t.status === 'completed').length;

              const todayISTStr = getTodayISTString();
              const myComplianceTasks = myTasks
                .filter(t => t.is_compliance || t.compliance)
                .map(t => ({ task: t, eff: getEffectiveDeadlineStatus(t, todayISTStr) }))
                .sort((a, b) => {
                  const da = a.task.compliance?.statutory_due_date || a.task.compliance?.internal_target_date || a.task.due_date || '9999-12-31';
                  const db = b.task.compliance?.statutory_due_date || b.task.compliance?.internal_target_date || b.task.due_date || '9999-12-31';
                  return da.localeCompare(db);
                });
              const activeComplianceCount = myComplianceTasks.filter(x => !x.eff.isCompleted).length;
              const overdueComplianceCount = myComplianceTasks.filter(x => x.eff.isOverdue).length;
              const dueSoonComplianceCount = myComplianceTasks.filter(x => !x.eff.isOverdue && x.eff.isDueWithin15).length;

              const myFinalizedReports = (monthlyReports || [])
                .filter(r => r.employee_id === activeEmployee.id && r.status === 'finalized')
                .sort((a, b) => (b.month || '').localeCompare(a.month || ''));

              const evaluatedList = myTasks.filter(t => t.scorecard && t.scorecard.percentage != null);
              const ratedFinalizedReports = myFinalizedReports.filter(
                r => r?.scorecard_metrics?.has_data && r.scorecard_metrics.overall_percentage != null
              );
              const hasEmployeeRatingData = ratedFinalizedReports.length > 0 || evaluatedList.length > 0;
              const myAvgScore = ratedFinalizedReports.length > 0
                ? Math.round(ratedFinalizedReports.reduce((acc, r) => acc + Number(r.scorecard_metrics.overall_percentage || 0), 0) / ratedFinalizedReports.length)
                : evaluatedList.length > 0
                ? Math.round(evaluatedList.reduce((acc, t) => acc + Number(t.scorecard.percentage || 0), 0) / evaluatedList.length)
                : 0;

              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                  {/* Performance Welcome Banner (Light Mode) */}
                  <div className="glass-card" style={{
                    padding: '1.5rem',
                    background: 'linear-gradient(135deg, #fffbeb 0%, #ffffff 100%)',
                    border: '1px solid rgba(200,146,42,0.35)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '1rem'
                  }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '4px' }}>
                        <span style={{ fontSize: '0.78rem', fontWeight: 800, textTransform: 'uppercase', color: '#b45309', letterSpacing: '0.8px' }}>
                          Task Management System
                        </span>
                        <span style={{ padding: '2px 8px', borderRadius: '10px', fontSize: '0.72rem', fontWeight: 700, backgroundColor: '#fef3c7', color: '#92400e', border: '1px solid #fde68a' }}>
                          Official TOSBS Tasks
                        </span>
                      </div>
                      <h2 style={{ fontSize: '1.4rem', fontWeight: 800, margin: '0 0 4px', color: '#0f172a' }}>
                        My Tasks & Deliverables
                      </h2>
                      <p style={{ margin: 0, fontSize: '0.85rem', color: '#475569' }}>
                        Execute assigned responsibilities, hand over deliverables, and inspect your evaluated scorecards & monthly reports.
                      </p>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                      <button
                        onClick={() => {
                          loadEmployeePerformanceData(activeEmployee.id);
                          loadMonthlyReports(activeEmployee.id);
                        }}
                        className="btn btn-secondary"
                        style={{ padding: '6px 14px', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '5px' }}
                      >
                        <Clock size={14} /> Refresh
                      </button>
                    </div>
                  </div>

                  {/* KPI Overview Cards */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '1rem' }}>
                    <div className="glass-card" style={{ padding: '1.25rem' }}>
                      <p style={{ margin: 0, fontSize: '0.75rem', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: 600 }}>Total Tasks</p>
                      <h3 style={{ margin: '4px 0 0', fontSize: '1.75rem', fontWeight: 800, color: '#0f172a' }}>{totalAssigned}</h3>
                    </div>

                    <div className="glass-card" style={{ padding: '1.25rem' }}>
                      <p style={{ margin: 0, fontSize: '0.75rem', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: 600 }}>In Progress</p>
                      <h3 style={{ margin: '4px 0 0', fontSize: '1.75rem', fontWeight: 800, color: '#d97706' }}>{inProgress}</h3>
                    </div>

                    <div className="glass-card" style={{
                      padding: '1.25rem',
                      border: blockedClientDocs > 0 ? '1px solid #f59e0b' : undefined,
                      backgroundColor: blockedClientDocs > 0 ? '#fffbeb' : undefined
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <p style={{ margin: 0, fontSize: '0.75rem', color: blockedClientDocs > 0 ? '#b45309' : '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: 700 }}>Client Delayed</p>
                        {blockedClientDocs > 0 && <span style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: '#d97706' }} />}
                      </div>
                      <h3 style={{ margin: '4px 0 0', fontSize: '1.75rem', fontWeight: 800, color: '#d97706' }}>{blockedClientDocs}</h3>
                    </div>

                    <div className="glass-card" style={{ padding: '1.25rem' }}>
                      <p style={{ margin: 0, fontSize: '0.75rem', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: 600 }}>Awaiting Review</p>
                      <h3 style={{ margin: '4px 0 0', fontSize: '1.75rem', fontWeight: 800, color: '#7c3aed' }}>{awaitingReviewCount}</h3>
                    </div>

                    <div className="glass-card" style={{
                      padding: '1.25rem',
                      border: reworkCount > 0 ? '1px solid #fb923c' : undefined,
                      backgroundColor: reworkCount > 0 ? '#fff7ed' : undefined
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <p style={{ margin: 0, fontSize: '0.75rem', color: reworkCount > 0 ? '#c2410c' : '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: 700 }}>Rework Required</p>
                        {reworkCount > 0 && <span style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: '#ea580c' }} />}
                      </div>
                      <h3 style={{ margin: '4px 0 0', fontSize: '1.75rem', fontWeight: 800, color: '#ea580c' }}>{reworkCount}</h3>
                    </div>

                    <div className="glass-card" style={{ padding: '1.25rem' }}>
                      <p style={{ margin: 0, fontSize: '0.75rem', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: 600 }}>Approved / Completed</p>
                      <h3 style={{ margin: '4px 0 0', fontSize: '1.75rem', fontWeight: 800, color: '#059669' }}>{completedTasksCount}</h3>
                    </div>

                    <div className="glass-card" style={{ padding: '1.25rem' }}>
                      <p style={{ margin: 0, fontSize: '0.75rem', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: 600 }}>Monthly Rating Avg</p>
                      <h3 style={{ margin: '4px 0 0', fontSize: '1.75rem', fontWeight: 800, color: '#b45309' }}>
                        {hasEmployeeRatingData ? `${myAvgScore}%` : '—'}
                      </h3>
                    </div>
                  </div>

                  {/* Phase 4: Employee Finalized Monthly Performance Report Cards */}
                  <div className="glass-card" style={{ padding: '1.25rem', border: '1px solid #e2e8f0' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.85rem' }}>
                      <div>
                        <div style={{ fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', color: '#b45309', letterSpacing: '0.6px' }}>
                          Monthly Performance Appraisal
                        </div>
                        <h3 style={{ margin: '2px 0 0', fontSize: '1.05rem', fontWeight: 800, color: '#0f172a' }}>
                          My Monthly Report Cards ({myFinalizedReports.length})
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => loadMonthlyReports(activeEmployee.id)}
                        className="btn btn-secondary"
                        style={{ padding: '5px 12px', fontSize: '0.76rem' }}
                      >
                        Refresh Reports
                      </button>
                    </div>

                    {myFinalizedReports.length === 0 ? (
                      <div style={{ padding: '0.9rem 1rem', backgroundColor: '#f8fafc', borderRadius: '10px', border: '1px dashed #cbd5e1', fontSize: '0.82rem', color: '#64748b' }}>
                        No finalized monthly performance report cards yet. Draft reports remain confidential to leads/HR until finalized.
                      </div>
                    ) : (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '0.75rem' }}>
                        {myFinalizedReports.map((rep) => {
                          const ack = rep.employee_acknowledgement;
                          return (
                            <div key={rep.report_id || rep.month} style={{ padding: '0.95rem 1rem', backgroundColor: '#f8fafc', borderRadius: '10px', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                                <div>
                                  <div style={{ fontWeight: 800, fontSize: '0.95rem', color: '#0f172a' }}>{rep.month_label || rep.month}</div>
                                  <div style={{ fontSize: '0.74rem', color: '#64748b' }}>
                                    Finalized by {rep.finalized_by || 'Lead / HR'}
                                  </div>
                                </div>
                                <span style={{
                                  padding: '3px 9px',
                                  borderRadius: '12px',
                                  fontSize: '0.72rem',
                                  fontWeight: 700,
                                  backgroundColor: ack?.acknowledged ? '#ecfdf5' : '#eff6ff',
                                  color: ack?.acknowledged ? '#047857' : '#1d4ed8',
                                  border: `1px solid ${ack?.acknowledged ? '#a7f3d0' : '#bfdbfe'}`
                                }}>
                                  {ack?.acknowledged ? '✓ Acknowledged' : 'Finalized Report'}
                                </span>
                              </div>

                              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px', padding: '8px', backgroundColor: '#ffffff', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '0.76rem' }}>
                                <div>
                                  <div style={{ color: '#64748b', fontSize: '0.68rem', fontWeight: 600 }}>Completed</div>
                                  <div style={{ fontWeight: 800, color: '#059669' }}>{rep.task_metrics?.completed_during_month ?? 0}</div>
                                </div>
                                <div>
                                  <div style={{ color: '#64748b', fontSize: '0.68rem', fontWeight: 600 }}>Assigned</div>
                                  <div style={{ fontWeight: 800, color: '#0f172a' }}>{rep.task_metrics?.assigned_during_month ?? 0}</div>
                                </div>
                                <div>
                                  <div style={{ color: '#64748b', fontSize: '0.68rem', fontWeight: 600 }}>Monthly Rating</div>
                                  <div style={{ fontWeight: 800, color: '#b45309' }}>
                                    {rep.scorecard_metrics?.has_data && rep.scorecard_metrics?.overall_percentage != null
                                      ? `${rep.scorecard_metrics.overall_percentage}%`
                                      : '—'}
                                  </div>
                                </div>
                              </div>

                              <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end', marginTop: '2px' }}>
                                <button
                                  type="button"
                                  onClick={() => handleOpenMonthlyReportModal(rep, false)}
                                  className="btn btn-secondary"
                                  style={{ padding: '5px 10px', fontSize: '0.75rem' }}
                                >
                                  View / Acknowledge
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenMonthlyReportModal(rep, true)}
                                  className="btn btn-primary"
                                  style={{ padding: '5px 10px', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                >
                                  <Download size={13} /> PDF
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Employee Upcoming Compliance Deadlines Panel (Light Mode) */}
                  {myComplianceTasks.length > 0 && (
                    <div style={{
                      padding: '1.25rem',
                      backgroundColor: '#f8fafc',
                      color: '#0f172a',
                      borderRadius: '14px',
                      border: overdueComplianceCount > 0 ? '1.5px solid #fca5a5' : '1px solid #cbd5e1'
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.85rem' }}>
                        <div>
                          <div style={{ fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', color: '#1d4ed8', letterSpacing: '0.6px' }}>
                            ⚖️ Statutory & Internal Compliance Deadlines
                          </div>
                          <h3 style={{ margin: '2px 0 0', fontSize: '1.05rem', fontWeight: 800, color: '#0f172a' }}>
                            Your Assigned Compliance Filings ({activeComplianceCount} active)
                          </h3>
                        </div>
                        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', fontSize: '0.75rem' }}>
                          {overdueComplianceCount > 0 && (
                            <span style={{ padding: '4px 10px', borderRadius: '12px', fontWeight: 700, backgroundColor: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca' }}>
                              🚨 {overdueComplianceCount} Overdue
                            </span>
                          )}
                          {dueSoonComplianceCount > 0 && (
                            <span style={{ padding: '4px 10px', borderRadius: '12px', fontWeight: 700, backgroundColor: '#fffbeb', color: '#b45309', border: '1px solid #fde68a' }}>
                              ⚡ {dueSoonComplianceCount} Due Soon (≤15d)
                            </span>
                          )}
                          <span style={{ padding: '4px 10px', borderRadius: '12px', fontWeight: 600, backgroundColor: '#ffffff', color: '#475569', border: '1px solid #e2e8f0' }}>
                            🔒 Statutory dates managed by Lead/HR
                          </span>
                        </div>
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))', gap: '0.75rem' }}>
                        {myComplianceTasks.filter(x => !x.eff.isCompleted).slice(0, 6).map(({ task: ct, eff }) => {
                          const comp = ct.compliance || {};
                          const docs = comp.required_docs_checklist || [];
                          const docsDone = docs.filter(d => d.received).length;
                          return (
                            <div key={`comp-ov-${ct.id}`} style={{
                              padding: '0.85rem',
                              backgroundColor: '#ffffff',
                              borderRadius: '10px',
                              border: eff.isOverdue ? '1px solid #fca5a5' : eff.isDueWithin7 ? '1px solid #fcd34d' : '1px solid #e2e8f0'
                            }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#1d4ed8' }}>
                                  {comp.category || ct.category}{comp.subcategory ? ` • ${comp.subcategory}` : ''}
                                </span>
                                {eff.isOverdue ? (
                                  <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '2px 6px', borderRadius: '6px', backgroundColor: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca' }}>
                                    🚨 OVERDUE
                                  </span>
                                ) : eff.isDueWithin7 ? (
                                  <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '2px 6px', borderRadius: '6px', backgroundColor: '#fffbeb', color: '#b45309', border: '1px solid #fde68a' }}>
                                    ⚡ DUE SOON
                                  </span>
                                ) : eff.isDueWithin15 ? (
                                  <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '2px 6px', borderRadius: '6px', backgroundColor: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe' }}>
                                    🕒 ≤15 DAYS
                                  </span>
                                ) : null}
                              </div>
                              <div style={{ fontWeight: 700, fontSize: '0.88rem', color: '#0f172a', marginBottom: '2px' }}>{ct.title}</div>
                              <div style={{ fontSize: '0.76rem', color: '#b45309', marginBottom: '6px' }}>Client: <strong>{comp.client_name || 'Client'}</strong></div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', color: '#475569', borderTop: '1px solid #f1f5f9', paddingTop: '6px' }}>
                                <span>⚖️ Stat: <strong style={{ color: eff.isStatutoryOverdue ? '#dc2626' : '#b45309' }}>{formatDisplayDate(comp.statutory_due_date)}</strong></span>
                                <span>🎯 Int: <strong style={{ color: eff.isInternalOverdue ? '#dc2626' : '#0369a1' }}>{formatDisplayDate(comp.internal_target_date || ct.due_date)}</strong></span>
                              </div>
                              {docs.length > 0 && (
                                <div style={{ marginTop: '4px', fontSize: '0.72rem', color: '#64748b' }}>
                                  Checklist: {docsDone}/{docs.length} required docs received
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Tasks List */}
                  {employeePerformanceLoading ? (
                    <div style={{ textAlign: 'center', padding: '3rem' }}>
                      <Clock size={28} className="animate-spin" style={{ color: 'var(--color-orange)', margin: '0 auto 1rem' }} />
                      <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.9rem' }}>Loading your tasks & scorecards...</p>
                    </div>
                  ) : myTasks.length === 0 ? (
                    <div className="glass-card" style={{ textAlign: 'center', padding: '3.5rem 1.5rem' }}>
                      <div style={{ width: '56px', height: '56px', borderRadius: '14px', backgroundColor: 'rgba(200,146,42,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-orange)', margin: '0 auto 1rem' }}>
                        <Target size={28} />
                      </div>
                      <h3 style={{ fontSize: '1.2rem', marginBottom: '0.5rem' }}>No Tasks Assigned Yet</h3>
                      <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.85rem', maxWidth: '420px', margin: '0 auto', lineHeight: 1.5 }}>
                        You currently do not have any active tasks assigned. When a task is assigned, it will appear here with instructions, due dates, and submission controls.
                      </p>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                      {myTasks.map((task) => {
                        const rev = normalizeTaskReview(task);
                        const latestDecision = [...(rev.history || [])].reverse().find(h => h.decision === 'approved' || h.decision === 'rework_required') || null;
                        const isSubmitted = task.status === 'submitted';
                        const isUnderReview = task.status === 'under_review';
                        const isRework = task.status === 'rework_required';
                        const isResubmitted = task.status === 'resubmitted';
                        const isAwaitingReview = REVIEWABLE_STATUSES.includes(task.status);
                        const isCompleted = task.status === 'completed';
                        const isInProgress = task.status === 'in_progress';
                        const isAssigned = task.status === 'assigned';
                        const isBlocked = task.status === 'waiting_client_docs';

                        const prio = (task.priority || 'medium').toLowerCase();
                        const prioBadge = prio === 'urgent'
                          ? { label: '🚨 Urgent', color: '#dc2626', bg: '#fef2f2' }
                          : prio === 'high'
                          ? { label: '⚡ High', color: '#d97706', bg: '#fffbeb' }
                          : prio === 'low'
                          ? { label: '☕ Low', color: '#475569', bg: '#f1f5f9' }
                          : { label: '🔹 Medium', color: '#2563eb', bg: '#eff6ff' };

                        const isOverdue = task.due_date && new Date(task.due_date) < new Date() && !isCompleted && !isBlocked;

                        return (
                          <div
                            key={task.id}
                            className="glass-card"
                            style={{
                              padding: '1.35rem',
                              border: isBlocked
                                ? '1.5px solid #fcd34d'
                                : isRework
                                ? '1.5px solid #fdba74'
                                : isCompleted
                                ? '1px solid #86efac'
                                : isAwaitingReview
                                ? '1.5px solid #c4b5fd'
                                : '1px solid var(--border-color)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '0.9rem'
                            }}
                          >
                            {/* Card Top Row */}
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.75rem' }}>
                              <div style={{ flex: 1, minWidth: '280px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '6px' }}>
                                  <span style={{
                                    padding: '2px 8px',
                                    borderRadius: '6px',
                                    fontSize: '0.72rem',
                                    fontWeight: 700,
                                    backgroundColor: prioBadge.bg,
                                    color: prioBadge.color
                                  }}>
                                    {prioBadge.label}
                                  </span>

                                  <span style={{
                                    padding: '2px 8px',
                                    borderRadius: '6px',
                                    fontSize: '0.72rem',
                                    fontWeight: 600,
                                    backgroundColor: '#f1f5f9',
                                    color: '#475569'
                                  }}>
                                    {task.category || 'General'}
                                  </span>

                                  {(task.is_compliance || task.compliance) && (
                                    <span style={{
                                      padding: '2px 8px',
                                      borderRadius: '6px',
                                      fontSize: '0.72rem',
                                      fontWeight: 700,
                                      backgroundColor: '#eff6ff',
                                      color: '#1d4ed8',
                                      border: '1px solid #bfdbfe'
                                    }}>
                                      ⚖️ Compliance{task.compliance?.client_name ? ` • ${task.compliance.client_name}` : ''}
                                    </span>
                                  )}

                                  <span style={{
                                    padding: '2px 8px',
                                    borderRadius: '6px',
                                    fontSize: '0.72rem',
                                    fontWeight: 700,
                                    backgroundColor: isBlocked
                                      ? '#fffbeb'
                                      : isCompleted
                                      ? '#ecfdf5'
                                      : isRework
                                      ? '#fff7ed'
                                      : isUnderReview
                                      ? '#e0f2fe'
                                      : isResubmitted
                                      ? '#f5f3ff'
                                      : isSubmitted
                                      ? '#f5f3ff'
                                      : isInProgress
                                      ? '#fef3c7'
                                      : '#eff6ff',
                                    color: isBlocked
                                      ? '#b45309'
                                      : isCompleted
                                      ? '#059669'
                                      : isRework
                                      ? '#c2410c'
                                      : isUnderReview
                                      ? '#0369a1'
                                      : isResubmitted
                                      ? '#6d28d9'
                                      : isSubmitted
                                      ? '#6d28d9'
                                      : isInProgress
                                      ? '#b45309'
                                      : '#1d4ed8'
                                  }}>
                                    {isBlocked ? '⏳ Blocked (Client Docs)'
                                      : isCompleted ? '✓ Approved / Completed'
                                      : isUnderReview ? '🔎 Under Lead Review'
                                      : isResubmitted ? '🔄 Resubmitted • Awaiting Review'
                                      : isRework ? '↩️ Rework Required'
                                      : isSubmitted ? '📤 Submitted • Awaiting Review'
                                      : isInProgress ? '⚙️ In Progress'
                                      : '📌 Assigned'}
                                  </span>

                                  {rev.revision_count > 0 && (
                                    <span style={{
                                      padding: '2px 8px',
                                      borderRadius: '6px',
                                      fontSize: '0.72rem',
                                      fontWeight: 700,
                                      backgroundColor: '#fff7ed',
                                      color: '#c2410c',
                                      border: '1px solid #fed7aa'
                                    }}>
                                      🔄 Revisions: {rev.revision_count}
                                    </span>
                                  )}

                                  {isBlocked ? (
                                    <span style={{
                                      padding: '2px 8px',
                                      borderRadius: '6px',
                                      fontSize: '0.72rem',
                                      fontWeight: 700,
                                      backgroundColor: '#fffbeb',
                                      color: '#b45309',
                                      border: '1px solid #fde68a'
                                    }}>
                                      ⏳ SLA Paused (Client Delay)
                                    </span>
                                  ) : isOverdue ? (
                                    <span style={{
                                      padding: '2px 8px',
                                      borderRadius: '6px',
                                      fontSize: '0.72rem',
                                      fontWeight: 700,
                                      backgroundColor: '#fef2f2',
                                      color: '#dc2626'
                                    }}>
                                      ⚠️ Overdue
                                    </span>
                                  ) : null}
                                </div>

                                <h3 style={{ fontSize: '1.2rem', fontWeight: 800, margin: '0 0 6px', color: '#0f172a' }}>
                                  {task.title}
                                </h3>

                                {task.description && (
                                  <p style={{ margin: 0, fontSize: '0.85rem', color: '#475569', lineHeight: 1.55 }}>
                                    {task.description}
                                  </p>
                                )}
                              </div>

                              <div style={{
                                padding: '8px 12px',
                                backgroundColor: '#f8fafc',
                                borderRadius: '8px',
                                border: '1px solid #e2e8f0',
                                minWidth: '180px',
                                fontSize: '0.78rem'
                              }}>
                                <div style={{ color: '#64748b', marginBottom: '3px' }}>
                                  Assigned By: <strong style={{ color: '#0f172a' }}>{task.assigned_by || 'Task Lead'}</strong>
                                </div>
                                <div style={{ color: '#64748b', marginBottom: '3px' }}>
                                  Due Date: <strong style={{ color: isOverdue ? '#dc2626' : '#0f172a' }}>{task.due_date}</strong>
                                </div>
                                {task.estimated_hours && (
                                  <div style={{ color: '#64748b' }}>
                                    Est. Hours: <strong style={{ color: '#0f172a' }}>{task.estimated_hours}h</strong>
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Compliance Deadlines & Required Documents Checklist (Read-Only Statutory Dates, Light Mode) */}
                            {(task.is_compliance || task.compliance) && (() => {
                              const comp = task.compliance || {};
                              const cEff = getEffectiveDeadlineStatus(task, todayISTStr);
                              const reqDocs = Array.isArray(comp.required_docs_checklist) ? comp.required_docs_checklist : [];
                              return (
                                <div style={{
                                  padding: '12px 14px',
                                  backgroundColor: '#f8fafc',
                                  color: '#0f172a',
                                  borderRadius: '10px',
                                  border: cEff.isOverdue ? '1px solid #fca5a5' : '1px solid #bfdbfe',
                                  fontSize: '0.82rem'
                                }}>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' }}>
                                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                                      <span style={{ fontWeight: 800, color: '#1d4ed8', fontSize: '0.74rem', textTransform: 'uppercase' }}>
                                        ⚖️ Compliance Details
                                      </span>
                                      <span style={{ color: '#b45309', fontWeight: 700 }}>Client: {comp.client_name || 'Client'}</span>
                                      {comp.subcategory && <span style={{ color: '#475569' }}>• {comp.subcategory}</span>}
                                      {comp.financial_year && (
                                        <span style={{ color: '#64748b' }}>
                                          ({comp.financial_year}{comp.assessment_year && comp.assessment_year !== 'N/A' ? ` / ${comp.assessment_year}` : ''})
                                        </span>
                                      )}
                                    </div>
                                    <span style={{ fontSize: '0.7rem', color: '#64748b' }}>
                                      🔒 Statutory deadline locked (Lead/HR managed)
                                    </span>
                                  </div>

                                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.65rem', marginBottom: reqDocs.length > 0 ? '8px' : 0 }}>
                                    <div style={{ padding: '8px 10px', backgroundColor: '#ffffff', borderRadius: '8px', border: '1px solid #fde68a' }}>
                                      <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#b45309', textTransform: 'uppercase' }}>
                                        ⚖️ Statutory Deadline
                                      </div>
                                      <div style={{ fontSize: '0.92rem', fontWeight: 800, color: cEff.isStatutoryOverdue ? '#dc2626' : '#0f172a', marginTop: '2px' }}>
                                        {formatDisplayDate(comp.statutory_due_date)}
                                      </div>
                                      <div style={{ fontSize: '0.7rem', color: '#64748b' }}>
                                        {cEff.daysToStatutory === null
                                          ? 'Not specified'
                                          : cEff.daysToStatutory < 0
                                          ? `Overdue by ${Math.abs(cEff.daysToStatutory)} day(s)`
                                          : cEff.daysToStatutory === 0
                                          ? 'Due Today'
                                          : `${cEff.daysToStatutory} day(s) remaining`}
                                      </div>
                                    </div>

                                    <div style={{ padding: '8px 10px', backgroundColor: '#ffffff', borderRadius: '8px', border: '1px solid #bae6fd' }}>
                                      <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#0369a1', textTransform: 'uppercase' }}>
                                        🎯 Internal Target Date
                                      </div>
                                      <div style={{ fontSize: '0.92rem', fontWeight: 800, color: cEff.isInternalOverdue ? '#dc2626' : '#0f172a', marginTop: '2px' }}>
                                        {formatDisplayDate(comp.internal_target_date || task.due_date)}
                                      </div>
                                      <div style={{ fontSize: '0.7rem', color: '#64748b' }}>
                                        {isBlocked
                                          ? 'SLA Paused (Waiting Client Docs)'
                                          : cEff.daysToInternal === null
                                          ? 'Not specified'
                                          : cEff.daysToInternal < 0
                                          ? `Overdue by ${Math.abs(cEff.daysToInternal)} day(s)`
                                          : cEff.daysToInternal === 0
                                          ? 'Due Today'
                                          : `${cEff.daysToInternal} day(s) remaining`}
                                      </div>
                                    </div>
                                  </div>

                                  {reqDocs.length > 0 && (
                                    <div style={{ paddingTop: '8px', borderTop: '1px solid #e2e8f0' }}>
                                      <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#475569', textTransform: 'uppercase', marginBottom: '6px' }}>
                                        Required Client Documents Checklist ({reqDocs.filter(d => d.received).length}/{reqDocs.length})
                                      </div>
                                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                                        {reqDocs.map((doc) => (
                                          <button
                                            key={doc.id}
                                            type="button"
                                            disabled={isCompleted}
                                            onClick={() => handleToggleEmployeeComplianceDoc(task, doc.id)}
                                            style={{
                                              padding: '4px 10px',
                                              borderRadius: '6px',
                                              fontSize: '0.74rem',
                                              fontWeight: 600,
                                              cursor: isCompleted ? 'default' : 'pointer',
                                              backgroundColor: doc.received ? '#ecfdf5' : '#ffffff',
                                              color: doc.received ? '#059669' : '#334155',
                                              border: `1px solid ${doc.received ? '#a7f3d0' : '#cbd5e1'}`
                                            }}
                                          >
                                            {doc.received ? '✓ ' : '☐ '}{doc.name}
                                          </button>
                                        ))}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              );
                            })()}

                            {/* Client Document Delay Active Banner (Light Mode) */}
                            {(isBlocked || task.client_delay?.is_delayed) && (
                              <div style={{
                                padding: '12px 14px',
                                backgroundColor: '#fffbeb',
                                borderRadius: '8px',
                                border: '1px solid #fde68a',
                                fontSize: '0.82rem'
                              }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '6px' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <span style={{ fontWeight: 800, color: '#b45309', textTransform: 'uppercase', fontSize: '0.74rem' }}>
                                      ⏳ Client Document Delay Active
                                    </span>
                                    {task.client_delay?.current_delay?.reported_at && (
                                      <span style={{ padding: '2px 8px', borderRadius: '10px', fontSize: '0.72rem', fontWeight: 700, backgroundColor: '#fef3c7', color: '#92400e', border: '1px solid #fde68a' }}>
                                        Paused since {new Date(task.client_delay.current_delay.reported_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
                                      </span>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedDelayTask(task);
                                      setIsClientDelayModalOpen(true);
                                    }}
                                    className="btn btn-secondary"
                                    style={{ padding: '4px 10px', fontSize: '0.76rem', borderColor: '#f59e0b', color: '#92400e', backgroundColor: '#ffffff', display: 'flex', alignItems: 'center', gap: '4px' }}
                                  >
                                    📋 Manage Delay / Mark Docs Received
                                  </button>
                                </div>

                                {task.client_delay?.current_delay?.description && (
                                  <p style={{ margin: '0 0 6px', color: '#78350f', fontSize: '0.82rem', lineHeight: 1.5 }}>
                                    <strong>Pending:</strong> {task.client_delay.current_delay.description}
                                  </p>
                                )}

                                {task.client_delay?.current_delay?.missing_docs?.length > 0 && (
                                  <div style={{ marginTop: '6px', paddingTop: '6px', borderTop: '1px solid #fde68a' }}>
                                    <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#92400e', textTransform: 'uppercase' }}>Missing Documents:</span>
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '4px' }}>
                                      {task.client_delay.current_delay.missing_docs.map((doc, idx) => (
                                        <span key={idx} style={{
                                          padding: '2px 8px',
                                          borderRadius: '4px',
                                          fontSize: '0.72rem',
                                          fontWeight: 600,
                                          backgroundColor: doc.received ? '#ecfdf5' : '#fef2f2',
                                          color: doc.received ? '#059669' : '#dc2626',
                                          border: `1px solid ${doc.received ? '#a7f3d0' : '#fecaca'}`
                                        }}>
                                          {doc.received ? '✓ ' : '✗ '}{doc.name}
                                        </span>
                                      ))}
                                    </div>
                                  </div>
                                )}

                                {task.client_delay?.current_delay?.follow_ups?.length > 0 && (
                                  <div style={{ marginTop: '8px', fontSize: '0.75rem', color: '#92400e' }}>
                                    <strong>Latest Follow-up:</strong> ({task.client_delay.current_delay.follow_ups.slice(-1)[0].method} on {task.client_delay.current_delay.follow_ups.slice(-1)[0].date}): {task.client_delay.current_delay.follow_ups.slice(-1)[0].remarks}
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Rework Required / Latest Lead Feedback Banner (Light Mode) */}
                            {(isRework || latestDecision) && (() => {
                              const reviewObj = isRework && rev.active_rework
                                ? {
                                    decision: 'rework_required',
                                    reviewer_name: rev.active_rework.requested_by,
                                    reviewed_at: rev.active_rework.requested_at,
                                    comments: rev.active_rework.reason,
                                    instructions: rev.active_rework.instructions,
                                    correction_checklist: rev.active_rework.correction_checklist
                                  }
                                : {
                                    decision: latestDecision?.decision,
                                    reviewer_name: latestDecision?.reviewed_by,
                                    reviewed_at: latestDecision?.reviewed_at,
                                    comments: latestDecision?.review_comments,
                                    instructions: latestDecision?.instructions,
                                    correction_checklist: latestDecision?.correction_checklist
                                  };
                              const isReworkBanner = reviewObj.decision === 'rework_required' || isRework;
                              return (
                                <div style={{
                                  padding: '12px 14px',
                                  backgroundColor: isReworkBanner ? '#fff7ed' : '#ecfdf5',
                                  borderRadius: '10px',
                                  border: isReworkBanner ? '1.5px solid #fdba74' : '1px solid #a7f3d0',
                                  fontSize: '0.82rem'
                                }}>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '6px' }}>
                                    <span style={{ fontWeight: 800, color: isReworkBanner ? '#c2410c' : '#047857', textTransform: 'uppercase', fontSize: '0.74rem' }}>
                                      {isReworkBanner ? '↩️ Rework Requested by Lead' : '✅ Latest Lead Review Approval'}
                                      {reviewObj.reviewer_name ? ` • ${reviewObj.reviewer_name}` : ''}
                                    </span>
                                    <span style={{ fontSize: '0.72rem', color: '#64748b' }}>
                                      {reviewObj.reviewed_at ? new Date(reviewObj.reviewed_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}
                                    </span>
                                  </div>
                                  {reviewObj.comments && (
                                    <p style={{ margin: '0 0 6px', color: '#0f172a', lineHeight: 1.5 }}>
                                      <strong>Review Feedback:</strong> {reviewObj.comments}
                                    </p>
                                  )}
                                  {reviewObj.instructions && (
                                    <p style={{ margin: '0 0 6px', color: '#9a3412', lineHeight: 1.5 }}>
                                      <strong>Correction Instructions:</strong> {reviewObj.instructions}
                                    </p>
                                  )}
                                  {Array.isArray(reviewObj.correction_checklist) && reviewObj.correction_checklist.length > 0 && (
                                    <div style={{ marginTop: '6px', paddingTop: '6px', borderTop: '1px solid #fed7aa' }}>
                                      <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#c2410c', textTransform: 'uppercase' }}>Correction Checklist:</span>
                                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '4px' }}>
                                        {reviewObj.correction_checklist.map((chk, idx) => (
                                          <span key={chk.id || idx} style={{
                                            padding: '2px 8px',
                                            borderRadius: '4px',
                                            fontSize: '0.72rem',
                                            backgroundColor: chk.done ? '#ecfdf5' : '#ffffff',
                                            color: chk.done ? '#047857' : '#c2410c',
                                            border: `1px solid ${chk.done ? '#a7f3d0' : '#fdba74'}`
                                          }}>
                                            {chk.done ? '✓ ' : '☐ '}{chk.text}
                                          </span>
                                        ))}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              );
                            })()}

                            {/* If Employee Submitted */}
                            {task.submission_notes && (
                              <div style={{
                                padding: '10px 14px',
                                backgroundColor: '#f5f3ff',
                                borderRadius: '8px',
                                border: '1px solid #ddd6fe',
                                fontSize: '0.82rem'
                              }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                                  <span style={{ fontWeight: 700, color: '#6d28d9', textTransform: 'uppercase', fontSize: '0.72rem' }}>
                                    Your Submission Handover Notes
                                  </span>
                                  <span style={{ color: '#64748b', fontSize: '0.72rem' }}>
                                    {task.submitted_at ? new Date(task.submitted_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}
                                  </span>
                                </div>
                                <p style={{ margin: 0, color: '#1e293b', lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>
                                  "{task.submission_notes}"
                                </p>
                                {task.deliverable_url && (
                                  <div style={{ marginTop: '6px' }}>
                                    <a
                                      href={task.deliverable_url.startsWith('http') ? task.deliverable_url : `https://${task.deliverable_url}`}
                                      target="_blank"
                                      rel="noreferrer"
                                      style={{ color: '#b45309', fontSize: '0.78rem', textDecoration: 'underline', fontWeight: 600 }}
                                    >
                                      🔗 Deliverable Link: {task.deliverable_url} ↗
                                    </a>
                                  </div>
                                )}
                              </div>
                            )}

                            {/* If Scorecard Issued */}
                            {task.scorecard && (
                              <div style={{
                                padding: '12px 16px',
                                backgroundColor: '#ecfdf5',
                                borderRadius: '10px',
                                border: '1.5px solid #a7f3d0',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                flexWrap: 'wrap',
                                gap: '0.75rem'
                              }}>
                                <div>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '3px' }}>
                                    <span style={{ fontWeight: 800, color: '#047857', fontSize: '0.95rem' }}>
                                      {task.scorecard.grade || 'Grade A+'} — {task.scorecard.gradeLabel || 'Evaluated'}
                                    </span>
                                    <span style={{ color: '#64748b' }}>•</span>
                                    <span style={{ fontWeight: 800, color: '#0f172a', fontSize: '0.9rem' }}>
                                      {task.scorecard.totalScore || 0} / 50 ({task.scorecard.percentage || 0}%)
                                    </span>
                                  </div>
                                  <div style={{ color: '#475569', fontSize: '0.78rem' }}>
                                    Official Scorecard issued by <strong>{task.scorecard.evaluatorName || 'Task Lead'}</strong> on{' '}
                                    {new Date(task.scorecard.evaluationDate || Date.now()).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                                  </div>
                                </div>

                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                                  {rev.history.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedReviewTask(task);
                                        setReviewModalInitialTab('history');
                                        setIsReviewModalOpen(true);
                                      }}
                                      className="btn btn-secondary"
                                      style={{ padding: '6px 12px', fontSize: '0.78rem', display: 'flex', alignItems: 'center', gap: '5px', borderColor: '#c4b5fd', color: '#6d28d9', backgroundColor: '#ffffff' }}
                                    >
                                      <History size={14} /> Review History ({rev.history.length})
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedPerformanceTask(task);
                                      setScorecardModalMode('view');
                                      setIsScorecardModalOpen(true);
                                    }}
                                    className="btn btn-primary"
                                    style={{ padding: '6px 16px', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '6px' }}
                                  >
                                    <Award size={16} /> View & Print Official Scorecard
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Actions for Active / In-progress tasks */}
                            {!isCompleted && (
                              <div style={{ display: 'flex', justifyContent: 'flex-end', flexWrap: 'wrap', gap: '0.75rem', paddingTop: '6px', borderTop: '1px solid #f1f5f9' }}>
                                {isAssigned && (
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateTaskStatus(task, 'in_progress')}
                                    className="btn btn-secondary"
                                    style={{ padding: '6px 14px', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '5px' }}
                                  >
                                    <Clock size={14} /> Start Task
                                  </button>
                                )}

                                {(rev.history.length > 0 || isRework || isAwaitingReview) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedReviewTask(task);
                                      setReviewModalInitialTab('history');
                                      setIsReviewModalOpen(true);
                                    }}
                                    className="btn btn-secondary"
                                    style={{ padding: '6px 14px', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '5px', borderColor: '#c4b5fd', color: '#6d28d9', backgroundColor: '#f5f3ff' }}
                                  >
                                    <History size={14} /> Review History ({rev.history.length})
                                  </button>
                                )}

                                {/* Waiting for Client Documents Button */}
                                {!isBlocked ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedDelayTask(task);
                                      setIsClientDelayModalOpen(true);
                                    }}
                                    className="btn btn-secondary"
                                    style={{ padding: '6px 14px', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '5px', borderColor: '#fcd34d', color: '#b45309', backgroundColor: '#fffbeb' }}
                                  >
                                    <Clock size={14} /> Waiting for Client Docs
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedDelayTask(task);
                                      setIsClientDelayModalOpen(true);
                                    }}
                                    className="btn btn-secondary"
                                    style={{ padding: '6px 14px', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '5px', borderColor: '#f59e0b', color: '#92400e', backgroundColor: '#fef3c7' }}
                                  >
                                    <Clock size={14} /> Manage Delay & Follow-ups
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedPerformanceTask(task);
                                    setTaskModalMode('submit');
                                    setIsTaskModalOpen(true);
                                  }}
                                  className="btn btn-primary"
                                  style={{
                                    padding: '6px 16px',
                                    fontSize: '0.82rem',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '6px',
                                    backgroundColor: isRework ? '#ea580c' : undefined,
                                    borderColor: isRework ? '#ea580c' : undefined
                                  }}
                                >
                                  {isRework ? <RotateCcw size={15} /> : <Send size={15} />}
                                  {isRework ? 'Correct & Resubmit' : isAwaitingReview ? 'Update Submission' : 'Submit Task Deliverable'}
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}

          </div>
        </div>
      )}

      {/* ATTENDANCE PHOTO VIEW MODAL */}
      {viewingPhotoModal && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.75)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 99999,
            padding: '1rem',
          }}
          onClick={() => setViewingPhotoModal(null)}
        >
          <div
            style={{
              backgroundColor: '#ffffff',
              borderRadius: '12px',
              padding: '1.5rem',
              maxWidth: '460px',
              width: '100%',
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.2)',
              textAlign: 'center',
            }}
            onClick={e => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: '#0f172a' }}>{viewingPhotoModal.title}</h3>
              <button
                type="button"
                onClick={() => setViewingPhotoModal(null)}
                style={{ background: 'none', border: 'none', fontSize: '1.25rem', cursor: 'pointer', color: '#64748b' }}
              >
                ✕
              </button>
            </div>
            {viewingPhotoModal.loading ? (
              <div style={{ padding: '3rem 0', color: '#64748b' }}>
                <p>Loading photo...</p>
              </div>
            ) : viewingPhotoModal.url ? (
              <div>
                <img
                  src={viewingPhotoModal.url}
                  alt={viewingPhotoModal.title}
                  style={{
                    width: '100%',
                    maxHeight: '400px',
                    objectFit: 'contain',
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    transform: 'scaleX(-1)',
                  }}
                />
              </div>
            ) : (
              <p style={{ padding: '2rem 0', color: '#64748b' }}>No photo available.</p>
            )}
          </div>
        </div>
      )}

      {/* OFFER LETTER MODAL */}
      {isOfferLetterModalOpen && (
        <OfferLetterModal
          key={`${selectedOfferLetterEmployee?.id || 'none'}_${isOfferLetterHrMode ? 'hr' : 'view'}_${offerLetterAutoPrint ? 'dl' : 'open'}`}
          isOpen={isOfferLetterModalOpen}
          onClose={() => {
            setIsOfferLetterModalOpen(false);
            setOfferLetterAutoPrint(false);
          }}
          employee={selectedOfferLetterEmployee}
          offerData={selectedOfferLetterData}
          isHrMode={isOfferLetterHrMode}
          autoPrint={offerLetterAutoPrint}
          onAutoPrintHandled={() => setOfferLetterAutoPrint(false)}
          onSaveOfferLetter={handleSaveOfferLetter}
        />
      )}

      {/* EXIT LETTER MODAL (RELIEVING & EXPERIENCE) */}
      {isExitLetterModalOpen && (
        <ExitLetterModal
          key={`${selectedExitLetterEmployee?.id || 'none'}_${exitLetterType}_${isExitLetterHrMode ? 'hr' : 'view'}_${exitLetterAutoPrint ? 'dl' : 'open'}`}
          isOpen={isExitLetterModalOpen}
          onClose={() => {
            setIsExitLetterModalOpen(false);
            setExitLetterAutoPrint(false);
          }}
          employee={selectedExitLetterEmployee}
          letterType={exitLetterType}
          initialData={selectedExitLetterData}
          isHrMode={isExitLetterHrMode}
          autoPrint={exitLetterAutoPrint}
          onAutoPrintHandled={() => setExitLetterAutoPrint(false)}
          onSaveSuccess={(payload, docType) => {
            loadAllExitLetters();
            if (activeEmployee?.id) loadEmployeeExitLetters(activeEmployee.id);
          }}
        />
      )}

      {/* PAYSLIP MODAL */}
      {isPayslipModalOpen && (
        <PayslipModal
          isOpen={isPayslipModalOpen}
          onClose={() => setIsPayslipModalOpen(false)}
          emp={selectedPayslipData.emp}
          breakdown={selectedPayslipData.breakdown}
          monthStr={selectedPayslipData.monthStr}
          isProvisional={Boolean(selectedPayslipData.isProvisional || (!selectedPayslipData.breakdown?.isFinalized && !payrollSnapshots[selectedPayslipData.emp?.id]))}
        />
      )}

      {/* TASK MODAL */}
      {isTaskModalOpen && (
        <TaskModal
          isOpen={isTaskModalOpen}
          onClose={() => setIsTaskModalOpen(false)}
          mode={taskModalMode}
          task={selectedPerformanceTask}
          employees={employees}
          performanceTasks={performanceTasks}
          existingNotifications={allSystemNotifications}
          currentUser={leadUser || hrUser || activeEmployee}
          onTaskSaved={(savedTask) => {
            loadPerformanceData();
            if (leadUser || hrUser) loadComplianceData();
            loadPhase5NotificationsAndPrefs();
            if (activeEmployee) {
              loadEmployeePerformanceData(activeEmployee.id);
            }
          }}
        />
      )}

      {/* SCORECARD MODAL */}
      {isScorecardModalOpen && selectedPerformanceTask && (
        <ScorecardModal
          isOpen={isScorecardModalOpen}
          onClose={() => setIsScorecardModalOpen(false)}
          task={selectedPerformanceTask}
          initialMode={scorecardModalMode}
          currentUser={leadUser || hrUser}
          onScorecardSaved={(updatedTask) => {
            loadPerformanceData();
            if (leadUser || hrUser) loadComplianceData();
            if (activeEmployee) {
              loadEmployeePerformanceData(activeEmployee.id);
            }
          }}
        />
      )}

      {/* CLIENT DOCUMENT DELAY MODAL */}
      {isClientDelayModalOpen && selectedDelayTask && (
        <ClientDelayModal
          isOpen={isClientDelayModalOpen}
          onClose={() => {
            setIsClientDelayModalOpen(false);
            setSelectedDelayTask(null);
          }}
          task={selectedDelayTask}
          currentUser={activeEmployee || leadUser || hrUser}
          isLead={Boolean(leadUser || hrUser)}
          onSaveDelay={handleSaveClientDelay}
        />
      )}

      {/* COMPLIANCE CALENDAR ENTRY MODAL (LEAD / HR ONLY) */}
      {(leadUser || hrUser) && isComplianceCalendarModalOpen && (
        <ComplianceCalendarModal
          isOpen={isComplianceCalendarModalOpen}
          onClose={() => {
            setIsComplianceCalendarModalOpen(false);
            setSelectedComplianceEntry(null);
            setCalendarDefaultDate('');
          }}
          entry={selectedComplianceEntry}
          defaultDate={calendarDefaultDate}
          employees={employees}
          performanceTasks={performanceTasks}
          categories={complianceConfig?.categories || DEFAULT_COMPLIANCE_CATEGORIES}
          currentUser={leadUser || hrUser}
          onSaveComplianceEntry={handleSaveComplianceEntry}
        />
      )}

      {/* COMPLIANCE CONFIGURATION MODAL (LEAD / HR ONLY) */}
      {(leadUser || hrUser) && isComplianceConfigModalOpen && (
        <ComplianceConfigModal
          isOpen={isComplianceConfigModalOpen}
          onClose={() => setIsComplianceConfigModalOpen(false)}
          config={complianceConfig}
          onSaveConfig={handleSaveComplianceConfig}
        />
      )}

      {/* LEAD REVIEW & REVISION MODAL (SHARED FOR LEAD REVIEW + EMPLOYEE READ-ONLY HISTORY) */}
      {isReviewModalOpen && selectedReviewTask && (
        <ReviewModal
          key={`${selectedReviewTask.id}_${selectedReviewTask.status}_${reviewModalInitialTab}_${isReviewModalOpen}`}
          isOpen={isReviewModalOpen}
          onClose={() => {
            setIsReviewModalOpen(false);
            setSelectedReviewTask(null);
          }}
          task={selectedReviewTask}
          currentUser={leadUser || hrUser || activeEmployee}
          initialTab={reviewModalInitialTab}
          onMarkUnderReview={handleMarkUnderReview}
          onApproveTask={handleApproveTask}
          onRequestRework={handleRequestRework}
          onReassignReviewer={handleReassignReviewer}
        />
      )}

      {/* MONTHLY PERFORMANCE REPORT CARD MODAL (PHASE 4) */}
      {isMonthlyReportModalOpen && selectedMonthlyReport && (
        <MonthlyReportModal
          key={`${selectedMonthlyReport.report_id}_${selectedMonthlyReport.status}_${monthlyReportAutoPrint ? 'dl' : 'view'}`}
          isOpen={isMonthlyReportModalOpen}
          onClose={() => {
            setIsMonthlyReportModalOpen(false);
            setSelectedMonthlyReport(null);
            setMonthlyReportAutoPrint(false);
          }}
          report={selectedMonthlyReport}
          currentUser={leadUser || hrUser || activeEmployee}
          performanceTasks={performanceTasks}
          autoPrint={monthlyReportAutoPrint}
          onAutoPrintHandled={() => setMonthlyReportAutoPrint(false)}
          onSaveDraftFeedback={handleSaveMonthlyReportFeedback}
          onRecalculateDraft={handleRecalculateMonthlyDraft}
          onFinalizeReport={handleFinalizeMonthlyReport}
          onAcknowledgeReport={handleAcknowledgeMonthlyReport}
        />
      )}

      {/* CENTRALIZED IN-APP NOTIFICATION CENTRE (PHASE 5) */}
      {isNotificationCenterOpen && (leadUser || hrUser || activeEmployee) && (
        <NotificationCenterModal
          isOpen={isNotificationCenterOpen}
          onClose={() => setIsNotificationCenterOpen(false)}
          currentUser={leadUser || hrUser || activeEmployee}
          notifications={allSystemNotifications}
          performanceTasks={activeEmployee && !leadUser && !hrUser ? employeeTasks : performanceTasks}
          readMap={notificationReadMap}
          notificationPrefs={notificationPrefs}
          onMarkAsRead={handleMarkNotificationRead}
          onMarkAllAsRead={handleMarkAllNotificationsRead}
          onNavigateNotification={handleNavigateFromNotification}
          onSavePreferences={handleSaveNotificationPrefs}
          onRunReminderCheck={leadUser || hrUser ? () => handleRunComplianceReminderCheck({ silent: false }) : null}
        />
      )}
    </div>
  );
}




const splashContainerStyle = { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '85vh', width: '100%', maxWidth: '860px', margin: '0 auto', padding: '1.5rem' };
const splashLogoStyle = { fontSize: '2.5rem', fontWeight: 900, background: 'linear-gradient(135deg, #c8922a, #e0a832)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', letterSpacing: '0.08em' };
const splashCardStyle = { padding: '2.5rem', cursor: 'pointer', transition: 'all 0.2s ease', display: 'flex', flexDirection: 'column' };
const splashIconWrapperStyle = { width: '56px', height: '56px', borderRadius: '14px', backgroundColor: 'rgba(0,0,0,0.03)', border: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '1.5rem' };
const splashLinkStyle = { marginTop: 'auto', display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--color-orange)', fontSize: '0.9rem', fontWeight: 700 };
const loginWrapperStyle = { display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '80vh', width: '100%' };
const sidebarStyle = { width: '260px', height: '100vh', maxHeight: '100vh', background: 'linear-gradient(180deg, #0a1628 0%, #0f1f3d 100%)', borderRight: '1px solid rgba(200,146,42,0.2)', display: 'flex', flexDirection: 'column', position: 'sticky', top: 0, flexShrink: 0, overflow: 'hidden', zIndex: 100 };
const sidebarHeaderStyle = { padding: '1.25rem 1.25rem 1rem', display: 'flex', alignItems: 'center', gap: '0.75rem', borderBottom: '1px solid var(--border-color)', flexShrink: 0 };
const sidebarNavStyle = { padding: '0.75rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.35rem', flex: '1 1 auto', minHeight: 0, overflowY: 'auto', overflowX: 'hidden' };
const sidebarLinkStyle = { display: 'flex', alignItems: 'center', gap: '0.75rem', width: '100%', padding: '0.55rem 0.85rem', borderRadius: '8px', color: '#94a3b8', fontWeight: 500, fontSize: '0.875rem', transition: 'all 0.15s ease', textAlign: 'left', backgroundColor: 'transparent', border: 'none', outline: 'none', cursor: 'pointer', boxShadow: 'none', flexShrink: 0 };
const sidebarLinkActiveStyle = { ...sidebarLinkStyle, color: '#e0a832', backgroundColor: 'rgba(200,146,42,0.15)', borderLeft: '3px solid #c8922a', borderRadius: '0 8px 8px 0', fontWeight: 700 };
const sidebarUserStyle = { padding: '0.75rem 1.25rem', borderTop: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', backgroundColor: '#060910', flexShrink: 0, marginTop: 'auto' };
const logoutButtonStyle = { padding: '6px', borderRadius: '6px', color: 'var(--color-text-secondary)', border: 'none', background: 'none', cursor: 'pointer' };
const badgeCountStyle = { marginLeft: 'auto', fontSize: '0.7rem', fontWeight: 700, padding: '2px 6px', borderRadius: '10px', backgroundColor: '#c8922a', color: '#0a1628' };
const statCardStyle = { padding: '1.5rem' };
const statLabelStyle = { fontSize: '0.8rem', fontWeight: 700, color: 'var(--color-text-muted)' };
const statValStyle = { fontSize: '2.25rem', fontWeight: 800, margin: '0.25rem 0', fontFamily: 'var(--font-display)' };
const statSubStyle = { margin: 0, fontSize: '0.75rem', color: 'var(--color-text-secondary)' };
const analyticsGridStyle = { display: 'flex', gap: '1.5rem', marginTop: '1.5rem', flexWrap: 'wrap' };
const actionItemStyle = { display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.75rem', backgroundColor: 'rgba(0,0,0,0.02)', border: '1px solid var(--border-color)', borderRadius: '8px', cursor: 'pointer', transition: 'all 0.15s ease' };
const cardTitleStyle = { borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem', marginBottom: '1rem', fontSize: '1rem' };
const detailLabelStyle = { margin: 0, fontSize: '0.72rem', fontWeight: 700, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' };
const detailValueStyle = { margin: '3px 0 0', fontSize: '0.9rem', color: 'var(--color-text-primary)', fontWeight: 500 };
const noDataStyle = { color: 'var(--color-text-muted)', fontSize: '0.85rem', margin: 0 };
const EmpDetailRow = ({ label, value }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', padding: '0.4rem 0', borderBottom: '1px solid rgba(0,0,0,0.06)' }}>
    <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.03em', minWidth: '110px' }}>{label}</span>
    <span style={{ fontSize: '0.85rem', color: value ? 'var(--color-text-primary)' : 'var(--color-text-muted)', textAlign: 'right', maxWidth: '180px', wordBreak: 'break-word' }}>{value || '—'}</span>
  </div>
);
const declSectionStyle = { backgroundColor: 'rgba(0,0,0,0.02)', border: '1px solid rgba(200,146,42,0.15)', borderRadius: '12px', padding: '1.25rem' };
const declTitleStyle = { fontSize: '0.9rem', fontWeight: 700, color: 'var(--color-orange)', marginBottom: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.04em' };
const declTextStyle = { fontSize: '0.83rem', color: 'var(--color-text-secondary)', lineHeight: 1.7, margin: 0 };
const declLabelStyle = { fontSize: '0.7rem', fontWeight: 600, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block' };
const declValueStyle = { margin: '2px 0 0', fontSize: '0.88rem', color: 'var(--color-text-primary)', fontWeight: 500 };

// Notification / Wish panel styles
const notifPanelStyle = { position: 'absolute', top: '110%', right: 0, width: '360px', maxWidth: '90vw', backgroundColor: '#ffffff', border: '1px solid var(--border-color)', borderRadius: '14px', boxShadow: '0 12px 32px rgba(16,24,40,0.18)', zIndex: 100 };
const celebrationCardStyle = { display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.85rem', borderRadius: '10px', background: 'linear-gradient(135deg, rgba(200,146,42,0.08), rgba(200,146,42,0.02))', border: '1px solid rgba(200,146,42,0.15)', marginBottom: '0.6rem' };
const wishCardStyle = { padding: '0.85rem', borderRadius: '10px', backgroundColor: 'rgba(16,185,129,0.06)', border: '1px solid rgba(16,185,129,0.15)', marginBottom: '0.6rem' };
const announcementCardStyle = { padding: '0.85rem', borderRadius: '10px', backgroundColor: 'rgba(59,130,246,0.06)', border: '1px solid rgba(59,130,246,0.15)', marginBottom: '0.6rem' };

export default App;