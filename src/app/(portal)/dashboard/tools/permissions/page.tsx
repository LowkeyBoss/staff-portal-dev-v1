"use client";
import {ShieldCheck} from 'lucide-react';
import {ToolPage} from '@/components/domain/tool-page';
import {RequirePermission} from '@/components/domain/require-permission';
import {ManagerPolicyPanel} from '@/components/domain/manager-policy';
export default function PermissionsToolPage() {
  return (
    <RequirePermission permission="manage:permissions">
      <ToolPage title="Global Permissions Manager" description="Authoritative control over what every rank and every individual can see and do across the entire dashboard." icon={ShieldCheck}>
        <ManagerPolicyPanel />
      </ToolPage>
    </RequirePermission>
  );
}

