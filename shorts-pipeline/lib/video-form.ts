import { MAX_UPLOAD_BYTES, MISSING_FILE, MISSING_TITLE, SIZE_LIMIT_MESSAGE } from "@/lib/video-messages";

// Client-side check for the new video form. Returns a message, or null when the form is fine.
// fileSize is null when no file was chosen.
export function checkNewVideo(title: string, fileSize: number | null): string | null {
  const noTitle = title.trim() === "";
  const noFile = fileSize === null || fileSize === 0;
  if (noTitle && noFile) return `${MISSING_TITLE} ${MISSING_FILE}`;
  if (noTitle) return MISSING_TITLE;
  if (noFile) return MISSING_FILE;
  if (fileSize > MAX_UPLOAD_BYTES) return SIZE_LIMIT_MESSAGE;
  return null;
}
