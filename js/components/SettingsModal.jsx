        const { useState, useEffect, useRef, useMemo } = React;

        function SettingsModal({ onClose, onExport, onImport, onReset, exercisesByDay, updateExerciseName, moveExercise, schedule, showCableStack,
                                isJessi, currentDay, lockedDay, onChooseDay, getDayName }) {
            const fileInputRef = useRef();
            const [settingsView, setSettingsView] = useState('main'); // 'main', 'exercises-1', 'exercises-2', etc.
            const [editingExercise, setEditingExercise] = useState(null);

            if (settingsView.startsWith('exercises-')) {
                const day = parseInt(settingsView.replace('exercises-', ''));
                const exercises = exercisesByDay[day] || [];

                return (
                    // While one exercise is being edited it is the only row, pinned
                    // to the top, with no heading. In the long list iOS scrolled
                    // the modal to a focused field and then panned the screen too,
                    // so the field landed above the top edge. Alone and pinned
                    // high, the fields sit above the keyboard with nothing to
                    // scroll.
                    <div className="modal-overlay" onClick={onClose} style={editingExercise ? { alignItems: 'flex-start' } : null}>
                        <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '500px', maxHeight: '80vh', overflowY: 'auto' }}>
                            {!editingExercise && <div className="modal-title">Day {day} Exercises</div>}

                            <div style={{ marginBottom: '20px' }}>
                                {exercises.map((exercise, idx) => (!editingExercise || exercise.id === editingExercise) && (
                                    editingExercise === exercise.id ? (
                                        <ExerciseForm
                                            key={exercise.id}
                                            exercise={exercise}
                                            day={day}
                                            showCableStack={showCableStack}
                                            updateExerciseName={updateExerciseName}
                                            onDone={() => setEditingExercise(null)}
                                        />
                                    ) : (
                                    <div key={exercise.id} className="exercise-row" data-exercise-id={exercise.id} style={{
                                        background: '#1a1a2a',
                                        borderRadius: '8px',
                                        padding: '12px',
                                        marginBottom: '8px',
                                        border: '1px solid #2a2a3a',
                                        opacity: exercise.enabled === false ? 0.5 : 1
                                    }}>
                                            <div className="exercise-row-line">
                                                {/* A long name shrinks and wraps; the arrows and
                                                    Edit wrap together under it rather than being
                                                    pushed off the row. */}
                                                <div className="exercise-row-name" style={{ fontWeight: '600' }}>
                                                    {exercise.name}
                                                </div>
                                                <div className="exercise-row-controls">
                                                <button
                                                    onClick={() => moveExercise(day, exercise.id, 'up')}
                                                    disabled={idx === 0}
                                                    className="text-btn"
                                                    aria-label="Move up"
                                                >
                                                        ↑
                                                </button>
                                                <button
                                                    onClick={() => moveExercise(day, exercise.id, 'down')}
                                                    disabled={idx === exercises.length - 1}
                                                    className="text-btn"
                                                    aria-label="Move down"
                                                >
                                                        ↓
                                                </button>
                                                <button
                                                    onClick={() => setEditingExercise(exercise.id)}
                                                    className="text-btn"
                                                >
                                                        Edit
                                                </button>
                                                </div>
                                            </div>
                                    </div>
                                    )
                                ))}
                            </div>

                            <button className="modal-btn" onClick={() => setSettingsView('main')}>
                                ← Back to Settings
                            </button>
                        </div>
                    </div>
                );
            }

            const totalWorkoutDays = schedule ? schedule.totalWorkoutDays : Object.keys(exercisesByDay).length;

            return (
                <div className="modal-overlay" onClick={onClose}>
                    <div className="modal" onClick={(e) => e.stopPropagation()}>
                        <div className="modal-title">Settings</div>

                        {/* Jessi's Day: his weekday map picks it on its own, so
                            this is only an override, good until midnight, and
                            frozen once something is logged today. */}
                        {isJessi && (
                            <div className="settings-day">
                                <div className="settings-day-label">Day</div>
                                <div className="day-toggle" data-jessi-day-toggle
                                     {...(lockedDay ? { 'data-locked': '' } : {})}>
                                    {[1, 2].map(dayNum => (
                                        <button
                                            key={dayNum}
                                            data-jessi-day={dayNum}
                                            className={'day-pill' + (currentDay === dayNum ? ' active' : '')}
                                            disabled={!!lockedDay}
                                            onClick={() => onChooseDay(dayNum)}
                                        >
                                            {getDayName(dayNum)}
                                        </button>
                                    ))}
                                </div>
                                {lockedDay && (
                                    <div className="settings-day-note" data-day-note>
                                        Today is {getDayName(lockedDay)}. It switches after Submit Day.
                                    </div>
                                )}
                            </div>
                        )}

                        {Array.from({ length: totalWorkoutDays }, (_, i) => i + 1).map(dayNum => (
                            <button key={dayNum} className="modal-btn" onClick={() => setSettingsView(`exercises-${dayNum}`)}>
                                Manage Day {dayNum} Exercises
                            </button>
                        ))}

                        <div style={{ height: '1px', background: '#2a2a3a', margin: '12px 0' }}></div>

                        {window.FIREBASE_READY && window.repo && (
                            window.repo.mode === 'firestore' ? (
                                <div style={{
                                    background: '#1a1a2a',
                                    borderRadius: '8px',
                                    padding: '12px',
                                    marginBottom: '8px',
                                    border: '1px solid #2a2a3a',
                                    fontSize: '14px'
                                }}>
                                    <div style={{ marginBottom: '8px' }}>
                                        Syncing as <strong>{window.repo.status().email}</strong>
                                        {window.repo.status().pendingWrites > 0 &&
                                            <span style={{ color: '#8a8aa0' }}> ({window.repo.status().pendingWrites} pending)</span>}
                                    </div>
                                    <button className="modal-btn" onClick={() => window.repoSignOut()}>
                                        Sign out
                                    </button>
                                </div>
                            ) : (
                                <button className="modal-btn" onClick={() => window.repoSignIn()}>
                                    Sign in with Google to sync
                                </button>
                            )
                        )}
                        {window.FIREBASE_READY && <div style={{ height: '1px', background: '#2a2a3a', margin: '12px 0' }}></div>}

                        <button className="modal-btn" onClick={onExport}>
                            Export Data
                        </button>
                        <button className="modal-btn" onClick={() => fileInputRef.current.click()}>
                            Import Data
                        </button>
                        <button className="modal-btn danger" onClick={onReset}>
                            Reset All Data
                        </button>
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept=".json"
                            className="file-input"
                            onChange={onImport}
                        />
                        <button className="modal-btn" onClick={onClose}>
                            Close
                        </button>
                    </div>
                </div>
            );
        }
