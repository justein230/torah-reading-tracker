import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../../helpers/renderWithProviders.js';
import { makeCtx } from '../../helpers/appContextMock.js';
import type { AuthStatus } from '../../../src/types/index.js';

vi.mock('../../../src/context/AppContext.js', () => ({ useApp: vi.fn() }));
import { useApp } from '../../../src/context/AppContext.js';

const fetchAuthStatus  = vi.fn();
const login            = vi.fn();
const logout           = vi.fn();
const changePassword   = vi.fn();
vi.mock('../../../src/api.js', async () => {
  const actual = await vi.importActual<typeof import('../../../src/api.js')>('../../../src/api.js');
  return {
    ...actual,
    fetchAuthStatus: () => fetchAuthStatus(),
    login: (p: string) => login(p),
    logout: () => logout(),
    changePassword: (c: string, n: string) => changePassword(c, n),
  };
});

const exportExcel = vi.fn();
const exportDb     = vi.fn();
vi.mock('../../../src/utils/export.js', () => ({
  exportExcel: (name: string) => exportExcel(name),
  exportDb: (name: string) => exportDb(name),
  saveDbToDocuments: vi.fn(),
  saveExcelToDocuments: vi.fn(),
  documentsExportPath: (n: string) => `Torah Tracker/${n}`,
}));

const importDb = vi.fn();
vi.mock('../../../src/utils/import.js', () => ({ importDb: (f: File) => importDb(f) }));

let confirmCallback: (() => void) | null = null;
vi.mock('@mantine/modals', () => ({
  modals: {
    openConfirmModal: vi.fn((opts: { onConfirm: () => void }) => { confirmCallback = opts.onConfirm; }),
  },
}));

const notificationsShow = vi.fn();
vi.mock('@mantine/notifications', () => ({ notifications: { show: (...a: unknown[]) => notificationsShow(...a) } }));

const platform = vi.hoisted(() => ({ native: false }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => platform.native, getPlatform: () => (platform.native ? 'android' : 'web') } }));

const listBackups = vi.fn();
vi.mock('../../../src/db/nativeBackups.js', () => ({ listBackups: () => listBackups() }));

import SettingsDrawer from '../../../src/components/SettingsDrawer.js';

const mockUseApp = useApp as unknown as ReturnType<typeof vi.fn>;

function setCtx(overrides: Parameters<typeof makeCtx>[0] = {}) {
  mockUseApp.mockReturnValue(makeCtx({
    allYears: [2024, 2025],
    ...overrides,
  }));
}

const originalReload = globalThis.location.reload;

beforeEach(() => {
  confirmCallback = null;
  platform.native = false;
  notificationsShow.mockClear();
  fetchAuthStatus.mockResolvedValue({ canWrite: false, authMode: 'password', insecureConfig: false } satisfies AuthStatus);
  Object.defineProperty(globalThis, 'location', {
    value: { ...globalThis.location, reload: vi.fn() },
    writable: true,
  });
});

afterEach(() => {
  Object.defineProperty(globalThis, 'location', { value: { ...globalThis.location, reload: originalReload }, writable: true });
});

describe('SettingsDrawer — filters', () => {
  it('resets filters when "Reset all filters" is clicked', () => {
    setCtx({ canWrite: false });
    const setFilters = vi.fn();
    setCtx({ canWrite: false, setFilters });
    renderWithProviders(<SettingsDrawer opened onClose={vi.fn()} />);

    fireEvent.click(screen.getByText('Reset all filters'));
    expect(setFilters).toHaveBeenCalledWith({
      sefarim: [], years: [], includeFutureDates: true, pctMode: 'pseukim', showHolidayRing: false, showWeekdayRing: false,
    });
  });

  it('toggles the "Show re-reads" switch through setFilters', () => {
    const setFilters = vi.fn();
    setCtx({ canWrite: false, setFilters });
    renderWithProviders(<SettingsDrawer opened onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole('switch', { name: 'Show re-reads Show additional readings in Reading Log' }));
    expect(setFilters).toHaveBeenCalled();
  });
});

