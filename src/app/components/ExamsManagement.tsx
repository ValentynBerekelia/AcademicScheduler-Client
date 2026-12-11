import { useState, useEffect, useCallback, useMemo, FormEvent } from 'react';
import {
  Plus, RefreshCw, Pencil, Trash2, RotateCcw, X, Loader2, CloudDownload, FileText, Ban, Undo2, CalendarClock, Search,
} from 'lucide-react';
import {
  ExamDto, ExamRequest, ExamType, ExamSyncResult, SessionSyncResult, BulkExamAction, GroupItemDto,
  adminGetExams, adminCreateExam, adminUpdateExam, adminDeleteExam, adminRestoreExam, adminSyncExams,
  adminSyncSession, adminCancelExam, adminUncancelExam, adminBulkExams, getGroups,
} from '../utils/api';
import { EXAM_TYPE_LABELS, EXAM_TYPE_BADGE } from './ExamWidgets';

const EMPTY_FORM: ExamRequest = {
  groupTitle: '',
  subject: '',
  type: 'Exam',
  date: '',
  startTime: '',
  endTime: '',
  teacherName: '',
  room: '',
  note: '',
};

function toForm(e: ExamDto): ExamRequest {
  return {
    groupTitle: e.groupTitle,
    subject: e.subject,
    type: e.type,
    date: e.date,
    startTime: e.startTime ?? '',
    endTime: e.endTime ?? '',
    teacherName: e.teacherName ?? '',
    room: e.room ?? '',
    note: e.note ?? '',
  };
}

function SourceBadge({ exam }: { exam: ExamDto }) {
  if (exam.isDeleted) return <span className="text-[11px] px-1.5 py-0.5 rounded bg-gray-200 text-gray-600">приховано</span>;
  if (exam.origin === 'Manual') return <span className="text-[11px] px-1.5 py-0.5 rounded bg-blue-50 text-blue-700">вручну</span>;
  const source = exam.origin === 'Pdf' ? 'PDF деканату' : 'fmi-schedule';
  if (exam.isEdited) return <span className="text-[11px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-700">{source}, змінено</span>;
  return <span className="text-[11px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">{source}</span>;
}

type TypeFilter = 'all' | ExamType;

