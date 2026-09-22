"use client";

import { useParams } from "next/navigation";
import { HandbookReader } from "@/components/domain/handbook-reader";

/**
 * A chapter URL. The surrounding layout stays mounted, so navigating here from
 * another chapter swaps only this component while keeping the URL bookmarkable
 * and directly loadable on refresh.
 */
export default function HandbookChapterPage() {
  const params = useParams<{ slug: string }>();
  return <HandbookReader slug={params.slug} />;
}
