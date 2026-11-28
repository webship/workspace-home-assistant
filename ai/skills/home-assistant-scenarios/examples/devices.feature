Feature: Devices
  The demo's devices: a light turned on and off from its details, a light toggled from its tile on the page of the
  Lights summary, a lock read in its details. Each one is left as the scenario found it.

  Background:
    Given I am signed in to the smart home as "admin"

  Scenario: A light turned on and off again from its details
    When I turn "Bed Light" on
    Then "Bed Light" should be on
    And the device "Bed Light" should show "Brightness"
    When I close the device's details
    And I turn "Bed Light" off
    Then "Bed Light" should be off
    And I close the device's details

  Scenario: A light toggled from its tile on the page of the Lights summary
    Given I turn "Kitchen Lights" off
    When I open the "Lights" summary
    Then the tile of "Kitchen Lights" should say "Off"
    When I toggle the tile of "Kitchen Lights"
    Then "Kitchen Lights" should be on

  Scenario: A lock shows its state in its details
    When I open the device "Front Door"
    Then the device "Front Door" should show "Locked"
    And I close the device's details
