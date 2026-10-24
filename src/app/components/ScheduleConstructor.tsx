import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ConstructorMetaDto, OccupancyDto, PlanAuditDto, PlanCardDto, PlanConflictError, PlanIssueDto,
  PlanSlotDto, PlanSlotRequest, SchedulePlanDto, TeacherItemDto,
  addPlanSlot, deletePlanSlot, deleteSchedulePlan, getAllRooms, getCellFreeRooms,
  getConstructorMeta, getCurrentSemester, getOccupancy, getPlanCards, getPlanHistory, getPlanSlots,
  getSchedulePlans, getTeachers, openSchedulePlanDraft, publishSchedulePlan, replacePlanSlots,
  restoreSchedulePlan, unpublishSchedulePlan, updatePlanSlot, validateSchedulePlan,
} from '../utils/api';
import {
  ClassRow, ConstructorGrid, DAY_LABELS, DragPayload, GridCell, LESSON_TYPE_LABELS,
  OccupancyGrid, lessonTypeLabel,
} from './ConstructorGrid';
import {
  AlertTriangle, CheckCircle2, ChevronDown, Eraser, Grid3x3, History, Loader2, Plus, RotateCcw,
  Send, Trash2, Undo2, X,
} from 'lucide-react';

type View = 'group' | 'teacher' | 'room';
type Parity = 'odd' | 'even' | 'both';

interface Toast {
  kind: 'ok' | 'warn' | 'error';
  text: string;
}

