Feature: Notifications and the activity
  A notification made through the API, read and dismissed in the drawer; a switch's changes read in the activity, by
  who made them.

  Background:
    Given I am signed in to the smart home as "admin"

  Scenario: A notification is shown, then dismissed
    When I make the notification "Webship test notice"
    Then the smart home's notifications should show "Webship test notice"
    When I dismiss the smart home's notification "Webship test notice"
    Then the smart home's notifications should not show "Webship test notice"

  Scenario: A switch's changes show in the activity
    When I turn "Decorative Lights" off
    Then the activity should show "Decorative Lights" changed to "Off" by "Webship admin"
    When I turn "Decorative Lights" on
    Then the activity should show "Decorative Lights" changed to "On"
