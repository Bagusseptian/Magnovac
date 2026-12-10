export type VolcanoShapeVariant = "merapi" | "sumbing" | "sindoro" | "default";

export interface Coordinates {
  lat: number;
  lon: number;
  label: string;
}

export interface VolcanoReportProfile {
  observatoryPost: string;
  author: string;
  visualObservation: string;
  periodLabel: string;
  amplitudeMm: number;
  frequencyHz: number;
  quakeCount6h: number;
  dominantEvent: string;
  vonaCode: "GREEN" | "YELLOW" | "ORANGE" | "RED";
  lavaMaxM: number;
  ashColumnM: number;
  tempC: string;
  humidityPct: string;
  pressureMmhg: string;
  skyTop: string;
  skyMid: string;
  skyBottom: string;
  peakColor: string;
  accentGlow: string;
  hazardSectorNote: string;
}

export interface VolcanoCatalogItem {
  id: string;
  name: string;
  shapeVariant: VolcanoShapeVariant;
  province: string;
  lat: number;
  lon: number;
  elevation_m: number;
  coords_label: string;
  krbRadiusKm: number;
  defaultLevel: number;
  defaultLevelLabel: string;
  defaultWindDeg: number;
  defaultWindLabel: string;
  defaultWindKmh: number;
  fullSimulationReady: boolean;
  reportProfile: VolcanoReportProfile;
}

export interface NearbyVolcanoEvaluation {
  volcano: VolcanoCatalogItem;
  distanceKm: number;
  bearingDeg: number;
  bearingFromVolcano: string;
  zoneStatus: "KAKI_KRB" | "LERENG_WASPADA" | "LUAR_RADIUS";
  zoneLabel: string;
  ashRiskDownwind: boolean;
  inImpactRadius: boolean;
  impactSummary: string;
}

export const IMPACT_RADIUS_KM = 38;

