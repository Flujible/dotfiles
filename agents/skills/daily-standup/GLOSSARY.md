# Daily Standup

Language for the daily standup report, which tells one developer what they worked on and how their tickets moved on the previous working day.

## Language

**Window**:
The period from 00:00 on the last working day to 00:00 today, local time. On a Monday it includes the weekend.
_Avoid_: Yesterday's date, reporting period

**My ticket**:
A Jira ticket whose Developer field is the user. The assignee is a bot, so it is never used for ownership.
_Avoid_: Assigned ticket, owned ticket

**Feature branch**:
Any branch other than the repo's default branch, `main` or `master`. Only commits and branch merges pushed here count as the user's work.
_Avoid_: Dev branch, topic branch

**Branch merge**:
The user merging one feature branch into another, e.g. a dependency or a subset of the work. It counts as work on the target branch's ticket. Merging the default branch, `main` or `master` into a feature branch is housekeeping and does not count.
_Avoid_: PR merge

**Worked on**:
A ticket is worked on when the user pushed at least one feature-branch commit or branch merge for it in the window, or moved it to Developing themselves.
_Avoid_: Touched, active, progressed

**Progressed**:
A ticket whose status advanced in the window without any commit from the user. It is reported, but never as worked on.
_Avoid_: Worked on, updated by me

**Started**:
The outcome for a ticket the user moved to Developing with no commits in the window.
_Avoid_: Picked up

**Waiting state**:
A status where a ticket sits until someone acts on it: Backlog, Ready for review, Ready For Test, Ready For Production, Done. Entering one is the outcome of a stage, so it is reported where the requirements say so (e.g. Testing or Reviewing to Backlog is Needs changes).
_Avoid_: Passive state

**Doing state**:
A status where someone is actively working the ticket: Developing, Reviewing, Testing. Reviewing and Testing are never reported; only their outcome is.
_Avoid_: Active state

**Dev done**:
Status Ready for review: the developer has finished and the ticket awaits peer review and QA.
_Avoid_: Complete, finished

**Passed review**:
A ticket advancing to Ready For Test or Ready For Production. The ticket passed review or QA; it is not the user working on it.
_Avoid_: Approved, signed off

**Needs changes**:
A ticket sent from Testing or Reviewing back to Backlog, which the user must revisit today.
_Avoid_: Rejected, failed

**Non-ticket work**:
Feature-branch commits that carry no ticket key.
_Avoid_: Misc, other
