"use client";

import { Library } from "lucide-react";
import { useAuth } from "@/providers/auth-provider";
import { RequirePermission } from "@/components/domain/require-permission";
import { ToolPage } from "@/components/domain/tool-page";
import { DocumentManager } from "@/components/domain/document-manager";

export default function ResourceManagerPage() {
  return (
    <RequirePermission permission="view:resource_manager">
      <ToolPage
        title="Resource Manager"
        description="Create and maintain the resources you own. Invite collaborators to help write, and publish new versions when you are ready."
        icon={Library}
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
      type="resource"
      scope="own"
      title="resources"
      description="You see the resources you author or collaborate on. Only the author of an article can publish a new version of it."
      canCreate={can("create:resources")}
    />
  );
}
