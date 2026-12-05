import { notFound } from "next/navigation";
import { isDeskEnabled } from "@/lib/desk";

// Read DESK_ENABLED per request, not at build time.
export const dynamic = "force-dynamic";

export default function DeskLayout({ children }: { children: React.ReactNode }) {
  if (!isDeskEnabled()) notFound();
  return <>{children}</>;
}
