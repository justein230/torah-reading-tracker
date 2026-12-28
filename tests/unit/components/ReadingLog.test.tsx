import { screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi, type Mock } from 'vitest';
import ReadingLog from '../../../src/components/ReadingLog.js';
import { renderWithProviders } from '../../helpers/renderWithProviders.js';
import { makeCtx, MOCK_SEFER, MOCK_PARSHA } from '../../helpers/appContextMock.js';
import { makeRow, makeHosafah, makeOA, makeWR, makeSpecial } from '../../helpers/fixtures.js';
import type { ReadingRecord } from '../../../src/types/index.js';
import { computeStats } from '../../../src/compute.js';

vi.mock('../../../src/context/AppContext.js', () => ({ useApp: vi.fn() }));
import { useApp } from '../../../src/context/AppContext.js';

// The CRUD hook is exercised in tests/unit/hooks/useReadingCrud.test.tsx; here we mock it so the log's
// own wiring (add-card gating, per-row action resolution) can be tested in isolation. readingKey stays
// real so the standard-row parsha|aliyah|date lookup matches production.
vi.mock('../../../src/hooks/useReadingCrud.js', async () => {
  const actual = await vi.importActual<typeof import('../../../src/hooks/useReadingCrud.js')>('../../../src/hooks/useReadingCrud.js');
  return { ...actual, useReadingCrud: vi.fn() };
});
import { useReadingCrud, readingKey } from '../../../src/hooks/useReadingCrud.js';

vi.mock('../../../src/components/AddReadingForm.js', () => ({
  AddReadingForm: (props: { formTitle: string }) => <div data-testid={`form-${props.formTitle}`} />,
}));

type Crud = ReturnType<typeof useReadingCrud>;

function makeCrud(over: Partial<Crud> = {}): Crud {
  return {
    canWrite: false,
    readingsById: new Map(),
    loadReadings: vi.fn(),
    edit: {
      open: false, form: {}, setField: vi.fn(), editId: null, editSpecialId: null, editWeekdayId: null,
      editHosafahId: null, recreate: false, locked: false, msg: { text: '', error: false },
      startEdit: vi.fn(), startEditSpecial: vi.fn(), startEditWeekday: vi.fn(), startEditHosafah: vi.fn(),
      doRecreate: vi.fn(), close: vi.fn(), submit: vi.fn(), formTitle: 'Edit Reading', submitLabel: 'Save Changes',
    },
    editOptions: { parshaOptions: [], aliyahOptions: [] },
    session: {
      open: false, records: null, sections: [], details: null, edit: null, msg: '',
      setDate: vi.fn(), setOccasion: vi.fn(), setLocation: vi.fn(), setPicked: vi.fn(),
      // An empty session by default: no edit-all controls unless a test supplies records.
      sessionFor: vi.fn((date: string, service: string) => ({ date, service, readings: [], special: [], weekday: [], hosafot: [] })),
      aliyahCount: vi.fn(() => 0),
      startEdit: vi.fn(), close: vi.fn(), submit: vi.fn(), confirmDeleteSession: vi.fn(),
    },
    confirmDelete: vi.fn(), confirmDeleteSpecial: vi.fn(), confirmDeleteWeekday: vi.fn(), confirmDeleteHosafah: vi.fn(),
    ...over,
  } as unknown as Crud;
}

beforeEach(() => {
  (useReadingCrud as Mock).mockReturnValue(makeCrud());
});

const ROW_DEFAULTS = { sefer: MOCK_SEFER, parsha: MOCK_PARSHA };

