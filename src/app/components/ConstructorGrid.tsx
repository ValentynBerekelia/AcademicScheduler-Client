import { OccupancyDto, PlanSlotDto } from '../utils/api';
import { Trash2, Users2, AlertTriangle } from 'lucide-react';

export interface GridCell {
  day: string;
  semesterClassId: number;
  weekType: number;
}

export interface ClassRow {
  id: number;
  name: string | null;
  start: string | null;
  end: string | null;
}

/** What is being placed: a card from the palette or a lesson already on the grid. */
export interface DragPayload {
  subject: string;
  lessonType: string | null;
  teacherId: number | null;
  teacherName: string | null;
  roomId: number | null;
  roomName: string | null;
  linkToMeeting?: string | null;
  /** Set when an existing lesson is being moved rather than a new one placed. */
  slotId?: string;
}

export type CellVerdict =
  | { status: 'free' }
  | { status: 'stream'; groups: string[] }
  | { status: 'blocked'; reasons: string[] }
  | { status: 'warn'; reasons: string[] };

export const DAY_LABELS: Record<string, string> = {
  MONDAY: 'Понеділок',
  TUESDAY: 'Вівторок',
  WEDNESDAY: 'Середа',
  THURSDAY: 'Четвер',
  FRIDAY: "П'ятниця",
  SATURDAY: 'Субота',
  SUNDAY: 'Неділя',
};

export const DAY_SHORT: Record<string, string> = {
  MONDAY: 'Пн', TUESDAY: 'Вт', WEDNESDAY: 'Ср',
  THURSDAY: 'Чт', FRIDAY: 'Пт', SATURDAY: 'Сб', SUNDAY: 'Нд',
};

export const LESSON_TYPE_LABELS: Record<string, string> = {
  LECTURE: 'Лекція',
  PRACTICAL: 'Практична',
  LABORATORY: 'Лабораторна',
  SEMINAR: 'Семінар',
  EXAM: 'Екзамен',
  CREDIT: 'Залік',
  CONSULT: 'Консультація',
};

/** The import writes PRACTICAL; a hand-typed PRACTICE means the same lesson. */
const LESSON_TYPE_ALIASES: Record<string, string> = { PRACTICE: 'PRACTICAL' };

export function lessonTypeLabel(type: string | null): string {
  if (!type) return '';
  const key = type.toUpperCase();
  return LESSON_TYPE_LABELS[LESSON_TYPE_ALIASES[key] ?? key] ?? type;
}

const MAX_LESSONS_PER_DAY = 4;

/**
 * Whether this "room" holds any number of groups at once. Real auditoriums are numbered
 * ("1 к. 22 ауд."); "Проводиться онлайн", a faculty or a garden are venues, not rooms,
 * so two groups being there together is not a clash. Mirrors SchedulePlanService.IsSharedVenue.
 */
export function isSharedVenue(roomName: string | null | undefined): boolean {
  return !roomName?.trim() || !/\d/.test(roomName);
}

/**
 * Whether a lesson may go into a cell, mirroring the server rules so the grid can colour
 * itself before anything is sent. A teacher in the same room at the same time is a stream,
 * not a clash.
 */
export function judgeCell(
  cell: GridCell,
  payload: DragPayload,
  slots: PlanSlotDto[],
  occupancy: OccupancyDto[],
): CellVerdict {
  const sameCell = (s: { day: string; semesterClassId: number; weekType: number }) =>
    s.day === cell.day && s.semesterClassId === cell.semesterClassId && s.weekType === cell.weekType;

  const own = slots.find(s => sameCell(s) && s.id !== payload.slotId);
  if (own) {
    return { status: 'blocked', reasons: [`У групи вже є пара: «${own.subjectForSite}».`] };
  }

  const blocked: string[] = [];
  const streams: string[] = [];

  const roomIsExclusive = payload.roomId != null && !isSharedVenue(payload.roomName);

  for (const o of occupancy.filter(sameCell)) {
    const other = o.groupTitle ?? `група #${o.groupId}`;
    const sameTeacher = payload.teacherId != null && o.teacherId === payload.teacherId;
    const sameRoom = roomIsExclusive && o.roomId === payload.roomId;

    if (sameTeacher && payload.roomId != null && o.roomId === payload.roomId) {
      streams.push(other);
      continue;
    }
    if (sameTeacher) {
      blocked.push(`${o.teacherName ?? 'Викладач'} веде «${o.subject}» у ${other}.`);
    }
    if (sameRoom) {
      blocked.push(`Аудиторію ${o.roomName} займає ${other}.`);
    }
  }

  if (blocked.length > 0) return { status: 'blocked', reasons: blocked };
  if (streams.length > 0) return { status: 'stream', groups: streams };

  // Soft hints: a heavy day, or the same subject twice in one day
  const sameDay = slots.filter(
    s => s.day === cell.day && s.weekType === cell.weekType && s.id !== payload.slotId);

  const warnings: string[] = [];
  if (sameDay.length >= MAX_LESSONS_PER_DAY) {
    warnings.push(`У цей день уже ${sameDay.length} пар.`);
  }
  if (sameDay.some(s => s.subjectForSite?.trim().toLowerCase() === payload.subject.trim().toLowerCase())) {
    warnings.push('Цей предмет уже стоїть у цей день.');
  }
  if (warnings.length > 0) return { status: 'warn', reasons: warnings };

  return { status: 'free' };
}

