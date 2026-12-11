export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';

// ── Auth ──────────────────────────────────────────────────────────────────────

export interface AuthResult {
  name: string;
  email: string;
  role: string;
}

export interface LoginData {
  email: string;
  password: string;
}

export interface RegisterData {
  name: string;
  email: string;
  password: string;
  group: string;
}

export async function login(data: LoginData): Promise<AuthResult> {
  const response = await fetch(`${API_BASE_URL}/auth/login`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || 'Помилка входу');
  }

  const body = await response.json();
  return { name: body.name, email: body.email, role: body.role };
}

export async function register(data: RegisterData): Promise<AuthResult> {
  const response = await fetch(`${API_BASE_URL}/auth/register`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || 'Помилка реєстрації');
  }

  const body = await response.json();
  return { name: body.name, email: body.email, role: body.role };
}

export async function logout(): Promise<void> {
  await fetch(`${API_BASE_URL}/auth/logout`, {
    method: 'POST',
    credentials: 'include',
  });
}

export interface UserProfile {
  name: string;
  email: string;
  role: string;
  group: string | null;
  calendarSyncEnabled: boolean;
  teacherName: string | null;
}

export async function disconnectCalendar(): Promise<void> {
  await fetch(`${API_BASE_URL}/calendar/disconnect`, {
    method: 'DELETE',
    credentials: 'include',
  });
}

export async function resyncCalendar(): Promise<void> {
  const r = await fetch(`${API_BASE_URL}/calendar/resync`, { method: 'POST', credentials: 'include' });
  if (!r.ok) throw new Error(await r.text());
}

export async function clearCalendar(): Promise<void> {
  const r = await fetch(`${API_BASE_URL}/calendar/clear`, { method: 'DELETE', credentials: 'include' });
  if (!r.ok) throw new Error(await r.text());
}

export async function updateMyGroup(group: string): Promise<void> {
  const r = await fetch(`${API_BASE_URL}/auth/group`, {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ group }),
  });
  if (!r.ok) {
    const text = await r.text();
    throw new Error(text || 'Помилка збереження групи');
  }
}

export async function getMe(): Promise<UserProfile> {
  const response = await fetch(`${API_BASE_URL}/auth/me`, {
    credentials: 'include',
  });
  if (response.status === 401) throw new Error('UNAUTHORIZED');
  if (!response.ok) throw new Error('Failed to get profile');
  return response.json();
}

// ── Semesters ────────────────────────────────────────────────────────────────

export interface CurrentSemesterDto {
  id: number;
  description: string | null;
  startDay: string | null;
  endDay: string | null;
}

export async function getCurrentSemester(): Promise<CurrentSemesterDto> {
  const response = await fetch(`${API_BASE_URL}/semesters/current`, {
    credentials: 'include',
  });
  if (response.status === 401) throw new Error('UNAUTHORIZED');
  if (!response.ok) throw new Error('Failed to get current semester');
  return response.json();
}

// ── Replacements ──────────────────────────────────────────────────────────────

export interface SaturdayItemDto {
  date: string;
  isAssigned: boolean;
  replacesDate: string | null;
}

export interface ReplacementRuleDto {
  semesterId: number;
  saturdayDate: string;
  replacesDate: string;
  createdAt: string;
}

export async function getSaturdays(semesterId: number, from: string, to: string): Promise<SaturdayItemDto[]> {
  const response = await fetch(
    `${API_BASE_URL}/semesters/${semesterId}/saturdays?from=${from}&to=${to}`,
    { credentials: 'include' }
  );
  if (!response.ok) throw new Error('Failed to load saturdays');
  return response.json();
}

export async function createReplacement(semesterId: number, saturdayDate: string, replacesDate: string): Promise<ReplacementRuleDto> {
  const response = await fetch(`${API_BASE_URL}/semesters/${semesterId}/replacements`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ saturdayDate, replacesDate }),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || 'Failed to create replacement');
  }
  return response.json();
}

export async function updateReplacement(semesterId: number, saturdayDate: string, replacesDate: string): Promise<ReplacementRuleDto> {
  const response = await fetch(`${API_BASE_URL}/semesters/${semesterId}/replacements/${saturdayDate}`, {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ replacesDate }),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || 'Failed to update replacement');
  }
  return response.json();
}

