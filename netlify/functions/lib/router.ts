import { handleError, json } from "./http.js";
import { proxyAuthRequest } from "./authProxy.js";
import {
  getMe,
  getMyShifts,
  updateProfile,
} from "../routes/me.js";
import { getInvite, joinInvite, getDoctorInvite, acceptDoctorInvite } from "../routes/invite.js";
import {
  getInviteSettings,
  getRosterBoard,
  listAccess,
  listRosters,
  regenerateInvite,
  updateAccess,
  updateInvite,
} from "../routes/rosters.js";
import {
  createUnit,
  deleteUnit,
  reorderUnits,
  updateUnit,
} from "../routes/units.js";
import {
  bulkClaim,
  bulkCreateSlots,
  bulkRemoveSlots,
  bulkRestoreSlots,
  bulkVacateSlots,
  claimSlot,
  createSlot,
  deleteSlot,
  publishSlots,
  updateSeats,
  updateSlot,
} from "../routes/slots.js";
import {
  cancelAssignment,
  declineAssignment,
  reconfirmAssignment,
  releaseAssignment,
} from "../routes/assignments.js";
import {
  createOffRosterAssignment,
  inviteOffRosterAssignment,
  searchDoctors,
  updateOffRosterAssignment,
} from "../routes/doctors.js";
import {
  getNotifications,
  readAllNotifications,
  readNotification,
} from "../routes/notifications.js";
import {
  approveAttendance,
  getRosterAttendance,
  manualAttendance,
  scanAttendance,
} from "../routes/attendance.js";
import { deskBoard, deskFeed, deskLogin, deskToken } from "../routes/desk.js";
import {
  createAdminDeskDevice,
  listAdminDeskDevices,
  rotateAdminDeskDevice,
  updateAdminDeskDevice,
} from "../routes/adminDeskDevices.js";
import {
  bulkUpdatePayments,
  exportAccountabilityShifts,
  exportFinanceShifts,
  getFinanceShifts,
  updatePayment,
} from "../routes/finance.js";

type Handler = (
  req: Request,
  ctx: { params: Record<string, string>; url: URL },
) => Promise<Response>;

type Route = {
  method: string;
  pattern: RegExp;
  keys: string[];
  handler: Handler;
};

const routes: Route[] = [];

function add(method: string, path: string, handler: Handler): void {
  const keys: string[] = [];
  const source = path.replace(/:([A-Za-z0-9_]+)/g, (_match, key: string) => {
    keys.push(key);
    return "([^/]+)";
  });
  routes.push({
    method,
    pattern: new RegExp(`^${source}$`),
    keys,
    handler,
  });
}

add("GET", "/me", getMe);
add("PUT", "/me/profile", updateProfile);
add("GET", "/me/shifts", getMyShifts);

add("GET", "/invite/doctor/:token", (req, ctx) =>
  getDoctorInvite(req, ctx.params.token),
);
add("POST", "/invite/doctor/:token/join", (req, ctx) =>
  acceptDoctorInvite(req, ctx.params.token),
);
add("GET", "/invite/:slug", (req, ctx) =>
  getInvite(req, ctx.params.slug),
);
add("GET", "/invite/:slug/:rosterSlug", (req, ctx) =>
  getInvite(req, ctx.params.slug, ctx.params.rosterSlug),
);
add("POST", "/invite/:slug/join", (req, ctx) =>
  joinInvite(req, ctx.params.slug),
);
add("POST", "/invite/:slug/:rosterSlug/join", (req, ctx) =>
  joinInvite(req, ctx.params.slug, ctx.params.rosterSlug),
);

add("GET", "/rosters", listRosters);
add("GET", "/rosters/:id/board", (req, ctx) =>
  getRosterBoard(req, ctx.params.id),
);
add("GET", "/rosters/:id/access", (req, ctx) =>
  listAccess(req, ctx.params.id),
);
add("GET", "/rosters/:id/doctors", (req, ctx) =>
  searchDoctors(req, ctx.params.id),
);
add("PATCH", "/rosters/:id/access/:staffId", (req, ctx) =>
  updateAccess(req, ctx.params.id, ctx.params.staffId),
);
add("GET", "/rosters/:id/invite", (req, ctx) =>
  getInviteSettings(req, ctx.params.id),
);
add("PATCH", "/rosters/:id/invite", (req, ctx) =>
  updateInvite(req, ctx.params.id),
);
add("POST", "/rosters/:id/invite/regenerate", (req, ctx) =>
  regenerateInvite(req, ctx.params.id),
);
add("POST", "/rosters/:id/units", (req, ctx) =>
  createUnit(req, ctx.params.id),
);
add("POST", "/rosters/:id/units/reorder", (req, ctx) =>
  reorderUnits(req, ctx.params.id),
);

