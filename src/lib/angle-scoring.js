const ANGLE_THRESHOLDS = {
  torsoLean: {
    ideal: [15, 35],
    acceptable: [10, 45],
  },
  hipAngle: {
    ideal: [95, 125],
    acceptable: [85, 135],
  },
  kneeAngle: {
    ideal: [130, 160],
    acceptable: [120, 170],
  },
  elbowAngle: {
    ideal: [135, 165],
    acceptable: [120, 170],
  },
};

const ANGLE_WEIGHTS = {
  torsoLean: 0.35,
  hipAngle: 0.3,
  kneeAngle: 0.2,
  elbowAngle: 0.15,
};

function getKeypointMap(keypoints) {
  return new Map(
    (keypoints ?? [])
      .filter((keypoint) => keypoint && typeof keypoint.name === "string")
      .map((keypoint) => [keypoint.name, keypoint]),
  );
}

function getKeypoint(keypointMap, name) {
  const keypoint = keypointMap.get(name);
  if (!keypoint) return null;

  const score = typeof keypoint.score === "number" ? keypoint.score : 0;
  return { ...keypoint, score };
}

function averageConfidence(keypoints) {
  if (!keypoints.length) return 0;
  return keypoints.reduce((sum, keypoint) => sum + (keypoint.score ?? 0), 0) / keypoints.length;
}

function chooseBestSide(keypointMap) {
  const sides = ["left", "right"];

  return sides
    .map((side) => {
      const keypoints = [
        getKeypoint(keypointMap, `${side}_shoulder`),
        getKeypoint(keypointMap, `${side}_hip`),
        getKeypoint(keypointMap, `${side}_knee`),
        getKeypoint(keypointMap, `${side}_ankle`),
        getKeypoint(keypointMap, `${side}_elbow`),
        getKeypoint(keypointMap, `${side}_wrist`),
      ].filter(Boolean);

      return {
        side,
        confidence: averageConfidence(keypoints),
      };
    })
    .sort((a, b) => b.confidence - a.confidence)[0]?.side ?? "left";
}

function angleBetweenPoints(a, b, c) {
  const abx = a.x - b.x;
  const aby = a.y - b.y;
  const cbx = c.x - b.x;
  const cby = c.y - b.y;

  const dot = abx * cbx + aby * cby;
  const magnitudeA = Math.hypot(abx, aby);
  const magnitudeC = Math.hypot(cbx, cby);

  if (!magnitudeA || !magnitudeC) return null;

  const cosine = Math.min(1, Math.max(-1, dot / (magnitudeA * magnitudeC)));
  return (Math.acos(cosine) * 180) / Math.PI;
}

function torsoLeanAngle(shoulder, hip) {
  if (!shoulder || !hip) return null;
  const dx = Math.abs(shoulder.x - hip.x);
  const dy = Math.abs(shoulder.y - hip.y);

  if (!dx && !dy) return null;

  return (Math.atan2(dx, dy) * 180) / Math.PI;
}

function measureAngle({
  value,
  confidence,
  thresholds,
}) {
  if (value == null || confidence < 0.35) {
    return {
      value: null,
      status: "Unavailable",
      confidence,
      score: 0,
      reliable: false,
    };
  }

  let status = "Warning";
  let score = 30;

  if (value >= thresholds.ideal[0] && value <= thresholds.ideal[1]) {
    status = "Ideal";
    score = 100;
  } else if (value >= thresholds.acceptable[0] && value <= thresholds.acceptable[1]) {
    status = "Acceptable";
    score = 70;
  }

  return {
    value,
    status,
    confidence,
    score,
    reliable: true,
  };
}

function neckSignalAngle(nose, shoulder, hip) {
  if (!nose || !shoulder || !hip) return null;
  return angleBetweenPoints(nose, shoulder, hip);
}

