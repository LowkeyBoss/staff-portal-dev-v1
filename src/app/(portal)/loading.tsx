import { Skeleton, SkeletonCard, SkeletonStats } from "@/components/ui/feedback";

/**
 * Segment-level loading state for every dashboard route. Rendered INSIDE the
 * persistent portal layout, so the sidebar, top bar and background stay put and
 * only the content area shows a placeholder while the next page streams in.
 * Mirrors the common page shape (page header, stat row, cards) to keep the
 * transition visually quiet.
 */
export default function Loading() {
  return (
    <div aria-label="Loading page" role="status">
      <div className="mb-6 space-y-2 sm:mb-8">
        <Skeleton className="h-3 w-16" />
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <SkeletonStats />
      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <SkeletonCard className="xl:col-span-2" lines={5} />
        <SkeletonCard lines={5} />
      </div>
    </div>
  );
}
