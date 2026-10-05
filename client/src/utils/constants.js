/**
 * Navigation items single source of truth (SSOT).
 * Mapped uniformly by both desktop Sidebar and mobile MobileNav.
 */
export const NAV_ITEMS = [
  {
    id: "inbox",
    label: "Inbox",
    path: "/inbox",
    iconName: "Inbox",
  },
  {
    id: "triage",
    label: "Triage",
    path: "/triage",
    iconName: "ShieldAlert",
  },
  {
    id: "replies",
    label: "Reply Radar",
    shortLabel: "Replies",
    path: "/replies",
    iconName: "Reply",
  },
  {
    id: "analytics",
    label: "Analytics",
    path: "/analytics",
    iconName: "BarChart3",
  },
  {
    id: "history",
    label: "History",
    path: "/history",
    iconName: "History",
  },
  {
    id: "safety",
    label: "Safety rules",
    shortLabel: "Safety",
    path: "/safety",
    iconName: "Sliders",
  },
  {
    id: "settings",
    label: "Settings",
    path: "/settings",
    iconName: "Settings",
  },
];

export const APP_CONFIG = {
  name: "InForge",
  tagline: "Deterministic Safety & Automation for Gmail",
  version: "1.0.0",
};
