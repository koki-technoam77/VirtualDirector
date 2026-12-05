import { appName } from "@/lib/app-info";

export default function Home() {
  return (
    <main>
      <h1>{appName}</h1>
      <p>Seed app. Features are added by the software factory.</p>
    </main>
  );
}
