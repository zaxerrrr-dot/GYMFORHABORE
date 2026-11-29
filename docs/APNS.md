# Habcore Gym – push Apple (APNs) po zakupie konta Apple Developer

Stan (kl26, 29.11.2026): **wyłączone**. Kod jest gotowy po obu stronach, ale darmowe Apple ID
(Personal Team) nie ma capability „Push Notifications” (tabela Apple: *Supported capabilities (iOS)* –
„Push notifications”: tylko Apple Developer Program / Enterprise, kolumna „Apple Developer” pusta).
Do tego czasu powiadomienia o aktywności przychodzą z opóźnieniem (sprawdzanie w tle, zob. niżej).

Po zakupie programu Apple Developer (99 USD / rok) wystarczą trzy rzeczy: **klucz**, **capability**, **flaga**.

## 1. Klucz .p8 (raz, na stronie Apple)

1. https://developer.apple.com/account → *Certificates, Identifiers & Profiles* → **Keys** → **+**.
2. Nazwa np. „Habcore Gym APNs”, zaznacz **Apple Push Notifications service (APNs)** → *Continue* → *Register*.
3. **Download** – plik `AuthKey_XXXXXXXXXX.p8` (można go pobrać tylko raz – schowaj kopię).
4. Zapisz **Key ID** (10 znaków, w nazwie pliku) i **Team ID** (prawy górny róg strony / *Membership details*, 10 znaków).

## 2. Serwer (83.168.110.140, /opt/opengym)

```sh
mkdir -p /opt/opengym/data/apns
cp AuthKey_XXXXXXXXXX.p8 /opt/opengym/data/apns/AuthKey.p8
chmod 600 /opt/opengym/data/apns/AuthKey.p8
chown 1000:1000 /opt/opengym/data/apns/AuthKey.p8   # właściciel jak reszta data/ (sprawdź: ls -ln data)
cat >> /opt/opengym/.env <<'EOF'
APNS=on
APNS_KEY_ID=XXXXXXXXXX
APNS_TEAM_ID=YYYYYYYYYY
# opcjonalnie: dozwolone identyfikatory aplikacji (domyślnie pl.habcore.gym i pl.habcore.gym.*)
# APNS_TOPICS=pl.habcore.gym.sylwester
EOF
cd /opt/opengym && docker compose up -d api
docker compose logs api --since 2m | grep -i apns    # brak "apns: off" = klucz przeczytany
```

`GET /api/notices` odpowiada wtedy `"apns": true`. Wyłączenie: `APNS=off` w `.env` i `docker compose up -d api`.

## 3. Projekt Xcode (na Macu, przy każdym nowym zipie z wydania)

1. Rozpakuj `HabcoreGym-xcode.zip`, `ustaw-identyfikator.command` jak zawsze (ten sam identyfikator).
2. Dwuklik **`ustaw-push.command`** (wpisuje `aps-environment` do `App/App.entitlements` i `HabcoreAPNs = YES` do `App/Info.plist`).
3. Xcode → TARGETS **App**, **OpenGymWatch**, **OpenGymWidgets** → *Signing & Capabilities* → Team = **płatny zespół**
   (nie „Personal Team”). Przy App pojawi się „Push Notifications”.
4. Product → Clean Build Folder → Run.
5. Na iPhonie: Ustawienia aplikacji → Powiadomienia → „Powiadamiaj o aktywności” włączone (zgoda iOS).
   Aplikacja sama pobierze token i wyśle go na serwer; od tej chwili polubienie / komentarz / notatka trenera /
   zaproszenie przychodzi **od razu**, z liczbą nieprzeczytanych na ikonie.
   Test: Ustawienia → Powiadomienia → „Wyślij testowe powiadomienie”, zablokuj telefon.

Powrót do darmowego konta: `./ustaw-push.command wylacz` (inaczej Personal Team nie podpisze aplikacji).

## Jak to działa (dla porządku)

- Serwer: każde powiadomienie o działaniu innej osoby idzie przez `notifyUser` (api/server.js): Web Push jak dawniej
  (przeglądarka / PWA), wpis w `data/app-notices.json` (api/app-notices.js, 60 na osobę, 30 dni) i – przy `APNS=on` –
  APNs HTTP/2 z tokenem JWT ES256 (api/apns.js, bez nowych zależności). Tokeny: `data/apns-tokens.json`; martwe (410,
  BadDeviceToken) są usuwane, token z innego środowiska (Xcode Run = development, TestFlight/App Store = production) jest
  wysyłany raz jeszcze na drugi adres i zapamiętywany.
- Aplikacja: `lib/app-notices.js` (strona) + `InboxCheckPlugin.swift` (natywnie). Bez APNs: odczyt przy otwarciu, co minutę
  w czasie otwarcia i w tle (BGAppRefreshTask `pl.habcore.gym.inbox-check`) → lokalne powiadomienia + plakietka.
  Z APNs: token → `POST /api/apns/register`; sprawdzanie w tle tylko poprawia plakietkę (bez podwójnych powiadomień).
- Nie przez ten kanał: przerwa (minutnik), przypomnienia i „szturchnięcia” – telefon planuje je sam lokalnie.

Źródła Apple: Supported capabilities (iOS) – https://developer.apple.com/help/account/reference/supported-capabilities-ios ;
Establishing a token-based connection to APNs – https://developer.apple.com/documentation/usernotifications/establishing-a-token-based-connection-to-apns ;
Sending notification requests to APNs – https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns ;
Choosing Background Strategies for Your App – https://developer.apple.com/documentation/backgroundtasks/choosing-background-strategies-for-your-app .
