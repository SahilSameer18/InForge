import { useEffect } from "react";
import { useLocation } from "react-router-dom";

const SUFFIX = "InForge";

export const ROUTE_TITLES = {
  "/": "Gmail triage with a safety engine",
  "/how-it-works": "How it works",
  "/terms": "Terms of service",
  "/privacy": "Privacy policy",
  "/login": "Sign in",
  "/inbox": "Inbox",
  "/triage": "Review suggestions",
  "/clean": "Clean Center",
  "/clean-center": "Clean Center",
  "/replies": "Reply Radar",
  "/analytics": "Inbox Health & Analytics",
  "/history": "Action history",
  "/safety": "Safety rules",
  "/settings": "Settings",
};

/**
 * Sets a per-route document title and marks unknown routes noindex (one route table, no per-page code).
 */
export default function useDocumentTitle() {
  const { pathname } = useLocation();

  useEffect(() => {
    const key = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
    const known = Object.prototype.hasOwnProperty.call(ROUTE_TITLES, key);
    document.title = known ? `${ROUTE_TITLES[key]} · ${SUFFIX}` : `Page not found · ${SUFFIX}`;

    let robots = document.querySelector('meta[name="robots"]');
    if (!known) {
      if (!robots) {
        robots = document.createElement("meta");
        robots.name = "robots";
        document.head.appendChild(robots);
      }
      robots.content = "noindex";
    } else if (robots) {
      robots.remove();
    }
  }, [pathname]);
}
