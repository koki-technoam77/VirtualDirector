import { createRequestHandler } from "react-router";

export { ResearchWorkflow } from "./research-workflow";
export { RenderContainer } from "./render-container";

const requestHandler = createRequestHandler(
  () => import("virtual:react-router/server-build"),
  import.meta.env.MODE,
);

export default {
  async fetch(request) {
    return requestHandler(request);
  },
} satisfies ExportedHandler<Env>;