export function ExamsManagement() {
  const [exams, setExams] = useState<ExamDto[]>([]);
  const [groups, setGroups] = useState<GroupItemDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Filters — the group one is applied by the server, the rest here, over the loaded list
  const [groupFilter, setGroupFilter] = useState('');
  const [showDeleted, setShowDeleted] = useState(false);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [search, setSearch] = useState('');

  const [form, setForm] = useState<ExamRequest | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<ExamSyncResult | null>(null);
  const [sessionSyncing, setSessionSyncing] = useState(false);
  const [sessionResult, setSessionResult] = useState<SessionSyncResult | null>(null);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkDate, setBulkDate] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setExams(await adminGetExams(groupFilter || undefined, showDeleted));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Помилка завантаження');
    } finally {
      setLoading(false);
    }
  }, [groupFilter, showDeleted]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { getGroups().then(setGroups).catch(() => {}); }, []);
  // A row that left the current filter must not stay selected invisibly
  useEffect(() => { setSelected(new Set()); }, [groupFilter, showDeleted, typeFilter, dateFrom, dateTo, search]);

  // Session groups (e.g. «606(з)») are not in the main schedule, so merge both lists
  const groupOptions = [...new Set([...groups.map(g => g.title), ...exams.map(e => e.groupTitle)])]
    .sort((a, b) => a.localeCompare(b, 'uk'));

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return exams.filter(e => {
      if (typeFilter !== 'all' && e.type !== typeFilter) return false;
      if (dateFrom && e.date < dateFrom) return false;
      if (dateTo && e.date > dateTo) return false;
      if (needle) {
        const hay = `${e.subject} ${e.teacherName ?? ''} ${e.room ?? ''} ${e.groupTitle}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [exams, typeFilter, dateFrom, dateTo, search]);

  const allVisibleSelected = visible.length > 0 && visible.every(e => selected.has(e.id));

  const toggleAll = () => {
    setSelected(allVisibleSelected ? new Set() : new Set(visible.map(e => e.id)));
  };

  const toggleOne = (id: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const openCreate = () => {
    setEditingId(null);
    setForm({ ...EMPTY_FORM, groupTitle: groupFilter });
    setFormError('');
  };

  const openEdit = (exam: ExamDto) => {
    setEditingId(exam.id);
    setForm(toForm(exam));
    setFormError('');
  };

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!form) return;
    setSaving(true);
    setFormError('');
    try {
      if (editingId) await adminUpdateExam(editingId, form);
      else await adminCreateExam(form);
      setForm(null);
      await load();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'Помилка збереження');
    } finally {
      setSaving(false);
    }
  };

  const run = async (fn: () => Promise<unknown>) => {
    setError('');
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не вдалося виконати дію');
    }
  };

  const remove = (exam: ExamDto) => {
    const msg = exam.origin !== 'Manual'
      ? `Приховати «${exam.subject}»? Запис зникне у студентів, автоімпорт більше його не додаватиме.`
      : `Видалити «${exam.subject}»?`;
    if (!confirm(msg)) return;
    void run(() => adminDeleteExam(exam.id));
  };

  const cancel = (exam: ExamDto) => {
    const reason = prompt(
      `Скасувати «${exam.subject}» (${exam.groupTitle})?\n\n`
      + 'Запис лишиться в розкладі перекресленим, студенти отримають сповіщення.\n'
      + 'Причина (не обов\'язково):',
      exam.note ?? ''
    );
    if (reason === null) return;
    void run(() => adminCancelExam(exam.id, reason.trim() || undefined));
  };

  const bulk = (action: BulkExamAction, label: string) => {
    const ids = [...selected];
    if (ids.length === 0) return;
    if (action === 'SetDate' && !bulkDate) {
      setError('Виберіть дату, на яку переносити.');
      return;
    }
    if (!confirm(`${label}: ${ids.length} запис(ів). Продовжити?`)) return;
    setBulkBusy(true);
    void run(() => adminBulkExams(ids, action, action === 'SetDate' ? bulkDate : undefined))
      .finally(() => { setBulkBusy(false); setSelected(new Set()); });
  };

  const sync = async () => {
    setSyncing(true);
    setSyncResult(null);
    setError('');
    try {
      setSyncResult(await adminSyncExams());
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Помилка синхронізації');
    } finally {
      setSyncing(false);
    }
  };

  const syncSession = async () => {
    setSessionSyncing(true);
    setSessionResult(null);
    setError('');
    try {
      setSessionResult(await adminSyncSession());
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Помилка імпорту сесії');
    } finally {
      setSessionSyncing(false);
    }
  };

  const set = (patch: Partial<ExamRequest>) => setForm(f => (f ? { ...f, ...patch } : f));
  const inputClass = 'w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none bg-white';
  const filterClass = 'border border-gray-300 rounded-lg px-3 py-1.5 text-sm bg-white focus:ring-2 focus:ring-emerald-500 focus:outline-none';

  return (
    <div className="space-y-5">
      {/* Session PDFs published by the dean's office */}
      <div className="bg-white rounded-xl border border-gray-200 p-5 flex flex-col md:flex-row md:items-center gap-4">
        <div className="flex-1">
          <h2 className="font-semibold text-gray-900 flex items-center gap-2">
            <FileText size={18} className="text-violet-600" /> Розклад сесії з PDF факультету
          </h2>
          <p className="text-sm text-gray-500 mt-1">
            Щодоби читаються «Графік проведення ЗАЛІКІВ» і «Розклад ЕКЗАМЕНІВ» зі сторінки факультету.
            Посилання шукаються за назвою, тож перезалитий деканатом файл підхопиться сам.
            Часу початку в цих документах немає.
          </p>
          {sessionResult && (
            <div className="text-sm mt-2 space-y-1">
              <p className="text-violet-700">
                Прочитано: заліків {sessionResult.creditRows}, екзаменів {sessionResult.examRows}
                {' · '}додано {sessionResult.added}, оновлено {sessionResult.updated}, прибрано {sessionResult.removed}
                {sessionResult.remindersSent > 0 && ` · нагадувань: ${sessionResult.remindersSent}`}
              </p>
              {sessionResult.unmatchedGroups.length > 0 && (
                <p className="text-gray-500">
                  Груп немає в системі, пропущено: {sessionResult.unmatchedGroups.join(', ')}
                </p>
              )}
              {sessionResult.warnings.map((w, i) => (
                <p key={i} className="text-amber-700">{w}</p>
              ))}
              <p className="text-gray-400 text-xs flex gap-3">
                {sessionResult.creditsUrl && <a href={sessionResult.creditsUrl} target="_blank" rel="noreferrer" className="underline hover:text-gray-600">PDF заліків</a>}
                {sessionResult.examsUrl && <a href={sessionResult.examsUrl} target="_blank" rel="noreferrer" className="underline hover:text-gray-600">PDF екзаменів</a>}
              </p>
            </div>
          )}
        </div>
        <button
          onClick={syncSession}
          disabled={sessionSyncing}
          className="shrink-0 flex items-center gap-2 px-4 py-2 bg-violet-600 text-white text-sm font-medium rounded-lg hover:bg-violet-700 disabled:opacity-50"
        >
          <RefreshCw size={15} className={sessionSyncing ? 'animate-spin' : ''} />
          {sessionSyncing ? 'Читаю PDF…' : 'Оновити з PDF'}
        </button>
      </div>

      {/* fmi-schedule API import */}
      <div className="bg-white rounded-xl border border-gray-200 p-5 flex flex-col md:flex-row md:items-center gap-4">
        <div className="flex-1">
          <h2 className="font-semibold text-gray-900 flex items-center gap-2">
            <CloudDownload size={18} className="text-emerald-600" /> Автоімпорт з fmi-schedule
          </h2>
          <p className="text-sm text-gray-500 mt-1">
            Сервер щодоби шукає семестри-сесії і забирає з них екзамени, заліки та консультації.
            Ваші правки та приховування імпорт не перезаписує.
          </p>
          {syncResult && (
            <p className="text-sm text-emerald-700 mt-2">
              Переглянуто семестрів: {syncResult.semestersScanned}
              {syncResult.sessionSemesterIds.length > 0 && ` (з екзаменами: ${syncResult.sessionSemesterIds.join(', ')})`}
              {' · '}додано {syncResult.added}, оновлено {syncResult.updated}, прибрано {syncResult.removed}
              {syncResult.remindersSent > 0 && ` · надіслано нагадувань: ${syncResult.remindersSent}`}
            </p>
          )}
        </div>
        <button
          onClick={sync}
          disabled={syncing}
          className="shrink-0 flex items-center gap-2 px-4 py-2 bg-emerald-600 text-white text-sm font-medium rounded-lg hover:bg-emerald-700 disabled:opacity-50"
        >
          <RefreshCw size={15} className={syncing ? 'animate-spin' : ''} />
          {syncing ? 'Синхронізація…' : 'Синхронізувати зараз'}
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-gray-200 p-4 flex flex-wrap items-end gap-3">
        <label className="space-y-1 text-xs text-gray-600">
          <span className="block">Група</span>
          <select value={groupFilter} onChange={e => setGroupFilter(e.target.value)} className={filterClass}>
            <option value="">Усі групи</option>
            {groupOptions.map(g => <option key={g} value={g}>{g}</option>)}
          </select>
        </label>
        <label className="space-y-1 text-xs text-gray-600">
          <span className="block">Тип</span>
          <select value={typeFilter} onChange={e => setTypeFilter(e.target.value as TypeFilter)} className={filterClass}>
            <option value="all">Усі типи</option>
            {(Object.keys(EXAM_TYPE_LABELS) as ExamType[]).map(t => <option key={t} value={t}>{EXAM_TYPE_LABELS[t]}</option>)}
          </select>
        </label>
        <label className="space-y-1 text-xs text-gray-600">
          <span className="block">Дата з</span>
          <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} className={filterClass} />
        </label>
        <label className="space-y-1 text-xs text-gray-600">
          <span className="block">по</span>
          <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} className={filterClass} />
        </label>
        <label className="space-y-1 text-xs text-gray-600 flex-1 min-w-[200px]">
          <span className="block">Пошук</span>
          <span className="relative block">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="предмет, викладач, аудиторія"
              className={filterClass + ' w-full pl-8'}
            />
          </span>
        </label>
        <label className="flex items-center gap-2 text-sm text-gray-600 pb-1.5">
          <input type="checkbox" checked={showDeleted} onChange={e => setShowDeleted(e.target.checked)} />
          Показати приховані
        </label>
        <button onClick={openCreate}
          className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-600 text-emerald-700 text-sm hover:bg-emerald-50">
          <Plus size={15} /> Додати
        </button>
      </div>

      {error && <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">{error}</div>}

      {/* Bulk actions */}
      {selected.size > 0 && (
        <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
          <span className="text-sm font-medium text-indigo-900">Вибрано: {selected.size}</span>
          <button disabled={bulkBusy} onClick={() => bulk('Cancel', 'Скасувати')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-gray-300 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50">
            <Ban size={14} /> Скасувати
          </button>
          <button disabled={bulkBusy} onClick={() => bulk('Uncancel', 'Повернути в розклад')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-gray-300 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50">
            <Undo2 size={14} /> Повернути
          </button>
          <button disabled={bulkBusy} onClick={() => bulk('Hide', 'Приховати')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-gray-300 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50">
            <Trash2 size={14} /> Приховати
          </button>
          <button disabled={bulkBusy} onClick={() => bulk('Restore', 'Показати знову')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-gray-300 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50">
            <RotateCcw size={14} /> Показати
          </button>
          <span className="flex items-center gap-2 ml-auto">
            <input type="date" value={bulkDate} onChange={e => setBulkDate(e.target.value)} className={filterClass} />
            <button disabled={bulkBusy} onClick={() => bulk('SetDate', 'Перенести на вибрану дату')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-sm hover:bg-indigo-700 disabled:opacity-50">
              <CalendarClock size={14} /> Перенести
            </button>
          </span>
        </div>
      )}

      {/* Form */}
      {form && (
        <form onSubmit={submit} className="bg-white rounded-xl border border-emerald-200 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-gray-900">{editingId ? 'Редагування' : 'Новий запис'}</h3>
            <button type="button" onClick={() => setForm(null)} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="space-y-1 text-xs text-gray-600">
              <span>Група *</span>
              <input list="exam-groups" required value={form.groupTitle} onChange={e => set({ groupTitle: e.target.value })} className={inputClass} />
              <datalist id="exam-groups">{groupOptions.map(g => <option key={g} value={g} />)}</datalist>
            </label>
            <label className="space-y-1 text-xs text-gray-600 sm:col-span-2">
              <span>Предмет *</span>
              <input required value={form.subject} onChange={e => set({ subject: e.target.value })} className={inputClass} />
            </label>
            <label className="space-y-1 text-xs text-gray-600">
              <span>Тип *</span>
              <select value={form.type} onChange={e => set({ type: e.target.value as ExamType })} className={inputClass}>
                {(Object.keys(EXAM_TYPE_LABELS) as ExamType[]).map(t => <option key={t} value={t}>{EXAM_TYPE_LABELS[t]}</option>)}
              </select>
            </label>
            <label className="space-y-1 text-xs text-gray-600">
              <span>Дата *</span>
              <input type="date" required value={form.date} onChange={e => set({ date: e.target.value })} className={inputClass} />
            </label>
            <label className="space-y-1 text-xs text-gray-600">
              <span>Початок</span>
              <input type="time" value={form.startTime ?? ''} onChange={e => set({ startTime: e.target.value })} className={inputClass} />
            </label>
            <label className="space-y-1 text-xs text-gray-600">
              <span>Кінець</span>
              <input type="time" value={form.endTime ?? ''} onChange={e => set({ endTime: e.target.value })} className={inputClass} />
            </label>
            <label className="space-y-1 text-xs text-gray-600">
              <span>Аудиторія</span>
              <input value={form.room ?? ''} onChange={e => set({ room: e.target.value })} className={inputClass} />
            </label>
            <label className="space-y-1 text-xs text-gray-600 sm:col-span-2">
              <span>Викладач</span>
              <input value={form.teacherName ?? ''} onChange={e => set({ teacherName: e.target.value })} className={inputClass} />
            </label>
            <label className="space-y-1 text-xs text-gray-600 sm:col-span-2">
              <span>Примітка для студентів</span>
              <input value={form.note ?? ''} onChange={e => set({ note: e.target.value })} className={inputClass} />
            </label>
          </div>
          {editingId && exams.find(e => e.id === editingId)?.origin !== 'Manual' && (
            <p className="text-xs text-amber-700">Після збереження автоімпорт більше не змінюватиме цей запис.</p>
          )}
          {formError && <p className="text-sm text-red-600">{formError}</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={saving}
              className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 text-white text-sm font-medium rounded-lg hover:bg-emerald-700 disabled:opacity-50">
              {saving && <Loader2 size={14} className="animate-spin" />} Зберегти
            </button>
            <button type="button" onClick={() => setForm(null)}
              className="px-4 py-2 bg-gray-100 text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-200">
              Закрити
            </button>
          </div>
        </form>
      )}

      {/* List */}
      <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
        {loading ? (
          <p className="p-8 text-center text-sm text-gray-400">Завантаження…</p>
        ) : visible.length === 0 ? (
          <p className="p-8 text-center text-sm text-gray-500">
            {exams.length === 0
              ? 'Екзаменів немає. Натисніть «Оновити з PDF» або додайте вручну.'
              : 'Під ці фільтри нічого не підпадає.'}
          </p>
        ) : (
          <>
            <p className="px-4 py-2 text-xs text-gray-500 border-b border-gray-100">
              Показано {visible.length} із {exams.length}
            </p>
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs text-gray-500 text-left">
                <tr>
                  <th className="px-3 py-2.5 w-8">
                    <input type="checkbox" checked={allVisibleSelected} onChange={toggleAll} title="Вибрати всі показані" />
                  </th>
                  <th className="px-4 py-2.5 font-medium">Дата</th>
                  <th className="px-4 py-2.5 font-medium">Група</th>
                  <th className="px-4 py-2.5 font-medium">Тип</th>
                  <th className="px-4 py-2.5 font-medium">Предмет</th>
                  <th className="px-4 py-2.5 font-medium">Викладач</th>
                  <th className="px-4 py-2.5 font-medium">Ауд.</th>
                  <th className="px-4 py-2.5 font-medium">Джерело</th>
                  <th className="px-4 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {visible.map(e => (
                  <tr key={e.id} className={e.isDeleted ? 'opacity-50' : selected.has(e.id) ? 'bg-indigo-50/40' : ''}>
                    <td className="px-3 py-2.5">
                      <input type="checkbox" checked={selected.has(e.id)} onChange={() => toggleOne(e.id)} />
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span className="font-medium text-gray-800">
                        {new Date(e.date + 'T00:00').toLocaleDateString('uk-UA', { day: 'numeric', month: 'short', weekday: 'short' })}
                      </span>
                      {e.startTime && <span className="text-gray-500 ml-1.5">{e.startTime}</span>}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">{e.groupTitle}</td>
                    <td className="px-4 py-2.5">
                      <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${EXAM_TYPE_BADGE[e.type]}`}>{EXAM_TYPE_LABELS[e.type]}</span>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className={e.isCancelled ? 'line-through text-gray-500' : 'text-gray-900'}>{e.subject}</span>
                      {e.isCancelled && (
                        <span className="ml-2 text-[11px] px-1.5 py-0.5 rounded bg-red-100 text-red-700">скасовано</span>
                      )}
                      {e.note && <span className="block text-[11px] text-gray-500">{e.note}</span>}
                    </td>
                    <td className="px-4 py-2.5 text-gray-600">{e.teacherName ?? '—'}</td>
                    <td className="px-4 py-2.5 text-gray-600">{e.room ?? '—'}</td>
                    <td className="px-4 py-2.5"><SourceBadge exam={e} /></td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-right">
                      {e.isDeleted ? (
                        <button onClick={() => void run(() => adminRestoreExam(e.id))} title="Показати знову" className="p-1.5 text-gray-500 hover:text-emerald-700">
                          <RotateCcw size={15} />
                        </button>
                      ) : (
                        <>
                          {e.isCancelled ? (
                            <button onClick={() => void run(() => adminUncancelExam(e.id))} title="Повернути в розклад" className="p-1.5 text-gray-500 hover:text-emerald-700">
                              <Undo2 size={15} />
                            </button>
                          ) : (
                            <button onClick={() => cancel(e)} title="Скасувати (лишиться перекресленим)" className="p-1.5 text-gray-500 hover:text-red-600">
                              <Ban size={15} />
                            </button>
                          )}
                          <button onClick={() => openEdit(e)} title="Редагувати" className="p-1.5 text-gray-500 hover:text-gray-900">
                            <Pencil size={15} />
                          </button>
                          <button onClick={() => remove(e)} title="Приховати від студентів" className="p-1.5 text-gray-500 hover:text-red-600">
                            <Trash2 size={15} />
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>
    </div>
  );
}
