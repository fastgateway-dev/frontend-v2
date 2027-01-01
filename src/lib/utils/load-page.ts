/**
 * Goes to `path` with a full page load, so nothing in memory survives: no
 * store, cache or half-finished save of the person who was here. The refresh
 * cookie carries a session over.
 */
export const loadPage = (path: string): void => {
  // The browser's Back button can bring this page back from memory as it was
  // left. Load it afresh then, for the same reason.
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) window.location.reload();
  });
  window.location.href = path;
};
