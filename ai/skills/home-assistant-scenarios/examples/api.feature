Feature: The API
  The REST API with a token, no browser: a light switched by a service and read back, a lock's and a cover's states.

  Background:
    Given I am signed in to the smart home's API as "admin"

  Scenario: A light switched through a service, and read back
    When I call the service "light.turn_off" on "light.office_rgbw_lights"
    Then the entity "light.office_rgbw_lights" should be "off"
    When I call the service "light.turn_on" on "light.office_rgbw_lights"
    Then the entity "light.office_rgbw_lights" should be "on"

  Scenario: The states of a lock and a cover
    Then the entity "lock.front_door" should be "locked"
    And the entity "cover.kitchen_window" should be "closed"
