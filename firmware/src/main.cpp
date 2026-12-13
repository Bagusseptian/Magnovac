/**
 * Magnovac — Firmware Perangkat Peringatan Warga (ESP32 / ESP32-S3)
 *
 * Topik MQTT (autentikasi user/pass, QoS 1):
 * - Subscribe : gunung/<VOLCANO_ID>/notif
 * - Publish   : gunung/<VOLCANO_ID>/device/<DEVICE_ID>/status (retained, LWT OFFLINE)
 * - Publish   : gunung/<VOLCANO_ID>/device/<DEVICE_ID>/ack
 *
 * CATATAN KESELAMATAN CATU DAYA:
 * Pin GPIO ESP32 bekerja pada logika 3.3V arus rendah. Buzzer/sirine daya tinggi
 * WAJIB dikendalikan melalui modul MOSFET N-channel atau relay optocoupler
 * dengan catu daya terpisah (12V/5V eksternal, ground terhubung bersama/optocoupled).
 */

#include <Arduino.h>
#include <WiFi.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>

// ============================================================================
// PINOUT PERANGKAT KERAS
// ============================================================================
#define PIN_LED_L1       16  // Hijau  : Level I (Normal)
#define PIN_LED_L2       17  // Kuning : Level II (Waspada)
#define PIN_LED_L3       18  // Oranye : Level III (Siaga)
#define PIN_LED_L4       19  // Merah  : Level IV (Awas)
#define PIN_LED_NET       2  // Biru   : Status Koneksi MQTT

#define PIN_SIREN_DRIVER 25  // Gate MOSFET / Input Relay Sirine (catu daya terpisah)
#define PIN_BUZZER_PWM   26  // Buzzer indikator lokal
#define PIN_BTN_ACK      27  // Tombol fisik ACK / Diamkan sirine (INPUT_PULLUP)
#define PIN_BTN_TEST     14  // Tombol fisik Uji Perangkat Lokal (INPUT_PULLUP)

// ============================================================================
// KONFIGURASI WI-FI & MQTT (ISI SESUAI .env / JARINGAN LOKAL)
// ============================================================================
const char* WIFI_SSID     = "Wokwi-GUEST";
const char* WIFI_PASS     = "";

// Demo Wokwi (browser): broker publik HiveMQ, tanpa sandi, dengan awalan topik khusus tim.
// Harus sama dengan MQTT_HOST & MQTT_TOPIC_PREFIX di backend/.env.
// Perangkat lapangan: ganti ke alamat Mosquitto sendiri + isi MQTT_USER/MQTT_PASS, dan kosongkan awalan.
const char* MQTT_HOST     = "broker.hivemq.com";
const uint16_t MQTT_PORT  = 1883;
const char* MQTT_USER     = "";   // kosong = tanpa autentikasi (broker publik)
const char* MQTT_PASS     = "";
const char* TOPIC_PREFIX  = "tukangrongsok-magnovac";  // kosong = topik asli gunung/...

const char* VOLCANO_ID    = "merapi";
const char* DEVICE_ID     = "esp32-dusun-01";

String topicNotif;
String topicStatus;
String topicAck;

WiFiClient wifiClient;
PubSubClient mqtt(wifiClient);

// ============================================================================
// STATE RUNTIME NON-BLOCKING
// ============================================================================
int currentLevel       = 1;
String currentMode     = "SIMULATION";
String currentPattern  = "SIM_BLINK_SLOW_L1";
String lastEventId     = "";
bool alarmActive       = false;
bool acknowledged      = false;
bool localTestRunning  = false;
unsigned long localTestStartMs = 0;

unsigned long lastWifiAttemptMs = 0;
unsigned long lastMqttAttemptMs = 0;
unsigned long lastHeartbeatMs   = 0;
String topicHeartbeat;
unsigned long lastPatternTickMs = 0;
bool patternPhase = false;

// Debounce dua tombol fisik
struct DebouncedButton {
  uint8_t pin;
  int lastRaw;
  int stable;
  unsigned long lastChangeMs;
};

DebouncedButton btnAck  = {PIN_BTN_ACK, HIGH, HIGH, 0};
DebouncedButton btnTest = {PIN_BTN_TEST, HIGH, HIGH, 0};
const unsigned long DEBOUNCE_MS = 50;

// ============================================================================
// FUNGSI BANTU NON-BLOCKING
// ============================================================================
bool pollButtonPressed(DebouncedButton& btn) {
  int raw = digitalRead(btn.pin);
  unsigned long now = millis();
  if (raw != btn.lastRaw) {
    btn.lastChangeMs = now;
    btn.lastRaw = raw;
  }
  if ((now - btn.lastChangeMs) >= DEBOUNCE_MS && raw != btn.stable) {
    btn.stable = raw;
    if (btn.stable == LOW) {
      return true;
    }
  }
  return false;
}

