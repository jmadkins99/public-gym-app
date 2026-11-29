        // History: a swipe deck of History cards, one per calendar date, from
        // the date of the first session ever logged through today. A rest day
        // gets a "No workout" card, so a swipe always moves one real date.
        // The rail and the gesture are SwipeRail's, shared with the Workout
        // deck; only horizontal drags move it, and a vertical one scrolls a
        // long card.
        //
        // A client can train two Days on one date, so a card holds every
        // session of its date, each with its own header, rows, times and Edit
        // gear.

        // The "← Week" and "Week →" jump. Seven calendar days, not a Week: the
        // header's "Week N" is a training-week count and does not move.
        const HISTORY_JUMP_DAYS = 7;

        function startOfDate(d) {
            const x = new Date(d);
            x.setHours(0, 0, 0, 0);
            return x;
        }

        // Whole dates from a to b. Rounded because a daylight-saving change
        // makes one date 23 or 25 hours long.
        function datesBetween(a, b) {
            return Math.round((startOfDate(b) - startOfDate(a)) / 86400000);
        }

        function addDates(d, n) {
            const x = startOfDate(d);
            x.setDate(x.getDate() + n);
            return x;
        }

        // A local calendar date as YYYY-MM-DD: the key a History card is
        // found by, and what App keeps as the date History is showing.
        function historyDateKey(d) {
            const x = new Date(d);
            const pad = (n) => String(n).padStart(2, '0');
            return x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate());
        }

        function historyKeyToDate(key) {
            const [y, m, d] = key.split('-').map(Number);
            return new Date(y, m - 1, d);
        }

        // The start of a session's local date, or null when it has no usable
        // date (missing, null or unparseable). The one place that decides
        // which sessions count, for the deck and for the opening date.
        function sessionDate(w) {
            if (!w || w.date == null) return null;
            const d = startOfDate(w.date);
            return isNaN(d) ? null : d;
        }

        // The date key History opens on: the newest session dated on or before
        // today, else today. Today is often a rest day, and a future-dated or
        // undated session has no card to open on.
        function historyOpeningDateKey(workoutHistory, today) {
            const todayDate = startOfDate(today);
            let newest = null;
            (workoutHistory || []).forEach((w) => {
                const d = sessionDate(w);
                if (!d || d > todayDate) return;
                if (!newest || d > newest) newest = d;
            });
            return historyDateKey(newest || todayDate);
        }

        function formatHistoryDate(d) {
            return new Date(d).toLocaleDateString('en-US', {
                weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
            });
        }

        // The Edit button's outline gear, an inline SVG that strokes in
        // currentColor so the button picks its colour.
        function HistoryGearIcon() {
            return (
                <svg className="settings-gear" viewBox="0 0 24 24" width="24" height="24"
                     fill="none" stroke="currentColor" strokeWidth="1.75"
                     strokeLinejoin="round" strokeLinecap="round"
                     aria-hidden="true" focusable="false">
                    <path d="M10.40 4.57L10.67 2.09L13.33 2.09L13.60 4.57A7.6 7.6 0 0 1 16.12 5.62L18.07 4.05L19.95 5.93L18.38 7.88A7.6 7.6 0 0 1 19.43 10.40L21.91 10.67L21.91 13.33L19.43 13.60A7.6 7.6 0 0 1 18.38 16.12L19.95 18.07L18.07 19.95L16.12 18.38A7.6 7.6 0 0 1 13.60 19.43L13.33 21.91L10.67 21.91L10.40 19.43A7.6 7.6 0 0 1 7.88 18.38L5.93 19.95L4.05 18.07L5.62 16.12A7.6 7.6 0 0 1 4.57 13.60L2.09 13.33L2.09 10.67L4.57 10.40A7.6 7.6 0 0 1 5.62 7.88L4.05 5.93L5.93 4.05L7.88 5.62A7.6 7.6 0 0 1 10.40 4.57Z" />
                    <circle cx="12" cy="12" r="3" />
                </svg>
            );
        }

        // The session's time on the card: per exercise, and the total at the
        // gym. Null for anything logged before per-exercise timestamps
        // existed, so those cards show no times at all. While the session is
        // today's and not yet submitted, the total runs to now and ticks,
        // answering "how long have I been here so far"; it is recomputed from
        // the clock rather than counted up, so a phone that slept is right on
        // waking. Once 30 minutes pass with no new log it reads the last log
        // again (see getSessionTiming). Nothing is stored.
        function useHistoryTiming(workout, foregroundAt) {
            const [now, setNow] = React.useState(() => new Date());
            const inProgress = !workout.submitted
                && startOfDate(workout.date).getTime() === startOfDate(now).getTime();
            React.useEffect(() => {
                if (!inProgress) return;
                const id = setInterval(() => setNow(new Date()), 1000);
                return () => clearInterval(id);
            }, [inProgress]);
            return getSessionTiming(workout, foregroundAt, inProgress ? now : null);
        }

        // One session on a card. `showDate` is false for the second and later
        // sessions of a date, which would only repeat the card's date.
        function HistorySession({ workout, workoutHistory, exercisesByDay, onEditWorkout,
                                  foregroundAt, showDate }) {
            // Same rows as the Edit modal; see getSessionRows in utils.js.
            const allExercises = getSessionRows(workout, exercisesByDay);

            const timing = useHistoryTiming(workout, foregroundAt);
            const timeById = new Map(timing ? timing.rows.map((r) => [r.id, r]) : []);
            const hasEstimate = !!timing && timing.rows.some((r) => r.estimated || r.placeholder);

            return (
                <div className="history-item">
                    <div className="history-date">
                        <span className="history-date-text">
                            {showDate && (
                                <span className="history-date-full">{formatHistoryDate(workout.date)}</span>
                            )}
                            <span className="history-day-label">
                                {getWorkoutDayLabel(workout)}
                                {timing && (
                                    <span className="history-total" data-history-total>
                                        {' · ' + formatDuration(timing.totalSeconds)
                                            + (timing.live ? ` ${timing.totalSeconds % 60}s so far` : '')}
                                    </span>
                                )}
                            </span>
                        </span>
                        <button onClick={() => onEditWorkout(workout)} className="settings-btn history-edit"
                                aria-label="Edit workout">
                            <HistoryGearIcon />
                        </button>
                    </div>
                    {allExercises.map((expectedExercise) => {
                        const completedExercise = workout.exercises.find(e => e.id === expectedExercise.id);
                        // Not gated on workout.submitted: today's in-progress
                        // entry is already in this list, and the badge should
                        // land the moment the set is logged. Submitting a day
                        // cannot change any badge either way - the baseline
                        // isExercisePRInWorkout compares against is simply the
                        // last session older than this one, submitted or not.
                        const isPR = completedExercise &&
                            isExercisePRInWorkout(completedExercise, workout, workoutHistory);
                        // Counted as of this entry, not today, so an older
                        // row in a run keeps the number it earned.
                        const prStreak = isPR
                            ? getPRStreakInWorkout(completedExercise, workout, workoutHistory) : 0;
                        const rowTime = timeById.get(expectedExercise.id);
                        return (
                            <div key={expectedExercise.id} className="history-exercise">
                                <div className="history-exercise-title">
                                    <div className="history-exercise-name">{expectedExercise.name}</div>
                                    {isPR ? (
                                        <div className="streak-badge history-pr-badge" data-pr-badge
                                             data-streak={prStreak > 1 ? prStreak : undefined}>
                                            {prBadgeText(prStreak)}
                                        </div>
                                    ) : null}
                                </div>
                                <div className="history-exercise-data">
                                    <div>{completedExercise ? (
                                        completedExercise.type === 'assault-bike'
                                            ? (completedExercise.rounds ? `${completedExercise.rounds} rounds` : <span style={{ color: '#555' }}>NA</span>)
                                            : completedExercise.type === 'stairmaster'
                                            ? (completedExercise.time ? `${completedExercise.level || 'Level 7'} - ${completedExercise.time}` : <span style={{ color: '#555' }}>NA</span>)
                                            : (completedExercise.isCardio || completedExercise.type === 'cardio')
                                            ? ((completedExercise.intensity || completedExercise.minutes !== undefined)
                                                ? `${completedExercise.intensity || 'No intensity'} - ${completedExercise.minutes || 0}:${String(completedExercise.seconds || 0).padStart(2, '0')}`
                                                : <span style={{ color: '#555' }}>NA</span>)
                                            : (completedExercise.weight && completedExercise.reps
                                                ? `${completedExercise.weight}${completedExercise.weight === 'Body Weight' ? '' : 'lbs'} × ${completedExercise.reps}`
                                                : <span style={{ color: '#555' }}>NA</span>)
                                    ) : (
                                        <span style={{ color: '#555' }}>NA</span>
                                    )}</div>
                                    {rowTime && rowTime.seconds !== null && (
                                        <div className="history-exercise-time" data-history-time={expectedExercise.id}>
                                            {formatSecondsToTime(rowTime.seconds) + (rowTime.estimated || rowTime.placeholder ? ' *' : '')}
                                        </div>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                    {hasEstimate && (
                        <div className="history-time-note">* estimated, not timed from the Weight Breakdown</div>
                    )}
                </div>
            );
        }

        // viewingDate: the YYYY-MM-DD key of the card on screen, owned by App
        // so the History tab can put it back on the newest session. A key
        // rather than an index, so a new date added at the end leaves you on
        // the card you were reading.
        function HistoryDeck({ workoutHistory, exercisesByDay, onEditWorkout, foregroundAt,
                               viewingDate, setViewingDate }) {
            // Re-read every render, so the deck grows by a card once the date
            // rolls over; the minute tick below is what renders it if the
            // screen is otherwise idle.
            const [, setMinute] = React.useState(0);
            React.useEffect(() => {
                const id = setInterval(() => setMinute((m) => m + 1), 60000);
                return () => clearInterval(id);
            }, []);
            const todayDate = startOfDate(new Date());

            // Every session by date, earliest first within one.
            const sessionsByDate = new Map();
            let first = todayDate;
            workoutHistory.forEach((w) => {
                const d = sessionDate(w);
                if (!d) return;
                const key = historyDateKey(d);
                if (!sessionsByDate.has(key)) sessionsByDate.set(key, []);
                sessionsByDate.get(key).push(w);
                if (d < first) first = d;
            });
            sessionsByDate.forEach((list) => list.sort((a, b) => new Date(a.date) - new Date(b.date)));

            // A future-dated session has no card: the deck ends today.
            const last = datesBetween(first, todayDate);
            const wanted = viewingDate ? datesBetween(first, historyKeyToDate(viewingDate)) : last;
            const index = Math.max(0, Math.min(last, wanted));
            const setIndex = (i) => setViewingDate(historyDateKey(addDates(first, i)));

            const { go, stageProps, railRef, railStyle, slotProps } =
                useSwipeRail({ index, setIndex, last });

            const renderSlot = (slotOffset) => {
                const i = index + slotOffset;
                if (i < 0 || i > last) return null;
                const date = addDates(first, i);
                const key = historyDateKey(date);
                const sessions = sessionsByDate.get(key);
                return (
                    <div key={key} {...slotProps(slotOffset)}>
                        <div className="card history-card" data-history-date={key}>
                            {sessions ? sessions.map((workout, n) => (
                                <HistorySession
                                    key={workout.entryId || (workout.date + '|' + workout.day + '|' + n)}
                                    workout={workout}
                                    workoutHistory={workoutHistory}
                                    exercisesByDay={exercisesByDay}
                                    onEditWorkout={onEditWorkout}
                                    foregroundAt={foregroundAt}
                                    showDate={n === 0}
                                />
                            )) : (
                                <>
                                    <div className="history-date">
                                        <span className="history-date-full">{formatHistoryDate(date)}</span>
                                    </div>
                                    <div className="history-rest">No workout</div>
                                </>
                            )}
                        </div>
                    </div>
                );
            };

            const shown = addDates(first, index);

            return (
                <div className="deck history-deck">
                    <div className="deck-stage" {...stageProps}>
                        <div className="deck-rail" ref={railRef} style={railStyle}>
                            {[-1, 0, 1].map(renderSlot)}
                        </div>
                    </div>

                    <div className="deck-foot history-foot">
                        <button className="history-jump" onClick={() => go(-HISTORY_JUMP_DAYS)}
                                disabled={index === 0}>← Week</button>
                        <button className="deck-arrow" onClick={() => go(-1)} disabled={index === 0}
                                aria-label="Previous day">‹</button>
                        <div className="deck-progress">
                            <div className="deck-count" data-history-shown={historyDateKey(shown)}>
                                {shown.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
                            </div>
                        </div>
                        <button className="deck-arrow" onClick={() => go(1)} disabled={index === last}
                                aria-label="Next day">›</button>
                        <button className="history-jump" onClick={() => go(HISTORY_JUMP_DAYS)}
                                disabled={index === last}>Week →</button>
                    </div>
                </div>
            );
        }
