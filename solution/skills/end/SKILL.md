---
name: end
description: End a rule of this project that no longer applies; it stays in the record as history. Only when the user types /precedent:end.
argument-hint: <id> [why it no longer applies]
disable-model-invocation: true
---
The user says this rule no longer applies: $ARGUMENTS

A hook of this plugin has normally done this already, in code, when the command was typed: its result is in a
message tagged `[precedent]` in this turn that starts with "/precedent:end was carried out". If that message
is there, show the user its result as it is (ids and wording unchanged) and run nothing.

Only if there is no such message, run one command (`precedent rules` lists the ids) and show its output:

    precedent end <id> --reason "<why it no longer applies, in their words>"
