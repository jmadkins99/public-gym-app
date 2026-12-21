        // Auto-submit (GLOSSARY.md): the app closing an open session on its
        // own, as if Submit Day had been tapped, so a client back for the next
        // session never has to swipe past the old one's logged cards to submit
        // it first. Ticket #77; gym-tracker #116 has the same design.
        //
        // A session is due once its calendar day has passed, or once
        // AUTO_SUBMIT_GAP_MS has gone by since its last LOG on the same day (a
        // morning session left open and an evening visit). It keeps its own
        // date and Day, so History never shows it on a later date.

        // 8 hours: longer than any rest between sets, shorter than a gap from a
        // morning session to an evening one.
        const AUTO_SUBMIT_GAP_MS = 8 * 60 * 60 * 1000;

        // The newest LOG in a session. A row saved before `loggedAt` existed
        // has none, and neither may a whole old session, so its own `date` (which
        // each LOG moves to that LOG's time) stands in.
        function lastLogMs(session) {
            let last = new Date(session.date).getTime();
            for (const e of session.exercises || []) {
                const ms = new Date(e.loggedAt).getTime();
                if (e.loggedAt && !isNaN(ms) && ms > last) last = ms;
            }
            return last;
        }

        function isAutoSubmitDue(session, now) {
            if (!session || session.submitted) return false;
            const startOfToday = new Date(now);
            startOfToday.setHours(0, 0, 0, 0);
            const day = new Date(session.date);
            day.setHours(0, 0, 0, 0);
            if (day.getTime() < startOfToday.getTime()) return true;
            return now.getTime() - lastLogMs(session) >= AUTO_SUBMIT_GAP_MS;
        }

        // Closes every due session in `history`, oldest first, so a backlog's
        // plateau checks each see the busters of the ones before them. Under
        // advancedPrTracking a session's busters are judged only against the
        // sessions logged before it, as Submit Day would have judged it then.
        //
        // Returns { history, closed }: `history` is the same array when nothing
        // was due (so the caller can skip the save), else a new one in the
        // same order; `closed` lists the sessions as they were closed.
        function autoSubmitSessions(history, now, advancedPrTracking) {
            const due = (history || []).filter(w => isAutoSubmitDue(w, now));
            if (due.length === 0) return { history, closed: [] };

            let updated = history;
            const closed = [];
            due.sort((a, b) => new Date(a.date) - new Date(b.date));
            for (const session of due) {
                const startedMs = new Date(session.date).getTime();
                const plateauBusters = advancedPrTracking
                    ? findPlateauBusters(session,
                        updated.filter(w => new Date(w.date).getTime() < startedMs))
                    : [];
                const done = { ...session, submitted: true, plateauBusters };
                updated = updated.map(w => (w === session ? done : w));
                closed.push(done);
            }
            return { history: updated, closed };
        }
