import { useState } from "react";
import type { ResponseSummary, TaskStatus } from "../types";

interface Props {
  response: ResponseSummary | null | undefined;
  onNotify: (msg: string) => void;
}

const STATUS_LABEL: Record<TaskStatus, string> = {
  TODO: "Belum",
  DOING: "Berjalan",
  DONE: "Selesai",
};
const NEXT_STATUS: Record<TaskStatus, TaskStatus> = { TODO: "DOING", DOING: "DONE", DONE: "TODO" };

async function call(method: string, url: string, body?: unknown): Promise<string | null> {
  try {
    const res = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.ok) return null;
    const err = (await res.json().catch(() => ({}))) as { detail?: string };
    return err.detail || "Permintaan gagal.";
  } catch {
    return "Server tidak dapat dihubungi. Periksa koneksi lalu coba lagi.";
  }
}

function fmtSeconds(sec: number | null): string {
  if (sec === null) return "-";
  if (sec < 60) return `${Math.round(sec)} detik`;
  return `${Math.round(sec / 60)} menit`;
}

/** Rekap konfirmasi penerimaan + pelacak tugas mitigasi (halaman admin).
 *  Data datang dari dashboard.response; pembaruan realtime lewat SSE yang sudah ada. */
export function ResponsePanel({ response, onNotify }: Props) {
  const [title, setTitle] = useState("");
  const [assignee, setAssignee] = useState("");
  const [recipientId, setRecipientId] = useState("");
  const [busy, setBusy] = useState(false);

  const ack = response?.latest_ack ?? null;
  const tasks = response?.tasks ?? [];
  const recipients = response?.recipients ?? [];

  const run = async (fn: () => Promise<string | null>, okMsg: string) => {
    setBusy(true);
    const err = await fn();
    setBusy(false);
    onNotify(err ?? okMsg);
    return err === null;
  };

  const submitTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 3) {
      onNotify("Isi judul tugas minimal 3 karakter.");
      return;
    }
    const ok = await run(
      () => call("POST", "/api/tasks", { title, assignee, event_id: ack?.event_id ?? null }),
      "Tugas ditambahkan"
    );
    if (ok) {
      setTitle("");
      setAssignee("");
    }
  };

  const confirmFor = async () => {
    if (!ack || !recipientId) {
      onNotify("Pilih penerima yang akan dikonfirmasi.");
      return;
    }
    await run(
      () => call("POST", `/api/events/${encodeURIComponent(ack.event_id)}/ack`, { recipient_id: recipientId, channel: "petugas" }),
      "Konfirmasi tercatat"
    );
  };

  return (
    <section className="admin-card admin-posts-card" aria-label="Konfirmasi penerimaan dan pelacak tugas mitigasi">
      <div className="admin-card-header">
        <div>
          <h2 className="admin-card-title">Konfirmasi &amp; Tindak Lanjut Mitigasi</h2>
          <p className="admin-card-sub">
            Rekap penerimaan informasi resmi dan progres tugas mitigasi lokal. Bukan pengganti arahan BPBD/PVMBG.
          </p>
        </div>
      </div>

      {!ack ? (
        <p className="admin-meta-note">Belum ada peringatan yang perlu dikonfirmasi.</p>
      ) : (
        <>
          <p className="admin-meta-note">{ack.event_message}</p>
          <div className="admin-event-row" role="status">
            <strong>
              {ack.acked} / {ack.recipients_total} terkonfirmasi ({Math.round(ack.ack_rate * 100)}%)
            </strong>
            <span className="admin-meta-note">Median waktu konfirmasi: {fmtSeconds(ack.median_ack_seconds)}</span>
          </div>
          <progress value={ack.acked} max={Math.max(1, ack.recipients_total)} aria-label="Rasio konfirmasi" style={{ width: "100%" }} />
          <div className="admin-add-post-form">
            <select className="admin-select" value={recipientId} onChange={(e) => setRecipientId(e.target.value)} aria-label="Penerima belum konfirmasi">
              <option value="">Belum konfirmasi ({ack.pending.length})</option>
              {ack.pending.map((r) => (
                <option key={r.recipient_id} value={r.recipient_id}>
                  {r.name} — {r.area}
                </option>
              ))}
            </select>
            <button type="button" className="admin-btn is-active" disabled={busy} onClick={() => void confirmFor()}>
              Catat konfirmasi
            </button>
          </div>
        </>
      )}

      <h3 className="admin-label" style={{ marginTop: "12px" }}>
        Tugas mitigasi: {response?.tasks_done ?? 0} / {response?.tasks_total ?? 0} selesai
      </h3>
      <form className="admin-add-post-form" onSubmit={(e) => void submitTask(e)} aria-label="Form tambah tugas mitigasi">
        <input className="admin-input" placeholder="Judul tugas" value={title} onChange={(e) => setTitle(e.target.value)} />
        <input className="admin-input" placeholder="Penanggung jawab" value={assignee} onChange={(e) => setAssignee(e.target.value)} list="recipient-names" />
        <datalist id="recipient-names">
          {recipients.map((r) => (
            <option key={r.recipient_id} value={r.name} />
          ))}
        </datalist>
        <button type="submit" className="admin-btn is-active" disabled={busy}>
          Tambah tugas
        </button>
      </form>
      <div className="admin-device-list">
        {tasks.length === 0 && <p className="admin-meta-note">Belum ada tugas.</p>}
        {tasks.map((t) => (
          <div key={t.task_id} className="admin-device-item">
            <div>
              <strong>{t.title}</strong>
              <div className="admin-meta-note">
                {t.assignee || "Belum ditugaskan"} · {STATUS_LABEL[t.status]}
              </div>
            </div>
            <div className="admin-row-actions">
              <button
                type="button"
                className="admin-btn"
                disabled={busy}
                onClick={() => void run(() => call("PATCH", `/api/tasks/${t.task_id}`, { status: NEXT_STATUS[t.status] }), "Status tugas diperbarui")}
              >
                {STATUS_LABEL[NEXT_STATUS[t.status]]}
              </button>
              <button
                type="button"
                className="admin-del-btn"
                disabled={busy}
                aria-label={`Hapus tugas ${t.title}`}
                onClick={() => void run(() => call("DELETE", `/api/tasks/${t.task_id}`), "Tugas dihapus")}
              >
                Hapus
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