describe('ReadingLog — empty state', () => {
  it('shows EmptyState when there are no read rows and no hosafot', () => {
    (useApp as Mock).mockReturnValue(makeCtx({ allRows: [], hosafotReadings: [] }));
    renderWithProviders(<ReadingLog />);
    expect(screen.getByText('No readings match the current filters.')).toBeInTheDocument();
  });

  it('shows EmptyState when rows exist but none are read', () => {
    const row = makeRow({ ...ROW_DEFAULTS, isRead: false, orig: '' });
    (useApp as Mock).mockReturnValue(makeCtx({ allRows: [row], hosafotReadings: [] }));
    renderWithProviders(<ReadingLog />);
    expect(screen.getByText('No readings match the current filters.')).toBeInTheDocument();
  });

  it('shows EmptyState when sefer filter excludes all read rows', () => {
    const row = makeRow({ ...ROW_DEFAULTS, isRead: true, orig: '2020-01-01', yearRead: 2020 });
    (useApp as Mock).mockReturnValue(makeCtx({
      allRows: [row],
      hosafotReadings: [],
      filters: { sefarim: ['שְׁמוֹת'], years: [], includeFutureDates: false, pctMode: 'pseukim', showHolidayRing: false, showWeekdayRing: false },
    }));
    renderWithProviders(<ReadingLog />);
    expect(screen.getByText('No readings match the current filters.')).toBeInTheDocument();
  });
});

describe('ReadingLog — past readings grouped by year', () => {
  it('renders a year group with aliyot/pseukim/pct summary', () => {
    const row = makeRow({ ...ROW_DEFAULTS, isRead: true, orig: '2020-03-01', yearRead: 2020, pseukim: 30, verseEnd: 30 });
    (useApp as Mock).mockReturnValue(makeCtx({ allRows: [row], hosafotReadings: [], stats: { totalPseukim: 600 } as never }));
    renderWithProviders(<ReadingLog />);
    expect(screen.getByText('2020')).toBeInTheDocument();
    expect(screen.getByText('1 aliyah · 30 pseukim · 5.00%')).toBeInTheDocument();
  });

  it('counts a maftir’s verses once in the year totals', () => {
    const seventh = makeRow({ ...ROW_DEFAULTS, isRead: true, orig: '2020-03-01', yearRead: 2020, aliyah: 7 });
    const maftir  = makeRow({ ...ROW_DEFAULTS, isRead: true, orig: '2020-03-02', yearRead: 2020, aliyah: 8, pseukim: 3, verseStart: 8 });
    (useApp as Mock).mockReturnValue(makeCtx({ allRows: [seventh, maftir], hosafotReadings: [], stats: { totalPseukim: 500 } as never }));
    renderWithProviders(<ReadingLog />);
    expect(screen.getByText('2 aliyot · 10 pseukim · 2.00%')).toBeInTheDocument();
  });

  it('counts a maftir’s verses once on the day card too, and counts a maftir read on its own day', () => {
    const read = { ...ROW_DEFAULTS, isRead: true, yearRead: 2020 };
    const seventh = makeRow({ ...read, orig: '2020-03-07', aliyah: 7 });
    const maftir  = makeRow({ ...read, orig: '2020-03-07', aliyah: 8, pseukim: 3, verseStart: 8 });
    (useApp as Mock).mockReturnValue(makeCtx({ allRows: [seventh, maftir], stats: { totalPseukim: 500 } as never }));
    renderWithProviders(<ReadingLog />);
    expect(screen.getByText('2 aliyot')).toBeInTheDocument();
    expect(screen.getByText('10 pseukim')).toBeInTheDocument();
    expect(screen.getByText('2.00%', { selector: '.ri-pct' })).toBeInTheDocument();
  });

  it('respects the year filter', () => {
    const row2020 = makeRow({ ...ROW_DEFAULTS, isRead: true, orig: '2020-03-01', yearRead: 2020 });
    const row2021 = makeRow({ ...ROW_DEFAULTS, isRead: true, orig: '2021-03-01', yearRead: 2021, aliyah: 2 });
    (useApp as Mock).mockReturnValue(makeCtx({
      allRows: [row2020, row2021],
      hosafotReadings: [],
      filters: { sefarim: [], years: [2021], includeFutureDates: false, pctMode: 'pseukim', showHolidayRing: false, showWeekdayRing: false },
    }));
    renderWithProviders(<ReadingLog />);
    expect(screen.queryByText('2020')).not.toBeInTheDocument();
    expect(screen.getByText('2021')).toBeInTheDocument();
  });
});

