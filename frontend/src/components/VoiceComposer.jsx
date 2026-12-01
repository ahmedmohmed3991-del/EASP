import React, { useEffect, useRef, useState } from 'react';
import { gatewayApi } from '../services/apiClient';
import { recordingToWav } from '../services/voiceRecording';
import { useLocale } from './Locale';

export default function VoiceComposer({ disabled, onTranscript, onActivity }) {
  const { t } = useLocale();
  const [phase, setPhase] = useState('idle'), [seconds, setSeconds] = useState(0), [error, setError] = useState('');
  const session = useRef(null);
  const supported = !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder && window.AudioContext && window.OfflineAudioContext);
  function release(s) { clearInterval(s.timer); s.stream?.getTracks().forEach(track => track.stop()); }
  function cancel() {
    const s = session.current; session.current = null;
    if (s) { s.controller.abort(); if (s.recorder?.state === 'recording') s.recorder.stop(); release(s); s.chunks = []; }
    setPhase('idle'); onActivity(false);
  }
  useEffect(() => () => {
    const s = session.current; session.current = null;
    if (s) { s.controller.abort(); if (s.recorder?.state === 'recording') s.recorder.stop(); release(s); s.chunks = []; }
  }, []);
  async function start() {
    if (session.current || disabled) return;
    window.speechSynthesis?.cancel();
    const s = { chunks: [], controller: new AbortController() }; session.current = s;
    setError(''); setSeconds(0); setPhase('permission'); onActivity(true);
    try {
      s.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      if (session.current !== s) { release(s); return; }
      s.recorder = new MediaRecorder(s.stream);
      s.recorder.ondataavailable = e => { if (session.current === s && e.data.size) s.chunks.push(e.data); };
      s.recorder.onerror = () => { if (session.current === s) { cancel(); setError('Invalid recording. Please record again.'); } };
      s.recorder.onstop = async () => {
        release(s);
        if (session.current !== s) return;
        setPhase('transcribing');
        try {
          const wav = await recordingToWav(new Blob(s.chunks, { type: s.recorder.mimeType })); s.chunks = [];
          if (session.current !== s) return;
          const result = await gatewayApi.transcribe(wav, s.controller.signal);
          if (session.current !== s) return;
          onTranscript(result.data.transcript); setPhase('review');
        } catch (err) { if (session.current === s) { setError(err.message); setPhase('idle'); } }
        finally { if (session.current === s) { session.current = null; onActivity(false); } }
      };
      s.recorder.start(); s.started = Date.now(); setPhase('recording');
      s.timer = setInterval(() => { const elapsed = Math.floor((Date.now() - s.started) / 1000); setSeconds(Math.min(60, elapsed)); if (elapsed >= 60 && s.recorder.state === 'recording') s.recorder.stop(); }, 250);
    } catch (err) {
      release(s);
      if (session.current === s) { session.current = null; onActivity(false); setPhase('idle'); setError(err.name === 'NotAllowedError' ? 'Microphone permission was denied. Allow microphone access in your browser or type your message.' : 'Microphone unavailable. Connect a microphone or type your message.'); }
    }
  }
  const active = ['permission', 'recording', 'transcribing'].includes(phase);
  return <section className="voice-composer" aria-label={t('Talk to Nuvora')}>
    <strong>{t('Talk to Nuvora')}</strong>
    <p className="gateway-footnote">{t('Record, review the transcript, then send securely. Audio is used only for transcription and is not saved.')}</p>
    {disabled && !active && <small>{t('Finish or clear your current message before recording another.')}</small>}
    <div className="feature-actions">
      {phase === 'recording' ? <button type="button" className="btn-primary" onClick={() => session.current?.recorder.stop()}>{t('Stop recording')}</button> : <button type="button" className="btn-secondary" disabled={disabled || active || !supported} onClick={start}>{t('Record message')}</button>}
      {active && <button type="button" className="btn-secondary" onClick={cancel}>{t('Cancel recording')}</button>}
      <span role="status">{phase === 'recording' ? `${t('Recording')} · ${seconds}s / 60s` : phase === 'permission' ? t('Waiting for microphone permission…') : phase === 'transcribing' ? t('Transcribing locally…') : phase === 'review' ? t('Transcript ready. Review and edit your message before sending.') : t('Up to 60 seconds · Arabic and English')}</span>
    </div>
    {!supported && <p role="status">{t('Voice recording needs a supported browser on localhost or HTTPS. You can still type your message.')}</p>}
    {error && <p className="gateway-error" role="alert">{t(error)}</p>}
  </section>;
}
