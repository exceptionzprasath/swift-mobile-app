import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { AppState, AppStateStatus, Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchInitialState, fetchEmployeeDailyShift, mutateTable, verifyFace, registerFace, uploadFile, checkEmployeeStatus, BACKEND_URL } from '../services/api';
import { resolveEmployeeShift, isShiftWorkingDay, getLocalDateStr, type ResolvedShift } from '../utils/shiftResolver';

const AUTH_USER_KEY = '@swift_auth_user';
const AUTH_TENANT_KEY = '@swift_tenant_id';
const AUTH_CONFIG_KEY = '@swift_company_config';

export interface FamilyMember {
  name: string;
  relation: string;
  dob?: string;
  contact?: string;
  dependent?: boolean;
}

export interface EducationEntry {
  level: string;
  institute: string;
  year?: string;
  grade?: string;
  field?: string;
}

export interface ExperienceEntry {
  company: string;
  role: string;
  from?: string;
  to?: string;
  ctc?: number;
}

export interface Employee {
  id: string;
  tenantId?: string;
  empCode?: string;
  code?: string;
  password?: string;
  name: string;
  email: string;
  phone?: string;
  whatsappNumber?: string;
  department: string;
  designation: string;
  doj?: string;
  joiningDate?: string;
  basic?: number;
  pan?: string;
  panNumber?: string;
  aadhaar?: string;
  bankAcc?: string;
  bankAccount?: string;
  bankIfsc?: string;
  bankName?: string;
  bankBranch?: string;
  bankAccountType?: "savings" | "current";
  shiftId?: string;
  shift?: string;
  shiftStart?: string;
  shiftEnd?: string;
  branchId?: string;
  branchIds?: string[];
  branch?: string;
  companyName?: string;
  reportingManager?: string;
  managerId?: string;
  roleId?: string;
  roleName?: string;
  status?: string;
  faceRegistered?: boolean;
  photoDataUrl?: string;
  fixedSalary?: number;
  pfEligible?: boolean;
  esiEligible?: boolean;
  ptEligible?: boolean;
  tdsEligible?: boolean;
  eligibleDate?: string;
  probationDate?: string;
  leaveApplyEligible?: boolean;
  geofencingEnabled?: boolean;
  graceTime?: "always" | "10" | "15" | "20" | "25" | "30";
  afternoonGraceTime?: "always" | "10" | "15" | "20" | "25" | "30";
  allowHalfDayLogin?: boolean;
  halfDayLoginTime?: string;
  allowRestDayWorkAttendance?: boolean;
  attendanceProfile?: any;
  weeklyOff?: string;
  // Personal Details
  gender?: "male" | "female" | "other";
  dob?: string;
  bloodGroup?: string;
  maritalStatus?: "single" | "married" | "divorced" | "widowed";
  nationality?: string;
  fatherName?: string;
  motherName?: string;
  spouseName?: string;
  about?: string;
  category?: string;
  // Contact & Address Details
  address?: string;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  country?: string;
  pincode?: string;
  currentAddress?: string;
  permanentSameAsCurrent?: boolean;
  emergencyName?: string;
  emergencyRelation?: string;
  emergencyContact?: string;
  emergencyPhone2?: string;
  // Statutory & Compliance
  uan?: string;
  esic?: string;
  pfNumber?: string;
  ptNumber?: string;
  passportNumber?: string;
  drivingLicense?: string;
  complianceNotes?: string;
  policeVerification?: boolean;
  backgroundCheckStatus?: "pending" | "clear" | "flagged";
  medicalFitness?: boolean;
  ndaSigned?: boolean;
  // Arrays & Deep Profiles
  family?: FamilyMember[];
  education?: EducationEntry[];
  experience?: ExperienceEntry[];
  skills?: string[];
  languagesKnown?: string[];
  documentsUploaded?: EmployeeDocument[];
  acceptance?: {
    signed: boolean;
    signatureDataUrl?: string;
    signedAt?: string;
    ip?: string;
  };
  signedDocs?: Record<string, {
    docCode: string;
    docTitle: string;
    signedAt: string;
    signatureText: string;
    signatureDataUrl?: string;
    acknowledged: boolean;
  }>;
  aiVerification?: {
    ranAt?: string;
    issues?: string[];
    passed?: boolean;
  };
  finalApproval?: {
    approvedBy?: string;
    approvedAt?: string;
    status: "pending" | "approved" | "rejected";
    comment?: string;
  };
  biometricEnabled?: boolean;
  biometricMappings?: Array<{
    id?: string;
    deviceSn: string;
    biometricEmpCode: string;
    deviceName?: string;
    branchId?: string;
    notes?: string;
  }>;
  leaveBalances?: {
    CL?: number;
    SL?: number;
    EL?: number;
    [k: string]: number | undefined;
  };
  qualifyingWorkingDaysCounter?: number;
}

export interface EmployeeDocument {
  id: string;
  type: string;
  name: string;
  dataUrl?: string;
  files?: string[];
  uploadedAt: string;
  verified?: boolean;
}

export interface DocumentPermissionTypes {
  offerLetter: boolean;
  appointmentLetter: boolean;
  incrementLetter: boolean;
  promotionLetter: boolean;
  relievingLetter: boolean;
  experienceLetter: boolean;
  salaryCertificate: boolean;
  warningLetter: boolean;
  showCauseNotice: boolean;
}

export interface RolePermissions {
  leaveApproval: boolean;
  attendanceApproval: boolean;
  payrollDashboard: boolean;
  employeeManagement: boolean;
  expenseHandloanApproval: boolean;
  documentsApproval: boolean;
  documentTypes: DocumentPermissionTypes;
  invoiceApproval: boolean;
  resignationApproval: boolean;
  assetManagement: boolean;
  noticesAnnouncements: boolean;
  performanceReviews: boolean;
  auditLogView: boolean;
}

export interface PredefinedRole {
  id: string;
  tenantId?: string;
  name: string;
  description: string;
  permissions: RolePermissions;
  isSystemDefault?: boolean;
}

export interface ApprovalStep {
  id?: string;
  approver: string;
  approverEmployeeId?: string | null;
  approverEmployeeIds?: string[];
  roleType?: string;
  category?: string;
  order?: number;
  status: "pending" | "approved" | "rejected";
  comment?: string;
  actedAt?: string;
  actedBy?: string;
}

export interface DocRequest {
  id: string;
  tenantId?: string;
  letterKey: string;
  digitalDocId?: string;
  letterTitle: string;
  employeeId: string;
  employeeName?: string;
  templateBody?: string;
  format?: "pdf" | "docx";
  requestedBy: string;
  requestedAt: string;
  approvalMode?: "sequential" | "all_must_approve" | "any_one";
  canBeDownloaded?: boolean;
  steps: ApprovalStep[];
  currentStep: number;
  status: "pending" | "approved" | "rejected";
  note?: string;
  employeeAccepted?: boolean;
  employeeAcceptedAt?: string;
  employeeSignature?: string;
}

export function canRoleApproveDocInApp(
  role: PredefinedRole | null | undefined,
  letterKey: string
): boolean {
  if (!role || !role.permissions) return false;
  if (!role.permissions.documentsApproval) return false;

  const docTypes = role.permissions.documentTypes;
  if (!docTypes) return true;

  const key = (letterKey || "").toLowerCase().replace(/[^a-z]/g, "");
  if (key.includes("offer")) return !!docTypes.offerLetter;
  if (key.includes("appoint")) return !!docTypes.appointmentLetter;
  if (key.includes("increment")) return !!docTypes.incrementLetter;
  if (key.includes("promot")) return !!docTypes.promotionLetter;
  if (key.includes("reliev")) return !!docTypes.relievingLetter;
  if (key.includes("experien")) return !!docTypes.experienceLetter;
  if (key.includes("salary") || key.includes("certif")) return !!docTypes.salaryCertificate;
  if (key.includes("warn")) return !!docTypes.warningLetter;
  if (key.includes("show") || key.includes("cause")) return !!docTypes.showCauseNotice;

  return true;
}

/**
 * Checks whether a leave policy (CL, SL, EL or custom code/name) is currently enabled
 * for the company. Defaults to true when not explicitly disabled.
 */
export function isLeavePolicyEnabled(companyConfig: any, codeOrName: string): boolean {
  if (!companyConfig) return true;
  const raw = String(codeOrName || '').trim();
  if (!raw) return true;
  const upper = raw.toUpperCase();
  const lower = raw.toLowerCase();

  let canonical = upper;
  if (lower.includes('casual') || upper === 'CL') canonical = 'CL';
  else if (lower.includes('sick') || upper === 'SL') canonical = 'SL';
  else if (lower.includes('earned') || lower.includes('privilege') || upper === 'EL') canonical = 'EL';

  const matchedType = ((companyConfig?.leaveTypes || []) as any[]).find(
    (lt) =>
      String(lt.code || '').trim().toUpperCase() === canonical ||
      String(lt.id || '').trim().toLowerCase() === canonical.toLowerCase() ||
      (canonical === 'CL' && String(lt.name || '').toLowerCase().includes('casual')) ||
      (canonical === 'SL' && String(lt.name || '').toLowerCase().includes('sick')) ||
      (canonical === 'EL' && String(lt.name || '').toLowerCase().includes('earned')) ||
      String(lt.name || '').trim().toLowerCase() === lower
  );
  if (matchedType && matchedType.enabled === false) return false;

  if (canonical === 'EL') {
    return companyConfig.elEnabled !== false && companyConfig.elAccrualEnabled !== false;
  }

  const policy = companyConfig?.leavePolicies?.[canonical];
  if (policy && policy.enabled === false) return false;
  return true;
}

export interface ShiftAssignment {
  id: string;
  tenantId?: string;
  employeeId: string;
  employeeName?: string;
  empCode?: string;
  department?: string;
  date: string;
  shiftId: string;
  shiftName?: string;
  shiftStart?: string;
  shiftEnd?: string;
  graceTime?: "always" | "10" | "15" | "20" | "25" | "30";
  afternoonGraceTime?: "always" | "10" | "15" | "20" | "25" | "30";
  allowHalfDayLogin?: boolean;
  halfDayLoginTime?: string;
  note?: string;
}

export interface AttendanceRecord {
  id: string;
  tenantId: string;
  employeeId: string;
  employeeName: string;
  empCode?: string;
  department?: string;
  date: string;
  clockIn: string;
  checkIn?: string;
  clockOut?: string;
  checkOut?: string;
  status: 'present' | 'absent' | 'late' | 'halfday' | 'holiday';
  faceVerified: boolean;
  geofenceVerified: boolean;
  hoursWorked?: number;
  otHours?: number;
  otPay?: number;
  similarity?: number;
  photoDataUrl?: string;
  checkInPhoto?: string;
  checkOutPhoto?: string;
  lat?: number;
  lng?: number;
  regularizedReason?: string;
  [key: string]: any;
}

export interface LeaveApprovalStepAudit {
  level: number;
  roleName: string;
  roleId?: string;
  approverId?: string;
  approverName?: string;
  status: 'Pending' | 'Approved' | 'Rejected';
  comment?: string;
  actionAt?: string;
}

export interface LeaveRequest {
  id: string;
  tenantId: string;
  employeeId: string;
  employeeName: string;
  type: string;
  startDate: string;
  endDate: string;
  days: string;
  reason: string;
  status: 'Pending' | 'Approved' | 'Rejected';
  createdAt: string;
  actedBy?: string;
  actedById?: string;
  actedByRole?: string;
  approverComment?: string;
  actedAt?: string;
  currentLevel?: number;
  totalLevels?: number;
  approvedBy?: string;
  approvalType?: 'sequential' | 'any' | 'all';
  approvalSteps?: LeaveApprovalStepAudit[];
}

export interface GrievanceMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: string;
  message: string;
  attachments?: string[];
  createdAt: string;
}

