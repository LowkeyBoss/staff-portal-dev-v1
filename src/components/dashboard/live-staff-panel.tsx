'use client';
import { Users } from 'lucide-react';
import { useAsync } from '@/hooks/use-async';
import { loadStaffTotal } from '@/services/api/dashboard-panels';
import { StatCard } from '@/components/ui/card';
import { ErrorState } from '@/components/ui/feedback';

export function LiveStaffPanel({actorId}: {actorId: string}) {
  const {data, loading, error, reload} = useAsync(loadStaffTotal, [actorId]);
  return <section aria-label="Staff directory summary" aria-busy={loading}>
    {loading ? <p role="status">Loading staff total…</p> : error || data === null ? <ErrorState onRetry={reload} /> :
      <StatCard label="Staff accounts" value={data} icon={Users} hint="Non-archived accounts, including inactive staff" />}
  </section>;
}
