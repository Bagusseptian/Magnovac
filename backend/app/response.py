"""Acknowledgement (konfirmasi penerimaan) dan Mitigation Tracker.

Modul mandiri supaya perubahan di file lain minimal:
- Tabel ORM memakai Base yang sama, sehingga dibuat otomatis oleh init_db().
- Router dipasang dari main.py; main.py mengisi broadcaster agar SSE ikut diperbarui.
- Semua data membawa `mode` (LIVE / SIMULATION) agar data simulasi tidak tercampur data nyata.
"""

from __future__ import annotations

import statistics
import uuid
from datetime import datetime, timezone
from typing import Awaitable, Callable, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import DateTime, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.config import get_settings
from app.database import get_db
from app.models import Base, DataMode, EventRow, SystemSettingRow, utc_now

settings = get_settings()

# Jenis event yang dianggap "informasi/peringatan resmi" dan perlu dikonfirmasi.
ALERT_EVENT_TYPES = ("LEVEL_CONFIRMED", "IOT_TEST")

RecipientRole = Literal["warga", "petugas", "relawan", "sekolah"]
TaskStatus = Literal["TODO", "DOING", "DONE"]


# ---------------------------------------------------------------- ORM tables
class RecipientRow(Base):
    __tablename__ = "recipients"

    recipient_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    volcano_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    role: Mapped[str] = mapped_column(String(20), nullable=False, default="warga")
    area: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class AckRow(Base):
    __tablename__ = "acknowledgements"
    __table_args__ = (UniqueConstraint("event_id", "recipient_id", name="uq_ack_event_recipient"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    event_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    recipient_id: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    channel: Mapped[str] = mapped_column(String(20), nullable=False, default="web")
    mode: Mapped[str] = mapped_column(String(20), nullable=False)
    acked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class TaskRow(Base):
    __tablename__ = "mitigation_tasks"

    task_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    volcano_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    event_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    mode: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    assignee: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    due_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    status: Mapped[str] = mapped_column(String(10), nullable=False, default="TODO")
    note: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


# ------------------------------------------------------------ Pydantic schema
class RecipientIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    role: RecipientRole = "warga"
    area: str = Field(default="", max_length=120)
    volcano_id: Optional[str] = None


class RecipientOut(BaseModel):
    recipient_id: str
    volcano_id: str
    name: str
    role: str
    area: str


class AckIn(BaseModel):
    recipient_id: str
    channel: Literal["web", "mqtt", "petugas"] = "web"


class AckSummary(BaseModel):
    event_id: str
    event_message: str
    issued_at: datetime
    recipients_total: int
    acked: int
    ack_rate: float
    median_ack_seconds: Optional[float] = None
    pending: list[RecipientOut] = []
    acked_recipients: list[RecipientOut] = []


class TaskIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    assignee: str = Field(default="", max_length=120)
    due_at: Optional[datetime] = None
    event_id: Optional[str] = None
    note: str = Field(default="", max_length=1000)
    volcano_id: Optional[str] = None


class TaskPatch(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=200)
    assignee: Optional[str] = Field(default=None, max_length=120)
    due_at: Optional[datetime] = None
    status: Optional[TaskStatus] = None
    note: Optional[str] = Field(default=None, max_length=1000)


class TaskItem(BaseModel):
    task_id: str
    volcano_id: str
    event_id: Optional[str]
    mode: DataMode
    title: str
    assignee: str
    due_at: Optional[datetime]
    status: TaskStatus
    note: str
    updated_at: datetime


class ResponseSummary(BaseModel):
    """Ringkasan kecil yang ikut dikirim di /api/dashboard (dan SSE)."""

    latest_ack: Optional[AckSummary] = None
    tasks_total: int = 0
    tasks_done: int = 0
    tasks: list[TaskItem] = []
    recipients: list[RecipientOut] = []


# ------------------------------------------------------------------ helpers
def _ensure_utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


def _active_mode(db: Session) -> DataMode:
    row = db.query(SystemSettingRow).filter(SystemSettingRow.key == "active_mode").first()
    if row and row.value in (DataMode.LIVE.value, DataMode.SIMULATION.value):
        return DataMode(row.value)
    return DataMode.SIMULATION


def _recipient_out(r: RecipientRow) -> RecipientOut:
    return RecipientOut(
        recipient_id=r.recipient_id, volcano_id=r.volcano_id, name=r.name, role=r.role, area=r.area
    )


def _task_item(t: TaskRow) -> TaskItem:
    return TaskItem(
        task_id=t.task_id,
        volcano_id=t.volcano_id,
        event_id=t.event_id,
        mode=DataMode(t.mode),
        title=t.title,
        assignee=t.assignee,
        due_at=_ensure_utc(t.due_at) if t.due_at else None,
        status=t.status,  # type: ignore[arg-type]
        note=t.note,
        updated_at=_ensure_utc(t.updated_at),
    )


def build_ack_summary(db: Session, event: EventRow) -> AckSummary:
    recipients = (
        db.query(RecipientRow)
        .filter(RecipientRow.volcano_id == event.volcano_id)
        .order_by(RecipientRow.name.asc())
        .all()
    )
    acks = {a.recipient_id: a for a in db.query(AckRow).filter(AckRow.event_id == event.event_id).all()}
    issued = _ensure_utc(event.issued_at)

    acked_list = [r for r in recipients if r.recipient_id in acks]
    pending_list = [r for r in recipients if r.recipient_id not in acks]
    durations = [
        max(0.0, (_ensure_utc(acks[r.recipient_id].acked_at) - issued).total_seconds()) for r in acked_list
    ]
    total = len(recipients)
    return AckSummary(
        event_id=event.event_id,
        event_message=event.message,
        issued_at=issued,
        recipients_total=total,
        acked=len(acked_list),
        ack_rate=round(len(acked_list) / total, 4) if total else 0.0,
        median_ack_seconds=round(statistics.median(durations), 1) if durations else None,
        pending=[_recipient_out(r) for r in pending_list],
        acked_recipients=[_recipient_out(r) for r in acked_list],
    )


def build_response_summary(db: Session, mode: Optional[DataMode] = None) -> ResponseSummary:
    mode = mode or _active_mode(db)
    latest = (
        db.query(EventRow)
        .filter(EventRow.mode == mode.value, EventRow.event_type.in_(ALERT_EVENT_TYPES))
        .order_by(EventRow.issued_at.desc())
        .first()
    )
    tasks = (
        db.query(TaskRow)
        .filter(TaskRow.mode == mode.value)
        .order_by(TaskRow.updated_at.desc())
        .limit(100)
        .all()
    )
    recipients = db.query(RecipientRow).order_by(RecipientRow.name.asc()).all()
    return ResponseSummary(
        latest_ack=build_ack_summary(db, latest) if latest else None,
        tasks_total=len(tasks),
        tasks_done=sum(1 for t in tasks if t.status == "DONE"),
        tasks=[_task_item(t) for t in tasks],
        recipients=[_recipient_out(r) for r in recipients],
    )


def seed_demo_recipients(db: Session) -> None:
    """Contoh penerima agar demo tidak kosong. Dilabeli '(contoh data)'."""
    if db.query(RecipientRow).count() > 0:
        return
    samples = [
        ("Ibu Sari (contoh data)", "warga", "Dusun Kaliadem"),
        ("Pak Budi (contoh data)", "warga", "Dusun Petung"),
        ("Rina (contoh data)", "relawan", "Posko Kaliurang"),
        ("Petugas BPBD (contoh data)", "petugas", "BPBD Kabupaten"),
    ]
    for name, role, area in samples:
        db.add(
            RecipientRow(
                recipient_id=f"rcp-{uuid.uuid4().hex[:8]}",
                volcano_id=settings.default_volcano_id,
                name=name,
                role=role,
                area=area,
            )
        )
    db.commit()


# ------------------------------------------------------------------- router
router = APIRouter(prefix="/api", tags=["respons-lokal"])

# Diisi oleh main.py agar perubahan di sini memicu pembaruan SSE.
_broadcaster: Optional[Callable[[], Awaitable[None]]] = None


def set_broadcaster(fn: Callable[[], Awaitable[None]]) -> None:
    global _broadcaster
    _broadcaster = fn


async def _notify() -> None:
    if _broadcaster is not None:
        await _broadcaster()


@router.get("/recipients", response_model=list[RecipientOut])
def list_recipients(db: Session = Depends(get_db)) -> list[RecipientOut]:
    rows = db.query(RecipientRow).order_by(RecipientRow.name.asc()).all()
    return [_recipient_out(r) for r in rows]


@router.post("/recipients", response_model=RecipientOut, status_code=201)
async def create_recipient(req: RecipientIn, db: Session = Depends(get_db)) -> RecipientOut:
    row = RecipientRow(
        recipient_id=f"rcp-{uuid.uuid4().hex[:8]}",
        volcano_id=req.volcano_id or settings.default_volcano_id,
        name=req.name.strip(),
        role=req.role,
        area=req.area.strip(),
    )
    db.add(row)
    db.commit()
    await _notify()
    return _recipient_out(row)


@router.delete("/recipients/{recipient_id}", status_code=204)
async def delete_recipient(recipient_id: str, db: Session = Depends(get_db)) -> None:
    row = db.query(RecipientRow).filter(RecipientRow.recipient_id == recipient_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Penerima tidak ditemukan.")
    db.query(AckRow).filter(AckRow.recipient_id == recipient_id).delete()
    db.delete(row)
    db.commit()
    await _notify()


@router.post("/events/{event_id}/ack", response_model=AckSummary)
async def acknowledge_event(event_id: str, req: AckIn, db: Session = Depends(get_db)) -> AckSummary:
    event = db.query(EventRow).filter(EventRow.event_id == event_id).first()
    if not event:
        raise HTTPException(status_code=404, detail="Event tidak ditemukan.")
    recipient = db.query(RecipientRow).filter(RecipientRow.recipient_id == req.recipient_id).first()
    if not recipient:
        raise HTTPException(status_code=404, detail="Penerima tidak ditemukan.")

    already = (
        db.query(AckRow)
        .filter(AckRow.event_id == event_id, AckRow.recipient_id == req.recipient_id)
        .first()
    )
    if not already:  # idempoten: menekan dua kali tidak menggandakan
        db.add(AckRow(event_id=event_id, recipient_id=req.recipient_id, channel=req.channel, mode=event.mode))
        db.commit()
        await _notify()
    return build_ack_summary(db, event)


@router.get("/events/{event_id}/acks", response_model=AckSummary)
def get_event_acks(event_id: str, db: Session = Depends(get_db)) -> AckSummary:
    event = db.query(EventRow).filter(EventRow.event_id == event_id).first()
    if not event:
        raise HTTPException(status_code=404, detail="Event tidak ditemukan.")
    return build_ack_summary(db, event)


@router.get("/tasks", response_model=list[TaskItem])
def list_tasks(
    status: Optional[TaskStatus] = None,
    assignee: Optional[str] = None,
    db: Session = Depends(get_db),
) -> list[TaskItem]:
    q = db.query(TaskRow).filter(TaskRow.mode == _active_mode(db).value)
    if status:
        q = q.filter(TaskRow.status == status)
    if assignee:
        q = q.filter(TaskRow.assignee == assignee)
    return [_task_item(t) for t in q.order_by(TaskRow.updated_at.desc()).all()]


@router.post("/tasks", response_model=TaskItem, status_code=201)
async def create_task(req: TaskIn, db: Session = Depends(get_db)) -> TaskItem:
    now = utc_now()
    row = TaskRow(
        task_id=f"tsk-{uuid.uuid4().hex[:8]}",
        volcano_id=req.volcano_id or settings.default_volcano_id,
        event_id=req.event_id,
        mode=_active_mode(db).value,
        title=req.title.strip(),
        assignee=req.assignee.strip(),
        due_at=req.due_at,
        status="TODO",
        note=req.note.strip(),
        created_at=now,
        updated_at=now,
    )
    db.add(row)
    db.commit()
    await _notify()
    return _task_item(row)


@router.patch("/tasks/{task_id}", response_model=TaskItem)
async def update_task(task_id: str, req: TaskPatch, db: Session = Depends(get_db)) -> TaskItem:
    row = db.query(TaskRow).filter(TaskRow.task_id == task_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Tugas tidak ditemukan.")
    data = req.model_dump(exclude_unset=True)
    for key, value in data.items():
        setattr(row, key, value.strip() if isinstance(value, str) else value)
    row.updated_at = utc_now()
    db.commit()
    await _notify()
    return _task_item(row)


@router.delete("/tasks/{task_id}", status_code=204)
async def delete_task(task_id: str, db: Session = Depends(get_db)) -> None:
    row = db.query(TaskRow).filter(TaskRow.task_id == task_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Tugas tidak ditemukan.")
    db.delete(row)
    db.commit()
    await _notify()