export interface GrievanceTicket {
  id: string;
  tenantId?: string;
  ticketNumber: string;
  employeeId: string;
  employeeName: string;
  empCode?: string;
  department?: string;
  category: string;
  priority: 'Low' | 'Medium' | 'High' | 'Critical';
  assignedRole: string;
  assignedToId?: string;
  assignedToName?: string;
  subject: string;
  description: string;
  fromDate?: string;
  toDate?: string;
  incidentDate?: string;
  attachments?: string[];
  status: 'Open' | 'In Progress' | 'Resolved' | 'Rejected';
  resolutionNote?: string;
  resolvedAt?: string;
  resolvedBy?: string;
  thread: GrievanceMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface UnifiedRequestStepAudit {
  id: string;
  level: number;
  approverId?: string;
  approverName: string;
  roleName: string;
  department?: string;
  permission?: string;
  embedSignature?: boolean;
  status: 'Pending' | 'Approved' | 'Rejected';
  comment?: string;
  actionAt?: string;
}

export interface UnifiedRequestItem {
  id: string;
  tenantId?: string;
  employeeId?: string;
  employeeName?: string;
  empCode?: string;
  department?: string;
  category: 'loan' | 'comp_off' | 'grievance' | 'attendance' | 'documents' | string;
  workflowId?: string;
  workflowName?: string;
  type: string;
  title: string;
  amount?: number;
  amountOrDays?: string;
  tenor?: string;
  date: string;
  details: string;
  reason?: string;
  notes?: string;
  attachments?: string[];
  status: 'Pending' | 'Approved' | 'Rejected' | 'Under Review' | 'Resolved' | 'Disbursed';
  priority?: 'Low' | 'Medium' | 'High' | 'Critical';
  currentLevel?: number;
  totalLevels?: number;
  approvalType?: 'sequential' | 'all' | 'any';
  escalationDays?: number;
  approvalSteps?: UnifiedRequestStepAudit[];
  metadata?: any;
  requestId?: string;
  applicantName?: string;
  applicantEmpCode?: string;
  steps?: { title: string; subtitle?: string; status: 'completed' | 'in-progress' | 'pending' }[];
  createdAt?: string;
  updatedAt?: string;
}

export interface TaskItem {
  id: string;
  tenantId: string;
  employeeId: string;
  title: string;
  desc: string;
  priority: 'High' | 'Medium' | 'Low';
  dueDate: string;
  status: 'pending' | 'completed';
}

export interface ClockResult {
  success: boolean;
  reason?: string;
  similarity?: number;
}

export interface TodayShiftResult {
  resolved: ResolvedShift;
  upcomingRoster: ShiftAssignment[];
  fetchedAt: string;
  date: string;
}

export interface AppContextType {
  tenantId: string;
  isLoggedIn: boolean;
  loading: boolean;
  currentUser: Employee | null;
  employees: Employee[];
  attendance: AttendanceRecord[];
  leaves: LeaveRequest[];
  grievances: GrievanceTicket[];
  payrolls: any[];
  docLibrary: any[];
  notices: any[];
  tasks: TaskItem[];
  chatMessages: any[];
  isClockedIn: boolean;
  companyConfig: any;
  todayRecord: AttendanceRecord | undefined;
  roles: PredefinedRole[];
  docRequests: DocRequest[];
  userRole: PredefinedRole | null;
  canApproveDocuments: boolean;
  canApproveLeaves: boolean;
  holidays: any[];
  roster: ShiftAssignment[];
  requests: UnifiedRequestItem[];

  login: (empCodeOrEmail: string, pass: string) => Promise<boolean>;
  logout: () => void;
  refreshData: () => Promise<void>;
  fetchTodayShiftFromBackend: (dateStr?: string) => Promise<TodayShiftResult | null>;
  clockIn: (photoDataUrl?: string, verificationMethod?: string) => Promise<ClockResult>;
  clockOut: (photoDataUrl?: string, verificationMethod?: string) => Promise<ClockResult>;
  applyLeave: (request: Omit<LeaveRequest, 'id' | 'tenantId' | 'employeeId' | 'employeeName' | 'createdAt'>) => Promise<{ success: boolean; error?: string; code?: string }>;
  actOnLeave: (leaveId: string, action: 'approve' | 'approve_forward' | 'approve_close' | 'reject' | 'escalate', comment?: string) => Promise<boolean>;
  actOnAttendanceRequest: (requestId: string, action: 'approve' | 'approve_forward' | 'approve_close' | 'reject' | 'escalate', comment?: string) => Promise<boolean>;
  applyUnifiedRequest: (params: {
    category: string;
    workflowId?: string;
    type?: string;
    title?: string;
    amount?: number;
    amountOrDays?: string;
    tenor?: string;
    date?: string;
    details?: string;
    reason?: string;
    notes?: string;
    attachments?: string[];
    metadata?: any;
  }) => Promise<{ success: boolean; item?: UnifiedRequestItem; error?: string }>;
  actOnUnifiedRequest: (
    requestId: string,
    action: 'approve' | 'approve_forward' | 'approve_close' | 'reject' | 'escalate',
    comment?: string
  ) => Promise<boolean>;
  applyGrievance: (ticket: {
    category: string;
    priority: 'Low' | 'Medium' | 'High' | 'Critical';
    subject: string;
    description: string;
    fromDate?: string;
    toDate?: string;
    incidentDate?: string;
    assignedRole?: string;
    attachments?: string[];
  }) => Promise<boolean>;
  sendGrievanceMessage: (ticketId: string, message: string) => Promise<boolean>;
  updateGrievanceStatus: (ticketId: string, status: 'Open' | 'In Progress' | 'Resolved' | 'Rejected', note?: string) => Promise<boolean>;
  toggleTask: (taskId: string) => Promise<void>;
  sendMessage: (text: string) => void;
  actOnDocStep: (requestId: string, action: 'approve' | 'reject', comment?: string) => Promise<boolean>;
  forwardDocStep: (requestId: string, toRole: string, comment?: string) => Promise<boolean>;
  acceptDocument: (requestId: string, signatureDataUrl?: string) => Promise<boolean>;
  requestDocument: (params: {
    letterKey: string;
    letterTitle: string;
    note?: string;
    approvalChain?: string[];
    approvalMode?: 'sequential' | 'all_must_approve' | 'any_one';
    approvers?: any[];
  }) => Promise<boolean>;
  uploadEmployeeDocument: (doc: { type: string; name: string; dataUrl?: string; files?: string[] }) => Promise<boolean>;
  signCompanyDocument: (docCode: string, docTitle: string, signatureText: string, signatureDataUrl?: string) => Promise<boolean>;
  deleteEmployeeDocument: (docId: string) => Promise<boolean>;
  registerEmployeeFace: (photoDataUrl: string) => Promise<{ success: boolean; url?: string; error?: string }>;
  updateEmployeeProfile: (updates: Partial<Employee>) => Promise<boolean>;
}

const AppContext = createContext<AppContextType | null>(null);

const DEFAULT_COMPANY_EMPLOYEES: Employee[] = [
  {
    id: 'demo-emp-1',
    tenantId: 'demo-tenant-1',
    empCode: 'SWF001',
    code: 'SWF001',
    password: 'password123',
    name: 'Aarav Sharma',
    email: 'aarav@demo.swift',
    phone: '+91 98765 43210',
    department: 'Engineering',
    designation: 'Senior Engineer',
    doj: '2023-04-01',
    joiningDate: '2023-04-01',
    basic: 45000,
    fixedSalary: 55000,
    pan: 'ABCDE1234F',
    panNumber: 'ABCDE1234F',
    aadhaar: '1234 5678 9012',
    bankAcc: '50100123456789',
    bankAccount: 'HDFC Bank (A/C: 50100123456789)',
    bankIfsc: 'HDFC0001234',
    bankName: 'HDFC Bank Ltd',
    bankBranch: 'Anna Nagar, Chennai',
    bankAccountType: 'savings',
    shiftId: 'gen',
    shift: 'Regular Shift (09:00 AM - 06:00 PM)',
    shiftStart: '09:00',
    shiftEnd: '18:00',
    graceTime: '15',
    afternoonGraceTime: '15',
    allowHalfDayLogin: true,
    halfDayLoginTime: '12:00',
    branch: 'HQ Branch (Chennai)',
    reportingManager: 'Priya Iyer (HR Manager)',
    status: 'active',
    gender: 'male',
    dob: '1995-08-15',
    bloodGroup: 'O+',
    maritalStatus: 'married',
    nationality: 'Indian',
    fatherName: 'Ramesh Sharma',
    motherName: 'Sunita Sharma',
    spouseName: 'Meera Sharma',
    address: 'Flat 402, Green Heights, Anna Nagar, Chennai, Tamil Nadu - 600040',
    addressLine1: 'Flat 402, Green Heights',
    addressLine2: '2nd Main Road, Anna Nagar',
    city: 'Chennai',
    state: 'Tamil Nadu',
    country: 'India',
    pincode: '600040',
    currentAddress: 'Flat 402, Green Heights, Anna Nagar, Chennai - 600040',
    permanentSameAsCurrent: true,
    emergencyName: 'Meera Sharma',
    emergencyRelation: 'Spouse',
    emergencyContact: '+91 98765 99880',
    emergencyPhone2: '+91 98765 11220',
    uan: '100987654321',
    esic: '31000987650010001',
    pfNumber: 'TN/MAS/0012345/000/00012',
    ptNumber: 'PT-CHE-88765',
    passportNumber: 'Z8765432',
    drivingLicense: 'TN-01-20150009876',
    pfEligible: true,
    esiEligible: true,
    ptEligible: true,
    tdsEligible: true,
    faceRegistered: true,
    skills: ['React Native', 'TypeScript', 'Node.js', 'AWS', 'System Architecture', 'CI/CD'],
    languagesKnown: ['English', 'Tamil', 'Hindi'],
    education: [
      { level: 'B.Tech / B.E.', institute: 'Anna University, Chennai', year: '2017', grade: '8.8 CGPA', field: 'Computer Science & Engineering' },
      { level: 'Higher Secondary (12th)', institute: 'DAV Senior Secondary School', year: '2013', grade: '94%' },
    ],
    experience: [
      { company: 'Cognizant Technology Solutions', role: 'Software Engineer', from: '2017-06', to: '2020-03' },
      { company: 'Freshworks Inc', role: 'Full Stack Engineer', from: '2020-04', to: '2023-03' },
    ],
    family: [
      { name: 'Meera Sharma', relation: 'Spouse', dob: '1996-05-20', contact: '+91 98765 99880', dependent: true },
      { name: 'Ramesh Sharma', relation: 'Father', dob: '1962-11-10', dependent: false },
    ],
    documentsUploaded: [
      { id: 'doc-1', type: 'aadhaar', name: 'Aadhaar_Card_Verified.pdf', uploadedAt: '2023-04-01', verified: true },
      { id: 'doc-2', type: 'pan', name: 'PAN_Card_Signed.pdf', uploadedAt: '2023-04-01', verified: true },
      { id: 'doc-3', type: 'degree', name: 'BTech_Degree_Certificate.pdf', uploadedAt: '2023-04-01', verified: true },
      { id: 'doc-4', type: 'nda', name: 'Signed_NDA_and_Code_of_Conduct.pdf', uploadedAt: '2023-04-01', verified: true },
    ],
    ndaSigned: true,
    policeVerification: true,
    backgroundCheckStatus: 'clear',
    medicalFitness: true,
  },
];

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [tenantId, setTenantId] = useState('demo-tenant-1');
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [loading, setLoading] = useState(true);
  const [currentUser, setCurrentUser] = useState<Employee | null>(null);

