        // The training day ends at 4 am local time, not midnight, so a workout
        // that runs past midnight is still one workout. Every "is this
        // today?" check in the app goes through here. A workout is still dated
        // by when it started; History and the import's calendar-day grouping
        // read the plain calendar date and do not use this.
        const TRAINING_DAY_STARTS_AT_HOUR = 4;

        // Local midnight of the training day that `when` falls in.
        function trainingDay(when = new Date()) {
            const d = new Date(when);
            d.setHours(d.getHours() - TRAINING_DAY_STARTS_AT_HOUR);
            d.setHours(0, 0, 0, 0);
            return d;
        }

        // The training day as a Date.toDateString() string, the stamp the
        // device keeps for state that lasts only for the day.
        function trainingDateString(when = new Date()) {
            return trainingDay(when).toDateString();
        }
