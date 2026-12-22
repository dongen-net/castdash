# castdash

Houdt een touch-dashboard op een Google Nest Hub. Links bedien je de kamer via [Voto](docs/decisions/0003-voto-blijft-regelaar.md) (setpoint en modus), rechts zie je wat energie en water vandaag kosten volgens de Kostenmonitor. Is de Hub klaar met iets anders, dan komt het dashboard vanzelf terug.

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
| `PUT /mode` | `{ hub, key, mode }` | `{ mode }`; alleen modi die de Voto zelf kent |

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

Een push naar `main` met wijzigingen in `page/` zet de pagina op GitHub Pages. Een dashboard dat al op een Hub staat, laadt de nieuwe versie pas bij de volgende cast.

## Bekende beperkingen

- De pagina komt van een openbaar adres en praat met een adres in het thuisnetwerk. Chrome vraagt daar sinds versie 142 toestemming voor (Local Network Access). Of de Hub dat ook afdwingt, is nog niet gemeten; zie [0001](docs/decisions/0001-pages-met-sleutel-per-hub.md).
- De app ziet alleen wat via Cast draait. Fotolijst, bediening van lampen en andere eigen schermen van de Hub gelden als rust.
- Of een lopende timer of wekker in de Cast-status zichtbaar is, is nog niet gemeten.
- Een dashboard dat iemand wegveegt, komt bij de volgende controle terug. Zet het apparaat uit om dat te voorkomen.
- Verwijder je het apparaat terwijl het dashboard op de Hub staat, dan blijft het daar staan. Zet het apparaat eerst uit.
- DashCast bevestigt dat het adres is ontvangen, niet dat de pagina is geladen.
- Tijdens het laden toont DashCast het volledige adres, met de sleutel, kort onderin het scherm.
- Zonder internet laadt de pagina niet: de Hub haalt haar op bij GitHub en het Cast-framework bij Google.
- Alleen de gewone Nest Hub wordt gevonden, niet de Nest Hub Max.
