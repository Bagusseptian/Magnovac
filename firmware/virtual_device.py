"""
Simulator perangkat IoT virtual (MQTT) untuk menguji jalur notifikasi,
status ONLINE/OFFLINE (LWT), dan pengiriman ACK tanpa perangkat keras fisik.

Contoh penggunaan:
  python firmware/virtual_device.py --device-id esp32-dusun-01 --auto-ack
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
from datetime import datetime, timezone

import paho.mqtt.client as mqtt
from dotenv import load_dotenv

load_dotenv()


def build_client(args: argparse.Namespace) -> mqtt.Client:
    root = f"{args.prefix.strip('/')}/gunung" if args.prefix.strip("/") else "gunung"
    args.topic_root = root
    topic_notif = f"{root}/{args.volcano_id}/notif"
    topic_status = f"{root}/{args.volcano_id}/device/{args.device_id}/status"
    topic_ack = f"{root}/{args.volcano_id}/device/{args.device_id}/ack"

    client = mqtt.Client(
        callback_api_version=mqtt.CallbackAPIVersion.VERSION2,
        client_id=f"virtual-{args.device_id}",
    )
    if args.user:
        client.username_pw_set(args.user, args.password)

    client.will_set(topic_status, payload="OFFLINE", qos=1, retain=True)

    def on_connect(c, _userdata, _flags, reason_code, _props=None):
        if reason_code == 0 or not reason_code.is_failure:
            print(f"[VIRTUAL] {args.device_id} ONLINE -> subscribe {topic_notif}")
            c.subscribe(topic_notif, qos=1)  # dulu, agar balasan level server tidak terlewat
            c.publish(topic_status, "ONLINE", qos=1, retain=True)
        else:
            print(f"[VIRTUAL] Gagal otorisasi MQTT: {reason_code}")

    def on_message(c, _userdata, msg):
        raw = msg.payload.decode("utf-8", errors="replace")
        try:
            data = json.loads(raw)
        except json.JSONDecodeError:
            print(f"[VIRTUAL RX] Non-JSON: {raw}")
            return

        mode = data.get("mode", "SIMULATION")
        level = data.get("level", 1)
        pattern = data.get("pattern", "-")
        event_id = data.get("event_id", "-")
        print(f"[VIRTUAL RX] event={event_id} | mode={mode} | level={level} | pattern={pattern}")

        if args.auto_ack:
            time.sleep(args.ack_delay)
            ack_payload = {
                "device_id": args.device_id,
                "event_id": event_id,
                "mode": mode,
                "level": level,
                "ack_source": "VIRTUAL_BUTTON_ACK",
                "rssi": -57,
                "acked_at": datetime.now(timezone.utc).isoformat(),
            }
            c.publish(topic_ack, json.dumps(ack_payload), qos=1, retain=False)
            print(f"[VIRTUAL TX] ACK terkirim -> {topic_ack}")

    client.on_connect = on_connect
    client.on_message = on_message
    return client


def main() -> int:
    parser = argparse.ArgumentParser(description="Simulator Perangkat MQTT Virtual Magnovac")
    parser.add_argument("--host", default=os.getenv("MQTT_HOST", "localhost"))
    parser.add_argument("--port", type=int, default=int(os.getenv("MQTT_PORT", "1883")))
    parser.add_argument("--user", default=os.getenv("MQTT_DEVICE_USER", "magma_device"))
    parser.add_argument("--password", default=os.getenv("MQTT_DEVICE_PASS", "dev_device_pass_change_me"))
    parser.add_argument("--prefix", default=os.getenv("MQTT_TOPIC_PREFIX", ""), help="Awalan topik (wajib di broker publik)")
    parser.add_argument("--volcano-id", default="merapi")
    parser.add_argument("--device-id", default="esp32-dusun-01")
    parser.add_argument("--auto-ack", action="store_true", help="Kirim ACK otomatis setelah menerima notif")
    parser.add_argument("--ack-delay", type=float, default=1.5)
    args = parser.parse_args()

    client = build_client(args)
    try:
        client.connect(args.host, args.port, keepalive=15)
        client.loop_forever()
    except KeyboardInterrupt:
        print("\n[VIRTUAL] Mengirim OFFLINE sebelum keluar...")
        client.publish(f"{args.topic_root}/{args.volcano_id}/device/{args.device_id}/status", "OFFLINE", qos=1, retain=True)
        client.disconnect()
        return 0
    except Exception as exc:
        print(f"[VIRTUAL ERROR] Tidak bisa terhubung ke {args.host}:{args.port}: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