describe('ReadingLog — same-day grouping into a DayCard', () => {
  it('groups multiple aliyot read on the same day under one summary row', () => {
    const r1 = makeRow({ ...ROW_DEFAULTS, isRead: true, orig: '2020-03-01', yearRead: 2020, aliyah: 1, pseukim: 10 });
    const r2 = makeRow({ ...ROW_DEFAULTS, isRead: true, orig: '2020-03-01', yearRead: 2020, aliyah: 2, pseukim: 20, verseStart: 11, verseEnd: 30 });
    (useApp as Mock).mockReturnValue(makeCtx({ allRows: [r1, r2], hosafotReadings: [] }));
    renderWithProviders(<ReadingLog />);
    expect(screen.getByText('2 aliyot')).toBeInTheDocument();
    expect(screen.getByText('30 pseukim')).toBeInTheDocument();
  });

  it('renders a single entry directly (no DayCard) when only one aliyah was read that day', () => {
    const row = makeRow({ ...ROW_DEFAULTS, isRead: true, orig: '2020-03-01', yearRead: 2020, aliyah: 1, pseukim: 10 });
    (useApp as Mock).mockReturnValue(makeCtx({ allRows: [row], hosafotReadings: [] }));
    renderWithProviders(<ReadingLog />);
    expect(screen.queryByText('1 aliyot read')).not.toBeInTheDocument();
  });
});

describe('ReadingLog — future re-reads', () => {
  it('includes a future re-read as an upcoming entry when includeFutureDates is set', () => {
    const row = makeRow({
      ...ROW_DEFAULTS, isRead: true, orig: '2020-01-01', yearRead: 2020,
      hasFuture: true, futDates: ['2099-06-01'],
    });
    (useApp as Mock).mockReturnValue(makeCtx({
      allRows: [row],
      hosafotReadings: [],
      filters: { sefarim: [], years: [], includeFutureDates: true, pctMode: 'pseukim', showHolidayRing: false, showWeekdayRing: false },
    }));
    renderWithProviders(<ReadingLog />);
    expect(screen.getByText('Upcoming Readings')).toBeInTheDocument();
    expect(screen.getByText('2099')).toBeInTheDocument();
  });

  it('omits future re-reads when includeFutureDates is false', () => {
    const row = makeRow({
      ...ROW_DEFAULTS, isRead: true, orig: '2020-01-01', yearRead: 2020,
      hasFuture: true, futDates: ['2099-06-01'],
    });
    (useApp as Mock).mockReturnValue(makeCtx({
      allRows: [row],
      hosafotReadings: [],
      filters: { sefarim: [], years: [], includeFutureDates: false, pctMode: 'pseukim', showHolidayRing: false, showWeekdayRing: false },
    }));
    renderWithProviders(<ReadingLog />);
    expect(screen.queryByText('Upcoming Readings')).not.toBeInTheDocument();
  });
});

describe('ReadingLog — hosafot entries', () => {
  it('includes a hosafah reading in the log', () => {
    const hr = makeHosafah({ sefer: MOCK_SEFER, dateRead: '2020-05-01' });
    (useApp as Mock).mockReturnValue(makeCtx({
      allRows: [],
      hosafotReadings: [hr],
      stats: { totalPseukim: 100 } as never,
    }));
    renderWithProviders(<ReadingLog />);
    expect(screen.getByText('2020')).toBeInTheDocument();
  });

  it('excludes a hosafah reading filtered out by sefer', () => {
    const hr = makeHosafah({ sefer: 'שְׁמוֹת', dateRead: '2020-05-01' });
    (useApp as Mock).mockReturnValue(makeCtx({
      allRows: [],
      hosafotReadings: [hr],
      filters: { sefarim: [MOCK_SEFER], years: [], includeFutureDates: false, pctMode: 'pseukim', showHolidayRing: false, showWeekdayRing: false },
    }));
    renderWithProviders(<ReadingLog />);
    expect(screen.getByText('No readings match the current filters.')).toBeInTheDocument();
  });

  it('excludes a hosafah reading with no dateRead', () => {
    const hr = makeHosafah({ sefer: MOCK_SEFER, dateRead: '' });
    (useApp as Mock).mockReturnValue(makeCtx({ allRows: [], hosafotReadings: [hr] }));
    renderWithProviders(<ReadingLog />);
    expect(screen.getByText('No readings match the current filters.')).toBeInTheDocument();
  });
});