describe('SettingsDrawer — login', () => {
  it('shows the login form when not authenticated in password mode', async () => {
    setCtx({ canWrite: false });
    renderWithProviders(<SettingsDrawer opened onClose={vi.fn()} />);
    await screen.findByText('Log in');
  });

  it('does not show the login form when auth is not password-based', async () => {
    fetchAuthStatus.mockResolvedValue({ authMode: 'none', insecureConfig: false });
    setCtx({ canWrite: false });
    renderWithProviders(<SettingsDrawer opened onClose={vi.fn()} />);
    await waitFor(() => expect(fetchAuthStatus).toHaveBeenCalled());
    expect(screen.queryByText('Log in')).not.toBeInTheDocument();
  });

  it('shows an error on incorrect password and does not refresh canWrite', async () => {
    login.mockResolvedValue(false);
    const refreshAuthStatus = vi.fn();
    setCtx({ canWrite: false, refreshAuthStatus });
    renderWithProviders(<SettingsDrawer opened onClose={vi.fn()} />);
    await screen.findByText('Log in');

    fireEvent.change(screen.getByLabelText('Admin password'), { target: { value: 'wrong' } });
    fireEvent.click(screen.getByText('Log in'));

    await screen.findByText('Incorrect password');
    expect(refreshAuthStatus).not.toHaveBeenCalled();
  });

  it('logs in successfully and refreshes canWrite', async () => {
    login.mockResolvedValue(true);
    const refreshAuthStatus = vi.fn();
    setCtx({ canWrite: false, refreshAuthStatus });
    renderWithProviders(<SettingsDrawer opened onClose={vi.fn()} />);
    await screen.findByText('Log in');

    fireEvent.change(screen.getByLabelText('Admin password'), { target: { value: 'right' } });
    fireEvent.click(screen.getByText('Log in'));

    await waitFor(() => expect(refreshAuthStatus).toHaveBeenCalled());
    expect(login).toHaveBeenCalledWith('right');
  });
});

