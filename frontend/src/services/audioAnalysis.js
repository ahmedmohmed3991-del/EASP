export function normalizeAudioAnalysis(raw) {
  const voice = raw.voiceDeepfake || {};
  const legacyVoice = raw.voiceAnalysis || {};
  const transcriptText = raw.transcription?.transcript ?? raw.transcript ?? '';

  return {
    policyAction: raw.action || raw.policyAction || 'ALLOW',
    policyReason: raw.policyTriggered || raw.policyReason || 'Automated policy evaluation complete.',
    riskScore: raw.risk?.score ?? raw.riskScore ?? 0.0,
    riskLevel: raw.risk?.level ?? raw.riskLevel ?? 'LOW',
    incidentId: raw.incidentId,
    auditLogId: raw.auditLogId,
    engineMode: raw.engineMode || raw.engine_mode || 'hybrid',
    // Engine 1: Single Best Local Model (Wav2Vec2-XLSR-Large) + Gemini 3.5 Flash Cloud Forensics
    voiceAnalysis: {
      spoofScore: voice.spoofScore ?? legacyVoice.spoofScore ?? 0.0,
      rawSpoofScore: voice.rawSpoofScore ?? null,
      isSynthetic: voice.isDeepfake ?? legacyVoice.isSynthetic ?? false,
      verdict: voice.verdict || ((voice.isDeepfake ?? legacyVoice.isSynthetic) ? 'AI_DEEPFAKE' : 'AUTHENTIC_HUMAN'),
      cannotVerify: voice.cannotVerify === true || voice.verdict === 'CANNOT_VERIFY',
      cannotVerifyReasons: voice.quality?.reasons || [],
      confidence: voice.confidence || 'MODERATE',
      decisionPolicy: voice.decisionPolicy || 'SINGLE_BEST_LOCAL_XLSR',
      inferenceMode: voice.inferenceEngine ?? legacyVoice.inferenceMode ?? 'Wav2Vec2-XLSR-Large',
      localModel: voice.localModel || null,
      geminiForensics: raw.geminiForensics || voice.geminiForensics || null,
      geminiExplanationAr: raw.geminiExplanationAr || voice.geminiExplanationAr || null,
      spectralFeatures: voice.spectralFeatures || legacyVoice.spectralFeatures || null,
    },
    // Engine 2: Acoustic Frequency, Formants & Speaker Identification
    acousticProfile: raw.speakerFrequencyProfile?.evaluation || null,
    callerMeasurements: raw.speakerFrequencyProfile?.caller_acoustic_measurements || null,
    speakerIdentification: raw.speakerFrequencyProfile?.speaker_identification || null,
    targetProfile: raw.speakerFrequencyProfile?.target_profile || null,
    // Engine 3: Speech Transcription (Gemini / Faster-Whisper Medium) & Vishing NLP
    transcript: transcriptText,
    transcription: {
      transcript: transcriptText,
      language: raw.transcription?.language || 'ar',
      durationSeconds: raw.transcription?.durationSeconds ?? raw.transcription?.duration_seconds ?? 0,
      engine: raw.transcription?.engine || null,
      savedTxtRelative: raw.transcription?.savedTxtRelative || 'transcripts/transcript.txt',
      accumulatedTranscript: raw.transcription?.accumulatedTranscript ?? raw.transcription?.accumulated_transcript ?? transcriptText,
    },
    dlp: {
      sensitivityScore: raw.dlp?.sensitivityScore ?? 0,
      entitiesDetected: raw.dlp?.entitiesDetected ?? [],
    },
    nlpAnalysis: {
      socialEngineeringScore: raw.socialEngineering?.score ?? raw.nlpAnalysis?.socialEngineeringScore ?? 0.0,
      threatCategories: raw.socialEngineering?.threatsDetected ?? raw.nlpAnalysis?.threatCategories ?? [],
    },
  };
}
