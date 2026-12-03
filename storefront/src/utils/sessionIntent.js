// Browser state guards response ordering; the server remains the authorization boundary.
let fallbackEpoch = 0;
let fallbackSignedOut = false;
export const STORE_SIGNOUT_KEY = 'ehub_store_signed_out';
const INTENT_KEY = 'ehub_store_session_intent';
export const sessionIntent = () => {
  try { return localStorage.getItem(INTENT_KEY) || 'initial'; }
  catch { return String(fallbackEpoch); }
};
export const locallySignedOut = () => {
  try { return localStorage.getItem(STORE_SIGNOUT_KEY) === '1'; }
  catch { return fallbackSignedOut; }
};
export const changeSessionIntent = (signedOut) => {
  fallbackEpoch += 1;
  fallbackSignedOut = signedOut;
  try {
    localStorage.setItem(INTENT_KEY, crypto.randomUUID());
    if (signedOut) localStorage.setItem(STORE_SIGNOUT_KEY, '1');
    else localStorage.removeItem(STORE_SIGNOUT_KEY);
  } catch { /* response epochs still protect this tab if storage is unavailable */ }
};
