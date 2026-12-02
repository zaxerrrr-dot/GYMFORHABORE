# Habcore Gym – wydanie habcore-24: zmiany z wersji źródłowej 1.4.6 (zegarek, własny układ Start i Statystyk), 2.12.2026

Wersja źródłowa 1.4.6 scalona w całości, a potem dopasowana do Habcore. Wszystkie nasze opcje zegarka zostają
(wybudzanie, tętno i kcal na żywo, jeden zapis do Zdrowia, kcal z Apple Zdrowie, „Puste treningi”, „Przelicz kalorie”,
licznik powtórzeń i próbki, Dynamic Island, trening z trenerem, auto-koniec 45 min, trening z kumplem).

**Zegarek i iPhone**
- Zapomniany trening: sesja tętna na iPhonie kończy się sama, gdy nikt nie odpowie na „Jeszcze trenujesz?” (nie trwa całą noc).
  Trening z trenerem dalej kończy serwer po 45 min (bez pytania na telefonie).
- „Jeszcze trenujesz?” nie przychodzi po zakończeniu treningu na zegarku (nasza poprawka kl27 + poprawka źródłowa).
- Wszystkie plany trafiają na zegarek (osobny plik), w folderach jak w zakładce Plan; zarchiwizowane zostają na iPhonie.
- Podsumowanie na zegarku jako medal (czas z przodu, obrót koroną: serie, objętość, rekordy, tętno, kcal).
- Na ekranie startowym zegarka znak iPhone'a: zielony – telefon w zasięgu, pomarańczowy przekreślony – „Phone away”.
- W przerwie: kółko z sumą zmian +15/−15 („+30”), „Następny: Wyciskanie, seria 2/4”, 3 stuknięcia w nadgarstek przed końcem.
- Pokrętło ciężaru maks. 1,25 kg na ząbek; ✓ na klawiaturze zamyka ją bez wpisu; przyciski nie chowają się w rogach Ultra.
- Notatka treningu z zegarka (Przegląd → pod Zakończ); gdy w międzyczasie zmienisz ją na iPhonie, wygrywa iPhone.
- Wstrzymany trening nie kończy się jako zapomniany. +15/−15/Pomiń na zegarku przesuwa alarm przerwy i Live Activity na zablokowanym iPhonie.
- Codzienne samopoczucie (sen, energia, zakwasy) na zegarku przy starcie treningu – raz dziennie, wyłącznik: Ustawienia → Trening → „Pytaj też na zegarku”.
- Licznik kalorii na żywo: z zegarka, gdy zegarek prowadzi trening; bez zegarka – ten sam szacunek co zapisany trening.

**Aplikacja**
- Start i Statystyki: „Dostosuj” na końcu strony – pokaż / zwiń / ukryj kartę, przytrzymaj i przeciągnij. Na Starcie także karty
  Habcore: „Zaplanowane z trenerem”, „Ostatni trening”, „Społeczność” (domyślnie na górze, jak dotąd).
- Przeciąganie wszędzie tak samo (plany, kolejność rotacji, ćwiczenia w planie, gumy, drabinka; w treningu w widoku listy).
- Dwa treningi jednego dnia – na Starcie dwa wiersze; dotknięcie zrobionego dzisiaj otwiera trening, „Zacznij kolejny trening” jest tam.
- Kalendarz (ICS) szybszy przy dużym profilu.
- Własny schemat rozgrzewki (Ustawienia → Trening), „Wolę wpisać” – trening z notatki, ważenie o >15% inne pyta przed zapisem,
  tydzień od soboty, rozciąganie jako 3×30 s, rest-pause: pierwsza seria robocza, zmiana ciężaru jednej serii nie psuje piramidy,
  jednostronna seria z jedną stroną = pół serii, masa ciała w danym dniu jedną regułą, wiele filtrów sprzętu w wyszukiwarce,
  synchronizacja gzipem, szybsze wyszukiwanie i zapis profilu, import Strava activities.csv i Anneal, poprawki dostępności.

**Celowo pominięte / wyłączone:** kalendarz adwentowy (dalej wyłączony; świąteczna ikona jak dotąd w grudniu dla wszystkich),
okno „Co nowego” i „Zgłoś problem” (prowadziły do wersji źródłowej), aktualizator APK z GitHuba źródła, język japoński,
Trener AI (wyłączony), webhooki i MCP (wyłączone w Habcore – poprawki są w kodzie, ale niewidoczne), Garmin/Zepp/Wear OS (nieużywane).

**Test na zegarku:** zob. raport wdrożenia (lista „co sprawdzić”). Budowa w Xcode – jak przy habcore-23.

---

# Habcore Gym – wydanie habcore-23: licznik powtórzeń i próbki (kl31), 2.12.2026

- **Licznik powtórzeń liczy mniej „na zapas”:** chwyt / zdjęcie sztangi nie jest już powtórzeniem, drgnięcie w przerwie
  w połowie serii też nie; seria zwalniająca do upadku liczy się cała (szczegóły: docs/LICZENIE-POWTORZEN.md).
- **Wysyłanie próbek działa widocznie:** zegarek pokazuje „Czeka na wysłanie / Na iPhonie / Nie wysłano / iPhone nie
  połączony”; na iPhonie **Ustawienia → Apple Watch → Próbki powtórzeń** (lista, „ile naprawdę”, **Wyślij do analizy**,
  usuń), pliki także w aplikacji **Pliki** (Na iPhonie › Habcore Gym › RepSamples).
