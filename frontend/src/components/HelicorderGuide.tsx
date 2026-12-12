/** Panduan bergambar membaca seismogram helicorder untuk warga awam (bukan data, hanya contoh bentuk garis). */
function Sample({ kind }: { kind: "tenang" | "ramai" | "kuat" }) {
  const rows = [10, 22, 34, 46];
  const line = (y: number, i: number) => {
    let d = `M4 ${y}`;
    for (let x = 4; x <= 116; x += 4) {
      const amp =
        kind === "tenang" ? 0.6 : kind === "ramai" ? 2.5 + ((x * 7 + i * 13) % 5) : i === 2 && x > 40 && x < 70 ? 9 : 0.6;
      d += ` L${x} ${y + (x % 8 === 0 ? amp : -amp)}`;
    }
    return d;
  };
  return (
    <svg viewBox="0 0 120 56" width="120" height="56" aria-hidden="true">
      <rect x="0" y="0" width="120" height="56" rx="6" fill="#fff" stroke="#cbd5e1" />
      {rows.map((y, i) => (
        <path key={y} d={line(y, i)} stroke="#1d4ed8" strokeWidth="1" fill="none" />
      ))}
    </svg>
  );
}

export function HelicorderGuide({ trendHeadline }: { trendHeadline?: string }) {
  return (
    <div className="heli-guide" role="note" aria-label="Cara membaca gambar seismogram">
      <p className="heli-guide-title">Cara membaca gambar getaran ini</p>
      <ul className="heli-guide-list">
        <li>
          <Sample kind="tenang" />
          <span>
            <strong>Garis tipis dan rata</strong>: getaran kecil, gunung relatif tenang.
          </span>
        </li>
        <li>
          <Sample kind="ramai" />
          <span>
            <strong>Garis tebal dan rapat</strong>: banyak getaran (gempa kecil, guguran), atau gangguan seperti angin,
            hujan, dan pendaki di dekat alat.
          </span>
        </li>
        <li>
          <Sample kind="kuat" />
          <span>
            <strong>Satu coretan sangat lebar</strong>: getaran kuat, misalnya gempa atau letusan. Cek kabar resmi PVMBG.
          </span>
        </li>
      </ul>
      <p className="heli-guide-note">
        <strong>Bagian putih kosong</strong> = jam yang belum terekam atau belum dikirim, <strong>bukan</strong> tanda
        gunung tenang.
      </p>
      {trendHeadline && (
        <p className="heli-guide-trend">
          <strong>Kesimpulan dari laporan harian PVMBG:</strong> {trendHeadline}
        </p>
      )}
      <p className="heli-guide-note">
        Tiap baris = 30 menit, dibaca dari atas ke bawah; jam di kiri dalam UTC (WIB = UTC+7). Gambar ini tidak bisa
        dipakai sendirian untuk menilai bahaya: status dan rekomendasi PVMBG di halaman Ringkasan yang menentukan.
      </p>
    </div>
  );
}