describe('ReadingLog — holiday & weekday readings', () => {
  it('renders a holiday reading and suppresses the standard row it derived', () => {
    // Bo aliyah 5 shows as "read" only because Pesach sub-aliyot covered it: directOrig is empty.
    const derived = makeRow({ ...ROW_DEFAULTS, aliyah: 5, isRead: true, orig: '2024-04-23', directOrig: '', yearRead: 2024, pseukim: 8 });
    const oa = makeOA({ id: 7, sefer: MOCK_SEFER, parsha: MOCK_PARSHA, pseukim: 8, verseEnd: 8 });
    const sr = makeSpecial({ occasionAliyahId: 7, occasionEn: 'Pesach', dateRead: '2024-04-23', pseukim: 8 });
    (useApp as Mock).mockReturnValue(makeCtx({
      allRows: [derived], specialReadings: [sr], occasionAliyot: [oa],
      stats: { totalPseukim: 100 } as never,
    }));
    renderWithProviders(<ReadingLog />);
    // Only the holiday reading is counted — the derived standard row is gone (else it'd be 2 aliyot).
    expect(screen.getByText('1 aliyah · 8 pseukim · 8.00%')).toBeInTheDocument();
  });

  it('renders a weekday reading in the log', () => {
    const wr = makeWR({ sefer: MOCK_SEFER, parsha: MOCK_PARSHA, dateRead: '2024-01-15', pseukim: 5, aliyahNum: 3 });
    (useApp as Mock).mockReturnValue(makeCtx({
      allRows: [], weekdayReadings: [wr], stats: { totalPseukim: 100 } as never,
    }));
    renderWithProviders(<ReadingLog />);
    expect(screen.getByText('2024')).toBeInTheDocument();
    expect(screen.getByText('1 aliyah · 5 pseukim · 5.00%')).toBeInTheDocument();
  });
});

describe('ReadingLog — double parsha grouping', () => {
  const dpRow = (aliyah: number, verseStart: number, verseEnd: number) => makeRow({
    sefer: MOCK_SEFER, parsha: MOCK_PARSHA, verseStart, verseEnd,
    pairName: 'תזריע-מצורע', pairNameEn: 'Tazria-Metzora', combinedAliyah: 1, doubleDates: ['2024-04-13'],
    aliyah, pseukim: verseEnd - verseStart + 1, isRead: true, orig: '2024-04-13', directOrig: '2024-04-13', yearRead: 2024,
  });

  it('collapses the components into one combined-aliyah row counted once in the year totals', () => {
    (useApp as Mock).mockReturnValue(makeCtx({
      allRows: [dpRow(1, 1, 13), dpRow(2, 14, 25), dpRow(3, 26, 31)], hosafotReadings: [],
      stats: { totalPseukim: 1000 } as never,
    }));
    const { container } = renderWithProviders(<ReadingLog />);
    // One combined aliyah, its components' pseukim all counted (13+12+6) — not three separate rows.
    expect(screen.getByText('1 aliyah · 31 pseukim · 3.10%')).toBeInTheDocument();
    // The pair label and the underlying component aliyot both appear (components live in the expansion).
    expect(container.textContent).toContain('תזריע-מצורע');
    expect(container.textContent).toContain('Tazria-Metzora');
  });

  it('does NOT collapse a pairable parsha read standalone', () => {
    // Two aliyot of Balak (a Chukat-Balak pair member) read standalone: each carries pair metadata
    // but no double date, so they stay as ordinary same-day rows, not a combined card.
    const balak = (aliyah: number, pseukim: number) => makeRow({
      sefer: MOCK_SEFER, parsha: MOCK_PARSHA,
      pairName: 'חוקת-בלק', pairNameEn: 'Chukat-Balak', combinedAliyah: 5, doubleDates: [],
      aliyah, pseukim, pct: 1, isRead: true, orig: '2026-07-04', directOrig: '2026-07-04', yearRead: 2026,
    });
    (useApp as Mock).mockReturnValue(makeCtx({ allRows: [balak(1, 10), balak(2, 20)], hosafotReadings: [] }));
    renderWithProviders(<ReadingLog />);
    // Two standalone aliyot grouped only by day (DayCard), never as a double parsha.
    expect(screen.getByText('2 aliyot')).toBeInTheDocument();
    expect(screen.queryByText(/Chukat-Balak/)).not.toBeInTheDocument();
  });
});

