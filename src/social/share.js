// Absolute links that work wherever the app is hosted (hash routing).
export const shareUrl = (path) => `${window.location.origin}${window.location.pathname}#${path}`;
export const profilePath = (uid) => `/u/${uid}`;
export const listPath = (id) => `/list/${id}`;

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    return false;
  }
}
