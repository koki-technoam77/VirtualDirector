import { notFound } from "next/navigation";
import { isDeskEnabled } from "@/lib/desk";
import { NewVideoForm } from "./new-video-form";

export const dynamic = "force-dynamic";

export default function NewVideoPage() {
  if (!isDeskEnabled()) notFound();
  return (
    <main>
      <h1>New video</h1>
      <NewVideoForm />
    </main>
  );
}