describe('ReadingLog — CRUD surface', () => {
  const standardRow = makeRow({
    ...ROW_DEFAULTS, isRead: true, aliyah: 1, orig: '2024-01-01', directOrig: '2024-01-01', yearRead: 2024, pseukim: 10,
  });
  const RECORD: ReadingRecord = {
    id: 1, sefer: MOCK_SEFER, parsha: MOCK_PARSHA, parsha_en: 'Bereishit', aliyah: 1,
    date_read: '2024-01-01', occasion: '', location: '', reading_type: 'standard',
  };

  it('hides the add card when canWrite is false', () => {
    (useApp as Mock).mockReturnValue(makeCtx({ allRows: [standardRow], hosafotReadings: [] }));
    renderWithProviders(<ReadingLog />);
    expect(screen.queryByText('Add a Reading')).not.toBeInTheDocument();
    expect(screen.queryByTestId('form-Add Reading')).not.toBeInTheDocument();
  });

  it('shows the collapsible add card when canWrite is true', async () => {
    (useReadingCrud as Mock).mockReturnValue(makeCrud({ canWrite: true }));
    (useApp as Mock).mockReturnValue(makeCtx({ allRows: [standardRow], hosafotReadings: [] }));
    renderWithProviders(<ReadingLog />);
    expect(screen.getByText('Add a Reading')).toBeInTheDocument();
    expect(screen.queryByTestId('form-Add Reading')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Add a Reading/ }));
    expect(screen.getByTestId('form-Add Reading')).toBeInTheDocument();
  });

  it('renders no row actions when canWrite is false', () => {
    (useApp as Mock).mockReturnValue(makeCtx({ allRows: [standardRow], hosafotReadings: [] }));
    renderWithProviders(<ReadingLog />);
    expect(screen.queryByTitle('Edit')).not.toBeInTheDocument();
    expect(screen.queryByTitle('Delete')).not.toBeInTheDocument();
  });

  it('wires a standard row to edit/delete via its resolved DB record', () => {
    const readingsById = new Map([[readingKey(MOCK_PARSHA, 1, '2024-01-01'), RECORD]]);
    const crud = makeCrud({ canWrite: true, readingsById });
    (useReadingCrud as Mock).mockReturnValue(crud);
    (useApp as Mock).mockReturnValue(makeCtx({ allRows: [standardRow], hosafotReadings: [] }));
    renderWithProviders(<ReadingLog />);

    fireEvent.click(screen.getByTitle('Edit'));
    expect(crud.edit.startEdit).toHaveBeenCalledWith(RECORD);

    fireEvent.click(screen.getByTitle('Delete'));
    expect(crud.confirmDelete).toHaveBeenCalledWith(RECORD, expect.any(String));
  });

  it('shows no actions on a standard row whose record cannot be resolved', () => {
    (useReadingCrud as Mock).mockReturnValue(makeCrud({ canWrite: true, readingsById: new Map() }));
    (useApp as Mock).mockReturnValue(makeCtx({ allRows: [standardRow], hosafotReadings: [] }));
    renderWithProviders(<ReadingLog />);
    expect(screen.queryByTitle('Edit')).not.toBeInTheDocument();
  });

  // A combined aliyah is one aliyah stored as a row per parsha it spans: one edit/delete pair, on the
  // collapsed card itself, acting on all its rows. Its component rows are only a verse breakdown.
  it('edits a double parsha’s combined aliyah whole, from the card, with no controls on its components', async () => {
    const dpRow = (aliyah: number) => makeRow({
      sefer: MOCK_SEFER, parsha: MOCK_PARSHA,
      pairName: 'תזריע-מצורע', pairNameEn: 'Tazria-Metzora', combinedAliyah: 1, doubleDates: ['2024-04-13'],
      aliyah, pseukim: 10, pct: 1, isRead: true, orig: '2024-04-13', directOrig: '2024-04-13', yearRead: 2024,
    });
    const readingsById = new Map([
      [readingKey(MOCK_PARSHA, 1, '2024-04-13'), { ...RECORD, id: 1, aliyah: 1, date_read: '2024-04-13' }],
      [readingKey(MOCK_PARSHA, 2, '2024-04-13'), { ...RECORD, id: 2, aliyah: 2, date_read: '2024-04-13' }],
    ]);
    const crud = makeCrud({ canWrite: true, readingsById });
    (useReadingCrud as Mock).mockReturnValue(crud);
    (useApp as Mock).mockReturnValue(makeCtx({ allRows: [dpRow(1), dpRow(2)], hosafotReadings: [] }));
    renderWithProviders(<ReadingLog />);

    // One pair of controls on the collapsed card.
    expect(screen.getAllByTitle('Edit')).toHaveLength(1);
    await userEvent.click(screen.getByTitle('Edit'));
    expect(crud.session.startEdit).toHaveBeenCalledWith(expect.objectContaining({
      date: '2024-04-13', readings: [expect.objectContaining({ id: 1 }), expect.objectContaining({ id: 2 })],
    }));
    await userEvent.click(screen.getByTitle('Delete'));
    expect(crud.session.confirmDeleteSession).toHaveBeenCalledWith(expect.objectContaining({ date: '2024-04-13' }), 'Tazria-Metzora aliyah 1');

    // Opening the card adds the component rows, without controls of their own.
    await userEvent.click(screen.getByRole('button', { name: /Tazria-Metzora/ }));
    expect(screen.getAllByTitle('Edit')).toHaveLength(1);
  });

  it('gives no controls to a combined aliyah whose rows aren’t all recorded (a projected re-read)', () => {
    const dpRow = (aliyah: number) => makeRow({
      sefer: MOCK_SEFER, parsha: MOCK_PARSHA,
      pairName: 'תזריע-מצורע', pairNameEn: 'Tazria-Metzora', combinedAliyah: 1, doubleDates: ['2024-04-13'],
      aliyah, pseukim: 10, pct: 1, isRead: true, orig: '2024-04-13', directOrig: '2024-04-13', yearRead: 2024,
    });
    const readingsById = new Map([[readingKey(MOCK_PARSHA, 1, '2024-04-13'), { ...RECORD, id: 1, aliyah: 1, date_read: '2024-04-13' }]]);
    (useReadingCrud as Mock).mockReturnValue(makeCrud({ canWrite: true, readingsById }));
    (useApp as Mock).mockReturnValue(makeCtx({ allRows: [dpRow(1), dpRow(2)], hosafotReadings: [] }));
    renderWithProviders(<ReadingLog />);
    expect(screen.queryByTitle('Edit')).toBeNull();
  });

  it('offers edit-all for a session of more than one aliyah, counting aliyot as the reader does', async () => {
    const row = (aliyah: number) => makeRow({ sefer: MOCK_SEFER, parsha: MOCK_PARSHA, aliyah, isRead: true, orig: '2024-04-13', directOrig: '2024-04-13', yearRead: 2024 });
    const crud = makeCrud({ canWrite: true });
    (crud.session.aliyahCount as Mock).mockReturnValue(2);
    (useReadingCrud as Mock).mockReturnValue(crud);
    (useApp as Mock).mockReturnValue(makeCtx({ allRows: [row(1), row(2)], hosafotReadings: [] }));
    renderWithProviders(<ReadingLog />);
    await userEvent.click(screen.getByRole('button', { name: /2 aliyot/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Edit all 2 aliyot' }));
    expect(crud.session.startEdit).toHaveBeenCalledWith(expect.objectContaining({ date: '2024-04-13', service: 'morning' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete all' }));
    expect(crud.session.confirmDeleteSession).toHaveBeenCalledWith(expect.objectContaining({ date: '2024-04-13' }), 'all 2 aliyot');
  });
});

describe('ReadingLog — row actions for non-standard reading kinds', () => {
  it('wires a holiday row to the special-reading edit/delete handlers', () => {
    const oa = makeOA({ id: 7, sefer: MOCK_SEFER, parsha: MOCK_PARSHA });
    const sr = makeSpecial({ id: 21, occasionAliyahId: 7, occasionEn: 'Pesach', dateRead: '2024-04-23', pseukim: 8 });
    const crud = makeCrud({ canWrite: true });
    (useReadingCrud as Mock).mockReturnValue(crud);
    (useApp as Mock).mockReturnValue(makeCtx({
      allRows: [], specialReadings: [sr], occasionAliyot: [oa], hosafotReadings: [],
      stats: { totalPseukim: 100 } as never,
    }));
    renderWithProviders(<ReadingLog />);

    fireEvent.click(screen.getByTitle('Edit'));
    expect(crud.edit.startEditSpecial).toHaveBeenCalledWith(sr);

    fireEvent.click(screen.getByTitle('Delete'));
    expect(crud.confirmDeleteSpecial).toHaveBeenCalledWith(sr);
  });

  it('wires a weekday row to the weekday edit/delete handlers with a readable label', () => {
    const wr = makeWR({
      sefer: MOCK_SEFER, parsha: MOCK_PARSHA, parshaEn: 'Bereishit',
      dateRead: '2024-01-15', pseukim: 5, aliyahNum: 3, id: 31,
    });
    const crud = makeCrud({ canWrite: true });
    (useReadingCrud as Mock).mockReturnValue(crud);
    (useApp as Mock).mockReturnValue(makeCtx({
      allRows: [], weekdayReadings: [wr], hosafotReadings: [], stats: { totalPseukim: 100 } as never,
    }));
    renderWithProviders(<ReadingLog />);

    fireEvent.click(screen.getByTitle('Edit'));
    expect(crud.edit.startEditWeekday).toHaveBeenCalledWith(wr);

    fireEvent.click(screen.getByTitle('Delete'));
    expect(crud.confirmDeleteWeekday).toHaveBeenCalledWith(31, 'Bereishit · aliyah 3');
  });

  it('wires a hosafah row to the hosafah edit/delete handlers with its verse range', () => {
    const hr = makeHosafah({
      id: 41, sefer: MOCK_SEFER, dateRead: '2024-05-01', parsha1En: 'Bereishit',
      chapterStart: 1, verseStart: 1, chapterEnd: 1, verseEnd: 5,
    });
    const crud = makeCrud({ canWrite: true });
    (useReadingCrud as Mock).mockReturnValue(crud);
    (useApp as Mock).mockReturnValue(makeCtx({
      allRows: [], hosafotReadings: [hr], stats: { totalPseukim: 100 } as never,
    }));
    renderWithProviders(<ReadingLog />);

    fireEvent.click(screen.getByTitle('Edit'));
    expect(crud.edit.startEditHosafah).toHaveBeenCalledWith(hr);

    fireEvent.click(screen.getByTitle('Delete'));
    expect(crud.confirmDeleteHosafah).toHaveBeenCalledWith(41, 'Bereishit · 1:1–1:5');
  });
});

describe('ReadingLog — Preview future % opener', () => {
  const FILTERS = { sefarim: [], years: [], includeFutureDates: false, pctMode: 'pseukim', showHolidayRing: false, showWeekdayRing: false };

  it('opens the preview flyout via the context setter', () => {
    const setWhatIfOpen = vi.fn();
    const stats = computeStats([], [], [], {}, FILTERS);
    (useApp as Mock).mockReturnValue(makeCtx({ allRows: [], hosafotReadings: [], stats, setWhatIfOpen }));
    renderWithProviders(<ReadingLog />);
    fireEvent.click(screen.getByRole('button', { name: 'Preview future %' }));
    expect(setWhatIfOpen).toHaveBeenCalledWith(true);
  });

  it('is hidden until stats have loaded', () => {
    (useApp as Mock).mockReturnValue(makeCtx({ allRows: [], hosafotReadings: [], stats: null }));
    renderWithProviders(<ReadingLog />);
    expect(screen.queryByRole('button', { name: 'Preview future %' })).not.toBeInTheDocument();
  });
});
