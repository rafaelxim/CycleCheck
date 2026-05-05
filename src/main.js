document.title = "Bike Posture";

const uploadInput = document.querySelector("#cyclist-upload");
const uploadStatus = document.querySelector("#upload-status");
const modelStatus = document.querySelector("#model-status");
const previewArea = document.querySelector("#preview-area");
const previewStage = document.querySelector("#preview-stage");
const poseOverlay = document.querySelector("#pose-overlay");
const resultsArea = document.querySelector("#results-area");
const loadingModal = document.querySelector("#loading-modal");
const loadingModalMessage = document.querySelector("#loading-modal-message");

const poseWorker = new Worker(new URL("./workers/pose.worker.js", import.meta.url), {
  type: "module",
});

setModelStatus("Loading pose worker...", "neutral");
showLoadingModal("Loading pose worker...");

const state = {
  selectedFile: null,
  imageSource: null,
  objectUrl: null,
  poseWorkerReady: false,
  poseWorkerError: null,
  poseResult: null,
  poseInferenceRunning: false,
  poseInferenceError: null,
  activeInferenceRequestId: null,
  nextInferenceRequestId: 1,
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

function showLoadingModal(message) {
  if (!loadingModal || !loadingModalMessage) return;
  loadingModalMessage.textContent = message;
  loadingModal.hidden = false;
}

function hideLoadingModal() {
  if (!loadingModal) return;
  loadingModal.hidden = true;
}

function clearImageSource() {
  if (state.objectUrl) {
    URL.revokeObjectURL(state.objectUrl);
  }

  state.selectedFile = null;
  state.imageSource = null;
  state.objectUrl = null;
  state.activeInferenceRequestId = null;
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

function requestPoseInference(file = state.selectedFile) {
  if (!file || !state.poseWorkerReady) {
    return;
  }

  const requestId = state.nextInferenceRequestId++;

  state.activeInferenceRequestId = requestId;
  state.poseInferenceRunning = true;
  state.poseInferenceError = null;
  state.poseResult = null;

  showLoadingModal("Analyzing image...");
  renderResults();

  poseWorker.postMessage({
    type: "infer",
    requestId,
    file,
  });
}

function handleWorkerMessage(event) {
  const data = event.data ?? {};

  if (data.type === "ready") {
    state.poseWorkerReady = true;
    state.poseWorkerError = null;
    hideLoadingModal();
    setModelStatus("Pose worker ready.", "success");

    if (state.selectedFile) {
      requestPoseInference();
    }
    return;
  }

  if (data.type === "error") {
    state.poseWorkerReady = false;
    state.poseWorkerError = data.message ?? "Failed to initialize pose worker.";
    setModelStatus(`Pose worker error: ${state.poseWorkerError}`, "error");
    state.poseInferenceRunning = false;
    hideLoadingModal();
    renderResults();
    return;
  }

  if (data.requestId !== state.activeInferenceRequestId) {
    return;
  }

  if (data.type === "pose-result") {
    state.poseInferenceRunning = false;
    state.poseInferenceError = null;
    state.poseResult = data.result;
    hideLoadingModal();
    renderOverlay();
    renderResults();
    return;
  }

  if (data.type === "pose-error") {
    state.poseInferenceRunning = false;
    state.poseInferenceError = data.message ?? "Pose inference failed.";
    state.poseResult = null;
    hideLoadingModal();
    clearOverlay();
    renderResults();
  }
}

function handleUploadChange(event) {
  const input = event.currentTarget;
  const file = input.files?.[0];

  clearImageSource();

  if (!file) {
    renderPreview();
    state.poseInferenceError = null;
    state.poseResult = null;
    hideLoadingModal();
    setStatus("No image selected.", "neutral");
    renderResults();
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
  state.poseInferenceError = null;
  state.poseResult = null;

  renderPreview();
  setStatus(`Selected: ${file.name}`, "success");

  if (state.poseWorkerReady) {
    requestPoseInference(file);
  } else {
    renderResults();
  }
}

poseWorker.addEventListener("message", handleWorkerMessage);
poseWorker.postMessage({ type: "init" });

if (uploadInput) {
  uploadInput.addEventListener("change", handleUploadChange);
}

renderResults();

window.addEventListener("resize", () => {
  renderOverlay();
});

window.bikePostureAppState = state;

console.info("Bike Posture app shell loaded.");
