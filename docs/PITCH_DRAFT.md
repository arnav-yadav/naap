# Barhai Cut — pitch deck draft (text only; judges read words)

> Draft for Arnav. Numbers in [brackets] need checking or filling. Same structure as the DabbaDesk deck so the two can be compared side by side.

## 1. One line
A carpenter speaks plywood part sizes in Hindi, the way they measure ("shelf sava do foot by ek foot, paanch piece"). Barhai Cut shows how many sheets to buy, how to cut them, and what the material will cost.

## 2. The problem
- **A carpenter quoting a wardrobe or kitchen has to:**
  - write every part on paper in feet and inches;
  - guess how many 8×4 plywood sheets to buy;
  - work out the cuts on the shop floor.
- **Too many sheets is money lost.** An 18 mm sheet costs about ₹3,000–5,500 ([Greenply 2026 guide](https://www.greenply.com/blogs/18mm-plywood-price-8x4-sheet-cost-uses-and-best-brands)).
- **Too few is a second trip to the dealer** and a lost half-day.
- **Paper is where mistakes happen:** quotes are made on paper, and a mis-copied size wastes a whole panel.
- **No existing tool takes how carpenters talk.** Cut-list apps are English-only and need typed decimal inches or mm. Sizes are said as "sava do foot", "saade teen", "paune teen", "do foot chhe inch" while their hands hold a tape and a pencil.

## 3. The solution (main task done by speaking)
1. **Speak or type a part:** "almari ka darwaza do foot chhe inch by chhe foot, do piece".
2. **Check the card:** the app reads it back as "Almari Darwaza 2' 6" × 6' (762 × 1829 mm), 2 piece", and the carpenter taps **Haan, sahi hai**.
3. **Get the result:**
   - the number of sheets;
   - a drawing of each sheet with every piece labelled;
   - waste % and material cost;
   - the reusable leftover piece;
   - a WhatsApp-ready parts list for the dealer or the customer.

**Corrections by voice:** "pichla hata do" (remove the last part), "shelf ko aath kar do" (make it 8 shelves). **Settings by voice:** "18 mm ply, 8 by 4 sheet", "sheet ka rate teen hazaar do sau".

## 4. Why voice, and why it's safe
- **Voice is the natural input:** hands are busy, the shop is dusty and noisy, and sizes are spoken in Hindi fractions.
- **No AI does the measuring.** The size language (Hindi numbers, sava/sadhe/paune/dedh/dhai, feet-inch, mm, Devanagari) is parsed by plain code. The same sentence always gives the same size, and it works offline and with no keys.
- **It asks instead of guessing:**
  - "36 by 24" has no unit, so it asks "inch hai ya cm?" and confirm stays off;
  - "teen by paanch" is read as feet and said back;
  - a part bigger than the sheet is flagged;
  - nothing is saved until the carpenter confirms, and the server re-checks every value.

## 5. Users and how many
- **Who:** carpenters (barhai), wardrobe and modular-kitchen fabricators, interior contractors. Mostly informal, one-person or small-crew shops.
- **How many:** millions of furniture and woodwork workers in India, mostly unorganised.
  - Older MSME data puts unregistered furniture-manufacturing workers at about 2.5 million [Statista/MSME, FY2007 — old].
  - NSDC projected 11.3 million skilled workers needed in furniture and furnishing by 2022 [NSDC skill-gap report].
  - [Use "millions, mostly informal" in the deck; don't quote one exact figure.]
- **Reach:** plywood dealers. Every carpenter buys sheets from one, and dealers already run carpenter loyalty apps (e.g. Greenpanel Mitr).

## 6. What it depends on (and what if it gets costly or stops)
- **Nothing paid is required:** the measurement grammar, packing, drawings and cost are plain code on the server.
- **Optional Sarvam speech-to-text and Hindi voice** improve recognition in a noisy shop. If it gets costly or stops, the phone's own speech recognition, then typing, still work. The cut plan is unaffected.
- **Cost per use with Sarvam:** about ₹29/hour of audio, so a 5-second size costs about ₹0.04.

## 7. Evidence (fill after testing)
- **Measurement grammar:**
  - 53/53 written test sentences right, 0 unsafe;
  - adversarial test 1 (207 realistic utterances): first run found 54 sizes saved wrong (e.g. "600 by 400 12" read as 600 × 412); after fixing, 0;
  - adversarial test 2 (200 unseen utterances): 180 right, 17 asked, 0 saved wrong.
- **The lesson:** every word must be accounted for. If the app can't place a number or a correction ("4 nahi 5"), it asks. Recorded: [N]/[N] by [speakers].
- **Packing:**
  - 200 random wardrobes with no overlaps or pieces off the sheet;
  - 12 pieces of 600×400 mm on one 8×4 sheet, as expected;
  - kerf and grain rules tested.
- **Real test:** [one carpenter's last job re-planned: their sheets vs ours, minutes per quote].

## 8. Launch plan
- **First 30 days:**
  - 10 carpentry workshops and 2 plywood dealers in one city;
  - compare sheets bought vs the plan, and minutes per quote.
- **Days 30–60:**
  - Hindi read-aloud of the cutting order;
  - print-ready cut list for the dealer's panel saw;
  - dealer counter mode: the dealer speaks the carpenter's list at the counter.
- **Days 60–90:**
  - more languages (Marathi, Gujarati, Tamil, which Sarvam already supports);
  - edge banding and hardware lists;
  - "free during pilot", then a small monthly fee or dealer-sponsored.

## 9. Limits (say them)
- Sheet goods only, not solid wood.
- Packing is a fast heuristic, not a proven optimum.
- No grain matching across doors yet.
- User numbers are old and conflicting.