const VERDICT_STYLE: Record<CellVerdict['status'], string> = {
  free: 'bg-emerald-50 border-emerald-300',
  stream: 'bg-sky-50 border-sky-300',
  warn: 'bg-amber-50 border-amber-300',
  blocked: 'bg-red-50 border-red-300 cursor-not-allowed',
};

interface ConstructorGridProps {
  classes: ClassRow[];
  days: string[];
  parity: 'odd' | 'even' | 'both';
  slots: PlanSlotDto[];
  occupancy: OccupancyDto[];
  dragging: DragPayload | null;
  readOnly: boolean;
  issueSlotIds: Set<string>;
  onPlace: (cell: GridCell) => void;
  onDragStartSlot: (slot: PlanSlotDto) => void;
  onDragEnd: () => void;
  onRemoveSlot: (slot: PlanSlotDto) => void;
  onEditSlot: (slot: PlanSlotDto) => void;
}

export function ConstructorGrid({
  classes, days, parity, slots, occupancy, dragging, readOnly,
  issueSlotIds, onPlace, onDragStartSlot, onDragEnd, onRemoveSlot, onEditSlot,
}: ConstructorGridProps) {
  const parities = parity === 'both' ? [1, 0] : parity === 'odd' ? [1] : [0];

  return (
    <div className="overflow-x-auto">
      <table className="w-full table-fixed border-separate border-spacing-1 min-w-[820px]">
        <thead>
          <tr>
            <th className="w-24" />
            {days.map(day => (
              <th key={day} className="text-xs font-semibold text-gray-600 pb-1">
                <span className="hidden sm:inline">{DAY_LABELS[day] ?? day}</span>
                <span className="sm:hidden">{DAY_SHORT[day] ?? day}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {classes.map(row => (
            <tr key={row.id}>
              <td className="align-top">
                <div className="text-right pr-2 pt-1">
                  <div className="text-sm font-semibold text-gray-800">{row.name}</div>
                  <div className="text-[11px] text-gray-500 tabular-nums">
                    {row.start}–{row.end}
                  </div>
                </div>
              </td>
              {days.map(day => (
                <td key={day} className="align-top">
                  <div className={parities.length > 1 ? 'space-y-1' : undefined}>
                    {parities.map(weekType => {
                      const cell = { day, semesterClassId: row.id, weekType };
                      return (
                        <Cell
                          key={weekType}
                          cell={cell}
                          showParity={parities.length > 1}
                          slot={slots.find(s =>
                            s.day === day && s.semesterClassId === row.id && s.weekType === weekType)}
                          verdict={dragging ? judgeCell(cell, dragging, slots, occupancy) : null}
                          occupants={occupancy.filter(o =>
                            o.day === day && o.semesterClassId === row.id && o.weekType === weekType)}
                          readOnly={readOnly}
                          hasIssue={id => issueSlotIds.has(id)}
                          onPlace={onPlace}
                          onDragStartSlot={onDragStartSlot}
                          onDragEnd={onDragEnd}
                          onRemoveSlot={onRemoveSlot}
                          onEditSlot={onEditSlot}
                        />
                      );
                    })}
                  </div>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface CellProps {
  cell: GridCell;
  showParity: boolean;
  slot: PlanSlotDto | undefined;
  verdict: CellVerdict | null;
  occupants: OccupancyDto[];
  readOnly: boolean;
  hasIssue: (slotId: string) => boolean;
  onPlace: (cell: GridCell) => void;
  onDragStartSlot: (slot: PlanSlotDto) => void;
  onDragEnd: () => void;
  onRemoveSlot: (slot: PlanSlotDto) => void;
  onEditSlot: (slot: PlanSlotDto) => void;
}

function Cell({
  cell, showParity, slot, verdict, occupants, readOnly, hasIssue,
  onPlace, onDragStartSlot, onDragEnd, onRemoveSlot, onEditSlot,
}: CellProps) {
  const canDrop = verdict !== null && verdict.status !== 'blocked';
  const tooltip = verdict === null
    ? undefined
    : verdict.status === 'blocked' ? verdict.reasons.join(' ')
    : verdict.status === 'warn' ? verdict.reasons.join(' ')
    : verdict.status === 'stream' ? `Потокова пара разом з ${verdict.groups.join(', ')}.`
    : 'Вільно';

  const base = 'relative rounded-lg border transition-colors min-h-[58px] p-1.5 text-left w-full';
  const idle = slot
    ? 'bg-white border-gray-200'
    : 'bg-gray-50 border-gray-200 border-dashed';
  const style = verdict ? VERDICT_STYLE[verdict.status] : idle;

  const parityMark = showParity
    ? cell.weekType === 1 ? 'I' : 'II'
    : null;

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    if (canDrop) onPlace(cell);
  }

  return (
    <div
      title={tooltip}
      onDragOver={e => { if (canDrop) e.preventDefault(); }}
      onDrop={handleDrop}
      onClick={() => { if (verdict && canDrop) onPlace(cell); }}
      className={`${base} ${style} ${verdict && canDrop ? 'cursor-pointer' : ''}`}
    >
      {parityMark && (
        <span className="absolute top-1 right-1.5 text-[10px] font-semibold text-gray-400">
          {parityMark}
        </span>
      )}

      {slot ? (
        <div
          draggable={!readOnly}
          onDragStart={() => onDragStartSlot(slot)}
          onDragEnd={onDragEnd}
          className={`${readOnly ? '' : 'cursor-grab active:cursor-grabbing'} group pr-4`}
        >
          <div className="flex items-start gap-1">
            {hasIssue(slot.id) && (
              <AlertTriangle size={12} className="text-red-500 mt-0.5 shrink-0" />
            )}
            <button
              onClick={e => { e.stopPropagation(); onEditSlot(slot); }}
              className="text-[11px] font-semibold text-gray-900 leading-tight text-left line-clamp-2 hover:underline"
            >
              {slot.subjectForSite}
            </button>
          </div>
          <div className="text-[10px] text-gray-500 truncate">
            {lessonTypeLabel(slot.lessonType)}
            {slot.roomName ? ` · ${slot.roomName}` : ''}
          </div>
          <div className="text-[10px] text-gray-400 truncate">{slot.teacherName}</div>

          {!readOnly && (
            <button
              onClick={e => { e.stopPropagation(); onRemoveSlot(slot); }}
              title="Зняти пару"
              className="absolute bottom-1 right-1 opacity-0 group-hover:opacity-100 text-gray-400 hover:text-red-600 transition-opacity"
            >
              <Trash2 size={12} />
            </button>
          )}
        </div>
      ) : occupants.length > 0 ? (
        <div className="text-[10px] text-gray-400 leading-tight">
          <span className="flex items-center gap-1">
            <Users2 size={10} />
            {occupants.length === 1
              ? occupants[0].groupTitle
              : `${occupants.length} груп`}
          </span>
          <span className="truncate block">{occupants[0].roomName}</span>
        </div>
      ) : null}
    </div>
  );
}

/** Read-only week of one teacher or one room, built from every group's lessons. */
export function OccupancyGrid({
  classes, days, parity, entries,
}: {
  classes: ClassRow[];
  days: string[];
  parity: 'odd' | 'even' | 'both';
  entries: OccupancyDto[];
}) {
  const parities = parity === 'both' ? [1, 0] : parity === 'odd' ? [1] : [0];

  return (
    <div className="overflow-x-auto">
      <table className="w-full table-fixed border-separate border-spacing-1 min-w-[820px]">
        <thead>
          <tr>
            <th className="w-24" />
            {days.map(day => (
              <th key={day} className="text-xs font-semibold text-gray-600 pb-1">
                <span className="hidden sm:inline">{DAY_LABELS[day] ?? day}</span>
                <span className="sm:hidden">{DAY_SHORT[day] ?? day}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {classes.map(row => (
            <tr key={row.id}>
              <td className="align-top">
                <div className="text-right pr-2 pt-1">
                  <div className="text-sm font-semibold text-gray-800">{row.name}</div>
                  <div className="text-[11px] text-gray-500 tabular-nums">{row.start}–{row.end}</div>
                </div>
              </td>
              {days.map(day => (
                <td key={day} className="align-top">
                  <div className={parities.length > 1 ? 'space-y-1' : undefined}>
                    {parities.map(weekType => {
                      const here = entries.filter(e =>
                        e.day === day && e.semesterClassId === row.id && e.weekType === weekType);

                      return (
                        <div
                          key={weekType}
                          className={`rounded-lg border min-h-[58px] p-1.5 ${
                            here.length === 0
                              ? 'bg-gray-50 border-gray-200 border-dashed'
                              : here.length > 1
                                ? 'bg-sky-50 border-sky-200'
                                : 'bg-white border-gray-200'
                          }`}
                        >
                          {here.length > 0 && (
                            <>
                              <div className="text-[11px] font-semibold text-gray-900 leading-tight line-clamp-2">
                                {here[0].subject}
                              </div>
                              <div className="text-[10px] text-gray-500 truncate">
                                {here.map(e => e.groupTitle).join(', ')}
                              </div>
                              <div className="text-[10px] text-gray-400 truncate">
                                {here[0].roomName}
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
