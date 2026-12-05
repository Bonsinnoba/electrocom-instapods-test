// An open tab can reference a removed content-hashed chunk after deployment.
// Recover once per five minutes; persistent failures must never cause a loop.
export function installChunkRecovery(target = window) {
  target.addEventListener('vite:preloadError', event => {
    if (target.navigator.onLine === false) return;
    const key = 'ehub_chunk_recovery_at';
    const now = Date.now();
    try {
      const previous = Number(target.sessionStorage.getItem(key));
      if (previous && now - previous < 300000) return;
      target.sessionStorage.setItem(key, String(now));
    } catch { return; }
    event.preventDefault();
    target.location.reload();
  });
}
