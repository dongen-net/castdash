# castdash

Houdt een touch-dashboard op een Google Nest Hub. Links bedien je de kamer via [Voto](docs/decisions/0003-voto-blijft-regelaar.md) (setpoint en aan/uit), rechts zie je wat energie en water vandaag kosten volgens de Kostenmonitor. Is de Hub klaar met iets anders, dan komt het dashboard vanzelf terug.

## Wat er op het scherm staat

- **Indicator onder de temperatuur**: raam open, ventilatieadvies, verwarmen, koelen, ontvochtigen of in rust. Er is er één tegelijk; een open raam gaat voor, want dan regelt Voto niet. Staat de thermostaat uit, dan is er geen indicator en zijn − en + niet te bedienen. Is de Voto niet bereikbaar of mislukt een wijziging, dan staat dat op dezelfde plek.
- **Aan/uit**: uit zet de Voto uit; aan zet hem terug in de laatste stand van voor het uitzetten. De app volgt die stand ook als je hem via Homey of op de Voto zelf wijzigt. Is er nog geen stand bekend, dan wordt het automatisch. De stand kiezen doe je in Homey of op de Voto.
- **Ring**: de kosten van vandaag, verdeeld over stroom, gas, water en vaste lasten, in de kleuren van het scherm van de Kostenmonitor.
- **Pijl met percentage**: groen onder vorig jaar, rood erboven. Het is het werkelijke kostenverschil met hetzelfde deel van dezelfde dag vorig jaar, tegen de tarieven van toen en zonder correctie voor het weer. Levert de Kostenmonitor dat verschil niet, dan blijft het percentage weg.
- **Avond**: van 21:00 tot 07:00 zijn de kleuren gedempt.

## Opbouw

| Map | Wat |
|---|---|
| `app/` | Homey-app `net.dongen.castdash`: zet het dashboard op de Hub en levert de pagina haar gegevens |
| `page/` | De statische pagina op de Hub, gehost op <https://dongen-net.github.io/castdash/> |
| `page-tests/` | Tests voor de pagina en een nagebootste Homey om haar op een computer te bekijken |
| `docs/decisions/` | Architectuurbesluiten |

## Installatie

Nodig: een Homey Pro met de Voto-app (en voor de kosten de Kostenmonitor), en een Google Nest Hub in hetzelfde netwerk.

```bash
cd app
npm ci
npx homey login
npm run homey:install
```

Daarna in de Homey-app:

1. Voeg een apparaat toe: CastDash → Nest Hub, en kies de Hub. Homey vindt hem via mDNS.
2. Open de instellingen van de CastDash-app en kies de Voto die bij deze Hub hoort.
3. Zet het apparaat aan. Doet de Hub niets, dan staat het dashboard er binnen een minuut.

Een nieuw apparaat staat uit, dus tijdens het koppelen verandert er nog niets op de Hub.

## Instellingen

| Instelling | Waar | Standaard |
|---|---|---|
| Dashboard tonen (aan/uit) | Apparaat | Uit |
| Tijdvenster, vanaf en tot | Apparaatinstellingen | 07:00 tot 23:00 |
| Gekoppelde Voto | App-instellingen | Geen |
| Sleutel | Leesbaar in de apparaatinstellingen, vernieuwen in de app-instellingen | Willekeurig bij het koppelen |

Een eindtijd voor de begintijd loopt over middernacht; gelijke tijden betekenen de hele dag.

### Wanneer de app cast

De app kijkt elke 45 seconden wat er op de Hub draait.

| Op de Hub | Aan en binnen het venster | Uit of buiten het venster |
|---|---|---|
| Niets of het ruststandscherm | Dashboard casten | Niets doen |
| Het eigen dashboard | Laten staan | Stoppen |
| Iets anders (muziek, video, andere cast) | Niets doen | Niets doen |

Lukt de verbinding niet, dan loopt de tussentijd op tot een kwartier. Na drie mislukte pogingen krijgt het apparaat een waarschuwing.

### Flowkaarten

- Actie: start of stop het tonen van het dashboard (hetzelfde als aan en uit).
- Conditie: het dashboard staat op de Hub, volgens de laatste controle.

## API

Basis: `https://<homey-ip-met-streepjes>.homey.homeylocal.com/api/app/net.dongen.castdash`

De eindpunten voor de pagina hebben geen Homey-token nodig, wel de Hub en de sleutel van die Hub. Klopt een van beide niet, dan volgt een 403.

| Verzoek | Invoer | Antwoord |
|---|---|---|
| `GET /state?hub=&key=` | | `DashboardState` in `app/app.ts`: kamer en kosten van vandaag |
| `PUT /setpoint` | `{ hub, key, value }` | `{ value }`, afgerond op de stap en begrensd op het bereik van de Voto |
| `PUT /power` | `{ hub, key, on }` | `{ on }`; de app kiest zelf de modus |

Een sleutel geeft alleen toegang tot de Voto die aan die Hub is gekoppeld. `/hubs`, `/hubs/:id/voto` en `/hubs/:id/key` zijn voor de instellingenpagina en vereisen een Homey-login.

## Ontwikkelen

```bash
cd app
npm test              # beslislogica, Cast-protocol, toegang
npm run typecheck
npm run lint
npm run validate      # homey app validate --level=publish
```

De pagina heeft geen build-stap:

```bash
node --test page-tests/*.test.mjs
node page-tests/fake-homey.mjs   # toont een adres om in de browser te openen
```

Een push naar `main` met wijzigingen in `page/` zet de pagina op GitHub Pages. Een dashboard dat al op een Hub staat, laadt de nieuwe versie pas bij de volgende cast. Een nieuwe versie van de app cast vanzelf opnieuw; zet anders het apparaat uit en weer aan.

## Bekende beperkingen

- De indicator toont wat Voto voor de kamer wil. Of de airco dat op dat moment ook kan (een andere kamer kan de richting bepalen), toont alleen de thermostaat zelf.
- De app ziet alleen wat via Cast draait. Fotolijst, bediening van lampen en andere eigen schermen van de Hub gelden als rust.
- Of een lopende timer of wekker in de Cast-status zichtbaar is, is nog niet gemeten.
- Een dashboard dat iemand wegveegt, komt bij de volgende controle terug. Zet het apparaat uit om dat te voorkomen.
- Verwijder je het apparaat terwijl het dashboard op de Hub staat, dan blijft het daar staan. Zet het apparaat eerst uit.
- De app ziet of de sessie op de Hub blijft bestaan, niet of de pagina goed is geladen.
- Tijdens het laden toont DashCast het volledige adres, met de sleutel, kort onderin het scherm.
- Zonder internet laadt de pagina niet: de Hub haalt haar op bij GitHub en het Cast-framework bij Google.
- Alleen de gewone Nest Hub wordt gevonden, niet de Nest Hub Max.
