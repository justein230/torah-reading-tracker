import React, { useMemo } from 'react';
import './ReadingLog.css';
import { Box, Modal, ActionIcon, Group, Text, Button } from '@mantine/core';
import { useApp } from '../context/AppContext.js';
import { fmtDate, groupBy } from '../utils/format.js';
import { TODAY_STR } from '../api.js';
import { EmptyState } from './shared/EmptyState.js';
import { CollapsibleRow } from './shared/CollapsibleRow.js';
import { ReadingRow } from './shared/ReadingRow.js';
import { AddReadingForm } from './AddReadingForm.js';
import { useReadingCrud, readingKey } from '../hooks/useReadingCrud.js';
import {
  collectReadings, collectSpecialEntries, collectWeekdayEntries, collectHosafotEntries,
  groupBySession, type DisplayEntry, type CombinedAliyah, type SessionGroup, type Service,
} from '../utils/logEntries.js';
import { readingsOnly } from '../utils/readingSession.js';
import { SessionEditForm } from './SessionEditForm.js';
import type { LogEntry, SeferMeta, ReadingRecord } from '../types/index.js';

/** A closure that returns the edit/delete controls for one display row, or null when not actionable. */
type RowActions = (e: DisplayEntry) => React.ReactNode;

/** Pseukim/pct of a displayed top-level row, with maftir (aliyah 8) excluded to avoid double-counting. */
const countablePseukim = (r: DisplayEntry): number => (Number(r.aliyah) === 8 ? 0 : r.pseukim);
const countablePct     = (r: DisplayEntry): number => (Number(r.aliyah) === 8 ? 0 : r.pct);

/**
 * Builds a compact verse-range string for a set of entries. Entries are sorted by start position,
 * then adjacent ranges are merged: same-chapter (verseEnd + 1 == verseStart_next) or
 * cross-chapter (chapterEnd + 1 == chapterStart_next). Non-adjacent ranges are comma-separated.
 * Maftir (aliyah 8) is excluded to avoid double-counting.
 */
function buildVerseRangeStr(entries: DisplayEntry[]): string {
  const withVerses = entries
    .filter(e =>
      Number(e.aliyah) !== 8 &&
      (e.chapterStart ?? 0) > 0 && (e.verseStart ?? 0) > 0 &&
      (e.chapterEnd   ?? 0) > 0 && (e.verseEnd   ?? 0) > 0,
    )
    .sort((a, b) => {
      const dc = (a.chapterStart ?? 0) - (b.chapterStart ?? 0);
      return dc === 0 ? (a.verseStart ?? 0) - (b.verseStart ?? 0) : dc;
    });

  if (withVerses.length === 0) return '';

  type Range = [number, number, number, number]; // [cs, vs, ce, ve]
  const merged: Range[] = [[
    withVerses[0]!.chapterStart!, withVerses[0]!.verseStart!,
    withVerses[0]!.chapterEnd!,   withVerses[0]!.verseEnd!,
  ]];

  for (let i = 1; i < withVerses.length; i++) {
    const e    = withVerses[i]!;
    const prev = merged.at(-1)!;
    const [, , pce, pve] = prev;
    const [ncs, nvs, nce, nve] = [e.chapterStart!, e.verseStart!, e.chapterEnd!, e.verseEnd!];
    const contiguous =
      (pce === ncs && pve + 1 === nvs) ||
      (pce + 1 === ncs);
    if (contiguous) { prev[2] = nce; prev[3] = nve; }
    else            { merged.push([ncs, nvs, nce, nve]); }
  }

  return merged.map(([cs, vs, ce, ve]) => `${cs}:${vs}–${ce}:${ve}`).join(', ');
}

interface EditDeletePairProps {
  editLabel:   string;
  deleteLabel: string;
  onEdit:      () => void;
  onDelete:    () => void;
}

/** An Edit/Delete button pair for something spanning several rows: a combined aliyah or a whole session. */
function EditDeletePair({ editLabel, deleteLabel, onEdit, onDelete }: Readonly<EditDeletePairProps>) {
  return (
    <>
      <Button size="xs" variant="light" onClick={onEdit}>{editLabel}</Button>
      <Button size="xs" variant="subtle" color="red" onClick={onDelete}>{deleteLabel}</Button>
    </>
  );
}

