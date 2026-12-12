        const { useState, useEffect, useRef, useMemo } = React;
        // ============================================================================
        // APP COMPONENT
        // ============================================================================

        // Last time the app came to the foreground, used as the fallback start
        // for the FIRST movement of a session when its Weight Breakdown was
        // never opened. Deliberately module level rather than state: it must
        // survive re-renders and is never rendered itself.
        //
        // visibilitychange rather than load, because a phone in a gym resumes
        // this app from the background rather than reloading it, so the last
        // real load can be a day stale. getSessionTiming still caps how old
        // this may be before it stops counting as evidence.
        let lastForegroundAt = new Date().toISOString();
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
                lastForegroundAt = new Date().toISOString();
            }
        });

        function App() {
            const [currentView, setCurrentView] = useState('workout');
            const [currentDay, setCurrentDay] = useState(1);
            // Whether the saved config carries Jessi's mark (isJessiConfig).
            // His Day follows his weekday map constant, his deck has no day
            // pills and Settings has a Day toggle; everyone else is untouched.
            const [isJessi, setIsJessi] = useState(false);
            // The Day a just-submitted session was on, for the Day Breakdown,
            // which must read that session's Day, not the Day Submit moved to.
            const [breakdownDay, setBreakdownDay] = useState(null);
            const [workoutData, setWorkoutData] = useState({});
            const [loggedExercises, setLoggedExercises] = useState({});
            const [workoutHistory, setWorkoutHistory] = useState([]);
            const [showSuccess, setShowSuccess] = useState(false);
            const [successMessage, setSuccessMessage] = useState('');
            // Gold toast for a PR log, matching the card's celebration.
            const [successIsPR, setSuccessIsPR] = useState(false);
            const [exercisesByDay, setExercisesByDay] = useState({});
            // His Day logic applies only once his program really has two Days
            // (Anterior and Posterior). Until the program switch his saved
            // config is still the one-day Full Body, which has only one Day
            // and keeps the saved weekday-map behavior.
            const jessiAlt = isJessi
                && (exercisesByDay[1] || []).length > 0 && (exercisesByDay[2] || []).length > 0;
            const [schedule, setSchedule] = useState(null);
            const [exerciseCategories, setExerciseCategories] = useState([]);
            const [prTracking, setPrTracking] = useState(false);
            const [advancedPrTracking, setAdvancedPrTracking] = useState(false);
            const [minimalistPrTracking, setMinimalistPrTracking] = useState(false);
            // { min, max } turns the standard card's free-type Reps field into a
            // dropdown of that inclusive range. null = free-type (everyone else).
            const [repsDropdown, setRepsDropdown] = useState(null);
            const [expandedWeightBreakdown, setExpandedWeightBreakdown] = useState(null);
            // Which card the deck is parked on. It lives up here for the same
            // reason expandedWeightBreakdown does: SwipeDeck is unmounted while
            // History is on screen, so anything it holds itself is gone by the
            // time you come back. Keeping the position and the open panel
            // together is what makes a trip to History a detour rather than a
            // restart - you look something up, you come back, the card you were
            // standing at is still open in front of you, its clock still
            // running.
            const [deckIndex, setDeckIndex] = useState(0);
            // The day restoreOpenCard put back, for the schedule effect below,
            // which picks today's day after hydration and would otherwise
            // overwrite it a moment later.
            const restoredDay = useRef(null);
            // The calendar date this app believes it is. A tab left open
            // overnight comes back to the foreground without reloading, so
            // everything keyed to "today" would otherwise stay on the date the
            // page loaded on. Only a change of date moves it, never every return.
            const [today, setToday] = useState(() => new Date().toDateString());
            const lastChosenOn = useRef(today);
            useEffect(() => {
                const onVisible = () => {
                    if (document.visibilityState === 'visible') setToday(new Date().toDateString());
                };
                document.addEventListener('visibilitychange', onVisible);
                return () => document.removeEventListener('visibilitychange', onVisible);
            }, []);

            // Jessi's Day for a load or a new date: the Day of today's open
            // session, else a Day he picked in Settings earlier today on this
            // device, else his weekday map's Day for today (local date).
            const jessiPickDay = (history) => {
                const locked = getJessiLockedDay(history, exercisesByDay);
                if (locked) return locked;
                const pick = (todayOnlyStorage.load('dayPick') || {}).day;
                if (pick === 1 || pick === 2) return pick;
                return getJessiDefaultDay(history, exercisesByDay);
            };
            // The Day today's open session fixes, which freezes the toggle.
            const jessiLockedDay = useMemo(
                () => (jessiAlt ? getJessiLockedDay(workoutHistory, exercisesByDay) : null),
                [jessiAlt, workoutHistory, exercisesByDay, today]);
            // The Settings toggle: a Day for the rest of the calendar day.
            // Refused while a session is open.
            const chooseJessiDay = (day) => {
                if (!jessiAlt || jessiLockedDay || day === currentDay) return;
                todayOnlyStorage.save('dayPick', { day });
                setCurrentDay(day);
                setDeckIndex(0);
                closeWeightBreakdown();
            };

            // When each exercise's Weight Breakdown panel was opened today,
            // keyed by id — the start half of every movement's clock.
            //
            // Mirrored to a device-local storage key rather than through the
            // repo: this is scaffolding for the session in progress, not
            // history. Once an exercise is logged its start is baked into the
            // workout record and this map stops mattering for it, so all the
            // mirror buys is surviving a mid-session reload with un-logged
            // movements still anchored. Stamped with the date and dropped on a
            // new day, so yesterday's anchors can never leak into today.
            const saveStartTimes = (times) => {
                storage.setItem('exerciseStartTimes', JSON.stringify({
                    date: new Date().toDateString(),
                    times
                }));
                return times;
            };

            // Wipe every anchor. Called when a day is closed out, so the next
            // session cannot inherit a stamp from the one before it — the same
            // reason loggedExercises and workoutData are cleared there.
            const clearStartTimes = () => {
                setExerciseStartTimes({});
                storage.removeItem('exerciseStartTimes');
            };

            const [exerciseStartTimes, setExerciseStartTimes] = useState(() => {
                try {
                    const saved = JSON.parse(storage.getItem('exerciseStartTimes') || 'null');
                    return saved && saved.date === new Date().toDateString() ? saved.times : {};
                } catch (e) {
                    return {};
                }
            });

            // Opening a Weight Breakdown is what starts a movement's clock, so
            // it is one-way: there is no Hide arm, and re-pressing the button on
            // the card already open does nothing. A toggle would make "which tap
            // started the set?" ambiguous, and neither answer is right.
            //
            // Note this REPLACES the anchor map rather than merging into it. At
            // most one movement is anchored at a time, because an open panel
            // means work under way at that machine and that stops being true the
            // moment you walk to another one. Without it, peeking at Chest
            // Press, going to do Shoulder Press, then coming back to log Chest
            // Press reports the Shoulder Press work as part of the Chest Press
            // set. Dropping the anchor means that log has none, so it falls back
            // to the estimate and is marked as one — the honest answer.
            const openWeightBreakdown = (exerciseId) => {
                if (expandedWeightBreakdown === exerciseId) return;
                setExpandedWeightBreakdown(exerciseId);
                setExerciseStartTimes(() => saveStartTimes({
                    [exerciseId]: new Date().toISOString()
                }));
            };
            // Closing a panel drops its anchor too. The anchor is the claim that
            // a set is under way at that machine, and a shut card makes no such
            // claim: LOG only exists on the open face, and reopening stamps a
            // fresh one anyway. What this buys is that storage only ever names
            // a card that is actually open, which is what lets restoreOpenCard
            // trust it. No id closes whatever is open (a day switch).
            const closeWeightBreakdown = (exerciseId) => {
                setExpandedWeightBreakdown(cur =>
                    (exerciseId === undefined || cur === exerciseId ? null : cur));
                setExerciseStartTimes(prev => {
                    if (exerciseId === undefined) {
                        return Object.keys(prev).length ? saveStartTimes({}) : prev;
                    }
                    if (!prev[exerciseId]) return prev;
                    const updated = { ...prev };
                    delete updated[exerciseId];
                    return saveStartTimes(updated);
                });
            };

            // Reopen the card that was open when the page went away. Phones
            // reload a backgrounded tab on their own between sets, and the open
            // panel, deck position and day are plain state, so a reload used to
            // land on card one of the default day, shut — and the swipe up
            // needed to reach LOG re-stamped the anchor, so a two-minute set
            // logged as a few seconds. Mirrors the personal app's 9f7b02a and
            // 24f0305.
            //
            // The surviving anchor is enough to put it all back: at most one
            // exists, only while its card is open (closeWeightBreakdown and
            // logExercise both drop it), and it is date-stamped. Because the
            // panel comes back already open, openWeightBreakdown's no-op on an
            // open card keeps the original stamp. Skipped for an anchor whose
            // movement is gone from the program or already logged today.
            const restoreOpenCard = (days, history) => {
                const today = new Date().toDateString();
                for (const id of Object.keys(exerciseStartTimes)) {
                    // A switched-off movement is not on the deck, so there is
                    // no card to put back open.
                    const dayNum = Object.keys(days).find(d => (days[d] || []).some(ex => ex.id === id && ex.enabled !== false));
                    if (dayNum === undefined) continue;
                    const record = history.find(w => new Date(w.date).toDateString() === today
                        && String(w.day) === String(dayNum) && !w.submitted);
                    const row = record && record.exercises.find(e => e.id === id);
                    if (row && hasLoggedData(row)) continue;

                    const roster = days[dayNum].filter(ex => ex.enabled !== false)
                        .sort((a, b) => a.order - b.order);
                    restoredDay.current = Number(dayNum);
                    setCurrentDay(Number(dayNum));
                    setDeckIndex(roster.findIndex(ex => ex.id === id));
                    setExpandedWeightBreakdown(id);
                    return;
                }
            };

            const [celebration, setCelebration] = useState(null);
            const [showSettings, setShowSettings] = useState(false);
            // The swipe-down edit over the deck: { id, day } of the card.
            const [quickEdit, setQuickEdit] = useState(null);
            // Jessi only: read the saved config's own stamp, the same one
            // buildExerciseConfig carries forward.
            // The config last loaded or built, kept in memory because a full
            // device never stored it; storage is the fallback.
            const lastConfig = useRef(null);
            const showCableStack = () => {
                try { return isJessiConfig(lastConfig.current || JSON.parse(storage.getItem('gymExerciseConfig'))); }
                catch (e) { return false; }
            };
            const [showBackupReminder, setShowBackupReminder] = useState(false);
            const [showDayBreakdown, setShowDayBreakdown] = useState(false);
            const [showEditWorkout, setShowEditWorkout] = useState(false);
            const [editingWorkout, setEditingWorkout] = useState(null);
            // The History card on screen, as a YYYY-MM-DD date key. The
            // History tab puts it back on the newest session's date; see
            // HistoryDeck.
            const [viewingDate, setViewingDate] = useState(() => historyDateKey(new Date()));
            const [showWizard, setShowWizard] = useState(false);
            const [fieldErrors, setFieldErrors] = useState({});
            const [hydrated, setHydrated] = useState(false);
            const [showSyncPrompt, setShowSyncPrompt] = useState(false);
            // A field having focus IS the keyboard being up, on every platform,
            // with no thresholds to be wrong about. focusin/focusout bubble, so
            // one pair of listeners covers every card the deck ever mounts.
            useEffect(() => {
                // Deliberately NOT select. A dropdown raises a picker, not a
                // text keyboard, and it closes on the first tap — so reshaping
                // the card for it means hiding the day pills and the footer for
                // a fraction of a second, which reads as the page lurching.
                const isField = (el) => !!el && el.matches && el.matches('input, textarea');
                const open = (e) => {
                    if (isField(e.target)) document.documentElement.classList.add('kb-open');
                };
                const close = (e) => {
                    if (!isField(e.target)) return;
                    // A blur that immediately re-focuses another field (weight
                    // to reps) must not flicker the layout, so settle first and
                    // ask what actually has focus.
                    setTimeout(() => {
                        if (!isField(document.activeElement)) {
                            document.documentElement.classList.remove('kb-open');
                        }
                    }, 0);
                };
                document.addEventListener('focusin', open);
                document.addEventListener('focusout', close);
                return () => {
                    document.removeEventListener('focusin', open);
                    document.removeEventListener('focusout', close);
                };
            }, []);

            // See syncKeyboardChrome in utils.js. No dependency array on
            // purpose: the class must not be able to outlive the field.
            useEffect(() => { syncKeyboardChrome(); });

            // Keep --vvh on <html> equal to the VISUAL viewport height, which is
            // what the app shell is sized to.
            //
            // The layout and visual viewports are the same until something
            // covers part of the screen. Then they diverge: iOS shrinks the
            // visual viewport for the keyboard and, if the page is taller than
            // what is left, scrolls the focused input into view — which is what
            // drags the card up and takes the exercise name off the top. Sizing
            // to the visual viewport means everything already fits, so there is
            // nothing for the browser to scroll.
            //
            // The `scroll` listener is the load-bearing one for the keyboard:
            // iOS pans the visual viewport rather than scrolling the document,
            // so that event is the only notification that anything moved.
            useEffect(() => {
                const vv = window.visualViewport;
                const apply = () => {
                    const style = document.documentElement.style;
                    style.setProperty('--vvh', (vv ? vv.height : window.innerHeight) + 'px');
                    // How far iOS has panned the visible area down the page.
                    style.setProperty('--vvo', (vv ? vv.offsetTop : 0) + 'px');
                };
                apply();
                if (vv) {
                    vv.addEventListener('resize', apply);
                    vv.addEventListener('scroll', apply);
                }
                window.addEventListener('resize', apply);
                window.addEventListener('orientationchange', apply);
                return () => {
                    if (vv) {
                        vv.removeEventListener('resize', apply);
                        vv.removeEventListener('scroll', apply);
                    }
                    window.removeEventListener('resize', apply);
                    window.removeEventListener('orientationchange', apply);
                };
            }, []);

            // Lifted out of WorkoutView so the deck can label its day pills.
            // A program is N numbered days; the display name is whatever the
            // client's own roster calls that day, which is the first exercise's
            // category (the wizard writes the day name there).
            const totalWorkoutDays = schedule
                ? schedule.totalWorkoutDays : Object.keys(exercisesByDay).length;
            const getDayName = (dayNum) => {
                const dayExercises = exercisesByDay[dayNum];
                if (dayExercises && dayExercises.length > 0) return dayExercises[0].category;
                return `Day ${dayNum}`;
            };

            const currentWeek = useMemo(() => getCurrentWeek(workoutHistory), [workoutHistory]);
            const hasMigratedWeeks = useRef(false);

            useEffect(() => {
                window.repoReady.then((repo) => {
                // Legacy localStorage-era migrations. Only meaningful in local
                // mode: cloud data is imported post-migration, and a fresh
                // device must not re-run one-shots just because its own
                // localStorage lacks the sentinel flags. They reshape the
                // stored keys, so they run before loadAll reads them.
                if (repo.mode === 'local') {
                // Migrate existing data to namespaced storage (one-time for existing users)
                migrateToNamespacedStorage();

                // Jessi's local one-shots used to run here. They identified his
                // install by the shape of its config, which other clients'
                // programs shared, and were retired in revision 16 (Sep 2026).
                // His program is migrated by migrateJessiSplit below, which only
                // ever touches a config carrying his splitRevision stamp.

                // Check if setup is completed
                const setupCompleted = storage.getItem('gymSetupCompleted');

                if (!setupCompleted) {
                    // Check if user has existing data
                    const hasHistory = readWithLegacyFallback('gymWorkoutHistory');
                    const hasConfig = readWithLegacyFallback('gymExerciseConfig');

                    if (hasHistory || hasConfig) {
                        // Existing user - auto-migrate. History is left as
                        // it is: migrateWorkoutHistory is retired, and
                        // repairReshapedHistory below runs in both modes.
                        migrateExerciseConfig();
                        createDefaultSchedule();

                        // Mark setup as completed
                        storage.setItem('gymSetupCompleted', JSON.stringify({
                            version: 1,
                            completed: true,
                            completedAt: new Date().toISOString(),
                            migrated: true
                        }));
                    } else {
                        // New user - show wizard
                        setShowWizard(true);
                        setHydrated(true);
                        return; // Don't load data yet
                    }
                }
                }

                return repo.loadAll().then(({ workoutHistory: savedHistory, exerciseConfig: savedConfig, scheduleConfig: savedSchedule, setupCompleted: savedSetup }) => {
                // Rows the retired migrateWorkoutHistory reshaped get their
                // `day` and flat fields back. Saved only when a row changed,
                // so a client with no such rows sees no write at all. A failed
                // save (a full localStorage) must not stop the app loading;
                // the repair simply runs again next load.
                const repairedHistory = repairReshapedHistory(savedHistory);
                if (repairedHistory !== savedHistory) {
                    savedHistory = repairedHistory;
                    try {
                        repo.saveHistory(savedHistory);
                    } catch (e) {
                        console.warn('[history repair] save failed, will retry next load:', e);
                    }
                }

                // Cloud mode, nothing set up yet (a brand-new client on a fresh
                // device, or cloud workouts with no setup marker): run the
                // wizard; its saves sync through the repo. Any loaded workouts
                // go into History now, so the client sees them once the wizard
                // finishes and the first save afterwards doesn't delete them.
                if (savedHistory) {
                    setWorkoutHistory(savedHistory);
                }
                if (repo.mode !== 'local' && !savedSetup) {
                    setShowWizard(true);
                    setHydrated(true);
                    return;
                }

                // Load workout schedule
                if (savedSchedule) {
                    setSchedule(savedSchedule);
                }

                // Load custom exercise configurations
                if (savedConfig) {
                    // Jessi's program (migrations.jessi.js): rebuilt from
                    // JESSI_PROGRAM on each JESSI_SPLIT_REVISION bump, and a
                    // no-op for every other client — it requires his
                    // splitRevision stamp. Runs in BOTH modes, so it is the one
                    // path that reaches his signed-in phone.
                    const split = migrateJessiSplit(savedConfig, savedHistory, savedSchedule);
                    if (split) {
                        savedConfig = split.config;
                        repo.saveExerciseConfig(split.config);
                        // The clean slate closes sessions the old program left
                        // open, so the new Day never logs into one.
                        if (split.history) {
                            savedHistory = split.history;
                            repo.saveHistory(savedHistory);
                            setWorkoutHistory(savedHistory);
                        }
                        if (split.schedule) {
                            repo.saveScheduleConfig(split.schedule);
                            setSchedule(split.schedule);
                        }
                        console.log('[Jessi program] revision', split.config.splitRevision, 'applied');
                    }

                    const config = savedConfig;
                    lastConfig.current = config;
                    setIsJessi(isJessiConfig(config));

                    // Check for version 2 format (from wizard)
                    if (config.version === 2 && config.days) {
                        // Sort exercises in each day by order
                        const sortedDays = {};
                        Object.keys(config.days).forEach(dayNum => {
                            sortedDays[dayNum] = config.days[dayNum].sort((a, b) => a.order - b.order);
                        });
                        setExercisesByDay(sortedDays);

                        if (config.categories) {
                            setExerciseCategories(config.categories);
                        }

                        // Load prTracking flags
                        if (config.prTracking !== undefined) {
                            setPrTracking(config.prTracking);
                        }
                        if (config.advancedPrTracking !== undefined) {
                            setAdvancedPrTracking(config.advancedPrTracking);
                        }
                        if (config.minimalistPrTracking !== undefined) {
                            setMinimalistPrTracking(config.minimalistPrTracking);
                        }
                        if (config.repsDropdown !== undefined) {
                            setRepsDropdown(config.repsDropdown);
                        }
                    }
                    // Fallback to old format for backward compatibility
                    else if (config.day1 || config.day2) {
                        const days = {};
                        if (config.day1) {
                            days[1] = config.day1.sort((a, b) => a.order - b.order);
                        }
                        if (config.day2) {
                            days[2] = config.day2.sort((a, b) => a.order - b.order);
                        }
                        setExercisesByDay(days);
                    }
                }

                // Check last backup reminder (monthly only, not on first time)
                const lastReminder = storage.getItem('lastBackupReminder');
                const now = new Date().getTime();
                const oneMonth = 30 * 24 * 60 * 60 * 1000;

                if (lastReminder && (now - parseInt(lastReminder)) > oneMonth) {
                    setShowBackupReminder(true);
                }

                // Cloud sync available, signed out, and setup already complete
                // (reaching here means the wizard was passed — i.e. a coached
                // or established user, not a passing visitor): offer sign-in
                // once, dismissible, never blocking the workout flow.
                if (window.FIREBASE_READY && repo.mode === 'local' &&
                    !storage.getItem('syncPromptDismissed')) {
                    setShowSyncPrompt(true);
                }

                if (savedConfig && savedConfig.version === 2 && savedConfig.days) {
                    restoreOpenCard(savedConfig.days, savedHistory || []);
                }

                setHydrated(true);
                });
                });
            }, []);

            // Update viewing week and migrate workout history when it loads
            useEffect(() => {
                if (workoutHistory.length > 0 && !hasMigratedWeeks.current) {
                    // Clear the cached first workout Monday to recalculate based on actual data
                    storage.removeItem('firstWorkoutMonday');

                    // Recalculate and migrate week numbers for all workouts
                    const migratedHistory = workoutHistory.map(workout => ({
                        ...workout,
                        week: getWeekNumber(workout.date, workoutHistory)
                    }));

                    // Only update if week numbers actually changed
                    const hasChanges = migratedHistory.some((workout, idx) =>
                        workout.week !== workoutHistory[idx].week
                    );

                    if (hasChanges) {
                        setWorkoutHistory(migratedHistory);
                        window.repo.saveHistory(migratedHistory);
                    }

                    // Mark migration as complete
                    hasMigratedWeeks.current = true;
                }
            }, [workoutHistory.length, currentWeek]); // Run when history loads or length changes

            // Pick the day to open on when the schedule loads.
            //
            // For an EXPLICIT weekday schedule, prefer whatever today maps to,
            // so a program like Upper on Tue/Thu/Sat actually opens on Upper
            // on a Tuesday. The old behavior always took workoutDays[0], which
            // meant a two-day split opened on whichever day happened to be
            // listed first regardless of the date.
            //
            // Non-explicit schedules keep the first-entry behavior unchanged,
            // as do explicit ones on a non-training day.
            //
            // Runs again when the calendar date changes under an open tab
            // (`today`, below), so a tab left open overnight re-chooses its Day
            // when it returns to the foreground instead of staying on
            // yesterday's.
            useEffect(() => {
                if (schedule && schedule.workoutDays && schedule.workoutDays.length > 0) {
                    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday',
                                      'Thursday', 'Friday', 'Saturday'];
                    const todayName = dayNames[new Date().getDay()];
                    const todayEntry = schedule.scheduleIsExplicit
                        ? schedule.workoutDays.find(wd => wd.dayOfWeek === todayName)
                        : null;
                    if (restoredDay.current !== null) {
                        setCurrentDay(restoredDay.current);
                        restoredDay.current = null;
                        return;
                    }
                    // Jessi's Day: his open session, then a pick made today,
                    // then the JESSI_SPLIT_SCHEDULE constant, never his saved
                    // weekday map, which only has to fit two days.
                    const chosen = jessiAlt ? jessiPickDay(workoutHistory)
                        : todayEntry
                        ? todayEntry.workoutDayNumber
                        : schedule.workoutDays[0].workoutDayNumber;
                    setCurrentDay(chosen);
                    // A new date moved the Day: forget the open card, so a
                    // reload cannot restore the other Day's card.
                    if (lastChosenOn.current !== today) {
                        if (chosen !== currentDay) closeWeightBreakdown();
                        lastChosenOn.current = today;
                    }
                }
            }, [schedule, today]);

            // Jessi's first Day. The effect above can run before his config,
            // history and mark have all landed (the load sets state outside
            // React's batching), so it may have picked from the weekday map;
            // once hydrated, choose again from his own sessions. An open card
            // restored from a reload keeps the Day it was opened on.
            useEffect(() => {
                if (!hydrated || !jessiAlt || expandedWeightBreakdown) return;
                setCurrentDay(jessiPickDay(workoutHistory));
            }, [hydrated, jessiAlt]);

            // Whether a row in today's workout was actually logged. A day's
            // record can hold rows with nothing in them, so presence in the
            // record means nothing on its own — only data does. Shared by the
            // loggedExercises derivation below and restoreOpenCard, so the two
            // cannot disagree about which cards are done.
            const hasLoggedData = (exercise) => {
                if (exercise.type === 'assault-bike') return !!(exercise.rounds && exercise.rounds.trim() !== '');
                if (exercise.type === 'stairmaster') return !!(exercise.time && exercise.time.trim() !== '');
                if (exercise.isCardio || exercise.type === 'cardio') {
                    return !!((exercise.intensity && exercise.intensity.trim() !== '') ||
                              (exercise.minutes && exercise.minutes > 0) ||
                              (exercise.seconds && exercise.seconds > 0));
                }
                if (exercise.type === 'bodyweight') return !!(exercise.reps && exercise.reps.toString().trim() !== '');
                return !!((exercise.weight && exercise.weight.toString().trim() !== '') ||
                          (exercise.reps && exercise.reps.toString().trim() !== ''));
            };

            // The Day another device settled on today. History carries each
            // session's Day, so if today already has logged rows on a Day and
            // none on this device's Day, follow it: two devices must not log
            // today's work onto two Days. Keyed on which Days today has, not on
            // the history itself, so a Day picked by hand is not undone by an
            // unrelated history edit.
            // For Jessi only an unsubmitted session counts: a submitted one
            // has released the Day, and following it would undo the move
            // Submit Day just made.
            const loggedTodayKey = workoutHistory
                .filter(w => new Date(w.date).toDateString() === today
                    && !(jessiAlt && w.submitted)
                    && (w.exercises || []).some(hasLoggedData))
                .map(w => String(w.day)).sort().join(',');
            useEffect(() => {
                if (!schedule || !loggedTodayKey) return;
                const days = loggedTodayKey.split(',');
                if (days.includes(String(currentDay))) return;
                const target = Number(days[0]);
                setCurrentDay(target);
                // Forget an open card from another Day, but keep one that
                // belongs to the Day being followed (a reload restoring it).
                const open = expandedWeightBreakdown;
                if (open && !(exercisesByDay[target] || []).some(ex => ex.id === open)) {
                    closeWeightBreakdown();
                }
            }, [loggedTodayKey, schedule, today]);

            // Restore logged state and workout data from today's workout
            useEffect(() => {
                const today = new Date();
                today.setHours(0, 0, 0, 0);

                const todayWorkout = workoutHistory.find(w => {
                    const workoutDate = new Date(w.date);
                    workoutDate.setHours(0, 0, 0, 0);
                    const isSameDay = workoutDate.getTime() === today.getTime();
                    const isSameWorkoutDay = w.day === currentDay;
                    return isSameDay && isSameWorkoutDay;
                });

                if (todayWorkout && !todayWorkout.submitted) {
                    // Only restore state if workout hasn't been submitted yet
                    const newLoggedExercises = {};
                    const newWorkoutData = {};

                    todayWorkout.exercises.forEach(exercise => {
                        const hasData = hasLoggedData(exercise);

                        if (hasData) {
                            newLoggedExercises[exercise.id] = true;

                            if (exercise.type === 'assault-bike') {
                                newWorkoutData[exercise.id] = { rounds: exercise.rounds };
                            } else if (exercise.type === 'stairmaster') {
                                newWorkoutData[exercise.id] = { time: exercise.time, level: exercise.level || 'Level 7' };
                            } else if (exercise.isCardio || exercise.type === 'cardio') {
                                newWorkoutData[exercise.id] = {
                                    intensity: exercise.intensity,
                                    minutes: exercise.minutes,
                                    seconds: exercise.seconds
                                };
                            } else if (exercise.type === 'bodyweight') {
                                newWorkoutData[exercise.id] = { reps: exercise.reps };
                            } else {
                                newWorkoutData[exercise.id] = {
                                    weight: exercise.weight,
                                    reps: exercise.reps
                                };
                            }
                        }
                    });

                    setLoggedExercises(newLoggedExercises);
                    setWorkoutData(newWorkoutData);
                } else {
                    // Clear logged state if switching to a day with no workout or if workout is submitted
                    setLoggedExercises({});
                    setWorkoutData({});
                }
            }, [workoutHistory, currentDay]);

            // The deck's roster: the day's exercises minus any switched off in
            // Settings (`enabled` absent means on). Everything that counts or
            // creates cards reads this: the deck, "X of N", new sessions and
            // Day Breakdown. Settings reads exercisesByDay, so a disabled
            // exercise keeps its row there.
            const getCurrentExercises = () => {
                return (exercisesByDay[currentDay] || []).filter(ex => ex.enabled !== false);
            };

            const getTodayWorkout = () => {
                const today = new Date();
                today.setHours(0, 0, 0, 0);
                return workoutHistory.find(w => {
                    const workoutDate = new Date(w.date);
                    workoutDate.setHours(0, 0, 0, 0);
                    const isSameDay = workoutDate.getTime() === today.getTime();
                    const isSameWorkoutDay = w.day === currentDay;
                    return isSameDay && isSameWorkoutDay;
                });
            };

            const isWorkoutSubmitted = () => {
                const todayWorkout = getTodayWorkout();
                return todayWorkout && todayWorkout.submitted;
            };

            // Build a full exercise-config payload, carrying forward any tracking flags
            // stored alongside the config so they survive writes from rename/reorder/etc.
            const buildExerciseConfig = (days) => {
                const existingRaw = storage.getItem('gymExerciseConfig');
                const existing = lastConfig.current || (existingRaw ? (() => { try { return JSON.parse(existingRaw); } catch (e) { return {}; } })() : {});
                const built = {
                    ...existing,
                    version: 2,
                    days,
                    categories: exerciseCategories,
                    prTracking,
                    advancedPrTracking,
                    minimalistPrTracking,
                    repsDropdown
                };
                lastConfig.current = built;
                return built;
            };

            const saveExerciseConfig = () => {
                window.repo.saveExerciseConfig(buildExerciseConfig(exercisesByDay));
            };

            const updateExerciseName = (day, exerciseId, newName, additionalProps = {}) => {
                setExercisesByDay(prev => {
                    const updated = {
                        ...prev,
                        [day]: prev[day].map(ex =>
                            ex.id === exerciseId ? { ...ex, name: newName, ...additionalProps } : ex
                        )
                    };
                    window.repo.saveExerciseConfig(buildExerciseConfig(updated));
                    return updated;
                });
            };

            const moveExercise = (day, exerciseId, direction) => {
                const exercises = exercisesByDay[day] || [];
                const currentIndex = exercises.findIndex(ex => ex.id === exerciseId);

                if (direction === 'up' && currentIndex === 0) return;
                if (direction === 'down' && currentIndex === exercises.length - 1) return;

                const newIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
                const reordered = [...exercises];
                [reordered[currentIndex], reordered[newIndex]] = [reordered[newIndex], reordered[currentIndex]];

                // Update order values
                const updated = reordered.map((ex, idx) => ({ ...ex, order: idx }));

                setExercisesByDay(prev => {
                    const updatedDays = {
                        ...prev,
                        [day]: updated
                    };
                    window.repo.saveExerciseConfig(buildExerciseConfig(updatedDays));
                    return updatedDays;
                });
            };

            const getPreviousWorkout = (exerciseId) => {
                if (workoutHistory.length === 0) return null;

                const today = new Date();
                today.setHours(0, 0, 0, 0);

                // Collect all sessions that included this exercise (regardless of NA status)
                // Newest first by date rather than by storage order, which an
                // import or a cloud load can leave otherwise.
                const lastThreeSessions = [];
                const newestFirst = [...workoutHistory].sort((a, b) => new Date(b.date) - new Date(a.date));
                for (let workout of newestFirst) {
                    // Skip today's record while it is still open: it holds the
                    // set just logged, and "Last:" on a logged card should name
                    // the session before it, not repeat it back. A submitted
                    // day is a finished session and counts. Mirrors the
                    // personal app's getPreviousWorkout.
                    const workoutDate = new Date(workout.date);
                    workoutDate.setHours(0, 0, 0, 0);
                    if (workoutDate.getTime() === today.getTime() && !workout.submitted) continue;

                    const exercise = workout.exercises.find(e => e.id === exerciseId);
                    if (exercise) {
                        lastThreeSessions.push(exercise);
                    }
                }

                // From those, find the most recent one with actual data (non-NA)
                for (let exercise of lastThreeSessions) {
                    let hasData = false;
                    if (exercise.type === 'assault-bike') {
                        hasData = exercise.rounds && exercise.rounds.trim() !== '';
                    } else if (exercise.type === 'stairmaster') {
                        hasData = exercise.time && exercise.time.trim() !== '';
                    } else if (exercise.isCardio || exercise.type === 'cardio') {
                        // For cardio, check that total time is > 0 (not just "0:00")
                        const totalSeconds = ((exercise.minutes || 0) * 60) + (exercise.seconds || 0);
                        hasData = totalSeconds > 0;
                    } else if (exercise.type === 'bodyweight') {
                        hasData = exercise.reps && exercise.reps.toString().trim() !== '';
                    } else {
                        hasData = (exercise.weight && exercise.weight.toString().trim() !== '') ||
                                  (exercise.reps && exercise.reps.toString().trim() !== '');
                    }

                    if (hasData) {
                        return exercise;
                    }
                }

                return null;
            };

            const handleInputChange = (exerciseId, field, value) => {
                setWorkoutData(prev => ({
                    ...prev,
                    [exerciseId]: {
                        ...prev[exerciseId],
                        [field]: value
                    }
                }));

                // Clear validation error for this field when user types
                const errorKey = `${exerciseId}-${field}`;
                if (fieldErrors[errorKey]) {
                    setFieldErrors(prev => {
                        const newErrors = { ...prev };
                        delete newErrors[errorKey];
                        return newErrors;
                    });
                }
            };

            const logExercise = (exerciseId) => {
                const exercise = getCurrentExercises().find(e => e.id === exerciseId);
                if (!exercise) return { logged: false, isPR: false };
                let data = workoutData[exerciseId] || {};

                // Capture the reps dropdown's pre-selected value when the user
                // never touched it. The <select> always displays something, but
                // workoutData only gets a value on change — without this, a
                // one-tap LOG fails reps validation against a visibly filled
                // field. Runs before the weight capture below, which is gated on
                // data.reps. No-op for the free-type input (no such <select>).
                if (!data.reps) {
                    const card = document.querySelector(`[data-exercise-id="${exerciseId}"]`);
                    const repsSelect = card && card.querySelector('[data-field="reps"]');
                    if (repsSelect && repsSelect.value) {
                        data = { ...data, reps: repsSelect.value };
                    }
                }

                // Capture auto-filled weight if user didn't manually enter it
                if ((exercise.type === 'standard' || (!exercise.type && !exercise.isCardio && exercise.typeId !== 'cardio')) && !data.weight && data.reps) {
                    // Find the weight input field for this exercise and read its displayed value
                    const exerciseCard = document.querySelector(`[data-exercise-id="${exerciseId}"]`);
                    if (exerciseCard) {
                        // Find the weight input (it's the first number input with inputmode="decimal")
                        const weightInput = exerciseCard.querySelector('input[type="number"][inputmode="decimal"]');
                        if (weightInput && weightInput.value) {
                            data = { ...data, weight: weightInput.value };
                        }
                    }
                }

                // Validate data based on exercise type and set field errors
                const errors = {};
                // Any typed reps box (increment 0 or a blank range) takes a
                // whole number of 1 or more; only the dropdown is exempt. Advanced mode
                // keeps its own rules and is left alone.
                const repsCard = document.querySelector(`[data-exercise-id="${exerciseId}"]`);
                const repsEl = repsCard && repsCard.querySelector('[data-field="reps"]');

                // For standard exercises, validate weight and reps
                if (exercise.type === 'standard' || (!exercise.type && !exercise.isCardio && exercise.typeId !== 'cardio')) {
                    if (!data.weight || data.weight.toString().trim() === '') {
                        errors[`${exerciseId}-weight`] = true;
                    }
                    if (!data.reps || data.reps.toString().trim() === '') {
                        errors[`${exerciseId}-reps`] = true;
                    } else if ((usesTypedReps(exercise) || (!advancedPrTracking && !(repsEl && repsEl.tagName === 'SELECT'))) && !/^[1-9]\d*$/.test(data.reps.toString().trim())) {
                        errors[`${exerciseId}-reps`] = true;
                    }

                    // If there are validation errors, set them and return
                    if (Object.keys(errors).length > 0) {
                        setFieldErrors(errors);
                        return { logged: false, isPR: false };
                    }
                }

                if (exercise.type === 'assault-bike' && !data.rounds) return { logged: false, isPR: false };
                if (exercise.type === 'stairmaster' && !data.time) return { logged: false, isPR: false };
                if (exercise.type === 'bodyweight' && !data.reps) return { logged: false, isPR: false };
                if (exercise.isCardio || exercise.typeId === 'cardio') {
                    // Check if minutes is filled (required)
                    if (!data.minutes || data.minutes === 0) {
                        errors[`${exerciseId}-minutes`] = true;
                        setFieldErrors(errors);
                        return { logged: false, isPR: false };
                    }

                    // For intensity, check if there's a default available (from previous workout or exercise config)
                    const previous = getPreviousWorkout(exerciseId);
                    const hasIntensity = (data.intensity && data.intensity.trim()) ||
                                        (previous && previous.intensity && previous.intensity.trim()) ||
                                        (exercise.intensity && exercise.intensity.trim());
                    if (!hasIntensity) return { logged: false, isPR: false };
                }

                let finalData = { ...data };

                const timestamp = new Date().toISOString();
                finalData.timestamp = timestamp;

                // The two ends of this movement's clock. `startedAt` comes from
                // the Weight Breakdown tap and is absent when the panel was
                // never opened — getSessionTiming decides what stands in.
                //
                // `timestamp` itself has always been computed here. It was
                // assigned to finalData above and then dropped on the floor,
                // because none of the exerciseToSave branches below copied it
                // out, so every session's per-exercise timing was calculated
                // and discarded.
                const stamps = { loggedAt: timestamp };
                if (exerciseStartTimes[exerciseId]) {
                    stamps.startedAt = exerciseStartTimes[exerciseId];
                }

                // Update workoutData with final data
                setWorkoutData(prev => ({
                    ...prev,
                    [exerciseId]: finalData
                }));

                // Find if there's already a workout for today
                const today = new Date();
                today.setHours(0, 0, 0, 0);
                const todayWeek = getWeekNumber(today, workoutHistory);

                let existingWorkoutIndex = workoutHistory.findIndex(w => {
                    const workoutDate = new Date(w.date);
                    workoutDate.setHours(0, 0, 0, 0);
                    const isSameDay = workoutDate.getTime() === today.getTime();
                    const isSameWorkoutDay = w.day === currentDay;
                    const isNotSubmitted = !w.submitted;
                    return isSameDay && isSameWorkoutDay && isNotSubmitted;
                });

                // Create exercise object to save
                let exerciseToSave;
                if (exercise.type === 'assault-bike') {
                    exerciseToSave = {
                        id: exercise.id,
                        name: exercise.name,
                        category: exercise.category,
                        type: exercise.type,
                        intensity: '30/30',
                        rounds: finalData.rounds || ''
                    };
                } else if (exercise.type === 'stairmaster') {
                    exerciseToSave = {
                        id: exercise.id,
                        name: exercise.name,
                        category: exercise.category,
                        type: exercise.type,
                        level: finalData.level || 'Level 7',
                        time: finalData.time || ''
                    };
                } else if (exercise.isCardio || exercise.typeId === 'cardio') {
                    exerciseToSave = {
                        id: exercise.id,
                        name: exercise.name,
                        category: exercise.category,
                        type: 'cardio',
                        isCardio: true,
                        intensity: finalData.intensity !== undefined ? finalData.intensity : (exercise.intensity || ''),
                        minutes: finalData.minutes !== undefined ? finalData.minutes : (exercise.minutes || 0),
                        seconds: finalData.seconds !== undefined ? finalData.seconds : (exercise.seconds || 0)
                    };
                } else if (exercise.type === 'bodyweight') {
                    exerciseToSave = {
                        id: exercise.id,
                        name: exercise.name,
                        category: exercise.category,
                        type: exercise.type,
                        weight: 'Body Weight',
                        reps: finalData.reps || '',
                        minReps: exercise.minReps,
                        maxReps: exercise.maxReps
                    };
                } else {
                    // The dropdown bottom the set was done under, so isFailedSet
                    // judges it by that even after the rep range changes.
                    const repsRange = getRepsDropdownRange(exercise, repsDropdown);
                    exerciseToSave = {
                        id: exercise.id,
                        name: exercise.name,
                        category: exercise.category,
                        type: exercise.type,
                        weight: finalData.weight || '',
                        reps: finalData.reps || '',
                        minReps: exercise.minReps,
                        maxReps: exercise.maxReps,
                        ...(usesTypedReps(exercise) ? { repsFloor: null }
                            : repsRange ? { repsFloor: repsRange.min } : {})
                    };
                }

                // Stamped once, after the branch, rather than spread into each
                // of the five above. Three of those branches (assault-bike,
                // stairmaster, bodyweight) have no producer in this app and are
                // easy to forget; doing it here means a branch cannot be added
                // later that silently drops its timing.
                //
                // Only LOGGED movements get stamps. The un-logged stubs built
                // further down must stay bare — their absence of a loggedAt is
                // exactly what getSessionTiming reads to leave them out.
                exerciseToSave = { ...exerciseToSave, ...stamps };

                let updatedHistory;
                let savedWorkout;
                if (existingWorkoutIndex !== -1) {
                    // Update existing workout
                    updatedHistory = [...workoutHistory];
                    const workout = updatedHistory[existingWorkoutIndex];
                    const exerciseIndex = workout.exercises.findIndex(e => e.id === exerciseId);

                    if (exerciseIndex !== -1) {
                        workout.exercises[exerciseIndex] = exerciseToSave;
                    } else {
                        workout.exercises.push(exerciseToSave);
                    }

                    workout.date = timestamp; // Update to latest timestamp
                    savedWorkout = workout;
                } else {
                    // Create new workout with all exercises initialized to NA
                    const allExercises = getCurrentExercises().map(ex => {
                        if (ex.id === exerciseId) {
                            return exerciseToSave;
                        } else {
                            // Initialize as NA
                            if (ex.type === 'assault-bike') {
                                return {
                                    id: ex.id,
                                    name: ex.name,
                                    category: ex.category,
                                    type: ex.type,
                                    intensity: '30/30',
                                    rounds: ''
                                };
                            } else if (ex.type === 'stairmaster') {
                                return {
                                    id: ex.id,
                                    name: ex.name,
                                    category: ex.category,
                                    type: ex.type,
                                    level: 'Level 7',
                                    time: ''
                                };
                            } else if (ex.isCardio || ex.typeId === 'cardio') {
                                return {
                                    id: ex.id,
                                    name: ex.name,
                                    category: ex.category,
                                    type: 'cardio',
                                    isCardio: true,
                                    intensity: '',
                                    minutes: 0,
                                    seconds: 0
                                };
                            } else if (ex.type === 'bodyweight') {
                                return {
                                    id: ex.id,
                                    name: ex.name,
                                    category: ex.category,
                                    type: ex.type,
                                    weight: 'Body Weight',
                                    reps: ''
                                };
                            } else {
                                return {
                                    id: ex.id,
                                    name: ex.name,
                                    category: ex.category,
                                    type: ex.type,
                                    weight: '',
                                    reps: ''
                                };
                            }
                        }
                    });

                    const newWorkout = {
                        date: timestamp,
                        day: currentDay,
                        week: todayWeek,
                        exercises: allExercises,
                        submitted: false
                    };

                    updatedHistory = [newWorkout, ...workoutHistory];
                    savedWorkout = newWorkout;
                }

                const isPR = isExercisePRInWorkout(exerciseToSave, savedWorkout, updatedHistory);

                setWorkoutHistory(updatedHistory);
                window.repo.saveHistory(updatedHistory);

                setLoggedExercises(prev => ({
                    ...prev,
                    [exerciseId]: true
                }));

                // The open panel belongs to the movement just logged, so
                // logging is what closes it — the button is one-way now.
                setExpandedWeightBreakdown(prev => (prev === exerciseId ? null : prev));

                // The anchor has done its job: it is written into the workout
                // record above. Dropping it means a SECOND log of the same
                // movement — possible once a day has been submitted, which
                // re-enables the buttons — measures itself afresh instead of
                // reaching back to a panel tap from the previous session.
                setExerciseStartTimes(prev => {
                    if (!prev[exerciseId]) return prev;
                    const updated = { ...prev };
                    delete updated[exerciseId];
                    return saveStartTimes(updated);
                });

                setSuccessMessage('Exercise logged!');
                setSuccessIsPR(isPR);
                setShowSuccess(true);
                setTimeout(() => setShowSuccess(false), 2000);

                return { logged: true, isPR };
            };

            const completeDay = () => {
                // Find today's workout
                const todayWorkout = getTodayWorkout();

                if (!todayWorkout) {
                    alert('Please log at least one exercise first!');
                    return;
                }

                // Detect plateau busters for advancedPrTracking
                let plateauBusters = [];
                if (advancedPrTracking) {
                    // Submission is not a condition on either history walk
                    // below: a day that was logged and never submitted is still
                    // a session that happened, and plateau busting reads the
                    // same history the PR badges do (see
                    // getPreviousExerciseForPR in plateauLogic). The day being
                    // submitted right now is excluded by date - it is the thing
                    // being judged, not a precedent for itself.
                    const findPreviousValidExercise = (exerciseId) => {
                        const previousWorkouts = workoutHistory
                            .filter(w => w.date !== todayWorkout.date)
                            .sort((a, b) => new Date(b.date) - new Date(a.date))
                            .slice(0, 5);
                        for (const workout of previousWorkouts) {
                            const ex = workout.exercises.find(e => e.id === exerciseId);
                            if (ex && ex.reps && ex.reps !== 'NA' &&
                                (ex.type === 'bodyweight' || (ex.weight && ex.weight !== 'NA'))) {
                                return ex;
                            }
                        }
                        return null;
                    };

                    todayWorkout.exercises.forEach(exercise => {
                        if ((exercise.type === 'standard' || exercise.type === 'bodyweight' ||
                            (!exercise.type && !exercise.isCardio)) &&
                            exercise.reps && exercise.reps !== 'NA') {
                            const reps = parseInt(exercise.reps);
                            if (isNaN(reps)) return;

                            const exMinReps = exercise.minReps || 6;
                            const exMaxReps = exercise.maxReps || 8;

                            // Rule 1: below minReps — always plateau buster
                            if (reps < exMinReps) {
                                plateauBusters.push(exercise.id);
                                return;
                            }

                            // Rule 2: in the rep range (minReps to maxReps-1) — plateau buster only if stagnating
                            if (reps >= exMinReps && reps < exMaxReps) {
                                // Don't chain plateau busters — skip if previous session already had one
                                const prevWorkoutWithPlateau = workoutHistory
                                    .filter(w => {
                                        if (w.date === todayWorkout.date) return false;
                                        const ex = w.exercises.find(e => e.id === exercise.id);
                                        return ex && ex.reps && ex.reps !== 'NA';
                                    })
                                    .sort((a, b) => new Date(b.date) - new Date(a.date))[0];

                                if (prevWorkoutWithPlateau?.plateauBusters?.includes(exercise.id)) return;

                                const previousExercise = findPreviousValidExercise(exercise.id);
                                if (previousExercise) {
                                    const previousReps = parseInt(previousExercise.reps) || 0;
                                    if (exercise.type === 'bodyweight') {
                                        if (reps <= previousReps) plateauBusters.push(exercise.id);
                                    } else {
                                        const currentWeight = parseFloat(exercise.weight) || 0;
                                        const previousWeight = parseFloat(previousExercise.weight) || 0;
                                        if (currentWeight <= previousWeight && reps <= previousReps) {
                                            plateauBusters.push(exercise.id);
                                        }
                                    }
                                }
                            }
                            // Rule 3: reps >= maxReps — PR, no plateau buster
                        }
                    });
                }

                // Mark workout as submitted (immutable) and save plateau busters
                const updatedHistory = workoutHistory.map(w => {
                    if (w === todayWorkout) {
                        return { ...w, submitted: true, plateauBusters };
                    }
                    return w;
                });

                setWorkoutHistory(updatedHistory);
                window.repo.saveHistory(updatedHistory);

                // Reset all log states so exercises act like a fresh day
                setLoggedExercises({});
                setWorkoutData({});
                // Anchors too, for the same reason: the next session must not
                // inherit a panel tap from this one.
                clearStartTimes();

                if (jessiAlt) {
                    // The session is closed, so the lock lifts and he lands
                    // on his weekday map's Day for today. The Breakdown still
                    // reads the Day just submitted, and a pick made for it is
                    // dropped so a reload agrees with the deck.
                    setBreakdownDay(todayWorkout.day);
                    todayOnlyStorage.remove('dayPick');
                    setCurrentDay(getJessiDefaultDay(updatedHistory, exercisesByDay));
                    setDeckIndex(0);
                    closeWeightBreakdown();
                }

                setShowDayBreakdown(true);
            };

            const updateWorkout = (workoutDate, updatedExercises) => {
                const updatedHistory = workoutHistory.map(w => {
                    if (w.date === workoutDate) {
                        return { ...w, exercises: updatedExercises };
                    }
                    return w;
                });

                setWorkoutHistory(updatedHistory);
                window.repo.saveHistory(updatedHistory);
                setSuccessMessage('Workout updated!');
                setSuccessIsPR(false);
                setShowSuccess(true);
                setTimeout(() => setShowSuccess(false), 2000);
            };

            const exportData = () => {
                const exportObj = {
                    workoutHistory,
                    exerciseConfig: buildExerciseConfig(exercisesByDay),
                    schedule: schedule,
                    exportDate: new Date().toISOString()
                };
                const dataStr = JSON.stringify(exportObj, null, 2);
                const dataBlob = new Blob([dataStr], { type: 'application/json' });
                const url = URL.createObjectURL(dataBlob);
                const link = document.createElement('a');
                link.href = url;
                link.download = `gym-tracker-backup-${new Date().toISOString().split('T')[0]}.json`;
                link.click();
                URL.revokeObjectURL(url);
            };

            const importData = (event) => {
                const file = event.target.files[0];
                if (!file) return;

                const reader = new FileReader();
                reader.onload = (e) => {
                    try {
                        const imported = JSON.parse(e.target.result);
                        // A Day picked by hand is this device's, for today only;
                        // the data arriving may belong to another Day entirely.
                        todayOnlyStorage.remove('dayPick');
                        // What the screen will hold once the import lands, so
                        // Jessi's live Day can be chosen from it below.
                        let nextHistory = workoutHistory;
                        let nextDays = exercisesByDay;
                        let nextIsJessi = isJessi;

                        // Handle old format (just workout history array) or new format (object with configs).
                        // A backup from a device the retired migrateWorkoutHistory
                        // reshaped carries its rows as they were; repair them here.
                        if (Array.isArray(imported)) {
                            // Old format
                            const importedHistory = repairReshapedHistory(imported);
                            nextHistory = importedHistory;
                            setWorkoutHistory(importedHistory);
                            window.repo.saveHistory(importedHistory);
                        } else {
                            // New format
                            if (imported.workoutHistory) {
                                const importedHistory = repairReshapedHistory(imported.workoutHistory);
                                nextHistory = importedHistory;
                                setWorkoutHistory(importedHistory);
                                window.repo.saveHistory(importedHistory);
                            }
                            if (imported.schedule) {
                                setSchedule(imported.schedule);
                                window.repo.saveScheduleConfig(imported.schedule);
                            }
                            if (imported.exerciseConfig) {
                                nextIsJessi = isJessiConfig(imported.exerciseConfig);
                                setIsJessi(nextIsJessi);
                                // Check for version 2 format
                                if (imported.exerciseConfig.version === 2 && imported.exerciseConfig.days) {
                                    const sortedDays = {};
                                    Object.keys(imported.exerciseConfig.days).forEach(dayNum => {
                                        sortedDays[dayNum] = imported.exerciseConfig.days[dayNum].sort((a, b) => a.order - b.order);
                                    });
                                    nextDays = sortedDays;
                                    setExercisesByDay(sortedDays);
                                    if (imported.exerciseConfig.categories) {
                                        setExerciseCategories(imported.exerciseConfig.categories);
                                    }
                                }
                                // Fallback to old format
                                else if (imported.exerciseConfig.day1 || imported.exerciseConfig.day2) {
                                    const days = {};
                                    if (imported.exerciseConfig.day1) {
                                        days[1] = imported.exerciseConfig.day1.sort((a, b) => a.order - b.order);
                                    }
                                    if (imported.exerciseConfig.day2) {
                                        days[2] = imported.exerciseConfig.day2.sort((a, b) => a.order - b.order);
                                    }
                                    nextDays = days;
                                    setExercisesByDay(days);
                                }
                                // Restore tracking flags into state
                                if (imported.exerciseConfig.prTracking !== undefined) {
                                    setPrTracking(imported.exerciseConfig.prTracking);
                                }
                                if (imported.exerciseConfig.advancedPrTracking !== undefined) {
                                    setAdvancedPrTracking(imported.exerciseConfig.advancedPrTracking);
                                }
                                if (imported.exerciseConfig.minimalistPrTracking !== undefined) {
                                    setMinimalistPrTracking(imported.exerciseConfig.minimalistPrTracking);
                                }
                                if (imported.exerciseConfig.repsDropdown !== undefined) {
                                    setRepsDropdown(imported.exerciseConfig.repsDropdown);
                                }
                                window.repo.saveExerciseConfig(imported.exerciseConfig);
                            }
                        }

                        // The hand pick is gone, so choose Jessi's Day again the
                        // normal way: today's open session, else his weekday map.
                        if (nextIsJessi && (nextDays[1] || []).length > 0 && (nextDays[2] || []).length > 0) {
                            setCurrentDay(getJessiLockedDay(nextHistory, nextDays)
                                || getJessiDefaultDay(nextHistory, nextDays));
                            setDeckIndex(0);
                            closeWeightBreakdown();
                        }

                        setSuccessMessage('Data imported successfully!');
                        setSuccessIsPR(false);
                        setShowSuccess(true);
                        setTimeout(() => setShowSuccess(false), 3000);
                        setShowSettings(false);
                    } catch (error) {
                        alert('Invalid backup file');
                    }
                };
                reader.readAsText(file);
            };

            const resetData = () => {
                if (confirm('ARE YOU VERY SURE? This will delete ALL your workout data AND exercise customizations permanently. This cannot be undone!')) {
                    if (confirm('FINAL WARNING: All your progress and custom exercise names/order will be lost forever. Continue?')) {
                        window.repo.clearAll();
                        lastConfig.current = null;
                        storage.removeItem('lastBackupReminder');
                        setWorkoutHistory([]);
                        setWorkoutData({});
                        setLoggedExercises({});
                        setExercisesByDay({});
                        setIsJessi(false);
                        setSchedule(null);
                        setExerciseCategories([]);
                        setPrTracking(false);
                        setAdvancedPrTracking(false);
                        setMinimalistPrTracking(false);
                        setRepsDropdown(null);
                        setShowSettings(false);
                        setShowWizard(true); // Show wizard after reset
                    }
                }
            };

            const dismissBackupReminder = () => {
                storage.setItem('lastBackupReminder', new Date().getTime().toString());
                setShowBackupReminder(false);
            };

            // Before any card, badge or count below asks isImprovement for a
            // verdict: the bottom of this client's reps dropdown is a failed set.
            setPRRepFloor(repsDropdown);

            // Storage not read yet: render nothing rather than a flash of
            // default state (avoids acting on data that is about to change).
            if (!hydrated) {
                return <div className="app" />;
            }

            return (
                <div className="app">
                    {showWizard && (
                        <SetupWizard
                            onComplete={({ schedule: builtSchedule, exerciseConfig: config }) => {
                                // Use what the wizard just built, not a reread
                                // of storage: a full device refuses that write.
                                if (builtSchedule) {
                                    setSchedule(builtSchedule);
                                }

                                if (config) {
                                    lastConfig.current = config;
                                    setIsJessi(isJessiConfig(config));
                                    if (config.version === 2 && config.days) {
                                        const sortedDays = {};
                                        Object.keys(config.days).forEach(dayNum => {
                                            sortedDays[dayNum] = config.days[dayNum].sort((a, b) => a.order - b.order);
                                        });
                                        setExercisesByDay(sortedDays);

                                        if (config.categories) {
                                            setExerciseCategories(config.categories);
                                        }

                                        if (config.prTracking !== undefined) {
                                            setPrTracking(config.prTracking);
                                        }
                                        if (config.advancedPrTracking !== undefined) {
                                            setAdvancedPrTracking(config.advancedPrTracking);
                                        }
                                        if (config.minimalistPrTracking !== undefined) {
                                            setMinimalistPrTracking(config.minimalistPrTracking);
                                        }
                                        if (config.repsDropdown !== undefined) {
                                            setRepsDropdown(config.repsDropdown);
                                        }
                                    }
                                }

                                setShowWizard(false);
                            }}
                        />
                    )}

                    {showSyncPrompt && !showWizard && (
                        <div style={{
                            background: '#1a1a2a',
                            border: '1px solid var(--accent)',
                            borderRadius: '8px',
                            padding: '10px 12px',
                            margin: '10px',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '10px',
                            fontSize: '14px'
                        }}>
                            <span style={{ flex: 1 }}>Sign in to sync your workouts across devices</span>
                            <button
                                onClick={() => window.repoSignIn()}
                                style={{
                                    padding: '6px 10px', background: 'var(--accent)', border: 'none',
                                    borderRadius: '4px', color: '#b8b8d0', cursor: 'pointer'
                                }}
                            >
                                Sign in
                            </button>
                            <button
                                className="text-btn"
                                onClick={() => {
                                    storage.setItem('syncPromptDismissed', 'true');
                                    setShowSyncPrompt(false);
                                }}
                            >
                                Dismiss
                            </button>
                        </div>
                    )}
                    {showSuccess && <div className={`success-message ${showBackupReminder ? 'backup-reminder' : ''} ${successIsPR ? 'pr-toast' : ''}`}>{successMessage}</div>}

                    {showBackupReminder && (
                        <BackupReminderModal
                            onExport={() => { exportData(); dismissBackupReminder(); }}
                            onDismiss={dismissBackupReminder}
                        />
                    )}

                    {showSettings && (
                        <SettingsModal
                            onClose={() => setShowSettings(false)}
                            onExport={exportData}
                            onImport={importData}
                            onReset={resetData}
                            exercisesByDay={exercisesByDay}
                            updateExerciseName={updateExerciseName}
                            moveExercise={moveExercise}
                            schedule={schedule}
                            showCableStack={showCableStack()}
                            isJessi={jessiAlt}
                            currentDay={currentDay}
                            lockedDay={jessiLockedDay}
                            onChooseDay={chooseJessiDay}
                            getDayName={getDayName}
                        />
                    )}

                    {quickEdit && (() => {
                        // The card's exercise, looked up on the Day the deck is
                        // showing: the form edits per day.
                        const exercise = (exercisesByDay[quickEdit.day] || []).find(e => e.id === quickEdit.id);
                        return exercise ? (
                            <QuickEdit
                                key={quickEdit.id}
                                exercise={exercise}
                                day={quickEdit.day}
                                startedAt={exerciseStartTimes[quickEdit.id] || null}
                                showCableStack={showCableStack()}
                                updateExerciseName={updateExerciseName}
                                onClose={() => setQuickEdit(null)}
                            />
                        ) : null;
                    })()}

                    {showDayBreakdown && (
                        <DayBreakdownModal
                            onClose={() => { setShowDayBreakdown(false); setBreakdownDay(null); }}
                            workoutHistory={workoutHistory}
                            currentDay={breakdownDay !== null ? breakdownDay : currentDay}
                            getCurrentExercises={breakdownDay !== null
                                ? () => (exercisesByDay[breakdownDay] || []).filter(ex => ex.enabled !== false)
                                : getCurrentExercises}
                            getPreviousWorkout={getPreviousWorkout}
                            foregroundAt={lastForegroundAt}
                        />
                    )}

                    {showEditWorkout && editingWorkout && (
                        <EditWorkoutModal
                            workout={editingWorkout}
                            onClose={() => {
                                setShowEditWorkout(false);
                                setEditingWorkout(null);
                            }}
                            onSave={updateWorkout}
                            exercisesByDay={exercisesByDay}
                            repsDropdown={repsDropdown}
                        />
                    )}

                    {!showWizard && (<>
                    <div className="header">
                        <div className="header-top">
                            <div className="wordmark">
                                <h1>Gym Tracker</h1>
                                <div className="week-indicator">Week {currentWeek}</div>
                            </div>
                            <SettingsButton onClick={() => setShowSettings(true)} />
                        </div>
                    </div>

                    <div className="content">
                        {currentView === 'workout' && <SwipeDeck
                            currentDay={currentDay}
                            setCurrentDay={setCurrentDay}
                            totalWorkoutDays={totalWorkoutDays}
                            hideDayPills={jessiAlt}
                            getDayName={getDayName}
                            workoutData={workoutData}
                            loggedExercises={loggedExercises}
                            handleInputChange={handleInputChange}
                            getPreviousWorkout={getPreviousWorkout}
                            logExercise={logExercise}
                            completeDay={completeDay}
                            getCurrentExercises={getCurrentExercises}
                            fieldErrors={fieldErrors}
                            prTracking={prTracking}
                            advancedPrTracking={advancedPrTracking}
                            minimalistPrTracking={minimalistPrTracking}
                            isJessi={isJessi}
                            repsDropdown={repsDropdown}
                            expandedWeightBreakdown={expandedWeightBreakdown}
                            openWeightBreakdown={openWeightBreakdown}
                            closeWeightBreakdown={closeWeightBreakdown}
                            workoutHistory={workoutHistory}
                            deckIndex={deckIndex}
                            setDeckIndex={setDeckIndex}
                            foregroundAt={lastForegroundAt}
                            onEditExercise={(id) => setQuickEdit({ id, day: currentDay })}
                        />}
                        {currentView === 'weekly' && <HistoryDeck
                            workoutHistory={workoutHistory}
                            viewingDate={viewingDate}
                            setViewingDate={setViewingDate}
                            exercisesByDay={exercisesByDay}
                            onEditWorkout={(workout) => {
                                setEditingWorkout(workout);
                                setShowEditWorkout(true);
                            }}
                            foregroundAt={lastForegroundAt}
                        />}
                    </div>

                    {/* The nav lives at the bottom now: the workout screen is a
                        full-height card and the thumb is already down here. */}
                    <nav className="bottom-nav">
                        <button
                            className={`bottom-nav-btn ${currentView === 'workout' ? 'active' : ''}`}
                            onClick={() => setCurrentView('workout')}
                        >
                            <span className="bottom-nav-icon">◉</span>
                            Workout
                        </button>
                        <button
                            className={`bottom-nav-btn ${currentView === 'weekly' ? 'active' : ''}`}
                            onClick={() => {
                                setCurrentView('weekly');
                                setViewingDate(historyOpeningDateKey(workoutHistory, new Date()));
                                window.scrollTo(0, 0);
                            }}
                        >
                            <span className="bottom-nav-icon">≡</span>
                            History
                        </button>
                    </nav>
                    </>)}
                </div>
            );
        }

        ReactDOM.render(<App />, document.getElementById('root'));
