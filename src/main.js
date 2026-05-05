import { evaluateCyclistPosture } from "./lib/angle-scoring.js";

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
  postureAssessment: null,
  poseInferenceRunning: false,
  poseInferenceError: null,
  activeInferenceRequestId: null,
  nextInferenceRequestId: 1,
};

const STATUS_COLORS = {
  ideal: "#1d6b3a",
  acceptable: "#8a5b14",
  warning: "#9c2f2f",
  unavailable: "#756f66",
  softSignal: "#5f4786",
  neutral: "#b7aea1",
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

function statusToColor(status) {
  const normalized = String(status ?? "").toLowerCase().replaceAll(" ", "");

  if (normalized === "ideal") return STATUS_COLORS.ideal;
  if (normalized === "acceptable") return STATUS_COLORS.acceptable;
  if (normalized === "warning") return STATUS_COLORS.warning;
  if (normalized === "unavailable") return STATUS_COLORS.unavailable;
  if (normalized === "softsignal") return STATUS_COLORS.softSignal;

  return STATUS_COLORS.neutral;
}

function getPostureOverlayPalette() {
  if (!state.postureAssessment) {
    return {
      torso: STATUS_COLORS.neutral,
      hip: STATUS_COLORS.neutral,
      knee: STATUS_COLORS.neutral,
      elbow: STATUS_COLORS.neutral,
      neck: STATUS_COLORS.neutral,
    };
  }

  const { angles } = state.postureAssessment;

  return {
    torso: statusToColor(angles.torsoLean.status),
    hip: statusToColor(angles.hipAngle.status),
    knee: statusToColor(angles.kneeAngle.status),
    elbow: statusToColor(angles.elbowAngle.status),
    neck: statusToColor(angles.neckAngle.status),
  };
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

  const palette = getPostureOverlayPalette();
  const side = state.postureAssessment?.side ?? "left";
  const sideKeypoints = {
    shoulder: keypointMap.get(`${side}_shoulder`),
    elbow: keypointMap.get(`${side}_elbow`),
    wrist: keypointMap.get(`${side}_wrist`),
    hip: keypointMap.get(`${side}_hip`),
    knee: keypointMap.get(`${side}_knee`),
    ankle: keypointMap.get(`${side}_ankle`),
  };

  const connections = [
    {
      start: sideKeypoints.shoulder,
      end: sideKeypoints.elbow,
      color: palette.elbow,
    },
    {
      start: sideKeypoints.elbow,
      end: sideKeypoints.wrist,
      color: palette.elbow,
    },
    {
      start: sideKeypoints.shoulder,
      end: sideKeypoints.hip,
      color: palette.torso,
    },
    {
      start: sideKeypoints.hip,
      end: sideKeypoints.knee,
      color: palette.knee,
    },
    {
      start: sideKeypoints.knee,
      end: sideKeypoints.ankle,
      color: palette.knee,
    },
  ];
  const bodyKeypointNames = new Set([
    `${side}_shoulder`,
    `${side}_elbow`,
    `${side}_wrist`,
    `${side}_hip`,
    `${side}_knee`,
    `${side}_ankle`,
  ]);

  context.save();
  context.translate(offsetX, offsetY);
  context.lineWidth = 3;
  context.lineCap = "round";

  for (const { start, end, color } of connections) {
    if (!start || !end || (start.score ?? 0) < 0.2 || (end.score ?? 0) < 0.2) {
      continue;
    }

    context.strokeStyle = color;
    context.beginPath();
    context.moveTo(start.x * scaleX, start.y * scaleY);
    context.lineTo(end.x * scaleX, end.y * scaleY);
    context.stroke();
  }

  for (const keypoint of keypoints) {
    if (!bodyKeypointNames.has(keypoint?.name)) continue;
    if ((keypoint?.score ?? 0) < 0.2) continue;

    let color = STATUS_COLORS.neutral;
    if (state.postureAssessment) {
      if (keypoint.name === `${side}_shoulder` || keypoint.name === `${side}_hip`) {
        color = palette.torso;
      } else if (keypoint.name === `${side}_knee` || keypoint.name === `${side}_ankle`) {
        color = palette.knee;
      } else if (keypoint.name === `${side}_elbow` || keypoint.name === `${side}_wrist`) {
        color = palette.elbow;
      }
    }

    context.fillStyle = color;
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

  if (!state.postureAssessment) {
    resultsArea.classList.add("placeholder");
    resultsArea.textContent = "Posture result will appear here.";
    return;
  }

  const card = document.createElement("div");
  card.className = "result-card";

  const verdict = document.createElement("div");
  verdict.className = "result-verdict";
  verdict.dataset.verdict = state.postureAssessment.verdict.toLowerCase().replaceAll(" ", "-");
  verdict.textContent = state.postureAssessment.verdict;

  const score = document.createElement("div");
  score.className = "result-score";
  score.textContent = `${state.postureAssessment.score}/100`;

  const message = document.createElement("p");
  message.className = "result-message";
  message.textContent = state.postureAssessment.message;

  const suggestion = document.createElement("p");
  suggestion.className = "result-suggestion";
  suggestion.textContent = state.postureAssessment.suggestion;

  const angleList = document.createElement("div");
  angleList.className = "angle-list";

  const angleEntries = [
    ["Torso lean", state.postureAssessment.angles.torsoLean],
    ["Hip angle", state.postureAssessment.angles.hipAngle],
    ["Knee angle", state.postureAssessment.angles.kneeAngle],
    ["Elbow angle", state.postureAssessment.angles.elbowAngle],
    ["Neck angle", state.postureAssessment.angles.neckAngle],
  ];

  for (const [label, angle] of angleEntries) {
    const row = document.createElement("div");
    row.className = "angle-row";

    const labelEl = document.createElement("span");
    labelEl.className = "angle-label";
    labelEl.textContent = label;

    const valueEl = document.createElement("span");
    valueEl.className = "angle-value";
    valueEl.textContent = angle.value == null ? "Unavailable" : `${Math.round(angle.value)} deg`;

    const statusEl = document.createElement("span");
    statusEl.className = "angle-status";
    statusEl.textContent = angle.status;
    statusEl.dataset.status = angle.status.toLowerCase().replaceAll(" ", "-");

    row.append(labelEl, valueEl, statusEl);
    angleList.appendChild(row);
  }

  const confidence = document.createElement("p");
  confidence.className = "result-confidence";
  confidence.textContent = `Reliable angles: ${state.postureAssessment.reliablePrimaryCount}. Low-confidence angles: ${state.postureAssessment.lowConfidenceCount}.`;

  card.append(verdict, score, message, suggestion, angleList, confidence);

  resultsArea.classList.remove("placeholder");
  resultsArea.appendChild(card);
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
    state.postureAssessment = evaluateCyclistPosture(data.result.keypoints);
    hideLoadingModal();
    renderOverlay();
    renderResults();
    return;
  }

  if (data.type === "pose-error") {
    state.poseInferenceRunning = false;
    state.poseInferenceError = data.message ?? "Pose inference failed.";
    state.poseResult = null;
    state.postureAssessment = null;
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
    state.postureAssessment = null;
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
  state.postureAssessment = null;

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
