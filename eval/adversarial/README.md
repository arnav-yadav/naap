# Adversarial test sets

Written by separate testers to try to break the size parser (they saw the code, not the fixes).

- `node eval/adversarial/round1.mjs`: round 1, 207 realistic carpenter utterances. The first run found 54 saved wrong; after the fixes, none.
- `node eval/adversarial/final.mjs main`: round 2, 200 utterances that were new to the parser (100 everyday, 100 tricky), to check the fixes generalise.

"BAD" in round 1 counts anything that isn't exactly the expected answer. A line tagged `[unit]`, `[qty]` or `[unclear]` was *asked*, not saved (that's safe). Two lines are deliberate: "shelf 2 foot by 1 foot 6" is saved as 6 pieces with a "6 inch tha?" switch on the card, and "sau piece" really is 100.
