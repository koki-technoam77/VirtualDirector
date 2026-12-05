import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import HealthPage from "./page";
import { getBuildTime } from "@/lib/app-info";

describe("/health page", () => {
  it("default-exports a component showing ok and the build time", () => {
    expect(typeof HealthPage).toBe("function");
    const html = renderToStaticMarkup(<HealthPage />);
    expect(html).toContain("ok");
    expect(html).toContain(getBuildTime());
  });
});
