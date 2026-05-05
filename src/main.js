import * as poseDetection from "@tensorflow-models/pose-detection";
import "@tensorflow/tfjs-backend-webgl";
import * as tf from "@tensorflow/tfjs-core";

document.title = "Bike Posture";

const uploadInput = document.querySelector("#cyclist-upload");
const uploadStatus = document.querySelector("#upload-status");
const modelStatus = document.querySelector("#model-status");
const previewArea = document.querySelector("#preview-area");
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

function renderPreview() {
  if (!previewArea) return;

  previewArea.innerHTML = "";

  if (!state.imageSource) {
    previewArea.classList.add("placeholder");
    previewArea.textContent = "Image preview will appear here.";
    return;
  }

  const image = document.createElement("img");
  image.className = "preview-image";
  image.src = state.imageSource;
  image.alt = state.selectedFile?.name ? `Preview of ${state.selectedFile.name}` : "Uploaded cyclist image preview";

  previewArea.classList.remove("placeholder");
  previewArea.appendChild(image);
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

    debugger

    renderResults();
  } catch (error) {
    state.poseInferenceError = error instanceof Error ? error.message : "Pose inference failed.";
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

window.bikePostureAppState = state;

console.info("Bike Posture app shell loaded.");
