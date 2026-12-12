        // Migrate existing data to namespaced keys. Runs once per namespace:
        // the marker below stops a later load copying bare keys back in after
        // Settings -> Reset. The bare keys stay, since the origin is shared
        // with gym-tracker. A device that migrated before the marker existed
        // runs it once more, then gains the marker.
        // Old values whose copy a full device refused, by key. Until a later
        // load copies them, reads of those keys fall back to them.
        const refusedLegacyCopies = {};
        function readWithLegacyFallback(key) {
            return storage.getItem(key) || refusedLegacyCopies[key] || null;
        }

        function migrateToNamespacedStorage() {
            if (storage.getItem('namespaceMigrated')) return;
            const keysToMigrate = ['gymWorkoutHistory', 'gymExerciseConfig', 'gymScheduleConfig', 'lastBackupReminder'];

            let allLanded = true;
            keysToMigrate.forEach(key => {
                // Check if data exists in the old location (without namespace)
                const oldData = localStorage.getItem(key);
                // Check if data already exists in the new location (with namespace)
                const newData = storage.getItem(key);

                // Only migrate if old data exists and new location is empty
                if (oldData && !newData) {
                    storage.setItem(key, oldData);
                    // A refused write (full device) leaves the key empty, so
                    // read it back rather than trust the write.
                    if (storage.getItem(key) !== oldData) {
                        allLanded = false;
                        refusedLegacyCopies[key] = oldData;
                    }
                    // Optionally remove the old data to clean up
                    // Commenting this out to be safe - users can manually clear old data later
                    // localStorage.removeItem(key);
                }
            });
            // Marked only when every needed copy landed, so a refused one is
            // tried again on the next load.
            if (allLanded) storage.setItem('namespaceMigrated', 'true');
        }

        // ============================================================================
        // MIGRATION FUNCTIONS
        // ============================================================================

        function migrateExerciseConfig() {
            const oldConfig = storage.getItem('gymExerciseConfig');
            if (!oldConfig) return;

            const config = JSON.parse(oldConfig);
            if (config.version === 2) return; // Already migrated

            // Transform old format to new
            const newConfig = {
                version: 2,
                days: {
                    1: config.day1 || [],
                    2: config.day2 || []
                },
                categories: config.categories || []
            };

            storage.setItem('gymExerciseConfig', JSON.stringify(newConfig));
        }

        // migrateWorkoutHistory, the oldest history migration, was retired in
        // Nov 2026 (ticket #8). It moved each row's Day into
        // `workoutDayNumber`, each exercise's data into `values` and `type`
        // into `typeId`, a shape nothing in the app reads. The "old" rows it
        // meant to convert (`day` plus flat weight/reps) are the current
        // shape, and its guard never matched current rows, so it kept
        // reshaping live history. repairReshapedHistory below undoes it.

        // Repairs rows in migrateWorkoutHistory's shape so the app can read
        // them: copies `workoutDayNumber` into a missing `day`, and for an
        // exercise with `values`, copies each value into a missing flat field
        // and `typeId` into a missing `type`. It only adds fields; everything
        // else, unknown fields included, is kept. A row or exercise that
        // needs nothing comes back as the same object, and history that needs
        // nothing comes back as the same array, so callers save only when
        // the result differs. Runs on every load and every Import, in both
        // repo modes; a per-row check is cheap and needs no sentinel.
        const REPAIRABLE_VALUE_FIELDS = ['weight', 'reps', 'rounds', 'time', 'level'];

        function repairReshapedExercise(ex) {
            if (!ex || typeof ex !== 'object' || !ex.values || typeof ex.values !== 'object') return ex;
            const added = {};
            REPAIRABLE_VALUE_FIELDS.forEach((f) => {
                if (ex[f] === undefined && ex.values[f] !== undefined) added[f] = ex.values[f];
            });
            if (ex.type === undefined && ex.typeId !== undefined) added.type = ex.typeId;
            return Object.keys(added).length > 0 ? { ...ex, ...added } : ex;
        }

        function repairReshapedRow(row) {
            if (!row || typeof row !== 'object') return row;
            let next = row;
            if (row.day == null && row.workoutDayNumber != null) {
                next = { ...next, day: row.workoutDayNumber };
            }
            if (Array.isArray(row.exercises)) {
                const exercises = row.exercises.map(repairReshapedExercise);
                if (exercises.some((ex, i) => ex !== row.exercises[i])) {
                    next = { ...next, exercises };
                }
            }
            return next;
        }

        function repairReshapedHistory(history) {
            if (!Array.isArray(history)) return history;
            const repaired = history.map(repairReshapedRow);
            return repaired.some((row, i) => row !== history[i]) ? repaired : history;
        }

        // Only for a device with no schedule at all. An existing schedule,
        // the client's own, is never replaced.
        function createDefaultSchedule() {
            if (storage.getItem('gymScheduleConfig')) return;
            // Create a 2-day alternating schedule to preserve old behavior
            const defaultSchedule = {
                version: 2,
                workoutDays: [
                    { dayOfWeek: 'Monday', workoutDayNumber: 1 },
                    { dayOfWeek: 'Wednesday', workoutDayNumber: 2 },
                    { dayOfWeek: 'Friday', workoutDayNumber: 1 },
                    { dayOfWeek: 'Saturday', workoutDayNumber: 2 }
                ],
                totalWorkoutDays: 2
            };

            storage.setItem('gymScheduleConfig', JSON.stringify(defaultSchedule));
        }

