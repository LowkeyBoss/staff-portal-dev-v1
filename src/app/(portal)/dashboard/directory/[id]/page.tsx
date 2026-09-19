"use client";

import { useParams } from "next/navigation";
import { RequirePermission } from "@/components/domain/require-permission";
import { StaffProfileView } from "@/components/domain/staff-profile-view";

export default function StaffProfilePage() {
  const params = useParams<{ id: string }>();
  return (
    <RequirePermission permission="view:directory">
      <StaffProfileView staffId={decodeURIComponent(params.id)} backHref="/dashboard/directory" />
    </RequirePermission>
  );
}
