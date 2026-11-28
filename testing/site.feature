Feature: The Home Assistant app of this project
  Its owner signs in through the sign-in form and out again, a light of the demo is turned on and off from its details,
  and the app's API switches another one and reads it back. Each light is left as the scenario found it. The lights are
  the demo integration's (demo: "on" in the plugin's settings, the default). Written by the Home Assistant plugin's
  testing setup as a first feature; make it this app's own.

  # Home Assistant 2026.5.4 raises "Transition was skipped. New ViewTransition started" in the browser when a page
  # opens while the one before it still draws its view transition, an error of its own: these scenarios report it and
  # do not fail on it (@js-warn). 2026.11.3 raises none; on an app of it the tags can go.
  @js-warn
  Scenario: The owner signs in through the form, and out again
    When I sign in to the smart home as "admin"
    Then I should be signed in to the smart home
    When I sign out of the smart home
    Then I should be signed out of the smart home

  @js-warn
  Scenario: A light of the demo turned on and off from its details
    Given I am signed in to the smart home as "admin"
    When I turn "Bed Light" on
    Then "Bed Light" should be on
    And the device "Bed Light" should show "Brightness"
    When I close the device's details
    And I turn "Bed Light" off
    Then "Bed Light" should be off
    And I close the device's details

  Scenario: The app's API switches a light and reads it back
    Given I am signed in to the smart home's API as "admin"
    When I call the service "light.turn_off" on "light.office_rgbw_lights"
    Then the entity "light.office_rgbw_lights" should be "off"
    When I call the service "light.turn_on" on "light.office_rgbw_lights"
    Then the entity "light.office_rgbw_lights" should be "on"