- Serwer: `POST /api/rep-samples` (tylko zalogowany, tylko własne, ≤ 600 KB, 60/h) – działa, gdy serwer dostanie obrazy z `next`;
  do tego czasu „Wyślij do analizy” pokaże „Nie udało się wysłać” (pliki zostają w telefonie i w aplikacji Pliki).
- Adres serwera bez zmian: `https://app.habcore.pl` z zapasem (jak w habcore-22). Budowa w Xcode jak przy habcore-22.

**Test:** zegarek → Licznik powtórzeń → Tryb testowy wł. → 2–3 serie (z chwytem sztangi przed pierwszym powtórzeniem
i krótką przerwą w środku) → wynik = zrobione → „Wyślij próbki na iPhone’a” → zegarek pisze „Na iPhonie: …” →
iPhone: Ustawienia → Apple Watch → Próbki powtórzeń → wpisz liczbę → „Wyślij do analizy” → „Wysłano”.

---

# Habcore Gym – wydanie habcore-22 (zegarek i kalorie kl29, 0039–0041), 2.12.2026

**Też w tym wydaniu (serwer już je ma):**
- **0039 – jeden trening na żywo na konto:** „Trenuj jako klient” dołącza do treningu, który klient już prowadzi
  (ćwiczenia trenera trafiają do klienta), bez gubienia pracy żadnej ze stron.
- **0040 – trening grupowy:** ciężar i powtórzenia można wpisać z klawiatury, nie tylko przyciskami − / +.
- **0041 – nazwy:** trening prowadzony przez trenera nazywa się wszędzie „Trening z trenerem – imię” (z planem:
  „Nogi – Trening z trenerem – imię”, grupowy: „Trening grupowy z trenerem – imię”), także w Apple Zdrowie.
- Adres serwera bez zmian: `https://app.habcore.pl`, z zapasem na stary adres (jak w habcore-21).


**Co było źle (habcore-21):** przy każdym wybudzeniu zegarek czytał jeszcze raz ostatni kontekst od iPhone'a, jaki system
miał – często sprzed treningu, kilka godzin stary. Zegarek brał go za telefon z cofniętym zegarem i „widział”, że na
iPhonie nie ma treningu: pokazywał „Zakończony na iPhonie”, **kończył i zapisywał sesję Apple Zdrowie**, a gdy chwilę później
przyszedł aktualny stan, zaczynał nową – stąd kcal od 0 i dziury w tętnie. (Błąd przyszedł z kl24b „zegarek pyta telefon”;
w openGym kontekst czytany jest tylko przy uruchomieniu, więc tam tego nie ma.) Do treningu na koniec trafiały kcal tylko
z ostatniego kawałka sesji, a w Apple Zdrowie było kilka krótkich treningów.

**Co nowego**
- Po wybudzeniu zegarek pokazuje od razu ostatni znany stan i liczby z trwającej sesji (bez zerowania); stary kontekst nie
  jest już brany. Trening na zegarku kończy się tylko wtedy, gdy telefon jawnie poda, że go zapisał albo odrzucił
  (nowa lista `ended` w danych dla zegarka) – nigdy z braku danych. Jedna sesja Apple Zdrowie na cały trening.
- **Tętno i aktywne kcal na żywo** jak w aplikacji Trening: na zegarku tętno co ~2 s, kcal co ~3 s (suma z sesji, rośnie przez
  cały trening); na iPhonie w nagłówku treningu „· ❤ 128 · 85 kcal” i tętno w Live Activity / Dynamic Island – zegarek wysyła
  je co ~5 s, gdy telefon jest w zasięgu. Na koniec zapis sumy kcal do treningu (jak dotąd).
- Typ sesji bez zmian: trening siłowy (`traditionalStrengthTraining`), sesja treningowa z `HKLiveWorkoutDataSource`.
- **Jedna sesja Apple Zdrowie na trening**, zapis tylko raz, przy prawdziwym końcu. Zabezpieczenie: sesja krótsza niż
  1 min bez żadnej serii nie jest zapisywana (odrzucana), więc nie powstają puste treningi 0:00.
- **Sprzątanie pustych treningów** (tylko na prośbę): na zegarku, ekran startowy (bez treningu) → na dole **„Puste
  treningi”** → „Usuń puste treningi” → potwierdź. Usuwa wyłącznie treningi zapisane przez Habcore Gym na zegarku,
  krótsze niż 2 min, z ostatnich 7 dni (z ich kcal). Treningów innych aplikacji nie dotyka; nic nie dzieje się samo.
- Typ treningu w Zdrowiu (bez zmian, jak w openGym): liczony z ćwiczeń zaplanowanych w treningu – jeśli jest choć jedno
  siłowe, „Trening siłowy”; tylko kardio – rodzaj tego kardio (np. marsz → „Chód w pomieszczeniu”). Typ ustala się przy
  starcie sesji i potem się nie zmienia. „Indoor Walk” oznacza, że w chwili startu sesji trening miał tylko kardio
  (np. marsz, a ćwiczenia siłowe doszły później) – przy ciągłym restartowaniu w habcore-21 powtarzało się to wiele razy.
  Propozycja na później (decyzja właściciela): typ „Trening siłowy”, gdy w planie są jakiekolwiek ćwiczenia siłowe.
- **Kalorie jak w aplikacji Trening.** Trening zapisuje do Zdrowia zegarek (jedna sesja, Active + spoczynkowe =
  Total, źródło Apple Watch); iPhone nie dokłada drugiego. Gdy zapisuje iPhone (trening bez zegarka): aktywne kcal =
  **suma z Apple Zdrowie za cały czas treningu** (wszystko, co zmierzył zegarek, w dowolnych kawałkach), plus energia
  spoczynkowa → Total. Szacunek tylko, gdy w Zdrowiu nie ma żadnych danych. iPhone zapyta raz o zgodę na
  „Energię spoczynkową” (zaznacz).