describe('SettingsDrawer — writable actions', () => {
  it('shows export/import/change-password/logout controls when canWrite is true', async () => {
    setCtx({ canWrite: true });
    renderWithProviders(<SettingsDrawer opened onClose={vi.fn()} />);
    await waitFor(() => expect(fetchAuthStatus).toHaveBeenCalled());

    expect(screen.getByText('Export to Excel')).toBeInTheDocument();
    expect(screen.getByText('Export DB (.sqlite)')).toBeInTheDocument();
    expect(screen.getByText('Import DB (.sqlite)')).toBeInTheDocument();
    expect(screen.getByText('Change password')).toBeInTheDocument();
    expect(screen.getByText('Log out')).toBeInTheDocument();
  });

  it('offers the Backups list only in the native app', async () => {
    setCtx({ canWrite: true });
    renderWithProviders(<SettingsDrawer opened onClose={vi.fn()} />);
    await waitFor(() => expect(fetchAuthStatus).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Backups' })).not.toBeInTheDocument();
  });

  describe('in the desktop app', () => {
    const openBackupsFolder = vi.fn();
    beforeEach(() => { (globalThis as { torahElectron?: unknown }).torahElectron = { isElectron: true, log: vi.fn(), openBackupsFolder }; });
    afterEach(() => { delete (globalThis as { torahElectron?: unknown }).torahElectron; });

    it('opens the backups folder', async () => {
      openBackupsFolder.mockResolvedValue('');
      setCtx({ canWrite: true });
      renderWithProviders(<SettingsDrawer opened onClose={vi.fn()} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Open backups folder' }));
      await waitFor(() => expect(openBackupsFolder).toHaveBeenCalled());
      expect(notificationsShow).not.toHaveBeenCalled();
    });

    it('reports a folder that could not be opened', async () => {
      openBackupsFolder.mockResolvedValue('No such directory');
      setCtx({ canWrite: true });
      renderWithProviders(<SettingsDrawer opened onClose={vi.fn()} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Open backups folder' }));
      await waitFor(() => expect(notificationsShow).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('No such directory') })));
    });
  });

  it('shows no backups folder button outside the desktop app', async () => {
    setCtx({ canWrite: true });
    renderWithProviders(<SettingsDrawer opened onClose={vi.fn()} />);
    await waitFor(() => expect(fetchAuthStatus).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Open backups folder' })).not.toBeInTheDocument();
  });

  it('opens the Backups list from its button on native', async () => {
    platform.native = true;
    listBackups.mockResolvedValue([]);
    setCtx({ canWrite: true });
    renderWithProviders(<SettingsDrawer opened onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Backups' }));
    expect(await screen.findByText('No backups yet.')).toBeInTheDocument();
  });

  it('opens the export dialog when "Export to Excel" is clicked', async () => {
    setCtx({ canWrite: true });
    renderWithProviders(<SettingsDrawer opened onClose={vi.fn()} />);
    await screen.findByText('Export to Excel');

    fireEvent.click(screen.getByText('Export to Excel'));
    fireEvent.click(await screen.findByRole('button', { name: 'Download' }));
    await waitFor(() => expect(exportExcel).toHaveBeenCalledWith(expect.stringMatching(/^torah-readings-\d{8}\.xlsx$/)));
  });

  it('opens the export dialog when "Export DB (.sqlite)" is clicked', async () => {
    setCtx({ canWrite: true });
    renderWithProviders(<SettingsDrawer opened onClose={vi.fn()} />);
    await screen.findByText('Export DB (.sqlite)');

    fireEvent.click(screen.getByText('Export DB (.sqlite)'));
    fireEvent.click(await screen.findByRole('button', { name: 'Download' }));
    await waitFor(() => expect(exportDb).toHaveBeenCalledWith(expect.stringMatching(/^torah-\d{8}\.db$/)));
  });

  it('calls logout and refreshes canWrite', async () => {
    const refreshAuthStatus = vi.fn();
    setCtx({ canWrite: true, refreshAuthStatus });
    renderWithProviders(<SettingsDrawer opened onClose={vi.fn()} />);
    await screen.findByText('Log out');

    fireEvent.click(screen.getByText('Log out'));
    await waitFor(() => expect(logout).toHaveBeenCalled());
    expect(refreshAuthStatus).toHaveBeenCalled();
  });

  it('shows an error message when change-password fails', async () => {
    changePassword.mockResolvedValue({ ok: false, error: 'Too short' });
    setCtx({ canWrite: true });
    renderWithProviders(<SettingsDrawer opened onClose={vi.fn()} />);
    await screen.findByText('Change password');

    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'old' } });
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'x' } });
    fireEvent.click(screen.getByText('Change password'));

    await screen.findByText('Too short');
  });

  it('shows a success notification when change-password succeeds', async () => {
    changePassword.mockResolvedValue({ ok: true });
    setCtx({ canWrite: true });
    renderWithProviders(<SettingsDrawer opened onClose={vi.fn()} />);
    await screen.findByText('Change password');

    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'old' } });
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'newlongpassword' } });
    fireEvent.click(screen.getByText('Change password'));

    await waitFor(() => expect(notificationsShow).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Password changed' }),
    ));
  });
});

describe('SettingsDrawer — import flow', () => {
  function selectFile(file: File) {
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });
  }

  it('opens a confirm modal on file selection and shows a success notification on confirm', async () => {
    importDb.mockResolvedValue({ ok: true });
    setCtx({ canWrite: true });
    renderWithProviders(<SettingsDrawer opened onClose={vi.fn()} />);
    await screen.findByText('Import DB (.sqlite)');

    const file = new File(['x'], 'backup.db', { type: 'application/vnd.sqlite3' });
    selectFile(file);

    expect(confirmCallback).not.toBeNull();
    await confirmCallback!();

    expect(importDb).toHaveBeenCalledWith(file);
    await waitFor(() => expect(notificationsShow).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Database imported. Reloading…' }),
    ));
    expect(globalThis.location.reload).toHaveBeenCalled();
  });

  it('shows an error notification and does not reload when import fails', async () => {
    importDb.mockResolvedValue({ ok: false, error: 'Not a valid database' });
    setCtx({ canWrite: true });
    renderWithProviders(<SettingsDrawer opened onClose={vi.fn()} />);
    await screen.findByText('Import DB (.sqlite)');

    const file = new File(['x'], 'backup.db', { type: 'application/vnd.sqlite3' });
    selectFile(file);
    await confirmCallback!();

    await waitFor(() => expect(notificationsShow).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Not a valid database' }),
    ));
    expect(globalThis.location.reload).not.toHaveBeenCalled();
  });

  it('does nothing when no file is selected', () => {
    setCtx({ canWrite: true });
    renderWithProviders(<SettingsDrawer opened onClose={vi.fn()} />);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [] } });
    expect(confirmCallback).toBeNull();
  });
});
