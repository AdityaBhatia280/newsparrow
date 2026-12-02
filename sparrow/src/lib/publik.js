// publik's sign-in and plans, shown in a frame over Sparrow's page (publikhq.com/embed.js), so nobody leaves Sparrow.
// The frame address is not a secret; the person's publik key never reaches the browser.

let loading = null;

/** publik's embed script, loaded once. Resolves to window.Publik, or null when it can't load (then use the plain link). */
export function loadPublik() {
  if (window.Publik) return Promise.resolve(window.Publik);
  if (loading) return loading;
  loading = new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = "https://publikhq.com/embed.js";
    script.async = true;
    const timer = setTimeout(() => resolve(window.Publik || null), 8000);
    script.onload = () => {
      clearTimeout(timer);
      resolve(window.Publik || null);
    };
    script.onerror = () => {
      clearTimeout(timer);
      loading = null;
      resolve(null);
    };
    document.head.appendChild(script);
  });
  return loading;
}

/** Shows `embedUrl` in a frame over the page and waits until it closes. False when the frame couldn't open. */
export async function openPublikFrame(embedUrl) {
  if (!embedUrl) return false;
  const Publik = await loadPublik();
  if (!Publik?.signIn) return false;
  await Publik.signIn({ embedUrl }).catch(() => null);
  return true;
}
