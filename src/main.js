import * as poseDetection from "@tensorflow-models/pose-detection";
import "@tensorflow/tfjs-backend-webgl";
import * as tf from "@tensorflow/tfjs-core";

document.title = "Bike Posture";

const uploadInput = document.querySelector("#cyclist-upload");
const uploadStatus = document.querySelector("#upload-status");
const modelStatus = document.querySelector("#model-status");
const previewArea = document.querySelector("#preview-area");
const previewStage = document.querySelector("#preview-stage");
const poseOverlay = document.querySelector("#pose-overlay");
const resultsArea = document.querySelector("#results-area");

const state = {
  selectedFile: null,
  imageSource: null,
  objectUrl: null,
  poseDetector: null,
  poseModelReady: false,
  poseModelError: null,
  poseResult: null,
  poseInferenceRunning: false,
  poseInferenceError: null,
};

function setStatus(message, tone = "neutral") {
  if (!uploadStatus) return;
  uploadStatus.textContent = message;
  uploadStatus.dataset.tone = tone;
}

function setModelStatus(message, tone = "neutral") {
  if (!modelStatus) return;
  modelStatus.textContent = message;
  modelStatus.dataset.tone = tone;
}

function clearImageSource() {
  if (state.objectUrl) {
    URL.revokeObjectURL(state.objectUrl);
  }

  state.selectedFile = null;
  state.imageSource = null;
  state.objectUrl = null;
}

function clearOverlay() {
  if (!poseOverlay) return;

  const context = poseOverlay.getContext("2d");
  if (!context) return;

  context.clearRect(0, 0, poseOverlay.width, poseOverlay.height);
}

function resizeOverlay(imageElement) {
  if (!poseOverlay || !previewStage || !imageElement) return null;

  const stageWidth = previewStage.clientWidth;
  const stageHeight = previewStage.clientHeight;
  const naturalWidth = imageElement.naturalWidth || imageElement.width;
  const naturalHeight = imageElement.naturalHeight || imageElement.height;

  if (!stageWidth || !stageHeight || !naturalWidth || !naturalHeight) return null;

  poseOverlay.width = stageWidth;
  poseOverlay.height = stageHeight;

  const scale = Math.min(stageWidth / naturalWidth, stageHeight / naturalHeight);
  const drawWidth = naturalWidth * scale;
  const drawHeight = naturalHeight * scale;
  const offsetX = (stageWidth - drawWidth) / 2;
  const offsetY = (stageHeight - drawHeight) / 2;

  return { drawWidth, drawHeight, offsetX, offsetY, naturalWidth, naturalHeight };
}

function renderOverlay() {
  if (!poseOverlay || !previewArea) return;

  const context = poseOverlay.getContext("2d");
  if (!context) return;

  context.clearRect(0, 0, poseOverlay.width, poseOverlay.height);

  if (!state.poseResult?.keypoints?.length) return;

  const imageElement = previewArea.querySelector("img");
  if (!imageElement) return;

  const box = resizeOverlay(imageElement);
  if (!box) return;

  const { drawWidth, drawHeight, offsetX, offsetY, naturalWidth, naturalHeight } = box;
  const scaleX = drawWidth / naturalWidth;
  const scaleY = drawHeight / naturalHeight;
  const keypoints = state.poseResult.keypoints;
  const keypointMap = new Map(
    keypoints
      .filter((keypoint) => keypoint && typeof keypoint.name === "string")
      .map((keypoint) => [keypoint.name, keypoint]),
  );

  const connections = [
    ["left_shoulder", "right_shoulder"],
    ["left_shoulder", "left_elbow"],
    ["left_elbow", "left_wrist"],
    ["right_shoulder", "right_elbow"],
    ["right_elbow", "right_wrist"],
    ["left_shoulder", "left_hip"],
    ["right_shoulder", "right_hip"],
    ["left_hip", "right_hip"],
    ["left_hip", "left_knee"],
    ["left_knee", "left_ankle"],
    ["right_hip", "right_knee"],
    ["right_knee", "right_ankle"],
  ];

  context.save();
  context.translate(offsetX, offsetY);
  context.lineWidth = 3;
  context.strokeStyle = "#c0392b";
  context.fillStyle = "#c0392b";

  for (const [startName, endName] of connections) {
    const start = keypointMap.get(startName);
    const end = keypointMap.get(endName);

    if (!start || !end || (start.score ?? 0) < 0.2 || (end.score ?? 0) < 0.2) {
      continue;
    }

    context.beginPath();
    context.moveTo(start.x * scaleX, start.y * scaleY);
    context.lineTo(end.x * scaleX, end.y * scaleY);
    context.stroke();
  }

  for (const keypoint of keypoints) {
    if ((keypoint?.score ?? 0) < 0.2) continue;

    context.beginPath();
    context.arc(keypoint.x * scaleX, keypoint.y * scaleY, 5, 0, Math.PI * 2);
    context.fill();
  }

  context.restore();
}