- **W Habcore** świeży trening bez zmierzonych kcal dostaje tę samą sumę z Apple Zdrowie sam (do 12 h po końcu).
- **Poprawa starszych treningów – tylko za zgodą:** Ustawienia → Apple Zdrowie → „Przelicz kalorie z Apple Zdrowie”
  → lista „trening: stare → nowe kcal” (ostatnie 7 dni) → „Zmień”. Zmienia kcal w Habcore i zapisuje te treningi do
  Apple Zdrowie jeszcze raz (zastępuje kopię iPhone'a, np. 138 → ~438 kcal). Kopii zapisanych przez zegarek nie rusza.
- Trener w panelu na żywo nie widzi jeszcze tętna / kcal na bieżąco (tylko tętno serii) – na później.

**Test:** trening na iPhonie → zegarek go pokazuje → opuść rękę na 1–2 min, podnieś (kilka razy) → nie ma „Zakończony na
iPhonie”, kcal na zegarku rośnie i nie wraca do 0, tętno bez przerwy; na iPhonie w nagłówku treningu tętno i kcal zmieniają się
co kilka sekund → zakończ → w Apple Zdrowie **jeden** trening z pełnym czasem i kcal, w aplikacji te same kcal.
Potem: zegarek → „Puste treningi” → „Usuń puste treningi” → w Fitness znikają krótkie „Indoor Walk” z habcore-21
(prawdziwe treningi zostają). Na iPhonie: Ustawienia → Apple Zdrowie → „Przelicz kalorie z Apple Zdrowie” → przy
treningu z 1.12 widać np. 138 → ok. 438 kcal → „Zmień” → w Fitness ten trening ma nowe Active i Total.

**Budowa w Xcode – jak przy habcore-21** (ten sam identyfikator, trzy targety, Clean Build Folder, Run).

---

# Habcore Gym – wydanie zbiorcze habcore-21 (kl26–kl30, nowy adres app.habcore.pl), 1.12.2026

**Nowy adres serwera w aplikacji: `https://app.habcore.pl`** (przeprowadzka na Mikrusa). **Zainstaluj tę wersję dopiero po
przeprowadzce, gdy https://app.habcore.pl/api/health odpowiada.** Zapas: dopóki nowy adres nie odpowiada (brak DNS, serwer
jeszcze nie stoi), aplikacja zostaje przy starym `sv.metin2sp.pl/opengym` (albo na nim loguje nowego użytkownika) i sama
przechodzi na nowy adres przy którymś kolejnym uruchomieniu, gdy ten zacznie odpowiadać. Telefony zalogowane wcześniej
przechodzą razem z tokenem (bez ponownego logowania).

Poza tym od habcore-20 (oprócz opisanych niżej kl26–kl29): **trening na żywo na stronie www** (kl28), **ulubione trenerów**
i „Ulubione” = historia klienta, brak okna końca treningu przy zakończeniu z zegarka/telefonu tam, gdzie zbędne, automatyczne
zakończenie zapomnianego treningu, trening z jednym ćwiczeniem, odrzucenie treningu przez trenera zamyka kanał na żywo,
przycisk „Zakończ trening” liczy tylko ćwiczenia planu, bez kalendarza adwentowego (łatki 0032–0038).

**Dlaczego dotąd nie działało**
- Powiadomienia o polubieniu / komentarzu / notatce / zaproszeniu szły **tylko jako Web Push**. Aplikacja na iPhonie to
  strona w WebView, a iOS daje Web Push wyłącznie stronie dodanej do ekranu początkowego (Safari, iOS 16.4+), nie WebView.
  Aplikacja nie rejestrowała się do niczego, więc serwer nie miał dokąd wysłać. Push Apple (APNs) wymaga płatnego konta.
- Dynamic Island: kod Live Activity był, ale rozszerzenie widżetu było wycięte z projektu dla darmowego konta.

**Co nowego**
- **Live Activity / Dynamic Island** w czasie treningu (iOS 17+, iPhone 14 Pro i nowsze; starsze – ekran blokady):
  nazwa treningu, ćwiczenie i seria, czas treningu, odpoczynek z odliczaniem, tętno (z zegarka), przyciski „Zapisz serię” /
  „Pomiń przerwę”. Zaczyna się przy starcie treningu (aplikacja na wierzchu – tak wymaga iOS), aktualizuje się przy każdej
  zmianie, kończy z treningiem. Także trening z zegarka (po otwarciu aplikacji z powiadomienia „Trening na Apple Watch”)
  i Trening z kumplem. Nowe rozszerzenie **OpenGymWidgets** (identyfikator `….widgets`, bez App Groups) = 3. identyfikator.
- **Powiadomienia o aktywności** (Ustawienia → Powiadomienia → „Powiadamiaj o aktywności”): polubienia, komentarze,
  notatki trenera, zaproszenia do treningu z kumplem, zmiany trenera. Przy otwartej aplikacji – od razu (dymek „Pokaż”);
  przy zamkniętej – telefon sprawdza w tle, gdy iOS pozwoli (zwykle po kilkudziesięciu minutach do kilku godzin; wcale po
  zamknięciu aplikacji gestem w przełączniku i w trybie niskiego zużycia energii); po otwarciu – zawsze od razu.
  Liczba nieprzeczytanych na ikonie; znika po otwarciu aplikacji. Przy starcie raz pyta o zgodę (z wyjaśnieniem).
