"use client";

import { useStaffAuth } from "@/context/StaffAuthContext";

export function useStaffBackendSession() {
  return useStaffAuth();
}
