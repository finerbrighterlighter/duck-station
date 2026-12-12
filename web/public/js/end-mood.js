/**
 * end-mood.js: the end-card mood line on a post.
 *   <span class="mood" data-mood="I am disappointed."></span>
 * The mood shows once, for a few seconds, when the end card scrolls into view.
 * It never stays in the page.
 */

/** Show text in el for ms, then clear it. */
export function flash(el, text, ms = 4000) {
  if (!el) return;
  clearTimeout(el._flashTimer);
  el.classList.remove("gone");
  el.textContent = text;
  el._flashTimer = setTimeout(() => {
    el.classList.add("gone");
    setTimeout(() => { el.textContent = ""; el.classList.remove("gone"); }, 700);
  }, ms);
}

function armMood(el) {
  if (!("IntersectionObserver" in window)) return;
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) {
      io.disconnect();
      flash(el, el.dataset.mood, 4000);
    }
  }, { threshold: 0.6 });
  io.observe(el.closest(".done") || el);
}

if (typeof document !== "undefined") {
  document.querySelectorAll("[data-mood]").forEach(armMood);
}
