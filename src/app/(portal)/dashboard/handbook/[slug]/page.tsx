"use client";

import { useParams } from "next/navigation";
import { RequirePermission } from "@/components/domain/require-permission";
import { HandbookView } from "@/components/domain/handbook-view";

export default function HandbookArticlePage() {
  const params = useParams<{ slug: string }>();
  return (
    <RequirePermission permission="view:handbook">
      <HandbookView slug={params.slug} />
    </RequirePermission>
  );
}