/** The bar of multi-row controls at the top of an expanded card; renders nothing when it has none. */
function CardActions({ children }: Readonly<{ children: React.ReactNode }>) {
  if (!React.Children.toArray(children).length) return null;
  return <Group className="card-actions" gap={8} justify="flex-end" mb={8}>{children}</Group>;
}

interface DayCardProps {
  dateStr: string;
  service: Service;
  day: DisplayEntry[];
  dayPseukim: number;
  dayPct: number;
  sefers: string[];
  occasions: string[];
  mainColor: string;
  rowActions?: RowActions;
  sessionActions?: React.ReactNode;
}

function DayCard({ dateStr, service, day, dayPseukim, dayPct, sefers, occasions, mainColor, rowActions, sessionActions }: Readonly<DayCardProps>) {
  const { SEFER_MAP } = useApp();
  const verseRangeStr = buildVerseRangeStr(day);
  const parshiot = [...new Set(day.map(r => r.parsha).filter(Boolean))];

  const summary = (
    <>
      <div className="ri-date-col">
        <div className="ri-date">{fmtDate(dateStr)}</div>
        <div className="ri-stat-box">
          <div>{dayPseukim} pseukim</div>
          {verseRangeStr && <div>{verseRangeStr}</div>}
        </div>
      </div>
      <div className="ri-parsha">
        <div className="ri-parsha-text">
          <div className="ri-parsha-count">
            <span>{day.length} {day.length === 1 ? 'aliyah' : 'aliyot'}</span>
            {service === 'mincha' && (
              <>
                <span className="ri-count-sep">·</span>
                <span>Mincha</span>
              </>
            )}
            {parshiot.length > 0 && (
              <>
                <span className="ri-count-sep">·</span>
                <span className="hebrew heb">{parshiot.join(' · ')}</span>
              </>
            )}
          </div>
          <div className="sub">
            {sefers.map((s, i) => (
              <span key={s}>
                {i > 0 && ', '}
                <span style={{ color: SEFER_MAP[s]?.color ?? '#888' }}>{SEFER_MAP[s]?.en ?? s}</span>
              </span>
            ))}
            {occasions.length > 0 && ' · ' + occasions.join(', ')}
          </div>
        </div>
      </div>
    </>
  );

  return (
    <CollapsibleRow summary={summary} accentColor={mainColor} corner={<span className="ri-pct">{dayPct.toFixed(2)}%</span>}>
      <div className="day-breakdown">
        <CardActions>{sessionActions}</CardActions>
        {day.map(r => <ReadingRow key={`${r.parsha}-${r.aliyah}`} r={r as LogEntry} compact actions={rowActions?.(r)} />)}
      </div>
    </CollapsibleRow>
  );
}

interface CombinedAliyahCardProps {
  group: CombinedAliyah;
  /** Edit/delete for this combined aliyah as one aliyah (all its component rows at once). */
  aliyahActions?: React.ReactNode;
  sessionActions?: React.ReactNode;
}

/**
 * One double-parsha combined aliyah: summary row that expands to the component aliyot it spans.
 * It is one aliyah, so it is edited and deleted whole; the components are only a verse breakdown.
 */
function CombinedAliyahCard({ group, aliyahActions, sessionActions }: Readonly<CombinedAliyahCardProps>) {
  const { SEFER_MAP } = useApp();
  const s = group.summary;
  const seferMeta = SEFER_MAP[s.sefer];
  const mainColor = seferMeta?.color ?? '#888';
  const verseRangeStr = buildVerseRangeStr(group.components);

  // Mirror DayCard's summary markup so .collapsible-summary styles its direct children correctly.
  const summary = (
    <>
      <div className="ri-date-col">
        <div className="ri-date">{fmtDate(s.displayDate)}</div>
        <div className="ri-stat-box">
          <div>{s.pseukim} pseukim</div>
          {verseRangeStr && <div>{verseRangeStr}</div>}
        </div>
      </div>
      <div className="ri-parsha">
        <div className="ri-parsha-text">
          <div className="hebrew heb">
            {s.pairName} — עליה {s.combinedAliyah}
            {s.reread && (
              <span className="reread-badge" style={{ color: mainColor, background: `${mainColor}22` }}>↺ RE-READ</span>
            )}
          </div>
          <div className="sub">
            {s.pairNameEn} · Aliyah {s.combinedAliyah} · <span style={{ color: mainColor }}>{seferMeta?.en ?? s.sefer}</span>
          </div>
        </div>
      </div>
    </>
  );

  return (
    <CollapsibleRow summary={summary} accentColor={mainColor} corner={<span className="ri-pct">{s.pct.toFixed(2)}%</span>} actions={aliyahActions}>
      <div className="day-breakdown">
        <CardActions>{sessionActions}</CardActions>
        {group.components.map(c => (
          <ReadingRow key={`${c.parsha}-${c.aliyah}-${c.displayDate}`} r={c} compact />
        ))}
      </div>
    </CollapsibleRow>
  );
}

