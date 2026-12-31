/**
 * communication.js — Module Registry: parent- and staff-facing communication
 * PLATFORM ARCHITECTURE §5
 *
 * All five share the "notifications" permission module in rbacConfig, whose
 * MODULE_ROUTE_MAP entry is currently an EMPTY ARRAY — PLATFORM_ARCHITECTURE
 * §0.3 gap 1. Granting "Notifications → view" today therefore grants access to
 * nothing; these routeKeys reach users only through STATIC_ROLE_PERMS. The
 * mapping is filled in §12 Phase 1; capabilities below name the target state.
 */
import { defineModule } from "../defineModule.js";

export const holidaysModule = defineModule({
  id: "holidays",
  label: "Holidays",
  icon: "CalendarDays",
  category: "communications",
  capability: "notifications.view",
  actions: ["view", "create", "edit", "delete"],
  keywords: ["holiday", "calendar", "closure", "vacation", "break"],
  routes: [
    {
      path: "/holidays", routeKey: "holidays", label: "Holidays", icon: "CalendarDays",
      nav: [{ category: "communications", order: 45 }],
      grid: { section: "communication", label: "Holidays", icon: "CalendarDays",
              description: "Plan and publish the academic holiday calendar." },
    },
  ],
});

export const noticesModule = defineModule({
  id: "notices",
  label: "Notices",
  icon: "Bell",
  category: "communications",
  // Stays "notifications.view". roleService.SYSTEM_ROLES grants Teacher
  // notices.view and would make that the better gate, but NO live role doc
  // carries a notices key at all — only notifications — so re-pointing it
  // would take Notices away from Admin and Centre Admin in production.
  capability: "notifications.view",
  actions: ["view", "create", "edit", "delete"],
  keywords: ["notice", "circular", "bulletin"],
  surfaces: { care: { order: 60, roles: { teacher: 60, admin: 60 } } },
  routes: [
    {
      path: "/notices", routeKey: "notices", label: "Notices", icon: "Bell",
      nav: [{ category: "communications", order: 32 }],
      grid: { section: "communication", label: "Notices", icon: "Bell",
              description: "Share important notices with staff and parents." },
    },
  ],
});

export const announcementsModule = defineModule({
  id: "announcements",
  label: "Announcements",
  icon: "Megaphone",
  category: "communications",
  // Stays "notifications.view", for the same reason as notices above.
  capability: "notifications.view",
  actions: ["view", "create", "edit", "delete"],
  keywords: ["announcement", "broadcast", "message", "alert"],
  surfaces: { care: { order: 65, roles: { teacher: 65, admin: 65 } } },
  routes: [
    {
      path: "/announcements", routeKey: "announcements", label: "Announcements", icon: "Megaphone",
      nav: [{ category: "communications", order: 30 }],
      grid: { section: "communication", label: "Announcements", icon: "Megaphone",
              description: "Broadcast school-wide announcements instantly." },
    },
  ],
});

export const eventsModule = defineModule({
  id: "events",
  label: "Events",
  icon: "CalendarCheck",
  category: "communications",
  capability: "notifications.view",
  actions: ["view", "create", "edit", "delete"],
  keywords: ["event", "celebration", "function", "activity", "calendar"],
  routes: [
    {
      path: "/events", routeKey: "events", label: "Events", icon: "CalendarCheck",
      nav: [{ category: "communications", order: 40 }],
    },
  ],
});

export const ptmModule = defineModule({
  id: "ptm",
  label: "PTM",
  icon: "UsersRound",
  category: "communications",
  capability: "notifications.view",
  actions: ["view", "create", "edit"],
  keywords: ["ptm", "parent teacher meeting", "conference", "appointment"],
  surfaces: { care: { order: 100, roles: { admin: 40 } } },
  routes: [
    {
      path: "/ptm", routeKey: "ptm", label: "PTM", icon: "UsersRound",
      nav: [{ category: "communications", order: 50 }],
      grid: { section: "parents", label: "PTM", icon: "Handshake",
              description: "Schedule and manage parent-teacher meetings." },
    },
  ],
});

/**
 * Digital Forms & Consent — replaces paper slips for trips, photos and
 * medical care. Parents sign on the phone; staff track who has not.
 */
