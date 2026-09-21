import { useEffect } from "react";
import { useLocation } from "react-router-dom";

/**
 * ScrollToTop Component.
 * Automatically resets scroll position to the top upon route changes.
 * Handles both standard window scrolling (public/marketing pages)
 * and inner scroll containers (AppLayout main viewport).
 */
export default function ScrollToTop() {
  const { pathname } = useLocation();

  useEffect(() => {
    // Reset window scroll position (public/marketing pages)
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });

    // Reset inner overflow scroll container if present (authenticated AppLayout)
    const mainContainer = document.querySelector("main");
    if (mainContainer) {
      mainContainer.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }
  }, [pathname]);

  return null;
}
