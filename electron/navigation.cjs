// Where a link in the app may go. Kept apart from main.cjs so it can be tested without Electron.

// True for a URL served by the app itself, which may load in the app window.
function isAppUrl(url, appUrl) {
  return URL.canParse(url) && new URL(url).origin === new URL(appUrl).origin;
}

// True for a URL safe to hand to the system browser. Other schemes (file:, custom protocol
// handlers) could launch things, so they are dropped.
function isWebUrl(url) {
  return URL.canParse(url) && ['http:', 'https:'].includes(new URL(url).protocol);
}

module.exports = { isAppUrl, isWebUrl };
