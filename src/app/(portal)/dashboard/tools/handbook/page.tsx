"use client";

import { BookOpen } from "lucide-react";
import { useAuth } from "@/providers/auth-provider";
import { RequirePermission } from "@/components/domain/require-permission";
import { ToolPage } from "@/components/domain/tool-page";
import { DocumentManager } from "@/components/domain/document-manager";

export default function HandbookManagerPage() {
  return (
    <RequirePermission permission="view:handbook_manager">
      <ToolPage
        title="Handbook Manager"
        description="Write, order and publish the official staff handbook. Publishing records a new version you can compare against and roll back to."
        icon={BookOpen}
      >
        <Manager />
      </ToolPage>
    </RequirePermission>
  );
}

function Manager() {
  const { can } = useAuth();
  return (
    <DocumentManager
      type="handbook"
      scope="all"
      title="handbook chapters"
      description="Chapters appear to staff in the order shown here. Hidden and archived chapters keep their history."
      canCreate={can("manage:handbook")}
    />
  );
}
