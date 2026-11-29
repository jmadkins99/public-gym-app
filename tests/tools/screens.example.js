// Example screens module for screens.js: a seeded client's deck and History.
// Run: node tests/tools/screens.js <out-dir> tests/tools/screens.example.js
// Exports a function so a copy outside the repo needs no require: screens.js
// passes in the lib helpers.

const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(9, 0, 0, 0); return d.toISOString(); };

module.exports = ({ workoutEntry }) => ({
    seed: {
        exerciseConfig: {
            version: 2, categories: ['Full Body'], minimalistPrTracking: true,
            repsDropdown: { min: 5, max: 8 },
            days: { 1: [{ id: 'flies', name: 'Chest Flies', category: 'Full Body', order: 0, typeId: 'standard',
                sets: 1, minReps: 6, maxReps: 8, loadType: 'pin', increment: 1.25 }] },
        },
        schedule: {
            version: 2, totalWorkoutDays: 1, scheduleIsExplicit: true,
            workoutDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
                .map((dayOfWeek) => ({ dayOfWeek, workoutDayNumber: 1 })),
        },
        workoutHistory: [workoutEntry({ date: daysAgo(3), day: 1,
            exercises: [{ id: 'flies', name: 'Chest Flies', category: 'Full Body', weight: '40', reps: '8' }] })],
    },
    screens: [
        { name: 'deck' },
        { name: 'card-revealed', run: (page, h) => h.deck.revealCard(page) },
        { name: 'history', run: async (page, h) => { await h.reload(); await h.deck.bottomNav(page, 'History'); } },
    ],
});
