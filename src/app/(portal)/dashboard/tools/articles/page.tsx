"use client";

import { useState } from "react";
import { LibraryBig } from "lucide-react";
import type { DocumentType } from "@/lib/documents";
import { RequirePermission } from "@/components/domain/require-permission";
import { ToolPage } from "@/components/domain/tool-page";
import { DocumentManager } from "@/components/domain/document-manager";
import { Tabs } from "@/components/ui/tabs";

/**
 * Cross-author oversight across both documentation systems.
 *
 * This tool does not grant anything by itself. The server decides which
 * documents come back and rejects any mutation the caller is not entitled to,
 * so someone without cross-author permission simply sees a narrower list.
 */
export default function ArticleManagerPage() {
  return (
    <RequirePermission permission="view:article_manager">
      <ToolPage
        title="Article Manager"
        description="Oversight across every handbook chapter and resource. Search by author, status or version, inspect history and restore earlier versions where your permissions allow it."
        icon={LibraryBig}
      >
        <Articles />
      </ToolPage>
    </RequirePermission>
  );
}

function Articles() {
  const [type, setType] = useState<DocumentType>("resource");
  return (
    <div className="space-y-4">
      <Tabs<DocumentType>
        ariaLabel="Document type"
        value={type}
        onChange={setType}
        variant="pills"
        items={[
          { value: "resource", label: "Resources" },
          { value: "handbook", label: "Handbook" },
        ]}
      />
      <DocumentManager
        key={type}
        type={type}
        scope="all"
        title={type === "handbook" ? "handbook chapters" : "resources"}
        description={
          type === "handbook"
            ? "Every handbook chapter, including hidden and archived ones. Changes here follow the same publishing rules as the Handbook Manager."
            : "Every resource across all authors. You can review and administer them, but publishing an article stays with its author unless you hold cross-author permission."
        }
        canCreate={false}
      />
    </div>
  );
}