- **Tylko pion** (iPhone i Android): aplikacja nie obraca się w poziom przy włączonym autoobracaniu. Na Androidzie znika
  Ustawienia → Trening → „Orientacja ekranu” (wcześniejszy wybór „Poziomo” przestaje działać). iPad zostaje obrotowy
  (wielozadaniowość iPadOS tego wymaga). Filmy ćwiczeń na pełnym ekranie też w pionie (z czarnymi paskami).
- **Nie wygaszaj ekranu podczas treningu** (kl29): w aplikacji natywnie – iPhone: wyłączona autoblokada (UIApplication
  isIdleTimerDisabled, każdy iOS), Android: FLAG_KEEP_SCREEN_ON – tylko gdy trwa trening (zwykły, na żywo z trenerem, z kumplem,
  prowadzony przez trenera), nie w pauzie, z powrotem po zakończeniu / odrzuceniu. Przełącznik w Ustawienia → Trening (domyślnie
  włączony). Na stronie www działało już wcześniej (Screen Wake Lock: Safari iOS 16.4+, Chrome); w aplikacji wcześniej nie działało,
  bo WebView na iPhonie ma tę funkcję dopiero od iOS 18.4 (i niepewnie), a na Androidzie wcale. Nowa wtyczka KeepAwake (iOS + Android).
- **Ważenia z Apple Zdrowie** (błąd habcore-20): import był, ale za przełącznikiem Ustawienia → Integracje → Apple Zdrowie →
  „Ważenia z innych aplikacji”, domyślnie wyłączonym na każdym nowym telefonie (Habcore = nowa aplikacja dla iOS) – stąd ani jedno
  ważenie. Teraz: telefon, który zapisuje do Apple Zdrowie (uprawnienie do Wagi jest wtedy dane), pobiera ważenia sam; w **Ciało** stały
  przełącznik „Pobieraj ważenia z Apple Zdrowie” (na Androidzie – z Health Connect; prosi też o tkankę tłuszczową i beztłuszczową masę);
  pierwszy odczyt na iPhonie z 90 dni (było 30), bez duplikatów (po identyfikatorze próbki, także tych wziętych kiedyś przez openGym),
  własne zapisy Habcore pomijane. Nowe ważenia: przy każdym otwarciu aplikacji / powrocie na wierzch i co 10 min, gdy jest otwarta
  (nie w tle: budzenie przez HealthKit wymaga uprawnienia background-delivery, a dziennik ważeń żyje w aplikacji – po otwarciu
  i tak dochodzą od razu).
- **Push Apple przygotowany** (po zakupie Apple Developer 99 USD/rok): klucz `.p8` na serwer + `APNS=on`,
  `ustaw-push.command` w projekcie, płatny zespół w Xcode – instrukcja `docs/APNS.md`. Domyślnie wyłączony.

- **„Jeszcze trenujesz?” po treningu zakończonym na zegarku** (kl27, zgłoszenie właściciela): to było lokalne
  przypomnienie iPhone'a, zaplanowane na 45 min po ostatniej serii, którą widział telefon. Gdy trening kończył się na
  zegarku (albo synchronizacją), a aplikacja na telefonie była w tle lub iOS ją zamknął, nikt go nie odwołał. Teraz
  każda czynność zegarka w treningu (seria, zakończenie, odrzucenie) od razu je odwołuje, także w tle, a aplikacja
  po ponownym uruchomieniu bez treningu zawsze je kasuje.
  **Test:** trening na iPhonie → zablokuj telefon → kilka serii i „Zakończ” na zegarku → odczekaj 50 min →
  na iPhonie nie ma „Jeszcze trenujesz?”. Drugi test: to samo, ale po zakończeniu zamknij aplikację na iPhonie
  gestem i otwórz ją ponownie – też bez przypomnienia.

**Budowa w Xcode – jak zawsze, plus jeden target:** nowy folder z zipu → `ustaw-identyfikator.command` z **tym samym
identyfikatorem co ostatnio** (zmienia teraz też `….widgets`) → Personal Team w **App, OpenGymWatch i OpenGymWidgets** →
Clean Build Folder → Run (na starą wersję). Xcode doda jeden nowy App ID (limit 10 na 7 dni).
**Nie uruchamiaj `ustaw-push.command`** na darmowym koncie (Personal Team nie podpisze pushy).

**Co kliknąć na iPhonie**
1. Przy pierwszym uruchomieniu: „Włącz powiadomienia” → iOS „Pozwól”. Jeśli kiedyś odmówiono: Ustawienia iPhone’a →
   Habcore Gym → Powiadomienia → Zezwalaj (Banery, Dźwięki, **Plakietki**).
2. Ustawienia iPhone’a → Habcore Gym → **Odświeżanie w tle** = wł. (i Ustawienia → Ogólne → Odświeżanie w tle = wł.).
3. Ustawienia iPhone’a → Habcore Gym → **Aktywności na żywo** = wł. (Live Activity / Dynamic Island).
4. Nie zamykaj Habcore Gym gestem w przełączniku aplikacji (iOS wtedy nie budzi jej w tle).

**Co przetestować (15 min)**
1. Trening na iPhonie → zablokuj telefon: na ekranie blokady karta treningu; iPhone 14 Pro+: wyspa z ćwiczeniem/czasem.
   „Zapisz serię” z ekranu blokady, odpoczynek odlicza; „Zakończ” w aplikacji → karta znika.
