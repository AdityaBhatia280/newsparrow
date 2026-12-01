// The color theme: dark blue ("sky", the default) or "light". Kept in this browser; /theme.js applies it before paint.
import { signal } from "@preact/signals";

const KEY = "sparrow.theme";
const COLORS = { sky: "#08205f", light: "#f4f8ff" };

export const theme = signal(document.documentElement.dataset.theme === "light" ? "light" : "sky");

export function setTheme(next) {
  const value = next === "light" ? "light" : "sky";
  theme.value = value;
  document.documentElement.dataset.theme = value;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", COLORS[value]);
  try {
    if (value === "light") localStorage.setItem(KEY, "light");
    else localStorage.removeItem(KEY);
  } catch {}
}

export const toggleTheme = () => setTheme(theme.value === "light" ? "sky" : "light");
