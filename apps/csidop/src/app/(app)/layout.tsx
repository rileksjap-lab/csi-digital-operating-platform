"use client";

import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { useAuthStore } from "@/lib/stores/auth.store";
import { apiFetcher } from "@/lib/api/fetcher";
import type { MeResponse } from "@/lib/stores/auth.store";
import Sidebar from "@/components/layout/sidebar";
import Topbar from "@/components/layout/topbar";
import ReadOnlyButtons from "@/components/layout/read-only-buttons";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, isLoading, setUser } = useAuthStore();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    apiFetcher<MeResponse>("/api/auth/me")
      .then(setUser)
      .catch(() => {
        setUser(null);
        router.push("/login");
      });
  }, [setUser, router]);

  // The HR role only has the KPI HR review and Recognition: send it to the HR review from anywhere else (the server refuses everything else too).
  const isHr = user?.role === "HR";
  const onHrPage = pathname.startsWith("/kpi/hr-review") || pathname.startsWith("/recognition");
  useEffect(() => {
    if (isHr && !onHrPage) router.replace("/kpi/hr-review");
  }, [isHr, onHrPage, router]);

  // The Auditor does not get the KPI appraisal pages (the server refuses their data as well).
  const auditorOnAppraisal = !!user?.readOnly && pathname.startsWith("/kpi/");
  useEffect(() => {
    if (auditorOnAppraisal) router.replace("/kpi");
  }, [auditorOnAppraisal, router]);

  if (isLoading || (isHr && !onHrPage) || auditorOnAppraisal) {
    return (
      <div className="flex h-screen items-center justify-center bg-navy-900">
        <div className="flex flex-col items-center gap-3">
          <img src="/logo-10cs.svg" alt="10CS" width={60} height={50} className="animate-pulse" />
          <p className="text-sm text-navy-300">Loading...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen overflow-hidden bg-gray-100">
      <Sidebar mobileOpen={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)} />
      {user?.readOnly && <ReadOnlyButtons />}
      <div className="flex flex-1 flex-col overflow-hidden">
        <Topbar onMenuToggle={() => setMobileMenuOpen((v) => !v)} />
        {user?.readOnly && (
          <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900 lg:px-6">
            <strong>Read-only (Auditor).</strong> You can view and download. Changing anything is refused.
          </div>
        )}
        <main className="flex-1 overflow-y-auto bg-gray-50 p-4 lg:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
