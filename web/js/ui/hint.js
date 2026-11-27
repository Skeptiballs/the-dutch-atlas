// The one-time first-visit hint (NOTES §16): a small cartouche under the top bar, "Click a city or a province to
// explore". It goes when dismissed or after the first selection, and is remembered in localStorage.
const KEY = "dutchatlas.hint.seen";

const seen = () => {
  try { return localStorage.getItem(KEY) === "1"; } catch { return false; }
};
const remember = () => {
  try { localStorage.setItem(KEY, "1"); } catch { /* private window or blocked storage: show it again next time */ }
};

export function initHint() {
  const el = document.getElementById("hint");
  if (!el || seen() || /[?&]hint=0/.test(location.search)) return { done() {} };
  el.innerHTML = `<span class="hint-ic" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24"><path d="M7 3.5l11.5 9.2-5.3.6 3.1 6.4-2.5 1.2-3.1-6.4L7 18Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg></span>
    <span class="hint-t">Click a city or a province to explore</span>
    <button type="button" class="hint-x" aria-label="Dismiss the hint">✕</button>`;
  el.hidden = false;
  let gone = false;
  const done = () => {
    if (gone) return;
    gone = true;
    remember();
    el.classList.add("out");
    setTimeout(() => (el.hidden = true), 260);
  };
  el.querySelector(".hint-x").onclick = done;
  return { done };
}
