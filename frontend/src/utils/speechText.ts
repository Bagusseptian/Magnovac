// Ubah teks layar menjadi kalimat yang enak diucapkan mesin suara bahasa Indonesia.

const ROMAN: Record<string, string> = { I: "satu", II: "dua", III: "tiga", IV: "empat" };

// Singkatan yang dieja per huruf (mesin suara sering membacanya sebagai satu kata).
const SPELLED = ["PVMBG", "BMKG", "BNPB", "BPBD", "KRB", "ESDM", "IoT", "SMS", "GPS", "P3K"];

const WORDS: Array<[RegExp, string]> = [
  [/\bmdpl\b/gi, "meter di atas permukaan laut"],
  [/\bkm\/j(am)?\b/gi, "kilometer per jam"],
  [/\bkm\b/g, "kilometer"],
  [/(\d)\s?mm\/jam\b/g, "$1 milimeter per jam"],
  [/(\d)\s?mm\b/g, "$1 milimeter"],
  [/(\d)\s?m\b/g, "$1 meter"],
  [/(\d)\s?°C/g, "$1 derajat Celsius"],
  [/(\d)\s?°/g, "$1 derajat"],
  [/(\d)\s?%/g, "$1 persen"],
  [/(\d)\s?x\b/g, "$1 kali"],
  [/(\d)\s?×/g, "$1 kali"],
  [/\/hari\b/g, " per hari"],
  // "hybrid/fase banyak", "Batu/kerikil": garis miring di antara kata dibaca "atau".
  [/([A-Za-z])\/([A-Za-z])/g, "$1 atau $2"],
  // Jam bertitik ("pukul 16.00") jangan dibaca sebagai angka desimal.
  [/\bpukul (\d{1,2})\.(\d{2})\b/g, "pukul $1:$2"],
  [/\bWIB\b/g, "waktu Indonesia barat"],
  [/\bWITA\b/g, "waktu Indonesia tengah"],
  [/\bWIT\b/g, "waktu Indonesia timur"],
  [/\bVONA\b/g, "vona"],
  [/\bMAGMA\b/g, "magma"],
  [/\bG\.\s/g, "Gunung "],
  [/\bdll\.?/gi, "dan lain-lain"],
  [/\bdsb\.?/gi, "dan sebagainya"],
  [/\byg\b/gi, "yang"],
  [/\bsd\b|s\.d\./gi, "sampai dengan"],
  [/±\s?/g, "sekitar "],
  [/&/g, " dan "],
];

export function toSpokenIndonesian(text: string): string {
  let s = text;
  // "Level III" / "Level IV" → "Level tiga"
  s = s.replace(/\b(Level|level|KRB)\s+(I{1,3}|IV)\b/g, (_m, w: string, r: string) => `${w} ${ROMAN[r]}`);
  for (const [re, rep] of WORDS) s = s.replace(re, rep);
  // Rentang angka "150–250" → "150 sampai 250"
  s = s.replace(/(\d)\s?[–—-]\s?(\d)/g, "$1 sampai $2");
  // Desimal: "2.5" / "2,5" → "2 koma 5" (titik ribuan seperti 1.800 dibiarkan)
  s = s.replace(/(\d)[.,](\d{1,2})(?!\d)/g, "$1 koma $2");
  for (const abbr of SPELLED) s = s.replace(new RegExp(`\\b${abbr}\\b`, "g"), abbr.split("").join(" "));
  // Simbol dekoratif & tanda hubung panjang menjadi jeda
  s = s.replace(/[•|]/g, ", ").replace(/\s[—–]\s/g, ", ");
  return s.replace(/\s+,/g, ",").replace(/\s{2,}/g, " ").trim();
}

/** Pecah per kalimat: jeda lebih alami dan menghindari Chrome memotong ucapan panjang. */
export function splitSentences(text: string, maxLen = 220): string[] {
  // Pecah hanya di tanda baca yang diikuti spasi, agar "1.800" dan "06:00" tetap utuh.
  const parts = text.split(/(?<=[.!?;:])\s+/);
  const out: string[] = [];
  for (const raw of parts) {
    const p = raw.trim();
    if (!p) continue;
    if (p.length <= maxLen) {
      out.push(p);
      continue;
    }
    let buf = "";
    for (const piece of p.split(/,\s*/)) {
      if ((buf + ", " + piece).length > maxLen && buf) {
        out.push(buf);
        buf = piece;
      } else buf = buf ? `${buf}, ${piece}` : piece;
    }
    if (buf) out.push(buf);
  }
  return out;
}

/** Gabungkan kalimat berurutan menjadi potongan ≤ maxLen: jeda antar-ucapan di HP jadi jauh lebih sedikit. */
export function joinChunks(sentences: string[], maxLen = 240): string[] {
  const out: string[] = [];
  for (const s of sentences) {
    const last = out[out.length - 1];
    if (last !== undefined && last.length + 1 + s.length <= maxLen) out[out.length - 1] = `${last} ${s}`;
    else out.push(s);
  }
  return out;
}

/** Suara Indonesia terbaik yang terpasang: suara neural/online dulu, lalu Google, lalu id-ID apa pun. */
export function pickIndonesianVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | undefined {
  const id = voices.filter((v) => /^id([-_]|$)/i.test(v.lang) || /indonesia/i.test(v.name));
  const score = (v: SpeechSynthesisVoice) =>
    (/natural|neural|online/i.test(v.name) ? 4 : 0) +
    (/google/i.test(v.name) ? 2 : 0) +
    (/gadis|ardi|damayanti/i.test(v.name) ? 1 : 0);
  return id.sort((a, b) => score(b) - score(a))[0];
}
