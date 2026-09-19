"use client";

import { RequirePermission } from "@/components/domain/require-permission";
import { HandbookView } from "@/components/domain/handbook-view";

export default function HandbookPage() {
  return (
    <RequirePermission permission="view:handbook">
      <HandbookView />
    </RequirePermission>
  );
}
