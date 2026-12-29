"use client";

import { useMemo, useState } from "react";
import {dayKey} from "@/lib/dates";
import { Users } from "lucide-react";
import type { Role, StaffStatus } from "@/lib/types";
import { compareStaff, ROLE_META, ROLE_ORDER, STATUS_META, STATUS_ORDER } from "@/lib/permissions";
import { staffService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useDebouncedValue } from "@/hooks/use-misc";
import { useAuth, useCurrentUser } from "@/providers/auth-provider";
import { PageHeader } from "@/components/ui/card";
import { SearchInput } from "@/components/ui/controls";
import { SelectMenu } from "@/components/ui/select-menu";
import { EmptyState, ErrorState, SkeletonGrid } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { StaffCard } from "@/components/domain/staff-card";
import { RequirePermission } from "@/components/domain/require-permission";

type Sort = "rank" | "name" | "newest" | "standing";

export default function DirectoryPage() {
  return (
    <RequirePermission permission="view:directory">
      <Directory />
    </RequirePermission>
  );
}

function Directory() {
  const me = useCurrentUser();
  const { can } = useAuth();
  const [query, setQuery] = useState("");
  const [role, setRole] = useState<Role | "all">("all");
  const [status, setStatus] = useState<StaffStatus | "all">("all");
  const [sort, setSort] = useState<Sort>("rank");
  const debounced = useDebouncedValue(query, 200);
  const { data, loading, error, reload } = useAsync(() => staffService.list(), [], { key: "staff:list" });

  const filtered = useMemo(() => {
    if (!data) return [];
    const q = debounced.trim().toLowerCase();
    const list = data.filter((s) => (role === "all" || s.role === role) && (status === "all" || s.status === status) && (!q || `${s.displayName} ${s.username} ${s.discordUsername} ${s.modId}`.toLowerCase().includes(q)));
    return [...list].sort((a, b) => {
      if (sort === "name") return a.displayName.localeCompare(b.displayName);
      if (sort === "newest") return dayKey(b.staffSince).localeCompare(dayKey(a.staffSince));
      if (sort === "standing") return (b.standingScore ?? -1) - (a.standingScore ?? -1);
      return compareStaff(a, b);
    });
  }, [data, debounced, role, status, sort]);

  const roleOptions = [
    { value: "all" as Role | "all", label: "All ranks", description: `${data?.length ?? 0} staff members` },
    ...[...ROLE_ORDER].reverse().map((r) => ({ value: r as Role | "all", label: ROLE_META[r].plural, icon: ROLE_META[r].icon, iconSrc: ROLE_META[r].customIcon, color: ROLE_META[r].hex, description: `${data?.filter((s) => s.role === r).length ?? 0} members` })),
  ];

  return (
    <div>
      <PageHeader eyebrow="Staff" title="Staff Directory" description={`Everyone who keeps Pride Haven safe and welcoming. ${data ? `${data.length} staff members` : "loading the roster"}.`} />

      <div className="mb-5 grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_200px_180px_180px]">
        <SearchInput value={query} onChange={setQuery} placeholder="Search by name, username or mod ID…" />
        <SelectMenu<Role | "all"> ariaLabel="Filter by rank" value={role} onChange={(v) => setRole(v)} options={roleOptions} />
        <SelectMenu<StaffStatus | "all"> ariaLabel="Filter by status" value={status} onChange={(v) => setStatus(v)} options={[{ value: "all" as const, label: "All statuses" }, ...STATUS_ORDER.map((s) => ({ value: s as StaffStatus | "all", label: STATUS_META[s].label, color: STATUS_META[s].hex, description: `${data?.filter((x) => x.status === s).length ?? 0} members` }))]} />
        <SelectMenu<Sort> ariaLabel="Sort directory" value={sort} onChange={(v) => setSort(v)} options={[{ value: "rank", label: "Sort: Rank" }, { value: "name", label: "Sort: Name" }, { value: "newest", label: "Sort: Newest" }, ...(can("view:team_standings") ? [{ value: "standing" as Sort, label: "Sort: Standing" }] : [])]} />
      </div>

      {loading ? (
        <SkeletonGrid count={9} />
      ) : error ? (
        <ErrorState onRetry={reload} />
      ) : filtered.length === 0 ? (
        <EmptyState icon={Users} title="No staff found" description="Try adjusting your search or filters." action={<Button variant="secondary" onClick={() => { setQuery(""); setRole("all"); setStatus("all"); }}>Clear filters</Button>} />
      ) : (
        <>
          <p className="mb-3 text-xs text-subtle">Showing {filtered.length} of {data?.length}</p>
          <div className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {filtered.map((s) => (
              <StaffCard key={s.id} staff={s} isSelf={s.id === me.id} showScore={can("view:team_standings") || s.id === me.id} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