export const VOLCANO_CATALOG: VolcanoCatalogItem[] = [
  {
    id: "merapi",
    name: "Gunung Merapi",
    shapeVariant: "merapi",
    province: "Sleman, Magelang, Boyolali, Klaten — DIY & Jawa Tengah",
    lat: -7.542,
    lon: 110.442,
    elevation_m: 2968,
    coords_label: "Latitude -7.542 LU, Longitude 110.442 BT",
    krbRadiusKm: 7,
    defaultLevel: 3,
    defaultLevelLabel: "Siaga",
    defaultWindDeg: 0,
    defaultWindLabel: "Utara",
    defaultWindKmh: 5.5,
    fullSimulationReady: true,
    reportProfile: {
      observatoryPost: "Pos Pengamatan G. Merapi — Kaliurang / Babadan",
      author: "Yulianto, Pos Pengamatan Merapi",
      visualObservation: "Gunung api terlihat jelas hingga berkabut 0–II. Teramati asap kawah putih sedang 150–250 m serta guguran lava pijar menuju Kali Bebeng dan Krasak.",
      periodLabel: "Periode pengamatan 6 jam terbaru",
      amplitudeMm: 34.0,
      frequencyHz: 3.1,
      quakeCount6h: 43,
      dominantEvent: "Gempa Guguran & Hybrid/Fase Banyak",
      vonaCode: "ORANGE",
      lavaMaxM: 1800,
      ashColumnM: 250,
      tempC: "18.5-22.4°C",
      humidityPct: "89.2%",
      pressureMmhg: "873.5-917.6 mmHg",
      skyTop: "#1B2344",
      skyMid: "#43314A",
      skyBottom: "#B55D2B",
      peakColor: "#1D2434",
      accentGlow: "#F97316",
      hazardSectorNote: "Sektor selatan, barat daya (Kali Boyong, Bedog, Krasak, Bebeng) & tenggara (Kali Woro, Gendol)",
    },
  },
  {
    id: "sumbing",
    name: "Gunung Sumbing",
    shapeVariant: "sumbing",
    province: "Magelang, Temanggung, Wonosobo — Jawa Tengah",
    lat: -7.384,
    lon: 110.072,
    elevation_m: 3371,
    coords_label: "Latitude -7.384 LU, Longitude 110.072 BT",
    krbRadiusKm: 5,
    defaultLevel: 1,
    defaultLevelLabel: "Normal",
    defaultWindDeg: 135,
    defaultWindLabel: "Tenggara",
    defaultWindKmh: 8.5,
    fullSimulationReady: false,
    reportProfile: {
      observatoryPost: "Pos Pengamatan G. Sumbing — Kaliangkrik, Magelang",
      author: "Sunarno, Pos Pengamatan G. Sumbing",
      visualObservation: "Puncak kawah G. Sumbing terlihat jelas hingga berkabut ringan 0–I. Asap kawah putih tipis bertekanan lemah setinggi 25–50 m di atas bibir kawah Segoro Wedi.",
      periodLabel: "Periode pengamatan 00:00–06:00 WIB",
      amplitudeMm: 2.1,
      frequencyHz: 1.4,
      quakeCount6h: 2,
      dominantEvent: "Tektonik Jauh & Hembusan Ringan",
      vonaCode: "GREEN",
      lavaMaxM: 0,
      ashColumnM: 45,
      tempC: "15.2-19.8°C",
      humidityPct: "84.0%",
      pressureMmhg: "842.0-845.2 mmHg",
      skyTop: "#0F3E47",
      skyMid: "#1B6B63",
      skyBottom: "#5EB88B",
      peakColor: "#143536",
      accentGlow: "#34D399",
      hazardSectorNote: "Area kawah Segoro Wedi & alur lembah timur laut–tenggara dalam radius KRB I–III",
    },
  },
  {
    id: "sindoro",
    name: "Gunung Sindoro",
    shapeVariant: "sindoro",
    province: "Temanggung & Wonosobo — Jawa Tengah",
    lat: -7.3,
    lon: 109.992,
    elevation_m: 3153,
    coords_label: "Latitude -7.300 LU, Longitude 109.992 BT",
    krbRadiusKm: 5,
    defaultLevel: 1,
    defaultLevelLabel: "Normal",
    defaultWindDeg: 110,
    defaultWindLabel: "Timur Tenggara",
    defaultWindKmh: 9.0,
    fullSimulationReady: false,
    reportProfile: {
      observatoryPost: "Pos Pengamatan G. Sindoro — Kledung, Temanggung",
      author: "Ahmad Rifa'i, Pos Pengamatan G. Sindoro",
      visualObservation: "Kerucut simetris G. Sindoro teramati jelas saat pagi; kabut tipis di lereng atas. Embusan solfatara putih tipis 20–40 m teramati lemah mengarah ke timur tenggara.",
      periodLabel: "Periode pengamatan 00:00–06:00 WIB",
      amplitudeMm: 1.8,
      frequencyHz: 1.2,
      quakeCount6h: 3,
      dominantEvent: "Vulkanik Dalam & Tektonik Jauh",
      vonaCode: "GREEN",
      lavaMaxM: 0,
      ashColumnM: 35,
      tempC: "14.6-18.9°C",
      humidityPct: "86.5%",
      pressureMmhg: "851.0-854.1 mmHg",
      skyTop: "#133554",
      skyMid: "#276484",
      skyBottom: "#74B8D4",
      peakColor: "#18293E",
      accentGlow: "#38BDF8",
      hazardSectorNote: "Kawah aktif puncak & lembah sungai sektor utara-tenggara pada radius KRB 5 km",
    },
  },
  {
    id: "dieng",
    name: "Gunung Api Dieng",
    shapeVariant: "default",
    province: "Banjarnegara & Wonosobo — Jawa Tengah",
    lat: -7.2,
    lon: 109.92,
    elevation_m: 2565,
    coords_label: "Latitude -7.200 LU, Longitude 109.920 BT",
    krbRadiusKm: 4,
    defaultLevel: 1,
    defaultLevelLabel: "Normal",
    defaultWindDeg: 180,
    defaultWindLabel: "Selatan",
    defaultWindKmh: 7.0,
    fullSimulationReady: false,
    reportProfile: {
      observatoryPost: "Pos Pengamatan Dieng — Karangtengah, Banjarnegara",
      author: "Dwi Santoso, Pos Pengamatan G. Dieng",
      visualObservation: "Kawah Timbang, Sikidang, dan Sileri teramati jelas; hembusan uap putih tipis 30–80 m dan konsentrasi gas CO2 sekitar Kawah Timbang terpantau normal aman.",
      periodLabel: "Periode pengamatan 00:00–06:00 WIB",
      amplitudeMm: 1.4,
      frequencyHz: 1.1,
      quakeCount6h: 2,
      dominantEvent: "Tektonik Lokal & Hembusan",
      vonaCode: "GREEN",
      lavaMaxM: 0,
      ashColumnM: 60,
      tempC: "12.0-17.5°C",
      humidityPct: "91.0%",
      pressureMmhg: "789.0-792.4 mmHg",
      skyTop: "#14374F",
      skyMid: "#2A6B69",
      skyBottom: "#8CC8B5",
      peakColor: "#1A3237",
      accentGlow: "#10B981",
      hazardSectorNote: "Kompleks Kawah Timbang, Sileri, & Sinila (waspada akumulasi gas beracun CO2 di lembah kawah)",
    },
  },
  {
    id: "slamet",
    name: "Gunung Slamet",
    shapeVariant: "sindoro",
    province: "Banyumas, Purbalingga, Pemalang, Tegal, Brebes — Jawa Tengah",
    lat: -7.242,
    lon: 109.208,
    elevation_m: 3428,
    coords_label: "Latitude -7.242 LU, Longitude 109.208 BT",
    krbRadiusKm: 6,
    defaultLevel: 1,
    defaultLevelLabel: "Normal",
    defaultWindDeg: 225,
    defaultWindLabel: "Barat Daya",
    defaultWindKmh: 10.0,
    fullSimulationReady: false,
    reportProfile: {
      observatoryPost: "Pos Pengamatan G. Slamet — Gambuhan, Pemalang",
      author: "Muhamad Rusdi, Pos Pengamatan G. Slamet",
      visualObservation: "Gunung Slamet terlihat jelas hingga tertutup kabut. Asap kawah utama berwarna putih tipis–sedang setinggi 50–120 m condong ke barat daya.",
      periodLabel: "Periode pengamatan 00:00–06:00 WIB",
      amplitudeMm: 3.1,
      frequencyHz: 1.7,
      quakeCount6h: 5,
      dominantEvent: "Gempa Hembusan & Vulkanik Dangkal",
      vonaCode: "GREEN",
      lavaMaxM: 0,
      ashColumnM: 100,
      tempC: "17.4-21.0°C",
      humidityPct: "85.2%",
      pressureMmhg: "895.0-898.3 mmHg",
      skyTop: "#11334A",
      skyMid: "#22586D",
      skyBottom: "#5FA99E",
      peakColor: "#162C38",
      accentGlow: "#14B8A6",
      hazardSectorNote: "Lingkar puncak radius 4–6 km dan hulu aliran Kali Logawa, Pelus, serta Comal",
    },
  },
  {
    id: "kelud",
    name: "Gunung Kelud",
    shapeVariant: "sumbing",
    province: "Kediri, Blitar, Malang — Jawa Timur",
    lat: -7.93,
    lon: 112.308,
    elevation_m: 1731,
    coords_label: "Latitude -7.930 LU, Longitude 112.308 BT",
    krbRadiusKm: 5,
    defaultLevel: 1,
    defaultLevelLabel: "Normal",
    defaultWindDeg: 270,
    defaultWindLabel: "Barat",
    defaultWindKmh: 8.0,
    fullSimulationReady: false,
    reportProfile: {
      observatoryPost: "Pos Pengamatan G. Kelud — Sugihwaras, Kediri",
      author: "Khoirul Huda, Pos Pengamatan G. Kelud",
      visualObservation: "Danau kawah Gunung Kelud tenang dengan air berwarna hijau kebiruan; suhu permukaan air stabil dan asap solfatara putih tipis 15–30 m.",
      periodLabel: "Periode pengamatan 00:00–06:00 WIB",
      amplitudeMm: 1.6,
      frequencyHz: 1.3,
      quakeCount6h: 2,
      dominantEvent: "Tektonik Jauh",
      vonaCode: "GREEN",
      lavaMaxM: 0,
      ashColumnM: 30,
      tempC: "21.0-25.5°C",
      humidityPct: "82.1%",
      pressureMmhg: "928.0-931.5 mmHg",
      skyTop: "#0E3C47",
      skyMid: "#1B6B6B",
      skyBottom: "#70C1A5",
      peakColor: "#142D32",
      accentGlow: "#10B981",
      hazardSectorNote: "Area danau kawah serta alur lahar Kali Badak, Lahar Bladak, dan Konto",
    },
  },
  {
    id: "semeru",
    name: "Gunung Semeru",
    shapeVariant: "merapi",
    province: "Lumajang & Malang — Jawa Timur",
    lat: -8.108,
    lon: 112.922,
    elevation_m: 3676,
    coords_label: "Latitude -8.108 LU, Longitude 112.922 BT",
    krbRadiusKm: 8,
    defaultLevel: 2,
    defaultLevelLabel: "Waspada",
    defaultWindDeg: 180,
    defaultWindLabel: "Selatan",
    defaultWindKmh: 11.0,
    fullSimulationReady: false,
    reportProfile: {
      observatoryPost: "Pos Pengamatan G. Semeru — Gunung Sawur, Lumajang",
      author: "Mukdas Sofian, Pos Pengamatan G. Semeru",
      visualObservation: "Teramati letusan asap kelabu sedang 300–500 m dari Kawah Jonggring Saloko serta guguran pijar mengarah ke Besuk Kobokan pada dini hari.",
      periodLabel: "Periode pengamatan 00:00–06:00 WIB",
      amplitudeMm: 18.5,
      frequencyHz: 2.5,
      quakeCount6h: 29,
      dominantEvent: "Gempa Letusan & Guguran",
      vonaCode: "YELLOW",
      lavaMaxM: 1200,
      ashColumnM: 450,
      tempC: "19.2-24.8°C",
      humidityPct: "84.8%",
      pressureMmhg: "910.4-913.8 mmHg",
      skyTop: "#1C2B4D",
      skyMid: "#473B5C",
      skyBottom: "#C47D33",
      peakColor: "#1C2434",
      accentGlow: "#F59E0B",
      hazardSectorNote: "Sektor tenggara sepanjang Besuk Kobokan, Kali Lanang, dan Besuk Bang hingga 13 km alur sungai",
    },
  },
  {
    id: "tangkuban",
    name: "Gunung Tangkuban Parahu",
    shapeVariant: "sumbing",
    province: "Subang & Bandung Barat — Jawa Barat",
    lat: -6.759,
    lon: 107.609,
    elevation_m: 2084,
    coords_label: "Latitude -6.759 LU, Longitude 107.609 BT",
    krbRadiusKm: 4,
    defaultLevel: 1,
    defaultLevelLabel: "Normal",
    defaultWindDeg: 90,
    defaultWindLabel: "Timur",
    defaultWindKmh: 7.5,
    fullSimulationReady: false,
    reportProfile: {
      observatoryPost: "Pos Pengamatan Tangkuban Parahu — Lembang, Bandung Barat",
      author: "Aditiawan, Pos Pengamatan Tangkuban Parahu",
      visualObservation: "Kawah Ratu, Upas, dan Domas tampak jelas pada pagi hari; embusan solfatara putih tipis 25–60 m tertiup perlahan ke arah timur.",
      periodLabel: "Periode pengamatan 00:00–06:00 WIB",
      amplitudeMm: 2.0,
      frequencyHz: 1.5,
      quakeCount6h: 4,
      dominantEvent: "Gempa Hembusan & Vulkanik Dangkal",
      vonaCode: "GREEN",
      lavaMaxM: 0,
      ashColumnM: 50,
      tempC: "16.0-20.4°C",
      humidityPct: "88.0%",
      pressureMmhg: "829.2-832.0 mmHg",
      skyTop: "#113A4D",
      skyMid: "#1F6268",
      skyBottom: "#63B49C",
      peakColor: "#152C37",
      accentGlow: "#34D399",
      hazardSectorNote: "Bibir Kawah Ratu, Kawah Upas, dan area wisata radius 1.5–4 km bila terjadi erupsi freatik",
    },
  },
  {
    id: "agung",
    name: "Gunung Agung",
    shapeVariant: "sindoro",
    province: "Karangasem — Bali",
    lat: -8.343,
    lon: 115.507,
    elevation_m: 3031,
    coords_label: "Latitude -8.343 LU, Longitude 115.507 BT",
    krbRadiusKm: 6,
    defaultLevel: 1,
    defaultLevelLabel: "Normal",
    defaultWindDeg: 270,
    defaultWindLabel: "Barat",
    defaultWindKmh: 9.5,
    fullSimulationReady: false,
    reportProfile: {
      observatoryPost: "Pos Pengamatan G. Agung — Rendang, Karangasem",
      author: "I Dewa Made Mertayasa, Pos Pengamatan G. Agung",
      visualObservation: "Puncak Gunung Agung terlihat jelas tanpa asap kawah pekat; embusan solfatara putih tipis setinggi 20–40 m teramati lemah mengarah ke barat.",
      periodLabel: "Periode pengamatan 00:00–06:00 WITA",
      amplitudeMm: 1.9,
      frequencyHz: 1.4,
      quakeCount6h: 3,
      dominantEvent: "Tektonik Lokal",
      vonaCode: "GREEN",
      lavaMaxM: 0,
      ashColumnM: 35,
      tempC: "22.5-26.2°C",
      humidityPct: "79.5%",
      pressureMmhg: "942.0-945.5 mmHg",
      skyTop: "#113452",
      skyMid: "#1E5B75",
      skyBottom: "#67B3C7",
      peakColor: "#17273C",
      accentGlow: "#38BDF8",
      hazardSectorNote: "Kawah puncak radius 4–6 km dan alur sungai Tukad Unda, Tukad Yeh Sah, serta Tukad Buhu",
    },
  },
];

