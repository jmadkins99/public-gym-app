        // Calculate which day it should be based on the date
        function getTodayDay() {
            // Load schedule from localStorage
            const savedSchedule = storage.getItem('gymScheduleConfig');
            if (!savedSchedule) {
                // Fallback to alternating days if no schedule
                const today = new Date();
                const referenceDate = new Date(2025, 11, 14);
                today.setHours(0, 0, 0, 0);
                referenceDate.setHours(0, 0, 0, 0);
                const diffTime = today - referenceDate;
                const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
                return (diffDays % 2 === 0) ? 1 : 2;
            }

            const schedule = JSON.parse(savedSchedule);

            // If the schedule wasn't explicitly set on the preset, don't highlight any day as today
            if (!schedule.scheduleIsExplicit) return null;

            const today = new Date();
            const dayOfWeek = today.getDay(); // 0 = Sunday, 1 = Monday, ..., 6 = Saturday

            // Map day numbers to day names
            const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
            const todayName = dayNames[dayOfWeek];

            // Find today's workout day from schedule
            const todayWorkout = schedule.workoutDays.find(wd => wd.dayOfWeek === todayName);

            if (todayWorkout) {
                return todayWorkout.workoutDayNumber;
            }

            // If today is not a workout day, return null (no day to highlight)
            return null;
        }

        // Get the Monday of the week containing a given date
        function getMondayOfWeek(date) {
            const d = new Date(date);
            d.setHours(0, 0, 0, 0);
            const day = d.getDay();
            const diff = day === 0 ? -6 : 1 - day; // If Sunday (0), go back 6 days; otherwise go to Monday
            d.setDate(d.getDate() + diff);
            return d;
        }

        // Get the Monday of the first workout (Week 1 start date)
        // This is cached in localStorage to avoid recalculating
        function getFirstWorkoutMonday(workoutHistory) {
            // Try to get cached value first
            const cached = storage.getItem('firstWorkoutMonday');
            if (cached) {
                return new Date(cached);
            }

            // If no cache and no workout history, use today as default
            if (!workoutHistory || workoutHistory.length === 0) {
                const today = getMondayOfWeek(new Date());
                storage.setItem('firstWorkoutMonday', today.toISOString());
                return today;
            }

            // Find the earliest workout date
            const earliestWorkout = workoutHistory.reduce((earliest, workout) => {
                const workoutDate = new Date(workout.date);
                return !earliest || workoutDate < earliest ? workoutDate : earliest;
            }, null);

            // Get the Monday of that week
            const firstMonday = getMondayOfWeek(earliestWorkout);

            // Cache it for future use
            storage.setItem('firstWorkoutMonday', firstMonday.toISOString());

            return firstMonday;
        }

        // Calculate consecutive week number starting from first workout
        // Week 1 = the week of the first workout, incrementing indefinitely
        function getConsecutiveWeek(date, workoutHistory) {
            const d = new Date(date);
            d.setHours(0, 0, 0, 0);

            const firstMonday = getFirstWorkoutMonday(workoutHistory);
            const currentMonday = getMondayOfWeek(d);

            // Calculate weeks difference
            const diffTime = currentMonday - firstMonday;
            const diffWeeks = Math.floor(diffTime / (7 * 24 * 60 * 60 * 1000));

            return diffWeeks + 1; // Week 1 is the first week
        }

        // Calculate current week number (consecutive weeks starting from first workout)
        function getCurrentWeek(workoutHistory) {
            return getConsecutiveWeek(new Date(), workoutHistory);
        }

        // The rows History and Edit render for a stored session.
        //
        // Today's roster for the session's day is used only when that day has
        // one and every id the session stored belongs to it: renames, reorders
        // and not-yet-logged movements then show through. Otherwise the
        // session's own stored rows are used, so nothing it logged is hidden
        // and no movement it never had shows as NA. This matters once a
        // client's program changes shape under old sessions (Jessi's Full Body
        // day 1 against a later Anterior day 1). Names in the stored rows are
        // looked up by id among every current exercise, falling back to the
        // stored name when nothing matches. Old rows missing newer fields are
        // returned as they are.
        //
        // An exercise switched off in Settings (`enabled === false`) is left
        // out of a session that did not log it, so it does not show as NA;
        // where the session logged it, it still shows, so nothing logged is
        // ever hidden.
        function getSessionRows(workout, exercisesByDay) {
            const stored = workout.exercises || [];
            const storedById = new Map(stored.map(e => [e.id, e]));
            const roster = (exercisesByDay && exercisesByDay[workout.day]) || [];
            const rosterIds = new Set(roster.map(e => e.id));
            const current = new Map();
            Object.values(exercisesByDay || {}).forEach(list =>
                (list || []).forEach(e => current.set(e.id, e)));
            const shown = (e) => current.get(e.id)?.enabled !== false
                || (storedById.has(e.id) && sessionRowHasData(storedById.get(e.id)));

            if (roster.length > 0 && stored.filter(sessionRowHasData).every(e => rosterIds.has(e.id))) {
                return roster.filter(shown);
            }
            return stored.filter(shown).map(e =>
                current.has(e.id) ? { ...e, name: current.get(e.id).name } : e);
        }

        // Whether a stored session row holds anything the user logged. A
        // session's first log writes a placeholder row for every exercise on
        // the day (a bodyweight one even carries weight 'Body Weight'), so the
        // row's presence means nothing; each type is judged on the field its
        // log fills, and NA is not an answer.
        function sessionRowHasData(row) {
            const filled = (v) => !!v && String(v).trim() !== '' && v !== 'NA';
            if (row.isCardio || row.type === 'cardio') {
                return filled(row.intensity) || (row.minutes || 0) > 0 || (row.seconds || 0) > 0;
            }
            if (row.type === 'assault-bike') return filled(row.rounds);
            if (row.type === 'stairmaster') return filled(row.time);
            if (row.type === 'bodyweight') return filled(row.reps);
            return filled(row.weight) || filled(row.reps);
        }

        // Get week number for a specific date
        function getWeekNumber(date, workoutHistory) {
            return getConsecutiveWeek(date, workoutHistory);
        }

        // Parse MM:SS to total seconds. Anything not in that shape reads as 0,
        // a number included — a hand-edited backup can hold one, and it must
        // not throw on the way to a PR check. The strict shape is deliberate:
        // every time the app writes comes from a M:SS dropdown.
        function parseTimeToSeconds(timeStr) {
            if (!timeStr) return 0;
            const parts = String(timeStr).split(':');
            if (parts.length !== 2) return 0;
            const minutes = parseInt(parts[0]) || 0;
            const seconds = parseInt(parts[1]) || 0;
            return minutes * 60 + seconds;
        }

        // Format seconds to MM:SS
        function formatSecondsToTime(totalSeconds) {
            const minutes = Math.floor(totalSeconds / 60);
            const seconds = totalSeconds % 60;
            return `${minutes}:${seconds.toString().padStart(2, '0')}`;
        }

        // Generate deterministic hash for verification purposes
        function hashVerifier(input) {
            let hash = 0;
            for (let i = 0; i < input.length; i++) {
                const char = input.charCodeAt(i);
                hash = ((hash << 5) - hash) + char;
                hash = hash & hash;
            }
            return hash.toString(36);
        }

        // Namespace localStorage based on app path to prevent conflicts between gym-tracker and public-gym-app
        const APP_NAMESPACE = (() => {
            const path = window.location.pathname;
            if (path.includes('/gym-tracker/')) return 'gym-tracker:';
            if (path.includes('/public-gym-app/')) return 'public-gym-app:';
            // Fallback for local development or other paths
            return 'gym-local:';
        })();

        // Helper functions for namespaced localStorage
        const storage = {
            getItem: (key) => localStorage.getItem(APP_NAMESPACE + key),
            // The one guard for every device write. A full device (or storage
            // the browser refuses) throws on write; that must never stop the
            // app loading or saving in memory. A refused write logs a warning,
            // and the data is simply written again by a later save or load.
            // A non-string value is a caller bug (a call with no key leaves the
            // value undefined), so it is logged and never written.
            setItem: (key, value) => {
                if (typeof value !== 'string') {
                    console.error('[storage] Refused non-string write of "' + key + '":', value);
                    return;
                }
                try {
                    localStorage.setItem(APP_NAMESPACE + key, value);
                } catch (e) {
                    console.warn('[storage] Write of "' + key + '" failed, will retry on a later save or load:', e);
                }
            },
            removeItem: (key) => localStorage.removeItem(APP_NAMESPACE + key),
        };

        // Device state that must survive a reload but never leak into
        // tomorrow (Jessi's hand-picked Day). Stored as { date, ...fields };
        // load() hands back that object, or null when it is missing,
        // unreadable or from another date.
        const todayOnlyStorage = {
            load(key) {
                try {
                    const saved = JSON.parse(storage.getItem(key) || 'null');
                    return saved && saved.date === new Date().toDateString() ? saved : null;
                } catch (e) {
                    return null;
                }
            },
            save(key, fields) {
                storage.setItem(key, JSON.stringify({ date: new Date().toDateString(), ...fields }));
            },
            remove(key) {
                storage.removeItem(key);
            },
        };

        // Generate UUID for exercises
        function generateUUID() {
            return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
                const r = Math.random() * 16 | 0;
                const v = c === 'x' ? r : (r & 0x3 | 0x8);
                return v.toString(16);
            });
        }

        // ============================================================
        // SESSION TIMING
        // ============================================================
        // Ported from the personal app, which has run this since Aug 2026.
        // The two apps share no code, only a design, so this is a copy — and
        // case 84 exists to catch the two drifting apart.

        // How long an un-anchored exercise gets docked. When a movement is
        // logged without its Weight Breakdown ever being opened there is no
        // real start, so the span back to the previous log is used instead —
        // minus this, as a flat allowance for walking to the machine and
        // setting it up. Deliberately a blunt constant: it is an estimate
        // standing in for a measurement, and the rows it produces are marked as
        // such rather than dressed up as precise.
        const UNANCHORED_TRANSITION_SECONDS = 120;

        // The longest a single movement is allowed to claim. Past this the
        // number is not wrong-but-plausible, it is nonsense, and the row reports
        // OVERLONG_PLACEHOLDER_SECONDS instead, asterisked as a stand-in.
        //
        // It catches two different things with one rule, which is why there is
        // one constant and not two. A stale foreground stamp — a tab brought
        // forward on the couch an hour before the first log — produces an
        // over-long first movement. So does the one gap the open-panel anchor
        // cannot close: open a panel, touch nothing else for hours, then log it
        // without reopening. Both arrive here as "this movement claims to have
        // taken longer than any movement takes", and both get the same answer.
        //
        // The same 30 minutes also bounds the gap between two LOG presses: a
        // longer one is a break, and is left out of the session total.
        const MAX_EXERCISE_SECONDS = 30 * 60;

        // What an over-long movement counts as. A set did happen, so a typical
        // movement's worth is closer to the truth than NA's zero.
        const OVERLONG_PLACEHOLDER_SECONDS = 5 * 60;

        // Reconstruct how long a session took, and how long each movement in it
        // took, from the timestamps logExercise stamps on each exercise.
        //
        // The clock for one movement runs from the moment its Weight Breakdown
        // panel was opened (`startedAt` — you open it at the machine, to see how
        // to load it) to the moment it was logged (`loggedAt`). That pairing is
        // the whole design: it needs no stopwatch discipline, and because both
        // ends are real gestures, the number measures the work rather than the
        // work plus the walk over.
        //
        // Rows are ordered by `loggedAt`, NOT by program order. Skipping a busy
        // machine and coming back to it later is normal, and sorting by the
        // roster would then attribute a wildly wrong span to whatever sat
        // between them.
        //
        // A row's `seconds` is null when the movement has no usable start at
        // all; the caller renders those NA. A span over MAX_EXERCISE_SECONDS is
        // replaced by OVERLONG_PLACEHOLDER_SECONDS and flagged `placeholder`.
        //
        // The total is the first movement's own time plus, for each later one,
        // the span back to the previous log. A span over MAX_EXERCISE_SECONDS
        // is a break, so only that movement's own time is counted for it.
        //
        // Returns null for any workout with no timestamps at all, which is every
        // session logged before this shipped — history is never migrated, so the
        // caller renders nothing rather than a zero.
        //
        // `liveAt` moves the end of the session total from the last log to that
        // moment — the History ⏱️ passes the current time while today's day is
        // still unsubmitted, so a glance mid-workout reads "how long have I been
        // here" rather than "how long until my last set". It never touches the
        // per-movement rows, and a moment before the last log is ignored. So is
        // one more than MAX_EXERCISE_SECONDS past the last log: no movement
        // takes that long, so the workout is over and was never submitted, and
        // the total falls back to the last log rather than running on into the
        // evening. `live` in the result says whether it took effect.
        function getSessionTiming(workout, foregroundAt, liveAt) {
            if (!workout || !workout.exercises) return null;

            const logged = workout.exercises
                .map(e => ({ entry: e, loggedMs: new Date(e.loggedAt).getTime() }))
                .filter(x => x.entry.loggedAt && !isNaN(x.loggedMs))
                .sort((a, b) => a.loggedMs - b.loggedMs);

            if (logged.length === 0) return null;

            const foregroundMs = foregroundAt ? new Date(foregroundAt).getTime() : NaN;

            const rows = [];
            let totalMs = 0;

            for (let i = 0; i < logged.length; i++) {
                const { entry, loggedMs } = logged[i];
                const startedMs = entry.startedAt ? new Date(entry.startedAt).getTime() : NaN;

                // Three anchors, in descending order of trust.
                let startMs = null;
                let estimated = false;

                if (!isNaN(startedMs) && startedMs <= loggedMs) {
                    // Measured: the panel was opened on this card.
                    startMs = startedMs;
                } else if (i > 0) {
                    // Estimated: span back to the previous log, less the
                    // transition allowance. Clamped so a gap shorter than the
                    // allowance reads 0 rather than negative.
                    startMs = Math.min(
                        logged[i - 1].loggedMs + UNANCHORED_TRANSITION_SECONDS * 1000,
                        loggedMs);
                    estimated = true;
                } else if (!isNaN(foregroundMs) && foregroundMs <= loggedMs) {
                    // Estimated: the first movement of the day has no previous
                    // log to lean on, so the last time the app came to the
                    // foreground stands in. A stale one is rejected below, by
                    // the same rule that rejects any over-long movement.
                    startMs = foregroundMs;
                    estimated = true;
                }

                // A span no single movement plausibly takes counts as the
                // placeholder instead, so it neither reads as a real figure nor
                // wrecks the session total.
                let ownMs = startMs === null ? null : loggedMs - startMs;
                const placeholder = ownMs !== null && ownMs > MAX_EXERCISE_SECONDS * 1000;
                if (placeholder) {
                    ownMs = OVERLONG_PLACEHOLDER_SECONDS * 1000;
                    estimated = false;
                }

                const gapMs = i > 0 ? loggedMs - logged[i - 1].loggedMs : null;
                totalMs += gapMs !== null && gapMs <= MAX_EXERCISE_SECONDS * 1000
                    ? gapMs
                    : (ownMs || 0);

                rows.push({
                    id: entry.id,
                    name: entry.name,
                    seconds: ownMs === null ? null : Math.round(ownMs / 1000),
                    estimated,
                    placeholder
                });
            }

            const lastLoggedMs = logged[logged.length - 1].loggedMs;
            const liveMs = liveAt ? new Date(liveAt).getTime() : NaN;
            const live = !isNaN(liveMs) && liveMs > lastLoggedMs
                && liveMs - lastLoggedMs <= MAX_EXERCISE_SECONDS * 1000;

            return {
                totalSeconds: Math.round(
                    (totalMs + (live ? liveMs - lastLoggedMs : 0)) / 1000),
                rows,
                live
            };
        }

        // Session-scale duration: "1h 13m", or "58m" under the hour. Distinct
        // from formatSecondsToTime above, which renders M:SS and is what the
        // per-exercise rows use — an hour-long total reads badly as "73:24",
        // and a four-minute movement reads badly as "0h 4m".
        function formatDuration(totalSeconds) {
            const hours = Math.floor(totalSeconds / 3600);
            const minutes = Math.floor((totalSeconds % 3600) / 60);
            return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
        }

        // Title for the two timing modals. The personal app can name its days
        // outright; here days are numbered and their display name is whatever
        // the client's own exercises call themselves, so read it off the
        // workout the same way the day selector reads it off the roster.
        function getWorkoutDayLabel(workout) {
            if (!workout) return '';
            const named = (workout.exercises || []).find(e => e && e.category);
            if (named) return named.category;
            return workout.day ? `Day ${workout.day}` : '';
        }

        // `kb-open` on <html> means a text field has focus; the CSS uses it to
        // step the day pills and the deck footer aside for the keyboard. The
        // class is added on focusin and removed on focusout — but focusout is
        // NOT dispatched reliably when the focused element is REMOVED from the
        // document. Chromium sends it, Firefox does not, and the setup wizard
        // unmounts with its coach-code input still focused. The class then
        // stuck for the rest of the session and the workout screen looked
        // half-loaded until a refresh.
        //
        // So the truth is re-derived rather than remembered: whenever anything
        // renders, if nothing is focused the class comes off. Callers invoke
        // this from an effect with no dependency array, because a render is the
        // one thing that reliably happens when the focused node goes away.
        function syncKeyboardChrome() {
            const el = document.activeElement;
            const focused = !!el && el.matches && el.matches('input, textarea');
            if (!focused) document.documentElement.classList.remove('kb-open');
        }