export const consentFormsModule = defineModule({
  id: "consent-forms",
  label: "Forms & Consent",
  icon: "FileSignature",
  category: "communications",
  capability: "consent_forms.view",
  actions: ["view", "create", "edit", "delete"],
  keywords: ["consent", "form", "forms", "permission", "slip", "signature", "sign", "trip", "outing", "photo consent", "medical consent"],
  surfaces: { care: { order: 62, roles: { teacher: 62, admin: 62 } } },
  routes: [
    {
      path: "/consent-forms", routeKey: "consent-forms", label: "Forms & Consent", icon: "FileSignature",
      nav: [{ category: "communications", order: 55 }],
      grid: { section: "parents", label: "Forms & Consent", icon: "FileSignature",
              description: "Trip, photo and medical consent, signed on parents' phones." },
    },
  ],
});

/**
 * Parent Chat — one conversation per child between the parents and the
 * centre. Its own permission module: unlike the broadcast modules above it
 * reads private messages, so it must be grantable on its own.
 */
export const parentChatModule = defineModule({
  id: "parent-chat",
  label: "Parents Chat",
  icon: "MessageCircle",
  category: "communications",
  capability: "parent_chat.view",
  actions: ["view"],
  keywords: ["chat", "message", "messages", "parent", "conversation", "reply", "inbox", "whatsapp"],
  surfaces: { care: { order: 58, roles: { teacher: 58, admin: 58 } } },
  routes: [
    {
      path: "/chat", routeKey: "parent-chat", label: "Parents Chat", icon: "MessageCircle",
      nav: [{ category: "communications", order: 10 }],
      grid: { section: "communication", label: "Parents Chat", icon: "MessageCircle",
              description: "Read and answer messages from parents." },
    },
  ],
});

/**
 * Reel Maker — owners pick photos and videos, write a title and a short
 * description, choose a look and music, and the browser renders a 9:16 video
 * to download for Instagram or WhatsApp. Finished reels stay in a private
 * library; nothing here reaches parents.
 */
export const reelMakerModule = defineModule({
  id: "reel-maker",
  label: "Reel Maker",
  icon: "Clapperboard",
  category: "communications",
  capability: "reels.view",
  actions: ["view", "create", "edit", "delete"],
  keywords: ["reel", "reels", "video", "slideshow", "instagram", "whatsapp status", "marketing", "social media", "promo", "montage", "photos to video"],
  surfaces: { care: { order: 70, roles: { center_owner: 40, admin: 70 } } },
  routes: [
    {
      path: "/reel-maker", routeKey: "reel-maker", label: "Reel Maker", icon: "Clapperboard",
      nav: [{ category: "communications", order: 60 }],
      grid: { section: "communication", label: "Reel Maker", icon: "Clapperboard",
              description: "Turn photos and videos into a reel for Instagram and WhatsApp." },
    },
  ],
});

/**
 * WhatsApp & SMS — fee, notice, safety and event alerts that also go to
 * parents' phones through MSG91. Nothing is written here: the server sends
 * them when the alert is raised. Desktop only.
 */
export const whatsappSmsModule = defineModule({
  id: "whatsapp-sms",
  label: "WhatsApp & SMS",
  icon: "MessageSquareText",
  category: "communications",
  capability: "whatsapp_sms.view",
  actions: ["view", "edit"],
  desktopOnly: true,
  keywords: ["whatsapp", "sms", "text message", "text messages", "msg91", "reminder", "parents", "delivery", "stop messages"],
  routes: [
    {
      path: "/whatsapp-sms", routeKey: "whatsapp-sms", label: "WhatsApp & SMS", icon: "MessageSquareText",
      nav: [{ category: "communications", order: 70 }],
      grid: { section: "communication", label: "WhatsApp & SMS", icon: "MessageSquareText",
              description: "Fee, notice, safety and event messages to parents, and whether they arrived." },
    },
  ],
});

export default [
  holidaysModule, noticesModule, announcementsModule, eventsModule, ptmModule, consentFormsModule, parentChatModule, reelMakerModule, whatsappSmsModule,
];
