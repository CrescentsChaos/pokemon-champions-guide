# Pokémon Champions Battle Data API

A practical reference for the Pokémon Champions Battle Data API, based
on the API guide supplied with this conversation.

-   **Base URL:** `https://championsbattledata.com`
-   **Response format:** JSON for API endpoints
-   **Static assets:** CSV, JSON, and PNG files
-   **Supported battle formats:** `Doubles`, `Singles`
-   **Default season:** `Current`

> Use Pokémon Showdown internal IDs in API route parameters whenever
> possible. Human-readable names and site slugs are also accepted by the
> documented Pokémon routes.

## Table of contents

1.  [Overview](#overview)
2.  [Quick start](#quick-start)
3.  [Data layout and seasons](#data-layout-and-seasons)
4.  [Naming and form matching](#naming-and-form-matching)
5.  [Endpoints](#endpoints)
    -   [API index](#1-api-index)
    -   [Rankings](#2-rankings)
    -   [Pokémon record](#3-pokémon-record)
    -   [Battle rows](#4-battle-rows)
    -   [Daily snapshots](#5-daily-snapshots)
    -   [Metadata rows](#6-metadata-rows)
6.  [Static assets](#static-assets)
7.  [Filtering with the index](#filtering-with-the-index)
8.  [Response behavior and important
    rules](#response-behavior-and-important-rules)
9.  [JavaScript examples](#javascript-examples)
10. [Suggested app workflows](#suggested-app-workflows)

------------------------------------------------------------------------

## Overview

The API exposes Pokémon Champions battle data and related metadata. It
supports:

-   An index of Pokémon, identifiers, available data, paths, typing,
    stats, and summaries.
-   Ladder rankings for a selected format and season.
-   Individual Pokémon records and their battle-data source paths.
-   Parsed battle rows for moves, items, teammates, natures, spreads,
    and abilities.
-   Recent daily snapshots, optionally restricted to a season.
-   Form-specific metadata, including types, abilities, base stats, and
    sprite paths.
-   Direct static CSV and PNG assets.

The API is useful for building format dashboards, Pokémon usage/ranking
browsers, team-building research tools, and data-analysis scripts.

## Quick start

### Fetch the index

``` js
const index = await fetch("https://championsbattledata.com/api")
  .then((response) => response.json());
```

### Fetch a Pokémon record

``` js
const garchomp = await fetch(
  "https://championsbattledata.com/api/pokemon/garchomp?format=Doubles"
).then((response) => response.json());
```

### Fetch recent daily battle data

``` js
const dailyRows = await fetch(
  "https://championsbattledata.com/api/battle/Doubles/garchomp?season=M4&days=7"
).then((response) => response.json());
```

All examples use the API's documented host. In a browser application,
the API guide says CORS is enabled for browser apps on other domains.

------------------------------------------------------------------------

## Data layout and seasons

The asset tree is organized around current data, dated snapshots,
metadata, and images.

``` text
pokemon_champions_assets/
  battle_data/
    Doubles/
      Garchomp.csv
      Raichu-Alola.csv
    Singles/
      Garchomp.csv
    M5/
      08_09_2026/
        Doubles/
          Garchomp.csv
        Singles/
          Garchomp.csv
    M4/
      # Finished season: JSON API access, not individual archived CSVs
  metadata/
    Tauros.csv
  pokemon/
    Tauros.png
    Paldean Tauros Aqua Breed.png
  types/
    Dragon.png
```

### Current data

The root `battle_data/Doubles` and `battle_data/Singles` folders contain
the current/latest data. Requests without a `season` or `days` query use
the current root data where applicable.

### Daily snapshots

Dated folders are grouped by season and date. A date folder uses the
`DD_MM_YYYY` pattern, for example `08_09_2026`.

Daily snapshots can be retrieved through the battle endpoint using
`days`.

### Archived seasons

Finished seasons such as `M4` are archived:

-   Their individual raw CSV files are no longer hosted.
-   Their daily rows remain available through the JSON API.
-   The API returns the same values for those archived daily rows.
-   Sources for archived seasons are flagged with `"archived": true` in
    the relevant source information.

The currently collected season's dated raw CSV files are hosted
individually. Do not assume that a finished season's daily CSV path will
still be downloadable.

------------------------------------------------------------------------

## Naming and form matching

### Pokémon Showdown internal IDs

Use standard Pokémon Showdown IDs in JSON API routes. Examples:

  Pokémon/form         Showdown ID
  -------------------- --------------------
  Garchomp             `garchomp`
  Rotom-Wash           `rotomwash`
  Raichu-Alola         `raichualola`
  Tauros-Paldea-Aqua   `taurospaldeaaqua`
  Basculegion-F        `basculegionf`

Documented route examples:

``` text
GET /api/battle/Doubles/garchomp
GET /api/battle/Doubles/rotomwash
GET /api/battle/Doubles/taurospaldeaaqua
GET /api/battle/Singles/raichualola
GET /api/battle/Singles/taurospaldeaaqua
GET /api/battle/Singles/basculegionf
```

Route names are matched case-insensitively. Pokémon route names accept
Showdown internal IDs; human-readable names and site slugs are also
supported as described by the guide.

### Name fields

The API distinguishes several name forms:

-   `showdownId`: Pokémon Showdown internal ID accepted by API routes,
    such as `raichualola`.
-   `showdownName`: standardized Showdown species name, such as
    `Raichu-Alola`.
-   `saved_name`: form-specific name used for sprite filenames.
-   `base_name`: shared Pokémon name used to group forms and to identify
    metadata files.

**Important:** Battle CSV filenames use the Showdown name, while sprite
filenames use `saved_name`.

For example, the battle CSV for Paldean Aqua Breed Tauros is named
`Tauros-Paldea-Aqua.csv`, while its sprite file is
`Paldean Tauros Aqua Breed.png`.

------------------------------------------------------------------------

## Endpoints

All endpoints below are relative to:

``` text
https://championsbattledata.com
```

### 1. API index

**Routes**

``` http
GET /api
GET /api/index
GET /data/pokemon-index.json
```

Use the index first when building a client. It lists Pokémon and their
identifiers, available current and daily data folders, formats, file
paths, sprites, typing, stats, and summaries.

Relevant fields documented by the guide:

  -----------------------------------------------------------------------
  Field                               Meaning
  ----------------------------------- -----------------------------------
  `defaultSeason`                     Current season, backed by the root
                                      `battle_data/Doubles` and
                                      `battle_data/Singles` folders.

  `dailyDataFolders`                  Dated snapshot folders, such as
                                      `M4/16_07_2026`.

  `pokemon[]`                         Indexed Pokémon entries.

  `pokemon[].showdownId`              Pokémon Showdown internal ID
                                      accepted by API routes.

  `pokemon[].battleDataCsvs`          Current and daily source CSV paths
                                      for that Pokémon.
  -----------------------------------------------------------------------

Example:

``` js
const index = await fetch("https://championsbattledata.com/api")
  .then((response) => response.json());

console.log(index.defaultSeason);
console.log(index.dailyDataFolders);
console.log(index.pokemon);
```

The guide also demonstrates using the index's summary data to filter
Pokémon locally. See [Filtering with the
index](#filtering-with-the-index).

### 2. Rankings

**Routes**

``` http
GET /api/rankings
GET /data/api/rankings.json
```

**Query parameters**

  -----------------------------------------------------------------------
  Parameter                           Description
  ----------------------------------- -----------------------------------
  `format`                            `Doubles` (default) or `Singles`.

  `season`                            Any season listed by the index.
                                      Defaults to `Current`.

  `limit`                             Maximum number of ranking entries
                                      to return.

  `offset`                            Starting offset for
                                      pagination/slicing.

  `name`                              One Pokémon, identified by Showdown
                                      ID, slug, or name. Returns that
                                      entry and its position.
  -----------------------------------------------------------------------

Examples:

``` text
/api/rankings
/api/rankings?format=Singles
/api/rankings?season=M6&format=Doubles
/api/rankings?limit=20&offset=20
/api/rankings?name=garchomp&season=M6
```

Use this endpoint when you need the ladder ordering for an entire format
and season. The API guide specifically recommends it instead of reading
each Pokémon's individual record one by one: doing that for roughly 260
Pokémon per format would require roughly 260 requests.

Example response shape:

``` json
{
  "season": "M6",
  "format": "Doubles",
  "seasons": ["Current", "M7", "M6", "M5", "M4", "M3", "M2", "M1"],
  "total": 262,
  "offset": 0,
  "count": 2,
  "rankings": [
    {
      "position": 1,
      "name": "Sneasler",
      "battleName": "Sneasler",
      "slug": "sneasler",
      "showdownId": "sneasler"
    },
    {
      "position": 2,
      "name": "Rillaboom",
      "battleName": "Rillaboom",
      "slug": "rillaboom",
      "showdownId": "rillaboom"
    }
  ]
}
```

Important ranking details:

-   `position` is the game's ordering, starting at 1.
-   `total` is the total number of ranking entries.
-   `offset` and `count` describe the returned slice.
-   If neither `limit` nor `offset` is supplied, the whole list is
    returned.
-   Every season listed by the index can be queried; archived seasons
    return their standings as the season closed.
-   The guide says there is no species-level usage percentage in the
    battle data to report alongside the position.

### 3. Pokémon record

**Route**

``` http
GET /api/pokemon/:name
```

The `:name` parameter can use the Pokémon's Showdown ID, slug, or
supported name form.

**Query parameters**

  -----------------------------------------------------------------------
  Parameter                           Description
  ----------------------------------- -----------------------------------
  `format`                            Adds the matching battle summary
                                      and CSV path for the selected
                                      format.

  `season`                            Selects a season for the request;
                                      the documented example uses `M4`.

  `days`                              Adds the newest-first recent daily
                                      CSV references and summaries for
                                      the selected format.
  -----------------------------------------------------------------------

Examples:

``` text
/api/pokemon/garchomp?format=Doubles
/api/pokemon/taurospaldeaaqua?format=Doubles&season=M4&days=7
```

The record endpoint returns one indexed Pokémon. The
`summary.battleSummary` object is keyed by season and carries every
season, not only `Current`.

For example:

``` js
pokemon.summary.battleSummary.M6.Doubles.position
```

represents that Pokémon's rank as season `M6` closed. For the full
season's standings, use the [Rankings](#2-rankings) endpoint instead.

Example response shape:

``` json
{
  "name": "Garchomp",
  "showdownId": "garchomp",
  "requestedFormat": "Doubles",
  "requestedSeason": "Current",
  "battleDataCsv": {
    "season": "Current",
    "format": "Doubles",
    "path": "pokemon_champions_assets/battle_data/Doubles/Garchomp.csv"
  },
  "dailyBattleDataCsvs": [
    {
      "season": "M4",
      "date": "23_07_2026",
      "format": "Doubles",
      "path": "pokemon_champions_assets/battle_data/M4/23_07_2026/Doubles/Garchomp.csv"
    }
  ],
  "dailyBattleSummary": [
    {
      "season": "M4",
      "date": "23_07_2026",
      "format": "Doubles",
      "source": "pokemon_champions_assets/battle_data/M4/23_07_2026/Doubles/Garchomp.csv",
      "summary": {
        "top": {
          "move": {
            "name": "Dragon Claw"
          }
        }
      }
    }
  ]
}
```

This is an illustrative response shape from the API guide; actual values
depend on the requested Pokémon, format, season, and available
snapshots.

### 4. Battle rows

**Route**

``` http
GET /api/battle/:format/:name
```

Use this endpoint to retrieve parsed rows from a Pokémon's battle-data
CSV.

Examples:

``` text
/api/battle/Doubles/garchomp
/api/battle/Singles/raichualola
```

Without `days`, the endpoint returns rows from the current battle-data
CSV by default.

The rows can include categories such as:

-   Moves
-   Items
-   Teammates
-   Natures
-   Spreads
-   Abilities

Example response shape:

``` json
{
  "pokemon": "Garchomp",
  "showdownId": "garchomp",
  "format": "Doubles",
  "season": "Current",
  "source": "pokemon_champions_assets/battle_data/Doubles/Garchomp.csv",
  "rows": [
    {
      "position": 1,
      "category": "move",
      "rank": 1,
      "name": "Earthquake",
      "percentage": "90.3%",
      "percentage_value": 90.3
    }
  ]
}
```

Useful row fields:

  -----------------------------------------------------------------------
  Field                               Description
  ----------------------------------- -----------------------------------
  `position`                          Position of the row in the source
                                      data.

  `category`                          Data category, such as `move`.

  `rank`                              Rank within the category.

  `name`                              Name of the move, item, teammate,
                                      or other entry.

  `percentage`                        Percentage represented as a string,
                                      such as `"90.3%"`.

  `percentage_value`                  Numeric percentage value, such as
                                      `90.3`.
  -----------------------------------------------------------------------

The example only shows a move row. Other categories may have their own
row content.

### 5. Daily snapshots

Daily snapshots are accessed through the battle endpoint:

``` http
GET /api/battle/:format/:name?days=:days
```

Examples:

``` text
/api/battle/Doubles/garchomp?days=7
/api/battle/Doubles/garchomp?season=M4&days=7
```

**Query parameters**

  -----------------------------------------------------------------------
  Parameter                           Description
  ----------------------------------- -----------------------------------
  `days`                              Integer from `1` to `31`. Requests
                                      the most recent number of dated
                                      snapshots.

  `season`                            Optional season folder, such as
                                      `M4`. If omitted, the newest daily
                                      snapshots across seasons are used.
  -----------------------------------------------------------------------

Daily snapshots are returned newest first. The `date` value uses
`DD_MM_YYYY`.

Example response shape:

``` json
{
  "pokemon": "Garchomp",
  "showdownId": "garchomp",
  "format": "Doubles",
  "requestedDays": 7,
  "season": "M4",
  "daily": [
    {
      "season": "M4",
      "date": "23_07_2026",
      "source": "pokemon_champions_assets/battle_data/M4/23_07_2026/Doubles/Garchomp.csv",
      "columns": [
        "pokemon",
        "column_position",
        "category",
        "rank",
        "name",
        "percentage"
      ],
      "rows": []
    }
  ]
}
```

The example shows the response structure; the `rows` array above is
empty in the guide's sample.

### 6. Metadata rows

**Route**

``` http
GET /api/metadata/:name
```

Request metadata by the base Pokémon name. The response contains all
forms from one metadata file, with one row per form.

Example:

``` text
/api/metadata/tauros
```

Example response shape:

``` json
{
  "pokemon": "Tauros",
  "source": "pokemon_champions_assets/metadata/Tauros.csv",
  "rows": [
    {
      "title": "Tauros [Paldean Form (Aqua Breed)]",
      "base_name": "Tauros",
      "saved_name": "Paldean Tauros Aqua Breed",
      "types": "Fighting/Water",
      "abilities": "Intimidate|Anger Point|Cud Chew",
      "image_path": "pokemon_champions_assets/pokemon/Paldean Tauros Aqua Breed.png",
      "form": "Paldean Aqua Breed",
      "hp": 150,
      "atk": 130,
      "def": 125,
      "spa": 50,
      "spd": 90,
      "spe": 120,
      "total": 665
    },
    {
      "title": "Tauros [Paldean Form (Blaze Breed)]",
      "base_name": "Tauros",
      "saved_name": "Paldean Tauros Blaze Breed",
      "types": "Fighting/Fire",
      "abilities": "Intimidate|Anger Point|Cud Chew",
      "image_path": "pokemon_champions_assets/pokemon/Paldean Tauros Blaze Breed.png",
      "form": "Paldean Blaze Breed",
      "hp": 150,
      "atk": 130,
      "def": 125,
      "spa": 50,
      "spd": 90,
      "spe": 120,
      "total": 665
    },
    {
      "title": "Tauros",
      "base_name": "Tauros",
      "saved_name": "Tauros",
      "types": "Normal",
      "abilities": "Intimidate|Anger Point|Sheer Force",
      "image_path": "pokemon_champions_assets/pokemon/Tauros.png",
      "form": "",
      "hp": 150,
      "atk": 120,
      "def": 115,
      "spa": 60,
      "spd": 90,
      "spe": 130,
      "total": 665
    }
  ]
}
```

Metadata fields documented by the guide:

  -----------------------------------------------------------------------
  Field                               Description
  ----------------------------------- -----------------------------------
  `title`                             Human-readable Pokémon/form title.

  `base_name`                         Shared Pokémon name; matches the
                                      metadata filename and route
                                      parameter.

  `saved_name`                        Form-specific name used for sprite
                                      filenames.

  `types`                             Type or types, represented as a
                                      string.

  `abilities`                         Pipe-separated list of abilities
                                      for the form.

  `image_path`                        Relative path to the form's sprite.

  `form`                              Human-readable form label; empty
                                      string for the base form.

  `hp`, `atk`, `def`, `spa`, `spd`,   Base-stat values.
  `spe`                               

  `total`                             Total of the listed base stats.
  -----------------------------------------------------------------------

Use `base_name` to group forms together. Use `saved_name` to build
sprite paths. Battle CSVs use the Showdown species name instead.

------------------------------------------------------------------------

## Static assets

The API guide documents direct static paths for CSV downloads, metadata
files, Pokémon sprites, and type icons.

### Current battle CSVs

``` http
GET /pokemon_champions_assets/battle_data/Doubles/Garchomp.csv
GET /pokemon_champions_assets/battle_data/Singles/Garchomp.csv
```

### Dated battle CSVs

Example paths for the currently collected season:

``` http
GET /pokemon_champions_assets/battle_data/M5/08_09_2026/Doubles/Garchomp.csv
GET /pokemon_champions_assets/battle_data/M5/08_09_2026/Singles/Garchomp.csv
```

Dated CSVs are hosted for the season currently being collected. For
archived seasons such as `M4`, retrieve the same daily rows through:

``` text
/api/battle/:format/:name?season=M4&days=...
```

### Metadata CSV

``` http
GET /pokemon_champions_assets/metadata/Tauros.csv
```

A metadata CSV contains all forms for that base Pokémon in one file.

### Pokémon sprites

``` http
GET /pokemon_champions_assets/pokemon/Tauros.png
GET /pokemon_champions_assets/pokemon/Paldean%20Tauros%20Aqua%20Breed.png
```

Sprite filenames use `saved_name`, not the Showdown battle-data
filename.

### Type icons

``` http
GET /pokemon_champions_assets/types/Dragon.png
```

### Constructing asset URLs

The paths shown in API responses and the guide are relative paths. To
use them from a browser or script, prepend the API host:

``` js
const API_BASE = "https://championsbattledata.com";

const csvUrl = `${API_BASE}/pokemon_champions_assets/battle_data/Doubles/Garchomp.csv`;
const spriteUrl = `${API_BASE}/pokemon_champions_assets/pokemon/Tauros.png`;
```

When a path contains spaces, URL-encode them as shown in the Paldean
Tauros example.

------------------------------------------------------------------------

## Filtering with the index

The guide recommends loading the index once and filtering its summary
data on the client before requesting full battle rows.

Example from the API guide:

``` js
const index = await fetch("/api")
  .then((response) => response.json());

const fastGroundTypes = index.pokemon.filter((entry) => {
  const stats = entry.summary?.baseStats ?? {};
  const types = entry.summary?.types ?? [];

  return types.includes("Ground")
    && Number(stats.speed ?? 0) >= 100;
});
```

This selects indexed Pokémon that:

-   Have `Ground` among their types.
-   Have a base speed stat of at least `100`.

The example uses optional chaining and nullish-coalescing defaults so
missing summary values do not cause property-access errors.

------------------------------------------------------------------------

## Response behavior and important rules

The API guide documents these behaviors:

1.  API endpoints return JSON.
2.  CSV files and images are served as static assets.
3.  Pokémon route names are matched case-insensitively.
4.  Pokémon route names accept Pokémon Showdown internal IDs.
5.  Human-readable names and site slugs are also accepted by the
    documented Pokémon routes.
6.  Without `days`, battle endpoints use the current root `Doubles` or
    `Singles` folder.
7.  With `days`, battle endpoints return recent dated daily snapshots
    from folders such as `M4/16_07_2026`.
8.  CORS is enabled for browser apps on other domains.
9.  The supported formats documented are `Doubles` and `Singles`.
10. The default format for the documented battle/rankings behavior is
    `Doubles`.
11. The default season is `Current`.
12. The `days` parameter accepts integers from `1` to `31`.
13. Daily results are returned newest first.
14. Archived seasons retain daily JSON data even when their individual
    CSV files are no longer hosted.

### Important distinction: ranking versus usage percentage

The rankings endpoint returns the game's ladder ordering and each
Pokémon's `position`. The guide explicitly states that there is no
species-level usage percentage in the battle data to report beside that
ranking position.

The battle rows endpoint does provide percentage fields for individual
rows, such as moves. Do not confuse a move's percentage with a Pokémon's
overall usage percentage.

------------------------------------------------------------------------

## JavaScript examples

### Reusable fetch helper

``` js
const API_BASE = "https://championsbattledata.com";

async function apiGet(path) {
  const response = await fetch(`${API_BASE}${path}`);

  if (!response.ok) {
    throw new Error(`API request failed: ${response.status} ${response.statusText}`);
  }

  return response.json();
}
```

### Get the index

``` js
const index = await apiGet("/api");
```

### Get all rankings for a format and season

``` js
const rankings = await apiGet(
  "/api/rankings?format=Doubles&season=M6"
);
```

### Get a paginated rankings slice

``` js
const page = await apiGet(
  "/api/rankings?format=Doubles&season=M6&limit=20&offset=20"
);
```

### Get one Pokémon's rank in a season

``` js
const entry = await apiGet(
  "/api/rankings?name=garchomp&season=M6&format=Doubles"
);
```

### Get a Pokémon record and summary

``` js
const pokemon = await apiGet(
  "/api/pokemon/garchomp?format=Doubles"
);
```

### Get current battle rows

``` js
const battle = await apiGet(
  "/api/battle/Doubles/garchomp"
);
```

### Get recent daily snapshots

``` js
const daily = await apiGet(
  "/api/battle/Doubles/garchomp?days=7"
);
```

### Get a specific season's daily snapshots

``` js
const archivedDaily = await apiGet(
  "/api/battle/Doubles/garchomp?season=M4&days=7"
);
```

### Get all forms for a Pokémon

``` js
const tauros = await apiGet("/api/metadata/tauros");
```

### Get a static sprite from a metadata path

``` js
const API_BASE = "https://championsbattledata.com";

const tauros = await apiGet("/api/metadata/tauros");
const aquaBreed = tauros.rows.find(
  (row) => row.form === "Paldean Aqua Breed"
);

const spriteUrl = aquaBreed
  ? `${API_BASE}/${aquaBreed.image_path.split("/").map(encodeURIComponent).join("/")}`
  : null;
```

------------------------------------------------------------------------

## Suggested app workflows

These are implementation suggestions based on the documented endpoints,
not additional API guarantees.

### Build a format leaderboard

1.  Fetch `/api` to discover available seasons and indexed Pokémon.
2.  Fetch `/api/rankings?format=Doubles&season=Current` (or `Singles`).
3.  Render `position`, `name`, and other returned ranking fields.
4.  Add `limit` and `offset` if you want paginated results.
5.  Use the `name` parameter when you need to look up one Pokémon's
    position.

### Show a Pokémon's competitive data

1.  Fetch `/api/pokemon/:name?format=:format`.
2.  Display the Pokémon's record and summary.
3.  Fetch `/api/battle/:format/:name` when the user opens detailed
    battle rows.
4.  Group rows by `category`, then sort or display them using `rank` and
    `percentage_value`.

### Compare daily trends

1.  Fetch `/api/battle/:format/:name?days=7`.
2.  Use `season=:season` when the comparison should be restricted to one
    season.
3.  Process the `daily` entries in their returned newest-first order.
4.  Compare the same row categories and names across dates where
    available.

### Build a form-aware Pokédex or research page

1.  Fetch `/api/metadata/:baseName`.
2.  Render each row as a distinct form.
3.  Use `types`, `abilities`, and base stats for the form details.
4.  Use `image_path` or `saved_name` to resolve the correct sprite.
5.  Use `base_name` to group forms under one Pokémon.

### Avoid unnecessary requests

-   Load the index once and reuse it for local filtering.
-   Use the rankings endpoint for a full leaderboard instead of making
    one Pokémon request per species.
-   Fetch detailed battle rows only when needed.
-   Use metadata endpoints to retrieve all forms for a base Pokémon in
    one request.

------------------------------------------------------------------------

## Endpoint quick reference

  ---------------------------------------------------------------------------------------------------------------------
  Purpose                 Method and route                                                      Main parameters
  ----------------------- --------------------------------------------------------------------- -----------------------
  Main index              `GET /api`                                                            None documented

  Index alias             `GET /api/index`                                                      None documented

  Index JSON asset        `GET /data/pokemon-index.json`                                        None documented

  Rankings                `GET /api/rankings`                                                   `format`, `season`,
                                                                                                `limit`, `offset`,
                                                                                                `name`

  Rankings JSON asset     `GET /data/api/rankings.json`                                         Static asset

  Pokémon record          `GET /api/pokemon/:name`                                              `format`, `season`,
                                                                                                `days`

  Battle rows             `GET /api/battle/:format/:name`                                       `days`, `season`

  Metadata                `GET /api/metadata/:name`                                             Base Pokémon name in
                                                                                                route

  Current battle CSV      `/pokemon_champions_assets/battle_data/:format/:file`                 Static asset

  Dated battle CSV        `/pokemon_champions_assets/battle_data/:season/:date/:format/:file`   Static asset; available
                                                                                                for collected season

  Metadata CSV            `/pokemon_champions_assets/metadata/:file`                            Static asset

  Pokémon sprite          `/pokemon_champions_assets/pokemon/:saved_name.png`                   Static asset

  Type icon               `/pokemon_champions_assets/types/:type.png`                           Static asset
  ---------------------------------------------------------------------------------------------------------------------

## Scope and documentation notes

This document records the routes, fields, examples, and behaviors stated
in the supplied API guide. The guide does **not** specify every possible
error response, rate limit, authentication requirement, complete schema
for every row category, or every field in the index. Those details
should be checked against the live API or its maintainer rather than
assumed.

The guide also includes example season/date values such as `M4`, `M5`,
`M6`, `M7`, and `08_09_2026`; available seasons and snapshots can
change. Query the index and rankings responses for the currently
available data.