  const [employees, setEmployees] = useState<Employee[]>(DEFAULT_COMPANY_EMPLOYEES);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [grievances, setGrievances] = useState<GrievanceTicket[]>([]);
  const [payrolls, setPayrolls] = useState<any[]>([]);
  const [docLibrary, setDocLibrary] = useState<any[]>([]);
  const [notices, setNotices] = useState<any[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [roles, setRoles] = useState<PredefinedRole[]>([]);
  const [docRequests, setDocRequests] = useState<DocRequest[]>([]);
  const [holidays, setHolidays] = useState<any[]>([]);
  const [roster, setRoster] = useState<ShiftAssignment[]>([]);
  const [requests, setRequests] = useState<UnifiedRequestItem[]>([]);
  const [chatMessages, setChatMessages] = useState<any[]>([
    { id: 1, sender: 'bot', text: 'Hello! I am SWIFT AI Assistant 🤖. How can I help you with your HR, leave, or payroll questions today?', time: '10:00 AM' },
  ]);

  const [companyConfig, setCompanyConfig] = useState<any>(null);

  const logout = async () => {
    try {
      await Promise.all([
        AsyncStorage.removeItem(AUTH_USER_KEY),
        AsyncStorage.removeItem(AUTH_TENANT_KEY),
      ]);
    } catch (storageErr) {
      console.warn('[Storage] Failed to clear login session:', storageErr);
    }
    setIsLoggedIn(false);
    setCurrentUser(null);
    setTenantId('demo-tenant-1');
  };

  // Restore persisted user session on app launch
  useEffect(() => {
    const restoreSession = async () => {
      try {
        const [savedUserJson, savedTenant, savedConfigJson] = await Promise.all([
          AsyncStorage.getItem(AUTH_USER_KEY),
          AsyncStorage.getItem(AUTH_TENANT_KEY),
          AsyncStorage.getItem(AUTH_CONFIG_KEY),
        ]);

        if (savedConfigJson) {
          try {
            const parsedConfig = JSON.parse(savedConfigJson);
            setCompanyConfig(parsedConfig);
          } catch (e) {}
        }

        if (savedUserJson) {
          const parsedUser: Employee = JSON.parse(savedUserJson);
          const rawStatus = String(parsedUser.status || 'active').toLowerCase().trim();
          if (rawStatus !== 'active') {
            console.warn('[Session] Local employee status is', rawStatus, '- clearing session');
            await logout();
            return;
          }
          setCurrentUser(parsedUser);
          const tId = savedTenant || parsedUser.tenantId || 'demo-tenant-1';
          setTenantId(tId);
          setIsLoggedIn(true);

          if (parsedUser.companyName) {
            setCompanyConfig((prev: any) => ({
              ...(prev || {}),
              companyName: parsedUser.companyName,
            }));
          }

          // Remote status check on launch
          checkEmployeeStatus(parsedUser.id, parsedUser.empCode).then((res) => {
            if (res && res.exists && !res.active) {
              console.warn('[Session] Remote employee status is', res.status, '- auto logging out');
              logout();
              Alert.alert(
                'Session Terminated',
                `Your account has been marked as ${res.displayStatus || res.status}. You have been logged out. Please contact HR.`
              );
            }
          }).catch(() => {});
        }
      } catch (err) {
        console.warn('[Session] Failed to restore auth session:', err);
      } finally {
        setLoading(false);
      }
    };

    restoreSession();
  }, []);

  const refreshData = async () => {
    setLoading(true);
    const effectiveTenantId = currentUser?.tenantId || tenantId || 'demo-tenant-1';
    const data = await fetchInitialState(effectiveTenantId);
    let combinedEmployees: Employee[] = [];

    if (data && data.employees && Array.isArray(data.employees) && data.employees.length > 0) {
      combinedEmployees = [...data.employees];
      setEmployees(combinedEmployees);
    } else {
      setEmployees(DEFAULT_COMPANY_EMPLOYEES);
      combinedEmployees = DEFAULT_COMPANY_EMPLOYEES;
    }

    const companyName = data?.companyName || data?.config?.companyName || data?.company?.companyName || currentUser?.companyName;
    const mergedConfig = {
      ...(companyConfig || {}),
      ...(data || {}),
      ...(data?.config || {}),
      ...(data?.company || {}),
      ...(data?.settings || {}),
      ...(data?.branding || {}),
      companyName: companyName || companyConfig?.companyName || 'SWIFT HRMS',
    };
    setCompanyConfig(mergedConfig);
    AsyncStorage.setItem(AUTH_CONFIG_KEY, JSON.stringify(mergedConfig)).catch(() => {});

    // Synchronize currentUser with the latest record from backend
    setCurrentUser((prev) => {
      if (!prev) return null;
      const freshUser = combinedEmployees.find(
        (e: Employee) => e.id === prev.id || (e.empCode && e.empCode === prev.empCode)
      );
      if (freshUser) {
        const rawStatus = String(freshUser.status || 'active').toLowerCase().trim();
        if (rawStatus !== 'active') {
          console.warn('[Session] Employee status is now', rawStatus, '- logging out');
          logout();
          const displayStatus = rawStatus === 'relieved' || rawStatus === 'releived' ? 'Releived' : (freshUser.status || 'Inactive');
          Alert.alert(
            'Session Terminated',
            `Your account has been marked as ${displayStatus}. You have been logged out. Please contact HR.`
          );
          return null;
        }
        const updated = {
          ...prev,
          ...freshUser,
          companyName: companyName || freshUser.companyName || prev.companyName,
        };
        AsyncStorage.setItem(AUTH_USER_KEY, JSON.stringify(updated)).catch(() => {});
        return updated;
      }
      if (companyName && companyName !== prev.companyName) {
        const updated = { ...prev, companyName };
        AsyncStorage.setItem(AUTH_USER_KEY, JSON.stringify(updated)).catch(() => {});
        return updated;
      }
      return prev;
    });

    if (data?.attendance) setAttendance(data.attendance);
    if (data?.leaves) setLeaves(data.leaves);
    if (data?.grievances) setGrievances(data.grievances);
    if (data?.payrolls) setPayrolls(data.payrolls);
    if (data?.docLibrary) setDocLibrary(data.docLibrary);
    if (data?.notices) setNotices(data.notices);
    if (data?.roles) setRoles(data.roles);
    if (data?.docRequests) setDocRequests(data.docRequests);
    if (data?.holidays) setHolidays(data.holidays);
    if (data?.roster) setRoster(data.roster);
    if (data?.requests) setRequests(data.requests);
    lastSyncDateRef.current = getLocalDateStr();
    setLoading(false);
  };

  const fetchTodayShiftFromBackend = async (dateStr?: string): Promise<TodayShiftResult | null> => {
    if (!currentUser) return null;
    const effectiveTenantId = currentUser?.tenantId || tenantId || 'demo-tenant-1';
    const targetDate = dateStr || getLocalDateStr();

    const res = await fetchEmployeeDailyShift({
      tenantId: effectiveTenantId,
      employeeId: currentUser?.id,
      empCode: currentUser?.empCode,
      employeeName: currentUser?.name,
      date: targetDate,
    });
    if (!res) return null;

    if (res.fromEndpoint) {
      const freshItems: ShiftAssignment[] = [
        ...(res.rosterEntry ? [res.rosterEntry] : []),
        ...(Array.isArray(res.upcomingRoster) ? res.upcomingRoster : []),
      ];
      if (freshItems.length > 0) {
        setRoster((prev) => {
          const filtered = (prev || []).filter(
            (oldItem) =>
              !freshItems.some(
                (fi) =>
                  fi.id === oldItem.id ||
                  (fi.date === oldItem.date &&
                    (fi.employeeId === oldItem.employeeId ||
                      (fi.empCode && fi.empCode === oldItem.empCode)))
              )
          );
          return [...freshItems, ...filtered];
        });
      }

      const resolved: ResolvedShift = {
        id: res.shiftId || 'gen',
        name: res.shiftName || 'General',
        start: res.shiftStart || '',
        end: res.shiftEnd || '',
        graceTime: res.graceTime || '15',
        afternoonGraceTime: res.afternoonGraceTime || '15',
        allowHalfDayLogin: res.allowHalfDayLogin !== false,
        halfDayLoginTime: res.halfDayLoginTime || '12:00',
        isFlexibleGrace: Boolean(res.isFlexibleGrace),
        isFromRoster: Boolean(res.isFromRoster),
        isOff: Boolean(res.isWeeklyOff),
        date: res.date || targetDate,
        displayText: res.displayText || 'General Shift (09:00 - 18:00)',
        graceDisplayText: res.graceDisplayText || '15 mins (Morning) • 15 mins (Afternoon)',
      };

      lastSyncDateRef.current = targetDate;
      return {
        resolved,
        upcomingRoster: Array.isArray(res.upcomingRoster) ? res.upcomingRoster : [],
        fetchedAt: res.fetchedAt || new Date().toISOString(),
        date: res.date || targetDate,
      };
    }

    if (res.initialState) {
      const freshRoster: ShiftAssignment[] = Array.isArray(res.initialState.roster)
        ? res.initialState.roster
        : roster;
      if (res.initialState.roster) setRoster(freshRoster);

      const mergedCfg = {
        ...(companyConfig || {}),
        ...(res.initialState || {}),
        ...(res.initialState?.config || {}),
        ...(res.initialState?.company || {}),
      };
      if (res.initialState.config || res.initialState.shifts) {
        setCompanyConfig(mergedCfg);
      }

      const resolved = resolveEmployeeShift(currentUser, mergedCfg, freshRoster, targetDate);
      const upcomingDates: string[] = [];
      const baseMs = new Date(`${targetDate}T12:00:00`).getTime();
      for (let i = 0; i < 7; i++) {
        upcomingDates.push(getLocalDateStr(new Date(baseMs + i * 86400000)));
      }
      const upcomingRoster = upcomingDates
        .map((d) =>
          freshRoster.find(
            (r) =>
              r.date === d &&
              (r.employeeId === currentUser?.id ||
                (currentUser?.empCode && (r.empCode === currentUser.empCode || r.employeeId === currentUser.empCode)) ||
                (currentUser?.name && r.employeeName?.trim().toLowerCase() === currentUser.name.trim().toLowerCase()))
          )
        )
        .filter(Boolean) as ShiftAssignment[];

      lastSyncDateRef.current = targetDate;
      return {
        resolved,
        upcomingRoster,
        fetchedAt: new Date().toISOString(),
        date: targetDate,
      };
    }

    return null;
  };

  useEffect(() => {
    refreshData();
  }, [tenantId]);

  // Check employee active status & refresh daily shift when returning to foreground or crossing midnight
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const lastSyncDateRef = useRef<string>(getLocalDateStr());
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextAppState: AppStateStatus) => {
      if (appStateRef.current.match(/inactive|background/) && nextAppState === 'active') {
        const currentToday = getLocalDateStr();
        if (lastSyncDateRef.current !== currentToday) {
          refreshData().catch(() => {});
        }
        if (currentUser) {
          checkEmployeeStatus(currentUser.id, currentUser.empCode).then((res) => {
            if (res && res.exists && !res.active) {
              console.warn('[AppState] Employee status is', res.status, '- auto logging out');
              logout();
              Alert.alert(
                'Session Terminated',
                `Your account has been marked as ${res.displayStatus || res.status}. You have been logged out. Please contact HR.`
              );
            }
          }).catch(() => {});
        }
      }
      appStateRef.current = nextAppState;
    });

    return () => {
      subscription.remove();
    };
  }, [currentUser]);

  const login = async (empCodeOrEmail: string, pass: string): Promise<boolean> => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/employee/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'ngrok-skip-browser-warning': 'true',
        },
        body: JSON.stringify({ empCode: empCodeOrEmail, password: pass }),
      });

      const data = await res.json().catch(() => null);

      if (!res.ok) {
        if (data && data.error) {
          throw new Error(data.error);
        }
        return false;
      }

      if (data && data.success && data.employee) {
        const found = data.employee;
        const empStatus = String(found.status || 'active').toLowerCase().trim();
        if (empStatus !== 'active') {
          const displayStatus = empStatus === 'relieved' || empStatus === 'releived' ? 'Releived' : (found.status || 'Inactive');
          throw new Error(`Your account is ${displayStatus}. You are not permitted to log in. Please contact HR.`);
        }
        const employeeTenantId = data.tenantId || 'demo-tenant-1';
        
        setTenantId(employeeTenantId);

        const realCompanyName = data.companyName || data.config?.companyName || found.companyName || 'SWIFT HRMS';

        const authenticatedEmployee: Employee = {
          ...found,
          id: found.id,
          tenantId: employeeTenantId,
          companyName: realCompanyName,
          empCode: found.empCode || found.code || found.id || 'EMP',
          name: found.name || 'Employee',
          email: found.email || '',
          department: found.department || 'General',
          designation: found.designation || 'Team Member',
          branch: found.branch || found.address || found.city,
          shift: found.shift,
          joiningDate: found.joiningDate || found.doj,
          bankAccount: found.bankAccount || (found.bankAcc ? `Bank A/C: ${found.bankAcc}` : (found.bankName ? `${found.bankName}` : undefined)),
          panNumber: found.panNumber || found.pan,
          basic: found.basic || 0,
          leaveBalances: found.leaveBalances,
          qualifyingWorkingDaysCounter: found.qualifyingWorkingDaysCounter,
        };

        setCurrentUser(authenticatedEmployee);
        setCompanyConfig((prev: any) => ({ ...prev, companyName: realCompanyName }));
        setIsLoggedIn(true);

        // Persist session to AsyncStorage
        try {
          await Promise.all([
            AsyncStorage.setItem(AUTH_USER_KEY, JSON.stringify(authenticatedEmployee)),
            AsyncStorage.setItem(AUTH_TENANT_KEY, employeeTenantId),
          ]);
        } catch (storageErr) {
          console.warn('[Storage] Failed to persist login session:', storageErr);
        }

        setTasks([
          { id: `task-${found.id}-1`, tenantId: employeeTenantId, employeeId: found.id, title: 'Submit Q3 Self-Assessment', desc: 'Complete your performance self-review for HR sync.', priority: 'High', dueDate: 'Tomorrow', status: 'pending' },
          { id: `task-${found.id}-2`, tenantId: employeeTenantId, employeeId: found.id, title: 'Upload Updated ID Proof', desc: 'Verification required for annual compliance audit.', priority: 'Medium', dueDate: 'Aug 05, 2026', status: 'pending' },
        ]);

        return true;
      }
    } catch (err: any) {
      console.warn('[API] Login error:', err?.message || err);
      throw err;
    }
    return false;
  };

  // Helper to parse time strings (12h AM/PM or 24h) to minutes from midnight
  const parseTimeStrToMinutes = (s?: string): number => {
    if (!s) return -1;
    let cleaned = s.trim().replace(/[\u202F\u00A0]/g, ' ').toLowerCase();
    if (cleaned.includes('t')) {
      const part = cleaned.split('t')[1];
      if (part) cleaned = part.split('.')[0].replace('z', '').trim();
    }
    const match = cleaned.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?$/i);
    if (!match) return -1;
    let h = parseInt(match[1], 10);
    const m = parseInt(match[2], 10);
    const meridiem = match[3]?.toLowerCase();
    if (meridiem === 'pm' && h < 12) h += 12;
    if (meridiem === 'am' && h === 12) h = 0;
    return h * 60 + m;
  };

  // Helper to compute hours worked safely (no 24h wrap on same-minute or minor clock drift)
  const calculateHoursWorked = (inTimeStr?: string, outTimeStr?: string, isOvernightShift = false): number => {
    if (!inTimeStr || !outTimeStr) return 0;
    try {
      const inMins = parseTimeStrToMinutes(inTimeStr);
      const outMins = parseTimeStrToMinutes(outTimeStr);
      if (inMins < 0 || outMins < 0) return 0;
      let diffMins = outMins - inMins;
      if (diffMins < 0) {
        if (isOvernightShift || diffMins < -60) {
          diffMins += 24 * 60;
        } else {
          return 0;
        }
      }
      if (diffMins <= 0) return 0;
      return Math.round((diffMins / 60) * 10) / 10;
    } catch {
      return 0;
    }
  };

  // Helper to format consistent 12-hour punch time (HH:MM AM/PM) independent of device locale
  const formatPunchTime = (date: Date = new Date()): string => {
    let h = date.getHours();
    const m = String(date.getMinutes()).padStart(2, '0');
    const mer = h >= 12 ? 'PM' : 'AM';
    if (h > 12) h -= 12;
    if (h === 0) h = 12;
    return `${String(h).padStart(2, '0')}:${m} ${mer}`;
  };

  // Real AWS Rekognition Facial Check-In
  const clockIn = async (photoDataUrl?: string, verificationMethod?: string): Promise<ClockResult> => {
    const empId = currentUser?.id || currentUser?.empCode || 'demo-emp-1';
    const effectiveTenantId = tenantId || currentUser?.tenantId || 'demo-tenant-1';
    let faceResult: any = { success: true, similarity: 99.4 };

    const d = new Date();
    const localToday = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const todayStr = d.toISOString().slice(0, 10);

    const todayRoster = (roster || []).find(
      (r) => (r.employeeId === empId || r.empCode === currentUser?.empCode) && (r.date === localToday || r.date === todayStr)
    );

    const dayOfWeek = d.getDay(); // 0=Sun..6=Sat
    const shiftList = companyConfig?.shifts || [];
    const empShift = shiftList.find((s: any) => s.id === currentUser?.shiftId) || shiftList.find((s: any) => s.id === 'gen') || shiftList[0];
    const isShiftDayWorking = isShiftWorkingDay(empShift, dayOfWeek);

    // 1. Check if today is a designated Weekly Off or Holiday
    let isRosterWeeklyOff =
      todayRoster?.shiftId === 'off' ||
      todayRoster?.shiftName === 'Weekly Off' ||
      todayRoster?.shiftName?.toLowerCase().includes('off');

    if (dayOfWeek === 6 && isShiftDayWorking && (todayRoster?.shiftName === 'Weekly Off' || !todayRoster?.shiftName)) {
      isRosterWeeklyOff = false;
    }

    // 2. Check calendar holiday
    const matchedHoliday = (holidays || []).find(
      (h) => (h.date === localToday || h.date === todayStr) && h.status !== 'inactive'
    );
    const isHoliday = Boolean(matchedHoliday);

    // 3. Check regular weekly off from Shift 7-day working schedule or explicit roster
    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const currentDayName = dayNames[dayOfWeek];

    const isShiftWeeklyOff = !todayRoster && !isShiftDayWorking;
    const isWeeklyOff = isRosterWeeklyOff || isShiftWeeklyOff;
    const isRestDay = isWeeklyOff || isHoliday;

    // 4. Verify employee authorization for Rest Day Work Attendance
    const isRestDayAttendanceAllowed = Boolean(
      currentUser?.allowRestDayWorkAttendance ||
      currentUser?.attendanceProfile?.allowRestDayWorkAttendance
    );

    if (isRestDay && !isRestDayAttendanceAllowed) {
      return {
        success: false,
        reason: isHoliday
          ? `Attendance Restricted: Today is a company Holiday (${matchedHoliday?.name || 'Public Holiday'}). Rest-day attendance is not enabled for your account by your administrator.`
          : `Attendance Restricted: Today is a scheduled Weekly Off (${currentDayName}). Rest-day attendance is not enabled for your account by your administrator.`,
      };
    }

    if (photoDataUrl) {
      faceResult = await verifyFace(effectiveTenantId, empId, photoDataUrl);
      if (faceResult?.success === false) {
        return {
          success: false,
          reason: faceResult.reason || `Facial recognition failed: Captured face does not match registered biometric profile for ${currentUser?.name || empId}.`,
        };
      }
    }

    const timeStr = formatPunchTime(d);
    const photoToSave = (faceResult?.url && faceResult.url.startsWith('http')) ? faceResult.url : photoDataUrl;

    // Evaluate punctuality & late status based on resolved shift
    const resolvedShift = resolveEmployeeShift(currentUser, companyConfig, roster);
    const shiftStartStr = resolvedShift.start;
    const graceSetting = resolvedShift.graceTime;
    const halfDayLoginTimeStr = resolvedShift.halfDayLoginTime;
    const shiftEndStr = resolvedShift.end;

    const parsedStart = parseTimeStrToMinutes(shiftStartStr);
    const shiftStartMins = parsedStart >= 0 ? parsedStart : 540;
    const morningGraceMins = resolvedShift.isFlexibleGrace ? 9999 : (parseInt(graceSetting, 10) || 15);
    const morningCutoffMins = shiftStartMins + morningGraceMins;

    const parsedHalfDay = parseTimeStrToMinutes(halfDayLoginTimeStr);
    const halfDayMins = parsedHalfDay >= 0 ? parsedHalfDay : 720;

    const parsedEnd = parseTimeStrToMinutes(shiftEndStr);
    const shiftEndMins = parsedEnd >= 0 ? parsedEnd : 1080;

    const currentMins = d.getHours() * 60 + d.getMinutes();

    let computedStatus: 'present' | 'absent' | 'late' | 'halfday' | 'holiday' = 'present';
    let punctualityTag: 'on-time' | 'within-grace' | 'late' | 'half-day' | 'invalid_punch' = 'on-time';
    let lateByMinutes: number | undefined = undefined;

    if (resolvedShift.isFlexibleGrace) {
      computedStatus = 'present';
      punctualityTag = 'within-grace';
      lateByMinutes = 0;
    } else if (shiftEndMins > shiftStartMins && currentMins >= shiftEndMins) {
      // Punched in after daytime shift period has ended (e.g., 9:26 PM for 09:00 - 18:00 shift)
      computedStatus = 'absent';
      punctualityTag = 'invalid_punch';
      lateByMinutes = currentMins - shiftStartMins;
    } else if (currentMins < halfDayMins) {
      if (currentMins <= morningCutoffMins) {
        computedStatus = 'present';
        punctualityTag = currentMins <= shiftStartMins ? 'on-time' : 'within-grace';
      } else {
        computedStatus = 'late';
        punctualityTag = 'late';
        lateByMinutes = currentMins - shiftStartMins;
      }
    } else {
      computedStatus = 'halfday';
      punctualityTag = 'half-day';
      lateByMinutes = Math.max(0, currentMins - halfDayMins);
    }

    const existing = attendance.find(
      (a) =>
        (a.employeeId === empId || (currentUser?.empCode && a.empCode === currentUser.empCode) || (currentUser?.name && a.employeeName === currentUser.name)) &&
        (a.date === localToday || a.date === utcToday)
    );

    const priorPunches: string[] = [];
    if (existing) {
      if (Array.isArray((existing as any).punches)) {
        (existing as any).punches.forEach((p: any) => {
          const t = typeof p === 'string' ? p : p?.time;
          if (t && !priorPunches.includes(t)) priorPunches.push(t);
        });
      }
      const pIn = existing.checkIn || existing.clockIn;
      const pOut = existing.checkOut || existing.clockOut;
      if (pIn && !priorPunches.includes(pIn)) priorPunches.push(pIn);
      if (pOut && !priorPunches.includes(pOut)) priorPunches.push(pOut);
    }
    const mergedPunches = [...priorPunches];
    if (!mergedPunches.includes(timeStr)) mergedPunches.push(timeStr);
    const useFirstLast = Boolean((companyConfig as any)?.firstInLastOutEnabled) && mergedPunches.length >= 2;
    const effectiveClockIn = existing && (useFirstLast || priorPunches.length > 0) ? (mergedPunches[0] || timeStr) : timeStr;
    const effectiveClockOut = existing && (useFirstLast || mergedPunches.length >= 2) ? mergedPunches[mergedPunches.length - 1] : undefined;
    const matchedShift = ((companyConfig as any)?.shifts || []).find((s: any) => s.id === resolvedShift.id || s.id === currentUser?.shiftId) || (companyConfig as any)?.shifts?.[0];
    const stdWorkingHrs = Number(matchedShift?.workingHours ?? (companyConfig as any)?.workingHoursPerDay ?? 8) || 8;
    const isOvernightShift = shiftEndMins < shiftStartMins;
    const effectiveHours = effectiveClockIn && effectiveClockOut ? calculateHoursWorked(effectiveClockIn, effectiveClockOut, isOvernightShift) : 0;

    const newRecord: AttendanceRecord & { punches?: string[]; otHours?: number } = {
      ...(existing || {}),
      id: existing?.id || `att-${empId}-${localToday}`,
      tenantId: existing?.tenantId || effectiveTenantId,
      employeeId: empId,
      employeeName: currentUser?.name || existing?.employeeName || 'Employee',
      empCode: currentUser?.empCode || existing?.empCode || empId,
      department: currentUser?.department || existing?.department || 'General',
      date: existing?.date || localToday,
      clockIn: effectiveClockIn,
      checkIn: effectiveClockIn,
      ...(effectiveClockOut ? { clockOut: effectiveClockOut, checkOut: effectiveClockOut } : {}),
      punches: mergedPunches,
      hoursWorked: effectiveHours,
      otHours: effectiveClockOut && effectiveHours > stdWorkingHrs ? Math.round((effectiveHours - stdWorkingHrs) * 10) / 10 : 0,
      status: existing ? existing.status : computedStatus,
      punctuality: existing ? (existing.punctuality || punctualityTag) : punctualityTag,
      lateBy: existing ? existing.lateBy : lateByMinutes,
      faceVerified: true,
      geofenceVerified: verificationMethod !== 'VERIFIED_VIA_WIFI',
      wifiVerified: verificationMethod === 'VERIFIED_VIA_WIFI',
      verificationMethod: verificationMethod || 'GEOFENCE',
      photoDataUrl: existing?.photoDataUrl || photoToSave || undefined,
      checkInPhoto: existing?.checkInPhoto || photoToSave || undefined,
      similarity: faceResult?.similarity || 99.4,
      isRestDayWork: existing?.isRestDayWork ?? isRestDay,
      restDayWorkStatus: existing?.restDayWorkStatus ?? (isRestDay ? 'pending' : undefined),
    };

    setAttendance((prev) => {
      const filtered = prev.filter(
        (a) =>
          !(
            (a.employeeId === empId || (currentUser?.empCode && a.empCode === currentUser.empCode) || a.employeeName === currentUser?.name) &&
            (a.date === localToday)
          )
      );
      return [newRecord, ...filtered];
    });

    const mutateRes = await mutateTable('attendance', newRecord);
    if (!mutateRes?.success && mutateRes?.error) {
      console.warn('[ClockIn] Mutate failed:', mutateRes.error);
    }
    return { success: true, similarity: faceResult?.similarity || 99.4 };
  };

  // Real AWS Rekognition Facial Check-Out
  const clockOut = async (photoDataUrl?: string, verificationMethod?: string): Promise<ClockResult> => {
    const empId = currentUser?.id || currentUser?.empCode || 'demo-emp-1';
    const effectiveTenantId = tenantId || currentUser?.tenantId || 'demo-tenant-1';
    let faceResult: any = { success: true, similarity: 99.4 };

    if (photoDataUrl) {
      faceResult = await verifyFace(effectiveTenantId, empId, photoDataUrl);
      if (faceResult?.success === false) {
        return {
          success: false,
          reason: faceResult.reason || `Facial recognition failed: Captured face does not match registered biometric profile for ${currentUser?.name || empId}.`,
        };
      }
    }

    const d = new Date();
    const localToday = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const utcToday = d.toISOString().split('T')[0];
    const timeStr = formatPunchTime(d);
    const photoToSave = (faceResult?.url && faceResult.url.startsWith('http')) ? faceResult.url : photoDataUrl;

    // Look for existing attendance record for today
    const existingIndex = attendance.findIndex(
      (a) =>
        (a.employeeId === empId || (currentUser?.empCode && a.empCode === currentUser.empCode) || (currentUser?.name && a.employeeName === currentUser.name)) &&
        (a.date === localToday || a.date === utcToday)
    );

    let updated: AttendanceRecord & { punches?: string[] };
    if (existingIndex !== -1) {
      const existing = attendance[existingIndex];
      const priorPunches: string[] = [];
      if (Array.isArray((existing as any).punches)) {
        (existing as any).punches.forEach((p: any) => {
          const t = typeof p === 'string' ? p : p?.time;
          if (t && !priorPunches.includes(t)) priorPunches.push(t);
        });
      }
      const prevIn = existing.checkIn || existing.clockIn;
      const prevOut = existing.checkOut || existing.clockOut;
      if (prevIn && !priorPunches.includes(prevIn)) priorPunches.push(prevIn);
      if (prevOut && !priorPunches.includes(prevOut)) priorPunches.push(prevOut);
      const mergedPunches = priorPunches.includes(timeStr) ? priorPunches : [...priorPunches, timeStr];
      const checkInTime = mergedPunches[0] || prevIn || timeStr;
      const outTime = mergedPunches[mergedPunches.length - 1] || timeStr;

      const resolvedShift = resolveEmployeeShift(currentUser, companyConfig, roster);
      const matchedOutShift = ((companyConfig as any)?.shifts || []).find((s: any) => s.id === resolvedShift.id || s.id === currentUser?.shiftId) || (companyConfig as any)?.shifts?.[0];
      const stdOutHours = Number(matchedOutShift?.workingHours ?? (companyConfig as any)?.workingHoursPerDay ?? 8) || 8;
      const shiftStartOutMins = parseTimeStrToMinutes(resolvedShift.start);
      const shiftEndStr = resolvedShift.end || '18:00';
      const [endH, endM] = shiftEndStr.split(':').map((x: string) => parseInt(x, 10) || 0);
      const shiftEndMins = endH * 60 + endM;
      const isOvernightOutShift = shiftStartOutMins >= 0 && shiftEndMins < shiftStartOutMins;
      const hours = calculateHoursWorked(checkInTime, outTime, isOvernightOutShift);
      const currentMins = d.getHours() * 60 + d.getMinutes();
      const isEarlyOut = !resolvedShift.isFlexibleGrace && shiftEndMins > 0 && currentMins < shiftEndMins;
      const earlyOutByMins = isEarlyOut ? shiftEndMins - currentMins : undefined;

      let newStatus = existing.status;
      if (existing.status === 'absent' || hours < 1.0) {
        newStatus = 'absent';
      } else if (isEarlyOut) {
        newStatus = existing.status === 'late' ? 'absent' : 'halfday';
      }

      updated = {
        ...existing,
        tenantId: existing.tenantId || effectiveTenantId,
        id: existing.id || `att-${empId}-${localToday}`,
        employeeId: empId,
        employeeName: currentUser?.name || existing.employeeName || 'Employee',
        empCode: currentUser?.empCode || existing.empCode || empId,
        date: existing.date || localToday,
        clockOut: outTime,
        checkOut: outTime,
        checkIn: checkInTime,
        clockIn: checkInTime,
        punches: mergedPunches,
        hoursWorked: hours,
        otHours: hours > stdOutHours ? Math.round((hours - stdOutHours) * 10) / 10 : 0,
        status: newStatus,
        isEarlyOut,
        earlyOutBy: earlyOutByMins,
        checkOutPhoto: photoToSave || existing.checkOutPhoto || undefined,
        photoDataUrl: existing.photoDataUrl || photoToSave || undefined,
        wifiVerified: verificationMethod === 'VERIFIED_VIA_WIFI' || existing.wifiVerified || false,
        verificationMethod: verificationMethod || existing.verificationMethod || 'GEOFENCE',
      };

      const newAttList = [...attendance];
      newAttList[existingIndex] = updated;
      setAttendance(newAttList);
    } else {
      // In case no check-in record was present in memory, create a complete clock-out record
      updated = {
        id: `att-${empId}-${localToday}`,
        tenantId: effectiveTenantId,
        employeeId: empId,
        employeeName: currentUser?.name || 'Employee',
        empCode: currentUser?.empCode || empId,
        department: currentUser?.department || 'General',
        date: localToday,
        clockIn: timeStr,
        checkIn: timeStr,
        clockOut: timeStr,
        checkOut: timeStr,
        hoursWorked: 8.0,
        status: 'present',
        faceVerified: true,
        geofenceVerified: verificationMethod !== 'VERIFIED_VIA_WIFI',
        wifiVerified: verificationMethod === 'VERIFIED_VIA_WIFI',
        verificationMethod: verificationMethod || 'GEOFENCE',
        checkOutPhoto: photoToSave || undefined,
        photoDataUrl: photoToSave || undefined,
        similarity: faceResult?.similarity || 99.4,
      };
      setAttendance((prev) => [updated, ...prev]);
    }

    const mutateRes = await mutateTable('attendance', updated);
    if (!mutateRes?.success && mutateRes?.error) {
      console.warn('[ClockOut] Mutate failed:', mutateRes.error);
    }
    return { success: true, similarity: faceResult?.similarity || 99.4 };
  };

  const registerEmployeeFace = async (photoDataUrl: string): Promise<{ success: boolean; url?: string; error?: string }> => {
    const empId = currentUser?.id || currentUser?.empCode || 'demo-emp-1';
    const effectiveTenantId = tenantId || currentUser?.tenantId || 'demo-tenant-1';

    try {
      const res = await registerFace(effectiveTenantId, empId, photoDataUrl);
      if (res && res.success) {
        const finalUrl = res.url || photoDataUrl;

        // Update currentUser state
        const updatedUser: Employee = {
          ...(currentUser as Employee),
          photoDataUrl: finalUrl,
          faceRegistered: true,
        };
        setCurrentUser(updatedUser);

        // Persist to AsyncStorage
        try {
          await AsyncStorage.setItem(AUTH_USER_KEY, JSON.stringify(updatedUser));
        } catch (storageErr) {
          console.warn('[Storage] Failed to save updated user after face registration:', storageErr);
        }

        // Update in employees list
        setEmployees((prev) =>
          prev.map((e) =>
            e.id === empId || (currentUser?.empCode && e.empCode === currentUser.empCode)
              ? { ...e, photoDataUrl: finalUrl, faceRegistered: true }
              : e
          )
        );

        // Also sync item to DynamoDB employees table
        await mutateTable('employees', {
          ...updatedUser,
          photoDataUrl: finalUrl.startsWith('http') ? finalUrl : undefined,
          faceRegistered: true,
        });

        return { success: true, url: finalUrl };
      } else {
        return { success: false, error: res?.error || 'Face registration failed on server' };
      }
    } catch (err: any) {
      console.warn('[FaceRegister] Error:', err?.message || err);
      return { success: false, error: err?.message || 'Face registration error' };
    }
  };

  const applyLeave = async (request: Omit<LeaveRequest, 'id' | 'tenantId' | 'employeeId' | 'employeeName' | 'createdAt'>): Promise<{ success: boolean; error?: string; code?: string }> => {
    const isLopRequest =
      request.type?.toLowerCase().includes('lop') || request.type?.toLowerCase().includes('loss');

    if (currentUser?.leaveApplyEligible === false && !isLopRequest) {
      return {
        success: false,
        code: 'LOP_ONLY_ELIGIBLE',
        error: 'Paid leaves and permissions are disabled for your account. You can apply for Loss of Pay (LOP) only.',
      };
    }

    // Balance guard against configured permission types and leave types (bypassed for unpaid LOP)
    const permissionTypes: Array<{ name: string; maxHours: number; period: 'month' | 'year' }> =
      (companyConfig as any)?.permissionTypes || [];
    const isPermissionRequest = request.type?.toLowerCase().includes('permission');

    if (!isLopRequest) {
      if (!isPermissionRequest && !isLeavePolicyEnabled(companyConfig, request.type)) {
        return {
          success: false,
          code: 'LEAVE_TYPE_DISABLED',
          error: `${request.type} has been disabled by your company administrator and cannot be applied.`,
        };
      }
      if (isPermissionRequest && permissionTypes.length > 0) {
        const activePerm = permissionTypes[0];
        const now = new Date();
        const period = activePerm.period || 'month';
        const myPerms = leaves.filter(
          (l) => l.employeeId === (currentUser?.id || 'demo-emp-1') &&
                 l.status !== 'Rejected' &&
                 l.type?.toLowerCase().includes('permission')
        );
        const periodLeaves = myPerms.filter((l) => {
          const refDate = l.startDate || l.endDate;
          if (!refDate) return true;
          const d = new Date(refDate);
          if (period === 'year') return d.getFullYear() === now.getFullYear();
          return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
        });
        const usedHrs = periodLeaves.reduce((s, l) => s + (parseFloat(l.days) || 1), 0);
        const requestedHrs = parseFloat(request.days) || 1;
        if (usedHrs + requestedHrs > activePerm.maxHours) {
          return { success: false, error: `Exceeds max allowed permission hours (${activePerm.maxHours} hrs per ${period}).` };
        }
      } else {
        const leaveTypes: Array<{ name: string; days?: number; permissionHours?: number; permissionPeriod?: string }> =
          (companyConfig as any)?.leaveTypes || [];
        const matchedType = leaveTypes.find((lt) =>
          request.type?.toLowerCase().includes(lt.name?.toLowerCase().split(' ')[0] || '')
        );
        if (matchedType) {
          const now = new Date();
          const myLeaves = leaves.filter(
            (l) => l.employeeId === (currentUser?.id || 'demo-emp-1') &&
                   l.status !== 'Rejected' &&
                   l.type?.toLowerCase().includes(matchedType.name?.toLowerCase().split(' ')[0] || '')
          );
          if (matchedType.permissionHours) {
            // Permission-type fallback: filter by period (month or year)
            const period = matchedType.permissionPeriod || 'month';
            const periodLeaves = myLeaves.filter((l) => {
              const refDate = l.startDate || l.endDate;
              if (!refDate) return true;
              const d = new Date(refDate);
              if (period === 'year') return d.getFullYear() === now.getFullYear();
              return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
            });
            const usedHrs = periodLeaves.reduce((s, l) => s + (parseFloat(l.days) || 1), 0);
            const requestedHrs = parseFloat(request.days) || 1;
            if (usedHrs + requestedHrs > matchedType.permissionHours) {
              return { success: false, error: `Exceeds max allowed permission hours (${matchedType.permissionHours} hrs per ${period}).` };
            }
          } else if (matchedType.days) {
            const usedDays = myLeaves.reduce((s, l) => s + (parseFloat(l.days) || 1), 0);
            const requestedDays = parseFloat(request.days) || 1;
            if (usedDays + requestedDays > matchedType.days) {
              return { success: false, error: `Exceeds max allowed ${matchedType.name} days (${matchedType.days} days).` };
            }
          }
        }
      }
    }

    const reportingManager = employees.find(
      (e) =>
        e.id === currentUser?.managerId ||
        (currentUser?.reportingManager && e.name.toLowerCase().includes(currentUser.reportingManager.toLowerCase()))
    );
    const hrManager = employees.find(
      (e) => e.department?.toLowerCase().includes('hr') || e.designation?.toLowerCase().includes('hr')
    );

    // Resolve configured workflow steps from approval settings if configured
    const attWorkflows: any[] = (companyConfig as any)?.approvalWorkflows?.attendance || [];
    const matchedWorkflow = attWorkflows.find((w) => {
      const wName = (w.name || '').toLowerCase();
      const wId = (w.id || '').toLowerCase();
      if (isLopRequest) return wName.includes('lop') || wId.includes('lop') || wName.includes('loss');
      if (isPermissionRequest) return wName.includes('short') || wName.includes('permission') || wId.includes('short');
      return wName.includes('leave') || wId.includes('leave');
    });

    let approvalSteps: LeaveApprovalStepAudit[] = [];
    if (matchedWorkflow?.manualSteps && matchedWorkflow.manualSteps.length > 0) {
      approvalSteps = matchedWorkflow.manualSteps.map((step: any, idx: number) => ({
        level: idx + 1,
        roleName: step.name || step.role || `Level ${idx + 1} Approver`,
        approverId: step.approverId || (idx === 0 ? reportingManager?.id : hrManager?.id),
        approverName: step.name || (idx === 0 ? reportingManager?.name || 'Reporting Manager' : 'HR Manager'),
        status: 'Pending',
      }));
    } else {
      approvalSteps = [
        {
          level: 1,
          roleName: 'Reporting Manager (TL)',
          approverId: reportingManager?.id,
          approverName: reportingManager?.name || 'Reporting Manager',
          status: 'Pending',
        },
        {
          level: 2,
          roleName: 'Department Manager',
          approverName: 'Department Head',
          status: 'Pending',
        },
        {
          level: 3,
          roleName: 'HR Manager',
          approverId: hrManager?.id,
          approverName: hrManager?.name || 'HR Manager',
          status: 'Pending',
        },
      ];
    }

    const newLeave: LeaveRequest = {
      ...request,
      id: `leave-${Date.now()}`,
      tenantId: tenantId,
      employeeId: currentUser?.id || 'demo-emp-1',
      employeeName: currentUser?.name || 'Employee',
      createdAt: new Date().toISOString(),
      currentLevel: 1,
      totalLevels: approvalSteps.length,
      approvalSteps,
    };

    setLeaves((prev) => [newLeave, ...prev]);

    try {
      const mutateRes = await mutateTable('leaves', newLeave);
      if (mutateRes && !mutateRes.success) {
        // Rollback optimistic update
        setLeaves((prev) => prev.filter((l) => l.id !== newLeave.id));
        return {
          success: false,
          error: mutateRes.error || 'Leave application rejected.',
          code: mutateRes.code,
        };
      }
      return { success: true };
    } catch (err: any) {
      setLeaves((prev) => prev.filter((l) => l.id !== newLeave.id));
      return {
        success: false,
        error: err?.message || 'Failed to submit leave application.',
      };
    }
  };

  const applyGrievance = async (ticket: {
    category: string;
    priority: 'Low' | 'Medium' | 'High' | 'Critical';
    subject: string;
    description: string;
    fromDate?: string;
    toDate?: string;
    incidentDate?: string;
    assignedRole?: string;
    attachments?: string[];
  }): Promise<boolean> => {
    try {
      const now = new Date().toISOString();
      const newTicket: GrievanceTicket = {
        id: `grv-${Date.now()}`,
        tenantId,
        ticketNumber: `GRV-${new Date().getFullYear()}-${String(Math.floor(1000 + Math.random() * 9000))}`,
        employeeId: currentUser?.id || 'demo-emp-1',
        employeeName: currentUser?.name || 'Employee',
        empCode: currentUser?.empCode || 'SW001',
        department: currentUser?.department || 'General',
        category: ticket.category,
        priority: ticket.priority,
        assignedRole: ticket.assignedRole || 'HR Manager',
        subject: ticket.subject,
        description: ticket.description,
        fromDate: ticket.fromDate,
        toDate: ticket.toDate,
        incidentDate: ticket.incidentDate || ticket.fromDate,
        attachments: ticket.attachments || [],
        status: 'Open',
        thread: [
          {
            id: `msg-${Date.now()}`,
            senderId: currentUser?.id || 'demo-emp-1',
            senderName: currentUser?.name || 'Employee',
            senderRole: 'Employee',
            message: ticket.description,
            attachments: ticket.attachments || [],
            createdAt: now,
          },
        ],
        createdAt: now,
        updatedAt: now,
      };

      setGrievances((prev) => [newTicket, ...prev]);
      await mutateTable('grievances', newTicket);
      return true;
    } catch (e: any) {
      console.warn('applyGrievance error:', e.message);
      return false;
    }
  };

  const sendGrievanceMessage = async (ticketId: string, message: string): Promise<boolean> => {
    try {
      const now = new Date().toISOString();
      const newMsg: GrievanceMessage = {
        id: `msg-${Date.now()}`,
        senderId: currentUser?.id || 'demo-emp-1',
        senderName: currentUser?.name || 'Employee',
        senderRole: 'Employee',
        message: message.trim(),
        createdAt: now,
      };

      let updatedTicket: GrievanceTicket | null = null;
      setGrievances((prev) =>
        prev.map((t) => {
          if (t.id !== ticketId) return t;
          updatedTicket = {
            ...t,
            thread: [...(t.thread || []), newMsg],
            updatedAt: now,
          };
          return updatedTicket;
        })
      );

      if (updatedTicket) {
        await mutateTable('grievances', updatedTicket);
      }
      return true;
    } catch (e: any) {
      console.warn('sendGrievanceMessage error:', e.message);
      return false;
    }
  };

  const updateGrievanceStatus = async (
    ticketId: string,
    status: 'Open' | 'In Progress' | 'Resolved' | 'Rejected',
    note?: string
  ): Promise<boolean> => {
    try {
      const now = new Date().toISOString();
      let updatedTicket: GrievanceTicket | null = null;
      setGrievances((prev) =>
        prev.map((t) => {
          if (t.id !== ticketId) return t;
          updatedTicket = {
            ...t,
            status,
            resolutionNote: note || t.resolutionNote,
            resolvedAt: status === 'Resolved' || status === 'Rejected' ? now : t.resolvedAt,
            resolvedBy: status === 'Resolved' || status === 'Rejected' ? currentUser?.name : t.resolvedBy,
            updatedAt: now,
          };
          return updatedTicket;
        })
      );
      if (updatedTicket) {
        await mutateTable('grievances', updatedTicket);
      }
      return true;
    } catch (e: any) {
      console.warn('updateGrievanceStatus error:', e.message);
      return false;
    }
  };

  const toggleTask = async (taskId: string) => {
    setTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, status: t.status === 'completed' ? 'pending' : 'completed' } : t))
    );
  };

  const sendMessage = (text: string) => {
    if (!text.trim()) return;
    const userMsg = { id: Date.now(), sender: 'user', text, time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) };
    setChatMessages((prev) => [...prev, userMsg]);

    const lower = text.toLowerCase();
    setTimeout(() => {
      let botReply = `I've logged your query with HR. Check the Documents section for complete policy details!`;
      if (lower.includes('leave')) {
        botReply = `Hello ${currentUser?.name?.split(' ')[0]}! You have 6 Casual Leaves (CL) and 5 Sick Leaves (SL) remaining for this year. Apply directly in the Leaves tab!`;
      } else if (lower.includes('payroll') || lower.includes('salary')) {
        botReply = `Your basic salary is ₹${(currentUser?.basic || 25000).toLocaleString()}. Net salary is credited directly to your bank account (${currentUser?.bankAccount || 'HDFC Bank'}) on the 1st of every month!`;
      } else if (lower.includes('holiday')) {
        botReply = `The next official company holiday is Independence Day on Friday, August 15, 2026!`;
      }

      const replyMsg = { id: Date.now() + 1, sender: 'bot', text: botReply, time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) };
      setChatMessages((prev) => [...prev, replyMsg]);
    }, 600);
  };

  const userRole =
    roles.find(
      (r) =>
        r.id === currentUser?.roleId ||
        r.name === currentUser?.roleName ||
        (currentUser?.designation &&
          (r.name.toLowerCase().includes(currentUser.designation.toLowerCase()) ||
            currentUser.designation.toLowerCase().includes(r.name.toLowerCase())))
    ) ||
    (currentUser?.roleName === 'CEO / Super Admin'
      ? {
          id: 'role-ceo',
          name: 'CEO / Super Admin',
          description: 'Full Super Admin Access',
          permissions: {
            leaveApproval: true,
            attendanceApproval: true,
            payrollDashboard: true,
            employeeManagement: true,
            expenseHandloanApproval: true,
            documentsApproval: true,
            documentTypes: {
              offerLetter: true,
              appointmentLetter: true,
              incrementLetter: true,
              promotionLetter: true,
              relievingLetter: true,
              experienceLetter: true,
              salaryCertificate: true,
              warningLetter: true,
              showCauseNotice: true,
            },
            invoiceApproval: true,
            resignationApproval: true,
            assetManagement: true,
            noticesAnnouncements: true,
            performanceReviews: true,
            auditLogView: true,
          },
        }
      : null);

  const isAssignedDocApprover = React.useMemo(() => {
    if (!currentUser) return false;
    const uId = currentUser.id;
    const uName = (currentUser.name || '').toLowerCase().trim();
    const uDesig = (currentUser.designation || '').toLowerCase().trim();
    const uRole = (userRole?.name || '').toLowerCase().trim();

    const matchesStep = (s: any) => {
      if (!s) return false;
      if (uId && s.approverEmployeeId && s.approverEmployeeId === uId) return true;
      if (uId && Array.isArray(s.approverEmployeeIds) && s.approverEmployeeIds.includes(uId)) return true;
      const label = (s.approver || s.approverRoleOrName || '').toLowerCase().trim();
      const rType = (s.roleType || '').toLowerCase().trim();
      if (uName && (label === uName || label.startsWith(uName + ' (') || label.includes(uName))) return true;
      if (uRole && (label === uRole || rType === uRole)) return true;
      if (uDesig && (label === uDesig || rType === uDesig)) return true;
      return false;
    };

    const inPendingReqs = (docRequests || []).some(
      (r) => r.status === 'pending' && Array.isArray(r.steps) && r.steps.some((s) => s.status === 'pending' && matchesStep(s))
    );
    if (inPendingReqs) return true;

    const digitalDocs = companyConfig?.digitalDocs || [];
    const inTemplates = Array.isArray(digitalDocs) && digitalDocs.some(
      (d: any) => d.approvalRequired && Array.isArray(d.approvers) && d.approvers.some((s: any) => matchesStep(s))
    );
    return inTemplates;
  }, [currentUser, userRole, docRequests, companyConfig]);

  const canApproveDocuments =
    !!userRole?.permissions?.documentsApproval ||
    currentUser?.roleName === 'CEO / Super Admin' ||
    isAssignedDocApprover;
  const canApproveLeaves = !!userRole?.permissions?.leaveApproval || currentUser?.roleName === 'CEO / Super Admin';

  const actOnLeave = async (
    leaveId: string,
    action: 'approve' | 'approve_forward' | 'approve_close' | 'reject' | 'escalate',
    comment?: string
  ): Promise<boolean> => {
    try {
      const targetLeave = leaves.find((l) => l.id === leaveId);
      if (targetLeave && targetLeave.approvalSteps && targetLeave.approvalSteps.length > 0) {
        const currentLvl = targetLeave.currentLevel || 1;
        const totalLvls = targetLeave.totalLevels || targetLeave.approvalSteps.length || 3;
        const now = new Date().toISOString();

        if (action === 'reject') {
          const updatedSteps = targetLeave.approvalSteps.map((step) => {
            if (step.level === currentLvl) {
              return {
                ...step,
                status: 'Rejected' as const,
                approverName: currentUser?.name || 'Approver',
                comment: comment || 'Rejected',
                actionAt: now,
              };
            }
            return step;
          });

          const updatedLeave: LeaveRequest = {
            ...targetLeave,
            status: 'Rejected',
            actedBy: currentUser?.name,
            approverComment: comment,
            actedAt: now,
            approvalSteps: updatedSteps,
          };
          setLeaves((prev) => prev.map((l) => (l.id === leaveId ? updatedLeave : l)));
          await mutateTable('leaves', updatedLeave);
          return true;
        }

        if (action === 'approve_close') {
          const updatedSteps = targetLeave.approvalSteps.map((step) => {
            if (step.level <= currentLvl) {
              return {
                ...step,
                status: 'Approved' as const,
                approverName: step.level === currentLvl ? (currentUser?.name || 'Approver') : step.approverName,
                comment: step.level === currentLvl ? (comment || 'Approved & Closed') : step.comment,
                actionAt: step.level === currentLvl ? now : step.actionAt,
              };
            }
            return {
              ...step,
              status: 'Approved' as const,
              approverName: `Auto-approved by ${currentUser?.name || 'Manager'}`,
              comment: 'Closed by earlier stage authority',
              actionAt: now,
            };
          });

          const updatedLeave: LeaveRequest = {
            ...targetLeave,
            status: 'Approved',
            currentLevel: totalLvls,
            approvedBy: currentUser?.name,
            actedBy: currentUser?.name,
            approverComment: comment || 'Approved & Closed directly',
            actedAt: now,
            approvalSteps: updatedSteps,
          };

          const deductLeaveBalance = (leave: LeaveRequest) => {
            const typeStr = String(leave.type || '').toUpperCase();
            if (typeStr.includes('LOP') || typeStr.includes('LOSS') || typeStr.includes('PERMISSION') || typeStr.includes('SHORT')) return;
            let leaveKey = 'CL';
            if (typeStr.includes('SICK') || typeStr.includes('SL')) {
              leaveKey = 'SL';
            } else if (typeStr.includes('EARNED') || typeStr.includes('EL')) {
              leaveKey = 'EL';
            } else if (typeStr.includes('CASUAL') || typeStr.includes('CL')) {
              leaveKey = 'CL';
            } else if (typeStr.includes('(') && typeStr.includes(')')) {
              const match = typeStr.match(/\(([^)]+)\)/);
              if (match) leaveKey = match[1].trim().toUpperCase();
            }

            const numDays = parseFloat(String(leave.days || '1').replace(/[^\d.]/g, '')) || 1;
            const targetEmp = employees.find(
              (e) => e.id === leave.employeeId || (e.empCode && e.empCode === leave.employeeId) || (e.name && e.name.toLowerCase() === leave.employeeName?.toLowerCase())
            );

            if (targetEmp && numDays > 0) {
              const currentBal = targetEmp.leaveBalances?.[leaveKey] ?? (leaveKey === 'CL' ? 12 : leaveKey === 'SL' ? 8 : 15);
              const newBal = Math.max(0, currentBal - numDays);
              const updatedEmp = {
                ...targetEmp,
                leaveBalances: {
                  ...(targetEmp.leaveBalances || {}),
                  [leaveKey]: newBal,
                },
                updatedAt: now,
              };
              setEmployees((prev) => prev.map((e) => (e.id === targetEmp.id ? updatedEmp : e)));
              if (currentUser && (currentUser.id === targetEmp.id || currentUser.empCode === targetEmp.empCode)) {
                const updatedCurr = { ...currentUser, leaveBalances: updatedEmp.leaveBalances };
                setCurrentUser(updatedCurr);
                AsyncStorage.setItem(AUTH_USER_KEY, JSON.stringify(updatedCurr)).catch(() => {});
              }
              mutateTable('employees', { tenantId, ...updatedEmp }).catch(() => {});
            }
          };

          deductLeaveBalance(updatedLeave);
          setLeaves((prev) => prev.map((l) => (l.id === leaveId ? updatedLeave : l)));
          await mutateTable('leaves', updatedLeave);
          return true;
        }

        if (action === 'escalate') {
          const isFinal = currentLvl >= totalLvls;
          const nextLevel = isFinal ? currentLvl : currentLvl + 1;

          const updatedSteps = targetLeave.approvalSteps.map((step) => {
            if (step.level === currentLvl) {
              return {
                ...step,
                status: 'Pending' as const,
                comment: `Escalated to Level ${nextLevel}: ${comment || 'No action within threshold'}`,
                actionAt: now,
              };
            }
            return step;
          });

          const updatedLeave: LeaveRequest = {
            ...targetLeave,
            currentLevel: nextLevel,
            approverComment: `Escalated to Level ${nextLevel}`,
            approvalSteps: updatedSteps,
          };

          setLeaves((prev) => prev.map((l) => (l.id === leaveId ? updatedLeave : l)));
          await mutateTable('leaves', updatedLeave);
          return true;
        }

        // action === 'approve_forward' or 'approve'
        const isFinalLevel = currentLvl >= totalLvls;
        const nextLevel = isFinalLevel ? currentLvl : currentLvl + 1;
        const finalStatus = isFinalLevel ? 'Approved' : 'Pending';

        const updatedSteps = targetLeave.approvalSteps.map((step) => {
          if (step.level === currentLvl) {
            return {
              ...step,
              status: 'Approved' as const,
              approverName: currentUser?.name || 'Approver',
              comment: comment || 'Approved & Forwarded',
              actionAt: now,
            };
          }
          return step;
        });

        const updatedLeave: LeaveRequest = {
          ...targetLeave,
          status: finalStatus,
          currentLevel: nextLevel,
          approvedBy: isFinalLevel ? currentUser?.name : targetLeave.approvedBy,
          actedBy: currentUser?.name,
          approverComment: comment,
          actedAt: now,
          approvalSteps: updatedSteps,
        };

        if (finalStatus === 'Approved') {
          const typeStr = String(targetLeave.type || '').toUpperCase();
          if (!typeStr.includes('LOP') && !typeStr.includes('LOSS') && !typeStr.includes('PERMISSION') && !typeStr.includes('SHORT')) {
            let leaveKey = 'CL';
            if (typeStr.includes('SICK') || typeStr.includes('SL')) {
              leaveKey = 'SL';
            } else if (typeStr.includes('EARNED') || typeStr.includes('EL')) {
              leaveKey = 'EL';
            } else if (typeStr.includes('CASUAL') || typeStr.includes('CL')) {
              leaveKey = 'CL';
            } else if (typeStr.includes('(') && typeStr.includes(')')) {
              const match = typeStr.match(/\(([^)]+)\)/);
              if (match) leaveKey = match[1].trim().toUpperCase();
            }

            const numDays = parseFloat(String(targetLeave.days || '1').replace(/[^\d.]/g, '')) || 1;
            const targetEmp = employees.find(
              (e) => e.id === targetLeave.employeeId || (e.empCode && e.empCode === targetLeave.employeeId) || (e.name && e.name.toLowerCase() === targetLeave.employeeName?.toLowerCase())
            );

            if (targetEmp && numDays > 0) {
              const currentBal = targetEmp.leaveBalances?.[leaveKey] ?? (leaveKey === 'CL' ? 12 : leaveKey === 'SL' ? 8 : 15);
              const newBal = Math.max(0, currentBal - numDays);
              const updatedEmp = {
                ...targetEmp,
                leaveBalances: {
                  ...(targetEmp.leaveBalances || {}),
                  [leaveKey]: newBal,
                },
                updatedAt: now,
              };
              setEmployees((prev) => prev.map((e) => (e.id === targetEmp.id ? updatedEmp : e)));
              if (currentUser && (currentUser.id === targetEmp.id || currentUser.empCode === targetEmp.empCode)) {
                const updatedCurr = { ...currentUser, leaveBalances: updatedEmp.leaveBalances };
                setCurrentUser(updatedCurr);
                AsyncStorage.setItem(AUTH_USER_KEY, JSON.stringify(updatedCurr)).catch(() => {});
              }
              mutateTable('employees', { tenantId, ...updatedEmp }).catch(() => {});
            }
          }
        }

        setLeaves((prev) => prev.map((l) => (l.id === leaveId ? updatedLeave : l)));
        await mutateTable('leaves', updatedLeave);
        return true;
      }

      const res = await fetch(`${BACKEND_URL}/api/leaves/act`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'ngrok-skip-browser-warning': 'true' },
        body: JSON.stringify({
          tenantId,
          leaveId,
          action,
          comment: comment || '',
          actorId: currentUser?.id,
          actorName: currentUser?.name,
          actorRole: userRole?.id || userRole?.name || 'Manager',
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Failed to act on leave request');
      }
      await refreshData();
      return true;
    } catch (e: any) {
      console.warn('actOnLeave error:', e.message);
      return false;
    }
  };

  const actOnAttendanceRequest = async (
    requestId: string,
    action: 'approve' | 'approve_forward' | 'approve_close' | 'reject' | 'escalate',
    comment?: string
  ): Promise<boolean> => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/attendance-requests/act`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'ngrok-skip-browser-warning': 'true' },
        body: JSON.stringify({
          tenantId,
          requestId,
          action,
          comment: comment || '',
          actorId: currentUser?.id,
          actorName: currentUser?.name,
          actorRole: userRole?.id || userRole?.name || 'Manager',
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Failed to act on attendance request');
      }
      await refreshData();
      return true;
    } catch (e: any) {
      console.warn('actOnAttendanceRequest error:', e.message);
      return false;
    }
  };

  const actOnDocStep = async (requestId: string, action: 'approve' | 'reject', comment?: string): Promise<boolean> => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/documents/act`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'ngrok-skip-browser-warning': 'true' },
        body: JSON.stringify({
          tenantId,
          requestId,
          action,
          comment: comment || '',
          actorId: currentUser?.id,
          actorName: currentUser?.name,
          actorRole: userRole?.id || userRole?.name || 'Manager',
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Failed to act on document');
      }
      await refreshData();
      return true;
    } catch (e: any) {
      console.warn('actOnDocStep error:', e.message);
      return false;
    }
  };

  const forwardDocStep = async (requestId: string, toRole: string, comment?: string): Promise<boolean> => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/documents/forward`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'ngrok-skip-browser-warning': 'true' },
        body: JSON.stringify({
          tenantId,
          requestId,
          toRole,
          comment: comment || '',
          actorId: currentUser?.id,
          actorName: currentUser?.name,
          actorRole: userRole?.id || userRole?.name || 'Manager',
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Failed to forward document');
      }
      await refreshData();
      return true;
    } catch (e: any) {
      console.warn('forwardDocStep error:', e.message);
      return false;
    }
  };

  const requestDocument = async (params: {
    letterKey: string;
    letterTitle: string;
    note?: string;
    approvalChain?: string[];
    approvalMode?: 'sequential' | 'all_must_approve' | 'any_one';
    approvers?: any[];
  }): Promise<boolean> => {
    if (!currentUser) return false;
    try {
      const effectiveTenant = tenantId || currentUser.tenantId || 'demo-tenant-1';
      const res = await fetch(`${BACKEND_URL}/api/documents/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'ngrok-skip-browser-warning': 'true' },
        body: JSON.stringify({
          tenantId: effectiveTenant,
          letterKey: params.letterKey,
          letterTitle: params.letterTitle,
          employeeId: currentUser.id,
          employeeName: currentUser.name,
          employeeEmail: currentUser.email || (currentUser as any).workEmail || '',
          requestedBy: currentUser.name,
          note: params.note || '',
          approvalChain: params.approvalChain || ['HR Manager'],
          approvalMode: params.approvalMode || 'sequential',
          approvers: params.approvers || undefined,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Failed to submit document request');
      }
      await refreshData();
      return true;
    } catch (e: any) {
      console.warn('requestDocument error:', e.message);
      return false;
    }
  };

  const acceptDocument = async (requestId: string, signatureDataUrl?: string): Promise<boolean> => {
    if (!currentUser) return false;
    try {
      const res = await fetch(`${BACKEND_URL}/api/documents/accept`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'ngrok-skip-browser-warning': 'true' },
        body: JSON.stringify({
          tenantId,
          requestId,
          employeeId: currentUser.id,
          signatureDataUrl: signatureDataUrl || 'E-Signed by ' + currentUser.name,
        }),
      });
      if (!res.ok) return false;
      await refreshData();
      return true;
    } catch (e: any) {
      console.warn('acceptDocument error:', e.message);
      return false;
    }
  };

  const uploadEmployeeDocument = async (doc: { type: string; name: string; dataUrl?: string; files?: string[] }): Promise<boolean> => {
    if (!currentUser) return false;
    try {
      const effectiveTenant = tenantId || currentUser.tenantId || 'demo-tenant-1';
      const inputFiles = doc.files && doc.files.length > 0 ? doc.files : (doc.dataUrl ? [doc.dataUrl] : []);
      const uploadedUrls: string[] = [];

      for (let i = 0; i < inputFiles.length; i++) {
        const itemData = inputFiles[i];
        if (itemData.startsWith('data:')) {
          const fileExt = itemData.includes('application/pdf') ? 'pdf' : 'jpg';
          const s3Key = `employee_documents/${currentUser.empCode || currentUser.id}_${Date.now()}_page${i + 1}.${fileExt}`;
          const uploadRes = await uploadFile(effectiveTenant, s3Key, itemData);
          if (uploadRes?.success && uploadRes.url) {
            uploadedUrls.push(uploadRes.url);
          } else {
            uploadedUrls.push(itemData);
          }
        } else {
          uploadedUrls.push(itemData);
        }
      }

      const primaryUrl = uploadedUrls[0] || doc.dataUrl || '';

      const newDoc: EmployeeDocument = {
        id: 'edoc-' + Math.random().toString(36).substring(2, 9),
        type: doc.type,
        name: doc.name,
        dataUrl: primaryUrl,
        files: uploadedUrls,
        uploadedAt: new Date().toISOString(),
        verified: false,
      };
      const updatedDocs = [...(currentUser.documentsUploaded || []), newDoc];
      const updatedUser: Employee = {
        ...currentUser,
        documentsUploaded: updatedDocs,
      };
      setCurrentUser(updatedUser);
      AsyncStorage.setItem(AUTH_USER_KEY, JSON.stringify(updatedUser)).catch(() => {});
      setEmployees((prev) => prev.map((e) => (e.id === currentUser.id ? updatedUser : e)));
      await mutateTable('employees', { tenantId: effectiveTenant, ...updatedUser });
      return true;
    } catch (e: any) {
      console.warn('uploadEmployeeDocument error:', e.message);
      return false;
    }
  };

  const signCompanyDocument = async (
    docCode: string,
    docTitle: string,
    signatureText: string,
    signatureDataUrl?: string
  ): Promise<boolean> => {
    if (!currentUser) return false;
    try {
      const timestamp = new Date().toISOString();
      const signedRecord = {
        docCode,
        docTitle,
        signedAt: timestamp,
        signatureText: signatureText || currentUser.name,
        signatureDataUrl: signatureDataUrl || undefined,
        acknowledged: true,
      };
      const nextSignedDocs = {
        ...(currentUser.signedDocs || {}),
        [docCode]: signedRecord,
      };
      const updatedUser: Employee = {
        ...currentUser,
        signedDocs: nextSignedDocs,
        acceptance: {
          signed: true,
          signatureDataUrl: signatureDataUrl || undefined,
          signedAt: timestamp,
        },
      };
      setCurrentUser(updatedUser);
      AsyncStorage.setItem(AUTH_USER_KEY, JSON.stringify(updatedUser)).catch(() => {});
      setEmployees((prev) => prev.map((e) => (e.id === currentUser.id ? updatedUser : e)));
      await mutateTable('employees', { tenantId, ...updatedUser });
      return true;
    } catch (e: any) {
      console.warn('signCompanyDocument error:', e.message);
      return false;
    }
  };

  const deleteEmployeeDocument = async (docId: string): Promise<boolean> => {
    if (!currentUser) return false;
    try {
      const updatedDocs = (currentUser.documentsUploaded || []).filter((d) => d.id !== docId);
      const updatedUser: Employee = {
        ...currentUser,
        documentsUploaded: updatedDocs,
      };
      setCurrentUser(updatedUser);
      AsyncStorage.setItem(AUTH_USER_KEY, JSON.stringify(updatedUser)).catch(() => {});
      setEmployees((prev) => prev.map((e) => (e.id === currentUser.id ? updatedUser : e)));
      await mutateTable('employees', { tenantId, ...updatedUser });
      return true;
    } catch (e: any) {
      console.warn('deleteEmployeeDocument error:', e.message);
      return false;
    }
  };

  const updateEmployeeProfile = async (updates: Partial<Employee>): Promise<boolean> => {
    if (!currentUser) return false;
    try {
      const effectiveTenant = currentUser.tenantId || tenantId || 'demo-tenant-1';
      const updatedUser: Employee = {
        ...currentUser,
        ...updates,
      };
      setCurrentUser(updatedUser);
      AsyncStorage.setItem(AUTH_USER_KEY, JSON.stringify(updatedUser)).catch(() => {});
      setEmployees((prev) => prev.map((e) => (e.id === currentUser.id ? updatedUser : e)));
      await mutateTable('employees', { tenantId: effectiveTenant, ...updatedUser });
      return true;
    } catch (e: any) {
      console.warn('updateEmployeeProfile error:', e?.message || e);
      return false;
    }
  };

  const d = new Date();
  const localToday = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const utcToday = d.toISOString().split('T')[0];

  const todayRecord = attendance.find(
    (a) =>
      (a.employeeId === currentUser?.id || (currentUser?.empCode && a.empCode === currentUser.empCode) || a.employeeName === currentUser?.name) &&
      (a.date === localToday || a.date === utcToday)
  );
  const hasClockedIn = !!(todayRecord && (todayRecord.clockIn || todayRecord.checkIn));
  const hasClockedOut = !!(todayRecord && (todayRecord.clockOut || todayRecord.checkOut));
  const isClockedIn = hasClockedIn && !hasClockedOut;

  const applyUnifiedRequest = async (params: {
    category: string;
    workflowId?: string;
    type?: string;
    title?: string;
    amount?: number;
    amountOrDays?: string;
    tenor?: string;
    date?: string;
    details?: string;
    reason?: string;
    notes?: string;
    attachments?: string[];
    metadata?: any;
  }): Promise<{ success: boolean; item?: UnifiedRequestItem; error?: string }> => {
    try {
      const payload = {
        tenantId,
        employeeId: currentUser?.id || 'demo-emp-1',
        employeeName: currentUser?.name || 'Employee',
        ...params,
      };

      const res = await fetch(`${BACKEND_URL}/api/requests/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'ngrok-skip-browser-warning': 'true' },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const data = await res.json();
        if (data.item) {
          setRequests((prev) => [data.item, ...prev]);
          return { success: true, item: data.item };
        }
      }

      // Fallback if offline or network error
      const fallbackItem: UnifiedRequestItem = {
        id: `${params.category}-${Date.now()}`,
        tenantId,
        employeeId: currentUser?.id || 'demo-emp-1',
        employeeName: currentUser?.name || 'Employee',
        empCode: currentUser?.empCode || '',
        department: currentUser?.department || '',
        category: params.category,
        workflowId: params.workflowId || params.category,
        workflowName: params.type || params.category,
        type: params.type || 'General Request',
        title: params.title || `${params.type || params.category}: ${params.amountOrDays || ''}`,
        amount: params.amount,
        amountOrDays: params.amountOrDays,
        tenor: params.tenor,
        date: params.date || new Date().toISOString().slice(0, 10),
        details: params.details || params.reason || '',
        reason: params.reason || params.details || '',
        attachments: params.attachments || (Array.isArray(params.metadata?.attachments) ? params.metadata.attachments : []),
        status: 'Pending',
        currentLevel: 1,
        totalLevels: (params.category === 'profile' || (params as any).category === 'profile_update') ? 1 : 2,
        approvalType: 'sequential',
        metadata: params.metadata || {},
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      setRequests((prev) => [fallbackItem, ...prev]);
      await mutateTable('requests', fallbackItem);
      return { success: true, item: fallbackItem };
    } catch (err: any) {
      console.warn('[UnifiedRequest Submit] error:', err.message);
      return { success: false, error: err.message };
    }
  };

  const actOnUnifiedRequest = async (
    requestId: string,
    action: 'approve' | 'approve_forward' | 'approve_close' | 'reject' | 'escalate',
    comment?: string
  ): Promise<boolean> => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/requests/act`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'ngrok-skip-browser-warning': 'true' },
        body: JSON.stringify({
          tenantId,
          requestId,
          action,
          comment: comment || '',
          actorId: currentUser?.id,
          actorName: currentUser?.name,
          actorRole: userRole?.id || userRole?.name || 'Manager',
        }),
      });

      if (res.ok) {
        await refreshData();
        return true;
      }
      return false;
    } catch (err: any) {
      console.warn('[UnifiedRequest Act] error:', err.message);
      return false;
    }
  };

  return (
    <AppContext.Provider
      value={{
        tenantId,
        isLoggedIn,
        loading,
        currentUser,
        employees,
        attendance,
        leaves,
        grievances,
        payrolls,
        docLibrary,
        notices,
        tasks,
        chatMessages,
        isClockedIn,
        companyConfig,
        todayRecord,
        roles,
        docRequests,
        userRole,
        canApproveDocuments,
        canApproveLeaves,
        holidays,
        roster,
        requests,
        login,
        logout,
        refreshData,
        fetchTodayShiftFromBackend,
        clockIn,
        clockOut,
        applyLeave,
        actOnLeave,
        actOnAttendanceRequest,
        applyUnifiedRequest,
        actOnUnifiedRequest,
        applyGrievance,
        sendGrievanceMessage,
        updateGrievanceStatus,
        toggleTask,
        sendMessage,
        actOnDocStep,
        forwardDocStep,
        acceptDocument,
        requestDocument,
        uploadEmployeeDocument,
        signCompanyDocument,
        deleteEmployeeDocument,
        registerEmployeeFace,
        updateEmployeeProfile,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useAppContext() {
  const context = useContext(AppContext);
  if (!context) throw new Error('useAppContext must be used within AppProvider');
  return context;
}
