import Link from "next/link";
import { listDeskVideos } from "@/lib/desk-videos";

export default function DeskPage() {
  const videos = listDeskVideos();
  return (
    <main>
      <h1>Editor desk</h1>
      <p>
        <Link href="/desk/videos/new">New video</Link>
      </p>
      {videos.length === 0 ? (
        <p>No videos yet. Create your first one.</p>
      ) : (
        <ul>
          {videos.map((v) => (
            <li key={v.id}>
              <Link href={`/desk/videos/${v.id}`}>{v.title}</Link> ({v.status})
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
