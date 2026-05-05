import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

const mediapipePoseShim = fileURLToPath(
  new URL("./src/shims/mediapipe-pose.js", import.meta.url),
);

export default defineConfig({
  resolve: {
    alias: {
      "@mediapipe/pose": mediapipePoseShim,
      "@mediapipe/pose/pose.js": mediapipePoseShim,
    },
  },
});
