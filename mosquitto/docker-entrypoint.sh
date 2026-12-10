#!/bin/sh
set -eu

PASSWD_FILE="/mosquitto/config/passwd"
SERVER_USER="${MQTT_SERVER_USER:-magma_server}"
SERVER_PASS="${MQTT_SERVER_PASS:-dev_server_pass_change_me}"
DEVICE_USER="${MQTT_DEVICE_USER:-magma_device}"
DEVICE_PASS="${MQTT_DEVICE_PASS:-dev_device_pass_change_me}"

touch "$PASSWD_FILE"
mosquitto_passwd -b "$PASSWD_FILE" "$SERVER_USER" "$SERVER_PASS"
mosquitto_passwd -b "$PASSWD_FILE" "$DEVICE_USER" "$DEVICE_PASS"
chmod 0700 "$PASSWD_FILE"

exec /usr/sbin/mosquitto -c /mosquitto/config/mosquitto.conf