export async function deleteReplacement(semesterId: number, saturdayDate: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/semesters/${semesterId}/replacements/${saturdayDate}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || 'Failed to delete replacement');
  }
}

// ── Schedule ─────────────────────────────────────────────────────────────────

export interface ScheduleSlotDto {
  id: number;
  semesterId: number;
  groupId: number;
  groupTitle: string | null;
  day: string;
  semesterClassId: number;
  weekType: number;
  subjectForSite: string;
  startTime: string | null;
  endTime: string | null;
  className: string | null;
  teacherFullName: string | null;
  roomName: string | null;
  lessonType: string | null;
  linkToMeeting: string | null;
}

export interface WeekDayDto {
  date: string;
  dayName: string;
  isReplacement: boolean;
  replacesDay: string | null;
  replacesWeekType: string | null;
  slots: ScheduleSlotDto[];
  // Classes are over for this date — only the session is left
  isOutsideSemester: boolean;
}

export interface CurrentWeekDto {
  weekNumber: number;
  weekType: string;
  weekStart: string;
  weekEnd: string;
  groupTitle: string;
  days: WeekDayDto[];
}

export async function getCurrentWeek(group?: string, date?: string): Promise<CurrentWeekDto> {
  const params = new URLSearchParams();
  if (group) params.set('group', group);
  if (date) params.set('date', date);
  const query = params.toString() ? `?${params}` : '';

  const response = await fetch(`${API_BASE_URL}/schedule/current-week${query}`, {
    credentials: 'include',
  });

  if (response.status === 401) throw new Error('UNAUTHORIZED');
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || 'Помилка завантаження розкладу');
  }

  return response.json();
}

export interface GroupItemDto {
  id: number;
  title: string;
}

// ── Teachers ─────────────────────────────────────────────────────────────────

export interface TeacherItemDto {
  teacherId: { value: number };
  name: string;
  surname: string;
  patronymic: string;
  email: string | null;
}

export interface TeacherWeekDto {
  teacherFullName: string;
  weekType: string;
  days: WeekDayDto[];
}

export async function getTeachers(): Promise<TeacherItemDto[]> {
  const response = await fetch(`${API_BASE_URL}/teachers`, { credentials: 'include' });
  if (response.status === 401) throw new Error('UNAUTHORIZED');
  if (!response.ok) throw new Error('Failed to load teachers');
  return response.json();
}

export async function getTeacherSchedule(fullName: string, weekType: number): Promise<TeacherWeekDto> {
  const params = new URLSearchParams({ fullName, weekType: String(weekType) });
  const response = await fetch(`${API_BASE_URL}/teachers/schedule?${params}`, { credentials: 'include' });
  if (response.status === 401) throw new Error('UNAUTHORIZED');
  if (!response.ok) throw new Error('Failed to load teacher schedule');
  return response.json();
}

// ── Admin: Users ─────────────────────────────────────────────────────────────

export interface UserDto {
  id: number;
  name: string;
  email: string;
  role: string;
  group: string | null;
  teacherName: string | null;
}

export async function getUsers(): Promise<UserDto[]> {
  const response = await fetch(`${API_BASE_URL}/admin/users`, { credentials: 'include' });
  if (!response.ok) throw new Error('Failed to load users');
  return response.json();
}