2. Start na zegarku → powiadomienie „Trening na Apple Watch” → dotknij → trening na telefonie i Dynamic Island (tętno z zegarka).
3. Trening z kumplem: u obu Dynamic Island z własnym treningiem.
4. Ustawienia → Powiadomienia → „Wyślij testowe powiadomienie” → wyjdź na ekran początkowy → zanotuj, po jakim czasie przyszło
   (może to być godzina+; otwarcie aplikacji pokazuje je od razu).
5. Drugie konto daje like Twojemu treningowi przy otwartej aplikacji → dymek „{imię} lubi twój trening” w ciągu minuty; przy zamkniętej –
   powiadomienie później, liczba na ikonie; dotknięcie otwiera Społeczność.
6. Trener dodaje notatkę do treningu klienta → u klienta powiadomienie o notatce (dotknięcie otwiera trening).
7. Pion: włącz autoobracanie, w treningu obróć telefon w poziom → aplikacja zostaje w pionie (iPhone i Android); film ćwiczenia
   na pełnym ekranie też w pionie. Dynamic Island / ekran blokady bez zmian.
8. Ważenia: otwórz Ciało → przełącznik „Pobieraj ważenia z Apple Zdrowie” jest włączony (sam, gdy zapis do Zdrowia był włączony) →
   po chwili na liście ważenia z ostatnich dni (np. 27.11 – 84 kg) z ikoną Zdrowia, każde raz; nowe ważenie z wagi → otwórz aplikację →
   pojawia się w ciągu kilku sekund.
9. **Nie wygaszaj ekranu podczas treningu** (kl29): Ustawienia → Trening → przełącznik włączony (domyślnie). Ustaw autoblokadę
   iPhone'a na 30 s → zacznij trening i odłóż telefon na 2 min → ekran nie gaśnie. Zakończ albo odrzuć trening → po 30 s ekran
   gaśnie jak zwykle. Wstrzymany trening też pozwala ekranowi zgasnąć. Wyłącz przełącznik → w treningu ekran gaśnie po 30 s.
   Wyjście do innej aplikacji i powrót → nadal nie gaśnie. Na Androidzie tak samo (limit czasu ekranu z ustawień telefonu).
   Działa też w treningu na żywo z trenerem i w Treningu z kumplem.

---

# Habcore Gym – wydanie zbiorcze kl23–kl25 (po habcore-19), 29.11.2026

Najnowsze wydanie `habcore-NN` w GYMFORHABORE → Releases (pliki: `HabcoreGym-xcode.zip`, `HabcoreGym-debug.apk`).
Zawiera wszystko z habcore-19 (kl15–kl22, opis niżej) i doszło:

- **Trening z kumplem:** Trenuj → „Wybierz inny trening” → „Trenuj z kumplem”; zaproszenie ze Społeczności albo kodem / QR;
  kumpel: karta zaproszenia albo „Dołącz do kumpla”. Te same ćwiczenia na żywo, każdy ze swoimi ciężarami, podgląd serii
  partnera, zamiana / usunięcie ćwiczenia tylko u siebie, „Trening z: …” w historii.
- **Apple Watch ↔ iPhone:** trening zaczęty na zegarku przy aplikacji w tle → powiadomienie „Trening na Apple Watch”;
  otwarcie zegarka zawsze pokazuje trening trwający na telefonie; Ustawienia → Apple Watch mówi, czemu zegarek się nie otworzył.
- **Kalorie z zegarka** trafiają do treningu na telefonie (bez zegarka: szacunek „ok. N kcal”); kalorie w podsumowaniu,
  w historii, u trenera i na karcie w Społeczności (przełącznik „Kalorie treningu”).
- **Wykres tętna** w podsumowaniu, historii i u trenera: linia z odczytów co 5 s (z Apple Zdrowie, po treningu z zegarkiem),
  serie jako pasy, strefy (gdy w „Ciele” jest data urodzenia), dotknięcie pokazuje wartość; starsze treningi – słupki per seria.
- **Notatka trenera** wpisana w czasie prowadzenia treningu jest podpisana „Maciej · Trener” (nie imieniem klienta);
  daty notatek po polsku („29 lis, 19:17”).
- Polityka prywatności i Regulamin: pkt 6b „Trening z kumplem”, tętno i kalorie (bez nowej akceptacji).

**Budowa w Xcode – jak zawsze:** nowy folder z `HabcoreGym-xcode.zip` → `ustaw-identyfikator.command` z **tym samym
identyfikatorem co ostatnio** → ten sam Personal Team dla App i OpenGymWatch → Product → Clean Build Folder → Run na iPhonie
(instalacja na starą wersję, nie usuwaj aplikacji). Zegarek **z tej samej budowy**: na iPhonie aplikacja Watch → Habcore Gym →
Zainstaluj / Aktualizuj. Przy pierwszym uruchomieniu zgódź się na powiadomienia i na Zdrowie (tętno, aktywna energia).

**Co przetestować (10 min):**
1. Zegarek → telefon: aplikacja na iPhonie w tle, na zegarku Start → powiadomienie „Trening na Apple Watch” → dotknij → trening na telefonie.
2. Telefon → zegarek: Start na iPhonie → zegarek otwiera ten trening; zamknij aplikację na zegarku i otwórz ponownie → ten sam trening.
3. Seria na zegarku widać na telefonie i odwrotnie; „Zakończ” na jednym kończy na drugim.
4. Po treningu z zegarkiem: w podsumowaniu kalorie bez „ok.” (z zegarka) i – po chwili, gdy telefon odczyta Zdrowie – wykres tętna z linią.
5. Trening z kumplem na dwóch telefonach: zaproszenie, dołączenie, nowe ćwiczenie dociera do kumpla, zakończenie u obu.
6. Notatka trenera: trener prowadzi trening na żywo i dodaje notatkę do treningu → u klienta „Maciej · Trener”, bez „Edytuj”.

