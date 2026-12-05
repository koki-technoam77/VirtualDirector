"use server";

import { revalidatePath } from "next/cache";
import { notFound } from "next/navigation";
import { isDeskEnabled } from "@/lib/desk";
import { transcribeVideo } from "@/lib/videos";

export async function retryTranscriptionAction(fd: FormData): Promise<void> {
  if (!isDeskEnabled()) notFound();
  const id = String(fd.get("id") ?? "");
  await transcribeVideo(id);
  revalidatePath(`/desk/videos/${id}`);
}
