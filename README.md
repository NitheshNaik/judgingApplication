# Nandotsav Judging Portal

A role-based web app for judging the school cultural competition at ISKCON NRJD's Nandotsav festival. It replaces paper score sheets: judges score students on their own phones, and the results add up by themselves.

**Live site:** https://nandotsav-judging.onrender.com

> Hosted on Render's free plan. After a quiet spell the site sleeps, so the first visit can take about a minute to load.

## Why it exists
- **Speed:** no manual data entry or adding up of scores.
- **Accuracy:** every judge scores an event on the same criteria, with limits checked by the server.
- **Transparency:** each result can be opened to see how the points were given.
- **Coordination:** announcements, messages and help requests keep admins and judges in touch during the event.

## Features

### Administrators
- Live overview of scoring progress, with a setup checklist and alerts
- Student import from CSV, with search, filters, attendance and room assignment
- Events with their own scoring criteria and maximum points
- Rooms that can be closed, which locks their scores, and reopened
- Judge accounts with generated passwords, optionally sent by email
- Leaderboard by total points or average per judge, with filters, CSV export and print view

### Judges
- Only the students in their assigned room
- Tap or slide scoring made for phones
- Unsaved scores that survive a page reload
- Help requests and direct messages to the admins

### Everyone
- Dark and light theme
- Layouts for phone, tablet and desktop
- Small animations that respect the device's reduced-motion setting

## Tech stack

| Area | Technology |
| --- | --- |
| Runtime | Node.js 20+ |
| Server | Express 5 |
| Pages | EJS templates |
| Browser code | Plain JavaScript modules and CSS, no framework and no build step |
| Database | MySQL 8 or a compatible service, through `mysql2` |
| Sign-in | `express-session` with sessions stored in MySQL, passwords hashed with `bcryptjs` |
| CSV import | `multer` and `csv-parser` |
| Email | Brevo's HTTPS API or SMTP through `nodemailer` |
| Tests | Node's built-in test runner |

## Architecture

The app is a single Express server. It renders the pages with EJS, and browser scripts then load and refresh the data through a JSON API.

```mermaid
flowchart TD
    A[Admin browser] --> S
    J[Judge browser] --> S
    subgraph S[Express server]
        direction TB
        M[Sessions and access checks] --> R[Routes]
        R --> V[EJS pages]
        R --> P[JSON API]
        P --> D[Shared rules and email service]
    end
    S --> DB[(MySQL)]
    D -.-> E[Email provider]
```

### How a request is handled
1. Files in `public/` are served directly.
2. On the first request that needs it, the app creates or upgrades its database tables.
3. The session is read from MySQL and the signed-in user is loaded, so role and room changes apply immediately.
4. Access checks allow only the right role through: `/admin` and `/api/admin` are for administrators only.
5. The route runs its queries and returns a page or JSON. One shared handler turns errors into a clear message.

### Live updates
The browser asks the server for fresh data at short intervals and redraws only what changed. This avoids WebSockets, so the same code runs on an ordinary server and on serverless hosting.

### Data model

| Data | Description |
| --- | --- |
| Users | Administrators and judges. A judge belongs to at most one room at a time |
| Events and criteria | What is judged, and the maximum points for each criterion |
| Rooms | Where an event is judged, how many judges it takes, and whether it is closed |
| Students | Each student's school, class, group, event, room and attendance |
| Scores | Points per judge, student and criterion, with an optional comment |
| Communication | Announcements, messages and help requests |

### Security
- Passwords are stored only as bcrypt hashes, and repeated failed sign-ins are paused.
- Judges can read and score only the students in their own room. The server checks this on every request.
- All SQL values are passed as parameters, and the pages escape user text to prevent script injection.
- Session cookies are `HttpOnly` and `SameSite`, and HTTPS-only when the site uses HTTPS.

## Project structure

| Path | Contents |
| --- | --- |
| `server.js` | Builds the app: sessions, routes and error handling |
| `api/index.js` | Entry point for serverless hosting |
| `config/` | Database connection, table definitions and session storage |
| `middleware/` | Access checks and the user-facing error type |
| `routes/` | One file per topic, such as students, rooms or the leaderboard |
| `services/` | Rules shared between routes, and email |
| `views/` | EJS pages and shared partials |
| `public/` | Styles, browser scripts, icons and images |
| `scripts/` | Database setup command |
| `test/` | Automated tests |

## How an event runs
1. An admin imports the students and sets the criteria for each event.
2. The admin creates rooms, places students in them and assigns judges.
3. On the day, the admin marks who is present, and each of those students gets a number such as `DR01`.
4. Judges score the students in their room and mark themselves as done.
5. The admin closes the room, and the results are final unless it is reopened.

## License
ISC License
