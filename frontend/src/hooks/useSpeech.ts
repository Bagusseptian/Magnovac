import { useCallback, useEffect, useRef, useState } from "react";
import { pickIndonesianVoice, splitSentences, toSpokenIndonesian } from "../utils/speechText";

export function useSpeech() {
  const supported = typeof window !== "undefined" && "speechSynthesis" in window;
  const [speaking, setSpeaking] = useState(false);
  const [paused, setPaused] = useState(false);
  const [rate, setRate] = useState<number>(0.95);
  const voiceRef = useRef<SpeechSynthesisVoice | undefined>(undefined);
  const runRef = useRef(0);

  // Daftar suara dimuat asinkron di Chrome/Edge; pilih ulang saat berubah.
  useEffect(() => {
    if (!supported) return;
    const choose = () => {
      voiceRef.current = pickIndonesianVoice(window.speechSynthesis.getVoices());
    };
    choose();
    window.speechSynthesis.addEventListener("voiceschanged", choose);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", choose);
  }, [supported]);

  const stop = useCallback(() => {
    if (!supported) return;
    runRef.current += 1;
    window.speechSynthesis.cancel();
    setSpeaking(false);
    setPaused(false);
  }, [supported]);

  const speak = useCallback(
    (text: string) => {
      if (!supported || !text.trim()) return;
      window.speechSynthesis.cancel();
      const run = ++runRef.current;
      const sentences = splitSentences(toSpokenIndonesian(text));
      const finish = () => {
        if (runRef.current !== run) return;
        setSpeaking(false);
        setPaused(false);
      };
      sentences.forEach((sentence, idx) => {
        const u = new SpeechSynthesisUtterance(sentence);
        u.lang = "id-ID";
        if (voiceRef.current) u.voice = voiceRef.current;
        u.rate = rate;
        u.pitch = 1;
        if (idx === sentences.length - 1) u.onend = finish;
        u.onerror = finish;
        window.speechSynthesis.speak(u);
      });
      setSpeaking(true);
      setPaused(false);
    },
    [rate, supported]
  );

  const togglePause = useCallback(() => {
    if (!supported || !speaking) return;
    if (paused) {
      window.speechSynthesis.resume();
      setPaused(false);
    } else {
      window.speechSynthesis.pause();
      setPaused(true);
    }
  }, [paused, speaking, supported]);

  useEffect(() => {
    return () => {
      if (supported) window.speechSynthesis.cancel();
    };
  }, [supported]);

  return { supported, speaking, paused, rate, setRate, speak, togglePause, stop };
}
