What reviewers actually do
Who	What they do	Time
Recruiter	Skims the resume, maybe clicks the link	10 to 30 seconds
Engineer or hiring manager	Opens the README, watches a video, skims the repo	2 to 5 minutes
Interviewer	Asks you to explain it, sometimes opens the code	During the interview

The Gmail restriction affects none of these, as long as the project can be understood without logging in.

The fix: make the first click work with no Google login

1. “Try the demo” button on the landing page

One click, no sign-up, no Gmail.
It opens a pre-filled sample inbox: a bank alert, a 2FA code, newsletters, a receipt, a recruiter email, a court notice.
Visitors can watch the classifier label mail, see the Safety Engine DENY on the bank alert, approve a proposal, and undo it.
State lives in memory or a throwaway session and resets, so there’s nothing to clean up.

This is the main fix. With it, a recruiter or interviewer experiences the whole core idea in under a minute, and it needs no Google verification or payment because no real mailbox is involved.

2. A 90-second demo video at the top of the README
Show the live flow: new email arrives, classification, a protected email being blocked, approve, undo. Many reviewers will watch this and never open the app, so it matters as much as the live link.

3. A clear status line
Put this near the top of the README and on the landing page:

Live demo available without login. Connecting a real Gmail account is invite-only while Google’s restricted-scope verification is pending.

Companies understand this. Engineers know Gmail restricted scopes are a real barrier, and explaining it shows you know how production OAuth works. It reads as maturity, not as a missing feature.

4. Keep your resume line honest
Something like: “Live demo (no login) + invite-only beta with real Gmail.” Don’t imply open public sign-up.

Reframing the weight you’re feeling
Your project isn’t judged by whether a stranger can connect Gmail. It’s judged by whether someone can quickly see the depth: the safety invariant, CAS undo, idempotent queues, the DLQ, the tests, and the measured results.
Interviews are where InForge pays off. Being able to explain why the AI never mutates Gmail directly is worth more than any number of sign-ups.
Even many verified, public products would lose a recruiter who gives up in 10 seconds. The demo button helps with that, and the Gmail verification wouldn’t.

If a company says “we want to try it,” you send the demo link, plus the video and an offer to show it live over a call using your own mailbox. That’s a normal and strong answer.

What I’d do this week
Build demo mode with a fake Gmail adapter and a seeded inbox.
Record the 90-second video.
Rewrite the top of the README as a one-page pitch.