function renderPreview() {
  if (!previewArea) return;

  previewArea.innerHTML = "";

  if (!state.imageSource) {
    previewArea.classList.add("placeholder");
    previewArea.textContent = "Image preview will appear here.";
    clearOverlay();
    return;
  }

  const image = document.createElement("img");
  image.className = "preview-image";
  image.alt = state.selectedFile?.name ? `Preview of ${state.selectedFile.name}` : "Uploaded cyclist image preview";
  image.onload = () => renderOverlay();
  image.onerror = () => clearOverlay();
  image.src = state.imageSource;

  previewArea.classList.remove("placeholder");
  previewArea.appendChild(image);
  if (image.complete) {
    renderOverlay();
  }
}

function renderResults() {
  if (!resultsArea) return;

  resultsArea.innerHTML = "";

  if (state.poseInferenceRunning) {
    resultsArea.classList.add("placeholder");
    resultsArea.textContent = "Running pose inference...";
    return;
  }

  if (state.poseInferenceError) {
    resultsArea.classList.add("placeholder");
    resultsArea.textContent = state.poseInferenceError;
    return;
  }

  if (!state.poseResult) {
    resultsArea.classList.add("placeholder");
    resultsArea.textContent = "Posture result will appear here.";
    return;
  }

  const summary = document.createElement("div");
  summary.className = "result-summary";
  summary.textContent = `Pose detected with ${state.poseResult.keypoints.length} keypoints.`;
  resultsArea.classList.remove("placeholder");
  resultsArea.appendChild(summary);
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Unable to load the selected image."));
    image.src = url;
  });
}

async function runPoseInference() {
  if (!state.poseDetector || !state.poseModelReady || !state.imageSource) {
    return;
  }

  state.poseInferenceRunning = true;
  state.poseInferenceError = null;
  state.poseResult = null;
  renderResults();

  try {
    const image = await loadImage(state.imageSource);
    const poses = await state.poseDetector.estimatePoses(image);
    const pose = poses[0] ?? null;

    if (!pose) {
      state.poseInferenceError = "No pose could be detected in the uploaded image.";
      renderResults();
      return;
    }

    state.poseResult = {
      pose,
      keypoints: pose.keypoints ?? [],
      keypoints3D: pose.keypoints3D ?? null,
      score: typeof pose.score === "number" ? pose.score : null,
    };

    renderOverlay();
    renderResults();
  } catch (error) {
    state.poseInferenceError = error instanceof Error ? error.message : "Pose inference failed.";
    clearOverlay();
    renderResults();
  } finally {
    state.poseInferenceRunning = false;
    renderResults();
  }
}

async function loadPoseModel() {
  try {
    setModelStatus("Loading pose model...", "neutral");
    state.poseModelError = null;

    await tf.setBackend("webgl");
    await tf.ready();

    state.poseDetector = await poseDetection.createDetector(
      poseDetection.SupportedModels.MoveNet,
      {
        modelType: poseDetection.movenet.modelType.SINGLEPOSE_LIGHTNING,
      },
    );

    state.poseModelReady = true;
    setModelStatus("Pose model ready.", "success");

    if (state.imageSource) {
      await runPoseInference();
    }
  } catch (error) {
    state.poseDetector = null;
    state.poseModelReady = false;
    state.poseModelError = error instanceof Error ? error.message : "Failed to load pose model.";
    setModelStatus(`Pose model error: ${state.poseModelError}`, "error");
  }
}

function handleUploadChange(event) {
  const input = event.currentTarget;
  const file = input.files?.[0];

  clearImageSource();

  if (!file) {
    renderPreview();
    setStatus("No image selected.", "neutral");
    return;
  }

  if (!file.type.startsWith("image/")) {
    input.value = "";
    setStatus("Please choose a valid image file.", "error");
    return;
  }

  const objectUrl = URL.createObjectURL(file);

  state.selectedFile = file;
  state.imageSource = objectUrl;
  state.objectUrl = objectUrl;

  renderPreview();
  setStatus(`Selected: ${file.name}`, "success");

  if (state.poseModelReady) {
    void runPoseInference();
  } else {
    state.poseInferenceError = null;
    state.poseResult = null;
    renderResults();
  }
}

if (uploadInput) {
  uploadInput.addEventListener("change", handleUploadChange);
}

loadPoseModel();

renderResults();

window.addEventListener("resize", () => {
  renderOverlay();
});

window.bikePostureAppState = state;

console.info("Bike Posture app shell loaded.");
