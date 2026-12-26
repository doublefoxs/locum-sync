export type NyscStatus = "not_started" | "in_progress" | "completed";

export type RosterMembership = {
  id: string;
  name: string;
  slug: string;
  inviteSlug: string;
  inviteActive: boolean;
  professionCodes: string[];
  hospitalId: string;
  hospitalName: string;
  hospitalSlug: string;
  hospitalInviteSlug: string;
  timezone: string;
  roleOnRoster: "member" | "roster_admin";
  status: "pending" | "active" | "suspended" | "removed" | "declined";
  requestedAt: string;
  respondedAt: string | null;
};

export type StaffProfile = {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  professionCode: string | null;
  professionOther: string | null;
  school: string | null;
  graduationYear: number | null;
  trainingFinishedYear: number | null;
  trainingPlace: string | null;
  nyscStatus: NyscStatus;
  nyscYear: number | null;
  nyscPlace: string | null;
  currentlyWorking: boolean | null;
  currentWorkplace: string | null;
  hasFullRegistration: boolean | null;
  licenseNumber: string | null;
  licenseValidThrough: number | null;
  bankName: string | null;
  accountNumber: string | null;
  accountName: string | null;
};

export type Me = {
  staff: StaffProfile;
  completeness: {
    percent: number;
    missing: string[];
    bankComplete: boolean;
  };
  roles: { hospital_id: string; role: string }[];
  rosters: RosterMembership[];
  unreadNotifications: number;
  isSuperAdmin: boolean;
  isRosterAdmin: boolean;
  isAdmin: boolean;
};

export type InviteInfo = {
  hospital: {
    name: string;
    slug: string;
    inviteSlug: string;
    inviteActive: boolean;
    timezone: string;
  };
  rosters: {
    id: string;
    name: string;
    slug: string;
    inviteSlug: string;
    inviteActive: boolean;
    professionCodes: string[];
  }[];
  selectedRosterId: string | null;
};

export type BoardUnit = {
  id: string;
  name: string;
  durationLabel: string;
  defaultStart: string;
  defaultDurationMinutes: number;
  defaultPayNgn: number;
  position: number;
};

export type BoardClaimant = {
  id: string;
  staffId: string;
  status: string;
  fullName: string;
  isPlaceholder?: boolean;
  invitePending?: boolean;
  email?: string | null;
  phone?: string | null;
  professionCode?: string | null;
  professionOther?: string | null;
};

export type BoardSlot = {
  id: string;
  unitId: string;
  slotDate: string;
  startAt: string;
  endAt: string;
  payNgn: number;
  capacity: number;
  visibility: "broadcast" | "targeted";
  isDraft: boolean;
  version: number;
  taken: number;
  targetedToMe: boolean;
  myAssignmentId: string | null;
  myStatus: string | null;
  overlapsMine: boolean;
  claimants?: BoardClaimant[];
  targetStaffIds?: string[];
  targetNames?: string[];
};

export type BoardResponse = {
  roster: {
    id: string;
    name: string;
    slug: string;
    hospitalId: string;
    hospitalName: string;
    timezone: string;
  };
  units: BoardUnit[];
  slots: BoardSlot[];
  from: string;
  to: string;
  canManage: boolean;
  me: { staffId: string };
};

export type RosterListResponse = {
  rosters: {
    id: string;
    name: string;
    slug: string;
    inviteSlug: string;
    inviteActive: boolean;
    hospitalId: string;
    hospitalName: string;
    hospitalSlug: string;
    hospitalInviteSlug: string;
    timezone: string;
    status: string | null;
    roleOnRoster: string | null;
    pendingCount: number;
    canManage: boolean;
    isSuperAdmin: boolean;
  }[];
};

export type AccessEntry = {
  id: string;
  staffId: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  professionCode: string | null;
  professionOther: string | null;
  school: string | null;
  graduationYear: number | null;
  trainingFinishedYear: number | null;
  trainingPlace: string | null;
  nyscStatus: NyscStatus;
  nyscYear: number | null;
  nyscPlace: string | null;
  currentlyWorking: boolean | null;
  currentWorkplace: string | null;
  hasFullRegistration: boolean | null;
  licenseNumber: string | null;
  licenseValidThrough: number | null;
  roleOnRoster: "member" | "roster_admin";
  status: "pending" | "active" | "suspended" | "removed" | "declined";
  requestedAt: string;
  respondedAt: string | null;
  completeness: { percent: number; missing: string[] };
};

export type AccessResponse = {
  roster: {
    id: string;
    name: string;
    hospitalId: string;
    hospitalName: string;
  };
  canMakeAdmin: boolean;
  entries: AccessEntry[];
};

export type Shift = {
  id: string;
  slotId: string;
  status: string;
  claimedAt: string;
  slotVersionConfirmed: number | null;
  reconfirmRequestedAt: string | null;
  reconfirmedAt: string | null;
  startAt: string;
  endAt: string;
  payNgn: number;
  slotDate: string;
  slotVersion: number;
  visibility: "broadcast" | "targeted";
  unitName: string;
  rosterName: string;
  rosterSlug: string;
  hospitalName: string;
  timezone: string;
  graceMinutes: number;
  paymentStatus: "pending" | "confirmed" | "paid" | "disputed" | null;
  canReconfirm: boolean;
  canCancel: boolean;
  cancelBlockedReason: string | null;
  attendance: {
    signInAt: string | null;
    signOutAt: string | null;
    signInLate: boolean | null;
    flagged: boolean;
  } | null;
};