export async function updateUserRole(id: number, role: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/admin/users/${id}/role`, {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role }),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || 'Failed to update role');
  }
}

export async function updateUserTeacherName(id: number, teacherName: string | null): Promise<void> {
  const r = await fetch(`${API_BASE_URL}/admin/users/${id}/teacher-name`, {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ teacherName }),
  });
  if (!r.ok) throw new Error(await r.text() || 'Failed to update teacher name');
}

export async function deleteUser(id: number): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/admin/users/${id}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || 'Failed to delete user');
  }
}

export async function getGroups(): Promise<GroupItemDto[]> {
  const response = await fetch(`${API_BASE_URL}/schedule/groups`, {
    credentials: 'include',
  });
  if (response.status === 401) throw new Error('UNAUTHORIZED');
  if (!response.ok) throw new Error('Failed to load groups');
  return response.json();
}

// ── Teacher workload ──────────────────────────────────────────────────────────

export interface TeacherWorkloadDto {
  teacherName: string;
  oddWeekSlots: number;
  evenWeekSlots: number;
  totalPerCycle: number;
  subjectCount: number;
  subjects: string[];
  groupCount: number;
}

export async function getTeacherWorkload(teacherName: string): Promise<TeacherWorkloadDto> {
  const r = await fetch(`${API_BASE_URL}/teachers/workload?teacherName=${encodeURIComponent(teacherName)}`, {
    credentials: 'include',
  });
  if (!r.ok) throw new Error(await r.text() || 'Failed to load workload');
  return r.json();
}

// ── Notifications ─────────────────────────────────────────────────────────────

export interface NotificationDto {
  id: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export async function getNotifications(): Promise<NotificationDto[]> {
  const r = await fetch(`${API_BASE_URL}/notifications`, { credentials: 'include' });
  if (!r.ok) throw new Error('Failed to load notifications');
  return r.json();
}

export async function markAllNotificationsRead(): Promise<void> {
  await fetch(`${API_BASE_URL}/notifications/read-all`, { method: 'PUT', credentials: 'include' });
}

export async function deleteNotification(id: string): Promise<void> {
  await fetch(`${API_BASE_URL}/notifications/${id}`, { method: 'DELETE', credentials: 'include' });
}

// ── Cancellations ─────────────────────────────────────────────────────────────

export interface ClassCancellationDto {
  id: string;
  semesterId: number;
  groupId: number;
  date: string;
  semesterClassId: number;
  reason: string | null;
  meetingLink: string | null;
  createdAt: string;
}

export interface CreateCancellationRequest {
  semesterId: number;
  groupId: number;
  date: string;
  semesterClassId: number;
  reason?: string;
  meetingLink?: string;
}

export async function getCancellations(semesterId: number, groupId?: number, from?: string, to?: string): Promise<ClassCancellationDto[]> {
  const params = new URLSearchParams({ semesterId: String(semesterId) });
  if (groupId != null) params.set('groupId', String(groupId));
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  const r = await fetch(`${API_BASE_URL}/cancellations?${params}`, { credentials: 'include' });
  if (!r.ok) throw new Error('Failed to load cancellations');
  return r.json();
}

export async function getCancellationsByTeacher(semesterId: number, teacherName: string): Promise<ClassCancellationDto[]> {
  const params = new URLSearchParams({ semesterId: String(semesterId), teacherName });
  const r = await fetch(`${API_BASE_URL}/cancellations?${params}`, { credentials: 'include' });
  if (!r.ok) throw new Error('Failed to load cancellations');
  return r.json();
}

export async function createCancellation(req: CreateCancellationRequest): Promise<{ id: string }> {
  const r = await fetch(`${API_BASE_URL}/cancellations`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  });
  if (!r.ok) {
    const text = await r.text();
    throw new Error(text || 'Failed to create cancellation');
  }
  return r.json();
}

export async function deleteCancellation(id: string): Promise<void> {
  const r = await fetch(`${API_BASE_URL}/cancellations/${id}`, { method: 'DELETE', credentials: 'include' });
  if (!r.ok) throw new Error('Failed to delete cancellation');
}

// ── Semester Classes ──────────────────────────────────────────────────────────

export interface SemesterClassItemDto {
  id: number;
  className: string | null;
  startTime: string | null;
  endTime: string | null;
}

export async function getSemesterClasses(): Promise<SemesterClassItemDto[]> {
  const r = await fetch(`${API_BASE_URL}/semester-classes`, { credentials: 'include' });
  if (!r.ok) throw new Error('Failed to load semester classes');
  return r.json();
}

// ── Admin: Reseed ─────────────────────────────────────────────────────────────

export async function reseedDatabase(): Promise<void> {
  const r = await fetch(`${API_BASE_URL}/admin/reseed`, {
    method: 'POST',
    credentials: 'include',
  });
  if (!r.ok) {
    const text = await r.text();
    throw new Error(text || 'Помилка оновлення бази даних');
  }
}

// ── Exams ─────────────────────────────────────────────────────────────────────

export type ExamType = 'Exam' | 'Credit' | 'Consultation';

export interface ExamDto {
  id: string;
  groupTitle: string;
  subject: string;
  type: ExamType;
  date: string;
  startTime: string | null;
  endTime: string | null;
  teacherName: string | null;
  room: string | null;
  note: string | null;
  isImported: boolean;
  isEdited: boolean;
  isDeleted: boolean;
  origin: 'Manual' | 'Api' | 'Pdf';
  // Called off, but still shown to students struck through (isDeleted hides it instead)
  isCancelled: boolean;
}

export interface ExamRequest {
  groupTitle: string;
  subject: string;
  type: ExamType;
  date: string;
  startTime?: string | null;
  endTime?: string | null;
  teacherName?: string | null;
  room?: string | null;
  note?: string | null;
}

export interface ExamSyncResult {
  semestersScanned: number;
  sessionSemesterIds: number[];
  added: number;
  updated: number;
  removed: number;
  remindersSent: number;
}

/** Result of re-reading the faculty's session PDFs (credits / exams). */
export interface SessionSyncResult {
  creditRows: number;
  examRows: number;
  added: number;
  updated: number;
  removed: number;
  skippedLines: number;
  unmatchedGroups: string[];
  creditsUrl: string | null;
  examsUrl: string | null;
  warnings: string[];
  remindersSent: number;
}

export type BulkExamAction = 'Cancel' | 'Uncancel' | 'Hide' | 'Restore' | 'SetDate';

export async function getExams(group?: string): Promise<ExamDto[]> {
  const query = group ? `?group=${encodeURIComponent(group)}` : '';
  const r = await fetch(`${API_BASE_URL}/exams${query}`, { credentials: 'include' });
  if (r.status === 401) throw new Error('UNAUTHORIZED');
  if (!r.ok) throw new Error('Failed to load exams');
  return r.json();
}

export async function adminGetExams(group?: string, includeDeleted = false): Promise<ExamDto[]> {
  const params = new URLSearchParams();
  if (group) params.set('group', group);
  if (includeDeleted) params.set('includeDeleted', 'true');
  const r = await fetch(`${API_BASE_URL}/admin/exams?${params}`, { credentials: 'include' });
  if (!r.ok) throw new Error('Failed to load exams');
  return r.json();
}

async function sendExam(url: string, method: string, req: ExamRequest): Promise<ExamDto> {
  const r = await fetch(url, {
    method,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  });
  if (!r.ok) throw new Error(await r.text() || 'Помилка збереження');
  return r.json();
}

export function adminCreateExam(req: ExamRequest): Promise<ExamDto> {
  return sendExam(`${API_BASE_URL}/admin/exams`, 'POST', req);
}

export function adminUpdateExam(id: string, req: ExamRequest): Promise<ExamDto> {
  return sendExam(`${API_BASE_URL}/admin/exams/${id}`, 'PUT', req);
}

export async function adminDeleteExam(id: string): Promise<void> {
  const r = await fetch(`${API_BASE_URL}/admin/exams/${id}`, { method: 'DELETE', credentials: 'include' });
  if (!r.ok) throw new Error('Помилка видалення');
}

export async function adminRestoreExam(id: string): Promise<void> {
  const r = await fetch(`${API_BASE_URL}/admin/exams/${id}/restore`, { method: 'POST', credentials: 'include' });
  if (!r.ok) throw new Error('Помилка відновлення');
}

export async function adminSyncExams(): Promise<ExamSyncResult> {
  const r = await fetch(`${API_BASE_URL}/admin/exams/sync`, { method: 'POST', credentials: 'include' });
  if (!r.ok) throw new Error(await r.text() || 'Помилка синхронізації');
  return r.json();
}

/** Re-reads the two session PDFs published by the dean's office. */
export async function adminSyncSession(): Promise<SessionSyncResult> {
  const r = await fetch(`${API_BASE_URL}/admin/exams/sync-session`, { method: 'POST', credentials: 'include' });
  if (!r.ok) throw new Error(await r.text() || 'Помилка імпорту сесії');
  return r.json();
}

export async function adminCancelExam(id: string, reason?: string): Promise<ExamDto> {
  const r = await fetch(`${API_BASE_URL}/admin/exams/${id}/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ reason: reason ?? null }),
  });
  if (!r.ok) throw new Error(await r.text() || 'Помилка скасування');
  return r.json();
}

