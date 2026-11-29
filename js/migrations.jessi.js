        // ====================================================================
        // JESSI'S PROGRAM
        // ====================================================================
        // Jessi (he/him) follows Josh's program, name for name, id for id and in
        // the same order: since Nov 2026 two alternating days, Anterior (1) and
        // Posterior (2), 22 exercises, replacing the Sep 2026 Full Body day. A
        // program change in the personal app goes to Jessi too, unless Josh
        // says it is just for him.
        //
        // Everything about his program lives in JESSI_PROGRAM below. The coach
        // preset (buildJessiPreset, which clients.js hands out for his code)
        // builds a fresh install from it, and migrateJessiSplit rebuilds an
        // existing device from it, so the two cannot drift apart. Test 126 pins
        // that by migrating a fresh install and requiring it comes out unchanged.
        //
        // Each movement: `id` is the personal app's id, the one key every
        // device agrees on; `name` as the program calls it; `increment` is HIS
        // PR step (not Josh's); `cableStack` marks a pin-loaded movement on the
        // Dutch gym's cable stack; `hint` is the machine setting from Josh's
        // export of 2026-11-29. Every entry is sets 1, reps 6-8, load type pin
        // and has no starting weight: he types his own first weight.
        const jessiMove = (id, name, increment, cableStack, hint) => ({
            id, name, loadType: 'pin', increment, cableStack, hint,
        });
        const JESSI_PROGRAM = [
            {
                name: 'Anterior',
                movements: [
                    jessiMove('pecs-transverse-shoulder-adduction', 'Chest Flies', 1.25, true, 'level 9 - R'),
                    jessiMove('pecs-shoulder-flexion', 'Low to High Flies', 1.25, true, 'level 1 - 65 degrees - R'),
                    jessiMove('pecs-shoulder-adduction', 'High to Low Flies', 1.25, false, 'level 16 - 65 degrees - R'),
                    jessiMove('pecs-transverse-shoulder-adduction-with-elbow-extension', 'Chest Press', 4, true, 'level 9'),
                    jessiMove('triceps-elbow-extension', 'Tricep Extensions', 1.25, true, 'level 17 - R'),
                    jessiMove('delts-shoulder-abduction-stop-at-90-degrees', 'Lateral Raises', 1.25, true, 'level 9 - L'),
                    jessiMove('triceps-elbow-extension-with-shoulder-flexion', 'Overhead Tricep Extensions', 1.25, true, 'level 14 - L'),
                    jessiMove('delts-shoulder-abduction-above-90-degrees', 'Lu Raises', 1.25, true, 'level 10 - L'),
                    jessiMove('triceps-elbow-extension-during-shoulder-flexion', 'JM Press', 1.25, true, 'level 16 - L'),
                    jessiMove('quads-knee-extension', 'Leg Extensions', 1.25, true, 'level 13 - L'),
                    jessiMove('quads-knee-extension-during-hip-flexion', 'Squats', 5, false, 'Dumbbells'),
                ],
            },
            {
                name: 'Posterior',
                movements: [
                    jessiMove('biceps-elbow-flexion-with-shoulder-extension', 'Recline Curls', 2.5, false, '30 degrees - R'),
                    jessiMove('biceps-elbow-flexion-with-shoulder-flexion', 'Preacher Curls', 2.5, false, '20 degrees - R'),
                    jessiMove('biceps-wrist-supination', 'Supinations', 1.25, true, 'level 10 - 90 degrees - L'),
                    jessiMove('forearm-wrist-flexion', 'Wrist Curls', 1.25, true, 'level 8 - 90 degrees - L'),
                    jessiMove('lats-sagittal-shoulder-extension', 'Sagittal Pulldowns', 1.25, true, 'level 16 - 45 degrees - R'),
                    jessiMove('lats-frontal-shoulder-adduction', 'Frontal Pulldowns', 1.25, true, 'level 18 - 65 degrees - R'),
                    jessiMove('abs-spinal-flexion', 'Ab Crunches', 1.25, true, 'level 18 - 65 degrees - 2nd loop'),
                    jessiMove('traps-scapular-retraction', 'Kelso Shrugs', 1.25, false, 'level 15 - 90 degrees - L'),
                    jessiMove('brachioradialis-elbow-flexion', 'Reverse Wrist Curls', 1.25, true, 'level 6 - R'),
                    jessiMove('erectors-spinal-extension', 'Stiff Legged Deadlift', 4, true, 'level 1'),
                    jessiMove('calves-ankle-extension', 'Calf Raises', 4, false, 'level 14 - L'),
                ],
            },
        ];

        // Bump to deliver any change to JESSI_PROGRAM to devices that already
        // have a saved config, signed-in ones included — migrateJessiSplit runs
        // in both storage modes and is the only thing that reaches his phone.
        //
        // 1-9 were the Aug 2026 Upper/Lower split and its reorders, 10 the
        // switch to Anterior/Posterior, 11-15 its reorders, renames, machine
        // settings and weekday map, 16-19 the Sep-Oct 2026 Full Body day and
        // its reorders (git log has each in full).
        //
        // 20 is the Nov 2026 switch back to Anterior/Posterior, on Josh's
        // 22-exercise program, from a clean slate: see
        // JESSI_CLEAN_SLATE_REVISION below. His weekday map goes to two days
        // (JESSI_SPLIT_SCHEDULE) so nothing that reads it breaks, though his
        // Day comes from the alternation. His old Full Body sessions stay in
        // History untouched, and any of them still open (unsubmitted) is
        // closed, so the new Anterior day never logs into it.
        //
        // ----------------------------------------------------------------
        // LANDING A CHANGE TO HIS PROGRAM
        // ----------------------------------------------------------------
        // Two places, both in step with the personal app:
        //   1. gym-tracker/js/config.js — DEFAULT_EXERCISES and a bump of
        //      EXERCISE_CONFIG_VERSION. Josh's own program.
        //   2. JESSI_PROGRAM above, plus a bump of this constant (and
        //      JESSI_SPLIT_SCHEDULE in clients.js if the days change). The preset
        //      follows automatically.
        // Keep the declaration on one line as `const JESSI_SPLIT_REVISION = N;`
        // — several test cases read it with a regex.
        //
        // Who owns what: `category`, `order` and the day an entry is on are
        // code-owned and re-derived on every crossing. Every other field on an
        // entry he already has (name, load type, increment, reps, cable flag,
        // hint) is HIS, and rides through untouched; changing one on an
        // existing device is a Settings job, not a bump. The one exception is
        // the clean slate below.
        const JESSI_SPLIT_REVISION = 20;

        // A config crossing from below this revision is replaced by the table
        // outright, ONCE: none of its old entries are kept (not even same-name
        // ones) and no extras are added, because his old program was a
        // different one. A config already at or past it takes the usual
        // ownership rule through every later bump. To wipe his program again,
        // set this to the new JESSI_SPLIT_REVISION in the same change, and only
        // when that is really what he wants: it also throws away his edits.
        const JESSI_CLEAN_SLATE_REVISION = 20;

        const jessiNorm = (s) => String(s || '').toLowerCase().trim();

        // A fresh entry for a program movement. Every explicit table value is
        // kept, a 0 included, so a table row can say "no PR bump" and have it
        // stick. `cableStack` is true or absent, never false: a table row of
        // false just leaves the field off.
        function newJessiEntry(m) {
            return {
                id: m.id,
                name: m.name,
                typeId: 'standard',
                sets: 1,
                minReps: 6,
                maxReps: 8,
                ...(m.startingWeight !== undefined ? { startingWeight: m.startingWeight } : {}),
                ...(m.loadType !== undefined ? { loadType: m.loadType } : {}),
                ...(m.increment !== undefined ? { increment: m.increment } : {}),
                ...(m.cableStack === true ? { cableStack: true } : {}),
                ...(m.hint !== undefined ? { hint: m.hint } : {}),
                order: 0,
            };
        }

        // Rebuild Jessi's saved program from JESSI_PROGRAM. Pure: returns
        // { config, schedule, history } to persist, or null when there is
        // nothing to do; `schedule` and `history` are null when the saved one
        // should be left alone.
        //
        // WHO THIS TOUCHES. Only a config carrying a numeric `splitRevision`,
        // which nothing but his coach preset and this function has ever written,
        // and whose `coachPreset` stamp (if any) is his. Every other client's
        // config (stamped or from before the stamp existed, coach-code or
        // self-serve, one day called "Full Body" like Grace's or not) has no
        // splitRevision and returns null on the third line. Tests 126 and 127
        // run every other client through this.
        //
        // Never backwards: a config at or past this build's revision is left
        // alone, so an old cached build cannot rebuild a newer program.
        //
        // A crossing from below JESSI_CLEAN_SLATE_REVISION replaces his days
        // with the table: nothing old is kept, nothing extra is added. It also
        // closes (submitted: true) today's open sessions in history, so the
        // new Anterior day never logs into an unsubmitted Full Body session
        // from today (same date, Day 1, other ids). The rows stay as logged.
        //
        // Any later crossing lays JESSI_PROGRAM over his saved days instead.
        // Each program movement claims the saved entry with its id, else the
        // one with its name, so a Chest Press he renamed keeps its slot. The
        // claimed entry keeps everything he owns; only category and order are
        // rewritten. A program movement he doesn't have is added. Anything he
        // added himself goes on the end of the last day, matched by identity,
        // so two with the same name both survive.
        // Is this saved config Jessi's? The same test migrateJessiSplit opens
        // with: his numeric `splitRevision` stamp, and no other client's
        // coachPreset. Never the config's shape. Gates the cable stack switch.
        function isJessiConfig(config) {
            if (!config || typeof config.splitRevision !== 'number') return false;
            return !config.coachPreset || config.coachPreset === 'jessi';
        }

        function migrateJessiSplit(config, workoutHistory, schedule) {
            if (!config || config.version !== 2 || !config.days) return null;
            if (!isJessiConfig(config)) return null;
            if (config.splitRevision >= JESSI_SPLIT_REVISION) return null;

            const dayCount = JESSI_PROGRAM.length;
            const cleanSlate = config.splitRevision < JESSI_CLEAN_SLATE_REVISION;
            const days = {};

            if (cleanSlate) {
                JESSI_PROGRAM.forEach((day, i) => {
                    days[i + 1] = day.movements.map((m, order) => ({
                        ...newJessiEntry(m), category: day.name, order,
                    }));
                });
            } else {
                const existing = Object.keys(config.days)
                    .sort((a, b) => Number(a) - Number(b))
                    .reduce((all, k) => all.concat(config.days[k] || []), []);

                const byId = new Map();
                const byName = new Map();
                for (const e of existing) {
                    if (e.id && !byId.has(e.id)) byId.set(e.id, e);
                    const n = jessiNorm(e.name);
                    if (!byName.has(n)) byName.set(n, e);
                }

                const placed = new Set();
                JESSI_PROGRAM.forEach((day, i) => {
                    days[i + 1] = day.movements
                        .map(m => {
                            const byStableId = byId.get(m.id);
                            const have = (byStableId && !placed.has(byStableId)) ? byStableId
                                : byName.get(jessiNorm(m.name));
                            if (have && !placed.has(have)) {
                                placed.add(have);
                                return have;
                            }
                            return byId.has(m.id) ? null : newJessiEntry(m);
                        })
                        .filter(Boolean)
                        .map((ex, order) => ({ ...ex, category: day.name, order }));
                });

                const last = days[dayCount];
                const extras = existing.filter(e => !placed.has(e));
                days[dayCount] = last.concat(extras.map((ex, i) => ({
                    ...ex, category: JESSI_PROGRAM[dayCount - 1].name, order: last.length + i,
                })));
            }

            // Rewritten only when it no longer fits the program: missing, the
            // wrong number of days, or pointing a weekday at a day that is gone.
            // A map he has edited within the program's days is left alone.
            const scheduleFits = !!schedule
                && Array.isArray(schedule.workoutDays)
                && schedule.totalWorkoutDays === dayCount
                && schedule.workoutDays.every(d => d.workoutDayNumber >= 1 && d.workoutDayNumber <= dayCount);

            // Only today's open sessions can collide with the new day (same
            // date, so they are the ones getJessiLockedDay would pick up).
            const today = new Date().toDateString();
            const collides = (w) => !!w && !w.submitted && new Date(w.date).toDateString() === today;
            const anyOpen = cleanSlate && Array.isArray(workoutHistory) && workoutHistory.some(collides);

            return {
                config: {
                    ...config,
                    days,
                    categories: JESSI_PROGRAM.map(d => d.name),
                    splitRevision: JESSI_SPLIT_REVISION,
                },
                schedule: scheduleFits ? null : {
                    version: 2,
                    ...(schedule || {}),
                    workoutDays: JESSI_SPLIT_SCHEDULE.map(d => ({ ...d })),
                    totalWorkoutDays: dayCount,
                    scheduleIsExplicit: true,
                },
                history: anyOpen
                    ? workoutHistory.map(w => (collides(w) ? { ...w, submitted: true } : w))
                    : null,
            };
        }

        // His coach preset, built from JESSI_PROGRAM. clients.js returns this for
        // his code before it builds anyone else's template, so nothing here can
        // break another client's install. Read at call time, so the load order
        // of clients.js and this file does not matter.
        function buildJessiPreset() {
            return {
                name: JESSI_PROGRAM.map(d => d.name).join(' - '),
                minimalistPrTracking: true,
                // One below his 6-8 goal range, so a set that missed the floor
                // can still be recorded; 8 is the minimalist PR trigger.
                repsDropdown: { min: 5, max: 8 },
                bypassSchedule: true,
                scheduleDays: JESSI_SPLIT_SCHEDULE,
                // What migrateJessiSplit keys off. Without it a fresh install
                // would be invisible to every future revision.
                splitRevision: JESSI_SPLIT_REVISION,
                workoutDays: Object.fromEntries(JESSI_PROGRAM.map((day, i) => [i + 1, {
                    name: day.name,
                    exercises: day.movements.map(m => ({
                        name: m.name,
                        id: m.id,
                        ...(m.startingWeight !== undefined ? { startingWeight: m.startingWeight } : {}),
                        sets: 1,
                        minReps: 6,
                        maxReps: 8,
                        ...(m.loadType !== undefined ? { loadType: m.loadType } : {}),
                        ...(m.increment !== undefined ? { increment: m.increment } : {}),
                        ...(m.cableStack === true ? { cableStack: true } : {}),
                        ...(m.hint !== undefined ? { hint: m.hint } : {}),
                    })),
                }])),
            };
        }

        // ====================================================================
        // JESSI'S ALTERNATING DAYS (spec #16, F22 and F17)
        // ====================================================================
        // His two Days, Anterior (1) and Posterior (2), alternate by his own
        // sessions instead of by weekday. Everything here is behind
        // isJessiConfig, the same mark migrateJessiSplit uses; Ian's weekday
        // map and day pills share the code around it and must not change.

        // isJessiConfig (above) is the gate: a numeric `splitRevision` whose
        // `coachPreset` stamp, if any, is his. Never the config's shape.

        // Which of his two Days a stored session was on: 1 (Anterior), 2
        // (Posterior), or null for anything else (a Full Body session, a
        // retired day). The stored day (a number, or the personal app's
        // 'anterior'/'posterior' label) must name a Day AND the session's rows
        // must belong to that Day's roster: a Full Body session stored as
        // day 1 before the switch carries other ids, so it is neither.
        function jessiSessionDay(session, exercisesByDay) {
            let day = null;
            if (session.day === 1 || session.day === 'anterior') day = 1;
            else if (session.day === 2 || session.day === 'posterior') day = 2;
            if (day === null) return null;
            const roster = new Set(((exercisesByDay || {})[day] || []).map(e => e.id));
            return (session.exercises || []).some(e => roster.has(e.id)) ? day : null;
        }

        // The Day today's unsubmitted session is on, or null. Anything logged
        // and not yet submitted fixes the Day until Submit Day.
        function getJessiLockedDay(history, exercisesByDay, date = new Date()) {
            const today = date.toDateString();
            for (const w of history) {
                if (w.submitted || new Date(w.date).toDateString() !== today) continue;
                const day = jessiSessionDay(w, exercisesByDay);
                if (day) return day;
            }
            return null;
        }

        // The Day he opens on: today's open session's Day, else the opposite of
        // his most recent session when that was Anterior, else Anterior.
        function getJessiDefaultDay(history, exercisesByDay, date = new Date()) {
            const locked = getJessiLockedDay(history, exercisesByDay, date);
            if (locked) return locked;
            // His most recent session first, then what it was: a Full Body (or
            // any other) session as the latest means Anterior.
            let latest = null;
            for (const w of history) {
                if (Number.isNaN(new Date(w.date).getTime())) continue;
                if (!latest || new Date(w.date) > new Date(latest.date)) latest = w;
            }
            return latest && jessiSessionDay(latest, exercisesByDay) === 1 ? 2 : 1;
        }
