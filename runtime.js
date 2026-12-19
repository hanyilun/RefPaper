// The Node server redirects every page to /b/<id>/. A static deployment
// serves this same directory at its root or at a project-specific subpath.
export const browserMode = typeof location !== 'undefined' && !/^\/b\/[a-z0-9-]+\//.test(location.pathname);

export function saveOnExit(operation, browser) {
  if (browser) return browser.onExit(operation);
  navigator.sendBeacon('api/op', new Blob([JSON.stringify(operation)], { type: 'application/json' }));
}
