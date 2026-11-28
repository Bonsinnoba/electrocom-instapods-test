/** Read optional local preferences without breaking render when storage fails. */
export function readStoredJson(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    if (value === null || typeof value !== 'object' || Array.isArray(value) !== Array.isArray(fallback)) return fallback;
    return value;
  } catch {
    return fallback;
  }
}
