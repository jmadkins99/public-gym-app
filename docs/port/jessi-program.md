# Jessi onto Josh's program: research (2026-11-28)

This is research for the port spec; the catalog of general changes is in `catalog.md` beside it. Nothing here is decided unless the grilling session says so.

## E1: History renders each session with the rows it was logged with

- **Commits in gym-tracker:** 4a401e5 (Aug 1), generalised in a351b03 and 6a07f4a; e3dd92a adds the disabled-exercise rule.
- **Behaviour:** `getWorkoutExerciseList` uses today's roster for a past session only when every logged id belongs to that day. Otherwise it uses the session's stored rows, with names looked up by id. A disabled exercise stays hidden unless it was logged.
- **Status in public: partly there.** `WeeklyView.jsx:66` and `EditWorkoutModal.jsx:7` render `exercisesByDay[workout.day]` and fall back to the stored rows only when that day has no roster at all.
- **Why it matters:** once Jessi is on two days, his old Full Body sessions (day 1) would render against the new Anterior day 1. The Posterior lifts on those dates would be hidden in History and Edit, and the new movements would show as NA.
- **Ordering:** it must land before the program switch.

The other gym-tracker commits from Jul 1 to Oct 18 are already ported or don't apply. The one-shot stubs in public's `migrations.jessi.js` that were due to go after 2026-10-31 are still there, which is a cleanup, not a port.

## Field ownership

- **gym-tracker:** code owns `id`, `day`, `order`, `category` and `type`. Josh owns `name`, `loadType`, `increment`, `repMin`/`repMax`, `cableStack`, `enabled` and `hint`; the migration keeps them by id.
- **Public, Jessi:** code owns `category`, `order` and the day a movement is on. Jessi owns everything on an entry he already has. `startingWeight` and the default 6-8 rep range apply only to a newly added entry.
- **Delivering a change to client-owned fields** (renames, load types, increments, rep ranges) needs a revision-gated one-shot, such as `JESSI_LOAD_TYPE_RESET_REVISION`.

## Josh's v28 program against Jessi's current program

- **Source of Josh's values:** `Downloads/gym-tracker-backup-2026-11-22.json`, exported about 2 hours before v28 merged. His values carry to v28 by id.
- **Key:** "def" means no value set (increment 2.5, reps 4-6). "cable" means `cableStack: true`. Every movement is pin-loaded on Josh's side.

