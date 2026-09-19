import { useContext } from "react";
import { ThemeContext } from "../context/ThemeContext.jsx";

/**
 * Custom hook to access and toggle dual-theme "The Forge" palette.
 * Provides theme state ("light" | "dark"), isDark, isLight, setTheme, and toggleTheme.
 *
 * @throws {Error} If consumed outside of a ThemeProvider hierarchy.
 * @returns {{
 *   theme: "light" | "dark",
 *   isDark: boolean,
 *   isLight: boolean,
 *   setTheme: (theme: "light" | "dark") => void,
 *   toggleTheme: () => void
 * }}
 */
export function useTheme() {
  const context = useContext(ThemeContext);
  if (context === undefined) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return context;
}
