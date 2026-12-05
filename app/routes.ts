import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("app/p/:id", "routes/app.p.$id.tsx"),
  route("api/projects/:id/upload-url", "routes/api.projects.$id.upload-url.ts"),
  route("api/projects/:id/takes", "routes/api.projects.$id.takes.ts"),
  route("api/media/:projectId/*", "routes/api.media.$projectId.$.ts"),
  route("api/dev/r2/*", "routes/api.dev.r2.$.ts"),
] satisfies RouteConfig;