**Android:** `HabcoreGym-debug.apk` z tego wydania (przy „konflikcie podpisu” odinstaluj starą wersję – dane wrócą z serwera).

---

# Habcore Gym – wydanie zbiorcze habcore-19 (kl15–kl22), 28.11.2026

Najnowsze wydanie `habcore-NN` w GYMFORHABORE → Releases. Zawiera wszystko z poprzedniego wydania
(niżej, kl10–kl14 + liczenie powtórzeń) i doszło:

- **Planowanie treningów przez trenera** (godziny, powtarzanie, „Mój grafik”, kalendarz trenera) i karta
  „Zaplanowane z trenerem” (3 najbliższe + „Pokaż więcej”), kropki zaplanowanych dni w kalendarzach.
- **Kalendarz Google / Apple / Outlook:** odbyte treningi „✓ Nazwa” w godzinach treningu, plan tylko
  na przyszłe dni, terminy „Trening · prowadzi {imię}”, wszystko po polsku.
- **Polski w całej aplikacji:** nazwy ćwiczeń „Polska nazwa (English Name)” po dwóch przeglądach,
  własne polskie wybieraki daty i godziny (24 h, tydzień od poniedziałku), dni Passy po polsku,
  polskie okna uprawnień iPhone'a, zegarek („Wskaźniki”), Siri („Tygodnie z rzędu”).
- **Społeczność** (dobrowolna, ze zgodą): tablica treningów siłowni, obserwowanie, polubienia, komentarze,
  profile, podsumowanie tygodnia, zgłaszanie, blokowanie, moderacja trenerów.
- **Kalistenika** (Ćwiczenia → Kalistenika): 244 umiejętności z filmami, odblokowywanie z treningów,
  trenowanie gałęzi jako drabinki.
- **Ciało:** cel (redukcja / masa / utrzymanie) i kolor różnicy wagi według celu, poprawiona historia
  i przełącznik wykresów.
- **Trening z kumplem** (kl23): wspólne ćwiczenia na żywo, każdy ze swoimi ciężarami; zaproszenie ze
  Społeczności albo kodem / QR; na iPhonie zaproszenie widać jako kartę w aplikacji (bez powiadomień push).
  Do przetestowania na dwóch telefonach: Trenuj → „Trenuj z kumplem”, drugi telefon „Dołącz”.
- **Apple Watch ↔ iPhone, start treningu** (kl24):
  - trening zaczęty na zegarku, gdy aplikacja na iPhonie jest w tle albo zamknięta: na iPhonie pojawia się
    powiadomienie „Trening na Apple Watch” – dotknięcie otwiera aplikację i trening zaczyna się też na telefonie
    (wcześniej telefon nic nie pokazywał, dopóki nie otworzyło się aplikacji);
  - trening zaczęty na iPhonie, gdy zegarek się nie otworzył: Ustawienia → Apple Watch pod „Otwórz na zegarku”
    mówi, dlaczego (brak aplikacji na zegarku, brak połączenia, odmowa Apple Zdrowia);
  - otwarcie aplikacji na zegarku zawsze pokazuje trening trwający na iPhonie (zegarek sam o niego pyta);
    pusty trening zaczęty na zegarku ustępuje treningowi z telefonu;
  - trening zaczęty na zegarku widzi teraz na żywo trener i kumpel (serwer przyjmował tylko krótsze identyfikatory).
- Integracje zawsze włączone, przypomnienia z instrukcją dodania do ekranu głównego, brak „przełożono”
  przy zwykłym wyborze treningu, „Plany”, „Style”, „Samopoczucie”; bez asystenta AI.

**Budowa w Xcode – tak samo jak poprzednio** (kroki niżej): nowy folder z `HabcoreGym-xcode.zip`,
`ustaw-identyfikator.command` z **tym samym identyfikatorem co ostatnio**, ten sam Personal Team dla App
i OpenGymWatch, Clean Build Folder, Run, instalacja na starą wersję (nie usuwaj aplikacji).

**Test zegarka (kl24):** iPhone i zegarek z tym samym wydaniem (zegarek zainstalowany z tego samego
`App.xcworkspace` – aplikacja Watch → Habcore Gym → zainstaluj/aktualizuj), powiadomienia dla Habcore Gym włączone.
1. Aplikacja na iPhonie w tle → na zegarku Start → na iPhonie powiadomienie → dotknij → trening jest na telefonie.
2. Aplikacja na iPhonie otwarta → na zegarku Start → trening pojawia się na telefonie od razu.
3. Trening na iPhonie → zegarek sam otwiera Habcore Gym z tym treningiem. Jeśli nie: Ustawienia → Apple Watch –
   pierwsza linia (stan połączenia) i linia pod „Otwórz na zegarku” (powód) – zrzut ekranu.
4. Trening trwa na iPhonie, zegarek był uśpiony / aplikacja zamknięta → otwórz Habcore Gym na zegarku → od razu ten
   trening (nie lista planów).
5. Seria odhaczona na zegarku jest na telefonie i odwrotnie; „Zakończ” na jednym kończy na drugim.

