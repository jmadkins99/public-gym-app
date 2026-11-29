        const { useState } = React;

        // The standalone one-exercise form (spec #16, Settings form). Manage
        // Exercises shows it in place of a row, and the swipe-down Quick Edit
        // shows it alone over the deck, so there is one form and one save path.
        //
        // It edits one exercise on one Day: `day` is the Day the exercise sits
        // on, and updateExerciseName(day, id, name, props) writes to it. The
        // fields are seeded from `exercise` when the form mounts and are
        // committed only by Save, so Cancel discards.
        //
        // onDone() runs after Save or Cancel. A parent that has to save from
        // outside the form (Quick Edit's swipe up and tap outside) reads the
        // save function from `saveRef`.
        function ExerciseForm({ exercise, day, showCableStack, updateExerciseName, onDone, saveRef, autoFocus = true }) {
            const [tempName, setTempName] = useState(exercise.name);
            const [tempSets, setTempSets] = useState(exercise.sets || '');
            const [tempMinReps, setTempMinReps] = useState(exercise.minReps || '');
            const [tempMaxReps, setTempMaxReps] = useState(exercise.maxReps || '');
            // Seed from the resolved value, not the raw field: an exercise
            // the user has never edited has no loadType, and the dropdown
            // should open showing the guess it is currently being given
            // rather than defaulting to the first option.
            const [tempLoadType, setTempLoadType] = useState(resolveLoadType(exercise));
            // Likewise the step the card is using now, saved or default.
            const [tempIncrement, setTempIncrement] = useState(String(resolveIncrement(exercise)));
            // On the workout or not. Absent on a saved exercise means on.
            const [tempEnabled, setTempEnabled] = useState(exercise.enabled !== false);
            const [tempCableStack, setTempCableStack] = useState(exercise.cableStack === true);
            const [tempHint, setTempHint] = useState(exercise.hint || '');

            const handleSave = () => {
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
                            // Switched off drops the field (true or absent, never
                            // false): undefined is dropped when the config is saved.
                            ? { cableStack: tempCableStack || undefined } : {}),
                        // Blank or whitespace means no hint: undefined drops
                        // the field when the config is serialized.
                        ...(tempHint.trim() !== (exercise.hint || '') ? { hint: tempHint.trim() || undefined } : {})
                    });
                }
                onDone();
            };

            const handleCancel = () => onDone();

            // Always the latest closure, so the parent saves what is on screen.
            if (saveRef) saveRef.current = handleSave;

            return (
                <div className="exercise-row" data-exercise-id={exercise.id} style={{
                    background: '#1a1a2a',
                    borderRadius: '8px',
                    padding: '12px',
                    marginBottom: '8px',
                    border: '1px solid #2a2a3a',
                    opacity: exercise.enabled === false ? 0.5 : 1
                }}>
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
                                    autoFocus={autoFocus}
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
                                        <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', cursor: 'pointer', minHeight: '59px' }}>
                                            <span style={{ fontSize: '12px', color: '#8a8aa0' }}>
                                                Dutch gym cable stack PR adjustment
                                            </span>
                                            <span className="switch">
                                                <input
                                                    type="checkbox"
                                                    data-field="cableStack"
                                                    checked={tempCableStack}
                                                    onChange={(e) => setTempCableStack(e.target.checked)}
                                                />
                                                <span className="switch-track"></span>
                                            </span>
                                        </label>
                                    </div>
                                ) : null}
                                    </>
                                )}
                                {/* On the workout or not, last in the form.
                                    Committed by Save. Off takes the card off
                                    the deck and leaves the row, its place and
                                    its history alone. */}
                                <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', cursor: 'pointer', marginBottom: '12px', minHeight: '59px' }}>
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
                                        onClick={handleSave}
                                        style={{
                                            flex: 1,
                                            padding: '8px',
                                            minHeight: '59px',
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
                                        onClick={handleCancel}
                                        style={{
                                            flex: 1,
                                            padding: '8px',
                                            minHeight: '59px',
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
                </div>
            );
        }
