---
name: remember
description: Save a rule for this project in your own words, with who said it, when and why. Only when the user types /precedent:remember.
argument-hint: <the rule in your own words, with the reason>
disable-model-invocation: true
---
The user wants this kept as a rule of this project, in their own words:

$ARGUMENTS

A hook of this plugin has normally done this already, in code, when the command was typed: its result is in a
message tagged `[precedent]` in this turn that starts with "/precedent:remember was carried out". If that message
is there, show the user its result as it is (ids and wording unchanged) and run nothing.

Only if there is no such message, save it with one command, their words unchanged and in quotes:

    precedent remember "<their words>"

Then reply in two lines at most: what was saved, where it applies and how it is enforced. If their words
clearly name a folder, an end (a branch, a date) or a reason that the saved record does not show, complete it
with `precedent record --id <id> ...`; otherwise leave it as saved.