**Android:** plik `HabcoreGym-debug.apk` z tego wydania. Jeśli Android odmówi instalacji na poprzednią
wersję („konflikt podpisu”), odinstaluj starą aplikację Habcore Gym Test i zainstaluj nową – dane są na
serwerze, po zalogowaniu wrócą (dane tylko z telefonu, niezsynchronizowane, przepadną).

---

# Habcore Gym – wydanie zbiorcze na iPhone'a i Apple Watch (kl10–kl14 + liczenie powtórzeń)

Jedno wydanie `habcore-NN` z GitHub Actions (GYMFORHABORE → Releases, najnowsze). Zawiera wszystko,
co od ostatniej instalacji trafiło na serwer, oraz liczenie powtórzeń na zegarku.
Serwer (strona) ma już te zmiany. To wydanie zmienia tylko aplikację na telefonie i zegarku.

## Co nowego

1. **Utracony dostęp → „Zapytaj trenera”** (kl10). Klient nie wpisuje poleceń serwera. Trener daje mu kod,
   klient ustawia nowe hasło.
2. **Regulamin i Polityka prywatności** (kl11). Przy rejestracji i przy pierwszym logowaniu starszego konta
   trzeba zaznaczyć zgody, w tym osobną zgodę na dane o zdrowiu. Usunięte: trener AI, Zepp, meldowanie
   się w siłowni (NFC) i dodatkowe integracje. Działa link do kalendarza (Google, Apple, Outlook).
3. **Arkusz dnia** (kl11.1). Dzień z treningiem pokazuje „Treningi tego dnia”, a nie „Odpoczynek”.
4. **Aplikacja bez parowania** (kl12). Na starcie jest to samo co na stronie: logowanie hasłem,
   **Rejestracja** (kod zaproszenia + zgody) i **Utracony dostęp?**. Nie trzeba podawać adresu serwera.
   W Ustawieniach → Konto nie ma już „Serwer i synchronizacja” ani „Sparuj aplikację mobilną”.
   Jest tam „Wyloguj się”. Synchronizacja działa sama.
5. **Passa** zamiast „serii” (kl12). Na ekranie Start jest karta z tygodniami, bieżącym tygodniem
   i najlepszą passą. Objaśnienie pojawia się tylko raz, potem jest pod ikoną „i”.
6. **Ciało** (kl13): ważenia, BMI z kategorią, skład ciała (tłuszcz, mięśnie, woda…), wykresy, historia
   i eksport. Wymaga płci, daty urodzenia i wzrostu, które może też wpisać trener.
7. **Treningi** (kl14):
   - zakładka w Statystykach (Statystyki | Treningi | Ciało) z kartami treningów, filtrami (okres,
     ćwiczenie, plan) i wyszukiwarką;
   - karta „Ostatni trening” na Start;
   - w podsumowaniu treningu: porównanie z poprzednim takim samym treningiem, mapka mięśni, rekordy
     oraz **notatki jak komentarze**. Piszą w nich klient i trener (oznaczony „Trener”), każdy może
     edytować i usuwać tylko swoje notatki, a o nowej notatce przychodzi powiadomienie.
   - W panelu siłowni trener ma przy kliencie przycisk **Treningi** z tym samym feedem i kalendarzem.
8. **Kalendarz dnia** (kl14). Kliknięcie dowolnego dnia w każdym kalendarzu pokazuje treningi tego dnia
   oraz przycisk, który zależy od dnia:
   - dzień miniony: „Dodaj trening w tym dniu”;
   - dziś: „Zacznij trening”;
   - dzień przyszły: zaplanowanie treningu.
9. **Apple Watch: automatyczne liczenie powtórzeń** w 30 ćwiczeniach ze sztangą, hantlami i na wyciągu.
   Szczegóły są w `docs/LICZENIE-POWTORZEN.md`, skrót poniżej.

## Jak zbudować w Xcode (darmowe Apple ID)

1. GitHub → GYMFORHABORE → **Releases** → najnowsze `habcore-…` → pobierz **HabcoreGym-xcode.zip**.
   Rozpakuj do **nowego** folderu bez spacji, np. `~/HabcoreGym-xcode-NN`.
2. **Identyfikator: ten sam co ostatnio.** Darmowe konto pozwala na 10 nowych identyfikatorów w ciągu 7 dni.
   Zamknij Xcode, kliknij dwukrotnie `ustaw-identyfikator.command` (w Finderze: prawy klik → Open)
   i wpisz **dokładnie ten identyfikator, którego użyłeś przy poprzedniej instalacji**, np. `pl.habcore.gym.sylwester`.
   Skrypt ustawi zegarek (`….watchkitapp`) i jego powiązanie z iPhone'em.
3. Otwórz `frontend/ios/App/App.xcworkspace`, nie `.xcodeproj`.
4. **Signing & Capabilities:**
   - TARGETS **App**: „Automatically manage signing”, Team: Twój **Personal Team**;
   - TARGETS **OpenGymWatch**: **ten sam** Personal Team.
   - HealthKit zostaje w obu targetach.
5. **Product → Clean Build Folder** (Shift+Cmd+K).
6. Schemat **App**, urządzenie: Twój iPhone (podłączony, odblokowany) → **Product → Run** (Cmd+R).
   Aplikacja zegarka buduje się razem z aplikacją na iPhone'a.
7. **Zainstaluj na starą wersję, nie usuwaj aplikacji z telefonu.** Przy usunięciu znikają dane lokalne
   i zgody Apple Zdrowie. Przy pierwszym logowaniu dane, które były na telefonie, scalają się z serwerem.
8. Zegarek: aplikacja Watch na iPhonie → Habcore Gym → **Zainstaluj**. Możesz też w Xcode wybrać schemat
   **OpenGymWatch** z zegarkiem jako urządzeniem → Run.
