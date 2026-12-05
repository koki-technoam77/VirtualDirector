import { getBuildTime } from "@/lib/app-info";

export default function HealthPage() {
  return (
    <main>
      <p>ok</p>
      <p>
        Build time: <time dateTime={getBuildTime()}>{getBuildTime()}</time>
      </p>
    </main>
  );
}
