"use client";

import { useCurrentUser } from "@/providers/auth-provider";
import { RequirePermission } from "@/components/domain/require-permission";
import { StaffProfileView } from "@/components/domain/staff-profile-view";

export default function ProfilePage() {
  return (
    <RequirePermission permission="view:profile">
      <Inner />
    </RequirePermission>
  );
}
function Inner() {
  const user = useCurrentUser();
  return <StaffProfileView staffId={user.id} />;
}
