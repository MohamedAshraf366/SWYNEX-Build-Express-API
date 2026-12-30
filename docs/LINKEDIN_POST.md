# LinkedIn Post — Draft Only (Not Published)

> **Status: DRAFT. Nothing has been posted, scheduled or shared.** This file is here so the post can
> be reviewed and published manually after the repository is pushed and the walkthrough video (if
> any) is uploaded. Do not treat any line below as a completed publication.

## 1. Before posting — replace these placeholders

| Placeholder | Replace with |
| --- | --- |
| `<repo link>` | Public GitHub repository URL, e.g. `https://github.com/MohamedAshraf366/SWYNEX-Build-Express-API` (verify it opens in a private/incognito window) |
| `<video link>` | Link to the short walkthrough video (or delete the `🎥 Walkthrough` line and the video sentence if not posting a video) |

Also in the LinkedIn composer:

1. Type `@SWYNEX` and select **SWYNEX Technologies** from the suggestion list so it becomes a real
   company mention (the text in the draft shows it as `@SWYNEX Technologies`).
2. Keep the hashtags `#SWYNEX` and `#Internship` (they are at the end of the draft). Add or remove
   optional hashtags to taste.
3. Replace the placeholders with clickable links. LinkedIn only makes a link clickable if it starts
   with `https://`.
4. Do a final privacy check: the repository must not contain `.env`, `data/db.json`, real credentials
   or personal data. Only the synthetic `.test` practice accounts and the documented practice password
   should be present.

## 2. Main draft (copy-ready)

```text
I'm happy to share my submission for Task 02 of the @SWYNEX Technologies MERN Stack Development Internship: a Service Marketplace REST API built with Node.js and Express.

This was a fictional practice project, built with synthetic data only. The API loads 24 service listings from the supplied practice-data.csv and adds:

• JWT authentication with customer, provider and admin roles
• Role- and ownership-based access control across services, bookings and users
• Field-level input validation with clear, consistent error messages
• Booking requests with price snapshots and a status history, plus a single npm run verify command
• 129 automated tests and 44 recorded validation cases covering normal input, missing input and constraint violations

What I practiced most: strict input checks, protecting routes by role and ownership, and collecting expected vs. observed evidence for every case.

🔗 Code: <repo link>
🎥 Walkthrough: <video link>

#SWYNEX #Internship #Express #NodeJS #RESTAPI #BackendDevelopment #MERN
```

If you prefer no emojis, replace the last three lines with:

```text
Code: <repo link>
Walkthrough: <video link>

#SWYNEX #Internship #Express #NodeJS #RESTAPI #BackendDevelopment #MERN
```

## 3. Short alternative (if you prefer a brief post)

```text
Task 02 of the @SWYNEX Technologies MERN Stack Development Internship is complete: a Service Marketplace REST API built with Node.js and Express.

It uses JWT auth with customer, provider and admin roles, ownership-based access checks, field-level validation and a documented booking workflow — all on synthetic practice data.

129 automated tests and 44 recorded validation cases pass via npm run verify.

Code: <repo link>
Walkthrough: <video link>

#SWYNEX #Internship #Express #NodeJS #RESTAPI
```

## 4. After publishing (manual checklist)

- [ ] The post shows `@SWYNEX Technologies` as a blue/clickable company mention.
- [ ] `<repo link>` and `<video link>` have been replaced and both open for someone not logged in to your machine.
- [ ] `#SWYNEX` and `#Internship` are visible as hashtags.
- [ ] The repository contains no `.env`, no `data/db.json`, no real credentials and no personal data.
- [ ] Screenshots or clips, if attached, show only the synthetic practice data and redacted tokens.
- [ ] Save the published post URL so it can be added to the submission notes.

## 5. Accuracy notes (so the post stays truthful)

- The repository currently **has not been pushed**; only publish this post after the push so
  `<repo link>` works.
- The 129 tests and 44 evidence cases were genuinely executed on 2026-12-30 and their outputs are
  saved in `docs/evidence/` — the numbers in the post match `docs/VALIDATION.md`.
- The project is explicitly labeled a **fictional practice project with synthetic data**. Keep that
  wording; do not present it as client work or production software.
