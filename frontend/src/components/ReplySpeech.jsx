import React, { useEffect, useRef, useState } from 'react';
import { useLocale } from './Locale';

export default function ReplySpeech({ text, disabled }) {
  const { t } = useLocale();
  const [voices, setVoices] = useState([]), [speaking, setSpeaking] = useState(false), [error, setError] = useState('');
  const current = useRef(null);
  const language = /[\u0600-\u06ff]/.test(text) ? 'ar' : 'en';
  const voice = voices.find(v => v.localService && v.lang.toLowerCase().startsWith(language));
  function stop() { if (current.current) { window.speechSynthesis?.cancel(); current.current = null; } setSpeaking(false); }
  useEffect(() => {
    const synth = window.speechSynthesis; if (!synth) return;
    const update = () => setVoices(synth.getVoices()); update(); synth.addEventListener('voiceschanged', update);
    return () => { synth.removeEventListener('voiceschanged', update); if (current.current) { current.current.onend = null; current.current.onerror = null; synth.cancel(); current.current = null; } };
  }, []);
  useEffect(() => { if (disabled) stop(); }, [disabled]);
  function play() {
    if (!voice) return;
    window.speechSynthesis.cancel(); setError('');
    const utterance = new SpeechSynthesisUtterance(text); utterance.voice = voice; utterance.lang = voice.lang; current.current = utterance;
    utterance.onend = () => { if (current.current === utterance) { current.current = null; setSpeaking(false); } };
    utterance.onerror = event => { if (current.current === utterance) { current.current = null; setSpeaking(false); if (!['interrupted', 'canceled'].includes(event.error)) setError('Playback unavailable. Read or copy the reply instead.'); } };
    setSpeaking(true); window.speechSynthesis.speak(utterance);
  }
  return <div className="reply-speech"><button type="button" className="btn-secondary" disabled={disabled || !voice} onClick={speaking ? stop : play}>{t(speaking ? 'Stop playback' : 'Play reply')}</button><small role="status">{t(error || (!voice ? 'No installed voice for this reply language. You can still read or copy it.' : speaking ? 'Speaking checked reply…' : 'Device voice · checked reply only'))}</small></div>;
}