9. Podpis jest ważny 7 dni. Potem wystarczy w Xcode ponownie zrobić Run z tym samym identyfikatorem.

Jeśli Xcode zgłosi błąd, zrób zrzut z Report navigator (Cmd+9) albo skopiuj linie z `error:`.

## Co przetestować

| # | Co | Jak | Dobrze, gdy |
|---|---|---|---|
| 1 | Logowanie w aplikacji | Po instalacji otwórz aplikację i zaloguj się hasłem | Nie pyta o serwer. Po zalogowaniu są Twoje treningi. |
| 2 | Rejestracja i zgody | „Rejestracja” → kod zaproszenia, hasło, zaznacz obie zgody (testowe konto) | Bez zgód nie przechodzi, a z nimi konto powstaje |
| 3 | Utracony dostęp | „Utracony dostęp?” → „Mam kod” (kod z panelu admina) | Nowe hasło działa, aplikacja się loguje |
| 4 | Ustawienia → Konto | Zajrzyj | Nie ma „Serwer i synchronizacja” ani „Sparuj”. Jest „Wyloguj się”. |
| 5 | Passa | Karta na Start → szczegóły; kliknij „i” | Objaśnienie pokazuje się tylko raz |
| 6 | Ciało | Statystyki → Ciało → profil → Ważenie | BMI z kategorią, wykres, historia |
| 7 | Treningi i notatki | Statystyki → Treningi → karta → dopisz notatkę | Notatka jest w wątku. Trener widzi ją w panelu (Siłownia → klient → Treningi) i odpowiada. Odpowiedź widać po otwarciu aplikacji, a na stronie przychodzi powiadomienie. |
| 8 | Kalendarz dnia | Kliknij dzień w tygodniu na Start, w kalendarzu Passy i na mapie w Statystykach | Treningi tego dnia oraz „Dodaj trening w tym dniu” albo „Zacznij trening” |
| 9 | **Zegarek po zalogowaniu (bez parowania)** | Na iPhonie zaloguj się hasłem, otwórz Habcore Gym na zegarku i zacznij trening na iPhonie | Zegarek pokazuje trening, a seria zrobiona na zegarku trafia na iPhone'a i na serwer |
| 10 | Licznik powtórzeń | Niżej | Policzone ≈ wykonane |

### Licznik powtórzeń: test

1. Na zegarku: ekran startowy (bez treningu) → przewiń na dół → **Licznik powtórzeń**:
   - „Automatyczne liczenie powtórzeń” wł. (domyślnie);
   - **„Tryb testowy liczenia” wł.**
   Na iPhonie: Ustawienia → Zdrowie włączone, bo bez tego liczenie przerywa się po opuszczeniu nadgarstka.
2. Trening z 5–8 ćwiczeniami z listy 30 (lista w `docs/LICZENIE-POWTORZEN.md`), 3 serie po 10.
3. Na stronie serii: **Licz automatycznie** → seria → wynik po ~5 s bez ruchu (albo **Stop**).
   **Zanim poprawisz, zapisz, ile zegarek policzył.** Potem popraw koroną albo przyciskami −/+ i **Zapisz**.
4. Tabelka: ćwiczenie (ID), seria, zegarek, naprawdę, uwagi.
5. Sprawdź też:
   - ćwiczenie jednorącz z zegarkiem na złej ręce (przycisk ma zniknąć);
   - anulowanie przyciskiem ✕;
   - korektę koroną.
6. Próbki: zegarek → Licznik powtórzeń → **Wyślij próbki na iPhone'a**.
   Potem Mac → Finder → iPhone → Pliki → Habcore Gym → folder `RepSamples` → spakuj i prześlij razem z tabelką.
7. Po testach wyłącz tryb testowy i stuknij **Usuń próbki**.

## Otwarte sprawy

- **Zegarek po logowaniu bez parowania** nie był sprawdzony na fizycznym iPhonie, bo nie mieliśmy urządzenia.
  Kod jest ten sam co po parowaniu (token zapisany w tym samym miejscu), ale to trzeba przetestować (punkt 9 tabeli).
- **Apple Zdrowie: zapis % tłuszczu i masy beztłuszczowej** nie jest zrobiony, bo wtyczka Zdrowia nie ma tych
  typów zapisu. Zostaje na później.
- **LEGAL_VERSION** nie został podniesiony po dopisaniu do polityki danych ciała i notatek (ten sam cel i ta sama zgoda).
  Jeśli wszyscy mają zaakceptować politykę ponownie, trzeba go podnieść na serwerze.
- **Logowanie kluczem dostępu w aplikacji** jest ukryte, bo wymaga associated domains na docelowym serwerze
  (do zrobienia po przenosinach na Mikrusa).
- **Powiadomienia o notatkach** idą jako Web Push: do przeglądarki i do strony dodanej do ekranu
  początkowego, jeśli są włączone powiadomienia. Aplikacja na iOS (Xcode) nie ma Web Push (Apple pozwala
  na nie tylko przez APNs, którego tu nie ma), więc w niej nowa notatka pojawia się dopiero po otwarciu
  aplikacji (synchronizacja). Do testu w punkcie 7 trener niech używa strony z włączonymi powiadomieniami.
- **Wydanie habcore-17** powstało przypadkiem z gałęzi liczenia powtórzeń. Nie jest potrzebne, bo to wydanie
  ma wszystko. Możesz je usunąć: GitHub → Releases → habcore-17 → Delete (razem z tagiem).