| Day.order | Josh v28 name (id) | Josh's values | Jessi now (id) | Mapping |
|---|---|---|---|---|
| A0 | Chest Flies (pecs-transverse-shoulder-adduction) | 1.25, def reps, cable, "level 9 - R" | Chest Flies (8acc159e) | same |
| A1 | Low to High Flies (pecs-shoulder-flexion) | 1.25, cable, "level 1 - 65 degrees - R" | none | new |
| A2 | High to Low Flies (pecs-shoulder-adduction) | def, no cable (added in v28) | none | new |
| A3 | Chest Press (...-with-elbow-extension) | def inc, cable, "level 9" | Chest Press (chest-press) | same |
| A4 | Tricep Extensions (triceps-elbow-extension) | 1.25, cable, "level 17 - R" | Tricep Extensions (676b6dcc) | same |
| A5 | Lateral Raises (delts-...-stop-at-90-degrees) | 1.25, cable, "level 9 - L" | Lateral Raises (c6625761) | same |
| A6 | Overhead Tricep Extensions | 1.25, cable, "level 14 - L" | same name (ab490c47) | same |
| A7 | Lu Raises (delts-...-above-90-degrees) | 1.25, cable, "level 10 - L" | Shoulder Press (1c627b58)? | unclear |
| A8 | JM Press (triceps-...-during-shoulder-flexion) | 1.25, cable, "level 16 - L" | none | new |
| A9 | Leg Extensions (quads-knee-extension) | 1.25, 4-8, cable, "level 13 - L" | Leg Extensions (actual-leg-extensions) | same |
| A10 | Squats (quads-...-during-hip-flexion) | 1.25, cable, "level 1 - L" | Leg Press (f6dde47c, plate-two-sided, inc 5)? | unclear |
| P11 | Recline Curls | 2.5, 4-8, "30 degrees - R" | Recline Curls (d989eb9d) | same |
| P12 | Preacher Curls | 2.5, 4-8, "20 degrees - R" | Shoulder Flexion Curls (actual-preacher-curls) | same |
| P13 | Supinations (biceps-wrist-supination) | 1.25, 4-8, cable, "level 10 - 90 degrees - L" | none | new |
| P14 | Sagittal Pulldowns | 1.25, cable, "level 16 - 45 degrees - R" | Sagittal Plane Pullovers (9df5161d) | same |
| P15 | Frontal Pulldowns | 1.25, cable, "level 19 - 65 degrees - R" | Frontal Plane Pulldowns (121551d4) | same |
| P16 | Ab Crunches | 1.25, cable, "level 18 - 65 degrees - 2nd loop" | Ab Crunches (770cfe8d) | same |
| P17 | Kelso Shrugs | inc 0, 4-12, "level 5 - 65 degrees - L" | Kelso Shrugs (6f1a174a, plate-one-sided) | same, load type differs |
| P18 | Reverse Wrist Curls (brachioradialis-elbow-flexion) | 1.25, 4-8, cable, "level 6 - R" | none (his old wrist pair was retired in revision 13) | new |
| P19 | Wrist Curls (forearm-wrist-flexion) | 1.25, 4-8, cable, "level 8 - 90 degrees - L" | none | new |
| P20 | Calf Raises | inc 0, 4-12, "level 14 - L" | Calf Raises (107ecf47) | same |
| P21 | Stiff Legged Deadlift (erectors-spinal-extension) | def inc, cable, "level 1" | Back Extensions (e6d80fad, inc 5) | same (Josh's v27 rename) |

- **Today's limits in public:** it can't hold an increment of 0, typed reps or a cable stack (catalog entries F7, F8 and F20). `newJessiEntry` uses truthy checks, so it would drop an increment of 0.
- **Ids:** Jessi's ids are his own UUIDs plus three literals, so Josh's v25 id change does not touch him. Reusing Josh's ids for the new movements is safe because the two apps store data under separate Firestore roots.
- **Movements Jessi loses:** Incline Chest Press, Transverse Plane Rows and Hip Adduction, plus Shoulder Press and Leg Press if they don't map. Their history is kept, but `migrateJessiSplit` re-adds a dropped movement as an extra at the end of the last day unless it is retired explicitly, as revision 13 did for the wrist pair.

## Josh's order at runtime

- **Where it is saved:** a reorder made with the arrows in Manage Exercises is saved in `exercises[].order` on his device and in Firestore (`users/{uid}/settings/exerciseConfig`). Code can't see it.
- **What resets it:** any `EXERCISE_CONFIG_VERSION` bump, or an Import, resets the order to `DEFAULT_EXERCISES`. v28 did so on Nov 21.
- **Since v28:** no commit has changed the order or the version.

## Delivery and risks

- **Program:** rewrite `JESSI_PROGRAM` as Anterior (day 1) and Posterior (day 2) and bump `JESSI_SPLIT_REVISION` to 20.
- **Days:** the alternation, day lock and Day toggle replace his all-week day-1 `JESSI_SPLIT_SCHEDULE`.
- **Rollout:** the migration runs after `repo.loadAll` and saves to his Firestore, so a reload after the deploy reaches all his devices. Not checked: whether an older cached tab on another device could write a lower revision back.
- **Other clients:** only configs with a numeric `splitRevision` are migrated (tests 126 and 172-175 guard the rest). Alternation and the day lock touch the day pill and weekday-map code that Ian also uses, so gate them on Jessi.
- **Switch day:** a session restored on the switch day may land against the wrong roster.