export async function adminUncancelExam(id: string): Promise<ExamDto> {
  const r = await fetch(`${API_BASE_URL}/admin/exams/${id}/uncancel`, { method: 'POST', credentials: 'include' });
  if (!r.ok) throw new Error(await r.text() || 'Помилка відновлення');
  return r.json();
}

export async function adminBulkExams(
  ids: string[], action: BulkExamAction, date?: string
): Promise<{ affected: number }> {
  const r = await fetch(`${API_BASE_URL}/admin/exams/bulk`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ ids, action, date: date ?? null }),
  });
  if (!r.ok) throw new Error(await r.text() || 'Помилка масової дії');
  return r.json();
}

// ── User settings ─────────────────────────────────────────────────────────────

export interface UserSettingsDto {
  showExamCountdown: boolean;
  showSessionTimeline: boolean;
  showCurrentClass: boolean;
  defaultView: 'week' | 'semester';
  theme: 'light' | 'dark' | 'system';
  scheduleTextSize: 'sm' | 'md' | 'lg';
  showTeacher: boolean;
  showRoom: boolean;
  showLessonType: boolean;
  shortTeacherNames: boolean;
  translateLessonTypes: boolean;
  scheduleFont: 'default' | 'serif' | 'rounded' | 'mono';
  subjectWeight: 'normal' | 'semibold' | 'bold';
  notifyReplacements: boolean;
  notifyCancellations: boolean;
  examReminderDays: 0 | 1 | 3 | 7;
}