export function evaluateCyclistPosture(keypoints) {
  const keypointMap = getKeypointMap(keypoints);
  const side = chooseBestSide(keypointMap);

  const shoulder = getKeypoint(keypointMap, `${side}_shoulder`);
  const elbow = getKeypoint(keypointMap, `${side}_elbow`);
  const wrist = getKeypoint(keypointMap, `${side}_wrist`);
  const hip = getKeypoint(keypointMap, `${side}_hip`);
  const knee = getKeypoint(keypointMap, `${side}_knee`);
  const ankle = getKeypoint(keypointMap, `${side}_ankle`);
  const nose = getKeypoint(keypointMap, "nose");

  const torsoLeanValue = torsoLeanAngle(shoulder, hip);
  const hipAngleValue = shoulder && hip && knee ? angleBetweenPoints(shoulder, hip, knee) : null;
  const kneeAngleValue = hip && knee && ankle ? angleBetweenPoints(hip, knee, ankle) : null;
  const elbowAngleValue = shoulder && elbow && wrist ? angleBetweenPoints(shoulder, elbow, wrist) : null;
  const neckAngleValue = neckSignalAngle(nose, shoulder, hip);

  const torsoLean = measureAngle({
    value: torsoLeanValue,
    confidence: averageConfidence([shoulder, hip].filter(Boolean)),
    thresholds: ANGLE_THRESHOLDS.torsoLean,
  });

  const hipAngle = measureAngle({
    value: hipAngleValue,
    confidence: averageConfidence([shoulder, hip, knee].filter(Boolean)),
    thresholds: ANGLE_THRESHOLDS.hipAngle,
  });

  const kneeAngle = measureAngle({
    value: kneeAngleValue,
    confidence: averageConfidence([hip, knee, ankle].filter(Boolean)),
    thresholds: ANGLE_THRESHOLDS.kneeAngle,
  });

  const elbowAngle = measureAngle({
    value: elbowAngleValue,
    confidence: averageConfidence([shoulder, elbow, wrist].filter(Boolean)),
    thresholds: ANGLE_THRESHOLDS.elbowAngle,
  });

  const neckAngleConfidence = averageConfidence([nose, shoulder, hip].filter(Boolean));
  const neckAngle = {
    value: neckAngleValue,
    status: neckAngleValue == null || neckAngleConfidence < 0.35 ? "Unavailable" : "Soft signal",
    confidence: neckAngleConfidence,
    score: neckAngleValue == null ? 0 : 50,
    reliable: neckAngleValue != null && neckAngleConfidence >= 0.35,
  };

  const primaryAngles = {
    torsoLean,
    hipAngle,
    kneeAngle,
    elbowAngle,
  };

  const weightedScore = Object.entries(primaryAngles).reduce((total, [name, angle]) => {
    return total + angle.score * ANGLE_WEIGHTS[name];
  }, 0);

  const lowConfidenceCount = Object.values(primaryAngles).filter(
    (angle) => angle.reliable && angle.confidence < 0.6,
  ).length;

  const confidencePenalty = lowConfidenceCount === 1 ? 5 : lowConfidenceCount === 2 ? 10 : lowConfidenceCount >= 3 ? 15 : 0;
  const finalScore = Math.max(0, Math.min(100, Math.round(weightedScore - confidencePenalty)));
  const reliablePrimaryCount = Object.values(primaryAngles).filter((angle) => angle.reliable).length;

  let verdict = "Uncertain";
  if (finalScore >= 85 && reliablePrimaryCount >= 3) {
    verdict = "Good";
  } else if (finalScore >= 50 && reliablePrimaryCount >= 2) {
    verdict = "Needs adjustment";
  }

  return {
    side,
    angles: {
      torsoLean,
      hipAngle,
      kneeAngle,
      elbowAngle,
      neckAngle,
    },
    score: finalScore,
    weightedScore: Math.round(weightedScore),
    verdict,
    reliablePrimaryCount,
    lowConfidenceCount,
    message: getVerdictMessage(verdict),
    suggestion: getVerdictSuggestion(verdict),
  };
}

function getVerdictMessage(verdict) {
  if (verdict === "Good") {
    return "This riding position looks balanced for a casual rider.";
  }

  if (verdict === "Needs adjustment") {
    return "This position is usable, but one or more angles are outside the comfortable range for a casual rider.";
  }

  return "The app could not read enough reliable keypoints to make a confident call.";
}

function getVerdictSuggestion(verdict) {
  if (verdict === "Good") {
    return "You can keep riding as-is or make small comfort tweaks if needed.";
  }

  if (verdict === "Needs adjustment") {
    return "Check torso lean, elbow bend, and knee position first.";
  }

  return "Try a clearer side-view image with better visibility of the rider.";
}

