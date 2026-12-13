/**
 * Magnovac — Firmware Perangkat Peringatan Warga (ESP32 / ESP32-S3)
 *
 * Demo Wokwi saat ini hanya untuk Gunung Merapi (VOLCANO_ID "merapi").
 *
 * Serial Monitor (115200): log Wi-Fi, MQTT, level, sirene, dan status berkala tiap 15 dtk.
 * Ketik di Serial Monitor: s = status, a = ACK, t = uji lampu & bunyi, h = bantuan.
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
#include <Wire.h>
#include <LiquidCrystal_I2C.h>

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

#define PIN_I2C_SDA      21  // LCD 16x2 I2C (alamat 0x27): layar informasi warga
#define PIN_I2C_SCL      22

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
LiquidCrystal_I2C lcd(0x27, 16, 2);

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

// Sebelum level pertama dari server tiba, semua lampu berkedip bersama (bukan pura-pura "Normal").
bool hasLevel          = false;
// Level III Siaga: sirene berbunyi sekali sebagai informasi, lalu diam (LED oranye tetap menyala).
const unsigned long L3_SIREN_ONCE_MS = 3000;
bool sirenOnceActive   = false;
unsigned long sirenOnceStartMs = 0;

bool lastWifiUp        = false;
bool lastMqttUp        = false;
unsigned long wifiStartMs    = 0;
unsigned long lastStatusLogMs = 0;
String lcdLine1, lcdLine2;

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
// Bunyi aktif: Level III selama jendela informasi, Level IV sampai ACK. (digitalRead pin OUTPUT di ESP32 selalu 0.)
bool alarmSounding() {
  return !localTestRunning && hasLevel && !acknowledged &&
         (sirenOnceActive || (currentLevel == 4 && alarmActive));
}

const char* levelName(int level) {
  switch (level) {
    case 2: return "Waspada";
    case 3: return "Siaga";
    case 4: return "Awas";
    default: return "Normal";
  }
}

const char* levelRoman(int level) {
  switch (level) {
    case 2: return "II";
    case 3: return "III";
    case 4: return "IV";
    default: return "I";
  }
}

// Arti kode rc PubSubClient, agar log Serial langsung bisa dibaca
const char* mqttStateText(int rc) {
  switch (rc) {
    case -4: return "waktu habis (broker tidak menjawab)";
    case -3: return "koneksi terputus";
    case -2: return "gagal membuka koneksi ke broker";
    case -1: return "terputus normal";
    case 0:  return "tersambung";
    case 1:  return "versi protokol ditolak";
    case 2:  return "ID klien ditolak";
    case 3:  return "broker tidak tersedia";
    case 4:  return "user/sandi salah";
    case 5:  return "tidak diizinkan";
    default: return "tidak dikenal";
  }
}

void printStatus() {
  bool wifiUp = WiFi.status() == WL_CONNECTED;
  Serial.printf("[STATUS] aktif %lus | WiFi %s", millis() / 1000, wifiUp ? "OK" : "belum");
  if (wifiUp) Serial.printf(" (%d dBm)", WiFi.RSSI());
  Serial.printf(" | MQTT %s | %s", mqtt.connected() ? "OK" : mqttStateText(mqtt.state()), VOLCANO_ID);
  if (hasLevel) {
    Serial.printf(" Level %s (%s) %s | ACK %s | sirene %s\n", levelRoman(currentLevel), levelName(currentLevel),
                  currentMode == "LIVE" ? "LIVE" : "LATIHAN", acknowledged ? "sudah" : "belum",
                  alarmSounding() ? "BUNYI" : "diam");
  } else {
    Serial.println(" | menunggu level pertama dari server");
  }
}

// Tulis ke LCD hanya bila teks berubah: I2C lambat, terlebih di simulasi Wokwi.
void lcdShow(String l1, String l2) {
  while (l1.length() < 16) l1 += ' ';
  while (l2.length() < 16) l2 += ' ';
  l1 = l1.substring(0, 16);
  l2 = l2.substring(0, 16);
  if (l1 != lcdLine1) { lcd.setCursor(0, 0); lcd.print(l1); lcdLine1 = l1; }
  if (l2 != lcdLine2) { lcd.setCursor(0, 1); lcd.print(l2); lcdLine2 = l2; }
}

void updateLcd() {
  String l1 = hasLevel ? String("LEVEL ") + levelRoman(currentLevel) + " " + levelName(currentLevel) : String("GUNUNG MERAPI");
  l1.toUpperCase();
  String l2;
  if (WiFi.status() != WL_CONNECTED)      l2 = "WiFi menyambung";
  else if (!mqtt.connected())             l2 = "MQTT menyambung";
  else if (!hasLevel)                     l2 = "Tunggu server..";
  else {
    l2 = currentMode == "LIVE" ? "Merapi LIVE" : "Merapi LATIHAN";
    if (alarmSounding()) l2 = currentMode == "LIVE" ? "SIRENE BUNYI!" : "LATIHAN: BUNYI";
    else if (acknowledged) l2 += " ACK";
  }
  lcdShow(l1, l2);
}

void doAck(const char* sourceName);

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
  bool isSync    = eventId.startsWith("sync-");
  bool firstLevel = !hasLevel;
  hasLevel = true;
  Serial.printf("[LEVEL] %s Level %s (%s), mode %s, pola %s%s\n", VOLCANO_ID, levelRoman(level), levelName(level),
                mode == "LIVE" ? "LIVE" : "LATIHAN", pattern.c_str(), isSync ? " [sinkron saat tersambung]" : "");
  // Sinkronisasi saat (re)connect: bila level tidak berubah, jangan bunyikan ulang alarm yang sudah di-ACK.
  if (!firstLevel && isSync && level == currentLevel && pattern == currentPattern && mode == currentMode) {
    Serial.println("[LEVEL] Sama dengan sebelumnya, alarm tidak diulang.");
    return;
  }
  lastEventId    = eventId;
  currentMode    = mode;
  currentLevel   = level;
  currentPattern = pattern;
  acknowledged   = false;
  alarmActive    = (currentLevel >= 2);
  sirenOnceActive = (currentLevel == 3);
  sirenOnceStartMs = millis();
  if (sirenOnceActive) {
    Serial.printf("[SIRENE] Level III: bunyi sekali %lu dtk sebagai informasi, lalu diam.\n", L3_SIREN_ONCE_MS / 1000);
  } else if (currentLevel == 4) {
    Serial.println("[SIRENE] Level IV: bunyi terus sampai tombol ACK ditekan.");
  }
  if (currentLevel == 1) {
    alarmActive = false;
    silenceOutputs();
  }
}

void beginWiFi() {
  wifiStartMs = millis();
  Serial.printf("[WiFi] Menyambung ke \"%s\"...\n", WIFI_SSID);
  // Wokwi-GUEST ada di kanal 6: menyebut kanal melewati pemindaian dan mempercepat sambungan.
  if (strcmp(WIFI_SSID, "Wokwi-GUEST") == 0) WiFi.begin(WIFI_SSID, WIFI_PASS, 6);
  else WiFi.begin(WIFI_SSID, WIFI_PASS);
}

void ensureWiFi() {
  bool up = WiFi.status() == WL_CONNECTED;
  if (up != lastWifiUp) {
    lastWifiUp = up;
    if (up) {
      Serial.printf("[WiFi] Tersambung dalam %lu ms. IP %s, sinyal %d dBm.\n", millis() - wifiStartMs,
                    WiFi.localIP().toString().c_str(), WiFi.RSSI());
    } else {
      Serial.println("[WiFi] Terputus.");
    }
  }
  if (up) return;
  unsigned long now = millis();
  if (now - lastWifiAttemptMs >= 10000) {
    lastWifiAttemptMs = now;
    WiFi.disconnect();
    beginWiFi();
  }
}

void ensureMqtt() {
  bool up = mqtt.connected();
  if (lastMqttUp && !up) {
    Serial.printf("[MQTT] Terputus: %s (rc=%d). Menyambung ulang...\n", mqttStateText(mqtt.state()), mqtt.state());
  }
  lastMqttUp = up;
  if (WiFi.status() != WL_CONNECTED || up) return;
  unsigned long now = millis();
  if (lastMqttAttemptMs != 0 && now - lastMqttAttemptMs < 4000) return;
  lastMqttAttemptMs = now;

  // Akhiran acak: semua ESP32 di Wokwi memakai MAC yang sama, jadi ID klien bisa kembar di broker publik
  // dan broker memutus salah satunya berulang-ulang.
  String clientId = String("device-") + DEVICE_ID + "-" + String((uint32_t)ESP.getEfuseMac(), HEX) + "-" +
                    String(esp_random() & 0xFFFF, HEX);
  Serial.printf("[MQTT] Menyambung ke %s:%u sebagai %s...\n", MQTT_HOST, MQTT_PORT, clientId.c_str());
  // Last Will and Testament (LWT) retained "OFFLINE"
  bool hasAuth = MQTT_USER[0] != '\0';
  bool ok = hasAuth
    ? mqtt.connect(clientId.c_str(), MQTT_USER, MQTT_PASS, topicStatus.c_str(), 1, true, "OFFLINE")
    : mqtt.connect(clientId.c_str(), topicStatus.c_str(), 1, true, "OFFLINE");
  if (ok) {
    lastMqttUp = true;
    // Subscribe dulu: server membalas ONLINE dengan level terkini, jangan sampai terlewat.
    mqtt.subscribe(topicNotif.c_str(), 1);
    mqtt.publish(topicStatus.c_str(), "ONLINE", true);
    Serial.println("[MQTT] Terhubung & subscribe QoS 1 aktif.");
    Serial.printf("[MQTT] Langganan: %s\n", topicNotif.c_str());
    Serial.println("[MQTT] Mengumumkan ONLINE, menunggu level terkini dari server...");
  } else {
    Serial.printf("[MQTT] Gagal terhubung: %s (rc=%d). Coba lagi 4 dtk.\n", mqttStateText(mqtt.state()), mqtt.state());
  }
}

void updatePatterns() {
  unsigned long now = millis();

  if (!hasLevel && !localTestRunning) {
    // Menunggu data: semua lampu (termasuk MQTT) berkedip bersama, sirene diam.
    if (now - lastPatternTickMs < 300) return;
    lastPatternTickMs = now;
    patternPhase = !patternPhase;
    uint8_t v = patternPhase ? HIGH : LOW;
    digitalWrite(PIN_LED_L1, v);
    digitalWrite(PIN_LED_L2, v);
    digitalWrite(PIN_LED_L3, v);
    digitalWrite(PIN_LED_L4, v);
    digitalWrite(PIN_LED_NET, v);
    silenceOutputs();
    return;
  }
  digitalWrite(PIN_LED_NET, mqtt.connected() ? HIGH : LOW);

  if (sirenOnceActive && now - sirenOnceStartMs >= L3_SIREN_ONCE_MS) {
    sirenOnceActive = false;
    Serial.println("[SIRENE] Informasi Level III selesai, sirene diam. LED oranye tetap menyala.");
  }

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
    bool chirp = currentLevel == 4 || (currentLevel == 3 && sirenOnceActive);
    if (chirp && patternPhase) {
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
    // Level III Siaga: sirene putus-putus 500 ms selama 3 dtk sebagai informasi, lalu diam
    if (!sirenOnceActive) {
      silenceOutputs();
      return;
    }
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

void doAck(const char* sourceName) {
  acknowledged = true;
  alarmActive = false;
  sirenOnceActive = false;
  silenceOutputs();
  Serial.printf("[ACK] Sirene didiamkan (%s).\n", sourceName);
  publishAck(sourceName);
}

void startLocalTest() {
  localTestRunning = true;
  localTestStartMs = millis();
  Serial.println("[TEST] Uji bunyi & LED lokal selama 2 detik.");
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

  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  lcd.init();
  lcd.backlight();
  lcdShow("MAGNOVAC SIRENE", "Gunung: MERAPI");

  String root = (TOPIC_PREFIX[0] != '\0') ? String(TOPIC_PREFIX) + "/gunung/" : String("gunung/");
  topicNotif  = root + VOLCANO_ID + "/notif";
  topicStatus = root + VOLCANO_ID + "/device/" + DEVICE_ID + "/status";
  topicAck    = root + VOLCANO_ID + "/device/" + DEVICE_ID + "/ack";
  topicHeartbeat = root + VOLCANO_ID + "/device/" + DEVICE_ID + "/hb";

  Serial.println();
  Serial.println("==============================================");
  Serial.println(" Magnovac - Sirene Dusun ESP32 (Tukang Rongsok)");
  Serial.println(" Demo Wokwi saat ini hanya untuk Gunung Merapi");
  Serial.println("==============================================");
  Serial.printf("[INFO] Perangkat %s, gunung %s\n", DEVICE_ID, VOLCANO_ID);
  Serial.printf("[INFO] Broker %s:%u, awalan topik \"%s\"\n", MQTT_HOST, MQTT_PORT, TOPIC_PREFIX);
  Serial.println("[INFO] Ketik s=status, a=ACK, t=uji, h=bantuan. Semua lampu berkedip sampai level tiba.");

  WiFi.mode(WIFI_STA);
  beginWiFi();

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

  if (pollButtonPressed(btnAck)) doAck("BUTTON_ACK");

  if (pollButtonPressed(btnTest)) startLocalTest();

  while (Serial.available()) {
    char c = (char)Serial.read();
    if (c == 's' || c == 'S') printStatus();
    else if (c == 'a' || c == 'A') doAck("SERIAL_ACK");
    else if (c == 't' || c == 'T') startLocalTest();
    else if (c == 'h' || c == 'H' || c == '?') Serial.println("[BANTUAN] s=status, a=ACK (diamkan sirene), t=uji lampu & bunyi 2 dtk");
  }

  if (millis() - lastStatusLogMs >= 15000) {
    lastStatusLogMs = millis();
    printStatus();
  }

  updatePatterns();
  updateLcd();
}
