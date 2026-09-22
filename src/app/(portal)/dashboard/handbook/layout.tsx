"use client";

import type { ReactNode } from "react";
import { RequirePermission } from "@/components/domain/require-permission";
import { PageHeader } from "@/components/ui/card";
import { HandbookShell } from "@/components/domain/handbook-shell";

/**
 * Persistent handbook layout.
 *
 * Next.js keeps a layout mounted while its child route segment changes, so the
 * chapter navigation, the search field and the table-of-contents column survive
 * chapter switches. Only the `[slug]` page below is re-rendered.
 */
export default function HandbookLayout({ children }: { children: ReactNode }) {
  return (
    <RequirePermission permission="view:handbook">
      <div className="space-y-6">
        <PageHeader
          eyebrow="Knowledge"
          title="Staff Handbook"
          description="The official Pride Haven staff handbook, maintained by the admin team."
        />
        <HandbookShell>{children}</HandbookShell>
      </div>
    </RequirePermission>
  );
}
