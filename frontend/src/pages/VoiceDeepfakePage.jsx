import React, { useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon';
import { useLocale } from '../components/Locale';
import PageGuide from '../components/PageGuide';
import { securityApi } from '../services/apiClient';
import { normalizeAudioAnalysis } from '../services/audioAnalysis';

const ACCEPTED_TYPES = '.wav,.mp3,.ogg,.mp4,.m4a,.flac,.webm';

function audioBufferToWavBlob(audioBuffer) {
  const numOfChan = 1;
  const sampleRate = audioBuffer.sampleRate;
  const bitDepth = 16;
  let channelData;

  if (audioBuffer.numberOfChannels === 1) {
    channelData = audioBuffer.getChannelData(0);
  } else {
    const left = audioBuffer.getChannelData(0);
    const right = audioBuffer.getChannelData(1);
    channelData = new Float32Array(left.length);
    for (let i = 0; i < left.length; i += 1) {
      channelData[i] = (left[i] + right[i]) / 2;
    }
  }

  const dataSize = channelData.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i += 1) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numOfChan, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, bitDepth, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < channelData.length; i += 1, offset += 2) {
    const s = Math.max(-1, Math.min(1, channelData[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
  }

  return new Blob([view], { type: 'audio/wav' });
}

function downloadTxt(text, filename = 'transcript.txt') {
  if (!text || !text.trim()) return;
  const blob = new Blob(['\uFEFF' + text.trim()], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function ProgressBar({ value = 0, danger = false, accentColor }) {
  const pct = Math.max(0, Math.min(100, Number(value) || 0));
  const fill = accentColor || (danger ? 'var(--danger-color)' : 'var(--success-color)');
  return (
    <div className="voice-progress-track">
      <div className="voice-progress-fill" style={{ width: `${pct}%`, background: fill }} />
    </div>
  );
}

const ENGINE_OPTIONS = [
  {
    id: 'hybrid',
    title: 'Hybrid (Recommended)',
    badge: 'Recommended',
    description: 'Combines the best trained local model (Wav2Vec2-XLSR-Large) with Gemini 3.5 Flash cloud forensics and best transcription.',
  },
  {
    id: 'gemini',
    title: 'Gemini 3.5 Flash (Cloud)',
    badge: 'Gemini API',
    description: 'Fast native multimodal forensics, Arabic/Egyptian dialect transcription, and acoustic profiling.',
  },
  {
    id: 'local',
    title: 'Wav2Vec2-XLSR-Large (Local)',
    badge: 'On-Premise',
    description: '100% offline local detection powered by Wav2Vec2-XLSR-Large and Faster-Whisper Medium.',
  },
];

export default function VoiceDeepfakePage() {
  const { t, locale } = useLocale();
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [speakerTarget, setSpeakerTarget] = useState('auto');
  const [speakerProfiles, setSpeakerProfiles] = useState([]);
  const [syncingVoices, setSyncingVoices] = useState(false);
  const [analysisEngine, setAnalysisEngine] = useState('hybrid');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  const [isRecording, setIsRecording] = useState(false);
  const [recordingDuration, setRecordingDuration] = useState(0);
  const [copiedKey, setCopiedKey] = useState('');
  const [showAccumulated, setShowAccumulated] = useState(false);

  const fileInputRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const previewUrlRef = useRef(null);

  useEffect(() => {
    let active = true;
    securityApi.getSpeakerProfiles()
      .then((res) => {
        if (active && Array.isArray(res?.data)) setSpeakerProfiles(res.data);
      })
      .catch(() => {});

    return () => {
      active = false;
      if (streamRef.current) streamRef.current.getTracks().forEach((tr) => tr.stop());
      if (timerRef.current) clearInterval(timerRef.current);
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

  const assignAudioFile = (file) => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    if (file) {
      const nextUrl = URL.createObjectURL(file);
      previewUrlRef.current = nextUrl;
      setPreviewUrl(nextUrl);
    } else {
      setPreviewUrl(null);
    }
    setSelectedFile(file);
    setResult(null);
    setError(null);
  };

  const handleSyncVoices = async () => {
    setSyncingVoices(true);
    try {
      const res = await securityApi.syncVoices();
      const profiles = res?.data?.profiles || (await securityApi.getSpeakerProfiles())?.data;
      if (Array.isArray(profiles)) setSpeakerProfiles(profiles);
    } catch (err) {
      setError(err.message || 'Voice sync failed');
    } finally {
      setSyncingVoices(false);
    }
  };

  const handleFileChange = (e) => {
    const file = e.target?.files?.[0];
    if (file) assignAudioFile(file);
  };

  const handleUploadKeyDown = (e) => {
    if (loading) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInputRef.current?.click();
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (loading) return;
    const dropped = e.dataTransfer?.files?.[0];
    if (dropped) assignAudioFile(dropped);
  };

  const startRecording = async () => {
    try {
      setError(null);
      setResult(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Microphone recording is not supported in this browser.');
        return;
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];

      const mimeCandidate = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']
        .find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m));
      const recorder = new MediaRecorder(stream, mimeCandidate ? { mimeType: mimeCandidate } : undefined);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data?.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        const mimeType = recorder.mimeType || 'audio/webm';
        const rawBlob = new Blob(chunksRef.current, { type: mimeType });
        try {
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          const ctx = new AudioCtx();
          const decoded = await ctx.decodeAudioData(await rawBlob.arrayBuffer());
          const wavBlob = audioBufferToWavBlob(decoded);
          await ctx.close?.();
          assignAudioFile(new File([wavBlob], `mic_recording_${Date.now()}.wav`, { type: 'audio/wav' }));
        } catch {
          assignAudioFile(new File([rawBlob], `mic_recording_${Date.now()}.webm`, { type: 'audio/webm' }));
        }
      };

      recorder.start(250);
      setIsRecording(true);
      setRecordingDuration(0);
      timerRef.current = setInterval(() => setRecordingDuration((prev) => prev + 1), 1000);
    } catch (err) {
      setError(
        err.name === 'NotAllowedError'
          ? 'Microphone permission denied. Allow microphone access in browser settings.'
          : err.message
      );
      setIsRecording(false);
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setIsRecording(false);
  };

  const formatTimer = (sec) => {
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  };

  const copyText = (key, value) => {
    if (!value) return;
    navigator.clipboard?.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1800);
  };

  const handleAnalyze = async (e) => {
    e.preventDefault();
    if (!selectedFile) {
      setError('Please select or record an audio sample to analyze.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append('audio', selectedFile);
      formData.append('engine', analysisEngine);
      if (speakerTarget !== 'auto') {
        formData.append('speakerProfileId', speakerTarget);
      }

      const res = await securityApi.analyzeCall(formData);
      setResult(normalizeAudioAnalysis(res?.data || {}));
    } catch (err) {
      setError(err.message || 'Voice analysis failed');
    } finally {
      setLoading(false);
    }
  };

  const enrolledProfiles = speakerProfiles.filter((p) => {
    const pid = p.profile_id || p.id;
    return pid && pid !== 'male' && pid !== 'female' && pid !== 'auto';
  });
  const voice = result?.voiceAnalysis;
  const acoustic = result?.acousticProfile;
  const meas = result?.callerMeasurements;
  const speakerId = result?.speakerIdentification;
  const speakerCandidates = speakerId?.all_candidates || speakerId?.top_candidates || [];
  const speakerMatchPct = speakerId?.match_percentage ?? speakerId?.confidence_percentage;
  const transcriptData = result?.transcription;
  const nlp = result?.nlpAnalysis;
  const localModel = voice?.localModel;
  const gemini = voice?.geminiForensics;
  const activeModeObj = ENGINE_OPTIONS.find((opt) => opt.id === analysisEngine);

  return (
    <div className="page-pane">
      <PageGuide page="voice-deepfake" />

      {/* Intake & Engine Configuration Workspace */}
      <div className="glass-card">
        <div className="card-title-row">
          <div>
            <h2 className="card-title">
              <span className="badge-platform">VOICE INTELLIGENCE</span>
              {t('Voice Deepfake, Biometric Frequency & Speech Analysis')}
            </h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: 13, marginTop: 6 }}>
              {t('Upload or record speech to inspect deepfake synthesis, team acoustic frequencies, and social engineering risk.')}
            </p>
          </div>
          <span className="pill-badge pill-info">
            {enrolledProfiles.length} {t('Team Biometric Profiles')}
          </span>
        </div>

        <form onSubmit={handleAnalyze} className="audio-form" aria-busy={loading}>
          {/* Left Column: Drag/Drop Upload + Integrated Mic Studio */}
          <div className="voice-intake-col">
            <div
              className={`upload-area ${isDragging ? 'is-dragging' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
            >
              <label
                htmlFor="audio-file-input"
                role="button"
                tabIndex={loading ? -1 : 0}
                aria-disabled={loading}
                onKeyDown={handleUploadKeyDown}
              >
                <span className="upload-icon">
                  <Icon name={selectedFile ? 'voice' : 'upload'} />
                </span>
                {selectedFile ? (
                  <div>
                    <strong style={{ display: 'block', color: 'var(--text-primary)' }}>
                      <bdi>{selectedFile.name}</bdi>
                    </strong>
                    <span style={{ fontSize: 12, color: 'var(--accent-cyan)' }}>
                      {(selectedFile.size / 1024).toFixed(1)} KB
                    </span>
                  </div>
                ) : (
                  <div>
                    <strong style={{ display: 'block', color: 'var(--text-primary)' }}>
                      {t('Drop audio file here or click to browse')}
                    </strong>
                    <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {t('Supports WAV, MP3, OGG, MP4, M4A, FLAC and WebM')}
                    </span>
                  </div>
                )}
              </label>
              <input
                ref={fileInputRef}
                id="audio-file-input"
                type="file"
                accept={ACCEPTED_TYPES}
                onChange={handleFileChange}
                disabled={loading}
                className="visually-hidden"
              />
            </div>

            <div className="voice-recorder-bar">
              <div className="voice-recorder-meta">
                {isRecording ? (
                  <>
                    <span className="voice-rec-dot" />
                    <strong style={{ color: 'var(--danger-color)' }}>
                      {t('Recording live…')} {formatTimer(recordingDuration)}
                    </strong>
                  </>
                ) : (
                  <>
                    <Icon name="microphone" />
                    <span>{t('Ready to capture voice sample')}</span>
                  </>
                )}
              </div>

              <div className="feature-actions">
                {!isRecording ? (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={startRecording}
                    disabled={loading}
                  >
                    <Icon name="microphone" />
                    {t('Record Microphone')}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ borderColor: 'var(--danger-color)', color: 'var(--danger-color)' }}
                    onClick={stopRecording}
                  >
                    {t('Stop Recording')}
                  </button>
                )}

                {selectedFile && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => assignAudioFile(null)}
                    disabled={loading}
                  >
                    {t('Clear audio')}
                  </button>
                )}
              </div>

              {previewUrl && (
                <audio controls src={previewUrl} className="voice-preview-audio" />
              )}
            </div>
          </div>

          {/* Right Column: Clean 3-Engine Switcher + Frequency Profile Selector */}
          <div className="audio-mode">
            <div>
              <span className="eyebrow" style={{ marginBottom: 8 }}>{t('Detection Engine Mode')}</span>
              <div className="voice-engine-list" role="radiogroup" aria-label={t('Detection Engine Mode')}>
                {ENGINE_OPTIONS.map((opt) => {
                  const checked = analysisEngine === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      disabled={loading}
                      className="voice-engine-option"
                      onClick={() => setAnalysisEngine(opt.id)}
                    >
                      <span className="voice-engine-head">
                        <span>{t(opt.title)}</span>
                        <span className={`pill-badge ${checked ? 'pill-info' : 'pill-accent'}`}>
                          {t(opt.badge)}
                        </span>
                      </span>
                      <span className="voice-engine-sub">{t(opt.description)}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label htmlFor="speaker-baseline-select" style={{ fontSize: 12, fontWeight: 600 }}>
                {t('Speaker Frequency Baseline')}
              </label>
              <div className="voice-profile-row">
                <select
                  id="speaker-baseline-select"
                  value={speakerTarget}
                  onChange={(e) => setSpeakerTarget(e.target.value)}
                  disabled={loading}
                >
                  <option value="auto">{t('Auto-Detect Speaker & Frequencies')}</option>
                  <option value="male">{t('General Male Baseline (85–180 Hz)')}</option>
                  <option value="female">{t('General Female Baseline (165–265 Hz)')}</option>
                  {enrolledProfiles.length > 0 && (
                    <optgroup label={t('Team Biometric Profiles')}>
                      {enrolledProfiles.map((prof) => {
                        const pid = prof.profile_id || prof.id;
                        const hz = prof.expected_pitch_mean_hz ?? prof.pitch_mean_hz ?? prof.expected_pitch_range_hz?.[0] ?? 0;
                        return (
                          <option key={pid} value={pid}>
                            {prof.name} ({Math.round(hz)} Hz)
                          </option>
                        );
                      })}
                    </optgroup>
                  )}
                </select>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleSyncVoices}
                  disabled={syncingVoices || loading}
                  title={t('Sync Voices')}
                >
                  {syncingVoices ? t('Syncing…') : t('Sync Voices')}
                </button>
              </div>
            </div>
          </div>

          <div className="audio-actions">
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              {activeModeObj ? t(activeModeObj.title) : analysisEngine}
            </span>
            <button type="submit" className="btn-primary" disabled={loading || !selectedFile}>
              <Icon name="shield" />
              {loading ? t('Analyzing recording…') : t('Analyze recording')}
            </button>
          </div>
        </form>

        {loading && (
          <div className="analysis-processing" role="status">
            <span className="spinner" />
            <span>{t('Analyzing recording…')}</span>
          </div>
        )}

        {error && (
          <div className="alert-error" role="alert">
            {error}
          </div>
        )}
      </div>

      {/* Results Workspace */}
      {result && (
        <div className="analysis-results feature-stack">
          {/* Fallback Banner if offline */}
          {result.engineMode === 'local_fallback' && (
            <div className="decision-next-step">
              {t('Gemini Cloud fell back to Local mode because cloud API was unreachable.')}
            </div>
          )}

          {/* Card 0: Unified Verdict Banner */}
          <div
            className="glass-card"
            style={{
              marginBottom: 0,
              borderInlineStart: `4px solid ${
                result.policyAction === 'BLOCK'
                  ? 'var(--danger-color)'
                  : result.policyAction === 'ESCALATE'
                  ? 'var(--warning-color)'
                  : 'var(--success-color)'
              }`,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 16 }}>
              <div>
                <span className="eyebrow" style={{ marginBottom: 6 }}>
                  {t('Unified Security Verdict')}
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <span className={`pill-badge pill-${(result.policyAction || 'allow').toLowerCase()}`} style={{ fontSize: 13, padding: '6px 12px' }}>
                    {result.policyAction}
                  </span>
                  <span style={{ fontSize: 14, fontWeight: 600 }}>
                    {t('Threat Level')}:{' '}
                    <span className={`pill-badge pill-${(result.riskLevel || 'low').toLowerCase()}`}>
                      {result.riskLevel}
                    </span>
                  </span>
                  <span className="badge-platform">{voice?.inferenceMode}</span>
                </div>
              </div>

              <div style={{ textAlign: locale === 'ar' ? 'left' : 'right' }}>
                <span style={{ fontSize: 12, color: 'var(--text-muted)', display: 'block' }}>
                  {t('Fused Risk Score')}
                </span>
                <strong className="metric-value" style={{ fontSize: 30, marginTop: 2, color: 'var(--accent-primary)' }}>
                  {(Number(result.riskScore || 0) * 100).toFixed(1)}%
                </strong>
              </div>
            </div>

            <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border-color)', fontSize: 13, color: 'var(--text-secondary)', display: 'flex', flexWrap: 'wrap', gap: 16, justifyContent: 'space-between' }}>
              <span>
                <strong>{t('Policy Reason')}:</strong> {result.policyReason}
              </span>
              {result.incidentId && (
                <span>
                  <strong>{t('Incident ID')}:</strong>{' '}
                  <code style={{ color: 'var(--accent-primary)' }}>{result.incidentId}</code>
                </span>
              )}
            </div>
          </div>

          <div className="analysis-grid">
            {/* Card 1: Deepfake Forensics (Single Best Local XLSR + Gemini 3.5 Flash) */}
            <div className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="card-title-row" style={{ marginBottom: 0 }}>
                <h3 className="card-title" style={{ fontSize: 16 }}>
                  <Icon name="shield" />
                  {t('Voice Deepfake Forensics')}
                </h3>
                <span className={`pill-badge ${voice?.isSynthetic ? 'pill-critical' : 'pill-allow'}`}>
                  {voice?.confidence || 'MODERATE'}
                </span>
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: 13 }}>
                  <span style={{ color: 'var(--text-secondary)' }}>{t('Overall Spoof Probability')}</span>
                  <strong style={{ color: voice?.isSynthetic ? 'var(--danger-color)' : 'var(--success-color)' }}>
                    {(Number(voice?.spoofScore || 0) * 100).toFixed(1)}%
                  </strong>
                </div>
                <ProgressBar value={(voice?.spoofScore || 0) * 100} danger={Boolean(voice?.isSynthetic)} />
              </div>

              <div className="voice-kv-cell">
                <span>{t('Verdict')}</span>
                <strong style={{ color: voice?.cannotVerify ? 'var(--warning-color)' : voice?.isSynthetic ? 'var(--danger-color)' : 'var(--success-color)' }}>
                  {voice?.cannotVerify
                    ? t('Cannot verify this recording')
                    : voice?.isSynthetic ? t('AI Deepfake Detected') : t('Authentic Human Voice')}
                </strong>
              </div>
              {voice?.cannotVerify && (
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'grid', gap: 4 }}>
                  {(voice.cannotVerifyReasons || []).map(reason => <span key={reason}>{reason}</span>)}
                  <span style={{ color: 'var(--warning-color)' }}>{t('The score above is not trustworthy for this clip and unlocks nothing.')}</span>
                </div>
              )}

              {/* Clean Active Engine Breakdown (1 Local Model + 1 Gemini Cloud Model) */}
              <div style={{ display: 'grid', gap: 8 }}>
                {localModel && (
                  <div className="voice-model-row">
                    <div>
                      <div style={{ fontSize: 12, fontWeight: 600 }}>{t('Local Model')}: Wav2Vec2-XLSR-Large</div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        Calibrated {((localModel.spoof_score || 0) * 100).toFixed(1)}%
                        {localModel.raw_score != null ? ` (raw ${(localModel.raw_score * 100).toFixed(1)}%)` : ''}
                      </div>
                    </div>
                    <span className={`pill-badge ${localModel.is_deepfake ? 'pill-critical' : 'pill-allow'}`}>
                      {t('Active')}
                    </span>
                  </div>
                )}

                {gemini && (
                  <div className="voice-model-row">
                    <div>
                      <div style={{ fontSize: 12, fontWeight: 600 }}>
                        {t('Cloud Model')}: {gemini.model_used || 'Gemini 3.5 Flash'}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        Spoof {((Number(gemini.spoof_score || 0)) * 100).toFixed(1)}%
                      </div>
                    </div>
                    <span className={`pill-badge ${gemini.is_deepfake ? 'pill-critical' : 'pill-allow'}`}>
                      {t('Active')}
                    </span>
                  </div>
                )}
              </div>

              {(voice?.geminiExplanationAr || gemini?.explanation_ar) && (
                <div className="output-box" style={{ padding: 12, fontSize: 12, color: 'var(--text-secondary)' }}>
                  <strong style={{ display: 'block', marginBottom: 4, color: 'var(--accent-cyan)' }}>
                    {t('Forensic Observations')}
                  </strong>
                  <div dir="auto">{voice?.geminiExplanationAr || gemini?.explanation_ar}</div>
                  {Array.isArray(gemini?.indicators) && gemini.indicators.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                      {gemini.indicators.map((ind, idx) => (
                        <span key={idx} className="pill-badge pill-accent">{ind}</span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Card 2: Speaker Biometrics & Acoustic Frequencies */}
            <div className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="card-title-row" style={{ marginBottom: 0 }}>
                <h3 className="card-title" style={{ fontSize: 16 }}>
                  <Icon name="voice" />
                  {t('Speaker Biometrics & Acoustic Frequencies')}
                </h3>
                <span className="pill-badge pill-accent">YIN F0 &amp; LPC</span>
              </div>

              {speakerId && (
                <div className="voice-kv-cell" style={{ borderColor: speakerId.identified ? 'var(--accent-cyan)' : 'var(--border-color)' }}>
                  <span>{t('Identified Speaker')}</span>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 4 }}>
                    <strong style={{ fontSize: 15, marginTop: 0, color: speakerId.identified ? 'var(--accent-cyan)' : 'var(--text-secondary)' }}>
                      {speakerId.identified ? speakerId.speaker_name : t('Unknown / Unenrolled Speaker')}
                    </strong>
                    {speakerId.identified && speakerMatchPct != null && (
                      <span className="pill-badge pill-allow">
                        {speakerMatchPct}% {t('Voice Match')}
                      </span>
                    )}
                  </div>
                  {(speakerId.top_match?.title || speakerId.speaker_title) && (
                    <span style={{ marginTop: 2 }}>{speakerId.top_match?.title || speakerId.speaker_title}</span>
                  )}
                  {speakerCandidates.length > 0 && (
                    <div style={{ display: 'grid', gap: 6, marginTop: 10 }}>
                      {speakerCandidates.slice(0, 3).map((cand, idx) => {
                        const pct = cand.match_percentage ?? cand.similarity_pct ?? 0;
                        return (
                          <div key={cand.profile_id || idx} style={{ fontSize: 11 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3, color: 'var(--text-secondary)' }}>
                              <span>{cand.name}</span>
                              <span>{pct}%</span>
                            </div>
                            <ProgressBar
                              value={pct}
                              accentColor={idx === 0 && speakerId.identified ? 'var(--accent-cyan)' : 'var(--accent-primary)'}
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {acoustic ? (
                <>
                  {acoustic.target_mode && acoustic.target_mode !== 'auto' && (
                    <div
                      className="voice-kv-cell"
                      style={{
                        borderColor: acoustic.pitch_in_range === false ? 'var(--danger-color)' : 'var(--success-color)',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong style={{ marginTop: 0, fontSize: 12, color: acoustic.pitch_in_range === false ? 'var(--danger-color)' : 'var(--success-color)' }}>
                          {acoustic.pitch_in_range === false ? t('Frequency Mismatch Alert') : t('Frequency Profile Matched')}
                        </strong>
                        <span className={`pill-badge ${acoustic.pitch_in_range === false ? 'pill-critical' : 'pill-allow'}`}>
                          {acoustic.speaker_match_percentage ?? acoustic.frequency_match_percentage ?? 0}%
                        </span>
                      </div>
                      {result.targetProfile?.name && (
                        <span style={{ marginTop: 4 }}>
                          {result.targetProfile.name} [{result.targetProfile.expected_pitch_range_hz?.[0]}–{result.targetProfile.expected_pitch_range_hz?.[1]} Hz]
                          {acoustic.pitch_deviation_hz > 0 ? ` · Δ${acoustic.pitch_deviation_hz} Hz` : ''}
                        </span>
                      )}
                    </div>
                  )}

                  <div className="voice-kv-grid">
                    <div className="voice-kv-cell">
                      <span>{t('Mean Pitch (F0)')}</span>
                      <strong>{meas?.pitch_mean_hz != null ? `${Number(meas.pitch_mean_hz).toFixed(1)} Hz` : '—'}</strong>
                    </div>
                    <div className="voice-kv-cell">
                      <span>{t('Pitch Variance (σ)')}</span>
                      <strong>{meas?.pitch_std_hz != null ? `${Number(meas.pitch_std_hz).toFixed(1)} Hz` : '—'}</strong>
                    </div>
                    <div className="voice-kv-cell">
                      <span>F1 / F2 / F3 (Hz)</span>
                      <strong>
                        {meas?.formants
                          ? `${Math.round(meas.formants.f1_hz || 0)} / ${Math.round(meas.formants.f2_hz || 0)} / ${Math.round(meas.formants.f3_hz || 0)}`
                          : '—'}
                      </strong>
                    </div>
                    <div className="voice-kv-cell">
                      <span>{t('Detected Gender')}</span>
                      <strong>
                        {t(acoustic.gender || 'Unknown')}
                        {acoustic.gender_confidence ? ` (${acoustic.gender_confidence}%)` : ''}
                      </strong>
                    </div>
                  </div>

                  <div className="voice-kv-grid">
                    <div className="voice-kv-cell">
                      <span>{t('Formant Dispersion')}</span>
                      <strong>{meas?.formants?.dispersion_hz != null ? `${Number(meas.formants.dispersion_hz).toFixed(1)} Hz` : '—'}</strong>
                    </div>
                    <div className="voice-kv-cell">
                      <span>{t('Acoustic Profile Risk')}</span>
                      <strong style={{ color: (acoustic.ai_risk_score || 0) >= 0.45 ? 'var(--danger-color)' : 'var(--success-color)' }}>
                        {((acoustic.ai_risk_score || 0) * 100).toFixed(1)}%
                      </strong>
                    </div>
                  </div>

                  {acoustic.explanation && (
                    <p style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                      {acoustic.explanation}
                    </p>
                  )}
                </>
              ) : (
                <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>
                  Acoustic frequency analysis data pending.
                </div>
              )}
            </div>

            {/* Card 3: Speech Transcript, DLP & Social Engineering */}
            <div className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 14, gridColumn: '1 / -1' }}>
              <div className="card-title-row" style={{ marginBottom: 0 }}>
                <h3 className="card-title" style={{ fontSize: 16 }}>
                  <Icon name="prompt" />
                  {t('Speech Transcript & Social Engineering')}
                </h3>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {transcriptData?.engine && (
                    <span className="badge-platform">{transcriptData.engine}</span>
                  )}
                  <span className="pill-badge pill-info">
                    {(transcriptData?.language || 'auto').toUpperCase()} · {Number(transcriptData?.durationSeconds || 0).toFixed(1)}s
                  </span>
                </div>
              </div>

              <div className="voice-transcript-box" dir="auto">
                {result.transcript || <span style={{ color: 'var(--text-muted)' }}>No recognizable speech detected in audio stream.</span>}
              </div>

              <div className="feature-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={!result.transcript}
                  onClick={() => copyText('transcript', result.transcript)}
                >
                  {copiedKey === 'transcript' ? t('Copied') : t('Copy')}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={!result.transcript}
                  onClick={() => downloadTxt(result.transcript, 'transcript.txt')}
                >
                  {t('Download .txt')}
                </button>
                {transcriptData?.accumulatedTranscript && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setShowAccumulated((prev) => !prev)}
                  >
                    {showAccumulated ? t('Hide Unified Ledger') : t('View Unified Ledger (transcript.txt)')}
                  </button>
                )}
              </div>

              {showAccumulated && transcriptData?.accumulatedTranscript && (
                <div className="output-box" style={{ padding: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <code style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      {transcriptData.savedTxtRelative || 'transcripts/transcript.txt'}
                    </code>
                    <button
                      type="button"
                      className="scenario-pill"
                      onClick={() => copyText('ledger', transcriptData.accumulatedTranscript)}
                    >
                      {copiedKey === 'ledger' ? t('Copied') : t('Copy')}
                    </button>
                  </div>
                  <div className="voice-transcript-box" dir="auto" style={{ maxHeight: 150, fontSize: 13 }}>
                    {transcriptData.accumulatedTranscript}
                  </div>
                </div>
              )}

              <div className="voice-kv-grid">
                <div className="voice-kv-cell">
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                    <span>{t('Social Engineering Risk')}</span>
                    <strong style={{ marginTop: 0, color: (nlp?.socialEngineeringScore || 0) >= 0.5 ? 'var(--danger-color)' : 'var(--success-color)' }}>
                      {((nlp?.socialEngineeringScore || 0) * 100).toFixed(1)}%
                    </strong>
                  </div>
                  <ProgressBar
                    value={(nlp?.socialEngineeringScore || 0) * 100}
                    danger={(nlp?.socialEngineeringScore || 0) >= 0.5}
                  />
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                    {nlp?.threatCategories?.length > 0 ? (
                      nlp.threatCategories.map((cat, idx) => (
                        <span key={idx} className="pill-badge pill-critical">{cat}</span>
                      ))
                    ) : (
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {t('No manipulation tactics detected')}
                      </span>
                    )}
                  </div>
                </div>

                <div className="voice-kv-cell">
                  <span>{t('Sensitive Data in Speech')}</span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                    {result.dlp?.entitiesDetected?.length > 0 ? (
                      result.dlp.entitiesDetected.map((ent, idx) => (
                        <span key={idx} className="pill-badge pill-medium">{ent.type || ent}</span>
                      ))
                    ) : (
                      <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>0 entities</span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
