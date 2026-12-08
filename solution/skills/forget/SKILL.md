---
name: forget
description: Delete a rule from this project's record, as if it had never been kept. Only when the user types /precedent:forget.
argument-hint: <id>
disable-model-invocation: true
---
The user wants this rule deleted from the record: $ARGUMENTS

A hook of this plugin has normally done this already, in code, when the command was typed: its result is in a
message tagged `[precedent]` in this turn that starts with "/precedent:forget was carried out". If that message
is there, show the user its result as it is (ids and wording unchanged) and run nothing.

Only if there is no such message, run one command (`precedent rules` lists the ids) and show its output:

    precedent forget <id>
