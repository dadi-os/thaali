import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Navigate, Route, Routes } from "react-router-dom";
import { AppRouter } from "./shared/layout/AppRouter";
import { AppShell } from "./shared/layout/shell/AppShell";
import { ChaaviPage } from "./pages/ChaaviPage";
import { GharPage } from "./pages/GharPage";
import { HathPage } from "./pages/HathPage";
import { HomePage } from "./pages/HomePage";
import { SystemPage } from "./pages/SystemPage";
import { PlannerPage } from "./pages/PlannerPage";
import { YaadPage } from "./pages/YaadPage";
import { failureTarget, pushToast } from "./contexts/toasts";

/** Every failed action (a toggle, a save, a send through a mutation) toasts its real error, folded per message, unless it says why in place (`meta: { inline: true }`: a name refused under its field). */
const queryClient = new QueryClient({
  mutationCache: new MutationCache({
    onError: (err, _variables, _context, mutation) => {
      if (mutation.meta?.inline === true) {
        return;
      }
      pushToast({
        key: `mutation:${err.message}`,
        tone: "error",
        title: "Action failed",
        body: err.message,
        target: failureTarget(err),
      });
    },
  }),
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
    },
  },
});

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AppRouter>
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<HomePage />} />
            <Route path="hath" element={<HathPage />} />
            <Route path="yaad" element={<YaadPage />} />
            <Route path="planner" element={<PlannerPage />} />
            <Route path="timeline" element={<Navigate to="/planner" replace />} />
            <Route path="calendar" element={<Navigate to="/planner" replace />} />
            <Route path="system" element={<SystemPage />} />
            <Route path="chaavi" element={<ChaaviPage />} />
            <Route path="ghar" element={<GharPage />} />
            <Route path="logs" element={<Navigate to="/system" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </AppRouter>
    </QueryClientProvider>
  );
}
