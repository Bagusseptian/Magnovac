import { useCallback, useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { TextToSpeech } from "@capacitor-community/text-to-speech";
import { joinChunks, pickIndonesianVoice, splitSentences, toSpokenIndonesian } from "../utils/speechText";

const SPEECH_START = "magnovac:speech-start";
// Di APK Android, WebView tidak punya speechSynthesis yang andal: pakai mesin suara (TTS) bawaan HP.
const NATIVE = Capacitor.isNativePlatform();
// Cek sekali: plugin terpasang di APK dan HP punya suara bahasa Indonesia. Gagal → pakai suara browser.
let nativeReady: Promise<boolean> | null = null;
// Siapa yang sedang memakai suara native (satu untuk seluruh halaman), agar pengulangan peringatan tidak memotongnya.
let nativeOwner: symbol | null = null;
const nativeOk = () =>
  (nativeReady ??= TextToSpeech.isLanguageSupported({ lang: "id-ID" }).then(
    (r) => r.supported,
    () => false
  ));

export function useSpeech() {
  const webSupported = typeof window !== "undefined" && "speechSynthesis" in window;
  const supported = NATIVE || webSupported;
  const [speaking, setSpeaking] = useState(false);
  const [paused, setPaused] = useState(false);
  const [rate, setRate] = useState<number>(0.9);
  const voiceRef = useRef<SpeechSynthesisVoice | undefined>(undefined);
  const runRef = useRef(0);
  const viaWebRef = useRef(!NATIVE);
  const startTimer = useRef<number | undefined>(undefined);
  const idRef = useRef(Symbol("speech"));

  const setBusy = (v: boolean) => {
    if (v) nativeOwner = idRef.current;
    else if (nativeOwner === idRef.current) nativeOwner = null;
    setSpeaking(v);
    if (!v) setPaused(false);
  };

  // Daftar suara dimuat asinkron di Chrome/Edge; pilih ulang saat berubah.
  useEffect(() => {
    if (NATIVE || !webSupported) return;
    const choose = () => {
      voiceRef.current = pickIndonesianVoice(window.speechSynthesis.getVoices());
    };
    choose();
    window.speechSynthesis.addEventListener("voiceschanged", choose);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", choose);
  }, [webSupported]);

  // Satu suara untuk seluruh halaman: bila tombol lain mulai bicara, tombol ini berhenti.
  useEffect(() => {
    const onOther = (e: Event) => {
      if ((e as CustomEvent).detail === idRef.current) return;
      runRef.current += 1;
      window.clearTimeout(startTimer.current);
      setBusy(false);
    };
    window.addEventListener(SPEECH_START, onOther);
    return () => window.removeEventListener(SPEECH_START, onOther);
  }, []);

  const cancelAll = () => {
    window.clearTimeout(startTimer.current);
    if (NATIVE) void TextToSpeech.stop().catch(() => undefined);
    if (webSupported) window.speechSynthesis.cancel();
  };

  const stop = useCallback(() => {
    if (!supported) return;
    runRef.current += 1;
    cancelAll();
    setBusy(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supported]);

  const speak = useCallback(
    (text: string) => {
      if (!supported || !text.trim()) return;
      cancelAll();
      window.dispatchEvent(new CustomEvent(SPEECH_START, { detail: idRef.current }));
      const run = ++runRef.current;
      const spoken = toSpokenIndonesian(text);
      const finish = () => {
        if (runRef.current === run) setBusy(false);
      };
      setBusy(true);
      const viaWeb = () => {
        viaWebRef.current = true;
        if (!webSupported) return finish();
        // Kalimat digabung per ±240 huruf: jeda lebih sedikit, tetap di bawah batas potong Chrome.
        const chunks = joinChunks(splitSentences(spoken));
        // Chrome Android sering membuang ucapan yang dimulai tepat setelah cancel(); beri jeda singkat.
        startTimer.current = window.setTimeout(() => {
          if (runRef.current !== run) return;
          if (!voiceRef.current) voiceRef.current = pickIndonesianVoice(window.speechSynthesis.getVoices());
          chunks.forEach((chunk, idx) => {
            const u = new SpeechSynthesisUtterance(chunk);
            u.lang = "id-ID";
            if (voiceRef.current) u.voice = voiceRef.current;
            u.rate = rate;
            u.pitch = 1;
            if (idx === chunks.length - 1) u.onend = finish;
            u.onerror = finish;
            window.speechSynthesis.speak(u);
          });
        }, 150);
      };
      if (!NATIVE) return viaWeb();
      // Android memutar seluruh teks sebagai satu ucapan: lancar tanpa jeda antar-kalimat.
      void nativeOk().then((ok) => {
        if (runRef.current !== run) return;
        if (!ok) return viaWeb();
        viaWebRef.current = false;
        TextToSpeech.speak({ text: spoken, lang: "id-ID", rate, pitch: 1, volume: 1 }).then(finish, () => {
          if (runRef.current === run) viaWeb();
        });
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rate, supported]
  );

  const togglePause = useCallback(() => {
    if (!supported || !speaking) return;
    // Mesin suara Android tidak bisa dijeda: tombol jeda menghentikan suara.
    if (!viaWebRef.current) return stop();
    if (paused) {
      window.speechSynthesis.resume();
      setPaused(false);
    } else {
      window.speechSynthesis.pause();
      setPaused(true);
    }
  }, [paused, speaking, supported, stop]);

  /** Masih berbicara? Aman dipakai di timer. Chrome Android kadang tidak memicu onend,
   *  jadi untuk suara browser tanya langsung ke speechSynthesis. */
  const isBusy = useCallback(
    () =>
      viaWebRef.current && webSupported
        ? window.speechSynthesis.speaking || window.speechSynthesis.pending
        : nativeOwner !== null,
    [webSupported]
  );

  useEffect(() => {
    return () => {
      window.clearTimeout(startTimer.current);
      if (NATIVE) void TextToSpeech.stop().catch(() => undefined);
      if (webSupported) window.speechSynthesis.cancel();
    };
  }, [webSupported]);

  return { supported, speaking, paused, rate, setRate, speak, togglePause, stop, isBusy };
}
