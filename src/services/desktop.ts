// Presentation and caching only. Authorisation is always enforced by the API.
export const desktopApp = typeof navigator !== 'undefined' && /\bElectron\//.test(navigator.userAgent);
