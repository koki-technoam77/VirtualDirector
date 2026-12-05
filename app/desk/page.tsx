import Link from "next/link";

export default function DeskPage() {
  return (
    <main>
      <h1>Editor desk</h1>
      <Link href="/desk/new">New story</Link>
    </main>
  );
}
