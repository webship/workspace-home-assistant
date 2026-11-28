---
name: home-assistant-scenarios
description: The phrases of the Home Assistant step pack (@webship-js/home-assistant-steps) for webship-js scenarios of a Home Assistant app built in the container-based Webship Workspace (DDEV by default) with cmd-home-assistant-project.sh — signing in to the smart home through its form, devices turned on and off from their details and their tiles, the details of a lock or a cover, toggle helpers and automations made from YAML, notifications and the activity, and the app's REST API, with the traps of the two lines, 2026.11 and 2026.5. Use when writing or fixing scenarios for such an app.
---

# Scenarios for a Home Assistant app

A Home Assistant app draws every page in the browser from web components with their own shadow DOM: the steps find a
device by the name the app shows for it, open its details as the app's own cards do, and wait for the app's own state
of it, never for a fixed time. The app's REST API is reached with a token of the owner's, with no browser. The
workspace is container-based (DDEV by default).

## The book

For any automated functional testing in this work (a Gherkin feature, a step definition, choosing a
step, a test run and its failures), read the book *Automated Functional Testing Recipes* first.

- **Where.** Use the first that exists: `.claude/automated-functional-testing-recipes/` in the project,
  `~/.claude/automated-functional-testing-recipes/` (installed by webship/webship-js-ai-agent,
  webship/webship-js-skills or webship/ai-agents), or
  https://github.com/webship/webship-js-ai-agent/tree/2.0.x/automated-functional-testing-recipes
- **How.** Its `README.md` first, then the chapter that matches the task (one file per chapter,
  named by its subject), not the single complete file.
- **Which wins.** The installed webship-js package and the step pack are the source of truth for
  step phrasing. When they differ from the book, follow them and say so.
- **For Home Assistant.** Start with `ch27-testing-spa.md` (pages drawn in the browser),
  `ch34-advanced-selectors.md` (web components and their shadow DOM), `ch11-api-testing-recipes.md` (the app's REST
  API) and `ch44-javascript-and-friendly-errors.md` (an error of the app's own pages, reported and not failed on).

## Setting it up

`bash cmd-tools-testing.sh <app>` in the app's sites folder adds webship-js, the pack, the account `admin` (its
password from `HA_ADMIN_PASSWORD`), the app's address and a first feature.
`bash cmd-tools-testing.sh <app> --list-steps` lists every phrase.

## The phrases

Signing in:

- `When I sign in to the smart home as "admin"`: the sign-in form, as a person fills it.
- `Given I am signed in to the smart home as "admin"`: with the tokens of the first sign-in of the run, faster, for
  every other scenario.
- `When I sign out of the smart home`, `Then I should be signed out of the smart home`,
  `Then I should be signed in to the smart home`.
- `When I sign in to the smart home as "admin" with a wrong password`, then
  `Then the sign-in form should say "Invalid username or password"`.

Devices:

- `When I turn "Bed Light" on` (or off): from the device's details, waited for in the app's own state.
- `Then "Bed Light" should be on` (or off): the app's own state of it.
- `When I open the device "Front Door"`, `Then the device "Front Door" should show "Locked"`,
  `When I close the device's details`.
- `When I open the "Lights" summary`, `Then the tile of "Kitchen Lights" should say "Off"`,
  `When I toggle the tile of "Kitchen Lights"`.

Helpers and automations:

- `When I create the toggle helper "Webship test switch"`, `Then the helpers should list "Webship test switch"`,
  `When I delete the helper "Webship test switch"`, `Then the helpers should not list "Webship test switch"`.
- `When I create the automation "Webship test lights" with this YAML:` and the YAML of its triggers and actions as a
  doc string, `Then the automations should list "Webship test lights"`,
  `Then the automation "Webship test lights" should have run`, `When I delete the automation "Webship test lights"`.

Notifications and the activity:

- `When I make the notification "Webship test notice"`: through the app's API.
- `Then the smart home's notifications should show "Webship test notice"`,
  `When I dismiss the smart home's notification "Webship test notice"`,
  `Then the smart home's notifications should not show "Webship test notice"`.
- `Then the activity should show "Decorative Lights" changed to "Off" by "Webship admin"`: who made a change, the
  owner by its name or an automation by its own.

The API, with no browser:

- `Given I am signed in to the smart home's API as "admin"`.
- `When I call the service "light.turn_off" on "light.office_rgbw_lights"`: a service by its domain and its name, an
  entity by its id.
- `Then the entity "light.office_rgbw_lights" should be "off"`.

## The traps

- A device is named by the name the app shows for it ("Bed Light"); an entity of the API by its id
  ("light.bed_light"). Two devices of one name make the steps refuse.
- A helper made again under the name of one deleted takes back the last state that name had: turn a helper off
  before deleting it, and after making it when a scenario needs it off.
- A wrong password leaves a notification, "Login attempt failed": a scenario that types one dismisses it.
- On Home Assistant 2026.5.4 the pages raise "Transition was skipped. New ViewTransition started" when a page opens
  while the one before it still draws its view transition, an error of their own: a scenario that opens its pages
  carries `@js-warn` with a comment saying why. 2026.11.3 raises none.
- 2026.5.4 asks to name an automation in a dialog when it is saved; the step answers it. 2026.11.3 saves at once.
- The demo's devices come with `demo: "on"` in the plugin's settings (the default): an app without them has only the
  devices added to it.
- What a scenario makes is test content: helpers, automations and notifications named "Webship test …", deleted
  before the scenario ends; every device of the demo is left as the scenario found it.

## Examples

- `examples/sign-in.feature`: the sign-in form, a wrong password and its notification, the sign-out.
- `examples/devices.feature`: a light turned on and off from its details, a light toggled from its tile, a lock read
  in its details.
- `examples/automation.feature`: a toggle helper, and an automation made from YAML that turns a light on when the
  helper turns on, read in its row and in the activity, then deleted with its helper.
- `examples/notifications.feature`: a notification made, read and dismissed; a switch's changes read in the activity.
- `examples/api.feature`: a light switched through a service and read back, a lock's and a cover's states.

Run one with `bash cmd-tools-testing.sh <app> --run --path tests/features/devices.feature`.
