        // PR / plateau helpers, lifted out of WorkoutView so the card can be a
        // component of its own rather than a closure inside the list.
        //
        // In WorkoutView these closed over `workoutHistory`, which is why they
        // took only an exercise id. Out here that has to be threaded through
        // explicitly — the same conversion the personal app was forced into
        // when it split its own monolith, and the only non-mechanical part of
        // moving them.
        //
        // Three tracking modes read these, and a client has at most one:
        //   prTracking          getPRTrackingRecommendation
        //   minimalistPrTracking getMinimalistPR / Stagnation / getPRStreak
        //   advancedPrTracking   the five plateau-buster helpers
        // Helper function to check for PR tracking recommendations
        function getPRTrackingRecommendation(exerciseId, workoutHistory) {
            if (!workoutHistory || workoutHistory.length === 0) return null;

            const today = new Date();
            today.setHours(0, 0, 0, 0);

            // Find most recent previous workout with valid data for this exercise
            const previousWorkout = workoutHistory
                .filter(w => {
                    const workoutDate = new Date(w.date);
                    workoutDate.setHours(0, 0, 0, 0);
                    // Exclude future workouts
                    if (workoutDate > today) return false;
                    // Exclude today's unsubmitted workout
                    if (workoutDate.getTime() === today.getTime() && !w.submitted) return false;

                    // Check if this workout has valid data for this exercise
                    const exercise = w.exercises.find(e => e.id === exerciseId);
                    if (!exercise) return false;
                    if (!exercise.reps || !exercise.weight) return false;
                    if (exercise.reps === 'NA' || exercise.weight === 'NA') return false;
                    return true;
                })
                .sort((a, b) => new Date(b.date) - new Date(a.date))[0];

            if (!previousWorkout) return null;

            const previousExercise = previousWorkout.exercises.find(e => e.id === exerciseId);
            if (!previousExercise || !previousExercise.reps || !previousExercise.maxReps || !previousExercise.minReps) return null;

            const previousReps = parseInt(previousExercise.reps);
            const maxReps = previousExercise.maxReps;
            const minReps = previousExercise.minReps;

            // Check if hit maxReps or higher (strength gains)
            if (previousReps >= maxReps) {
                return {
                    type: 'strength',
                    weight: previousExercise.weight,
                    message: 'Strength Gains Detected - Weight Increase Recommended',
                    borderColor: '#4CAF50',
                    textColor: '#4CAF50'
                };
            }

            // Check if below minReps (technique opportunity)
            if (previousReps < minReps) {
                return {
                    type: 'technique',
                    weight: previousExercise.weight,
                    message: 'Technique Opportunity Detected - Weight Decrease Recommended',
                    borderColor: '#ff9500',
                    textColor: '#ff9500'
                };
            }

            return null;
        }

        // ── Minimalist PR tracking helpers ────────────────────────────────────────
        // Mirrors the personal-app's simple mode: auto-increment when the last
        // session hit maxReps, plus a "Plateau detected" flag after six
        // identical sessions. No downweight.

        // The weight one PR bump above `lastWeight` and the real jump to it, or
        // null when a cable stack exercise has nothing heavier to make. The
        // snap onto the stack can widen the step, so the jump is re-measured.
        // Both PR paths (minimalist and advanced) call this.
        function nextBumpWeight(exerciseConfig, lastWeight) {
            let increment = getWeightIncrement(exerciseConfig);
            let weight = lastWeight + increment;
            if (resolveCableStack(exerciseConfig)) {
                weight = snapToCableStack(weight);
                if (weight <= lastWeight) return null;
                increment = weight - lastWeight;
            }
            return { weight, increment };
        }

        // Takes the exercise rather than its id so the step can read the
        // client's saved `increment` (see resolveIncrement in plateConfig.js).
        function getMinimalistPR(exerciseConfig, workoutHistory) {
            const exerciseId = exerciseConfig.id;
            if (isNoBump(exerciseConfig)) return null;
            if (!workoutHistory || workoutHistory.length === 0) return null;

            const today = new Date();
            today.setHours(0, 0, 0, 0);

            const previousWorkout = workoutHistory
                .filter(w => {
                    const workoutDate = new Date(w.date);
                    workoutDate.setHours(0, 0, 0, 0);
                    if (workoutDate > today) return false;
                    if (workoutDate.getTime() === today.getTime() && !w.submitted) return false;
                    const exercise = w.exercises.find(e => e.id === exerciseId);
                    if (!exercise) return false;
                    if (!exercise.reps || !exercise.weight) return false;
                    if (exercise.reps === 'NA' || exercise.weight === 'NA') return false;
                    return true;
                })
                .sort((a, b) => new Date(b.date) - new Date(a.date))[0];

            if (!previousWorkout) return null;

            const previousExercise = previousWorkout.exercises.find(e => e.id === exerciseId);
            if (!previousExercise || !previousExercise.reps || !previousExercise.weight) return null;
            if (!previousExercise.maxReps) return null;

            const previousReps = parseInt(previousExercise.reps);
            if (previousReps < previousExercise.maxReps) return null;

            const lastWeight = parseFloat(previousExercise.weight);
            // Topped out on the cable stack: nothing heavier, so carry forward.
            const bump = nextBumpWeight(exerciseConfig, lastWeight);
            if (!bump) return null;
            return {
                weight: bump.weight.toString(),
                lastWeight: previousExercise.weight,
                lastReps: previousExercise.reps,
                increment: bump.increment
            };
        }

        // Six, as in the personal app (b5bda0c). Three flagged too eagerly: a
        // lift can sit at one weight for three sessions on the way to the top
        // of its range, and that is progress rather than a plateau.
        const STAGNATION_SESSIONS = 6;

        function getMinimalistStagnation(exerciseId, workoutHistory) {
            if (!workoutHistory || workoutHistory.length < STAGNATION_SESSIONS) return null;

            const today = new Date();
            today.setHours(0, 0, 0, 0);

            const recent = workoutHistory
                .filter(w => {
                    const workoutDate = new Date(w.date);
                    workoutDate.setHours(0, 0, 0, 0);
                    if (workoutDate > today) return false;
                    if (workoutDate.getTime() === today.getTime() && !w.submitted) return false;
                    const exercise = w.exercises.find(e => e.id === exerciseId);
                    if (!exercise) return false;
                    if (!exercise.reps || !exercise.weight) return false;
                    if (exercise.reps === 'NA' || exercise.weight === 'NA') return false;
                    return true;
                })
                .sort((a, b) => new Date(b.date) - new Date(a.date))
                .slice(0, STAGNATION_SESSIONS);

            if (recent.length < STAGNATION_SESSIONS) return null;

            const exercises = recent.map(w => w.exercises.find(e => e.id === exerciseId));
            const first = exercises[0];
            const allSame = exercises.every(e => e.weight === first.weight && e.reps === first.reps);
            return allSame ? { weight: first.weight, reps: first.reps } : null;
        }

        // Fewest consecutive improvements that earn a badge. One: a single
        // session that beats the one before it is the smallest thing worth
        // calling a streak, and the baseline it beat is not counted.
        const PR_STREAK_MIN = 1;

        function getPRKind(exercise) {
            if (!exercise) return null;
            if (exercise.type === 'assault-bike') return 'assault-bike';
            if (exercise.type === 'stairmaster') return 'stairmaster';
            if (exercise.type === 'bodyweight') return 'bodyweight';
            if (exercise.isCardio || exercise.type === 'cardio' || exercise.typeId === 'cardio') return 'cardio';
            return 'standard';
        }

        const parsePositiveInt = (value) => {
            const parsed = parseInt(value);
            return isNaN(parsed) ? null : parsed;
        };

        const parsePositiveFloat = (value) => {
            const parsed = parseFloat(value);
            return isNaN(parsed) ? null : parsed;
        };

        const cardioSeconds = (exercise) =>
            ((parseInt(exercise?.minutes) || 0) * 60) + (parseInt(exercise?.seconds) || 0);

        function hasComparablePRData(exercise, kind = getPRKind(exercise)) {
            if (!exercise) return false;

            if (kind === 'assault-bike') {
                return parsePositiveInt(exercise.rounds) !== null;
            }

            if (kind === 'stairmaster') {
                const seconds = parseTimeToSeconds(exercise.time);
                return !isNaN(seconds) && seconds > 0;
            }

            if (kind === 'cardio') {
                return cardioSeconds(exercise) > 0;
            }

            if (kind === 'bodyweight') {
                return exercise.reps && exercise.reps !== 'NA' &&
                    parsePositiveInt(exercise.reps) !== null;
            }

            return exercise.weight && exercise.weight !== 'NA' &&
                exercise.reps && exercise.reps !== 'NA' &&
                parsePositiveFloat(exercise.weight) !== null &&
                parsePositiveInt(exercise.reps) !== null;
        }

        // The bottom of the client's reps dropdown, or null for a client who
        // types reps freely. Set by App on every render from its repsDropdown
        // state, because isImprovement is called from far too many places to
        // thread the client's settings through each of them.
        let prRepFloor = null;
        function setPRRepFloor(repsDropdown) {
            const min = repsDropdown && Number(repsDropdown.min);
            prRepFloor = Number.isFinite(min) ? min : null;
        }

        // The reps dropdown for one exercise, or null to type reps freely.
        // Every client gets one since Oct 2026, driven by the exercise's own
        // rep range, the personal app's rule: one below min reps (the
        // failed-set bottom) up to max reps, so 8-12 offers 7 to 12. An
        // exercise whose range Settings left unusable (blank, 0, max below
        // min) falls back to the client's repsDropdown (Jessi and Ian), or to
        // free typing for everyone else.
        function getRepsDropdownRange(exercise, repsDropdown) {
            if (usesTypedReps(exercise)) return null;
            const minReps = Number(exercise && exercise.minReps);
            const maxReps = Number(exercise && exercise.maxReps);
            if (Number.isInteger(minReps) && Number.isInteger(maxReps) && minReps >= 2 && minReps <= maxReps) {
                return { min: minReps - 1, max: maxReps };
            }
            return repsDropdown || null;
        }

        // A weighted set that bottomed out the reps dropdown. The bottom value
        // is not a target anyone trains for — it is the number you log when
        // the set died — so loading more weight and failing on it is a failed
        // attempt at a PR, not a PR. isImprovement refuses it, the one place
        // that decision can live, or the pill, the badges and Submit Day's
        // count would disagree about the same set. Mirrors the personal app's
        // b972f85, with the client's own dropdown standing in for the fixed
        // 3-6 range.
        //
        // Only the NEW session is judged. A failed set still stands as the
        // baseline for the next one, so coming back and getting one more rep at
        // that weight is a real improvement. A client with no dropdown has no
        // floor, and cardio and bodyweight rows never reach this check.
        //
        // Each set is judged by the bottom it was LOGGED under, which
        // logExercise stamps as repsFloor, so editing an exercise's rep range
        // never rewrites old PR badges or streaks. A set from before the stamp
        // keeps the client's dropdown bottom, the only floor that existed then.
        function isFailedSet(entry) {
            if (!entry) return false;
            // Typed reps (increment 0) have no range, so no bottom to hit.
            if (entry.repsFloor === null) return false;
            const floor = Number.isInteger(entry.repsFloor) ? entry.repsFloor : prRepFloor;
            if (floor === null) return false;
            const reps = parsePositiveInt(entry.reps);
            return reps !== null && reps <= floor;
        }

        function isImprovement(newer, older, kind = getPRKind(newer)) {
            if (!hasComparablePRData(newer, kind) || !hasComparablePRData(older, kind)) return false;

            if (kind === 'assault-bike') {
                return parsePositiveInt(newer.rounds) > parsePositiveInt(older.rounds);
            }

            if (kind === 'stairmaster') {
                return parseTimeToSeconds(newer.time) > parseTimeToSeconds(older.time);
            }

            if (kind === 'cardio') {
                return cardioSeconds(newer) > cardioSeconds(older);
            }

            if (kind === 'bodyweight') {
                return parsePositiveInt(newer.reps) > parsePositiveInt(older.reps);
            }

            // Refused before the weight comparison it would otherwise win on.
            if (isFailedSet(newer)) return false;

            const newWeight = parsePositiveFloat(newer.weight);
            const oldWeight = parsePositiveFloat(older.weight);
            const newReps = parsePositiveInt(newer.reps);
            const oldReps = parsePositiveInt(older.reps);

            if (newWeight > oldWeight) return true;
            if (newWeight < oldWeight) return false;
            return newReps > oldReps;
        }

        // The most recent session before `beforeDate` that actually logged this
        // movement - the thing every PR verdict is measured against.
        //
        // Submit Day is deliberately NOT a condition here. It is a ceremony the
        // user performs, not a property of the training: a day whose sets were
        // logged and then left unsubmitted still happened, and the weight on the
        // bar does not care. Gating on it cost the personal app a real session
        // in September 2026 - a day logged in full, never submitted, so the next
        // session was scored against the one before it and took a PR badge for
        // repeating a set it had already done.
        //
        // Nothing else here gated on it either: getPreviousExercise in App feeds
        // the "last session" line and pre-fills the weight input from those days
        // already, so this lookup was the odd one out. One history, one set of
        // sessions, for the suggestion and the verdict alike.
        //
        // The cost, named so it is not met by surprise: a day abandoned with a
        // stray number in it now suppresses a real PR until that row is edited
        // or the day deleted. That is visible and fixable. The failure it
        // replaces was silent.
        //
        // Today's own in-progress record cannot slip in as its own baseline:
        // `beforeDate` is the caller's workout date, and a day only ever holds a
        // second record once the first has been submitted.
        function getPreviousExerciseForPR(exerciseId, workoutHistory, beforeDate, kind) {
            const cutoff = new Date(beforeDate);
            const sortedWorkouts = (workoutHistory || [])
                .filter(w => new Date(w.date) < cutoff)
                .sort((a, b) => new Date(b.date) - new Date(a.date));

            for (const workout of sortedWorkouts) {
                const exercise = workout.exercises && workout.exercises.find(e => e.id === exerciseId);
                if (hasComparablePRData(exercise, kind)) return exercise;
            }

            return null;
        }

        function isExercisePRInWorkout(exercise, workout, workoutHistory) {
            if (!exercise || !workout || !workoutHistory) return false;

            const kind = getPRKind(exercise);
            if (!hasComparablePRData(exercise, kind)) return false;

            const previous = getPreviousExerciseForPR(exercise.id, workoutHistory, workout.date, kind);
            return !!previous && isImprovement(exercise, previous, kind);
        }

        // The same run getPRStreak counts, but as it stood at the end of
        // `workout` rather than as it stands today. getPRStreak walks back from
        // the present, which is what the card's pill wants — it is about the
        // set you are walking up to. History is a ledger: each row is read on
        // its own day, or every entry in a run would carry the run's final
        // number.
        //
        // Same arbiter (isImprovement), same skip rule (hasComparablePRData),
        // same "strictly older than this entry" baseline as
        // getPreviousExerciseForPR, and Submit Day is no more a condition here
        // than it is there. Returns the consecutive improvements ending at this
        // session: 1 is a lone PR, 2+ a run. isExercisePRInWorkout still
        // decides whether a badge appears; this only decides what it says.
        // Mirrors the personal app's getPRStreakInWorkout.
        function getPRStreakInWorkout(exercise, workout, workoutHistory) {
            if (!exercise || !workout || !workoutHistory) return 0;
            const kind = getPRKind(exercise);
            if (!hasComparablePRData(exercise, kind)) return 0;

            const cutoff = new Date(workout.date);
            const older = workoutHistory
                .filter(w => new Date(w.date) < cutoff)
                .map(w => ({ w, e: w.exercises && w.exercises.find(x => x.id === exercise.id) }))
                .filter(({ e }) => hasComparablePRData(e, kind))
                .sort((a, b) => new Date(b.w.date) - new Date(a.w.date))
                .map(({ e }) => e);

            const entries = [exercise, ...older];
            let streak = 0;
            for (let i = 0; i + 1 < entries.length; i++) {
                if (!isImprovement(entries[i], entries[i + 1], kind)) break;
                streak++;
            }
            return streak;
        }

        // The mirror image of getMinimalistStagnation: how many consecutive
        // times this lift has moved *forward*. Same history walk, no slice —
        // a streak has no ceiling. Renders as the gold-outline flame pill in the
        // exercise header.
        //
        // It counts improvements, not sessions: the oldest session in the
        // run is the baseline you improved *from*, so a flat stretch capped
        // by one better session reads 1, not 2.
        //
        // A session extends the streak when the weight went up, or the
        // weight held and the reps went up. It breaks on an identical
        // session, a weight drop, and fewer reps at the same weight.
        //
        // The weight-up case ignores reps entirely, and that is deliberate:
        // getMinimalistPR bumps the weight once you hit maxReps, and the
        // next session starts back at minReps — on Jessi's 5-8 range that
        // is 8 reps to 5. Counting the app's own reward for progressing as
        // backsliding would cap every streak at maxReps - minReps.
        function getPRStreak(exerciseId, workoutHistory) {
            if (!workoutHistory || workoutHistory.length === 0) return null;

            const today = new Date();
            today.setHours(0, 0, 0, 0);

            const sessions = workoutHistory
                .filter(w => {
                    const workoutDate = new Date(w.date);
                    workoutDate.setHours(0, 0, 0, 0);
                    if (workoutDate > today) return false;
                    if (workoutDate.getTime() === today.getTime() && !w.submitted) return false;
                    const exercise = w.exercises.find(e => e.id === exerciseId);
                    if (!exercise) return false;
                    if (!exercise.reps || !exercise.weight) return false;
                    if (exercise.reps === 'NA' || exercise.weight === 'NA') return false;
                    return true;
                })
                .sort((a, b) => new Date(b.date) - new Date(a.date));

            if (sessions.length === 0) return null;

            const entries = sessions.map(w => w.exercises.find(e => e.id === exerciseId));

            // Starts at 0: one session on its own is a baseline, not a gain.
            let streak = 0;
            for (let i = 0; i + 1 < entries.length; i++) {
                if (!isImprovement(entries[i], entries[i + 1], getPRKind(entries[i]))) break;
                streak++;
            }

            return streak >= PR_STREAK_MIN ? streak : null;
        }

        // ── Advanced PR tracking helpers ──────────────────────────────────────────

        // TODO: make these dynamic per exercise instead of hardcoded
        const ADV_MIN_REPS = 6;
        const ADV_MAX_REPS = 8;


        // Check if last submitted session for this day flagged this exercise as a plateau buster
        function isPlateauBuster(exerciseId, workoutHistory) {
            if (!workoutHistory || workoutHistory.length === 0) return false;
            const today = new Date(); today.setHours(0, 0, 0, 0);
            const previousWorkout = workoutHistory
                .filter(w => {
                    const d = new Date(w.date); d.setHours(0, 0, 0, 0);
                    if (d > today) return false;
                    if (d.getTime() === today.getTime() && !w.submitted) return false;
                    const ex = w.exercises.find(e => e.id === exerciseId);
                    if (!ex || !ex.reps || ex.reps === 'NA') return false;
                    if (ex.type !== 'bodyweight' && (!ex.weight || ex.weight === 'NA')) return false;
                    return true;
                })
                .sort((a, b) => new Date(b.date) - new Date(a.date))[0];
            if (!previousWorkout || !previousWorkout.plateauBusters) return false;
            return previousWorkout.plateauBusters.includes(exerciseId);
        }

        // Trial of Strength: two sessions ago had plateau buster, last session hit maxReps+
        function getPRWeightRecovery(exerciseId, workoutHistory) {
            if (!workoutHistory || workoutHistory.length < 2) return null;
            const today = new Date(); today.setHours(0, 0, 0, 0);
            const previousWorkouts = workoutHistory
                .filter(w => {
                    const d = new Date(w.date); d.setHours(0, 0, 0, 0);
                    if (d > today) return false;
                    if (d.getTime() === today.getTime() && !w.submitted) return false;
                    const ex = w.exercises.find(e => e.id === exerciseId);
                    if (!ex || !ex.reps || ex.reps === 'NA') return false;
                    if (ex.type !== 'bodyweight' && (!ex.weight || ex.weight === 'NA')) return false;
                    return true;
                })
                .sort((a, b) => new Date(b.date) - new Date(a.date));
            if (previousWorkouts.length < 2) return null;
            const lastWeek = previousWorkouts[0];
            const twoWeeksAgo = previousWorkouts[1];
            if (twoWeeksAgo.plateauBusters && twoWeeksAgo.plateauBusters.includes(exerciseId)) {
                const lastWeekEx = lastWeek.exercises.find(e => e.id === exerciseId);
                const twoWeeksEx = twoWeeksAgo.exercises.find(e => e.id === exerciseId);
                if (lastWeekEx && parseInt(lastWeekEx.reps) >= (lastWeekEx.maxReps || ADV_MAX_REPS) && twoWeeksEx) {
                    return {
                        weight: twoWeeksEx.weight,
                        reps: (twoWeeksEx.minReps || ADV_MIN_REPS).toString()
                    };
                }
            }
            return null;
        }

        // Failed plateau buster retry: two sessions ago had plateau buster, last session got
        // in rep range but didn't reach maxReps
        function getFailedPlateauBusterRetry(exerciseId, workoutHistory) {
            if (!workoutHistory || workoutHistory.length < 2) return null;
            const today = new Date(); today.setHours(0, 0, 0, 0);
            const previousWorkouts = workoutHistory
                .filter(w => {
                    const d = new Date(w.date); d.setHours(0, 0, 0, 0);
                    if (d > today) return false;
                    if (d.getTime() === today.getTime() && !w.submitted) return false;
                    const ex = w.exercises.find(e => e.id === exerciseId);
                    if (!ex || !ex.reps || ex.reps === 'NA') return false;
                    if (ex.type !== 'bodyweight' && (!ex.weight || ex.weight === 'NA')) return false;
                    return true;
                })
                .sort((a, b) => new Date(b.date) - new Date(a.date));
            if (previousWorkouts.length < 2) return null;
            const lastWeek = previousWorkouts[0];
            const twoWeeksAgo = previousWorkouts[1];
            if (twoWeeksAgo.plateauBusters && twoWeeksAgo.plateauBusters.includes(exerciseId)) {
                const lastWeekEx = lastWeek.exercises.find(e => e.id === exerciseId);
                if (lastWeekEx && lastWeekEx.reps && lastWeekEx.weight) {
                    const lastReps = parseInt(lastWeekEx.reps);
                    if (lastReps >= (lastWeekEx.minReps || ADV_MIN_REPS) && lastReps < (lastWeekEx.maxReps || ADV_MAX_REPS)) {
                        return {
                            weight: lastWeekEx.weight,
                            targetReps: (lastReps + 1).toString(),
                            lastReps: lastWeekEx.reps
                        };
                    }
                }
            }
            return null;
        }

        // PR Auto-Regulation: last session hit maxReps+ → bump weight up
        function getPRAutoRegulation(exerciseConfig, workoutHistory) {
            const exerciseId = exerciseConfig.id;
            if (isNoBump(exerciseConfig)) return null;
            if (!workoutHistory || workoutHistory.length === 0) return null;
            const today = new Date(); today.setHours(0, 0, 0, 0);
            const previousWorkout = workoutHistory
                .filter(w => {
                    const d = new Date(w.date); d.setHours(0, 0, 0, 0);
                    if (d > today) return false;
                    if (d.getTime() === today.getTime() && !w.submitted) return false;
                    const ex = w.exercises.find(e => e.id === exerciseId);
                    if (!ex || !ex.reps || ex.reps === 'NA') return false;
                    if (!ex.weight || ex.weight === 'NA') return false;
                    return true;
                })
                .sort((a, b) => new Date(b.date) - new Date(a.date))[0];
            if (!previousWorkout) return null;
            const previousEx = previousWorkout.exercises.find(e => e.id === exerciseId);
            if (!previousEx) return null;
            if (previousEx.reps && parseInt(previousEx.reps) >= (previousEx.maxReps || ADV_MAX_REPS) && previousEx.weight) {
                const lastWeight = parseFloat(previousEx.weight);
                const bump = nextBumpWeight(exerciseConfig, lastWeight);
                if (!bump) return null;
                const { weight, increment } = bump;
                return {
                    weight: weight.toString(),
                    lastWeight: previousEx.weight,
                    lastReps: previousEx.reps,
                    increment
                };
            }
            return null;
        }

        // The weight of the last submitted session that has real weight and
        // reps for this exercise: the same lookup the plateau buster decrement
        // uses, so a newer NA row can't hide the set that drives it.
        function getLastPRWeight(exerciseId, workoutHistory) {
            if (!workoutHistory || workoutHistory.length === 0) return null;
            const today = new Date(); today.setHours(0, 0, 0, 0);
            const previousWorkout = workoutHistory
                .filter(w => {
                    const d = new Date(w.date); d.setHours(0, 0, 0, 0);
                    if (d > today) return false;
                    if (d.getTime() === today.getTime() && !w.submitted) return false;
                    const ex = w.exercises.find(e => e.id === exerciseId);
                    if (!ex || !ex.reps || ex.reps === 'NA') return false;
                    if (!ex.weight || ex.weight === 'NA') return false;
                    return true;
                })
                .sort((a, b) => new Date(b.date) - new Date(a.date))[0];
            if (!previousWorkout) return null;
            return previousWorkout.exercises.find(e => e.id === exerciseId).weight;
        }

        // Plateau buster decrement: last session was plateau buster and they got < minReps →
        // drop weight by the exercise's increment amount
        function getPlateauBusterDecrement(exerciseConfig, workoutHistory) {
            const exerciseId = exerciseConfig.id;
            if (isNoBump(exerciseConfig)) return null;
            if (!workoutHistory || workoutHistory.length === 0) return null;
            const today = new Date(); today.setHours(0, 0, 0, 0);
            const previousWorkout = workoutHistory
                .filter(w => {
                    const d = new Date(w.date); d.setHours(0, 0, 0, 0);
                    if (d > today) return false;
                    if (d.getTime() === today.getTime() && !w.submitted) return false;
                    const ex = w.exercises.find(e => e.id === exerciseId);
                    if (!ex || !ex.reps || ex.reps === 'NA') return false;
                    if (!ex.weight || ex.weight === 'NA') return false;
                    return true;
                })
                .sort((a, b) => new Date(b.date) - new Date(a.date))[0];
            if (!previousWorkout || !previousWorkout.plateauBusters ||
                !previousWorkout.plateauBusters.includes(exerciseId)) return null;
            const previousEx = previousWorkout.exercises.find(e => e.id === exerciseId);
            const previousReps = parseInt(previousEx?.reps) || 0;
            // Only drop weight if they truly failed (< minReps); stagnation keeps same weight
            if (previousReps >= (previousEx?.minReps || ADV_MIN_REPS)) return null;
            if (previousEx && previousEx.weight) {
                const increment = getWeightIncrement(exerciseConfig);
                return {
                    weight: (parseFloat(previousEx.weight) - increment).toString(),
                    lastWeight: previousEx.weight,
                    increment
                };
            }
            return null;
        }
