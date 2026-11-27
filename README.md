# The Dutch Atlas

**The Netherlands as a strategy game, built from real public data.** The real country is drawn as a hex map in the style
of a 17th-century Golden Age atlas, with engraved ink, watercolour washes and parchment. Every tile, city and number
comes from open Dutch data.

It's a visualiser to explore, not a game you play. It's a work in progress, forked from Andrej Karpathy's
[usaciv](https://karpathy.ai/usaciv/) (MIT); see [Credits](#credits).

## What's in it

- **The map:** 4.6 km hexes on the Dutch national grid (RD New): 12 provinces and 342 gemeenten. Coasts, lakes and borders follow the
  hexes. Land cover comes from CBS's land-use map, height against NAP from AHN, and rivers from Rijkswaterstaat. The only motion is
  the breathing shorelines.
- **Cities and yields:** the 40 largest gemeenten have game-style banners. Food, Production, Science and Culture are employee jobs
  by sector. Gold is GDP, taken from the region around each city, the way usaciv uses metro areas. Zoom in and each city becomes a
  small town token. Leaderboards cover the cities and the provinces.
- **Lenses:** 16 lenses at gemeente level, including Height (blue below sea level), income, home value, degrees, density, wellbeing
  and earthquakes. The legend is a histogram you can drag to filter the map.
- **Resources, rail and wonders:** power stations, gas and salt fields, offshore and onshore wind, historic windmills, the rail
  network with its busiest stations, ports, airports, UNESCO sites, national parks, universities and the Delta Works. Each kind of
  site is included by a published rule.
- **City View, advisors and Explorer:** each city has its citizens, its districts (worked out from its job specialisation) and a
  city badge. Five advisors cover the Economy, People, Housing & Prosperity, Energy & Resources and Land. The Explorer is a table and
  a scatter plot over all gemeenten.
- **Honest numbers:** a figure that isn't published is left out, never estimated. The in-app Almanac lists every source, file and
  licence.

## Run it

You need Python 3.11 or later, with no other packages. The built data in `web/data/` is included.

```bash
python -m pipeline serve --port 8770      # then open http://127.0.0.1:8770
python -m unittest discover -s tests      # tests
python -m pipeline check                  # data-quality report
python -m pipeline all                    # rebuild everything from the publishers (downloads about 1–2 GB into data/raw/)
```

`web/` is a static site: plain ES modules and Canvas 2D, with no build step. It can be hosted on any static host.

## Data

Everything comes from open data, licensed CC0, CC BY 4.0 or public domain:

- CBS StatLine and the CBS land-use map;
- Kadaster (Top10NL, via PDOK);
- Rijkswaterstaat, including AHN elevation;
- RCE;
- RIVM;
- KNMI;
- TNO;
- DUO;
- ProRail;
- NS station counts, via Provincie Zuid-Holland;
- EMODnet;
- Wikidata;
- Natural Earth.

The Almanac (in the app) and `web/data/sources.json` credit each file. Leaving the data out where it isn't open means some topics
are missing; `docs/PLAN.md` explains which and why.

## Docs

- [docs/PLAN.md](docs/PLAN.md): the product plan, decisions and phases.
- [docs/DATA_CONTRACTS.md](docs/DATA_CONTRACTS.md): the shape of every data file.
- [docs/design/NOTES.md](docs/design/NOTES.md): the design spec (palette, type, line weights, map art, motion).

## Credits

The Dutch Atlas is a fork of **usaciv** by **Andrej Karpathy**, licensed under MIT; the licence is kept in [LICENSE](LICENSE).
Usaciv's engine, UI framework, data pipeline and trailer maker are his work, and the Dutch data, art and content are built on top.
Usaciv's original README is in [docs/USACIV-README.md](docs/USACIV-README.md).

The look is inspired by turn-based strategy games and Golden Age cartography. Every glyph and texture is original and drawn in code.
This project is not affiliated with or endorsed by Andrej Karpathy or any game publisher.
