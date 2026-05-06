import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const mediapipePoseShim = fileURLToPath(
  new URL("./src/shims/mediapipe-pose.js", import.meta.url),
);

export default defineConfig({
  base: "/CycleCheck/",
  resolve: {
    alias: {
      "@mediapipe/pose": mediapipePoseShim,
      "@mediapipe/pose/pose.js": mediapipePoseShim,
    },
  },
});
