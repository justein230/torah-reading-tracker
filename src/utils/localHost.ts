// True when a request's Host header names this machine's loopback interface, on any port.
//
// The desktop app's server has no login, so this is what stops DNS rebinding: a website that points
// its own domain at 127.0.0.1 can reach the server, but the browser still sends that domain as Host.
export function isLocalHost(host: string | undefined): boolean {
  return /^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(host ?? '');
}