export function ScheduleConstructor() {
  const [semesterId, setSemesterId] = useState<number | null>(null);
  const [meta, setMeta] = useState<ConstructorMetaDto | null>(null);
  const [groupId, setGroupId] = useState<number | null>(null);

  const [plans, setPlans] = useState<SchedulePlanDto[]>([]);
  const [slots, setSlots] = useState<PlanSlotDto[]>([]);
  const [cards, setCards] = useState<PlanCardDto[]>([]);
  const [occupancy, setOccupancy] = useState<OccupancyDto[]>([]);

  const [teachers, setTeachers] = useState<TeacherItemDto[]>([]);
  const [rooms, setRooms] = useState<{ id: number; name: string | null }[]>([]);

  const [parity, setParity] = useState<Parity>('both');
  const [view, setView] = useState<View>('group');
  const [peekTeacherId, setPeekTeacherId] = useState<number | null>(null);
  const [peekRoomId, setPeekRoomId] = useState<number | null>(null);

  const [selected, setSelected] = useState<DragPayload | null>(null);
  const [dragging, setDragging] = useState<DragPayload | null>(null);
  const [editing, setEditing] = useState<PlanSlotDto | null>(null);
  const [newCardOpen, setNewCardOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [audit, setAudit] = useState<PlanAuditDto[] | null>(null);

  const [issues, setIssues] = useState<{ errors: PlanIssueDto[]; warnings: PlanIssueDto[] } | null>(null);
  const [undoStack, setUndoStack] = useState<(() => Promise<void>)[]>([]);

  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<Toast | null>(null);

  const draft = plans.find(p => p.status === 'Draft') ?? null;
  const published = plans.find(p => p.status === 'Published') ?? null;
  const archived = plans.filter(p => p.status === 'Archived');
  const group = meta?.groups.find(g => g.id === groupId) ?? null;

  const classes: ClassRow[] = meta?.classes ?? [];
  const days = meta?.days.filter(d => d !== 'SUNDAY') ?? [];

  function say(kind: Toast['kind'], text: string) {
    setToast({ kind, text });
    window.setTimeout(() => setToast(null), kind === 'error' ? 8000 : 4000);
  }

  // ── loading ────────────────────────────────────────────────────────────────

  useEffect(() => {
    (async () => {
      try {
        const semester = await getCurrentSemester();
        setSemesterId(semester.id);
        const [m, t, r] = await Promise.all([
          getConstructorMeta(semester.id), getTeachers(), getAllRooms(),
        ]);
        setMeta(m);
        setTeachers(t);
        setRooms(r);
      } catch (e) {
        say('error', e instanceof Error ? e.message : 'Не вдалося завантажити дані');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const loadGroup = useCallback(async (sid: number, gid: number) => {
    setBusy(true);
    try {
      const [p, occ] = await Promise.all([getSchedulePlans(sid, gid), getOccupancy(sid, gid)]);
      setPlans(p);
      setOccupancy(occ);
      setIssues(null);
      setUndoStack([]);

      const d = p.find(x => x.status === 'Draft');
      setSlots(d ? await getPlanSlots(d.id) : []);
      setCards(await getPlanCards(sid, gid, d?.id));
    } catch (e) {
      say('error', e instanceof Error ? e.message : 'Не вдалося завантажити групу');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (semesterId != null && groupId != null) void loadGroup(semesterId, groupId);
  }, [semesterId, groupId, loadGroup]);

  async function refreshMeta() {
    if (semesterId != null) setMeta(await getConstructorMeta(semesterId));
  }

  // ── placing and moving lessons ─────────────────────────────────────────────

  const payloadOf = (slot: PlanSlotDto): DragPayload => ({
    subject: slot.subjectForSite ?? '',
    lessonType: slot.lessonType,
    teacherId: slot.teacherId,
    teacherName: slot.teacherName,
    roomId: slot.roomId,
    roomName: slot.roomName,
    linkToMeeting: slot.linkToMeeting,
    slotId: slot.id,
  });

  const requestOf = (payload: DragPayload, cell: GridCell): PlanSlotRequest => ({
    day: cell.day,
    semesterClassId: cell.semesterClassId,
    weekType: cell.weekType,
    subjectForSite: payload.subject,
    lessonType: payload.lessonType,
    linkToMeeting: payload.linkToMeeting ?? null,
    teacherId: payload.teacherId,
    roomId: payload.roomId,
  });

  const asRequests = (list: PlanSlotDto[]): PlanSlotRequest[] => list.map(s => ({
    day: s.day,
    semesterClassId: s.semesterClassId,
    weekType: s.weekType,
    subjectForSite: s.subjectForSite,
    lessonType: s.lessonType,
    linkToMeeting: s.linkToMeeting,
    teacherId: s.teacherId,
    roomId: s.roomId,
  }));

  /** Empties the grid; the draft stays, so "Назад" can put everything back in one request. */
  async function clearAll() {
    if (!draft || slots.length === 0) return;
    if (!window.confirm(
      `Прибрати всі ${slots.length} пар із чернетки? Сітка стане порожньою, ` +
      'опублікований розклад не зміниться.')) return;

    const before = asRequests(slots);
    setBusy(true);
    try {
      await replacePlanSlots(draft.id, []);
      setSlots([]);
      setIssues(null);
      pushUndo(async () => {
        const restored = await replacePlanSlots(draft.id, before);
        setSlots(restored);
      });
      say('ok', 'Сітку очищено');
    } catch (e) {
      say('error', e instanceof Error ? e.message : 'Не вдалося очистити сітку');
    } finally {
      setBusy(false);
    }
  }

  function pushUndo(action: () => Promise<void>) {
    setUndoStack(s => [...s.slice(-19), action]);
  }

  async function place(cell: GridCell) {
    const payload = dragging ?? selected;
    if (!payload || !draft) return;

    setBusy(true);
    try {
      if (payload.slotId) {
        const before = slots.find(s => s.id === payload.slotId)!;
        const { slot, streamWith } = await updatePlanSlot(draft.id, payload.slotId, requestOf(payload, cell));
        setSlots(prev => prev.map(s => (s.id === slot.id ? slot : s)));
        pushUndo(async () => {
          const back = await updatePlanSlot(draft.id, before.id, {
            day: before.day, semesterClassId: before.semesterClassId, weekType: before.weekType,
            subjectForSite: before.subjectForSite, lessonType: before.lessonType,
            linkToMeeting: before.linkToMeeting, teacherId: before.teacherId, roomId: before.roomId,
          });
          setSlots(prev => prev.map(s => (s.id === back.slot.id ? back.slot : s)));
        });
        if (streamWith.length > 0) say('ok', `Поставлено. Потокова пара разом з ${streamWith.join(', ')}.`);
      } else {
        const { slot, streamWith } = await addPlanSlot(draft.id, requestOf(payload, cell));
        setSlots(prev => [...prev, slot]);
        pushUndo(async () => {
          await deletePlanSlot(draft.id, slot.id);
          setSlots(prev => prev.filter(s => s.id !== slot.id));
        });
        if (streamWith.length > 0) say('ok', `Поставлено. Потокова пара разом з ${streamWith.join(', ')}.`);
      }
      setIssues(null);
    } catch (e) {
      if (e instanceof PlanConflictError) say('error', e.conflicts.map(c => c.message).join(' '));
      else say('error', e instanceof Error ? e.message : 'Не вдалося поставити пару');
    } finally {
      setBusy(false);
      setSelected(null);
      setDragging(null);
    }
  }

  async function removeSlot(slot: PlanSlotDto) {
    if (!draft) return;
    setBusy(true);
    try {
      await deletePlanSlot(draft.id, slot.id);
      setSlots(prev => prev.filter(s => s.id !== slot.id));
      pushUndo(async () => {
        const { slot: back } = await addPlanSlot(draft.id, {
          day: slot.day, semesterClassId: slot.semesterClassId, weekType: slot.weekType,
          subjectForSite: slot.subjectForSite, lessonType: slot.lessonType,
          linkToMeeting: slot.linkToMeeting, teacherId: slot.teacherId, roomId: slot.roomId,
        });
        setSlots(prev => [...prev, back]);
      });
      setIssues(null);
    } catch (e) {
      say('error', e instanceof Error ? e.message : 'Не вдалося зняти пару');
    } finally {
      setBusy(false);
    }
  }

  async function undo() {
    const action = undoStack[undoStack.length - 1];
    if (!action) return;
    setBusy(true);
    try {
      await action();
      setUndoStack(s => s.slice(0, -1));
      setIssues(null);
    } catch (e) {
      say('error', e instanceof Error ? e.message : 'Не вдалося скасувати');
    } finally {
      setBusy(false);
    }
  }

  async function saveEdited(req: PlanSlotRequest) {
    if (!draft || !editing) return;
    setBusy(true);
    try {
      const { slot } = await updatePlanSlot(draft.id, editing.id, req);
      setSlots(prev => prev.map(s => (s.id === slot.id ? slot : s)));
      setEditing(null);
      setIssues(null);
    } catch (e) {
      if (e instanceof PlanConflictError) say('error', e.conflicts.map(c => c.message).join(' '));
      else say('error', e instanceof Error ? e.message : 'Не вдалося зберегти');
    } finally {
      setBusy(false);
    }
  }

  // ── plan lifecycle ─────────────────────────────────────────────────────────

  async function openHistory() {
    setHistoryOpen(true);
    if (semesterId == null || groupId == null) return;
    try {
      setAudit(await getPlanHistory(semesterId, groupId, 200));
    } catch (e) {
      setAudit([]);
      say('error', e instanceof Error ? e.message : 'Не вдалося завантажити журнал змін');
    }
  }

  async function openDraft() {
    if (semesterId == null || groupId == null) return;
    setBusy(true);
    try {
      await openSchedulePlanDraft(semesterId, groupId);
      await loadGroup(semesterId, groupId);
      await refreshMeta();
      say('ok', 'Чернетку відкрито — це копія поточного розкладу групи');
    } catch (e) {
      say('error', e instanceof Error ? e.message : 'Не вдалося відкрити чернетку');
    } finally {
      setBusy(false);
    }
  }

  async function check() {
    if (!draft) return;
    setBusy(true);
    try {
      const result = await validateSchedulePlan(draft.id);
      setIssues(result);
      say(result.errors.length > 0 ? 'error' : 'ok',
        result.errors.length > 0
          ? `${result.errors.length} конфліктів — публікація неможлива`
          : `Конфліктів немає${result.warnings.length ? `, ${result.warnings.length} попереджень` : ''}`);
    } catch (e) {
      say('error', e instanceof Error ? e.message : 'Не вдалося перевірити план');
    } finally {
      setBusy(false);
    }
  }

  async function publish() {
    if (!draft || semesterId == null || groupId == null) return;
    if (!window.confirm(
      `Опублікувати розклад групи ${group?.title}? Студенти побачать його відразу, ` +
      'а імпорт із сайту ФМІ більше не змінюватиме розклад цієї групи.')) return;

    setBusy(true);
    try {
      await publishSchedulePlan(draft.id);
      await loadGroup(semesterId, groupId);
      await refreshMeta();
      say('ok', 'Розклад опубліковано, групі надіслано сповіщення');
    } catch (e) {
      if (e instanceof PlanConflictError) {
        setIssues({ errors: e.conflicts.map(c => ({ slotId: null, kind: c.kind, message: c.message })), warnings: [] });
        say('error', 'Публікацію зупинено: у плані є конфлікти');
      } else {
        say('error', e instanceof Error ? e.message : 'Не вдалося опублікувати');
      }
    } finally {
      setBusy(false);
    }
  }

  async function dropDraft() {
    if (!draft || semesterId == null || groupId == null) return;
    if (!window.confirm('Видалити чернетку? Усі незбережені зміни зникнуть.')) return;
    setBusy(true);
    try {
      await deleteSchedulePlan(draft.id);
      await loadGroup(semesterId, groupId);
      await refreshMeta();
      say('ok', 'Чернетку видалено');
    } catch (e) {
      say('error', e instanceof Error ? e.message : 'Не вдалося видалити чернетку');
    } finally {
      setBusy(false);
    }
  }

  async function backToImport() {
    if (!published || semesterId == null || groupId == null) return;
    if (!window.confirm(
      `Повернути групу ${group?.title} на автоматичний розклад із сайту ФМІ? ` +
      'Ручний розклад буде знято, а імпортований — повернено.')) return;

    setBusy(true);
    try {
      const res = await unpublishSchedulePlan(published.id);
      await loadGroup(semesterId, groupId);
      await refreshMeta();
      say('ok', `Групу повернено імпорту: ${res.restoredSlots} пар`);
    } catch (e) {
      say('error', e instanceof Error ? e.message : 'Не вдалося повернути групу імпорту');
    } finally {
      setBusy(false);
    }
  }

  async function restore(plan: SchedulePlanDto) {
    if (semesterId == null || groupId == null) return;
    if (!window.confirm(
      `Відновити версію ${plan.version} як чернетку? Поточна чернетка буде замінена.`)) return;

    setBusy(true);
    try {
      await restoreSchedulePlan(plan.id);
      await loadGroup(semesterId, groupId);
      setHistoryOpen(false);
      say('ok', `Версію ${plan.version} відновлено як чернетку — перевірте і опублікуйте`);
    } catch (e) {
      say('error', e instanceof Error ? e.message : 'Не вдалося відновити версію');
    } finally {
      setBusy(false);
    }
  }

  // ── derived ────────────────────────────────────────────────────────────────

  const placedCount = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of slots) {
      const key = `${s.subjectForSite}|${s.lessonType}|${s.teacherId}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [slots]);

  const issueSlotIds = useMemo(
    () => new Set((issues?.errors ?? []).map(e => e.slotId).filter((x): x is string => !!x)),
    [issues]);

  /** Own lessons shown as occupancy rows, so teacher and room views include this group. */
  const ownAsOccupancy = useMemo<OccupancyDto[]>(() => slots.map(s => ({
    day: s.day, semesterClassId: s.semesterClassId, weekType: s.weekType,
    groupId: groupId ?? 0, groupTitle: group?.title ?? null, subject: s.subjectForSite,
    teacherId: s.teacherId, teacherName: s.teacherName, roomId: s.roomId, roomName: s.roomName,
  })), [slots, groupId, group]);

  const peekEntries = useMemo(() => {
    const all = [...occupancy, ...ownAsOccupancy];
    if (view === 'teacher') return all.filter(e => e.teacherId === peekTeacherId);
    if (view === 'room') return all.filter(e => e.roomId === peekRoomId);
    return [];
  }, [view, occupancy, ownAsOccupancy, peekTeacherId, peekRoomId]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-gray-500">
        <Loader2 size={16} className="animate-spin" /> Завантаження…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* group picker and plan state */}
      <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-sm text-gray-600">Група</label>
          <div className="relative">
            <select
              value={groupId ?? ''}
              onChange={e => setGroupId(e.target.value ? Number(e.target.value) : null)}
              className="appearance-none pl-3 pr-8 py-2 text-sm bg-white border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-200"
            >
              <option value="">— виберіть групу —</option>
              {meta?.groups.map(g => (
                <option key={g.id} value={g.id}>
                  {g.title}
                  {g.isManual ? ' · ручний' : ''}
                  {g.hasDraft ? ' · чернетка' : ''}
                </option>
              ))}
            </select>
            <ChevronDown size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
          </div>

          {group && (
            <span className={`text-xs font-medium px-2 py-1 rounded-full ${
              published ? 'bg-violet-100 text-violet-700' : 'bg-gray-100 text-gray-600'
            }`}>
              {published ? `Ручний розклад, версія ${published.version}` : 'Розклад із сайту ФМІ'}
            </span>
          )}

          {busy && <Loader2 size={14} className="animate-spin text-indigo-600" />}

          <div className="flex-1" />

          {group && (
            <button
              onClick={openHistory}
              className="flex items-center gap-1.5 px-3 py-2 text-sm text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors"
            >
              <History size={14} /> Історія{archived.length > 0 ? ` (${archived.length})` : ''}
            </button>
          )}

          {published && !draft && (
            <button
              onClick={backToImport}
              className="px-3 py-2 text-sm text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors"
            >
              Повернути імпорту
            </button>
          )}
        </div>

        {group && !draft && (
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              onClick={openDraft}
              disabled={busy}
              className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50 transition-colors"
            >
              Відкрити чернетку
            </button>
            <p className="text-xs text-gray-500">
              Чернетка почнеться як копія поточного розкладу групи. Студенти її не бачать,
              доки ви не натиснете «Опублікувати».
            </p>
          </div>
        )}

        {draft && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-xs font-medium px-2 py-1 rounded-full bg-amber-100 text-amber-700">
              Чернетка v{draft.version} · {slots.length} пар
            </span>
            <button
              onClick={check}
              disabled={busy}
              className="flex items-center gap-1.5 px-3 py-2 text-sm bg-gray-100 text-gray-700 font-medium rounded-lg hover:bg-gray-200 disabled:opacity-50 transition-colors"
            >
              <CheckCircle2 size={14} /> Перевірити
            </button>
            <button
              onClick={publish}
              disabled={busy}
              className="flex items-center gap-1.5 px-3 py-2 text-sm bg-emerald-600 text-white font-medium rounded-lg hover:bg-emerald-700 disabled:opacity-50 transition-colors"
            >
              <Send size={14} /> Опублікувати
            </button>
            <button
              onClick={undo}
              disabled={busy || undoStack.length === 0}
              title="Скасувати останню дію"
              className="flex items-center gap-1.5 px-3 py-2 text-sm bg-gray-100 text-gray-700 font-medium rounded-lg hover:bg-gray-200 disabled:opacity-40 transition-colors"
            >
              <Undo2 size={14} /> Назад{undoStack.length > 0 ? ` (${undoStack.length})` : ''}
            </button>
            <button
              onClick={clearAll}
              disabled={busy || slots.length === 0}
              title="Прибрати всі пари з сітки"
              className="flex items-center gap-1.5 px-3 py-2 text-sm bg-gray-100 text-gray-700 font-medium rounded-lg hover:bg-gray-200 disabled:opacity-40 transition-colors"
            >
              <Eraser size={14} /> Очистити все
            </button>
            <button
              onClick={dropDraft}
              disabled={busy}
              className="flex items-center gap-1.5 px-3 py-2 text-sm text-red-600 hover:bg-red-50 font-medium rounded-lg disabled:opacity-50 transition-colors"
            >
              <Trash2 size={14} /> Видалити чернетку
            </button>
          </div>
        )}
      </div>

      {toast && (
        <div className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${
          toast.kind === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
          : toast.kind === 'warn' ? 'bg-amber-50 border-amber-200 text-amber-700'
          : 'bg-red-50 border-red-200 text-red-700'
        }`}>
          {toast.kind === 'ok' ? <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
            : <AlertTriangle size={16} className="mt-0.5 shrink-0" />}
          <span>{toast.text}</span>
          <button onClick={() => setToast(null)} className="ml-auto opacity-60 hover:opacity-100">
            <X size={14} />
          </button>
        </div>
      )}

      {issues && (issues.errors.length > 0 || issues.warnings.length > 0) && (
        <IssuesPanel issues={issues} onClose={() => setIssues(null)} />
      )}

      {group && (
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <div className="flex rounded-lg bg-gray-100 p-0.5">
              {([['group', 'По групі'], ['teacher', 'По викладачу'], ['room', 'По аудиторії']] as const)
                .map(([key, label]) => (
                  <button
                    key={key}
                    onClick={() => setView(key)}
                    className={`px-3 py-1.5 text-sm font-medium rounded-md transition-colors ${
                      view === key ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'
                    }`}
                  >
                    {label}
                  </button>
                ))}
            </div>

            <div className="flex rounded-lg bg-gray-100 p-0.5">
              {([['odd', 'Непарний'], ['even', 'Парний'], ['both', 'Обидва']] as const).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setParity(key)}
                  className={`px-3 py-1.5 text-sm font-medium rounded-md transition-colors ${
                    parity === key ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {view === 'teacher' && (
              <select
                value={peekTeacherId ?? ''}
                onChange={e => setPeekTeacherId(e.target.value ? Number(e.target.value) : null)}
                className="px-3 py-1.5 text-sm bg-white border border-gray-200 rounded-lg max-w-[260px]"
              >
                <option value="">— виберіть викладача —</option>
                {teachers.map(t => (
                  <option key={t.teacherId.value} value={t.teacherId.value}>
                    {t.surname} {t.name} {t.patronymic}
                  </option>
                ))}
              </select>
            )}

            {view === 'room' && (
              <select
                value={peekRoomId ?? ''}
                onChange={e => setPeekRoomId(e.target.value ? Number(e.target.value) : null)}
                className="px-3 py-1.5 text-sm bg-white border border-gray-200 rounded-lg max-w-[260px]"
              >
                <option value="">— виберіть аудиторію —</option>
                {rooms.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            )}
          </div>

          {view === 'group' ? (
            <div className="flex flex-col lg:flex-row gap-4">
              {draft && (
                <CardPalette
                  cards={cards}
                  placedCount={placedCount}
                  selected={selected}
                  onSelect={card => setSelected(selected?.subject === card.subject
                    && selected?.lessonType === card.lessonType
                    && selected?.teacherId === card.teacherId ? null : cardPayload(card))}
                  onDragStart={card => setDragging(cardPayload(card))}
                  onDragEnd={() => setDragging(null)}
                  onNewCard={() => setNewCardOpen(true)}
                />
              )}

              <div className="flex-1 min-w-0">
                {selected && (
                  <div className="mb-2 flex items-center gap-2 text-xs text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg px-3 py-2">
                    <Grid3x3 size={14} />
                    Вибрано «{selected.subject}» — натисніть на вільну клітинку, щоб поставити
                    <button onClick={() => setSelected(null)} className="ml-auto opacity-70 hover:opacity-100">
                      <X size={14} />
                    </button>
                  </div>
                )}

                <ConstructorGrid
                  classes={classes}
                  days={days}
                  parity={parity}
                  slots={slots}
                  occupancy={occupancy}
                  dragging={dragging ?? selected}
                  readOnly={!draft}
                  issueSlotIds={issueSlotIds}
                  onPlace={place}
                  onDragStartSlot={slot => setDragging(payloadOf(slot))}
                  onDragEnd={() => setDragging(null)}
                  onRemoveSlot={removeSlot}
                  onEditSlot={setEditing}
                />

                <Legend />
              </div>
            </div>
          ) : (view === 'teacher' && peekTeacherId == null) || (view === 'room' && peekRoomId == null) ? (
            <p className="text-sm text-gray-500">Виберіть, чий тиждень показати.</p>
          ) : (
            <OccupancyGrid classes={classes} days={days} parity={parity} entries={peekEntries} />
          )}
        </div>
      )}

      {editing && draft && (
        <SlotEditor
          slot={editing}
          semesterId={semesterId!}
          groupId={groupId!}
          teachers={teachers}
          rooms={rooms}
          busy={busy}
          onClose={() => setEditing(null)}
          onSave={saveEdited}
        />
      )}

      {newCardOpen && (
        <NewCardDialog
          teachers={teachers}
          rooms={rooms}
          onClose={() => setNewCardOpen(false)}
          onCreate={card => {
            setCards(prev => [...prev, card]);
            setSelected(cardPayload(card));
            setNewCardOpen(false);
            say('ok', 'Картку додано — натисніть на клітинку, щоб поставити пару');
          }}
        />
      )}

      {historyOpen && (
        <HistoryDialog
          plans={archived}
          audit={audit}
          onClose={() => setHistoryOpen(false)}
          onRestore={restore}
        />
      )}
    </div>
  );
}

function cardPayload(card: PlanCardDto): DragPayload {
  return {
    subject: card.subject,
    lessonType: card.lessonType,
    teacherId: card.teacherId,
    teacherName: card.teacherName,
    roomId: card.roomId,
    roomName: card.roomName,
  };
}

// ── palette ──────────────────────────────────────────────────────────────────

function CardPalette({
  cards, placedCount, selected, onSelect, onDragStart, onDragEnd, onNewCard,
}: {
  cards: PlanCardDto[];
  placedCount: Map<string, number>;
  selected: DragPayload | null;
  onSelect: (card: PlanCardDto) => void;
  onDragStart: (card: PlanCardDto) => void;
  onDragEnd: () => void;
  onNewCard: () => void;
}) {
  return (
    <div className="lg:w-64 shrink-0 space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-gray-800">Картки занять</h3>
        <button
          onClick={onNewCard}
          title="Створити картку вручну"
          className="flex items-center gap-1 text-xs text-indigo-600 hover:text-indigo-700"
        >
          <Plus size={12} /> Нова
        </button>
      </div>

      {/* on a phone the palette must not push the grid off the screen */}
      <div className="space-y-1.5 max-h-56 lg:max-h-[620px] overflow-y-auto pr-0.5">
        {cards.length === 0 && (
          <p className="text-xs text-gray-500">
            Для цієї групи немає відомих занять. Створіть картку вручну.
          </p>
        )}

        {cards.map((card, i) => {
          const key = `${card.subject}|${card.lessonType}|${card.teacherId}`;
          const count = placedCount.get(key) ?? 0;
          const isSelected = selected?.subject === card.subject
            && selected?.lessonType === card.lessonType
            && selected?.teacherId === card.teacherId;

          return (
            <div
              key={`${key}-${i}`}
              draggable
              onDragStart={() => onDragStart(card)}
              onDragEnd={onDragEnd}
              onClick={() => onSelect(card)}
              className={`rounded-lg border p-2 cursor-grab active:cursor-grabbing transition-colors ${
                isSelected
                  ? 'bg-indigo-50 border-indigo-400 ring-2 ring-indigo-200'
                  : 'bg-white border-gray-200 hover:border-gray-300'
              }`}
            >
              <div className="flex items-start gap-1.5">
                <span className="text-xs font-semibold text-gray-900 leading-tight line-clamp-2">
                  {card.subject}
                </span>
                {count > 0 && (
                  <span className="ml-auto shrink-0 text-[10px] font-semibold text-gray-500 bg-gray-100 rounded px-1">
                    {count}
                  </span>
                )}
              </div>
              <div className="text-[10px] text-gray-500 mt-0.5">
                {lessonTypeLabel(card.lessonType)}
                {card.roomName ? ` · ${card.roomName}` : ''}
              </div>
              <div className="text-[10px] text-gray-400 truncate">{card.teacherName}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Legend() {
  const items = [
    ['bg-emerald-50 border-emerald-300', 'можна поставити'],
    ['bg-sky-50 border-sky-300', 'потокова пара'],
    ['bg-amber-50 border-amber-300', 'можна, але є попередження'],
    ['bg-red-50 border-red-300', 'конфлікт'],
  ];
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3 text-[11px] text-gray-500">
      {items.map(([cls, label]) => (
        <span key={label} className="flex items-center gap-1.5">
          <span className={`inline-block w-3 h-3 rounded border ${cls}`} />
          {label}
        </span>
      ))}
      <span className="text-gray-400">
        Підсвічування з'являється, коли ви тягнете або вибираєте картку
      </span>
    </div>
  );
}

// ── panels and dialogs ───────────────────────────────────────────────────────

function IssuesPanel({
  issues, onClose,
}: {
  issues: { errors: PlanIssueDto[]; warnings: PlanIssueDto[] };
  onClose: () => void;
}) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-gray-800">Результат перевірки</h3>
        <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={16} /></button>
      </div>

      {issues.errors.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs font-semibold text-red-600">
            Конфлікти ({issues.errors.length}) — поки їх не виправити, опублікувати не вийде
          </p>
          <ul className="space-y-1">
            {issues.errors.map((e, i) => (
              <li key={i} className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-2 py-1">
                {e.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      {issues.warnings.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs font-semibold text-amber-600">
            Попередження ({issues.warnings.length}) — публікації не блокують
          </p>
          <ul className="space-y-1 max-h-48 overflow-y-auto">
            {issues.warnings.map((w, i) => (
              <li key={i} className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1">
                {w.message}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Modal({ title, onClose, children }: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
      <div className="bg-white rounded-xl border border-gray-200 w-full max-w-md max-h-[85vh] overflow-y-auto">
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200">
          <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={16} /></button>
        </div>
        <div className="p-4 space-y-3">{children}</div>
      </div>
    </div>
  );
}

const FIELD = 'w-full px-3 py-2 text-sm bg-white border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-200';
const LABEL = 'block text-xs font-medium text-gray-600 mb-1';

function SlotEditor({
  slot, semesterId, groupId, teachers, rooms, busy, onClose, onSave,
}: {
  slot: PlanSlotDto;
  semesterId: number;
  groupId: number;
  teachers: TeacherItemDto[];
  rooms: { id: number; name: string | null }[];
  busy: boolean;
  onClose: () => void;
  onSave: (req: PlanSlotRequest) => void;
}) {
  const [subject, setSubject] = useState(slot.subjectForSite ?? '');
  const [lessonType, setLessonType] = useState(slot.lessonType ?? '');
  const [teacherId, setTeacherId] = useState<number | null>(slot.teacherId);
  const [roomId, setRoomId] = useState<number | null>(slot.roomId);
  const [link, setLink] = useState(slot.linkToMeeting ?? '');
  const [freeRooms, setFreeRooms] = useState<{ id: number; name: string | null }[] | null>(null);
  const [onlyFree, setOnlyFree] = useState(true);

  useEffect(() => {
    getCellFreeRooms(semesterId, groupId, slot.day, slot.semesterClassId, slot.weekType, teacherId)
      .then(setFreeRooms)
      .catch(() => setFreeRooms(null));
  }, [semesterId, groupId, slot.day, slot.semesterClassId, slot.weekType, teacherId]);

  const roomOptions = onlyFree && freeRooms ? freeRooms : rooms;
  const currentRoomMissing = roomId != null && !roomOptions.some(r => r.id === roomId);

  return (
    <Modal title="Пара в розкладі" onClose={onClose}>
      <p className="text-xs text-gray-500">
        {DAY_LABELS[slot.day] ?? slot.day} · пара {slot.semesterClassId} ·{' '}
        {slot.weekType === 1 ? 'непарний тиждень' : 'парний тиждень'}
      </p>

      <div>
        <label className={LABEL}>Предмет</label>
        <input value={subject} onChange={e => setSubject(e.target.value)} className={FIELD} />
      </div>

      <div>
        <label className={LABEL}>Тип заняття</label>
        <select value={lessonType} onChange={e => setLessonType(e.target.value)} className={FIELD}>
          <option value="">—</option>
          {Object.entries(LESSON_TYPE_LABELS).map(([key, label]) => (
            <option key={key} value={key}>{label}</option>
          ))}
        </select>
      </div>

      <div>
        <label className={LABEL}>Викладач</label>
        <select
          value={teacherId ?? ''}
          onChange={e => setTeacherId(e.target.value ? Number(e.target.value) : null)}
          className={FIELD}
        >
          <option value="">—</option>
          {teachers.map(t => (
            <option key={t.teacherId.value} value={t.teacherId.value}>
              {t.surname} {t.name} {t.patronymic}
            </option>
          ))}
        </select>
      </div>

      <div>
        <div className="flex items-center justify-between mb-1">
          <label className={LABEL + ' mb-0'}>Аудиторія</label>
          <label className="flex items-center gap-1.5 text-xs text-gray-500">
            <input
              type="checkbox"
              checked={onlyFree}
              onChange={e => setOnlyFree(e.target.checked)}
              className="rounded border-gray-300"
            />
            лише вільні{freeRooms ? ` (${freeRooms.length})` : ''}
          </label>
        </div>
        <select
          value={roomId ?? ''}
          onChange={e => setRoomId(e.target.value ? Number(e.target.value) : null)}
          className={FIELD}
        >
          <option value="">—</option>
          {currentRoomMissing && (
            <option value={roomId!}>{slot.roomName} (зайнята іншою групою)</option>
          )}
          {roomOptions.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
      </div>

      <div>
        <label className={LABEL}>Посилання на зустріч</label>
        <input
          value={link}
          onChange={e => setLink(e.target.value)}
          placeholder="https://…"
          className={FIELD}
        />
      </div>

      <div className="flex gap-2 pt-1">
        <button
          onClick={() => onSave({
            day: slot.day,
            semesterClassId: slot.semesterClassId,
            weekType: slot.weekType,
            subjectForSite: subject.trim() || null,
            lessonType: lessonType || null,
            linkToMeeting: link.trim() || null,
            teacherId,
            roomId,
          })}
          disabled={busy || !subject.trim()}
          className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50 transition-colors"
        >
          Зберегти
        </button>
        <button
          onClick={onClose}
          className="px-4 py-2 bg-gray-100 text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-200 transition-colors"
        >
          Скасувати
        </button>
      </div>
    </Modal>
  );
}

function NewCardDialog({
  teachers, rooms, onClose, onCreate,
}: {
  teachers: TeacherItemDto[];
  rooms: { id: number; name: string | null }[];
  onClose: () => void;
  onCreate: (card: PlanCardDto) => void;
}) {
  const [subject, setSubject] = useState('');
  const [lessonType, setLessonType] = useState('LECTURE');
  const [teacherId, setTeacherId] = useState<number | null>(null);
  const [roomId, setRoomId] = useState<number | null>(null);

  const teacher = teachers.find(t => t.teacherId.value === teacherId);
  const room = rooms.find(r => r.id === roomId);

  return (
    <Modal title="Нова картка заняття" onClose={onClose}>
      <p className="text-xs text-gray-500">
        Картка — це предмет, тип заняття і викладач. Поставити її в сітку можна скільки разів,
        скільки пар на тиждень потрібно.
      </p>

      <div>
        <label className={LABEL}>Предмет</label>
        <input
          value={subject}
          onChange={e => setSubject(e.target.value)}
          placeholder="Назва як у розкладі"
          className={FIELD}
        />
      </div>

      <div>
        <label className={LABEL}>Тип заняття</label>
        <select value={lessonType} onChange={e => setLessonType(e.target.value)} className={FIELD}>
          {Object.entries(LESSON_TYPE_LABELS).map(([key, label]) => (
            <option key={key} value={key}>{label}</option>
          ))}
        </select>
      </div>

      <div>
        <label className={LABEL}>Викладач</label>
        <select
          value={teacherId ?? ''}
          onChange={e => setTeacherId(e.target.value ? Number(e.target.value) : null)}
          className={FIELD}
        >
          <option value="">—</option>
          {teachers.map(t => (
            <option key={t.teacherId.value} value={t.teacherId.value}>
              {t.surname} {t.name} {t.patronymic}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className={LABEL}>Аудиторія за замовчуванням</label>
        <select
          value={roomId ?? ''}
          onChange={e => setRoomId(e.target.value ? Number(e.target.value) : null)}
          className={FIELD}
        >
          <option value="">—</option>
          {rooms.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
      </div>

      <div className="flex gap-2 pt-1">
        <button
          onClick={() => onCreate({
            subject: subject.trim(),
            lessonType,
            teacherId,
            teacherName: teacher ? `${teacher.surname} ${teacher.name} ${teacher.patronymic}`.trim() : null,
            roomId,
            roomName: room?.name ?? null,
          })}
          disabled={!subject.trim()}
          className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50 transition-colors"
        >
          Додати картку
        </button>
        <button
          onClick={onClose}
          className="px-4 py-2 bg-gray-100 text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-200 transition-colors"
        >
          Скасувати
        </button>
      </div>
    </Modal>
  );
}

const AUDIT_LABELS: Record<PlanAuditDto['action'], string> = {
  DraftCreated: 'Чернетка',
  SlotAdded: 'Додано',
  SlotMoved: 'Перенесено',
  SlotEdited: 'Змінено',
  SlotRemoved: 'Прибрано',
  SlotsReplaced: 'Масова зміна',
  Published: 'Публікація',
  Unpublished: 'Знято',
  Restored: 'Відновлено',
  DraftDeleted: 'Видалено',
};

const AUDIT_TONES: Record<PlanAuditDto['action'], string> = {
  DraftCreated: 'bg-gray-100 text-gray-600',
  SlotAdded: 'bg-emerald-100 text-emerald-700',
  SlotMoved: 'bg-indigo-100 text-indigo-700',
  SlotEdited: 'bg-indigo-100 text-indigo-700',
  SlotRemoved: 'bg-rose-100 text-rose-700',
  SlotsReplaced: 'bg-amber-100 text-amber-700',
  Published: 'bg-violet-100 text-violet-700',
  Unpublished: 'bg-amber-100 text-amber-700',
  Restored: 'bg-gray-100 text-gray-600',
  DraftDeleted: 'bg-rose-100 text-rose-700',
};

function HistoryDialog({
  plans, audit, onClose, onRestore,
}: {
  plans: SchedulePlanDto[];
  audit: PlanAuditDto[] | null;
  onClose: () => void;
  onRestore: (plan: SchedulePlanDto) => void;
}) {
  const [tab, setTab] = useState<'versions' | 'log'>('versions');

  return (
    <Modal title="Історія розкладу групи" onClose={onClose}>
      <div className="flex gap-1 mb-4 p-1 bg-gray-100 rounded-lg">
        {([['versions', `Версії${plans.length > 0 ? ` (${plans.length})` : ''}`],
           ['log', 'Журнал змін']] as const).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`flex-1 px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
              tab === key ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'log' && <AuditLog entries={audit} />}

      {tab === 'versions' && plans.length === 0 && (
        <p className="text-sm text-gray-500">Архівних версій ще немає.</p>
      )}

      <ul className={`space-y-2 ${tab === 'versions' ? '' : 'hidden'}`}>
        {plans.map(p => (
          <li key={p.id} className="flex items-center gap-3 border border-gray-200 rounded-lg p-3">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-gray-900">Версія {p.version}</div>
              <div className="text-xs text-gray-500">
                {p.slotCount ?? 0} пар
                {p.publishedAt ? ` · опубліковано ${new Date(p.publishedAt).toLocaleDateString('uk-UA')}` : ''}
                {p.author ? ` · ${p.author}` : ''}
              </div>
              {p.note && <div className="text-xs text-gray-400">{p.note}</div>}
            </div>
            <button
              onClick={() => onRestore(p)}
              className="ml-auto shrink-0 flex items-center gap-1.5 px-3 py-1.5 text-xs bg-gray-100 text-gray-700 font-medium rounded-lg hover:bg-gray-200 transition-colors"
            >
              <RotateCcw size={12} /> Відновити
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

/** Who moved what and when, newest first. Entries are already worded by the server. */
function AuditLog({ entries }: { entries: PlanAuditDto[] | null }) {
  if (entries === null) {
    return (
      <div className="flex items-center gap-2 text-sm text-gray-500">
        <Loader2 size={14} className="animate-spin" /> Завантаження…
      </div>
    );
  }

  if (entries.length === 0) {
    return (
      <p className="text-sm text-gray-500">
        Журнал порожній — цю групу ще ніхто не правив у конструкторі.
      </p>
    );
  }

  return (
    <ol className="space-y-2">
      {entries.map(e => (
        <li key={e.id} className="border border-gray-200 rounded-lg p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${AUDIT_TONES[e.action]}`}>
              {AUDIT_LABELS[e.action] ?? e.action}
            </span>
            <span className="text-xs text-gray-500">
              {new Date(e.at).toLocaleString('uk-UA', {
                day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
              })}
            </span>
            <span className="text-xs text-gray-400">· {e.userName ?? `користувач #${e.userId}`}</span>
          </div>
          <p className="mt-1 text-sm text-gray-800">{e.message}</p>
        </li>
      ))}
    </ol>
  );
}