void silenceOutputs() {
  noTone(PIN_BUZZER_PWM);
  digitalWrite(PIN_SIREN_DRIVER, LOW);
}

void setLevelLeds(int level, bool phase, bool blinkMode) {
  auto out = [&](int target) -> uint8_t {
    if (level != target) return LOW;
    return (!blinkMode || phase) ? HIGH : LOW;
  };
  digitalWrite(PIN_LED_L1, out(1));
  digitalWrite(PIN_LED_L2, out(2));
  digitalWrite(PIN_LED_L3, out(3));
  digitalWrite(PIN_LED_L4, out(4));
}

void publishAck(const char* sourceName) {
  if (!mqtt.connected()) return;

  JsonDocument doc;
  doc["device_id"]  = DEVICE_ID;
  doc["event_id"]   = lastEventId.length() > 0 ? lastEventId : "local-ack";
  doc["mode"]       = currentMode;
  doc["level"]      = currentLevel;
  doc["ack_source"] = sourceName;
  doc["rssi"]       = WiFi.RSSI();

  char buf[256];
  size_t n = serializeJson(doc, buf, sizeof(buf));
  if (n > 0) {
    mqtt.publish(topicAck.c_str(), (const uint8_t*)buf, n, false);
    Serial.printf("[MQTT TX] ACK -> %s\n", buf);
  }
}

void mqttCallback(char* topic, byte* payload, unsigned int length) {
  String raw;
  raw.reserve(length + 1);
  for (unsigned int i = 0; i < length; i++) {
    raw += (char)payload[i];
  }
  Serial.printf("[MQTT RX] %s -> %s\n", topic, raw.c_str());

  JsonDocument doc;
  if (deserializeJson(doc, raw)) {
    Serial.println("[JSON] Payload notif tidak valid.");
    return;
  }

  String eventId = doc["event_id"] | "";
  String mode    = doc["mode"] | "SIMULATION";
  int level      = constrain((int)(doc["level"] | 1), 1, 4);
  String pattern = doc["pattern"] | "SIM_BLINK_SLOW_L1";
  // Sinkronisasi saat (re)connect: bila level tidak berubah, jangan bunyikan ulang alarm yang sudah di-ACK.
  if (eventId.startsWith("sync-") && level == currentLevel && pattern == currentPattern && mode == currentMode) {
    return;
  }
  lastEventId    = eventId;
  currentMode    = mode;
  currentLevel   = level;
  currentPattern = pattern;
  acknowledged   = false;
  alarmActive    = (currentLevel >= 2);
  if (currentLevel == 1) {
    alarmActive = false;
    silenceOutputs();
  }
}

void ensureWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;
  unsigned long now = millis();
  if (now - lastWifiAttemptMs >= 5000) {
    lastWifiAttemptMs = now;
    WiFi.disconnect();
    WiFi.begin(WIFI_SSID, WIFI_PASS);
  }
}

void ensureMqtt() {
  if (WiFi.status() != WL_CONNECTED) {
    digitalWrite(PIN_LED_NET, LOW);
    return;
  }
  if (mqtt.connected()) {
    digitalWrite(PIN_LED_NET, HIGH);
    return;
  }
  digitalWrite(PIN_LED_NET, LOW);
  unsigned long now = millis();
  if (now - lastMqttAttemptMs < 4000) return;
  lastMqttAttemptMs = now;

  // Akhiran acak: semua ESP32 di Wokwi memakai MAC yang sama, jadi ID klien bisa kembar di broker publik
  // dan broker memutus salah satunya berulang-ulang.
  String clientId = String("device-") + DEVICE_ID + "-" + String((uint32_t)ESP.getEfuseMac(), HEX) + "-" +
                    String(esp_random() & 0xFFFF, HEX);
  // Last Will and Testament (LWT) retained "OFFLINE"
  bool hasAuth = MQTT_USER[0] != '\0';
  bool ok = hasAuth
    ? mqtt.connect(clientId.c_str(), MQTT_USER, MQTT_PASS, topicStatus.c_str(), 1, true, "OFFLINE")
    : mqtt.connect(clientId.c_str(), topicStatus.c_str(), 1, true, "OFFLINE");
  if (ok) {
    digitalWrite(PIN_LED_NET, HIGH);
    // Subscribe dulu: server membalas ONLINE dengan level terkini, jangan sampai terlewat.
    mqtt.subscribe(topicNotif.c_str(), 1);
    mqtt.publish(topicStatus.c_str(), "ONLINE", true);
    Serial.println("[MQTT] Terhubung & subscribe QoS 1 aktif.");
  } else {
    Serial.printf("[MQTT] Gagal terhubung (rc=%d).\n", mqtt.state());
  }
}

