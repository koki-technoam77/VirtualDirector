import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("app/p/:id", "routes/app.p.$id.tsx"),
  route("api/projects", "routes/api.projects.ts"),
  route("api/projects/:id/state", "routes/api.projects.$id.state.ts"),
  route("api/projects/:id/description", "routes/api.projects.$id.description.ts"),
  route("api/projects/:id/retry", "routes/api.projects.$id.retry.ts"),
  route("api/proposals/:id/choose", "routes/api.proposals.$id.choose.ts"),
  route("api/projects/:id/upload-url", "routes/api.projects.$id.upload-url.ts"),
  route("api/projects/:id/takes", "routes/api.projects.$id.takes.ts"),
  route("api/projects/:id/generate", "routes/api.projects.$id.generate.ts"),
  route("api/projects/:id/generation/:jobId", "routes/api.projects.$id.generation.$jobId.ts"),
  route("api/media/:projectId/*", "routes/api.media.$projectId.$.ts"),
  route("api/debug/render", "routes/api.debug.render.ts"),
  route("api/dev/r2/*", "routes/api.dev.r2.$.ts"),
] satisfies RouteConfig;