export const DEFAULT_SETTINGS: UserSettingsDto = {
  showExamCountdown: true,
  showSessionTimeline: true,
  showCurrentClass: true,
  defaultView: 'week',
  theme: 'system',
  scheduleTextSize: 'md',
  showTeacher: true,
  showRoom: true,
  showLessonType: true,
  shortTeacherNames: false,
  translateLessonTypes: true,
  scheduleFont: 'default',
  subjectWeight: 'semibold',
  notifyReplacements: true,
  notifyCancellations: true,
  examReminderDays: 3,
};

export async function getMySettings(): Promise<UserSettingsDto> {
  const r = await fetch(`${API_BASE_URL}/me/settings`, { credentials: 'include' });
  if (r.status === 401) throw new Error('UNAUTHORIZED');
  if (!r.ok) throw new Error('Failed to load settings');
  return r.json();
}

export async function updateMySettings(settings: UserSettingsDto): Promise<UserSettingsDto> {
  const r = await fetch(`${API_BASE_URL}/me/settings`, {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings),
  });
  if (!r.ok) throw new Error(await r.text() || 'Помилка збереження налаштувань');
  return r.json();
}

// ── Subject aliases (user's own subject names) ───────────────────────────────

export interface SubjectAliasDto {
  subject: string;
  alias: string;
}

export async function getSubjectAliases(): Promise<SubjectAliasDto[]> {
  const r = await fetch(`${API_BASE_URL}/me/subject-aliases`, { credentials: 'include' });
  if (!r.ok) throw new Error('Failed to load subject names');
  return r.json();
}

export async function saveSubjectAliases(items: SubjectAliasDto[]): Promise<SubjectAliasDto[]> {
  const r = await fetch(`${API_BASE_URL}/me/subject-aliases`, {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(items),
  });
  if (!r.ok) throw new Error(await r.text() || 'Помилка збереження назв');
  return r.json();
}

export async function getGroupSubjects(group: string): Promise<string[]> {
  const r = await fetch(`${API_BASE_URL}/schedule/subjects?group=${encodeURIComponent(group)}`, { credentials: 'include' });
  if (!r.ok) throw new Error('Failed to load subjects');
  return r.json();
}

export function aliasMap(items: SubjectAliasDto[]): Map<string, string> {
  return new Map(items.map(i => [i.subject, i.alias]));
}

// ── Free Rooms ────────────────────────────────────────────────────────────────

