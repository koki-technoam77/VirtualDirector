import Link from "next/link";

export default function DeskPage() {
  return (
    <main>
      <h1>Editor desk</h1>
      <p>
        <Link href="/desk/new">New story</Link>
      </p>
      <p>
        <Link href="/desk/videos/new">New video</Link>
      </p>
    </main>
  );
}
