import { lazy, Suspense, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Shell } from "./components/Shell";
import { SessionProvider, useSession } from "./context/SessionContext";
import { tokens } from "./lib/tokens";
import { AdminStaffPage } from "./pages/AdminStaffPage";
import { AttendancePage } from "./pages/AttendancePage";
import { BoardPage } from "./pages/BoardPage";
import { LoginPage } from "./pages/LoginPage";
import { PendingPage } from "./pages/PendingPage";
import { ProfilePage } from "./pages/ProfilePage";
import { ShiftsPage } from "./pages/ShiftsPage";

// Heavier, less frequently used screens load only when they are opened.
const AdminAttendancePage = lazy(() =>
  import("./pages/AdminAttendancePage").then((m) => ({ default: m.AdminAttendancePage })),
);
const AdminDeskPage = lazy(() =>
  import("./pages/AdminDeskPage").then((m) => ({ default: m.AdminDeskPage })),
);
const DeskPage = lazy(() =>
  import("./pages/DeskPage").then((m) => ({ default: m.DeskPage })),
);
const FinancePage = lazy(() =>
  import("./pages/FinancePage").then((m) => ({ default: m.FinancePage })),
);
const JoinPage = lazy(() =>
  import("./pages/JoinPage").then((m) => ({ default: m.JoinPage })),
);
const DoctorInvitePage = lazy(() =>
  import("./pages/DoctorInvitePage").then((m) => ({
    default: m.DoctorInvitePage,
  })),
);

function Loader() {
  return (
    <div className="flex min-h-screen items-center justify-center text-sm" style={{ color: tokens.muted }}>
      Loading Locum Sync
    </div>
  );
}

function PageFallback() {
  return (
    <div
      className="flex min-h-64 items-center justify-center text-sm"
      style={{ color: tokens.muted }}
    >
      Loading page…
    </div>
  );
}

function RootRedirect() {
  const { me, loading } = useSession();
  if (loading) return <Loader />;
  if (!me) return <Navigate to="/login" replace />;
  if (me.isAdmin) return <Navigate to="/admin" replace />;
  if (!me.rosters.some((roster) => roster.status === "active")) {
    return <Navigate to="/pending" replace />;
  }
  return <Navigate to="/app" replace />;
}

function RequireSession({
  children,
  admin = false,
}: {
  children: ReactNode;
  admin?: boolean;
}) {
  const { me, loading } = useSession();
  const location = useLocation();
  if (loading) return <Loader />;
  if (!me) return <Navigate to="/login" replace state={{ from: location }} />;
  if (admin && !me.isAdmin) return <Navigate to="/app" replace />;
  if (
    !admin &&
    !me.rosters.some((roster) => roster.status === "active")
  ) {
    return <Navigate to="/pending" replace />;
  }
  return (
    <Shell>
      <Suspense fallback={<PageFallback />}>{children}</Suspense>
    </Shell>
  );
}

function RequireSuperAdmin({ children }: { children: ReactNode }) {
  const { me, loading } = useSession();
  if (loading) return <Loader />;
  if (!me) return <Navigate to="/login" replace />;
  if (!me.isSuperAdmin) return <Navigate to="/admin" replace />;
  return (
    <Shell>
      <Suspense fallback={<PageFallback />}>{children}</Suspense>
    </Shell>
  );
}

export function App() {
  return (
    <SessionProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<RootRedirect />} />
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/desk"
            element={
              <Suspense fallback={<Loader />}>
                <DeskPage />
              </Suspense>
            }
          />
          <Route
            path="/join/doctor/:token"
            element={
              <Suspense fallback={<Loader />}>
                <DoctorInvitePage />
              </Suspense>
            }
          />
          <Route
            path="/join/:slug"
            element={
              <Suspense fallback={<Loader />}>
                <JoinPage />
              </Suspense>
            }
          />
          <Route
            path="/join/:slug/:rosterSlug"
            element={
              <Suspense fallback={<Loader />}>
                <JoinPage />
              </Suspense>
            }
          />
          <Route path="/pending" element={<PendingPage />} />
          <Route
            path="/app"
            element={
              <RequireSession>
                <BoardPage mode="staff" />
              </RequireSession>
            }
          />
          <Route
            path="/app/shifts"
            element={
              <RequireSession>
                <ShiftsPage />
              </RequireSession>
            }
          />
          <Route
            path="/app/attendance"
            element={
              <RequireSession>
                <AttendancePage />
              </RequireSession>
            }
          />
          <Route
            path="/app/profile"
            element={
              <RequireSession>
                <ProfilePage />
              </RequireSession>
            }
          />
          <Route
            path="/admin"
            element={
              <RequireSession admin>
                <BoardPage mode="admin" />
              </RequireSession>
            }
          />
          <Route
            path="/admin/staff"
            element={
              <RequireSession admin>
                <AdminStaffPage />
              </RequireSession>
            }
          />
          <Route
            path="/admin/attendance"
            element={
              <RequireSession admin>
                <AdminAttendancePage />
              </RequireSession>
            }
          />
          <Route
            path="/admin/desk"
            element={
              <RequireSuperAdmin>
                <AdminDeskPage />
              </RequireSuperAdmin>
            }
          />
          <Route
            path="/admin/finance"
            element={
              <RequireSession admin>
                <FinancePage />
              </RequireSession>
            }
          />
          <Route path="/finance" element={<Navigate to="/admin/finance" replace />} />
          <Route
            path="/admin/profile"
            element={
              <RequireSession admin>
                <ProfilePage />
              </RequireSession>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </SessionProvider>
  );
}
