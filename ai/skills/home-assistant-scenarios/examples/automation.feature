Feature: Automations
  An automation of the scenario's own, made from YAML: run by a helper it watches, it turns a light on; its run is read
  in its row and in the activity, and it is deleted with its helper. The helper is turned off before it is deleted: a
  helper made again under the same name takes back the last state its name had.

  Background:
    Given I am signed in to the smart home as "admin"

  Scenario: An automation turns a light on when a helper turns on
    Given I create the toggle helper "Webship test trigger"
    And I turn "Webship test trigger" off
    And I turn "Bed Light" off
    When I create the automation "Webship test lights" with this YAML:
      """
      triggers:
        - trigger: state
          entity_id: input_boolean.webship_test_trigger
          to: "on"
      actions:
        - action: light.turn_on
          target:
            entity_id: light.bed_light
      """
    Then the automations should list "Webship test lights"
    When I turn "Webship test trigger" on
    Then "Bed Light" should be on
    And the automation "Webship test lights" should have run
    And the activity should show "Bed Light" changed to "On" by "automation: Webship test lights"
    When I delete the automation "Webship test lights"
    Then the automations should not list "Webship test lights"
    And I turn "Webship test trigger" off
    And I delete the helper "Webship test trigger"
    And I turn "Bed Light" off
