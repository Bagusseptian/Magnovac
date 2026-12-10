import os
import tempfile

os.environ["DATABASE_URL"] = f"sqlite:///{tempfile.mkdtemp()}/test.db"

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


def test_ack_and_tasks_flow():
    with TestClient(app) as c:
        assert c.post("/api/iot/test", json={"mode": "SIMULATION", "level": 3, "volcano_id": "merapi", "confirmed_live": False}).status_code == 200
        summary = c.get("/api/dashboard").json()["response"]
        ack = summary["latest_ack"]
        assert ack and ack["recipients_total"] >= 1 and ack["acked"] == 0
        rid = summary["recipients"][0]["recipient_id"]

        first = c.post(f"/api/events/{ack['event_id']}/ack", json={"recipient_id": rid}).json()
        again = c.post(f"/api/events/{ack['event_id']}/ack", json={"recipient_id": rid}).json()
        assert first["acked"] == again["acked"] == 1  # idempoten

        assert c.post("/api/events/tidak-ada/ack", json={"recipient_id": rid}).status_code == 404

        task = c.post("/api/tasks", json={"title": "Cek posko", "assignee": "BPBD"}).json()
        assert task["status"] == "TODO"
        assert c.patch(f"/api/tasks/{task['task_id']}", json={"status": "DONE"}).json()["status"] == "DONE"
        assert c.patch(f"/api/tasks/{task['task_id']}", json={"status": "XX"}).status_code == 422
        done = c.get("/api/dashboard").json()["response"]
        assert done["tasks_done"] == 1 and done["tasks_total"] == 1
