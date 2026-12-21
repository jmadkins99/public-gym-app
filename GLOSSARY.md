# Public Gym App

The public counterpart of Josh's personal app: a workout tracker for the clients he coaches, each training their own program. Training terms (Program, Day, Rep range, PR increment, Rep target, Failed set, PR) mean the same as in gym-tracker's GLOSSARY.md, for every client whatever their tracking mode.

## Language

### The two apps

**Personal app**:
gym-tracker: Josh's own tracker, hardcoded to his program.
_Avoid_: Private app, main app

**Public app**:
This app: the one Josh's clients use.
_Avoid_: Client app

**Port**:
Bringing a change from the personal app into the public app as the same feature for the client, not necessarily the same code.
_Avoid_: Sync (that is Firebase sync), copy

### Clients

**Client**:
A person who trains with the public app on their own program, such as Jessi or Ian.
_Avoid_: User, athlete

### Workout

**Exercise settings**:
The sheet for one exercise that a swipe down on its card pulls down from above. Settings, on its own, means the whole app's settings.
_Avoid_: Quick edit, settings window

### Sessions

**Open session**:
A session not yet submitted. A LOG on the same calendar day and Day joins it.
_Avoid_: Unsubmitted workout, in-progress day

**Submit Day**:
The tap that closes today's open session and shows its Day Breakdown.
_Avoid_: Complete Day, finish

**Auto-submit**:
The app closing an open session on its own, the next time it is opened, once the session's calendar day has passed or 8 hours have gone by since its last LOG. It counts as if Submit Day had been tapped then: the session keeps its own date, and nothing on screen says it happened.
_Avoid_: Auto-close, timeout

### History

**Calendar day**:
A date on the client's own clock. A workout logged at 18:00 on Monday belongs to Monday, even though its saved timestamp already reads Tuesday in UTC.
_Avoid_: UTC date, day key, and "day" on its own (a Day is a program day)

**History card**:
One calendar date in History, showing every session logged on that date, or "No workout" on a rest day. Unlike the personal app, a date can hold more than one session, because a client can train two Days on one date.
_Avoid_: Day card

**Rest day**:
A date with no session.
_Avoid_: Off day, empty day

### Sync

**Cloud copy**:
A signed-in client's history and settings as Firebase holds them.
_Avoid_: Server, remote

**Device copy**:
The copy of a client's history and settings kept on their phone. Signed in, it trails the cloud copy; signed out, it is the only copy.
_Avoid_: Mirror, local mode (that means signed out)

### Coaching

**Coach code**:
A code typed into the setup wizard that loads a client's preset program instead of building one by hand.
_Avoid_: Client code, invite code
