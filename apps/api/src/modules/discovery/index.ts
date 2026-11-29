import type { AppModule } from "../../http/types";
import type { RateLimiter } from "../../rate-limit/types";
import { registerDiscoveryRoutes } from "./routes";
import type { DiscoveryService } from "./service";
import { registerUploadRoutes, type UploadService } from "./uploads";

export { createDiscoveryService } from "./service";
export type { DiscoveryDeps, DiscoveryService } from "./service";
export { createDiscoveryRunner } from "./runner";
export type { DiscoveryRunner } from "./runner";

export function createDiscoveryModule(o: { service: DiscoveryService; limiter: RateLimiter; uploads?: UploadService }): AppModule {
  return {
    name: "discovery",
    register: (app, guards) => {
      registerDiscoveryRoutes(app, guards, o.service, o.limiter);
      if (o.uploads) registerUploadRoutes(app, guards, o.uploads, o.limiter);
    },
  };
}
export { createUploadService, readLine } from "./uploads";
export type { UploadService } from "./uploads";
export { createLiveRunner } from "./live-runner";
export type { LiveRunner } from "./live-runner";
export { createCachedSearch } from "./live/cache";
export type { CachedSearch } from "./live/cache";