export interface FreeRoomsDto {
  date: string;
  weekType: string;
  dayName: string;
  slot: { semesterClassId: number; className: string | null; startTime: string | null; endTime: string | null } | null;
  freeRooms: { id: number; name: string }[];
}

export async function getFreeRooms(date: string, semesterClassId: number): Promise<FreeRoomsDto> {
  const params = new URLSearchParams({ date, semesterClassId: String(semesterClassId) });
  const r = await fetch(`${API_BASE_URL}/rooms/free?${params}`, { credentials: 'include' });
  if (!r.ok) {
    const text = await r.text();
    throw new Error(text || 'Failed to load free rooms');
  }
  return r.json();
}

// ── Admin: schedule constructor ───────────────────────────────────────────────

export type PlanStatus = 'Draft' | 'Published' | 'Archived';

export interface SchedulePlanDto {
  id: string;
  semesterId: number;
  groupId: number;
  status: PlanStatus;
  version: number;
  slotCount: number | null;
  author: string | null;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  note: string | null;
}

export interface PlanSlotDto {
  id: string;
  day: string;
  semesterClassId: number;
  weekType: number;
  subjectForSite: string | null;
  lessonType: string | null;
  linkToMeeting: string | null;
  teacherId: number | null;
  teacherName: string | null;
  roomId: number | null;
  roomName: string | null;
}

export interface PlanSlotRequest {
  day: string;
  semesterClassId: number;
  weekType: number;
  subjectForSite: string | null;
  lessonType: string | null;
  linkToMeeting: string | null;
  teacherId: number | null;
  roomId: number | null;
}

export interface PlanConflictDto {
  kind: 'group' | 'teacher' | 'room' | 'stream';
  message: string;
  otherGroupId: number | null;
  otherGroupTitle: string | null;
  isStream: boolean;
}

export interface PlanIssueDto {
  slotId: string | null;
  kind: string;
  message: string;
}

export type PlanAuditAction =
  | 'DraftCreated' | 'SlotAdded' | 'SlotMoved' | 'SlotEdited' | 'SlotRemoved'
  | 'SlotsReplaced' | 'Published' | 'Unpublished' | 'Restored' | 'DraftDeleted';

export interface PlanAuditDto {
  id: string;
  planId: string | null;
  at: string;
  action: PlanAuditAction;
  userId: number;
  userName: string | null;
  subject: string | null;
  message: string;
}

export interface SlotSaveResult {
  slot: PlanSlotDto;
  streamWith: string[];
}

/** Thrown when the server refuses a placement; `conflicts` says why. */
export class PlanConflictError extends Error {
  conflicts: PlanConflictDto[];
  constructor(conflicts: PlanConflictDto[]) {
    super(conflicts[0]?.message || 'Конфлікт у розкладі');
    this.name = 'PlanConflictError';
    this.conflicts = conflicts;
  }
}

export interface ConstructorMetaDto {
  classes: { id: number; name: string | null; start: string | null; end: string | null }[];
  days: string[];
  groups: { id: number; title: string | null; hasDraft: boolean; isManual: boolean }[];
}

export interface PlanCardDto {
  subject: string;
  lessonType: string | null;
  teacherId: number | null;
  teacherName: string | null;
  roomId: number | null;
  roomName: string | null;
}

export interface OccupancyDto {
  day: string;
  semesterClassId: number;
  weekType: number;
  groupId: number;
  groupTitle: string | null;
  subject: string | null;
  teacherId: number | null;
  teacherName: string | null;
  roomId: number | null;
  roomName: string | null;
}

const PLANS = () => `${API_BASE_URL}/admin/schedule-plans`;
const CONSTRUCTOR = () => `${API_BASE_URL}/admin/schedule-constructor`;

async function planFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { credentials: 'include', ...init });
  if (r.status === 409) {
    const body = await r.json();
    throw new PlanConflictError(body.conflicts ?? body.errors ?? []);
  }
  if (!r.ok) throw new Error((await r.text()) || 'Помилка запиту');
  return r.status === 204 ? (undefined as T) : r.json();
}

