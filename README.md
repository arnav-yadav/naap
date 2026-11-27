# Barhai Cut — *bol ke kaato*

**A carpenter speaks plywood part sizes in Hindi, the way they're measured on site: "shelf sava do foot by ek foot, paanch piece".** Barhai Cut reads every part back in feet-inches and mm, then works out:
- **how many 8×4 sheets to buy**;
- **how to cut them**: a drawing of each sheet with every piece labelled;
- **the material cost**, and the reusable offcut left over.

The size grammar runs on built-in rules, so **it works fully without any API key**.

| Home | Cut plan | "What I heard" card | Unit question |
|---|---|---|---|
| <img src="docs/screens/light-01-home.png" width="170"> | <img src="docs/screens/light-02-plan.png" width="170"> | <img src="docs/screens/light-04-card.png" width="170"> | <img src="docs/screens/light-06-unit-question.png" width="170"> |

## Why it matters
- **Expensive mistakes:** an 18 mm 8×4 plywood sheet costs about ₹3,000–5,500. Over-buying wastes money; under-buying means a second trip to the dealer and a lost half-day.
- **Paper, guesswork or English tools:** small carpenters, wardrobe and kitchen fabricators plan cuts on paper or by eye. Cut-list apps exist, but they're English-only and take typed decimal inches or mm.
- **Hindi fractions:** on site, sizes are said as "sava do foot", "saade teen foot", "paune teen", "do foot chhe inch". No keyboard tool takes those.
- **Busy hands:** a carpenter holds a tape and a pencil, in a dusty, noisy shop. Speaking is faster than typing.

## Run it: one command, no keys

```bash
docker compose up --build        # http://localhost:3000
```

1. Tap **"Sample almari"** to see a full 3-foot wardrobe plan.
2. Or tap **"Naya kaam"** and speak or type a size.

The phone's own speech recognition is used when no key is set. `SARVAM_API_KEY` (optional) switches to Sarvam's Indian-language speech-to-text and Hindi read-aloud.

Without Docker you need Node 22.13+. There are no npm dependencies.

```bash
npm start                                  # http://localhost:3000
npm test                                   # parser, packing and store tests
BASE=http://localhost:3000 node test/browser.mjs   # end-to-end in headless Chrome
```

## What you can say

| You say | It understands |
|---|---|
| "almari ka darwaza do foot chhe inch by chhe foot, do piece" | Almari Darwaza 2' 6" × 6' (762 × 1829 mm) × 2 |
| "side panel saade teen foot lambai derh foot chaudai do" | Side Panel 3' 6" × 1' 6" × 2 |
| "drawer front bais inch by saat inch chaar" | 559 × 178 mm × 4 |
| "900 by 450 mm chaar", `2'6" x 6' 2` | mm and feet-inch marks too |
| "अलमारी का दरवाज़ा दो फुट छह इंच बाय छह फुट दो पीस" | Devanagari works the same |
| "kitchen shutter … 6 piece, grain seedha" | grain-locked: never rotated on the sheet |
| "pichla hata do" · "shelf ko paanch se aath kar do" · "headboard hata do" | undo, change quantity, remove by name |
| "18 mm ply, 8 by 4 sheet" · "kerf chaar mm" · "sheet ka rate teen hazaar do sau" | settings by voice |
| "Sharma ji ke liye naya kaam" | new job, which keeps your sheet, kerf and rate |

**It asks instead of guessing.**
- "36 by 24" has no unit, so it asks "inch hai ya cm?" and confirm stays off until she picks.
- "teen by paanch" is read as feet and said back for confirmation.
- A part bigger than the sheet is flagged ("jod lagana padega").
- Nothing is saved until she taps **Haan, sahi hai**, and the server re-checks every value.

## How it works

```
speech (phone mic, or Sarvam saaras when keyed)
  → server/speech.js   Hindi/Hinglish numbers, fractions (sava, sadhe, paune, dedh, dhai), units → mm
  → server/parser.js   parts (label, length, width, qty, grain) and commands → a proposal
  → card: read back in feet-inch + mm → carpenter confirms
  → server/store.js    re-validates, saves (SQLite)
  → server/pack.js     guillotine sheet packing with kerf and grain lock; best of 24 strategies, then a seeded search
  → SVG cut plan, sheets, waste %, cost, offcut, WhatsApp share text
```

- **Packing:** every cut runs edge to edge (guillotine), the way a panel saw or a carpenter cuts. Kerf (the blade's width) is left only between pieces. Parts rotate unless grain-locked.
- **Tested:**
  - 200 random wardrobes, checked for no overlaps and every piece inside its sheet;
  - 12 pieces of 600×400 fit one sheet, and 13 need two;
  - a 1220 + 3 + 1217 mm row fits exactly; 1220 + 3 + 1220 doesn't.
- **No accounts:** each phone gets its own private workshop, remembered by a cookie.

## Evaluation

`eval/expected.csv` holds 53 sentences:
- 22 part sizes, including 8 written after the parser was built;
- 3 that must make the app ask a question;
- 5 voice commands;
- 23 hard cases from two adversarial reviews.

Run `node eval/run.js`. With a Sarvam key, `node eval/run.js --audio` scores recordings in `eval/audio/`.

| Run | Correct | Unsafe (a wrong size ready to save) |
|---|---|---|
| Written sentences, built-in parser | 53/53 | 0 |
| Adversarial review 1: 207 realistic utterances (`node eval/adversarial/round1.mjs`) | 180 right, 14 asked, 2 shown with a question on the card | 0 silent |
| Adversarial review 2: 200 new utterances, a generalisation check (`node eval/adversarial/final.mjs main`) | 180 right, 17 asked, 2 over-asked, 1 shown with a question on the card | 0 silent |
| Recorded voice | *to do* | |

## What it depends on
- **Nothing paid is required.** The measurement grammar and the packing are plain code.
- **Sarvam (optional)** improves speech recognition for accented or noisy Hindi and adds a natural Hindi voice. If it gets costly or stops, the app falls back to the phone's speech recognition, then typing. Nothing else changes.
- **Fonts** load from Google Fonts, with system fonts as the fallback.

## Limits
- Plywood and board sheets only; no solid-wood lumber.
- No grain matching across doors, and no edge-trim allowance (yet).
- Packing is a fast heuristic, not a proven optimum. For typical wardrobes it's within a sheet of the theoretical minimum.
- User numbers for carpenters in India are old and conflicting (millions, mostly informal). The deck will say so plainly.
