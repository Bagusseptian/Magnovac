import type {
  DeviceItem,
  EarthquakeItem,
  GeohazardMyLocation,
  GroundMovementItem,
  ParameterSet,
} from "../types";
import { OsmImpactRadarMap } from "./OsmImpactRadarMap";
import {
  buildLocationAwareEvacuationPlan,
  type Coordinates,
  type NearbyVolcanoEvaluation,
} from "../utils/volcanoGeo";

interface Props {
  parameterSet: ParameterSet;
  confirmedLevel: number;
  devices: DeviceItem[];
  compact?: boolean;
  userDistanceKm?: number;
  userBearing?: string;
  userLabel?: string;
  userCoords?: Coordinates;
  focusedEval?: NearbyVolcanoEvaluation;
  earthquakePins?: EarthquakeItem[];
  groundMovementPins?: GroundMovementItem[];
  myLocGeohazard?: GeohazardMyLocation | null;
  /** Arah angin gunung fokus (null = belum ada data resmi/model). Default: parameter Merapi. */
  windDeg?: number | null;
  windLabel?: string;
}

export function KrbEvacuationMap({
  parameterSet,
  confirmedLevel,
  devices,
  compact = false,
  userDistanceKm,
  userBearing,
  userLabel,
  userCoords,
  focusedEval,
  earthquakePins,
  groundMovementPins,
  myLocGeohazard,
  windDeg: windDegProp,
  windLabel: windLabelProp,
}: Props) {
  const windDeg = windDegProp !== undefined ? windDegProp : parameterSet.wind_direction_deg ?? null;
  const windLabel = windLabelProp ?? parameterSet.wind_direction_label;
  const isMerapiFocus = !focusedEval || focusedEval.volcano.id === "merapi";
  // Konversi arah mata angin ke koordinat SVG (0 deg = Utara / atas = -90 deg di trigonometri)
  const windRad = (((windDeg ?? 0) - 90) * Math.PI) / 180;
  const coneSpan = 0.42;
  const cx = 180;
  const cy = 128;
  const ashR = 112;
  const x1 = cx + Math.cos(windRad - coneSpan) * ashR;
  const y1 = cy + Math.sin(windRad - coneSpan) * ashR;
  const x2 = cx + Math.cos(windRad + coneSpan) * ashR;
  const y2 = cy + Math.sin(windRad + coneSpan) * ashR;

  const activeZone =
    parameterSet.hazard_zones.find((z) => z.level === confirmedLevel) ||
    parameterSet.hazard_zones[0];

  const localizedPlan =
    userCoords && focusedEval
      ? buildLocationAwareEvacuationPlan(
          userCoords,
          focusedEval,
          parameterSet.evacuation_posts,
          parameterSet.shelter_zones || []
        )
      : null;

  const firstPost = localizedPlan
    ? {
        name: localizedPlan.posts[0]?.name || "Pos Aman",
        distance_km: localizedPlan.posts[0]?.distanceKm ?? 5,
        route: localizedPlan.posts[0]?.route || "Jalur aman utama",
        capacity: localizedPlan.posts[0]?.capacity ?? 450,
      }
    : parameterSet.evacuation_posts[0];
  const secondPost = localizedPlan
    ? localizedPlan.posts[1]
      ? {
          name: localizedPlan.posts[1].name,
          distance_km: localizedPlan.posts[1].distanceKm,
          route: localizedPlan.posts[1].route,
          capacity: localizedPlan.posts[1].capacity,
        }
      : undefined
    : parameterSet.evacuation_posts[1];

  const activeShelters = localizedPlan
    ? localizedPlan.shelters
    : parameterSet.shelter_zones || [];

  return (
    <section className="panel" aria-label="Peta zona Kawasan Rawan Bencana dan rute evakuasi">
      <div className="panel-title-row">
        <div>
          <h3 className="panel-heading" style={{ marginBottom: "2px" }}>
            Zona KRB dan rute evakuasi
          </h3>
          <p className="panel-subtitle">
            Peta zona KRB I–III, arah sebaran abu, posisi Anda, pos evakuasi terdekat, dan saran zona berlindung.
          </p>
        </div>
      </div>

      {userCoords && focusedEval ? (
        <OsmImpactRadarMap
          userCoords={userCoords}
          volcanoes={[focusedEval]}
          selectedId={focusedEval.volcano.id}
          merapiLevel={confirmedLevel}
          focusedLevel={confirmedLevel}
          windDeg={windDeg}
          onSelectVolcano={() => {}}
          heightPx={compact ? 220 : 390}
          showKrbRingsForFocused
          evacuationPins={(localizedPlan?.posts || []).map((post) => ({
            name: post.name,
            lat: post.lat,
            lon: post.lon,
            distanceKm: post.distanceKm,
            capacity: post.capacity,
          }))}
          earthquakePins={earthquakePins}
          groundMovementPins={groundMovementPins}
        />
      ) : (
      <div className="krb-map-frame">
        <svg
          viewBox="0 0 360 256"
          width="100%"
          height={compact ? "190" : "238"}
          role="img"
          aria-label={`Peta KRB ${parameterSet.volcano_name}: arah angin ke ${windDeg === null ? "belum diketahui" : windLabel}, radius zona aktif ${activeZone?.radius_km ?? 0} kilometer menuju titik kumpul ${firstPost?.name ?? "pos aman"}`}
        >
          {/* Latar peta topografi terang */}
          <rect width="360" height="256" rx="14" fill="#EFF3F9" />

          {/* Garis koordinat sektor halus */}
          <line x1="180" y1="8" x2="180" y2="248" stroke="#D2DCEB" strokeWidth="1" strokeDasharray="3 4" />
          <line x1="12" y1="128" x2="348" y2="128" stroke="#D2DCEB" strokeWidth="1" strokeDasharray="3 4" />
          <text x="180" y="18" textAnchor="middle" fontSize="10" fontWeight="700" fill="#4C5870">
            U
          </text>
          <text x="180" y="246" textAnchor="middle" fontSize="10" fontWeight="700" fill="#4C5870">
            S
          </text>
          <text x="344" y="124" textAnchor="end" fontSize="10" fontWeight="700" fill="#4C5870">
            T
          </text>
          <text x="16" y="124" textAnchor="start" fontSize="10" fontWeight="700" fill="#4C5870">
            B
          </text>

          {/* Zona KRB I (luar, kuning 7 km), KRB II (tengah, oranye 5 km), KRB III (dalam, merah 3 km) */}
          <circle
            cx={cx}
            cy={cy}
            r="96"
            fill="rgba(224, 176, 0, 0.14)"
            stroke="#B88600"
            strokeWidth={confirmedLevel === 4 ? "2.4" : "1.4"}
            strokeDasharray="6 4"
          />
          <circle
            cx={cx}
            cy={cy}
            r="68"
            fill="rgba(232, 114, 12, 0.18)"
            stroke="#C25900"
            strokeWidth={confirmedLevel === 3 ? "2.6" : "1.5"}
          />
          <circle
            cx={cx}
            cy={cy}
            r="40"
            fill="rgba(198, 40, 40, 0.22)"
            stroke="#C62828"
            strokeWidth={confirmedLevel >= 2 ? "2.4" : "1.6"}
          />

          {/* Sektor Arah Angin & Sebaran Abu */}
          {windDeg !== null && (
            <path
              d={`M ${cx} ${cy} L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${ashR} ${ashR} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z`}
              fill="rgba(76, 88, 112, 0.24)"
              stroke="#4C5870"
              strokeWidth="1.2"
              strokeDasharray="3 3"
            />
          )}

          {/* Jalur Evakuasi Aman ke Selatan & Barat Daya (keluar dari KRB) */}
          <path
            d="M 164 164 Q 145 198 112 224"
            fill="none"
            stroke="#1B569E"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <path
            d="M 192 168 Q 222 198 274 220"
            fill="none"
            stroke="#167B48"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeDasharray="6 4"
          />

          {/* Titik Kumpul Aman */}
          <rect x="96" y="216" width="16" height="16" rx="4" fill="#1B569E" stroke="#FFFFFF" strokeWidth="2" />
          <text x="88" y="242" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#132B57">
            Pos 1 (Aman)
          </text>

          <rect x="268" y="212" width="16" height="16" rx="4" fill="#167B48" stroke="#FFFFFF" strokeWidth="2" />
          <text x="278" y="242" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#132B57">
            Pos 2 (Aman)
          </text>

          {/* Titik Perangkat IoT Dusun */}
          {devices.slice(0, 2).map((dev, idx) => {
            const dx = idx === 0 ? 142 : 216;
            const dy = idx === 0 ? 182 : 178;
            const isOnline = dev.status === "ONLINE";
            return (
              <g key={dev.device_id}>
                <circle
                  cx={dx}
                  cy={dy}
                  r="6"
                  fill={isOnline ? "#167B48" : "#C62828"}
                  stroke="#FFFFFF"
                  strokeWidth="2"
                />
                <text x={dx} y={dy - 9} textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#132B57">
                  {dev.device_id.replace("esp32-", "")}
                </text>
              </g>
            );
          })}

          {/* Puncak Gunung Api di Pusat */}
          <polygon points="180,108 197,138 163,138" fill="#132B57" stroke="#FFFFFF" strokeWidth="2" />
          <circle cx="180" cy="114" r="3.5" fill={confirmedLevel >= 3 ? "#FF6A2B" : "#F7B917"} />

          {/* Label Zona KRB */}
          <text x="180" y="96" textAnchor="middle" fontSize="9" fontWeight="800" fill="#9E1C1C">
            KRB III (3 km)
          </text>
          <text x="180" y="69" textAnchor="middle" fontSize="9" fontWeight="800" fill="#8C4300">
            KRB II (5 km)
          </text>
          <text x="180" y="42" textAnchor="middle" fontSize="9" fontWeight="800" fill="#6E5200">
            KRB I (7 km)
          </text>
        </svg>
      </div>
      )}

      {!compact && activeShelters.length > 0 && (
        <div className="shelter-advice-box" aria-label="Saran zona berlindung">
          <strong className="shelter-advice-heading">Saran Zona Berlindung & Area Aman</strong>
          <div className="shelter-advice-list">
            {activeShelters.map((sz) => (
              <div key={sz.name} className="shelter-advice-item">
                <div className="shelter-advice-top">
                  <strong>{sz.name}</strong>
                  <span className="shelter-advice-badge">
                    {sz.sector} • &gt; {sz.min_distance_km} km
                  </span>
                </div>
                <p className="shelter-advice-notes">{sz.notes}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {!compact && myLocGeohazard?.data?.data && (
        <div className="geohazard-polygon-box" role="region" aria-label="Status Poligon Geohazard PVMBG">
          <div className="shelter-advice-heading">
            Status Poligon Lokasi Anda (Geospatial PVMBG)
          </div>
          <p className="prose-block" style={{ fontSize: "0.84rem" }}>
            Wilayah resmi:{" "}
            <strong>
              {myLocGeohazard.data.data.kab_kota || "-"}, {myLocGeohazard.data.data.provinsi || "-"}
            </strong>
            {myLocGeohazard.data.data.volcano?.namobj
              ? ` • Zona KRB Poligon ${myLocGeohazard.data.data.volcano.namobj}: ${myLocGeohazard.data.data.volcano.remark || "Terdaftar dalam KRB"}`
              : " • Koordinat di luar poligon KRB langsung."}
            {myLocGeohazard.data.data.ground_movement?.unsur
              ? ` • Kerentanan Gerakan Tanah: ${myLocGeohazard.data.data.ground_movement.unsur}`
              : ""}
          </p>
          <span className="magma-attrib-note">
            Sumber: MAGMA Indonesia, PVMBG{myLocGeohazard.fetched_at ? ` • Diperbarui ${new Date(myLocGeohazard.fetched_at).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Jakarta" })} WIB` : ""}
          </span>
        </div>
      )}

      {!compact && (
        <table className="data-table" style={{ marginTop: "10px" }}>
          <tbody>
            {typeof userDistanceKm === "number" && (
              <tr>
                <th scope="row">Posisi Anda</th>
                <td>
                  <strong>{userDistanceKm.toFixed(1)} km</strong> arah {userBearing || "Selatan"} ({userLabel || "Koordinat aktif"}) —{" "}
                  {userDistanceKm <= (activeZone?.radius_km || 0)
                    ? "Di dalam radius bahaya aktif — ikuti rute pos aman"
                    : userDistanceKm <= 7
                      ? "Di area KRB I/II — tetap waspada abu & lahar"
                      : "Di luar zona bahaya langsung"}
                </td>
              </tr>
            )}
            <tr>
              <th scope="row">Arah angin & abu</th>
              <td>
                {windDeg === null
                  ? "Belum tersedia dari sumber resmi"
                  : `${windLabel} (${Math.round(windDeg)}°)${isMerapiFocus ? ` — ${parameterSet.ash_dispersion_sectors.join(", ")}` : ""}`}
              </td>
            </tr>
            {firstPost && (
              <tr>
                <th scope="row">Rute utama Pos 1</th>
                <td>
                  <strong>{firstPost.name}</strong> ({firstPost.distance_km} km, kapasitas {firstPost.capacity}) — {firstPost.route}
                </td>
              </tr>
            )}
            {secondPost && (
              <tr>
                <th scope="row">Rute alternatif Pos 2</th>
                <td>
                  <strong>{secondPost.name}</strong> ({secondPost.distance_km} km, kapasitas {secondPost.capacity}) — {secondPost.route}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}
    </section>
  );
}
