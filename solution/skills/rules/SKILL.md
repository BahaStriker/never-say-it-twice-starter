---
name: rules
description: Show the rules of this project that are in force, who said each and why, and how each is enforced. Only when the user types /precedent:rules.
disable-model-invocation: true
---
The user wants to see what is in force in this project.

A hook of this plugin has normally done this already, in code, when the command was typed: its result is in a
message tagged `[precedent]` in this turn that starts with "/precedent:rules was carried out". If that message
is there, show the user its result as it is (ids and wording unchanged) and run nothing.

Only if there is no such message, run one command and show its output:

    precedent rules
