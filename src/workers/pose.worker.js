import * as tf from "@tensorflow/tfjs-core";
import { setWasmPaths } from "@tensorflow/tfjs-backend-wasm";
import "@tensorflow/tfjs-backend-wasm";
import * as poseDetection from "@tensorflow-models/pose-detection";
import wasmPath from "@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm.wasm?url";
import wasmSimdPath from "@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm-simd.wasm?url";
import wasmThreadedSimdPath from "@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm-threaded-simd.wasm?url";

let detector = null;
let initializationPromise = null;

function ensureWasmPaths() {
  setWasmPaths({
    "tfjs-backend-wasm.wasm": wasmPath,
    "tfjs-backend-wasm-simd.wasm": wasmSimdPath,
    "tfjs-backend-wasm-threaded-simd.wasm": wasmThreadedSimdPath,
  });
}

async function initializeWorker() {
  if (detector) {
    return detector;
  }

  if (initializationPromise) {
    return initializationPromise;
  }

  initializationPromise = (async () => {
    ensureWasmPaths();
    await tf.setBackend("wasm");
    await tf.ready();

    detector = await poseDetection.createDetector(
      poseDetection.SupportedModels.MoveNet,
      {
        modelType: poseDetection.movenet.modelType.SINGLEPOSE_LIGHTNING,
      },
    );

    postMessage({ type: "ready" });
    return detector;
  })().catch((error) => {
    detector = null;
    initializationPromise = null;
    const message = error instanceof Error ? error.message : "Failed to initialize pose worker.";
    postMessage({ type: "error", message });
    throw error;
  });

  return initializationPromise;
}

async function inferPose(file, requestId) {
  const activeDetector = await initializeWorker();

  try {
    const bitmap = await createImageBitmap(file);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d");

    if (!context) {
      throw new Error("Unable to create canvas context in the worker.");
    }

    context.drawImage(bitmap, 0, 0);

    const imageData = context.getImageData(0, 0, bitmap.width, bitmap.height);
    bitmap.close?.();

    const poses = await activeDetector.estimatePoses(imageData);
    const pose = poses[0] ?? null;

    if (!pose) {
      postMessage({
        type: "pose-error",
        requestId,
        message: "No pose could be detected in the uploaded image.",
      });
      return;
    }

    postMessage({
      type: "pose-result",
      requestId,
      result: {
        keypoints: pose.keypoints ?? [],
        keypoints3D: pose.keypoints3D ?? null,
        score: typeof pose.score === "number" ? pose.score : null,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Pose inference failed.";
    postMessage({ type: "pose-error", requestId, message });
  }
}

self.addEventListener("message", (event) => {
  const data = event.data ?? {};

  if (data.type === "init") {
    void initializeWorker();
    return;
  }

  if (data.type === "infer") {
    void inferPose(data.file, data.requestId);
  }
});

