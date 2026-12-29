/** File types the "Import DB" picker offers on platforms that understand extensions. */
export const DB_FILE_ACCEPT = '.db,.sqlite,.sqlite3,application/vnd.sqlite3';

type BrowserInfo = Pick<Navigator, 'userAgent' | 'maxTouchPoints'>;

// iPadOS calls itself a Macintosh, so a touch screen is what tells it apart from a Mac.
function isIosBrowser({ userAgent, maxTouchPoints }: BrowserInfo): boolean {
  return /iPhone|iPad|iPod/.test(userAgent) || (userAgent.includes('Macintosh') && maxTouchPoints > 1);
}

/**
 * The `accept` attribute for the DB import file input.
 *
 * iOS maps `accept` to system file types (UTIs), and `.db` has none, so a backup named
 * `*.db` shows up greyed out in the Files picker, both in the app and in any iOS browser.
 * There we offer every file instead; the import itself rejects anything without the
 * SQLite header.
 *
 * @param platform `Capacitor.getPlatform()`: 'ios', 'android' or 'web'
 * @param browser  `navigator`, which is how an iOS browser is told apart on 'web'
 */
export function dbFileAccept(platform: string, browser: BrowserInfo): string | undefined {
  return platform === 'ios' || isIosBrowser(browser) ? undefined : DB_FILE_ACCEPT;
}
