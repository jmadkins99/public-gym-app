        // Quick Edit: a downward swipe on a card pulls that one exercise's
        // Settings form down over the deck (spec #16, F10). It is the
        // standalone ExerciseForm in an edit-only mode: no Manage Exercises
        // list, and closing it returns to the card, not to Settings.
        //
        // It never touches the card's start anchor or its open state, so an
        // open card is still open, with its clock running, when this closes.

        // Time on the exercise a swipe down opened, counted from its card's
        // start anchor. Read-only: the anchor is App's, and this never writes
        // it. Ticks in its own component, like the deck's SessionClock, so the
        // form is not re-rendered every second under a field being typed in.
        function ExerciseClock({ startedAt }) {
            const [now, setNow] = React.useState(() => Date.now());
            React.useEffect(() => {
                const id = setInterval(() => setNow(Date.now()), 1000);
                return () => clearInterval(id);
            }, []);
            const seconds = Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000));
            return (
                <div className="exercise-clock" data-exercise-clock>
                    <span>{formatDuration(seconds) + ' ' + (seconds % 60) + 's'}</span>
                    <span className="session-clock-label">on this exercise</span>
                </div>
            );
        }

        // exercise: the card's exercise. day: the Day the deck is showing,
        // which is the Day the form edits. startedAt: the card's start anchor,
        // or null for a card that was never opened.
        function QuickEdit({ exercise, day, startedAt, showCableStack, updateExerciseName, onClose }) {
            // Swipe up, or a tap outside, SAVES: it is how you get back to the
            // card, and a note typed between sets must not be lost to it.
            // Cancel is still there to back out. A mouse pointerup and the
            // tap's click can both land, so only the first one counts.
            const modalRef = React.useRef(null);
            const saveRef = React.useRef(null);
            const swipeStart = React.useRef(null);
            const done = React.useRef(false);
            const quickSave = () => {
                if (done.current || !saveRef.current) return;
                done.current = true;
                saveRef.current();
            };
            // Save and Cancel finish through here too, so a click that lands
            // after them is not a second save.
            const finish = () => { done.current = true; onClose(); };

            const onPointerDown = (e) => {
                const m = modalRef.current;
                // A mouse drag in a text box is selecting text, and a drag in a
                // form with more below is scrolling it - neither is a dismiss.
                const selecting = e.pointerType === 'mouse' && e.target.closest('input, textarea');
                const atBottom = !m || m.scrollTop + m.clientHeight >= m.scrollHeight - 1;
                swipeStart.current = !selecting && atBottom ? { x: e.clientX, y: e.clientY } : null;
            };
            // Ended from pointerup AND touchend: on a phone the browser can
            // claim the drag as a scroll and cancel the pointer, but touchend
            // still arrives. Whichever comes first consumes the start.
            const onSwipeEnd = (x, y) => {
                const start = swipeStart.current;
                swipeStart.current = null;
                if (start && start.y - y > SWIPE_V_PIXELS && start.y - y > Math.abs(x - start.x)) quickSave();
            };

            return (
                // Pinned to the top, like the one-row edit, so the fields sit
                // above a phone keyboard.
                <div
                    className="modal-overlay"
                    style={{ alignItems: 'flex-start' }}
                    onClick={quickSave}
                    onPointerDown={onPointerDown}
                    onPointerUp={(e) => onSwipeEnd(e.clientX, e.clientY)}
                    onTouchEnd={(e) => onSwipeEnd(e.changedTouches[0].clientX, e.changedTouches[0].clientY)}
                >
                    <div className="modal quick-edit" ref={modalRef} onClick={(e) => e.stopPropagation()}
                         style={{ maxWidth: '500px', maxHeight: '80vh', overflowY: 'auto' }}>
                        <div className="modal-title">Settings</div>
                        {/* Only on a card that was opened: an unopened one has
                            no start, and a logged one has stopped. */}
                        {startedAt && <ExerciseClock startedAt={startedAt} />}
                        {/* No focus on open, so a phone keyboard does not jump
                            up over the card the swipe came from. */}
                        <ExerciseForm
                            exercise={exercise}
                            day={day}
                            showCableStack={showCableStack}
                            updateExerciseName={updateExerciseName}
                            onDone={finish}
                            saveRef={saveRef}
                            autoFocus={false}
                        />
                    </div>
                </div>
            );
        }
