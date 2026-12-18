# Pinmargin

Review proposed PCB substitutions against the board's own requirements. Pinmargin checks declared footprints and pin roles, explains tolerance and rating limits, and identifies the conditions or evidence a reviewer still needs.

![Pinmargin desktop showing the board, candidate pin roles, and individual checks](docs/screenshots/desktop.png)

[Opposite-channel example](docs/screenshots/incompatible.png) · [Narrow layout](docs/screenshots/narrow.png)

## Run

Install Node.js 24 or newer. There are no runtime package dependencies.

```sh
git clone https://github.com/orivstelq/pinmargin.git
cd pinmargin
npm start
```

Open [127.0.0.1:8088](http://127.0.0.1:8088). Set `PORT` to use another loopback port.

## Review a substitution

1. Select a BOM line and a candidate. Open **Edit requirements** to add operating conditions, expected pad roles or a required footprint.
2. Review each check and the candidate's source. A known conflict is **Incompatible**. A missing rating, explicit condition or source can give **Needs evidence**. **Matches stated checks** requires every listed check to pass.
3. Import a [BOM CSV](examples/board.csv) or a [custom catalog](examples/custom-catalog.json). A typical BOM can start with reference, value, footprint and MPN. Fill engineering constraints separately. Export the selected review as JSON.

The Q3 example compares two N-channel parts at a shared published 10 V gate drive, 100 mA and 25 °C junction test point. BSS84AK shares their SOT23 package and pad roles but is P-channel. On Q7 the tool finds no matching maximum on-resistance at the declared 3.3 V gate drive. The divider example separates an incompatible 5% resistor from a tighter-tolerance part with the same footprint.

The tool is scoped to fixed chip resistors and small-signal MOSFETs. Results cover declared constraints and cited data. Review board geometry, safe operating area, switching and thermal behavior separately before making a hardware decision.

[Formats](docs/formats.md) · [Catalog provenance](docs/catalog.md) · [Design](docs/design.md) · [Security](SECURITY.md)

## Export a comparison

Use **Export candidates** to save the visible candidates for the selected BOM line in display order. The JSON includes the board requirements, filters, candidate records, verdicts and individual checks. An empty list disables export. **Export review** still saves only the selected candidate.

## Verify

```sh
npm ci --ignore-scripts
npm test
npx playwright install chromium
npm run test:browser
```

The Node suite checks independently specified real component pairs, exact tolerance and voltage boundaries, and missing test conditions. The browser suite exercises desktop and narrow comparison, custom imports, requirement editing and evidence export.
