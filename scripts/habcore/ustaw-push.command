#!/bin/bash
# Habcore Gym: wlacza (albo wylacza) powiadomienia push Apple (APNs) w projekcie Xcode.
# TYLKO z PLATNYM kontem Apple Developer (99 USD / rok). Darmowe Apple ID (Personal Team) nie ma
# capability "Push Notifications" - z wlaczonym pushem Xcode nie podpisze aplikacji.
# Co robi:
#   - App/App.entitlements: aps-environment = development (Xcode przy archiwizacji sam zmienia na production),
#   - App/Info.plist: HabcoreAPNs = YES (aplikacja prosi iOS o token i wysyla go na serwer).
# Serwer musi miec klucz .p8 i APNS=on (docs/APNS.md).
# Uzycie: dwuklik w Finderze (wlacza) albo w Terminalu:
#   ./ustaw-push.command          wlacz
#   ./ustaw-push.command wylacz   wylacz (powrot do darmowego konta)
# Zamknij Xcode przed uruchomieniem.
set -e
cd "$(dirname "$0")/frontend/ios/App"
ENT=App/App.entitlements
PL=App/Info.plist
PB=/usr/libexec/PlistBuddy
if [ "$1" = "wylacz" ] || [ "$1" = "off" ]; then
  $PB -c "Delete :aps-environment" "$ENT" 2>/dev/null || true
  $PB -c "Delete :HabcoreAPNs" "$PL" 2>/dev/null || true
  echo "Push Apple WYLACZONY (projekt dla darmowego Apple ID)."
  exit 0
fi
$PB -c "Delete :aps-environment" "$ENT" 2>/dev/null || true
$PB -c "Add :aps-environment string development" "$ENT"
$PB -c "Delete :HabcoreAPNs" "$PL" 2>/dev/null || true
$PB -c "Add :HabcoreAPNs bool true" "$PL"
echo "Push Apple WLACZONY."
echo "Teraz w Xcode: TARGETS: App > Signing & Capabilities > Team = Twoj PLATNY zespol (nie Personal Team)."
echo "Na liscie capabilities pojawi sie \"Push Notifications\" (Xcode doda ja do App ID sam)."
echo "Na serwerze: klucz .p8 i APNS=on - docs/APNS.md."
