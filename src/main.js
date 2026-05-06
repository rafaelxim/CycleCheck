import { evaluateCyclistPosture } from "./lib/angle-scoring.js";

document.title = "Postura da Bike";

const uploadInput = document.querySelector("#cyclist-upload");
const uploadDropzone = document.querySelector("#upload-dropzone");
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

setModelStatus("Carregando modelo.", "neutral");
showLoadingModal("Carregando modelo.");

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
  ideal: "#20fc71",
  acceptable: "#eeff00",
  warning: "#fc0303",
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

function setDropzoneActive(isActive) {
  if (!uploadDropzone) return;

  uploadDropzone.classList.toggle("is-dragover", isActive);
}

function clearOverlay() {
  if (!poseOverlay) return;

  const context = poseOverlay.getContext("2d");
  if (!context) return;

  context.clearRect(0, 0, poseOverlay.width, poseOverlay.height);
}

function statusToColor(status) {
  const normalized = String(status ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replaceAll(" ", "");

  if (normalized === "bom" || normalized === "ideal") return STATUS_COLORS.ideal;
  if (normalized === "medio" || normalized === "aceitavel" || normalized === "acceptable" || normalized === "sinalsuave") return STATUS_COLORS.acceptable;
  if (normalized === "ruim" || normalized === "warning") return STATUS_COLORS.warning;
  if (normalized === "indisponivel") return STATUS_COLORS.warning;

  return STATUS_COLORS.warning;
}

function getPostureOverlayPalette() {
  if (!state.postureAssessment) {
    return {
      torso: STATUS_COLORS.warning,
      hip: STATUS_COLORS.warning,
      knee: STATUS_COLORS.warning,
      elbow: STATUS_COLORS.warning,
      neck: STATUS_COLORS.warning,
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

function verdictToBadgeClass(verdict) {
  const normalized = String(verdict ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replaceAll(" ", "");

  if (normalized === "bom") return "bom";
  if (normalized === "medio" || normalized === "needsadjustment") return "medio";
  return "ruim";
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

function getAngleLabelText(value) {
  return value == null ? "—" : `${Math.round(value)}°`;
}

function drawAngleTag(context, x, y, value, color) {
  const text = getAngleLabelText(value);
  const paddingX = 10;
  const paddingY = 7;
  const radius = 10;
  const fontSize = 12;

  context.save();
  context.font = `700 ${fontSize}px Arial, sans-serif`;
  const metrics = context.measureText(text);
  const textWidth = metrics.width;
  const boxWidth = textWidth + paddingX * 2;
  const boxHeight = fontSize + paddingY * 2 + 2;

  context.fillStyle = "rgba(17, 15, 13, 0.72)";
  context.strokeStyle = color;
  context.lineWidth = 2;

  const left = Math.round(x);
  const top = Math.round(y);

  context.beginPath();
  context.moveTo(left + radius, top);
  context.lineTo(left + boxWidth - radius, top);
  context.quadraticCurveTo(left + boxWidth, top, left + boxWidth, top + radius);
  context.lineTo(left + boxWidth, top + boxHeight - radius);
  context.quadraticCurveTo(left + boxWidth, top + boxHeight, left + boxWidth - radius, top + boxHeight);
  context.lineTo(left + radius, top + boxHeight);
  context.quadraticCurveTo(left, top + boxHeight, left, top + boxHeight - radius);
  context.lineTo(left, top + radius);
  context.quadraticCurveTo(left, top, left + radius, top);
  context.closePath();
  context.fill();
  context.stroke();

  context.fillStyle = "#ffffff";
  context.textBaseline = "middle";
  context.fillText(text, left + paddingX, top + boxHeight / 2);
  context.restore();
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
  const angles = state.postureAssessment?.angles ?? {};
  const direction = side === "left" ? 1 : -1;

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

    const color = keypoint.name === `${side}_shoulder` || keypoint.name === `${side}_hip`
      ? palette.torso
      : keypoint.name === `${side}_knee` || keypoint.name === `${side}_ankle`
        ? palette.knee
        : keypoint.name === `${side}_elbow` || keypoint.name === `${side}_wrist`
          ? palette.elbow
          : STATUS_COLORS.warning;

    context.fillStyle = color;
    context.beginPath();
    context.arc(keypoint.x * scaleX, keypoint.y * scaleY, 5, 0, Math.PI * 2);
    context.fill();
  }

  const labelPoints = [
    {
      value: angles.torsoLean?.value,
      anchor: sideKeypoints.shoulder && sideKeypoints.hip
        ? {
            x: ((sideKeypoints.shoulder.x + sideKeypoints.hip.x) / 2) * scaleX,
            y: ((sideKeypoints.shoulder.y + sideKeypoints.hip.y) / 2) * scaleY,
          }
        : null,
      offset: { x: 16 * direction, y: -34 },
      color: palette.torso,
    },
    {
      value: angles.hipAngle?.value,
      anchor: sideKeypoints.hip,
      offset: { x: 18 * direction, y: -10 },
      color: palette.hip,
    },
    {
      value: angles.kneeAngle?.value,
      anchor: sideKeypoints.knee,
      offset: { x: 18 * direction, y: 6 },
      color: palette.knee,
    },
    {
      value: angles.elbowAngle?.value,
      anchor: sideKeypoints.elbow,
      offset: { x: 18 * direction, y: -30 },
      color: palette.elbow,
    },
    {
      value: angles.neckAngle?.value,
      anchor: sideKeypoints.shoulder,
      offset: { x: 18 * direction, y: -46 },
      color: palette.neck,
    },
  ];

  for (const item of labelPoints) {
    if (!item.anchor) continue;

    const labelX = item.anchor.x * scaleX + item.offset.x;
    const labelY = item.anchor.y * scaleY + item.offset.y;
    drawAngleTag(context, labelX, labelY, item.value, item.color);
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
    resultsArea.textContent = "Executando a inferência da pose...";
    return;
  }

  if (state.poseInferenceError) {
    resultsArea.classList.add("placeholder");
    resultsArea.textContent = state.poseInferenceError;
    return;
  }

  if (!state.poseResult) {
    resultsArea.classList.add("placeholder");
    resultsArea.textContent = "O resultado da postura vai aparecer aqui.";
    return;
  }

  if (!state.postureAssessment) {
    resultsArea.classList.add("placeholder");
    resultsArea.textContent = "O resultado da postura vai aparecer aqui.";
    return;
  }

  const card = document.createElement("div");
  card.className = "result-card";

  const verdict = document.createElement("div");
  verdict.className = "result-verdict";
  verdict.dataset.verdict = verdictToBadgeClass(state.postureAssessment.verdict);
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
    ["Inclinação do tronco", state.postureAssessment.angles.torsoLean],
    ["Ângulo do quadril", state.postureAssessment.angles.hipAngle],
    ["Ângulo do joelho", state.postureAssessment.angles.kneeAngle],
    ["Ângulo do cotovelo", state.postureAssessment.angles.elbowAngle],
    ["Ângulo do pescoço", state.postureAssessment.angles.neckAngle],
  ];

  for (const [label, angle] of angleEntries) {
    const row = document.createElement("div");
    row.className = "angle-row";

    const labelEl = document.createElement("span");
    labelEl.className = "angle-label";
    labelEl.textContent = label;

    const valueEl = document.createElement("span");
    valueEl.className = "angle-value";
    valueEl.textContent = angle.value == null ? "Indisponível" : `${Math.round(angle.value)} graus`;

    const statusEl = document.createElement("span");
    statusEl.className = "angle-status";
    statusEl.textContent = angle.status;
    statusEl.dataset.status = angle.status
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replaceAll(" ", "-");

    row.append(labelEl, valueEl, statusEl);
    angleList.appendChild(row);
  }

  const confidence = document.createElement("p");
  confidence.className = "result-confidence";
  confidence.textContent = `Ângulos confiáveis: ${state.postureAssessment.reliablePrimaryCount}. Ângulos com baixa confiança: ${state.postureAssessment.lowConfidenceCount}.`;

  card.append(verdict, score, message, suggestion, angleList, confidence);

  resultsArea.classList.remove("placeholder");
  resultsArea.appendChild(card);
}

function processSelectedFile(file, sourceInput = uploadInput) {
  clearImageSource();

  if (!file) {
    renderPreview();
    state.poseInferenceError = null;
    state.poseResult = null;
    state.postureAssessment = null;
    hideLoadingModal();
    setStatus("Nenhuma imagem selecionada.", "neutral");
    renderResults();
    return;
  }

  if (!file.type.startsWith("image/")) {
    if (sourceInput) {
      sourceInput.value = "";
    }
    setStatus("Escolha um arquivo de imagem válido.", "error");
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
  setStatus(`Selecionado: ${file.name}`, "success");

  if (state.poseWorkerReady) {
    requestPoseInference(file);
  } else {
    renderResults();
  }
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

  showLoadingModal("Analisando imagem...");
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
    setModelStatus("Modelo pronto.", "success");

    if (state.selectedFile) {
      requestPoseInference();
    }
    return;
  }

  if (data.type === "error") {
    state.poseWorkerReady = false;
    state.poseWorkerError = data.message ?? "Falha ao inicializar o worker de postura.";
    setModelStatus(`Erro no worker de postura: ${state.poseWorkerError}`, "error");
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
    state.poseInferenceError = data.message ?? "Falha na inferência da pose.";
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
  input.value = "";
  processSelectedFile(file, input);
}

function handleDropzoneDragEnter(event) {
  event.preventDefault();
  setDropzoneActive(true);
}

function handleDropzoneDragOver(event) {
  event.preventDefault();
  setDropzoneActive(true);
}

function handleDropzoneDragLeave() {
  setDropzoneActive(false);
}

function handleDropzoneDrop(event) {
  event.preventDefault();
  setDropzoneActive(false);

  const file = event.dataTransfer?.files?.[0];

  if (uploadInput) {
    uploadInput.value = "";
  }

  processSelectedFile(file, uploadInput);
}

function handleDropzoneKeyDown(event) {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    uploadInput?.click();
  }
}

poseWorker.addEventListener("message", handleWorkerMessage);
poseWorker.postMessage({ type: "init" });

if (uploadInput) {
  uploadInput.addEventListener("change", handleUploadChange);
}

if (uploadDropzone) {
  uploadDropzone.addEventListener("dragenter", handleDropzoneDragEnter);
  uploadDropzone.addEventListener("dragover", handleDropzoneDragOver);
  uploadDropzone.addEventListener("dragleave", handleDropzoneDragLeave);
  uploadDropzone.addEventListener("drop", handleDropzoneDrop);
  uploadDropzone.addEventListener("keydown", handleDropzoneKeyDown);
}

window.addEventListener("dragover", (event) => {
  event.preventDefault();
});

window.addEventListener("drop", (event) => {
  event.preventDefault();
});

renderResults();

window.addEventListener("resize", () => {
  renderOverlay();
});

window.bikePostureAppState = state;

console.info("Aplicativo Postura da Bike carregado.");
