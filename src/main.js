import * as tf from "@tensorflow/tfjs-core";
import "@tensorflow/tfjs-backend-webgl";
import * as poseDetection from "@tensorflow-models/pose-detection";

document.title = "Bike Posture";

const uploadInput = document.querySelector("#cyclist-upload");
const uploadStatus = document.querySelector("#upload-status");
const modelStatus = document.querySelector("#model-status");
const previewArea = document.querySelector("#preview-area");

const state = {
  selectedFile: null,
  imageSource: null,
  objectUrl: null,
  poseDetector: null,
  poseModelReady: false,
  poseModelError: null,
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
}

if (uploadInput) {
  uploadInput.addEventListener("change", handleUploadChange);
}

loadPoseModel();

window.bikePostureAppState = state;

console.info("Bike Posture app shell loaded.");
