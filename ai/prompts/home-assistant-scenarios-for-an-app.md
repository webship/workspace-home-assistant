Write webship-js scenarios for a Home Assistant app that is already built: its devices, its helpers and automations, its notifications and its API.

The launch command below is for Claude Code, the default; the text between the triple quotes can be given to another AI CLI as it is.

```
claude --permission-mode bypassPermissions """
Write webship-js scenarios for the Home Assistant app <name> in this sites folder: <what to cover>
# ~/workspace/<dev|test|sandboxes|demos> · https://<name>.ddev.site · container-based (DDEV by default)
# the phrases: the skill home-assistant-scenarios; every phrase the suite has: bash cmd-tools-testing.sh <name> --list-steps
# before writing: the book Automated Functional Testing Recipes (its README.md, then ch27-testing-spa.md and ch34-advanced-selectors.md), from .claude/automated-functional-testing-recipes/ in the project, ~/.claude/automated-functional-testing-recipes/ or https://github.com/webship/webship-js-ai-agent/tree/2.0.x/automated-functional-testing-recipes

1. Open the app at https://<name>.ddev.site and its pages, signed in as the owner
2. Write tests/features/<topic>.feature: its devices by the names the app shows, its helpers and automations, its notifications and activity, its API
3. Name what a scenario makes "Webship test …", delete it before the scenario ends, and leave every device as it was
4. On an app of 2026.5.4, a scenario that opens its pages carries @js-warn and a comment saying why
5. bash cmd-tools-testing.sh <name> --run --path tests/features/<topic>.feature, until it passes twice in a row

Report the scenarios, what they check, and the runs.
"""
```