function groupReadingsByYear(readings: DisplayEntry[]): Map<number, DisplayEntry[]> {
  return groupBy(readings, r => r.displayYear ?? 0);
}

/** The edit/delete-all controls for one session, or null when it can't be edited as a whole. */
type SessionActionsFor = (date: string, service: Service) => React.ReactNode;

interface YearGroupProps {
  yr: number;
  group: DisplayEntry[];
  newestFirst: boolean;
  SEFER_MAP: Record<string, SeferMeta>;
  rowActions?: RowActions;
  combinedActions?: (g: CombinedAliyah) => React.ReactNode;
  sessionActions?: SessionActionsFor;
}

function YearGroup({ yr, group, newestFirst, SEFER_MAP, rowActions, combinedActions, sessionActions }: Readonly<YearGroupProps>) {
  const sessions = groupBySession(group, newestFirst);

  // Year totals run over the displayed top-level rows (combined summaries + singles) so a
  // double-parsha combined aliyah is counted once, not once per component.
  const topEntries = sessions.flatMap(d => [...d.combined.map(c => c.summary), ...d.singles]);
  const totalPseukim = topEntries.reduce((s, r) => s + countablePseukim(r), 0);
  const totalPct     = topEntries.reduce((s, r) => s + countablePct(r), 0);

  return (
    <div className="year-group">
      <div className="year-label">
        {yr}
        <span className="yr-stats">{topEntries.length} {topEntries.length === 1 ? 'aliyah' : 'aliyot'} · {totalPseukim} pseukim · {totalPct.toFixed(2)}%</span>
      </div>
      {sessions.map(session => {
        const actions = sessionActions?.(session.dateStr, session.service);
        return (
          <React.Fragment key={session.key}>
            {session.combined.map(g => (
              <CombinedAliyahCard key={`${g.summary.pairNameEn}-${g.summary.combinedAliyah}`} group={g} aliyahActions={combinedActions?.(g)} sessionActions={actions} />
            ))}
            {renderSingles(session, session.combined.length > 0, SEFER_MAP, rowActions, actions)}
          </React.Fragment>
        );
      })}
    </div>
  );
}

/**
 * Renders the non-double-parsha entries of a session. When combined cards already occupy the
 * session (and carry its edit-all controls), singles render as individual rows alongside them;
 * otherwise the usual single-row / DayCard collapse applies.
 */
function renderSingles(
  { dateStr, service, singles }: SessionGroup,
  hasCombined: boolean,
  SEFER_MAP: Record<string, SeferMeta>,
  rowActions?: RowActions,
  sessionActions?: React.ReactNode,
): React.ReactNode {
  if (singles.length === 0) return null;

  if (hasCombined || singles.length === 1) {
    return singles.map(r => <ReadingRow key={`${r.displayDate}-${r.parsha}-${r.aliyah}`} r={r} actions={rowActions?.(r)} />);
  }

  const dayPseukim = singles.reduce((s, r) => s + countablePseukim(r), 0);
  const dayPct     = singles.reduce((s, r) => s + countablePct(r), 0);
  const sefers     = [...new Set(singles.map(r => r.sefer))];
  const occasions  = [...new Set(singles.map(r => r.occasion).filter(Boolean))];
  const mainColor  = SEFER_MAP[sefers[0] ?? '']?.color ?? '#888';
  return (
    <DayCard dateStr={dateStr} service={service} day={singles} dayPseukim={dayPseukim} dayPct={dayPct} sefers={sefers} occasions={occasions}
             mainColor={mainColor} rowActions={rowActions} sessionActions={sessionActions} />
  );
}

