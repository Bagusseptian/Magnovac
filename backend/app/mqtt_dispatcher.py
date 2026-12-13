from __future__ import annotations

import asyncio
import json
import logging
import uuid
from typing import Any, Awaitable, Callable, Optional

import paho.mqtt.client as mqtt

from app.config import Settings
from app.models import EventSchema

logger = logging.getLogger("magma.mqtt")

DeviceStatusCallback = Callable[[str, str, str], Awaitable[None]]
DeviceAckCallback = Callable[[str, str, dict[str, Any]], Awaitable[None]]
ConnectionCallback = Callable[[bool], Awaitable[None]]


class MqttDispatcher:
    """
    MQTT Notification Dispatcher dengan autentikasi user/password dan QoS 1:
    - Publish notif : gunung/{id}/notif
    - Sub status LWT: gunung/+/device/+/status
    - Sub ACK       : gunung/+/device/+/ack
    """

    def __init__(self, settings: Settings) -> None:
        self.host = settings.mqtt_host
        self.port = settings.mqtt_port
        self.username = settings.mqtt_server_user
        self.password = settings.mqtt_server_pass
        prefix = (settings.mqtt_topic_prefix or "").strip().strip("/")
        self.topic_root = f"{prefix}/gunung" if prefix else "gunung"
        self.connected: bool = False

        self._loop: Optional[asyncio.AbstractEventLoop] = None
        self._on_status: Optional[DeviceStatusCallback] = None
        self._on_ack: Optional[DeviceAckCallback] = None
        self._on_conn: Optional[ConnectionCallback] = None

        self._client = mqtt.Client(
            callback_api_version=mqtt.CallbackAPIVersion.VERSION2,
            # ID unik per proses: di broker publik, ID yang sama milik orang lain akan saling memutus.
            client_id=f"magnovac-dispatcher-{uuid.uuid4().hex[:8]}",
            protocol=mqtt.MQTTv311,
        )
        if self.username:
            self._client.username_pw_set(self.username, self.password)

        self._client.reconnect_delay_set(min_delay=2, max_delay=20)
        self._client.on_connect = self._handle_connect
        self._client.on_disconnect = self._handle_disconnect
        self._client.on_message = self._handle_message

    def configure(
        self,
        loop: asyncio.AbstractEventLoop,
        on_status: DeviceStatusCallback,
        on_ack: DeviceAckCallback,
        on_conn: Optional[ConnectionCallback] = None,
    ) -> None:
        self._loop = loop
        self._on_status = on_status
        self._on_ack = on_ack
        self._on_conn = on_conn

    def start(self) -> None:
        try:
            self._client.connect_async(self.host, self.port, keepalive=30)
            self._client.loop_start()
        except Exception as exc:
            self.connected = False
            logger.warning("MQTT client gagal memulai koneksi ke %s:%s (%s)", self.host, self.port, exc)

    def stop(self) -> None:
        try:
            self._client.loop_stop()
            self._client.disconnect()
        except Exception:
            pass
        finally:
            self.connected = False

    def publish_notification(self, event: EventSchema) -> bool:
        """Kirim payload notifikasi wajib ke topik gunung/{id}/notif dengan QoS 1."""
        topic = f"{self.topic_root}/{event.volcano_id}/notif"
        payload = {
            "event_id": event.event_id,
            "mode": event.mode.value,
            "level": event.level,
            "pattern": event.pattern,
            "issued_at": event.issued_at.isoformat(),
            "expires_at": event.expires_at.isoformat(),
        }
        if not self.connected:
            logger.warning("Broker MQTT belum terhubung; notif %s disimpan di audit event.", event.event_id)
            return False

        try:
            info = self._client.publish(topic, json.dumps(payload), qos=1, retain=False)
            return info.rc == mqtt.MQTT_ERR_SUCCESS
        except Exception as exc:
            logger.warning("Gagal publish MQTT ke %s: %s", topic, exc)
            return False

    def _handle_connect(
        self,
        client: mqtt.Client,
        userdata: Any,
        flags: Any,
        reason_code: mqtt.ReasonCode,
        properties: Any = None,
    ) -> None:
        if reason_code == 0 or not reason_code.is_failure:
            self.connected = True
            client.subscribe(f"{self.topic_root}/+/device/+/status", qos=1)
            client.subscribe(f"{self.topic_root}/+/device/+/ack", qos=1)
            client.subscribe(f"{self.topic_root}/+/device/+/hb", qos=0)
            logger.info("Terhubung ke Mosquitto %s:%s", self.host, self.port)
        else:
            self.connected = False
            logger.error("Gagal otorisasi/koneksi ke Mosquitto: %s", reason_code)

        if self._loop and self._on_conn and not self._loop.is_closed():
            asyncio.run_coroutine_threadsafe(self._on_conn(self.connected), self._loop)

    def _handle_disconnect(
        self,
        client: mqtt.Client,
        userdata: Any,
        disconnect_flags: Any,
        reason_code: mqtt.ReasonCode,
        properties: Any = None,
    ) -> None:
        self.connected = False
        if self._loop and self._on_conn and not self._loop.is_closed():
            asyncio.run_coroutine_threadsafe(self._on_conn(False), self._loop)

    def _handle_message(
        self,
        client: mqtt.Client,
        userdata: Any,
        msg: mqtt.MQTTMessage,
    ) -> None:
        if not self._loop or self._loop.is_closed():
            return
        root = self.topic_root + "/"
        if not msg.topic.startswith(root):
            return
        parts = ["gunung"] + msg.topic[len(root):].split("/")
        # Format: [awalan/]gunung/{volcano_id}/device/{device_id}/{status|ack}
        if len(parts) != 5 or parts[2] != "device":
            return

        volcano_id = parts[1]
        device_id = parts[3]
        channel = parts[4]
        raw = msg.payload.decode("utf-8", errors="replace").strip()

        if channel == "hb" and self._on_status:
            asyncio.run_coroutine_threadsafe(
                self._on_status(volcano_id, device_id, "HEARTBEAT"), self._loop
            )
        elif channel == "status" and self._on_status:
            status_val = "ONLINE" if "ONLINE" in raw.upper() else "OFFLINE"
            asyncio.run_coroutine_threadsafe(
                self._on_status(volcano_id, device_id, status_val), self._loop
            )
        elif channel == "ack" and self._on_ack:
            try:
                data = json.loads(raw)
                if not isinstance(data, dict):
                    data = {}
            except json.JSONDecodeError:
                data = {}
            asyncio.run_coroutine_threadsafe(
                self._on_ack(volcano_id, device_id, data), self._loop
            )
