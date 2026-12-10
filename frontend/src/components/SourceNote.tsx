import type { CurrentState } from "../types";

interface Props {
  state: CurrentState;
}

function fmt(iso: string): string {
  return new Date(iso).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Jakarta",
  });
}

/** Atribusi wajib (Ketentuan Teknis §8.1): sumber, waktu terbit/pembaruan, dan
 *  keterangan bahwa aplikasi bukan kanal peringatan resmi PVMBG. */
export function SourceNote({ state }: Props) {
  const isSim = state.mode === "SIMULATION";
  return (
    <div className="source-note">
      {isSim ? (
        <p>
          <strong>Mode SIMULASI:</strong> data latihan, bukan data resmi.
        </p>
      ) : (
        <p>
          <strong>Sumber:</strong> MAGMA Indonesia, PVMBG · Diterbitkan {fmt(state.observed_at)} WIB · Diperbarui{" "}
          {fmt(state.fetched_at)} WIB
          {state.is_stale && <strong> · Data terakhir diperbarui {state.stale_minutes} menit lalu (belum ada pembaruan)</strong>}
        </p>
      )}
      <p>
        Aplikasi ini <strong>bukan kanal peringatan resmi PVMBG</strong>. Keputusan evakuasi mengikuti PVMBG, BNPB, dan
        BPBD setempat.
      </p>
    </div>
  );
}
