// The color theme. Runs in <head> on every page, so the saved theme applies before the page draws (no flash).
// Dark blue ("sky") is the default; "light" is the visitor's choice, kept in this browser only.
// Buttons marked data-theme-toggle switch it; the app has its own controls (src/lib/theme.js), using the same key.
(function () {
  var KEY = "sparrow.theme";
  var root = document.documentElement;

  function saved() {
    try {
      return localStorage.getItem(KEY) === "light" ? "light" : "sky";
    } catch (e) {
      return "sky";
    }
  }

  function label() {
    var next = root.dataset.theme === "light" ? "Switch to dark blue" : "Switch to light mode";
    var buttons = document.querySelectorAll("[data-theme-toggle]");
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].setAttribute("aria-label", next);
      buttons[i].setAttribute("title", next);
    }
  }

  function apply(theme) {
    root.dataset.theme = theme;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "light" ? "#f4f8ff" : "#08205f");
    label();
  }

  apply(saved());
  document.addEventListener("DOMContentLoaded", label);
  document.addEventListener("click", function (e) {
    var button = e.target && e.target.closest ? e.target.closest("[data-theme-toggle]") : null;
    if (!button) return;
    var next = root.dataset.theme === "light" ? "sky" : "light";
    try {
      if (next === "light") localStorage.setItem(KEY, "light");
      else localStorage.removeItem(KEY);
    } catch (err) {}
    apply(next);
  });
})();
