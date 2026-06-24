#include <Arduino_MKRIoTCarrier.h>
#include <ArduinoBLE.h>

MKRIoTCarrier carrier;

float temperature, humidity, pressure, gasResistor, voc, co2;

// ---------- BLE : service WEATHER ----------
BLEService weatherService("19B10000-E8F2-537E-4F6C-D104768A1214");
BLEFloatCharacteristic temperatureChar("19B10001-E8F2-537E-4F6C-D104768A1214", BLERead | BLENotify);
BLEFloatCharacteristic humidityChar("19B10002-E8F2-537E-4F6C-D104768A1214", BLERead | BLENotify);
BLEFloatCharacteristic pressureChar("19B10003-E8F2-537E-4F6C-D104768A1214", BLERead | BLENotify);

// ---------- BLE : service AIR QUALITY ----------
BLEService airQualityService("19B20000-E8F2-537E-4F6C-D104768A1214");
BLEFloatCharacteristic gasChar("19B20001-E8F2-537E-4F6C-D104768A1214", BLERead | BLENotify);
BLEFloatCharacteristic vocChar("19B20002-E8F2-537E-4F6C-D104768A1214", BLERead | BLENotify);
BLEFloatCharacteristic co2Char("19B20003-E8F2-537E-4F6C-D104768A1214", BLERead | BLENotify);

// ---------- Affichage : table des mesures ----------
struct Metric
{
    const char *label;
    const char *unit;
    uint16_t color;
    uint8_t decimals;
    float scale;    // facteur applique avant affichage (gaz : ohms -> kohm)
    float *value;   // variable source
    int16_t y;      // ligne a l'ecran
    char shown[10]; // derniere valeur affichee (pour ne redessiner que si ca change)
};

#define N_METRICS 6
Metric metrics[N_METRICS] = {
    {"T", "C", ST77XX_ORANGE, 1, 1.0f, &temperature, 58, ""},
    {"H", "%", ST77XX_ORANGE, 0, 1.0f, &humidity, 80, ""},
    {"P", "hPa", ST77XX_ORANGE, 0, 1.0f, &pressure, 102, ""},
    {"G", "kO", ST77XX_CYAN, 1, 0.001f, &gasResistor, 124, ""},
    {"V", "ppm", ST77XX_CYAN, 0, 1.0f, &voc, 146, ""},
    {"C", "ppm", ST77XX_CYAN, 0, 1.0f, &co2, 168, ""},
};

const int16_t X_LABEL = 44;
const int16_t X_VALUE = 66; // champ valeur : 6 caracteres a chasse fixe
const int16_t X_UNIT = 142;

bool wasConnected = false;
unsigned long lastUpdate = 0;
const unsigned long interval = 1000; // 1 envoi BLE / seconde

// Centre une chaine horizontalement (police taille 2 = 12 px / caractere)
void printCentered(const char *txt, int16_t y, uint16_t color)
{
    int16_t x = 120 - (int16_t)(strlen(txt) * 12) / 2;
    carrier.display.setTextColor(color);
    carrier.display.setCursor(x, y);
    carrier.display.print(txt);
}

// Dessine le decor fixe UNE seule fois (appele au demarrage et aux changements d'etat)
void drawLayout(const char *stateText, uint16_t stateColor)
{
    carrier.display.fillScreen(ST77XX_BLACK);
    carrier.display.setTextSize(2);

    printCentered(stateText, 26, stateColor);

    for (int i = 0; i < N_METRICS; i++)
    {
        carrier.display.setTextColor(metrics[i].color);
        carrier.display.setCursor(X_LABEL, metrics[i].y);
        carrier.display.print(metrics[i].label);
        carrier.display.setCursor(X_UNIT, metrics[i].y);
        carrier.display.print(metrics[i].unit);
        metrics[i].shown[0] = '\0'; // force le redessin de la valeur sur fond neuf
    }
}

// Ne reecrit que les valeurs qui ont change, en largeur fixe (6 caracteres)
void refreshValues()
{
    char buf[10];
    for (int i = 0; i < N_METRICS; i++)
    {
        float v = (*metrics[i].value) * metrics[i].scale;
        snprintf(buf, sizeof(buf), "%6.*f", metrics[i].decimals, v);

        if (strcmp(buf, metrics[i].shown) != 0)
        {                                                                 // seulement si evolution
            carrier.display.setTextColor(metrics[i].color, ST77XX_BLACK); // fond noir = efface l'ancien
            carrier.display.setCursor(X_VALUE, metrics[i].y);
            carrier.display.print(buf);
            strcpy(metrics[i].shown, buf);
        }
    }
}

void setup()
{
    Serial.begin(9600);

    carrier.withCase();
    carrier.begin();
    carrier.display.setTextSize(2);

    drawLayout("INIT BLE", ST77XX_YELLOW);

    if (!BLE.begin())
    {
        drawLayout("BLE KO", ST77XX_RED);
        while (1)
            delay(1000);
    }

    BLE.setLocalName("Opla"); // nom court (rentre avec l'UUID dans 31 octets)
    BLE.setDeviceName("Opla");

    weatherService.addCharacteristic(temperatureChar);
    weatherService.addCharacteristic(humidityChar);
    weatherService.addCharacteristic(pressureChar);
    BLE.addService(weatherService);

    airQualityService.addCharacteristic(gasChar);
    airQualityService.addCharacteristic(vocChar);
    airQualityService.addCharacteristic(co2Char);
    BLE.addService(airQualityService);

    BLE.setAdvertisedService(weatherService); // permet le filtre par service cote webapp
    BLE.advertise();

    drawLayout("EN ATTENTE", ST77XX_YELLOW);
}

void loop()
{
    temperature = carrier.Env.readTemperature();
    humidity = carrier.Env.readHumidity();
    pressure = carrier.Pressure.readPressure() * 10;
    gasResistor = carrier.AirQuality.readGasResistor();
    voc = carrier.AirQuality.readVOC();
    co2 = carrier.AirQuality.readCO2();

    BLEDevice central = BLE.central();
    bool connected = central && central.connected();

    // Le decor n'est redessine QUE lorsque l'etat de connexion change (pas a chaque tour)
    if (connected != wasConnected)
    {
        wasConnected = connected;
        drawLayout(connected ? "CONNECTE" : "EN ATTENTE",
                   connected ? ST77XX_GREEN : ST77XX_YELLOW);
    }

    refreshValues(); // met a jour seulement les chiffres modifies -> pas de clignotement

    if (connected && millis() - lastUpdate >= interval)
    {
        lastUpdate = millis();
        temperatureChar.writeValue(temperature);
        humidityChar.writeValue(humidity);
        pressureChar.writeValue(pressure);
        gasChar.writeValue(gasResistor);
        vocChar.writeValue(voc);
        co2Char.writeValue(co2);
    }

    delay(50);
}