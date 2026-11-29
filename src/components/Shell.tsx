import { useEffect, useRef, useState, type ReactNode } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import {
  Bell,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  LogOut,
  Monitor,
  ScanLine,
  UserRound,
  Users,
  Wallet,
} from "lucide-react";
import { useSession } from "../context/SessionContext";
import { tokens } from "../lib/tokens";
import { Avatar, LogoMark, Select } from "./ui";
import { NotificationsPanel } from "./NotificationsPanel";

export function Shell({ children }: { children: ReactNode }) {
  const { me, refresh, signOut, selectedRosterId, selectRoster } = useSession();
  const navigate = useNavigate();
  const headerRef = useRef<HTMLElement>(null);
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const updateOffset = () => {
      document.documentElement.style.setProperty(
        "--app-header-height",
        `${header.offsetHeight}px`,
      );
    };
    updateOffset();
    const observer = new ResizeObserver(updateOffset);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);

  const admin = Boolean(me?.isAdmin);
  const rosterOptions = (me?.rosters ?? []).filter(
    (roster) => roster.status === "active" || roster.status === "pending",
  );
  const currentRoster =
    rosterOptions.find((roster) => roster.id === selectedRosterId) ??
    rosterOptions.find((roster) => roster.status === "active") ??
    rosterOptions[0];
  const unread = me?.unreadNotifications ?? 0;

  const profileItem = {
    to: admin ? "/admin/profile" : "/app/profile",
    label: "Profile",
    icon: UserRound,
    end: false,
  };
  const baseItems = admin
    ? [
        { to: "/admin", label: "Board", icon: CalendarDays, end: true },
        { to: "/admin/staff", label: "Staff pool", icon: Users, end: false },
        { to: "/admin/attendance", label: "Attendance", icon: ClipboardCheck, end: false },
        { to: "/admin/finance", label: "Payments", icon: Wallet, end: false },
        ...(me?.isSuperAdmin
          ? [{ to: "/admin/desk", label: "Desk devices", icon: Monitor, end: false }]
          : []),
        profileItem,
      ]
    : [
        { to: "/app", label: "Board", icon: CalendarDays, end: true },
        { to: "/app/shifts", label: "My shifts", icon: ClipboardList, end: false },
        { to: "/app/attendance", label: "Sync attendance", icon: ScanLine, end: false },
        profileItem,
      ];

  const items = baseItems;

  const logout = async () => {
    await signOut();
    navigate("/login", { replace: true });
  };

  return (
    <div className="min-h-screen" style={{ background: tokens.bg }}>
      <header
        ref={headerRef}
        className="sticky top-0 z-30"
        style={{ background: tokens.surface, borderBottom: `1px solid ${tokens.border}` }}
      >
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2.5 sm:px-6">
          <LogoMark size={30} />
          <div className="min-w-0 flex-1">
            {rosterOptions.length > 1 ? (
              <Select
                aria-label="Roster"
                value={currentRoster?.id ?? ""}
                onChange={(event) => selectRoster(event.target.value)}
                className="w-full max-w-56 text-sm font-extrabold"
              >
                {rosterOptions.map((roster) => (
                  <option key={roster.id} value={roster.id}>
                    {roster.name}
                  </option>
                ))}
              </Select>
            ) : (
              <div className="truncate text-sm font-extrabold leading-tight" style={{ color: tokens.ink }}>
                {currentRoster?.name ?? "Locum Sync"}
              </div>
            )}
            <div className="truncate text-[10px] font-semibold" style={{ color: tokens.muted }}>
              {currentRoster?.hospitalName ?? "One Health Medical Centre"}
              {admin ? " \u00B7 Admin" : ""}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setNotificationsOpen(true)}
            className="relative flex h-9 w-9 items-center justify-center rounded-full"
            style={{ background: tokens.bg, color: tokens.ink }}
            aria-label="Notifications"
          >
            <Bell size={17} />
            {unread > 0 ? (
              <span
                className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold text-white"
                style={{ background: tokens.danger }}
              >
                {unread > 9 ? "9+" : unread}
              </span>
            ) : null}
          </button>

          <Avatar name={me?.staff.fullName ?? "?"} size={32} />

          <button
            type="button"
            onClick={() => void logout()}
            className="flex h-9 w-9 items-center justify-center rounded-full"
            style={{ background: tokens.bg, color: tokens.muted }}
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut size={16} />
          </button>
        </div>

        <nav
          className="mx-auto hidden max-w-6xl gap-1 px-4 sm:flex sm:px-6"
          style={{ borderTop: `1px solid ${tokens.border}` }}
        >
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className="flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold"
              style={({ isActive }) => ({
                color: isActive ? tokens.primary : tokens.muted,
                boxShadow: isActive ? `inset 0 -2px 0 ${tokens.primary}` : undefined,
              })}
            >
              <item.icon size={14} />
              {item.label}
            </NavLink>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-3 pb-24 pt-4 sm:px-6 sm:pb-10">
        {children}
      </main>

      <nav
        className="fixed bottom-0 left-0 right-0 z-30 sm:hidden"
        style={{
          background: tokens.surface,
          borderTop: `1px solid ${tokens.border}`,
          paddingBottom: "env(safe-area-inset-bottom)",
        }}
      >
        <div className="flex">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className="flex flex-1 flex-col items-center gap-1 py-2.5 text-[10px] font-semibold"
              style={({ isActive }) => ({
                color: isActive ? tokens.primary : tokens.muted,
              })}
            >
              <item.icon size={19} />
              {item.label}
            </NavLink>
          ))}
        </div>
      </nav>

      <NotificationsPanel
        open={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
        onChanged={() => void refresh()}
      />
    </div>
  );
}
