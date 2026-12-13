import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { EarthquakeItem, GroundMovementItem } from "../types";
import type { Coordinates, NearbyVolcanoEvaluation } from "../utils/volcanoGeo";

interface EvacuationPin {
  name: string;
  lat: number;
  lon: number;
  distanceKm: number;
  capacity: number;
}

interface CitizenPin {
  lat: number;
  lon: number;
  label: string;
  status: "AMAN" | "SIAGA_EVAKUASI" | "BUTUH_BANTUAN";
}

interface OsmImpactRadarMapProps {
  userCoords: Coordinates;
  volcanoes: NearbyVolcanoEvaluation[];
  selectedId: string;
  merapiLevel: number;
  /** Level resmi gunung yang sedang difokuskan (bila bukan Merapi). */
  focusedLevel?: number;
  /** Arah angin gunung fokus; null = belum ada data, kerucut abu tidak digambar. */
  windDeg: number | null;
  onSelectVolcano: (id: string) => void;
  heightPx?: number;
  showKrbRingsForFocused?: boolean;
  evacuationPins?: EvacuationPin[];
  earthquakePins?: EarthquakeItem[];
  groundMovementPins?: GroundMovementItem[];
  citizenPins?: CitizenPin[];
  hideUserPin?: boolean;
}

// Semua teks dari API/warga di-escape sebelum masuk popup HTML Leaflet
function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

const LEVEL_PIN_COLORS: Record<number, string> = {
  1: "#127A43",
  2: "#D97706",
  3: "#EA580C",
  4: "#DC2626",
};

function offsetLatLon(
  lat: number,
  lon: number,
  bearingDeg: number,
  distKm: number
): [number, number] {
  const earthKm = 6371;
  const brng = (bearingDeg * Math.PI) / 180;
  const lat1 = (lat * Math.PI) / 180;
  const lon1 = (lon * Math.PI) / 180;
  const ang = distKm / earthKm;
  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(ang) + Math.cos(lat1) * Math.sin(ang) * Math.cos(brng)
  );
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(brng) * Math.sin(ang) * Math.cos(lat1),
      Math.cos(ang) - Math.sin(lat1) * Math.sin(lat2)
    );
  return [(lat2 * 180) / Math.PI, (lon2 * 180) / Math.PI];
}

function buildAshConePoints(
  lat: number,
  lon: number,
  windDeg: number,
  lengthKm: number
): [number, number][] {
  const pts: [number, number][] = [[lat, lon]];
  for (let offset = -22; offset <= 22; offset += 11) {
    pts.push(offsetLatLon(lat, lon, windDeg + offset, lengthKm));
  }
  return pts;
}

// Waktu gempa dari API berupa ISO UTC; warga membaca jam WIB.
function quakeTimeWib(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Jakarta" }) + " WIB";
}