export const PRESET_USER_LOCATIONS: Coordinates[] = [
  { lat: -7.685, lon: 110.415, label: "Pakem, Sleman (±16 km selatan Merapi)" },
  { lat: -6.875, lon: 107.610, label: "Bandung / Lembang (±13 km selatan Tangkuban Parahu)" },
  { lat: -6.798, lon: 107.648, label: "Cikole, Lembang (Kaki Tangkuban Parahu)" },
  { lat: -7.581, lon: 110.483, label: "Desa Tegalmulyo, Kemalang, Klaten (Kaki Merapi)" },
  { lat: -7.4797, lon: 110.2177, label: "Kota Magelang (Dekat Sumbing, Merapi, Sindoro)" },
  { lat: -7.601, lon: 110.448, label: "Cangkringan / Kaliadem, Sleman (Kaki Merapi)" },
  { lat: -7.498, lon: 110.46, label: "Selo, Boyolali (Lereng utara Merapi)" },
  { lat: -7.7956, lon: 110.3695, label: "Kota Yogyakarta (±29 km selatan Merapi)" },
  { lat: -6.2088, lon: 106.8456, label: "Jakarta (±430 km — Luar radius gunung)" },
];

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const r = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return r * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function bearingDegFromVolcano(vLat: number, vLon: number, uLat: number, uLon: number): number {
  const dLat = uLat - vLat;
  const dLon = uLon - vLon;
  const angle = (Math.atan2(dLon, dLat) * 180) / Math.PI;
  return (angle + 360) % 360;
}

