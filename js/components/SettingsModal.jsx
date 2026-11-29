        const { useState, useEffect, useRef, useMemo } = React;

        function SettingsModal({ onClose, onExport, onImport, onReset, exercisesByDay, updateExerciseName, moveExercise, schedule, showCableStack,
                                isJessi, currentDay, lockedDay, onChooseDay, getDayName }) {
            const fileInputRef = useRef();
            const [settingsView, setSettingsView] = useState('main'); // 'main', 'exercises-1', 'exercises-2', etc.
            const [editingExercise, setEditingExercise] = useState(null);
            const [tempName, setTempName] = useState('');
            const [tempSets, setTempSets] = useState('');
            const [tempMinReps, setTempMinReps] = useState('');
            const [tempMaxReps, setTempMaxReps] = useState('');
            const [tempLoadType, setTempLoadType] = useState('pin');
            const [tempIncrement, setTempIncrement] = useState('');
            // On the workout or not. Absent on a saved exercise means on.
            const [tempEnabled, setTempEnabled] = useState(true);
            const [tempCableStack, setTempCableStack] = useState(false);
            const [tempHint, setTempHint] = useState('');

            const handleStartEdit = (exercise) => {
                setEditingExercise(exercise.id);
                setTempEnabled(exercise.enabled !== false);
                setTempHint(exercise.hint || '');
                setTempName(exercise.name);
                setTempSets(exercise.sets || '');
                setTempMinReps(exercise.minReps || '');
                setTempMaxReps(exercise.maxReps || '');
                // Seed from the resolved value, not the raw field: an exercise
                // the user has never edited has no loadType, and the dropdown
                // should open showing the guess it is currently being given
                // rather than defaulting to the first option.
                setTempLoadType(resolveLoadType(exercise));
                // Likewise the step the card is using now, saved or default.
                setTempIncrement(String(resolveIncrement(exercise)));
                setTempCableStack(exercise.cableStack === true);
            };

            const handleSaveEdit = (day, exercise) => {
                if (tempName.trim()) {
                    // The increment is written only when it changed, so an
                    // exercise nobody re-steps never grows the key and keeps
                    // following the default.
                    const increment = Number(tempIncrement);
                    const incrementChanged = tempIncrement !== ''
                        && increment !== resolveIncrement(exercise);
                    updateExerciseName(day, exercise.id, tempName.trim(), {
                        sets: tempSets === '' ? '' : parseInt(tempSets) || 0,
                        minReps: tempMinReps === '' ? '' : parseInt(tempMinReps) || 0,
                        maxReps: tempMaxReps === '' ? '' : parseInt(tempMaxReps) || 0,
                        loadType: tempLoadType,
                        ...(incrementChanged ? { increment } : {}),
                        // Written only when it changed, so an exercise nobody
                        // switches never grows the key.
                        ...(tempEnabled !== (exercise.enabled !== false) ? { enabled: tempEnabled } : {}),
                        // Jessi's cable stack switch, written only when it
                        // changed on a pin row (and not at a 0 step, where the
                        // switch is hidden).
                        ...(showCableStack && tempLoadType === 'pin' && Number(tempIncrement) !== 0
                            && tempCableStack !== (exercise.cableStack === true)
                            ? { cableStack: tempCableStack } : {}),
                        // Blank or whitespace means no hint: undefined drops
                        // the field when the config is serialized.
                        ...(tempHint.trim() !== (exercise.hint || '') ? { hint: tempHint.trim() || undefined } : {})
                    });
                }
                setEditingExercise(null);
                setTempName('');
                setTempSets('');
                setTempMinReps('');
                setTempMaxReps('');
                setTempLoadType('pin');
                setTempIncrement('');
                setTempCableStack(false);
                setTempHint('');
            };

            const handleCancelEdit = () => {
                setEditingExercise(null);
                setTempName('');
                setTempSets('');
                setTempMinReps('');
                setTempMaxReps('');
                setTempIncrement('');
                setTempCableStack(false);
                setTempHint('');
            };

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
                                    <div key={exercise.id} className="exercise-row" data-exercise-id={exercise.id} style={{
                                        background: '#1a1a2a',
                                        borderRadius: '8px',
                                        padding: '12px',
                                        marginBottom: '8px',
                                        border: '1px solid #2a2a3a',
                                        opacity: exercise.enabled === false ? 0.5 : 1
                                    }}>
                                        {editingExercise === exercise.id ? (
                                            <div>
                                                <label style={{ display: 'block', fontSize: '11px', color: 'var(--accent-muted)', marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                                                    Exercise Name
                                                </label>
                                                <input
                                                    type="text"
                                                    value={tempName}
                                                    onChange={(e) => setTempName(e.target.value)}
                                                    style={{
                                                        width: '100%',
                                                        padding: '8px',
                                                        background: '#0d0d1a',
                                                        border: '1px solid var(--accent)',
                                                        borderRadius: '4px',
                                                        color: '#b8b8d0',
                                                        marginBottom: '12px',
                                                        boxSizing: 'border-box'
                                                    }}
                                                    autoFocus
                                                />
                                                {/* The card hint: one line, capped, shown under
                                                    the name on the open card. Blank saves as no
                                                    field. */}
                                                <label style={{ display: 'block', fontSize: '11px', color: 'var(--accent-muted)', marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                                                    Hint
                                                </label>
                                                <input
                                                    type="text"
                                                    data-field="hint"
                                                    value={tempHint}
                                                    maxLength={60}
                                                    placeholder="Optional, e.g. cable pin 7"
                                                    onChange={(e) => setTempHint(e.target.value)}
                                                    style={{
                                                        width: '100%',
                                                        padding: '8px',
                                                        background: '#0d0d1a',
                                                        border: '1px solid #2a2a3a',
                                                        borderRadius: '4px',
                                                        color: '#b8b8d0',
                                                        marginBottom: '12px',
                                                        boxSizing: 'border-box'
                                                    }}
                                                />
                                                {!exercise.isCardio && !exercise.type?.includes('bike') && !exercise.type?.includes('stairmaster') && exercise.type !== 'cardio' && exercise.typeId !== 'cardio' && (
                                                    <>
                                                        <label style={{ display: 'block', fontSize: '11px', color: 'var(--accent-muted)', marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                                                            Sets & Rep Range Goal
                                                        </label>
                                                        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '12px' }}>
                                                            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                                                <span style={{ fontSize: '10px', color: 'var(--accent-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', textAlign: 'center' }}>Sets</span>
                                                                <input
                                                                    type="number"
                                                                    value={tempSets}
                                                                    onChange={(e) => setTempSets(e.target.value)}
                                                                    placeholder="3"
                                                                    style={{
                                                                        width: '100%',
                                                                        padding: '8px',
                                                                        background: '#0d0d1a',
                                                                        border: '1px solid #2a2a3a',
                                                                        borderRadius: '4px',
                                                                        color: '#b8b8d0',
                                                                        fontSize: '14px',
                                                                        textAlign: 'center',
                                                                        boxSizing: 'border-box'
                                                                    }}
                                                                />
                                                            </div>
                                                            {/* 0 = typed reps, so there is no range to edit. The saved
                                                                min and max stay in the form state and return on
                                                                choosing another step. */}
                                                            {Number(tempIncrement) !== 0 && (<>
                                                            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                                                <span style={{ fontSize: '10px', color: 'var(--accent-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', textAlign: 'center' }}>Min Reps</span>
                                                                <input
                                                                    type="number"
                                                                    value={tempMinReps}
                                                                    onChange={(e) => setTempMinReps(e.target.value)}
                                                                    placeholder="8"
                                                                    style={{
                                                                        width: '100%',
                                                                        padding: '8px',
                                                                        background: '#0d0d1a',
                                                                        border: '1px solid #2a2a3a',
                                                                        borderRadius: '4px',
                                                                        color: '#b8b8d0',
                                                                        fontSize: '14px',
                                                                        textAlign: 'center',
                                                                        boxSizing: 'border-box'
                                                                    }}
                                                                />
                                                            </div>
                                                                                                                        <span style={{ color: 'var(--accent-muted)', paddingTop: '20px' }}>-</span>
                                                            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                                                <span style={{ fontSize: '10px', color: 'var(--accent-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', textAlign: 'center' }}>Max Reps</span>
                                                                <input
                                                                    type="number"
                                                                    value={tempMaxReps}
                                                                    onChange={(e) => setTempMaxReps(e.target.value)}
                                                                    placeholder="12"
                                                                    style={{
                                                                        width: '100%',
                                                                        padding: '8px',
                                                                        background: '#0d0d1a',
                                                                        border: '1px solid #2a2a3a',
                                                                        borderRadius: '4px',
                                                                        color: '#b8b8d0',
                                                                        fontSize: '14px',
                                                                        textAlign: 'center',
                                                                        boxSizing: 'border-box'
                                                                    }}
                                                                />
                                                            </div>
                                                            </>)}
                                                        </div>
                                                        {/* How this machine is loaded, which decides what the
                                                            Weight Breakdown shows. Sits under the same guard as
                                                            the sets/reps goal — cardio has no load to break
                                                            down. Defaults to whatever the name-based rules
                                                            guess; this is where the user overrules them. */}
                                                        <label style={{ display: 'block', fontSize: '11px', color: 'var(--accent-muted)', marginTop: '12px', marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                                                            How It's Loaded
                                                        </label>
                                                        <select
                                                            data-field="loadType"
                                                            value={tempLoadType}
                                                            onChange={(e) => setTempLoadType(e.target.value)}
                                                            style={{
                                                                width: '100%',
                                                                padding: '8px',
                                                                background: '#0d0d1a',
                                                                border: '1px solid #2a2a3a',
                                                                borderRadius: '4px',
                                                                color: '#b8b8d0',
                                                                fontSize: '14px',
                                                                marginBottom: '12px',
                                                                boxSizing: 'border-box'
                                                            }}
                                                        >
                                                            <option value="pin">Pin-loaded</option>
                                                            <option value="plate-two-sided">Plate-loaded on both sides</option>
                                                            <option value="plate-one-sided">Plate-loaded on one side</option>
                                                        </select>
                                                        {/* The PR step, under the load type because the
                                                            two interact: a two-sided machine doubles a step
                                                            that will not split onto real plates, and the hint
                                                            says so rather than letting the card disagree
                                                            with this dropdown. Committed by Save, so Cancel
                                                            undoes it. */}
                                                        <label style={{ display: 'block', fontSize: '11px', color: 'var(--accent-muted)', marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                                                            PR Increment (lbs)
                                                        </label>
                                                        <select
                                                            data-field="increment"
                                                            value={tempIncrement}
                                                            onChange={(e) => setTempIncrement(e.target.value)}
                                                            style={{
                                                                width: '100%',
                                                                padding: '8px',
                                                                background: '#0d0d1a',
                                                                border: '1px solid #2a2a3a',
                                                                borderRadius: '4px',
                                                                color: '#b8b8d0',
                                                                fontSize: '14px',
                                                                marginBottom: '12px',
                                                                boxSizing: 'border-box'
                                                            }}
                                                        >
                                                            {PR_INCREMENT_OPTIONS.map(step => (
                                                                <option key={step} value={String(step)}>{step}</option>
                                                            ))}
                                                        </select>
                                                        {(() => {
                                                            const chosen = Number(tempIncrement);
                                                            const effective = getWeightIncrement({ ...exercise, loadType: tempLoadType, increment: chosen });
                                                            if (chosen === 0) return (
                                                                <div data-field="increment-hint" style={{ color: '#8a8aa0', fontSize: '12px', marginTop: '-8px', marginBottom: '12px' }}>
                                                                    0: never bumps. Holds the weight and carries reps over; no plateau warning.
                                                                </div>
                                                            );
                                                            return effective !== chosen ? (
                                                                <div data-field="increment-hint" style={{ color: '#8a8aa0', fontSize: '12px', marginTop: '-8px', marginBottom: '12px' }}>
                                                                    Two-sided: suggests +{effective} lbs
                                                                </div>
                                                            ) : null;
                                                        })()}
                                                {showCableStack && tempLoadType === 'pin' && tempIncrement !== '0' ? (
                                                    <div data-field="cable-stack-form" style={{ marginBottom: '12px' }}>
                                                        <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', cursor: 'pointer' }}>
                                                            <span style={{ fontSize: '12px', color: '#8a8aa0' }}>
                                                                Dutch gym cable stack PR adjustment
                                                            </span>
                                                            <input
                                                                type="checkbox"
                                                                data-field="cableStack"
                                                                checked={tempCableStack}
                                                                onChange={(e) => setTempCableStack(e.target.checked)}
                                                            />
                                                        </label>
                                                    </div>
                                                ) : null}
                                                    </>
                                                )}
                                                {/* On the workout or not, last in the form.
                                                    Committed by Save. Off takes the card off
                                                    the deck and leaves the row, its place and
                                                    its history alone. */}
                                                <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', cursor: 'pointer', marginBottom: '12px' }}>
                                                    <span style={{ fontSize: '12px', color: '#8a8aa0' }}>
                                                        Enabled
                                                    </span>
                                                    <span className="switch">
                                                        <input
                                                            type="checkbox"
                                                            data-field="enabled"
                                                            checked={tempEnabled}
                                                            onChange={(e) => setTempEnabled(e.target.checked)}
                                                        />
                                                        <span className="switch-track"></span>
                                                    </span>
                                                </label>
                                                <div style={{ display: 'flex', gap: '8px' }}>
                                                    <button
                                                        onClick={() => handleSaveEdit(day, exercise)}
                                                        style={{
                                                            flex: 1,
                                                            padding: '8px',
                                                            background: 'var(--accent)',
                                                            border: 'none',
                                                            borderRadius: '4px',
                                                            color: '#b8b8d0',
                                                            cursor: 'pointer',
                                                            fontSize: '14px',
                                                            fontWeight: '600'
                                                        }}
                                                    >
                                                        Save
                                                    </button>
                                                    <button
                                                        onClick={handleCancelEdit}
                                                        style={{
                                                            flex: 1,
                                                            padding: '8px',
                                                            background: '#1a1a2a',
                                                            border: '1px solid #2a2a3a',
                                                            borderRadius: '4px',
                                                            color: '#8a8aa0',
                                                            cursor: 'pointer',
                                                            fontSize: '14px',
                                                            fontWeight: '600'
                                                        }}
                                                    >
                                                        Cancel
                                                    </button>
                                                </div>
                                            </div>
                                        ) : (
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                                {/* A long name shrinks and wraps; the arrows and
                                                    Edit wrap under it rather than being pushed
                                                    off the row. */}
                                                <div style={{ flex: '1 1 120px', minWidth: 0, fontWeight: '600', overflowWrap: 'anywhere' }}>
                                                    {exercise.name}
                                                </div>
                                                <button
                                                    onClick={() => moveExercise(day, exercise.id, 'up')}
                                                    disabled={idx === 0}
                                                    style={{
                                                        padding: '4px 8px',
                                                        background: idx === 0 ? '#0d0d1a' : '#1a1a2a',
                                                        border: '1px solid #2a2a3a',
                                                        borderRadius: '4px',
                                                        color: idx === 0 ? '#555' : '#8a8aa0',
                                                        cursor: idx === 0 ? 'not-allowed' : 'pointer'
                                                    }}
                                                >
                                                    ↑
                                                    </button>
                                                <button
                                                    onClick={() => moveExercise(day, exercise.id, 'down')}
                                                    disabled={idx === exercises.length - 1}
                                                    style={{
                                                        padding: '4px 8px',
                                                        background: idx === exercises.length - 1 ? '#0d0d1a' : '#1a1a2a',
                                                        border: '1px solid #2a2a3a',
                                                        borderRadius: '4px',
                                                        color: idx === exercises.length - 1 ? '#555' : '#8a8aa0',
                                                        cursor: idx === exercises.length - 1 ? 'not-allowed' : 'pointer'
                                                    }}
                                                >
                                                    ↓
                                                </button>
                                                <button
                                                    onClick={() => handleStartEdit(exercise)}
                                                    style={{
                                                        padding: '4px 8px',
                                                        background: '#1a1a2a',
                                                        border: '1px solid #2a2a3a',
                                                        borderRadius: '4px',
                                                        color: '#8a8aa0',
                                                        cursor: 'pointer'
                                                    }}
                                                >
                                                    ✏️
                                                </button>
                                            </div>
                                        )}
                                    </div>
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

                        {/* Jessi's Day: his two Days alternate on their own, so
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
                                ✏️ Manage Day {dayNum} Exercises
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
                                        ☁️ Syncing as <strong>{window.repo.status().email}</strong>
                                        {window.repo.status().pendingWrites > 0 &&
                                            <span style={{ color: '#8a8aa0' }}> ({window.repo.status().pendingWrites} pending)</span>}
                                    </div>
                                    <button className="modal-btn" onClick={() => window.repoSignOut()}>
                                        Sign out
                                    </button>
                                </div>
                            ) : (
                                <button className="modal-btn" onClick={() => window.repoSignIn()}>
                                    ☁️ Sign in with Google to sync
                                </button>
                            )
                        )}
                        {window.FIREBASE_READY && <div style={{ height: '1px', background: '#2a2a3a', margin: '12px 0' }}></div>}

                        <button className="modal-btn" onClick={onExport}>
                            💾 Backup Data (Export)
                        </button>
                        <button className="modal-btn" onClick={() => fileInputRef.current.click()}>
                            📤 Import Data
                        </button>
                        <button className="modal-btn danger" onClick={onReset}>
                            🗑️ Reset All Data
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