export function OsmImpactRadarMap({
  userCoords,
  volcanoes,
  selectedId,
  merapiLevel,
  focusedLevel,
  windDeg,
  onSelectVolcano,
  heightPx = 290,
  showKrbRingsForFocused = true,
  evacuationPins,
  earthquakePins,
  groundMovementPins,
  citizenPins,
  hideUserPin = false,
}: OsmImpactRadarMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const overlayGroupRef = useRef<L.LayerGroup | null>(null);
  const wmsLayerRef = useRef<L.TileLayer.WMS | null>(null);
  const boundsRef = useRef<L.LatLngBounds | null>(null);
  const [wmsEnabled, setWmsEnabled] = useState(false);

  // Inisialisasi instance peta jalur & wilayah interaktif tanpa teks merek peta eksternal
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [userCoords.lat, userCoords.lon],
      zoom: 11,
      zoomControl: true,
      scrollWheelZoom: false,
      attributionControl: false,
    });

    tileLayerRef.current = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 17,
    }).addTo(map);

    const overlays = L.layerGroup().addTo(map);
    mapRef.current = map;
    overlayGroupRef.current = overlays;

    return () => {
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      overlayGroupRef.current = null;
    };
  }, []);

  // Sinkronkan ukuran kontainer saat transisi layar / viewport mobile<->desktop
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const timer = window.setTimeout(() => {
      map.invalidateSize({ animate: false });
      if (boundsRef.current?.isValid()) {
        map.fitBounds(boundsRef.current, { padding: [34, 34], maxZoom: 12, animate: false });
      }
    }, 120);
    return () => window.clearTimeout(timer);
  }, [heightPx]);

  // Gambar ulang ring jarak, sektor KRB/abu, pin gunung & lokasi pengguna
  useEffect(() => {
    const map = mapRef.current;
    const group = overlayGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const bounds = L.latLngBounds([[userCoords.lat, userCoords.lon]]);
    const focused = volcanoes.find((v) => v.volcano.id === selectedId) || volcanoes[0];
    const krb1Km = focused ? Math.max(4, focused.volcano.krbRadiusKm) : 7;
    const krb2Km = Math.max(2.5, Math.round(krb1Km * 0.7));
    const krb3Km = Math.max(1.5, Math.round(krb1Km * 0.42));

    // 1. Jika tidak dalam mode Peta KRB detail, tampilkan ring jarak pengguna (10 & 25 km)
    if (!evacuationPins || evacuationPins.length === 0) {
      [10, 25].forEach((km) => {
        L.circle([userCoords.lat, userCoords.lon], {
          radius: km * 1000,
          color: "#0284C7",
          weight: 1.3,
          dashArray: "4 4",
          fillOpacity: 0.02,
          opacity: 0.45,
          interactive: false,
        }).addTo(group);
      });
    }

    // 2. Zona KRB bertingkat sesuai gunung fokus + sektor abu + marker gunung
    volcanoes.forEach((item, idx) => {
      const isFocused = item.volcano.id === (focused?.volcano.id || "");
      const isMerapi = item.volcano.id === "merapi";
      // Hanya level yang diketahui dari sumber resmi yang diberi warna; sisanya abu-abu netral.
      const lvl = isFocused && focusedLevel ? focusedLevel : isMerapi ? merapiLevel : 0;
      const pinColor = LEVEL_PIN_COLORS[lvl] || "#64748B";

      if (isFocused || !showKrbRingsForFocused) {
        [
          { km: krb1Km, color: "#D97706", fill: "#F59E0B", opacity: 0.1, dash: "5 4" },
          { km: krb2Km, color: "#EA580C", fill: "#FB923C", opacity: 0.14, dash: undefined },
          { km: krb3Km, color: "#DC2626", fill: "#EF4444", opacity: 0.2, dash: undefined },
        ].forEach((ring) => {
          L.circle([item.volcano.lat, item.volcano.lon], {
            radius: ring.km * 1000,
            color: ring.color,
            weight: 1.7,
            dashArray: ring.dash,
            fillColor: ring.fill,
            fillOpacity: ring.opacity,
            interactive: false,
          }).addTo(group);
        });

        // Sektor hembusan abu searah angin pada gunung fokus
        if (isFocused && windDeg !== null) {
          L.polygon(buildAshConePoints(item.volcano.lat, item.volcano.lon, windDeg, 14), {
            color: "#B45309",
            weight: 1.2,
            dashArray: "4 4",
            fillColor: "#F59E0B",
            fillOpacity: 0.18,
            interactive: false,
          }).addTo(group);
        }
      }

      if (isFocused) {
        L.polyline(
          [
            [userCoords.lat, userCoords.lon],
            [item.volcano.lat, item.volcano.lon],
          ],
          {
            color: "#F59E0B",
            weight: 2.2,
            dashArray: "6 5",
            opacity: 0.85,
            interactive: false,
          }
        ).addTo(group);
      }

      // Marker gunung dengan penempatan label radial non-overlapping terhadap pengguna & tetangga
      const shortName = item.volcano.name.replace("Gunung ", "");
      const visibleText = volcanoes.length > 1 ? shortName : `${shortName} (${item.distanceKm.toFixed(0)} km)`;
      // Arah dari user ke gunung = bearingDeg + 180°
      const toVolcanoDeg = (item.bearingDeg + 180) % 360;
      const toRad = (toVolcanoDeg * Math.PI) / 180;
      const dxOut = Math.sin(toRad);
      const dyOut = -Math.cos(toRad);
      // Offset label radial keluar & sedikit rotasi per indeks jika arah berdekatan (Sumbing vs Sindoro)
      const placeClass =
        idx % 2 === 1 && volcanoes.length > 1
          ? dxOut < 0
            ? "osm-pin-place--left"
            : "osm-pin-place--right"
          : dyOut < -0.2
            ? "osm-pin-place--top"
            : dyOut > 0.2
              ? "osm-pin-place--bottom"
              : dxOut < 0
                ? "osm-pin-place--left"
                : "osm-pin-place--right";

      const volcanoIcon = L.divIcon({
        className: "osm-volcano-divicon",
        html: `<div class="osm-pin-btn ${placeClass} ${isFocused ? "is-active" : ""}" style="--pin-bg:${pinColor}">
          <span class="osm-pin-dot" aria-hidden="true"></span>
          <span class="osm-pin-text">${visibleText}</span>
        </div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      const marker = L.marker([item.volcano.lat, item.volcano.lon], {
        icon: volcanoIcon,
        zIndexOffset: isFocused ? 500 : 120 + idx,
        title: `Fokus ${visibleText}`,
      }).addTo(group);

      marker.on("click", () => onSelectVolcano(item.volcano.id));
      bounds.extend([item.volcano.lat, item.volcano.lon]);
    });

    // 3. Pos evakuasi & rute keluar dari perimeter zona bahaya KRB
    evacuationPins?.forEach((pos) => {
      const dLat = pos.lat - userCoords.lat;
      const dLon = pos.lon - userCoords.lon;
      const evacPlaceClass =
        dLat >= 0
          ? "osm-evac-badge--top"
          : dLon < 0
            ? "osm-evac-badge--left"
            : "osm-evac-badge--bottom";
      const posIcon = L.divIcon({
        className: "osm-post-divicon",
        html: `<div class="osm-evac-badge ${evacPlaceClass}"><span class="osm-evac-dot" aria-hidden="true"></span><span>${pos.name}</span></div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
      L.marker([pos.lat, pos.lon], {
        icon: posIcon,
        zIndexOffset: 260,
        interactive: false,
        keyboard: false,
      }).addTo(group);

      // Gambar rute aman dari posisi pengguna jika pos terdekat ada di wilayah yang sama (<20 km), atau dari perimeter KRB
      const routeStart: [number, number] =
        pos.distanceKm <= 20 || (focused && focused.distanceKm <= 15)
          ? [userCoords.lat, userCoords.lon]
          : focused
            ? offsetLatLon(
                focused.volcano.lat,
                focused.volcano.lon,
                (Math.atan2(pos.lon - focused.volcano.lon, pos.lat - focused.volcano.lat) * 180) / Math.PI,
                3.2
              )
            : [userCoords.lat, userCoords.lon];

      L.polyline([routeStart, [pos.lat, pos.lon]], {
        color: "#127A43",
        weight: 3,
        dashArray: "6 4",
        opacity: 0.92,
        interactive: false,
      }).addTo(group);
      bounds.extend([pos.lat, pos.lon]);
    });

    // 4. Titik posisi pengguna ("Kamu")
    if (!hideUserPin) {
      const userIcon = L.divIcon({
        className: "osm-user-divicon",
        html: `<div class="osm-user-pin" title="${userCoords.label}">
          <span class="osm-user-pulse"></span>
          <span class="osm-user-chip">📍 Kamu</span>
        </div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
      L.marker([userCoords.lat, userCoords.lon], {
        icon: userIcon,
        zIndexOffset: 650,
        interactive: false,
        keyboard: false,
      }).addTo(group);
    }

    // 4d. Pin warga terkonfirmasi (untuk peta Admin Keselamatan Warga)
    citizenPins?.forEach((cp) => {
      const color =
        cp.status === "BUTUH_BANTUAN"
          ? "#B91C1C"
          : cp.status === "SIAGA_EVAKUASI"
            ? "#B45309"
            : "#15803D";
      const cm = L.circleMarker([cp.lat, cp.lon], {
        radius: cp.status === "BUTUH_BANTUAN" ? 9 : 7,
        color: "#FFFFFF",
        weight: 2,
        fillColor: color,
        fillOpacity: 0.92,
      }).addTo(group);
      // Nama/wilayah diketik warga: escape sebelum masuk HTML popup (cegah XSS di dasbor petugas)
      const safeLabel = escapeHtml(cp.label);
      cm.bindPopup(`<strong>${safeLabel}</strong><br/><small>Kondisi: ${cp.status.replace("_", " ")}</small>`);
      bounds.extend([cp.lat, cp.lon]);
    });

    // 4b. Titik kajian gempa bumi PVMBG & BMKG (jika memiliki koordinat) — tidak mengubah fitBounds lokal
    earthquakePins?.forEach((eq) => {
      if (typeof eq.lat !== "number" || typeof eq.lon !== "number") return;
      const depth = eq.depth_km ?? 30;
      const eqColor = depth < 60 ? "#DC2626" : depth <= 300 ? "#EA580C" : "#2563EB";
      const radius = eq.magnitude ? Math.min(13, Math.max(6, eq.magnitude * 1.6)) : 7;
      const cm = L.circleMarker([eq.lat, eq.lon], {
        radius,
        color: "#FFFFFF",
        weight: 2,
        fillColor: eqColor,
        fillOpacity: 0.85,
      }).addTo(group);
      cm.bindPopup(
        `<strong>${escapeHtml(eq.title)}</strong><br/>M ${escapeHtml(eq.magnitude ?? "-")} • Kedalaman ${escapeHtml(eq.depth_km ?? "-")} km<br/><small>${escapeHtml(quakeTimeWib(eq.occurred_at))} • ${escapeHtml(eq.source_attribution || "Sumber: MAGMA Indonesia, PVMBG")}</small>`
      );
    });

    // 4c. Titik kejadian Gerakan Tanah / Longsor PVMBG (/api/v2/ground-movement)
    groundMovementPins?.forEach((gm) => {
      if (typeof gm.lat !== "number" || typeof gm.lon !== "number") return;
      const cm = L.circleMarker([gm.lat, gm.lon], {
        radius: 6,
        color: "#FFFFFF",
        weight: 2,
        fillColor: "#9333EA",
        fillOpacity: 0.85,
      }).addTo(group);
      cm.bindPopup(
        `<strong>Gerakan Tanah: ${escapeHtml(gm.title)}</strong><br/><small>${escapeHtml(gm.city)}, ${escapeHtml(gm.province)} (${escapeHtml(gm.occurred_at)})</small><br/><small>Sumber: MAGMA Indonesia, PVMBG</small>`
      );
    });

    boundsRef.current = bounds;
    map.fitBounds(bounds, { padding: [48, 48], maxZoom: 12, animate: false });
  }, [userCoords, volcanoes, selectedId, merapiLevel, focusedLevel, windDeg, showKrbRingsForFocused, evacuationPins, earthquakePins, groundMovementPins, citizenPins, hideUserPin, onSelectVolcano]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (wmsEnabled) {
      if (!wmsLayerRef.current) {
        wmsLayerRef.current = L.tileLayer.wms(
          "https://vsi.esdm.go.id/data/api/public/geohazard/map-layer/wms",
          {
            layers: "stakeholder_pvmbg:Jabar_Zonasi",
            format: "image/png",
            transparent: true,
            version: "1.1.1",
            opacity: 0.55,
            attribution: "PVMBG ESDM",
          }
        );
      }
      wmsLayerRef.current.addTo(map);
    } else if (wmsLayerRef.current) {
      map.removeLayer(wmsLayerRef.current);
    }
  }, [wmsEnabled]);

  const handleRecenter = () => {
    const map = mapRef.current;
    if (map && boundsRef.current?.isValid()) {
      map.fitBounds(boundsRef.current, { padding: [48, 48], maxZoom: 12 });
    }
  };

  return (
    <div className="osm-radar-shell" aria-label="Peta zona bahaya KRB & rute evakuasi">
      <div className="osm-map-toolbar">
        <span className="osm-map-caption">Peta Jalur & Zona Bahaya KRB</span>
        <div className="osm-map-controls">
          <button
            type="button"
            className={`osm-ctrl-btn ${wmsEnabled ? "is-active" : ""}`}
            onClick={() => setWmsEnabled((v) => !v)}
            title="Aktifkan layer poligon geohazard resmi PVMBG (WMS)"
          >
            {wmsEnabled ? "Layer WMS: Aktif" : "Layer WMS PVMBG"}
          </button>
          <button type="button" className="osm-ctrl-btn" onClick={handleRecenter}>
            Pusatkan Peta
          </button>
        </div>
      </div>

      <div
        ref={containerRef}
        className="osm-map-canvas"
        style={{ height: `${heightPx}px` }}
      />

      <div className="osm-map-legend" aria-label="Legenda peta KRB">
        {(() => {
          const foc = volcanoes.find((v) => v.volcano.id === selectedId) || volcanoes[0];
          const r1 = foc ? Math.max(4, foc.volcano.krbRadiusKm) : 7;
          const r2 = Math.max(2.5, Math.round(r1 * 0.7));
          const r3 = Math.max(1.5, Math.round(r1 * 0.42));
          return (
            <>
              <span><i className="osm-leg-dot osm-leg-dot--krb3" /> KRB III ({r3} km)</span>
              <span><i className="osm-leg-dot osm-leg-dot--krb2" /> KRB II ({r2} km)</span>
              <span><i className="osm-leg-dot osm-leg-dot--krb1" /> KRB I ({r1} km)</span>
            </>
          );
        })()}
        <span><i className="osm-leg-dot osm-leg-dot--evac" /> Pos & Rute Aman</span>
        {!hideUserPin && <span><i className="osm-leg-dot osm-leg-dot--user" /> Posisi Kamu</span>}
        {earthquakePins && earthquakePins.some((e) => typeof e.lat === "number") && (
          <span><i className="osm-leg-dot osm-leg-dot--eq" /> Titik Gempa</span>
        )}
        {groundMovementPins && groundMovementPins.some((g) => typeof g.lat === "number") && (
          <span><i className="osm-leg-dot osm-leg-dot--gm" /> Gerakan Tanah</span>
        )}
        {citizenPins && citizenPins.length > 0 && (
          <>
            <span><i className="osm-leg-dot osm-leg-dot--cit-safe" /> Warga Aman</span>
            <span><i className="osm-leg-dot osm-leg-dot--cit-evac" /> Menuju Pos Evakuasi</span>
            <span><i className="osm-leg-dot osm-leg-dot--cit-help" /> Butuh Bantuan</span>
          </>
        )}
      </div>
    </div>
  );
}