export function compassDirectionFromDeg(deg: number): string {
  const dirs = ["Utara", "Timur Laut", "Timur", "Tenggara", "Selatan", "Barat Daya", "Barat", "Barat Laut"];
  return dirs[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
}

function angularDiffDeg(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

/**
 * Mengembalikan gunung dalam radius dampak (IMPACT_RADIUS_KM = 38 km) secara otomatis
 * serta gunung terdekat keseluruhan sebagai cadangan bila lokasi jauh dari gunung berapi.
 */
export function normalizeVolcanoKey(name: string): string {
  const clean = name.toLowerCase().replace(/^\s*gunung\s+/i, "").trim();
  if (clean === "sindoro") return "sundoro";
  if (clean === "tangkuban" || clean === "tangkuban-parahu") return "tangkuban parahu";
  return clean;
}

export function evaluateImpactVolcanoes(
  coords: Coordinates,
  merapiActiveLevel: number,
  merapiWindDeg: number,
  levelOverrides?: Record<string, number>
): {
  impactVolcanoes: NearbyVolcanoEvaluation[];
  closestFallback: NearbyVolcanoEvaluation;
  merapiEval: NearbyVolcanoEvaluation;
} {
  const evaluated: NearbyVolcanoEvaluation[] = VOLCANO_CATALOG.map((volcano) => {
    const distanceKm = haversineKm(coords.lat, coords.lon, volcano.lat, volcano.lon);
    const bearingDeg = bearingDegFromVolcano(volcano.lat, volcano.lon, coords.lat, coords.lon);
    const bearingFromVolcano = compassDirectionFromDeg(bearingDeg);
    const normKey = normalizeVolcanoKey(volcano.name);
    const activeLvl =
      volcano.id === "merapi"
        ? merapiActiveLevel
        : levelOverrides?.[normKey] ?? volcano.defaultLevel;
    const windDeg = volcano.id === "merapi" ? merapiWindDeg : volcano.defaultWindDeg;
    const ashRiskDownwind = angularDiffDeg(bearingDeg, windDeg) <= 50 && distanceKm <= 45;
    const inImpactRadius = distanceKm <= IMPACT_RADIUS_KM || (ashRiskDownwind && activeLvl >= 2);

    let zoneStatus: NearbyVolcanoEvaluation["zoneStatus"] = "LUAR_RADIUS";
    let zoneLabel = "Zona pantau aman";
    if (distanceKm <= volcano.krbRadiusKm + 0.3) {
      zoneStatus = "KAKI_KRB";
      zoneLabel = "Kaki gunung / Zona KRB";
    } else if (distanceKm <= 16.5) {
      zoneStatus = "LERENG_WASPADA";
      zoneLabel = "Kawasan lereng menengah";
    }

    let impactSummary = `Berada ±${distanceKm.toFixed(1)} km arah ${bearingFromVolcano} dari puncak. `;
    if (zoneStatus === "KAKI_KRB") {
      impactSummary += `Titik berada di kaki gunung (masuk KRB I–III radius ${volcano.krbRadiusKm} km) — kenali jalur evakuasi & waspadai guguran/awan panas.`;
    } else if (ashRiskDownwind && activeLvl >= 2) {
      impactSummary += `Searah tiupan angin puncak — siapkan masker jika terjadi hujan abu tipis.`;
    } else if (zoneStatus === "LERENG_WASPADA") {
      impactSummary += `Waspadai aliran sungai berhulu puncak saat hujan serta ikuti pembaruan PVMBG.`;
    } else {
      impactSummary += `Di luar batas radius KRB ${volcano.krbRadiusKm} km; kondisi lokasi aman dari lontaran langsung.`;
    }

    return {
      volcano,
      distanceKm,
      bearingDeg,
      bearingFromVolcano,
      zoneStatus,
      zoneLabel,
      ashRiskDownwind,
      inImpactRadius,
      impactSummary,
    };
  });

  evaluated.sort((a, b) => a.distanceKm - b.distanceKm);
  const impactVolcanoes = evaluated.filter((e) => e.inImpactRadius);
  const closestFallback = evaluated[0];
  const merapiEval = evaluated.find((e) => e.volcano.id === "merapi") || evaluated[0];

  return {
    impactVolcanoes,
    closestFallback,
    merapiEval,
  };
}

export interface LocalizedEvacuationPost {
  name: string;
  lat: number;
  lon: number;
  distanceKm: number;
  route: string;
  capacity: number;
  isCustom?: boolean;
}

export interface LocalizedShelterSuggestion {
  name: string;
  sector: string;
  min_distance_km: number;
  notes: string;
  isCustom?: boolean;
}

const DEFAULT_SEED_POST_NAMES = new Set([
  "Balai Desa Glagaharjo (contoh data)",
  "Lapangan Wukirsari (contoh data)",
]);

const DEFAULT_SEED_SHELTER_NAMES = new Set([
  "Zona Aman Luar KRB (> 8 km)",
  "Ruang Tertutup Tahan Abu",
]);

const REGIONAL_SAFE_POSTS: Array<{
  name: string;
  lat: number;
  lon: number;
  route: string;
  capacity: number;
}> = [
  {
    name: "GOR Samapta Kota Magelang",
    lat: -7.4565,
    lon: 110.2248,
    route: "Koridor Jl. Tidar – Alun-alun Magelang (Luar KRB & sungai)",
    capacity: 1200,
  },
  {
    name: "Lapangan Drh. Soepardi Sawitan, Mungkid",
    lat: -7.5515,
    lon: 110.2442,
    route: "Jl. Soekarno-Hatta Mungkid (Zona Aman Magelang Selatan)",
    capacity: 900,
  },
  {
    name: "Posko Terpadu Mertoyudan – Tempuran",
    lat: -7.5305,
    lon: 110.193,
    route: "Jl. Magelang–Purworejo (Aman Luar KRB)",
    capacity: 650,
  },
  {
    name: "Alun-Alun Kota Temanggung",
    lat: -7.3168,
    lon: 110.1753,
    route: "Jl. Jenderal Sudirman Temanggung (Luar KRB Sumbing–Sindoro)",
    capacity: 1100,
  },
  {
    name: "Alun-Alun & GOR Wonosobo",
    lat: -7.3626,
    lon: 109.9006,
    route: "Jl. Pemuda Wonosobo (Koridor Aman Barat)",
    capacity: 1000,
  },
  {
    name: "Posko Aman Cepogo, Boyolali",
    lat: -7.508,
    lon: 110.538,
    route: "Jl. Selo–Cepogo ke arah timur menjauhi puncak",
    capacity: 680,
  },
  {
    name: "Alun-Alun Kidul & GOR Boyolali",
    lat: -7.534,
    lon: 110.598,
    route: "Jl. Boyolali–Selo (Zona Aman Luar KRB Timur)",
    capacity: 1400,
  },
  {
    name: "Pos Pengungsian Dompol, Kemalang",
    lat: -7.6485,
    lon: 110.5315,
    route: "Jl. Raya Kemalang ke tenggara menuju Klaten (Luar KRB)",
    capacity: 750,
  },
  {
    name: "Lapangan Kebondalem Kidul, Prambanan",
    lat: -7.7412,
    lon: 110.506,
    route: "Koridor Manisrenggo – Prambanan Klaten (Luar KRB)",
    capacity: 950,
  },
  {
    name: "Lapangan Wukirsari (contoh data)",
    lat: -7.672,
    lon: 110.446,
    route: "Jalur evakuasi utama Cangkringan ke selatan (Luar KRB > 14 km)",
    capacity: 800,
  },
  {
    name: "Stadion Maguwoharjo (Zona Aman Sleman)",
    lat: -7.7505,
    lon: 110.4186,
    route: "Jl. Kaliurang – Ringroad Utara Sleman (Luar KRB)",
    capacity: 1500,
  },
  {
    name: "GOR Amongrogo / Balai Kota Yogyakarta",
    lat: -7.8005,
    lon: 110.388,
    route: "Titik kumpul kota di luar bantaran Kali Code & Gajahwong",
    capacity: 1600,
  },
  {
    name: "Alun-Alun Lembang (Zona Aman Selatan)",
    lat: -6.8172,
    lon: 107.618,
    route: "Jl. Raya Lembang ke selatan menjauhi Kawah Ratu (Luar KRB)",
    capacity: 1100,
  },
  {
    name: "Kampus UPI / Setiabudi – Balai Kota Bandung",
    lat: -6.8615,
    lon: 107.5945,
    route: "Koridor Jl. Dr. Setiabudi Bandung (Zona Aman > 11 km)",
    capacity: 1800,
  },
  {
    name: "Alun-Alun Kota Subang (Zona Aman Utara)",
    lat: -6.5715,
    lon: 107.7625,
    route: "Jl. Raya Subang – Ciater ke arah utara (Luar KRB)",
    capacity: 1300,
  },
];

export function buildLocationAwareEvacuationPlan(
  coords: Coordinates,
  focusedEval: NearbyVolcanoEvaluation,
  backendPosts: Array<{
    name: string;
    distance_km: number;
    route: string;
    capacity: number;
    lat?: number | null;
    lon?: number | null;
  }> = [],
  backendShelters: Array<{
    name: string;
    sector: string;
    min_distance_km: number;
    notes: string;
  }> = []
): {
  posts: LocalizedEvacuationPost[];
  shelters: LocalizedShelterSuggestion[];
} {
  const safeMinFromVolcano = Math.max(5.5, focusedEval.volcano.krbRadiusKm + 1.8);
  const customPosts: LocalizedEvacuationPost[] = backendPosts
    .filter((p) => !DEFAULT_SEED_POST_NAMES.has(p.name))
    .map((p, idx) => {
      const pLat = typeof p.lat === "number" ? p.lat : coords.lat - 0.032 - idx * 0.015;
      const pLon = typeof p.lon === "number" ? p.lon : coords.lon + 0.018;
      return {
        name: p.name,
        lat: pLat,
        lon: pLon,
        distanceKm: Number(haversineKm(coords.lat, coords.lon, pLat, pLon).toFixed(1)),
        route: p.route,
        capacity: p.capacity,
        isCustom: true,
      };
    });

  const customShelters: LocalizedShelterSuggestion[] = backendShelters
    .filter((s) => !DEFAULT_SEED_SHELTER_NAMES.has(s.name))
    .map((s) => ({ ...s, isCustom: true }));

  // Jika lokasi pengguna jauh dari gunung berapi (> 80 km, mis. Jakarta), jangan tampilkan rute evakuasi palsu
  if (focusedEval.distanceKm > 80) {
    return {
      posts: customPosts,
      shelters: [
        ...customShelters,
        {
          name: "Tidak Diperlukan Evakuasi Gunung Api",
          sector: `Jarak ±${focusedEval.distanceKm.toFixed(0)} km (Zona Bebas Erupsi)`,
          min_distance_km: Math.round(focusedEval.distanceKm),
          notes: `Lokasi Anda berjarak ±${focusedEval.distanceKm.toFixed(0)} km dari ${focusedEval.volcano.name}, jauh di luar radius bahaya vulkanik. Ikuti informasi cuaca/kebencanaan daerah setempat.`,
        },
      ],
    };
  }

  // Filter pos aman: harus berada di luar zona KRB gunung fokus DAN tidak menyeberangi puncak berlawanan arah
  const userBearingFromVolcano = focusedEval.bearingDeg;
  const candidateRegional = REGIONAL_SAFE_POSTS.filter((p) => {
    const distFromVolcano = haversineKm(
      focusedEval.volcano.lat,
      focusedEval.volcano.lon,
      p.lat,
      p.lon
    );
    if (distFromVolcano < safeMinFromVolcano) return false;
    const postBearingFromVolcano = bearingDegFromVolcano(
      focusedEval.volcano.lat,
      focusedEval.volcano.lon,
      p.lat,
      p.lon
    );
    const sameSideDiff = angularDiffDeg(userBearingFromVolcano, postBearingFromVolcano);
    return sameSideDiff <= 52 || (distFromVolcano >= 20 && sameSideDiff <= 85);
  }).map((p) => ({
    name: p.name,
    lat: p.lat,
    lon: p.lon,
    distanceKm: Number(haversineKm(coords.lat, coords.lon, p.lat, p.lon).toFixed(1)),
    route: p.route,
    capacity: p.capacity,
    isCustom: false,
  }));

  candidateRegional.sort((a, b) => a.distanceKm - b.distanceKm);
  const selectedRegional = candidateRegional.slice(0, 2);

  // Jika berada dekat gunung lain di Jawa Barat / Jawa Timur / Bali (belum ada di hub Jateng-DIY), proyeksi pos menjauhi puncak
  const outBearing = focusedEval.bearingDeg;
  const fallbackGenerated: LocalizedEvacuationPost[] =
    selectedRegional.length > 0 && selectedRegional[0].distanceKm <= 60
      ? selectedRegional
      : [
          {
            name: `Posko Aman Sektor ${focusedEval.bearingFromVolcano}`,
            lat: Number((coords.lat + Math.cos((outBearing * Math.PI) / 180) * 0.04).toFixed(4)),
            lon: Number((coords.lon + Math.sin((outBearing * Math.PI) / 180) * 0.04).toFixed(4)),
            distanceKm: 4.5,
            route: `Jalan kabupaten arah ${focusedEval.bearingFromVolcano} menjauhi puncak ${focusedEval.volcano.name}`,
            capacity: 850,
          },
          {
            name: `Titik Kumpul Terpadu Luar KRB ${focusedEval.bearingFromVolcano}`,
            lat: Number((coords.lat + Math.cos((outBearing * Math.PI) / 180) * 0.075).toFixed(4)),
            lon: Number((coords.lon + Math.sin((outBearing * Math.PI) / 180) * 0.075).toFixed(4)),
            distanceKm: 8.4,
            route: "Akses jalan utama provinsi di luar jangkauan KRB & bantaran sungai",
            capacity: 1200,
          },
        ];

  const posts = [...customPosts, ...fallbackGenerated].slice(0, 4);

  // 2. Saran zona berlindung yang logis menurut koridor geografis & jarak aktual pengguna
  const vName = focusedEval.volcano.name;
  const krbKm = focusedEval.volcano.krbRadiusKm;
  let regionalShelters: LocalizedShelterSuggestion[];

  if (coords.lon >= 107.2 && coords.lon <= 108.3 && coords.lat >= -7.15 && coords.lat <= -6.45) {
    // Bandung / Lembang / Subang (Tangkuban Parahu)
    const isFar = focusedEval.distanceKm >= krbKm + 6;
    regionalShelters = [
      {
        name: isFar
          ? `Wilayah Bandung/Lembang Aman dari KRB Langsung (±${focusedEval.distanceKm.toFixed(0)} km)`
          : "Evakuasi Menjauhi Bibir Kawah Ratu (Lembang Bawah / Ciater)",
        sector: `Sisi ${focusedEval.bearingFromVolcano} (${vName})`,
        min_distance_km: Math.max(6, Math.round(focusedEval.distanceKm)),
        notes: isFar
          ? `Posisi Anda berada ±${focusedEval.distanceKm.toFixed(1)} km di luar radius bahaya freatik ${vName} (batas KRB ${krbKm} km). Tidak perlu mengungsi keluar wilayah; siapkan masker bila terjadi embusan abu.`
          : `Jauhi bibir Kawah Ratu & Kawah Upas sejauh minimal ${krbKm} km menuju Lembang Bawah atau koridor Jl. Setiabudi Bandung; waspadai gas belerang di cekungan rendah.`,
      },
      {
        name: "Gedung Berlindung Tahan Abu & Gas Belerang",
        sector: "Lembang Selatan & Setiabudi Bandung",
        min_distance_km: 8,
        notes: "Gunakan ruangan berventilasi tertutup jika tercium bau belerang menyengat atau terjadi hujan abu freatik tipis.",
      },
    ];
  } else if (coords.lon >= 110.38 && coords.lat >= -7.54 && coords.lat <= -7.42) {
    // Selo, Boyolali (Lereng Utara / Timur Laut Merapi)
    regionalShelters = [
      {
        name: "Evakuasi Ke Arah Timur (Cepogo – Boyolali Kota)",
        sector: "Jalur Selo → Cepogo (> 10 km)",
        min_distance_km: 10,
        notes: `Dari lereng utara ${vName} (±${focusedEval.distanceKm.toFixed(1)} km), bergerak ke timur menyusuri Jl. Selo–Cepogo menuju GOR/Alun-Alun Boyolali. Jangan memutar ke selatan melewati lereng puncak.`,
      },
      {
        name: "Gedung Berlindung Tahan Abu (Luar Alur Kali Apu)",
        sector: "Cepogo & Musuk Luar KRB",
        min_distance_km: 12,
        notes: "Gunakan ruang tertutup berventilasi aman dan hindari lembah Kali Apu serta Kali Senowo saat hujan deras.",
      },
    ];
  } else if (coords.lon < 110.34 && coords.lat > -7.75 && coords.lat < -7.0) {
    // Kota Magelang / Temanggung / Wonosobo
    const isSafelyFar = focusedEval.distanceKm >= krbKm + 8;
    regionalShelters = [
      {
        name: isSafelyFar
          ? `Wilayah Magelang Aman dari KRB Langsung (> ${Math.floor(focusedEval.distanceKm)} km)`
          : `Jauhi Radius KRB ke Koridor Selatan Magelang (> ${krbKm + 3} km)`,
        sector: `Sisi ${focusedEval.bearingFromVolcano} (${vName})`,
        min_distance_km: Math.max(12, Math.round(focusedEval.distanceKm)),
        notes: isSafelyFar
          ? `Posisi Anda berada ±${focusedEval.distanceKm.toFixed(1)} km di luar KRB ${vName} (batas KRB ${krbKm} km). Tidak perlu mengungsi keluar kota; ${focusedEval.ashRiskDownwind ? "namun arah angin mengarah ke sisi Anda sehingga disarankan menutup ventilasi & memakai masker bila hujan abu turun." : "pantau status resmi BPBD Magelang."}`
          : `Segera menjauh ke arah Kota Magelang / Sawitan Mungkid di luar radius KRB ${krbKm} km.`,
      },
      {
        name: "Lokasi Berlindung Abu & Kewaspadaan Banjir Lahar",
        sector: "GOR Samapta / Sawitan / Luar Kali Progo–Elo",
        min_distance_km: 15,
        notes: "Bila terjadi hujan abu pekat, berlindung di gedung tertutup (mis. GOR Samapta atau sekolah terdekat) dan hindari bantaran Kali Progo, Pabelan, dan Elo saat hujan di puncak.",
      },
    ];
  } else if (coords.lon >= 110.46 && coords.lat >= -7.76 && coords.lat < -7.54) {
    // Tegalmulyo / Kemalang, Klaten (Tenggara Merapi)
    regionalShelters = [
      {
        name: "Evakuasi Ke Arah Tenggara (Kemalang Bawah – Prambanan)",
        sector: "Koridor Jl. Kemalang (> 12 km)",
        min_distance_km: 12,
        notes: `Dari sisi ${focusedEval.bearingFromVolcano} (${focusedEval.distanceKm.toFixed(1)} km dari puncak), evakuasi menyusuri Jl. Raya Kemalang menuju Pos Dompol atau Prambanan. Hindari menyeberangi alur Kali Woro saat hujan/guguran.`,
      },
      {
        name: "Barak & Gedung Tertutup Tahan Abu",
        sector: "Dompol & Kebondalem Kidul Klaten",
        min_distance_km: 15,
        notes: "Siapkan masker N95 & kacamata pelindung untuk antisipasi hujan abu dan amankan bak penampungan air bersih.",
      },
    ];
  } else if (coords.lat < -7.75 && coords.lon >= 110.3 && coords.lon <= 110.47) {
    // Kota Yogyakarta (> 25 km Selatan Merapi)
    regionalShelters = [
      {
        name: `Wilayah Yogyakarta Aman dari KRB Langsung (±${focusedEval.distanceKm.toFixed(0)} km)`,
        sector: "Dalam Kota Yogyakarta (> 20 km)",
        min_distance_km: 20,
        notes: `Lokasi Anda sudah berjarak ±${focusedEval.distanceKm.toFixed(1)} km dari ${vName} (jauh di luar batas KRB ${krbKm} km). Tidak diperlukan evakuasi luar kota kecuali ada instruksi khusus hujan abu.`,
      },
      {
        name: "Ruang Tertutup & Jauhi Bantaran Sungai",
        sector: "Luar Kali Code, Winongo, & Gajahwong",
        min_distance_km: 22,
        notes: "Siapkan masker bila arah angin mengarah ke selatan dan hindari tebing sungai berhulu puncak saat curah hujan tinggi.",
      },
    ];
  } else if (coords.lon >= 110.34 && coords.lon < 110.47 && coords.lat >= -7.75 && coords.lat < -7.54) {
    // Cangkringan / Pakem, Sleman
    const inInnerZone = focusedEval.distanceKm <= 10;
    regionalShelters = [
      {
        name: inInnerZone
          ? "Evakuasi Lurus Ke Selatan Sleman (Luar KRB > 12 km)"
          : "Pantau Koridor Aman Sleman Tengah (> 15 km)",
        sector: "Wukirsari Bawah → Maguwoharjo",
        min_distance_km: 12,
        notes: inInnerZone
          ? `Lokasi berada ±${focusedEval.distanceKm.toFixed(1)} km di lereng selatan. Ikuti jalur Jl. Cangkringan / Jl. Kaliurang ke selatan menuju Wukirsari luar KRB atau Stadion Maguwoharjo; jauhi alur Kali Gendol, Kuning, dan Boyong.`
          : `Anda berada di ±${focusedEval.distanceKm.toFixed(1)} km (luar radius KRB ${krbKm} km). Tetap jauhi bantaran Kali Kuning dan Kali Boyong serta siapkan tas siaga.`,
      },
      {
        name: "Gedung Berlindung Tahan Abu",
        sector: "Ngemplak & Depok Sleman",
        min_distance_km: 16,
        notes: "Gunakan ruangan tertutup apabila angin membawa hujan abu ke selatan.",
      },
    ];
  } else {
    regionalShelters = [
      {
        name: `Zona Aman Sektor ${focusedEval.bearingFromVolcano} (> ${Math.max(8, krbKm + 2)} km)`,
        sector: `Luar KRB ${vName}`,
        min_distance_km: Math.max(8, krbKm + 2),
        notes: `Menjauh searah sisi ${focusedEval.bearingFromVolcano} keluar dari batas KRB ${krbKm} km serta hindari lembah sungai berhulu puncak.`,
      },
      {
        name: "Ruang Tertutup Tahan Abu",
        sector: `Koridor ${focusedEval.bearingFromVolcano} Luar KRB`,
        min_distance_km: Math.max(10, krbKm + 4),
        notes: "Pilih bangunan berventilasi tertutup jika terjadi hujan abu terbawa tiupan angin.",
      },
    ];
  }

  const shelters = [...customShelters, ...regionalShelters];
  return { posts, shelters };
}

export function getHazardZonesForVolcano(
  volcano: VolcanoCatalogItem,
  backendMerapiZones: Array<{
    level: number;
    radius_km: number;
    sectors: string;
    recommendation: string;
  }> = []
): Array<{
  level: number;
  radius_km: number;
  sectors: string;
  recommendation: string;
}> {
  const krb = volcano.krbRadiusKm;
  const r2 = Number(Math.max(1.5, krb * 0.45).toFixed(1));
  const r3 = Number(Math.max(3.0, krb * 0.72).toFixed(1));
  const sectorNote = volcano.reportProfile?.hazardSectorNote || "Area kawah dan alur sungai berhulu puncak";

  const baseline = [
    {
      level: 1,
      radius_km: 0,
      sectors: "Area kawah puncak",
      recommendation: "Aktivitas normal. Pendakian mengikuti aturan resmi dan pantau pembaruan PVMBG.",
    },
    {
      level: 2,
      radius_km: r2,
      sectors: sectorNote,
      recommendation: `Warga dan wisatawan menjauhi radius ${r2} km dari puncak kawah aktif.`,
    },
    {
      level: 3,
      radius_km: r3,
      sectors: sectorNote,
      recommendation: `Kosongkan aktivitas warga dalam radius ${r3} km; siapkan tas siaga, masker, dan jalur evakuasi.`,
    },
    {
      level: 4,
      radius_km: krb,
      sectors: sectorNote,
      recommendation: `Evakuasi penuh warga di dalam radius ${krb} km ke titik kumpul aman BPBD setempat.`,
    },
  ];

  if (volcano.id !== "merapi" || backendMerapiZones.length === 0) {
    return baseline;
  }

  // Untuk Merapi, gabungkan aturan backend yang sedang aktif tanpa menghilangkan daftar lengkap Level I-IV
  return baseline.map((baseZone) => {
    const match = backendMerapiZones.find((bz) => bz.level === baseZone.level);
    return match || baseZone;
  });
}
