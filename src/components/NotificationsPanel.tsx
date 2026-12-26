import { useEffect, useState } from "react";
import { Bell, CheckCheck, Loader2 } from "lucide-react";
import { api, ApiError } from "../lib/api";
import { relativeTime } from "../lib/format";
import { tokens } from "../lib/tokens";
import type { AppNotification, NotificationsResponse } from "../types";
import { Banner, Button, EmptyState, Modal } from "./ui";

function text(payload: Record<string, unknown>, key: string): string {
  const value = payload[key];
  return typeof value === "string" ? value : "";
}

function notificationTitle(notification: AppNotification): string {
  const payload = notification.payload;
  switch (notification.type) {
    case "join_request":
      return `${text(payload, "staffName") || "Someone"} asked to join ${text(payload, "rosterName")}`;
    case "access_approved":
      return `You are approved for ${text(payload, "rosterName")}`;
    case "access_declined":
      return `Your request for ${text(payload, "rosterName")} was declined`;
    case "access_suspended":
      return `Your access to ${text(payload, "rosterName")} was suspended`;
    case "access_removed":
      return `You were removed from ${text(payload, "rosterName")}`;
    case "access_reactivated":
      return `Your access to ${text(payload, "rosterName")} was restored`;
    case "roster_admin":
      return `You are now a roster admin for ${text(payload, "rosterName")}`;
    case "roster_admin_removed":
      return `Roster admin access removed for ${text(payload, "rosterName")}`;
    case "urgent_share":
      return `${text(payload, "unitName")} was shared with you`;
    case "early_access":
      return `Early access: ${text(payload, "unitName")} is open for you first`;
    case "new_shifts":
      return `New shifts are open in ${text(payload, "rosterName") || "your roster"}`;
    case "reconfirm_needed":
      return "A shift you claimed has changed";
    case "slot_released":
      if (
        text(payload, "reason") === "declined_reconfirmation" &&
        text(payload, "staffName")
      ) {
        return `${text(payload, "staffName")} declined a shift change`;
      }
      if (text(payload, "staffName")) {
        return `${text(payload, "staffName")} released a shift`;
      }
      return text(payload, "releasedByName")
        ? "You were removed from a shift"
        : `${text(payload, "unitName")} was released`;
    case "slot_restored":
      return text(payload, "restoredByName")
        ? `${text(payload, "restoredByName")} put you back on a shift`
        : "You were put back on a shift";
    case "payment_queried":
      return `${text(payload, "staffName") || "A payment"} was queried`;
    default:
      return "Locum Sync update";
  }
}

function notificationBody(notification: AppNotification): string {
  const payload = notification.payload;
  switch (notification.type) {
    case "urgent_share":
    case "reconfirm_needed":
      return "Open the roster to review the latest details.";
    case "early_access":
      return `${text(payload, "unitName")}${text(payload, "rosterName") ? ` · ${text(payload, "rosterName")}` : ""} — you can see and claim it before other doctors.`;
    case "new_shifts":
      return `${text(payload, "unitName")}${text(payload, "rosterName") ? ` · ${text(payload, "rosterName")}` : ""} is now open to everyone.`;
    case "join_request":
      return "Review their profile in the staff pool.";
    case "slot_restored":
      return `${text(payload, "unitName")}${text(payload, "rosterName") ? ` · ${text(payload, "rosterName")}` : ""}`;
    case "payment_queried":
      return `${text(payload, "unitName")} · ${text(payload, "rosterName")}: ${text(payload, "note")}`;
    case "slot_released":
      if (text(payload, "reason") === "declined_reconfirmation") {
        return "The staff member declined after a change.";
      }
      if (text(payload, "staffName")) {
        return `${text(payload, "staffName")} gave up a shift on ${text(payload, "unitName")} — it needs filling.`;
      }
      return text(payload, "releasedByName")
        ? `${text(payload, "releasedByName")} removed you from this shift.`
        : "The seat is open again.";
    default:
      return "";
  }
}

export function NotificationsPanel({
  open,
  onClose,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [data, setData] = useState<NotificationsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      setData(await api<NotificationsResponse>("/notifications"));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load notifications.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) void load();
  }, [open]);

  const markRead = async (notification: AppNotification) => {
    if (notification.read_at) return;
    try {
      await api(`/notifications/${notification.id}/read`, { method: "PATCH" });
      setData((previous) =>
        previous
          ? {
              unread: Math.max(0, previous.unread - 1),
              notifications: previous.notifications.map((item) =>
                item.id === notification.id
                  ? { ...item, read_at: new Date().toISOString() }
                  : item,
              ),
            }
          : previous,
      );
      onChanged();
    } catch {
      // The list is still usable; a refresh will correct it.
    }
  };

  const markAll = async () => {
    try {
      await api("/notifications/read-all", { method: "POST" });
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not mark notifications read.");
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Notifications"
      subtitle={data?.unread ? `${data.unread} unread` : "You are all caught up"}
      maxWidth={440}
      footer={
        data?.unread ? (
          <Button variant="secondary" size="sm" icon={<CheckCheck size={14} />} onClick={markAll}>
            Mark all read
          </Button>
        ) : undefined
      }
    >
      {error ? <Banner tone="error">{error}</Banner> : null}
      {loading && !data ? (
        <div className="flex items-center justify-center gap-2 py-10 text-sm" style={{ color: tokens.muted }}>
          <Loader2 size={16} className="animate-spin" /> Loading
        </div>
      ) : null}
      {!loading && data && data.notifications.length === 0 ? (
        <EmptyState
          icon={<Bell size={19} />}
          title="Nothing new"
          body="Approvals, urgent shares and reconfirmation requests will appear here."
        />
      ) : null}
      <div className="flex flex-col gap-2">
        {data?.notifications.map((notification) => {
          const unread = !notification.read_at;
          return (
            <button
              key={notification.id}
              onClick={() => void markRead(notification)}
              className="rounded-xl px-3 py-3 text-left"
              style={{
                background: unread ? tokens.primaryTint : tokens.bg,
                border: `1px solid ${unread ? `${tokens.primary}33` : tokens.border}`,
              }}
            >
              <div className="flex items-start gap-2">
                <span
                  className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
                  style={{ background: unread ? tokens.primary : "transparent" }}
                />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold" style={{ color: tokens.ink }}>
                    {notificationTitle(notification)}
                  </div>
                  {notificationBody(notification) ? (
                    <div className="mt-0.5 text-xs" style={{ color: tokens.muted }}>
                      {notificationBody(notification)}
                    </div>
                  ) : null}
                  <div className="mt-1 text-[10px]" style={{ color: tokens.muted }}>
                    {relativeTime(notification.created_at)}
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </Modal>
  );
}