void updatePatterns() {
  unsigned long now = millis();

  if (localTestRunning) {
    if (now - localTestStartMs >= 2000) {
      localTestRunning = false;
      silenceOutputs();
    } else {
      setLevelLeds(currentLevel, true, false);
      tone(PIN_BUZZER_PWM, 1200);
      return;
    }
  }

  bool isSim = (currentMode == "SIMULATION");
  // Simulasi: berkedip putus-putus tiap 450 ms; Live Level IV: cepat 150 ms; Level III: 500 ms
  unsigned long interval = isSim ? 450UL : (currentLevel == 4 ? 150UL : 500UL);
  if (now - lastPatternTickMs < interval) return;
  lastPatternTickMs = now;
  patternPhase = !patternPhase;

  // Pola LED: Simulasi selalu berkedip putus-putus supaya tidak dikira kejadian nyata
  setLevelLeds(currentLevel, patternPhase, isSim || currentLevel == 4);

  if (!alarmActive || acknowledged || currentLevel <= 1) {
    silenceOutputs();
    return;
  }

  if (isSim) {
    // Mode SIMULASI: tanpa sirine penuh (pin sirine eksternal tetap LOW, hanya chirp singkat pada L3/L4)
    digitalWrite(PIN_SIREN_DRIVER, LOW);
    if (currentLevel >= 3 && patternPhase) {
      tone(PIN_BUZZER_PWM, 1400, 80);
    } else {
      noTone(PIN_BUZZER_PWM);
    }
    return;
  }

  // Mode LIVE: pola berbeda per level
  if (currentLevel == 2) {
    // Level II Waspada: tidak menyalakan sirine keras, cukup LED kuning
    silenceOutputs();
  } else if (currentLevel == 3) {
    // Level III Siaga: sirine & buzzer terputus 500 ms
    digitalWrite(PIN_SIREN_DRIVER, patternPhase ? HIGH : LOW);
    if (patternPhase) {
      tone(PIN_BUZZER_PWM, 1800);
    } else {
      noTone(PIN_BUZZER_PWM);
    }
  } else if (currentLevel == 4) {
    // Level IV Awas: sirine penuh + dual-tone cepat
    digitalWrite(PIN_SIREN_DRIVER, HIGH);
    tone(PIN_BUZZER_PWM, patternPhase ? 2400 : 1600);
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_LED_L1, OUTPUT);
  pinMode(PIN_LED_L2, OUTPUT);
  pinMode(PIN_LED_L3, OUTPUT);
  pinMode(PIN_LED_L4, OUTPUT);
  pinMode(PIN_LED_NET, OUTPUT);
  pinMode(PIN_SIREN_DRIVER, OUTPUT);
  pinMode(PIN_BUZZER_PWM, OUTPUT);
  pinMode(PIN_BTN_ACK, INPUT_PULLUP);
  pinMode(PIN_BTN_TEST, INPUT_PULLUP);
  silenceOutputs();

  String root = (TOPIC_PREFIX[0] != '\0') ? String(TOPIC_PREFIX) + "/gunung/" : String("gunung/");
  topicNotif  = root + VOLCANO_ID + "/notif";
  topicStatus = root + VOLCANO_ID + "/device/" + DEVICE_ID + "/status";
  topicAck    = root + VOLCANO_ID + "/device/" + DEVICE_ID + "/ack";
  topicHeartbeat = root + VOLCANO_ID + "/device/" + DEVICE_ID + "/hb";

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);

  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  // Simulasi Wokwi bisa berjalan 5% dari waktu nyata: ping MQTT (dihitung jam simulasi) terlambat dan broker
  // memutus koneksi. Keep-alive longgar + detak kecil tiap 3 dtk menjaga koneksi tetap hidup.
  mqtt.setKeepAlive(120);
  mqtt.setBufferSize(512);
  mqtt.setCallback(mqttCallback);
}

void loop() {
  ensureWiFi();
  ensureMqtt();
  if (mqtt.connected()) {
    mqtt.loop();
    if (millis() - lastHeartbeatMs >= 3000) {
      lastHeartbeatMs = millis();
      mqtt.publish(topicHeartbeat.c_str(), "1");  // QoS 0, tidak di-retain; server memakainya untuk memulihkan status ONLINE
    }
  }

  if (pollButtonPressed(btnAck)) {
    acknowledged = true;
    alarmActive = false;
    silenceOutputs();
    publishAck("BUTTON_ACK");
  }

  if (pollButtonPressed(btnTest)) {
    localTestRunning = true;
    localTestStartMs = millis();
    Serial.println("[TEST] Uji bunyi & LED lokal selama 2 detik.");
  }

  updatePatterns();
}
