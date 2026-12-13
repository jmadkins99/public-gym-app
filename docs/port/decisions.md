# Port from gym-tracker: decisions (grilling, 2026-11-28)

This file records what Josh settled in the grill-with-docs session for bringing gym-tracker's changes into public-gym-app. It is the input for to-spec. The research is beside it: `catalog.md` has the F, T and D entries, and `jessi-program.md` has E1 and the program comparison. Vocabulary is in `GLOSSARY.md` in each repo.

## Goal

The public app gets the same features as the personal app. Each app keeps its own parts: public keeps the setup wizard, coach codes, Ian's program, Firebase sync and the backup reminder, and gym-tracker keeps the weight page and the Gympin.

## Who gets what

- **Every client:** E1, F1, F3–F13, F14 (History deck), F15, F16 and F18.
- **Jessi only:** Josh's Anterior/Posterior program, its alternating-day rules, the Day toggle, the day lock, the Day Breakdown fix (F17, F22) and the Dutch gym cable stack (F20). This code is gated on Jessi, and hardcoded Jessi-only code is acceptable.
- **Ian and other clients:** their programs are untouched. Tests 126 and 172-175 must keep passing.
- **Left out:** the Gympin (F19), the weight page (F23) and the Josh-only program history (F21, beyond what Jessi's new program copies).

## History deck (F14)

- Port the swipe deck of History cards. It replaces WeeklyView.
- A History card shows every session on its calendar date. In public a date can hold more than one session, so a card must list several.
- History opens on the newest session (F15).

## Jessi's program

- **Clean slate:** Jessi gets Josh's 22 exercises with Josh's ids. His old roster and ids are dropped entirely, so no old movement is re-added as an extra. Git keeps the old ids if his data ever needs mapping.
- **Old sessions:** they stay stored and visible in History as past Full Body sessions, rendered through E1. Nothing is deleted. They no longer link to any card, so his "Last:" weights, PRs and streaks start fresh.
- **New entries:** none has a starting weight; Jessi types his first weight.
- **Rep range:** a strict 6–8 on every exercise, including Kelso Shrugs and Calf Raises.
- **PR increments:** every exercise is 1.25 except the following.
  - Chest Press: 4
  - Stiff Legged Deadlift: 4
  - Calf Raises: 4
  - Squats: 5 (dumbbells)
  - Recline Curls and Preacher Curls: 2.5
- **Seeded from Josh's export:** the load type (pin-loaded everywhere), the cable stack flags and the hints all come from `Downloads/gym-tracker-backup-2026-11-29.json`. Jessi can still edit them.
- **Order:** Josh's current order.
  - Anterior: Chest Flies, Low to High Flies, High to Low Flies, Chest Press, Tricep Extensions, Lateral Raises, Overhead Tricep Extensions, Lu Raises, JM Press, Leg Extensions, Squats.
  - Posterior: Recline Curls, Preacher Curls, Supinations, Wrist Curls, Sagittal Pulldowns, Frontal Pulldowns, Ab Crunches, Kelso Shrugs, Reverse Wrist Curls, Stiff Legged Deadlift, Calf Raises.
- **First day after the switch:** Anterior. After that he alternates on his own sessions.
- **Program file:** the expired one-shot stubs in `migrations.jessi.js` (due for removal after 2026-10-31) are cleaned up in the same ticket.
- **E1 first:** E1 lands before the program switch.
- **From now on, Jessi follows Josh's program:** a program change in gym-tracker goes to Jessi too, unless Josh says "just for me". When the switch lands, add this rule to both AGENTS.md files and to the exercise-reorder skill (`gym-tracker/.claude/skills/exercise-reorder/SKILL.md`, which still describes one Full Body day).

## Exercise values from Josh's export (2026-11-29)

Each row reads: day, id, Josh's increment, cable, hint. Jessi's increments are the ones above, not this column.

| Exercise | id | Josh inc | cable | hint |
|---|---|---|---|---|
| Chest Flies | pecs-transverse-shoulder-adduction | 1.25 | yes | level 9 - R |
| Low to High Flies | pecs-shoulder-flexion | 1.25 | yes | level 1 - 65 degrees - R |
| High to Low Flies | pecs-shoulder-adduction | 1.25 | no | level 16 - 65 degrees - R |
| Chest Press | pecs-transverse-shoulder-adduction-with-elbow-extension | 4 | yes | level 9 |
| Tricep Extensions | triceps-elbow-extension | 1.25 | yes | level 17 - R |
| Lateral Raises | delts-shoulder-abduction-stop-at-90-degrees | 1.25 | yes | level 9 - L |
| Overhead Tricep Extensions | triceps-elbow-extension-with-shoulder-flexion | 1.25 | yes | level 14 - L |
| Lu Raises | delts-shoulder-abduction-above-90-degrees | 1.25 | yes | level 10 - L |
| JM Press | triceps-elbow-extension-during-shoulder-flexion | 1.25 | yes | level 16 - L |
| Leg Extensions | quads-knee-extension | 1.25 | yes | level 13 - L |
| Squats | quads-knee-extension-during-hip-flexion | 0 | no | Dumbbells |
| Recline Curls | biceps-elbow-flexion-with-shoulder-extension | 2.5 | no | 30 degrees - R |
| Preacher Curls | biceps-elbow-flexion-with-shoulder-flexion | 2.5 | no | 20 degrees - R |
| Supinations | biceps-wrist-supination | 1.25 | yes | level 10 - 90 degrees - L |
| Wrist Curls | forearm-wrist-flexion | 1.25 | yes | level 8 - 90 degrees - L |
| Sagittal Pulldowns | lats-sagittal-shoulder-extension | 1.25 | yes | level 16 - 45 degrees - R |
| Frontal Pulldowns | lats-frontal-shoulder-adduction | 1.25 | yes | level 18 - 65 degrees - R |
| Ab Crunches | abs-spinal-flexion | 1.25 | yes | level 18 - 65 degrees - 2nd loop |
| Kelso Shrugs | traps-scapular-retraction | 0 | no | level 15 - 90 degrees - L |
| Reverse Wrist Curls | brachioradialis-elbow-flexion | 1.25 | yes | level 6 - R |
| Stiff Legged Deadlift | erectors-spinal-extension | 4 | yes | level 1 |
| Calf Raises | calves-ankle-extension | 0 | no | level 14 - L |

## No emoji on public-only screens

F11 also covers the setup wizard and the backup reminder. This is its own ticket, after the user-facing changes and before the test port.

## Order of work

1. **Loose ticket, now:** public-gym-app #5, the first sign-in import by calendar day (F16).
2. **Loose ticket in gym-tracker:** gym-tracker #78, the Posterior code order.
3. **Before any implement in public:** rewrite public's AGENTS.md for Matt Pocock's skills.
4. **Spec 1 in public's Issues:** E1, the general features, the History deck, the Jessi-only program and day rules, the Dutch cable stack and the stub cleanup, then the no-emoji ticket last.
5. **Spec 2 in public's Issues:** the test and CI port (T1–T6), after spec 1 so the app is ready for Jessi first. New cases in spec 1 use public's current test style and move to `tap()`/`waitFor()` in spec 2. T4's machine-wide test lock should cover public-gym-app too. Spec 2 also rewrites the Tests section of public's AGENTS.md once `.last-run/`, FLAKY, `check-runner.sh` and the machine lock land.