export type ShiftsResponse = {
  totalPayNgn: number;
  shifts: Shift[];
};

export type DeskDevice = {
  id: string;
  name: string;
  hospitalId: string;
  hospitalName: string | null;
  active: boolean;
  lastSeenAt: string | null;
  createdAt: string;
};

export type DeskFeedItem = {
  eventType: "sign_in" | "sign_out";
  eventAt: string;
  staffName: string;
  unitName: string;
  rosterName: string;
  late: boolean;
  method: string | null;
  deviceName: string | null;
};

export type DeskShift = {
  assignmentId: string;
  staffName: string;
  unitName: string;
  rosterName: string;
  startTime: string;
  endTime: string;
  slotDate: string;
  payNgn: number;
  status: string;
  state: string;
  signInAt: string | null;
  signOutAt: string | null;
  signInLate: boolean | null;
  flagged: boolean;
};

export type RosterAttendanceItem = DeskShift & {
  staffId: string;
  manualEnteredByName: string | null;
  manualEnteredDeviceName: string | null;
  manualReason: string | null;
  manualApprovedAt: string | null;
  manualApprovedByName: string | null;
};

export type DeskSession = {
  token: string;
  device: {
    id: string;
    name: string;
    hospitalId: string;
  };
};

export type DeskLoginResponse = DeskSession;

export type DeskTokenResponse = {
  token: string;
  expiresAt: string;
  refreshInMs: number;
};

export type DeskFeedResponse = {
  hospitalName: string;
  deviceName: string;
  feed: DeskFeedItem[];
  shifts: DeskShift[];
  rosters: { id: string; name: string; slug: string }[];
};

export type ScanResult = {
  action: "sign_in" | "sign_out";
  at: string;
  late: boolean;
  assignment: {
    id: string;
    staffName: string;
    unitName: string;
    rosterName: string;
    startTime: string;
    endTime: string;
  };
};

export type DeskDevicesResponse = { devices: DeskDevice[] };

export type DeskDeviceMutationResponse = {
  device: DeskDevice;
  secret: string;
};

export type RosterAttendanceResponse = {
  range: { from: string; to: string };
  date?: string;
  items: RosterAttendanceItem[];
};

export type FinancePayment = {
  id: string;
  hospitalId: string;
  rosterId: string;
  staffId: string;
  assignmentId: string;
  staffName: string;
  professionCode: string | null;
  phone: string | null;
  rosterName: string;
  unitName: string;
  slotDate: string;
  startTime: string;
  endTime: string;
  amountNgn: number;
  status: "pending" | "confirmed" | "paid" | "disputed";
  bankName: string | null;
  accountName: string | null;
  accountNumber: string | null;
  paymentReference: string | null;
  note: string | null;
  confirmedBy: string | null;
  confirmedByName: string | null;
  confirmedAt: string | null;
  paidBy: string | null;
  paidByName: string | null;
  paidAt: string | null;
  signInAt: string | null;
  signOutAt: string | null;
  signInMethod: string | null;
  signOutMethod: string | null;
  signInDeviceName: string | null;
  signOutDeviceName: string | null;
  manualEntry: boolean;
  manualReason: string | null;
  manualEnteredByName: string | null;
  manualEnteredDeviceName: string | null;
  manualApprovedAt: string | null;
  manualApprovedByName: string | null;
  slotPayNgn: number;
  graceMinutes: number;
  customPay: boolean;
  timezone: string;
  flagged: boolean;
  flagReason: string | null;
};

export type FinanceSummary = {
  pending: { count: number; totalNgn: number };
  confirmed: { count: number; totalNgn: number };
  queried: { count: number; totalNgn: number };
  paid: { count: number; totalNgn: number };
};

export type FinanceDateRange = { from: string; to: string };

export type FinanceResponse = {
  range: FinanceDateRange;
  summary: FinanceSummary;
  payments: FinancePayment[];
};

export type AppNotification = {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  created_at: string;
  read_at: string | null;
};

export type NotificationsResponse = {
  notifications: AppNotification[];
  unread: number;
};

export type InviteSettings = {
  hospitalInviteSlug: string;
  hospitalInviteActive: boolean;
  rosterInviteSlug: string;
  rosterInviteActive: boolean;
  rosterSlug: string;
};

export type DoctorShift = {
  assignmentId: string;
  slotId: string;
  unitName: string;
  slotDate: string;
  startAt: string;
  endAt: string;
  status: string;
  payNgn: number;
};

export type DoctorSummary = {
  staffId: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  professionCode: string | null;
  isPlaceholder: boolean;
  invitePending: boolean;
  shiftCount: number;
  completedCount: number;
  totalPayNgn: number;
  lastShiftAt: string | null;
  shifts: DoctorShift[];
};

export type DoctorSearchResponse = {
  query: string;
  doctors: DoctorSummary[];
};

export type DoctorInviteInfo = {
  accepted: boolean;
  doctorName?: string;
  expiresAt?: string | null;
  hospital?: {
    name: string;
    slug: string;
    timezone: string;
  };
  roster?: {
    id: string;
    name: string;
    slug: string;
    professionCodes: string[];
  };
  doctor?: {
    fullName: string;
    email: string | null;
    phone: string | null;
    professionCode: string | null;
    professionOther: string | null;
    nyscStatus: NyscStatus;
  };
  shifts?: DoctorShift[];
};