add("PATCH", "/units/:id", (req, ctx) => updateUnit(req, ctx.params.id));
add("DELETE", "/units/:id", (req, ctx) => deleteUnit(req, ctx.params.id));

add("POST", "/slots", createSlot);
add("POST", "/slots/bulk", bulkCreateSlots);
add("POST", "/slots/vacate", bulkVacateSlots);
add("POST", "/slots/bulk-remove", bulkRemoveSlots);
add("POST", "/slots/restore", bulkRestoreSlots);
add("POST", "/slots/publish", publishSlots);
add("PATCH", "/slots/:id", (req, ctx) => updateSlot(req, ctx.params.id));
add("DELETE", "/slots/:id", (req, ctx) => deleteSlot(req, ctx.params.id));
add("POST", "/slots/:id/seats", (req, ctx) =>
  updateSeats(req, ctx.params.id),
);
add("POST", "/slots/:id/claim", (req, ctx) =>
  claimSlot(req, ctx.params.id),
);
add("POST", "/slots/:id/off-roster", (req, ctx) =>
  createOffRosterAssignment(req, ctx.params.id),
);
add("POST", "/claims/bulk", bulkClaim);

add("PATCH", "/assignments/:id/doctor", (req, ctx) =>
  updateOffRosterAssignment(req, ctx.params.id),
);
add("POST", "/assignments/:id/invite", (req, ctx) =>
  inviteOffRosterAssignment(req, ctx.params.id),
);

add("POST", "/assignments/:id/reconfirm", (req, ctx) =>
  reconfirmAssignment(req, ctx.params.id),
);
add("POST", "/assignments/:id/decline", (req, ctx) =>
  declineAssignment(req, ctx.params.id),
);
add("POST", "/assignments/:id/release", (req, ctx) =>
  releaseAssignment(req, ctx.params.id),
);
add("POST", "/assignments/:id/cancel", (req, ctx) =>
  cancelAssignment(req, ctx.params.id),
);

add("GET", "/notifications", getNotifications);
add("PATCH", "/notifications/:id/read", (req, ctx) =>
  readNotification(req, ctx.params.id),
);
add("POST", "/notifications/read-all", readAllNotifications);

add("POST", "/desk/login", deskLogin);
add("POST", "/desk/token", deskToken);
add("GET", "/desk/feed", deskFeed);
add("GET", "/desk/board", deskBoard);

add("POST", "/attendance/scan", scanAttendance);
add("POST", "/attendance/manual", manualAttendance);
add("POST", "/attendance/:id/approve", (req, ctx) =>
  approveAttendance(req, ctx.params.id),
);
add("GET", "/rosters/:id/attendance", (req, ctx) =>
  getRosterAttendance(req, ctx.params.id),
);

add("GET", "/admin/desk-devices", listAdminDeskDevices);
add("POST", "/admin/desk-devices", createAdminDeskDevice);
add("POST", "/admin/desk-devices/:id/rotate", (req, ctx) =>
  rotateAdminDeskDevice(req, ctx.params.id),
);
add("PATCH", "/admin/desk-devices/:id", (req, ctx) =>
  updateAdminDeskDevice(req, ctx.params.id),
);

add("GET", "/finance/shifts", (req, ctx) =>
  getFinanceShifts(req, ctx.url),
);
add("GET", "/finance/export", (req, ctx) =>
  exportFinanceShifts(req, ctx.url),
);
add("GET", "/finance/accountability-export", (req, ctx) =>
  exportAccountabilityShifts(req, ctx.url),
);
add("PATCH", "/payments/:id", (req, ctx) =>
  updatePayment(req, ctx.params.id),
);
add("POST", "/payments/bulk", bulkUpdatePayments);

export async function handleRequest(req: Request): Promise<Response> {
  try {
    const url = new URL(req.url);

    if (url.pathname === "/api/health") {
      return json({ ok: true });
    }

    if (url.pathname === "/api/auth" || url.pathname.startsWith("/api/auth/")) {
      return await proxyAuthRequest(req, url);
    }

    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204 });
    }

    const path = url.pathname.replace(/^\/api/, "") || "/";
    for (const route of routes) {
      if (route.method !== req.method) continue;
      const match = route.pattern.exec(path);
      if (!match) continue;
      const params: Record<string, string> = {};
      route.keys.forEach((key, index) => {
        params[key] = decodeURIComponent(match[index + 1] ?? "");
      });
      return await route.handler(req, { params, url });
    }

    return json({ error: "Not found", code: "NOT_FOUND" }, { status: 404 });
  } catch (err) {
    return handleError(err);
  }
}
