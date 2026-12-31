/**
 * safety.js — Module Registry: gate security, pickup and surveillance
 * PLATFORM ARCHITECTURE §5
 */
import { defineModule } from "../defineModule.js";

export const incidentsModule = defineModule({
  id: "incidents",
  label: "Incident Reports",
  icon: "AlertTriangle",
  category: "presence_safety",
  capability: "incidents.view",
  actions: ["view", "create", "edit", "approve"],
  keywords: ["incident", "accident", "injury", "report", "safety", "escalation"],
  surfaces: { care: { order: 50, roles: { teacher: 50, admin: 50 } } },
  routes: [
    {
      path: "/incidents", routeKey: "incidents", label: "Incident Reports", icon: "AlertTriangle",
      nav: [{ category: "presence_safety", order: 40 }],
      grid: { section: "security", label: "Incident Reports", icon: "AlertTriangle",
              description: "Log and track safety incidents and follow-ups." },
    },
  ],
});

export const visitorsModule = defineModule({
  id: "visitors",
  label: "Visitors",
  icon: "IdCard",
  category: "presence_safety",
  capability: "visitors.view",
  featureFlag: "GATE_MANAGEMENT",
  actions: ["view"],
  keywords: ["visitor", "guest", "vendor", "inspector", "delivery", "front desk", "sign in", "badge"],
  surfaces: { care: { order: 45, roles: { reception: 45 } } },
  routes: [
    {
      path: "/visitors", routeKey: "visitors", label: "Visitors", icon: "IdCard",
      nav: [{ category: "presence_safety", order: 30 }],
      grid: { section: "security", label: "Visitors", icon: "IdCard",
              description: "Sign visitors in and out and see who is on site now." },
    },
  ],
});

export const pickupAuthorizationModule = defineModule({
  id: "pickup_auth",
  label: "Pickup Authorization",
  icon: "Car",
  category: "presence_safety",
  capability: "pickup_auth.view",
  featureFlag: "PICKUP_REQUEST",
  actions: ["view", "create", "edit", "approve"],
  keywords: ["pickup", "authorization", "guardian", "collect", "approval"],
  surfaces: { care: { order: 40, roles: { teacher: 40, reception: 40 } } },
  routes: [
    {
      // Staff review C4/C5 (2026-07-30): Reception's highest-frequency
      // screen, no sidebar entry, no MainLayout wrapper (fixed in App.jsx).
      path: "/pickup-authorization", routeKey: "pickup-authorization",
      label: "Pickup Authorization", icon: "Car",
      nav: [{ category: "presence_safety", order: 25 }],
      grid: { section: "security", label: "Pickup Authorization", icon: "Car",
              description: "Manage the people authorised to pick up each child." },
    },
  ],
});

export const pickupHistoryModule = defineModule({
  id: "pickup_history",
  label: "Pickup History",
  icon: "History",
  category: "presence_safety",
  capability: "pickup_auth.view",
  featureFlag: "PICKUP_REQUEST",
  actions: ["view", "export"],
  keywords: ["pickup history", "collected", "past pickups", "log"],
  routes: [
    {
      path: "/pickup-history", routeKey: "pickup-history", label: "Pickup History", icon: "History",
      capability: "pickup_auth.view",
      grid: { section: "security", label: "Pickup History", icon: "History",
              description: "Review past pickup records and timings." },
    },
  ],
});

export const qrManagementModule = defineModule({
  id: "qr_management",
  label: "QR Management",
  icon: "QrCode",
  category: "presence_safety",
  capability: "qr_management.view",
  featureFlag: "GATE_MANAGEMENT",
  actions: ["view", "create", "manage"],
  keywords: ["qr", "code", "gate", "scan", "check-in code"],
  routes: [
    {
      path: "/qr-management", routeKey: "qr-management", label: "QR Management", icon: "QrCode",
      capability: "qr_management.view",
      grid: { section: "security", label: "QR Management", icon: "QrCode",
              description: "Generate and print gate check-in QR codes." },
    },
  ],
});

export const staffCheckoutModule = defineModule({
  id: "staff_checkout",
  label: "Staff Checkout",
  icon: "DoorOpen",
  category: "presence_safety",
  capability: "staff_checkout.view",
  featureFlag: "GATE_MANAGEMENT",
  actions: ["view", "mark"],
  keywords: ["staff checkout", "gate", "release", "handover"],
  routes: [
    { path: "/staff-checkout", routeKey: "staff-checkout", label: "Staff Checkout",
      capability: "staff_checkout.view" },
  ],
});

export const parentCheckinModule = defineModule({
  id: "parent_checkin",
  label: "Parent Check-In",
  icon: "CheckSquare",
  category: "presence_safety",
  capability: "parent_app.view",
  actions: ["view"],
  keywords: ["parent entry", "check-in", "gate", "qr", "selfie"],
  routes: [
    // Staff only: App.jsx sends the parent role to /parent-home.
    { path: "/parent-checkin", routeKey: "parent-checkin", label: "Parent Check-In",
      capability: "parent_app.view" },
  ],
});

export const cctvModule = defineModule({
  id: "cctv",
  label: "CCTV",
  icon: "Video",
  category: "surveillance",
  capability: "cctv.view",
  actions: ["view", "manage"],
  keywords: ["cctv", "camera", "surveillance", "live view", "monitoring"],
  routes: [
    {
      path: "/cctv", routeKey: "cctv", label: "CCTV", icon: "Video",
      nav: [{ category: "presence_safety", order: 50 }],
      grid: { section: "security", label: "CCTV", icon: "Camera",
              description: "Manage camera coverage and surveillance zones." },
    },
  ],
});

/**
 * ⚠️ The whole Families module is unrouted. It is recorded in
 * ../knownGaps.js — deliberately NOT given a fabricated route entry here,
 * because the registry must describe the app as it actually is.
 */

export default [
  incidentsModule, visitorsModule, pickupAuthorizationModule, pickupHistoryModule,
  qrManagementModule, staffCheckoutModule, parentCheckinModule, cctvModule,
];
