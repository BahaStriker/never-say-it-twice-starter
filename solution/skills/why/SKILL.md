---
name: why
description: Show which rules apply to a file or folder of this project, and where each came from. Only when the user types /precedent:why.
argument-hint: <path>
disable-model-invocation: true
---
The user wants to know which rules apply to: $ARGUMENTS

A hook of this plugin has normally done this already, in code, when the command was typed: its result is in a
message tagged `[precedent]` in this turn that starts with "/precedent:why was carried out". If that message
is there, show the user its result as it is (ids and wording unchanged) and run nothing.

Only if there is no such message, run one command and show its output:

    precedent why <path>
