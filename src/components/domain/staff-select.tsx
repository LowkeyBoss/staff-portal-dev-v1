"use client";

import { useMemo } from "react";
import { useStaffDirectory } from "@/hooks/use-staff";
import { compareStaff } from "@/lib/permissions";
import { SelectMenu, type SelectOption } from "@/components/ui/select-menu";

/**
 * Searchable staff picker backed by the shared directory cache.
 * Used whenever a manager needs to reference a colleague (collaborators,
 * related staff on events, author filters).
 */
export function StaffSelect({
  value,
  onChange,
  exclude = [],
  includeNone,
  noneLabel = "No one",
  ariaLabel = "Choose a staff member",
  className,
  disabled,
}: {
  value: string;
  onChange: (staffId: string) => void;
  exclude?: string[];
  /** Prepends an empty option with the given label. */
  includeNone?: boolean;
  noneLabel?: string;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
}) {
  const { staff } = useStaffDirectory();

  const options = useMemo<SelectOption[]>(() => {
    const skip = new Set(exclude);
    const list = staff
      .filter((s) => !skip.has(s.id) && s.account.status !== "terminated")
      .sort(compareStaff)
      .map((s) => ({
        value: s.id,
        label: s.displayName,
        description: `${s.id} · ${s.pronouns || "staff"}`,
        iconSrc: s.avatar ?? null,
      }));
    return includeNone ? [{ value: "", label: noneLabel }, ...list] : list;
  }, [staff, exclude, includeNone, noneLabel]);

  return (
    <SelectMenu
      value={value}
      onChange={onChange}
      options={options}
      ariaLabel={ariaLabel}
      className={className}
      disabled={disabled}
      searchable
      searchPlaceholder="Search staff…"
    />
  );
}