/** The paired edit/delete controls rendered in a row's actions slot. */
function editDeleteIcons(onEdit: () => void, onDelete: () => void): React.ReactNode {
  return (
    <Group gap={4} wrap="nowrap" style={{ flexShrink: 0 }}>
      <ActionIcon variant="subtle" onClick={onEdit} title="Edit">✏️</ActionIcon>
      <ActionIcon variant="subtle" color="red" onClick={onDelete} title="Delete">🗑️</ActionIcon>
    </Group>
  );
}

export default function ReadingLog() {
  const { allRows, SEFER_MAP, filters, specialReadings, weekdayAliyot, occasionAliyot, hosafotReadings, stats, setWhatIfOpen } = useApp();
  const crud = useReadingCrud();

  const readings = [
    ...collectReadings(allRows, filters),
    ...collectSpecialEntries(specialReadings, occasionAliyot, stats, filters),
    ...collectWeekdayEntries(weekdayAliyot, stats, filters),
    ...collectHosafotEntries(hosafotReadings, stats, filters),
  ].sort((a, b) => (b.displayDate ?? '').localeCompare(a.displayDate ?? ''));

  // Resolve a display row's `recordId` back to its full source record so edit/delete get the object
  // their handlers expect. Standard rows carry no id and are looked up by parsha|aliyah|date instead.
  const specialById = useMemo(() => new Map(specialReadings.map(sr => [sr.id, sr] as const)), [specialReadings]);
  const weekdayById = useMemo(() => new Map(weekdayAliyot.map(wa => [wa.readingId, wa] as const)), [weekdayAliyot]);
  const hosafahById = useMemo(() => new Map(hosafotReadings.map(hr => [hr.id, hr] as const)), [hosafotReadings]);

  function standardActions(e: DisplayEntry): React.ReactNode {
    const rec = crud.readingsById.get(readingKey(e.parsha, e.aliyah, e.displayDate));
    if (!rec) return null;
    const color = SEFER_MAP[e.sefer]?.color ?? 'var(--muted)';
    return editDeleteIcons(() => crud.edit.startEdit(rec), () => crud.confirmDelete(rec, color));
  }

  function holidayActions(e: DisplayEntry): React.ReactNode {
    const sr = e.recordId == null ? undefined : specialById.get(e.recordId);
    if (!sr) return null;
    return editDeleteIcons(() => crud.edit.startEditSpecial(sr), () => crud.confirmDeleteSpecial(sr));
  }

  function weekdayActions(e: DisplayEntry): React.ReactNode {
    const wa = e.recordId == null ? undefined : weekdayById.get(e.recordId);
    if (!wa) return null;
    return editDeleteIcons(() => crud.edit.startEditWeekday(wa), () => crud.confirmDeleteWeekday(wa.readingId, `${wa.parshaEn} · aliyah ${wa.aliyahNum}`));
  }

  function hosafahActions(e: DisplayEntry): React.ReactNode {
    const hr = e.recordId == null ? undefined : hosafahById.get(e.recordId);
    if (!hr) return null;
    const verseRange = `${hr.chapterStart}:${hr.verseStart}–${hr.chapterEnd}:${hr.verseEnd}`;
    return editDeleteIcons(() => crud.edit.startEditHosafah(hr), () => crud.confirmDeleteHosafah(hr.id, `${hr.parsha1En} · ${verseRange}`));
  }

  function rowActionsFor(e: DisplayEntry): React.ReactNode {
    if (e.isDoubleParsha) return null; // a combined aliyah is edited whole, via combinedActionsFor
    switch (e.kind) {
      case 'standard': return standardActions(e);
      case 'holiday':  return holidayActions(e);
      case 'weekday':  return weekdayActions(e);
      case 'hosafah':  return hosafahActions(e);
      default:         return null;
    }
  }

  const rowActions: RowActions | undefined = crud.canWrite ? rowActionsFor : undefined;

  // A combined aliyah is one aliyah stored as a row per parsha it spans, so it is edited and deleted
  // whole. A projected future re-read has no records, so it gets no controls.
  function combinedActionsFor(g: CombinedAliyah): React.ReactNode {
    const records = g.components.map(c => crud.readingsById.get(readingKey(c.parsha, c.aliyah, c.displayDate)));
    if (records.some(r => !r)) return null;
    const unit = readingsOnly(g.summary.displayDate, records as ReadingRecord[]);
    return editDeleteIcons(
      () => crud.session.startEdit(unit),
      () => crud.session.confirmDeleteSession(unit, `${g.summary.pairNameEn} aliyah ${g.summary.combinedAliyah}`),
    );
  }

  // A session can be edited as a whole once it holds more than one aliyah, counting a combined aliyah once.
  function sessionActionsFor(date: string, service: Service): React.ReactNode {
    const session = crud.session.sessionFor(date, service);
    const count = crud.session.aliyahCount(session);
    if (count < 2) return null;
    return (
      <EditDeletePair
        editLabel={`Edit all ${count} aliyot`} deleteLabel="Delete all"
        onEdit={() => crud.session.startEdit(session)}
        onDelete={() => crud.session.confirmDeleteSession(session, `all ${count} aliyot`)}
      />
    );
  }

  const combinedActions = crud.canWrite ? combinedActionsFor : undefined;
  const sessionActions: SessionActionsFor | undefined = crud.canWrite ? sessionActionsFor : undefined;

  const upcoming = readings.filter(r => r.displayDate > TODAY_STR)
    .sort((a, b) => new Date(a.displayDate).getTime() - new Date(b.displayDate).getTime());
  const past = readings.filter(r => r.displayDate <= TODAY_STR)
    .sort((a, b) => new Date(b.displayDate).getTime() - new Date(a.displayDate).getTime());

  const byYearPast     = groupReadingsByYear(past);
  const byYearUpcoming = groupReadingsByYear(upcoming);
  const pastYears      = [...byYearPast.keys()];
  const upcomingYears  = [...byYearUpcoming.keys()];

  return (
    <Box>
      {crud.canWrite && (
        <>
          <div className="add-reading-section">
            <CollapsibleRow summary={<Text fw={600}>Add a Reading</Text>}>
              <div className="add-reading-body">
                <AddReadingForm
                  form={crud.add.form} setField={crud.add.setField} editId={null} recreate={false} locked={false} msg={crud.add.msg}
                  formTitle="Add Reading" submitLabel="Add Reading"
                  doRecreate={() => {}} submit={() => void crud.add.submit()} resetForm={crud.add.reset}
                  parshaOptions={crud.addOptions.parshaOptions} aliyahOptions={crud.addOptions.aliyahOptions}
                  selectAllValues={crud.addOptions.selectAllValues}
                  inModal
                />
              </div>
            </CollapsibleRow>
          </div>
          <Modal opened={crud.edit.open} onClose={crud.edit.close} title={crud.edit.formTitle} size="lg" centered>
            <AddReadingForm
              form={crud.edit.form} setField={crud.edit.setField} editId={crud.edit.editId} recreate={crud.edit.recreate} locked={crud.edit.locked} msg={crud.edit.msg}
              formTitle={crud.edit.formTitle} submitLabel={crud.edit.submitLabel}
              doRecreate={crud.edit.doRecreate} submit={() => void crud.edit.submit()} resetForm={crud.edit.close}
              parshaOptions={crud.editOptions.parshaOptions} aliyahOptions={crud.editOptions.aliyahOptions}
              selectAllValues={crud.editOptions.selectAllValues}
              inModal
            />
          </Modal>
          <Modal opened={crud.session.open} onClose={crud.session.close} title="Edit Session" size="lg" centered>
            <SessionEditForm session={crud.session} />
          </Modal>
        </>
      )}

      {stats && (
        <Group justify="flex-end" mb={4}>
          <Button variant="subtle" size="xs" onClick={() => setWhatIfOpen(true)}>Preview future %</Button>
        </Group>
      )}

      {readings.length === 0 ? (
        <EmptyState icon="📖" message="No readings match the current filters." />
      ) : (
        <>
          {upcomingYears.length > 0 && (
            <div className="upcoming-section">
              <div className="upcoming-hdr">Upcoming Readings</div>
              {upcomingYears.map(yr => (
                <YearGroup key={yr} yr={yr} group={byYearUpcoming.get(yr)!} newestFirst={false} SEFER_MAP={SEFER_MAP}
                           rowActions={rowActions} combinedActions={combinedActions} sessionActions={sessionActions} />
              ))}
            </div>
          )}
          {pastYears.map(yr => (
            <YearGroup key={yr} yr={yr} group={byYearPast.get(yr)!} newestFirst SEFER_MAP={SEFER_MAP}
                       rowActions={rowActions} combinedActions={combinedActions} sessionActions={sessionActions} />
          ))}
        </>
      )}
    </Box>
  );
}
