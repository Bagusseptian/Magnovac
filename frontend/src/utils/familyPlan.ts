export type Transport = "JALAN" | "MOTOR" | "MOBIL" | "JEMPUTAN";

export interface FamilyPlanInput {
  lansia: boolean;
  anak: boolean;
  hamil: boolean;
  disabilitas: boolean;
  ternak: boolean;
  transport: Transport;
  pendamping: string;
  pendampingTelp: string;
  titikKumpul: string;
  nomorPosko: string;
}

export const EMPTY_PLAN: FamilyPlanInput = {
  lansia: false,
  anak: false,
  hamil: false,
  disabilitas: false,
  ternak: false,
  transport: "JALAN",
  pendamping: "",
  pendampingTelp: "",
  titikKumpul: "",
  nomorPosko: "",
};

export interface PlanContext {
  volcanoName: string;
  level: number;
  levelText: string;
  riskHeadline: string;
  isSimulation: boolean;
}

export interface FamilyPlan {
  risk: string[];
  now: string[];
  family: string[];
  contacts: string[];
}

// Langkah umum per level: tidak menggantikan rekomendasi PVMBG/BPBD, hanya mengingatkan persiapan keluarga.
const BY_LEVEL: Record<number, string[]> = {
  1: [
    "Kenali jalur evakuasi dan titik kumpul bersama seluruh anggota keluarga.",
    "Siapkan tas siaga: masker, senter, obat pribadi, dokumen penting, air minum.",
  ],
  2: [
    "Letakkan tas siaga di dekat pintu dan isi baterai HP serta senter.",
    "Pantau kabar resmi PVMBG dan BPBD setiap hari.",
  ],
  3: [
    "Siap berangkat kapan saja: tas di dekat pintu, kendaraan menghadap jalan keluar.",
    "Bila BPBD meminta, anggota keluarga yang rentan berangkat lebih dulu.",
  ],
  4: [
    "Segera menuju titik kumpul sesuai arahan petugas. Jangan menunggu barang.",
    "Jangan kembali ke rumah sampai petugas menyatakan boleh.",
  ],
};

const TRANSPORT_TIP: Record<Transport, string> = {
  JALAN: "Berangkat jalan kaki: latih rutenya sekali, catat berapa menit sampai titik kumpul.",
  MOTOR: "Berangkat dengan motor: jaga bensin tetap terisi, jangan menyeberang sungai berhulu di puncak saat hujan.",
  MOBIL: "Berangkat dengan mobil: isi bensin, parkir menghadap jalan keluar, beri tumpangan tetangga yang rentan.",
  JEMPUTAN:
    "Keluarga ini butuh jemputan: daftarkan sekarang ke ketua RT, kepala dusun, atau relawan desa. Jangan tunggu saat darurat.",
};

export function buildFamilyPlan(input: FamilyPlanInput, ctx: PlanContext): FamilyPlan {
  const lvl = Math.min(4, Math.max(1, ctx.level));
  const risk = [
    `${ctx.volcanoName}: status ${ctx.levelText}${ctx.isSimulation ? " (latihan)" : ""}.`,
    ctx.riskHeadline,
  ].filter(Boolean);

  const family: string[] = [];
  const helper = input.pendamping.trim();
  if (input.lansia || input.disabilitas || input.hamil) {
    family.push(
      helper
        ? `${helper} menemani anggota keluarga yang perlu dibantu sejak awal berangkat.`
        : "Tentukan satu orang yang menemani anggota keluarga yang perlu dibantu, lalu tulis namanya di rencana ini."
    );
  }
  if (input.lansia || input.disabilitas)
    family.push("Bawa obat rutin untuk 7 hari, kacamata, alat bantu jalan atau dengar, dan baterai cadangan.");
  if (input.hamil) family.push("Bawa buku KIA dan catat nomor bidan atau puskesmas terdekat.");
  if (input.anak)
    family.push("Sepakati siapa yang menjemput anak dari sekolah, dan ajari anak nama titik kumpul.");
  if (input.ternak)
    family.push("Jangan kembali menjemput ternak saat diminta mengungsi. Tanyakan ke desa rencana untuk ternak.");
  family.push(TRANSPORT_TIP[input.transport]);
  family.push(
    input.titikKumpul.trim()
      ? `Titik kumpul keluarga: ${input.titikKumpul.trim()}. Pastikan dengan BPBD atau desa.`
      : "Titik kumpul belum dipilih. Tanyakan ke BPBD atau kantor desa."
  );

  const contacts = ["Nomor darurat nasional: 112."];
  if (helper) contacts.push(`Pendamping: ${helper}${input.pendampingTelp.trim() ? `, ${input.pendampingTelp.trim()}` : ""}.`);
  contacts.push(
    input.nomorPosko.trim()
      ? `Posko atau BPBD setempat: ${input.nomorPosko.trim()}.`
      : "Nomor posko atau BPBD setempat: tanyakan ke desa dan tulis di sini."
  );

  return { risk, now: BY_LEVEL[lvl], family, contacts };
}

export function planToText(plan: FamilyPlan, volcanoName: string): string {
  const sec = (title: string, lines: string[]) => [title, ...lines.map((l) => `- ${l}`)].join("\n");
  return [
    `RENCANA SIAGA KELUARGA (${volcanoName})`,
    sec("Kenali risikonya:", plan.risk),
    sec("Yang dilakukan sekarang:", plan.now),
    sec("Untuk keluarga kami:", plan.family),
    sec("Nomor penting:", plan.contacts),
    "Selalu ikuti rekomendasi PVMBG dan arahan BPBD.",
  ].join("\n\n");
}