function jsonBody(method: string, body: unknown): RequestInit {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

export function getConstructorMeta(semesterId: number): Promise<ConstructorMetaDto> {
  return planFetch(`${CONSTRUCTOR()}/meta?semesterId=${semesterId}`);
}

export function getPlanCards(semesterId: number, groupId: number, planId?: string): Promise<PlanCardDto[]> {
  const params = new URLSearchParams({ semesterId: String(semesterId), groupId: String(groupId) });
  if (planId) params.set('planId', planId);
  return planFetch(`${CONSTRUCTOR()}/cards?${params}`);
}

export function getOccupancy(semesterId: number, groupId: number): Promise<OccupancyDto[]> {
  return planFetch(`${CONSTRUCTOR()}/occupancy?semesterId=${semesterId}&groupId=${groupId}`);
}

export function getCellFreeRooms(
  semesterId: number, groupId: number, day: string, semesterClassId: number,
  weekType: number, teacherId?: number | null,
): Promise<{ id: number; name: string | null }[]> {
  const params = new URLSearchParams({
    semesterId: String(semesterId), groupId: String(groupId), day,
    semesterClassId: String(semesterClassId), weekType: String(weekType),
  });
  if (teacherId != null) params.set('teacherId', String(teacherId));
  return planFetch(`${CONSTRUCTOR()}/free-rooms?${params}`);
}

export function getSchedulePlans(semesterId: number, groupId: number): Promise<SchedulePlanDto[]> {
  return planFetch(`${PLANS()}?semesterId=${semesterId}&groupId=${groupId}`);
}

/** Change log of a group's hand-built schedule, newest first. */
export function getPlanHistory(
  semesterId: number, groupId: number, limit = 100,
): Promise<PlanAuditDto[]> {
  const params = new URLSearchParams({
    semesterId: String(semesterId), groupId: String(groupId), limit: String(limit),
  });
  return planFetch(`${PLANS()}/history?${params}`);
}

export function openSchedulePlanDraft(semesterId: number, groupId: number): Promise<SchedulePlanDto> {
  return planFetch(PLANS(), jsonBody('POST', { semesterId, groupId }));
}

export function getPlanSlots(planId: string): Promise<PlanSlotDto[]> {
  return planFetch(`${PLANS()}/${planId}/slots`);
}

export function addPlanSlot(planId: string, req: PlanSlotRequest): Promise<SlotSaveResult> {
  return planFetch(`${PLANS()}/${planId}/slots`, jsonBody('POST', req));
}

export function updatePlanSlot(planId: string, slotId: string, req: PlanSlotRequest): Promise<SlotSaveResult> {
  return planFetch(`${PLANS()}/${planId}/slots/${slotId}`, jsonBody('PUT', req));
}

/** Replaces every lesson in the draft at once — used by "clear all" and by undoing it. */
export function replacePlanSlots(planId: string, slots: PlanSlotRequest[]): Promise<PlanSlotDto[]> {
  return planFetch(`${PLANS()}/${planId}/slots`, jsonBody('PUT', slots));
}

export function deletePlanSlot(planId: string, slotId: string): Promise<void> {
  return planFetch(`${PLANS()}/${planId}/slots/${slotId}`, { method: 'DELETE' });
}

export function deleteSchedulePlan(planId: string): Promise<void> {
  return planFetch(`${PLANS()}/${planId}`, { method: 'DELETE' });
}

export function validateSchedulePlan(planId: string): Promise<{ errors: PlanIssueDto[]; warnings: PlanIssueDto[] }> {
  return planFetch(`${PLANS()}/${planId}/validate`, { method: 'POST' });
}

export function publishSchedulePlan(planId: string): Promise<SchedulePlanDto> {
  return planFetch(`${PLANS()}/${planId}/publish`, { method: 'POST' });
}

export function restoreSchedulePlan(planId: string): Promise<SchedulePlanDto> {
  return planFetch(`${PLANS()}/${planId}/restore`, { method: 'POST' });
}

export function unpublishSchedulePlan(planId: string): Promise<{ restoredSlots: number }> {
  return planFetch(`${PLANS()}/${planId}/unpublish`, { method: 'POST' });
}

export function getAllRooms(): Promise<{ id: number; name: string | null }[]> {
  return planFetch(`${API_BASE_URL}/rooms`);
}
