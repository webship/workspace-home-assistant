Feature: The Home Assistant plugin on the dashboard
  Once the plugin is activated and installed, the sites folders offer the Home Assistant builder, each AI folder lists
  the items of its kind the plugin ships, and the Plugins page lists the plugin with what it ships.

  # Settings lists every plugin that was added; the package and what the plugin ships are on its own page.
  Scenario: Settings lists the plugin, and its own page names its package and what it ships
    Given I am on "/settings"
     Then I should see "Home Assistant"
     When I go to "/settings/plugin/home-assistant"
     Then I should see "@webship.co/workspace-home-assistant"
      And I should see "cmd-home-assistant-project.sh"
      And I should see "home-assistant-app-builder"

  Scenario: A sites folder offers the Home Assistant builder
    Given I am on "/dev"
     Then "option[value='cmd-home-assistant-project.sh']" should be attached

  # The AI folders are searched by name: with every plugin on, a folder lists more than one page of items.
  Scenario: The AI Agents folder lists the agents the plugin ships
    Given I am on "/ai-agents?q=home-assistant-"
     Then I should see "home-assistant-app-builder"
      And I should see "home-assistant-tester"

  Scenario: The AI Skills folder lists the skill the plugin ships
    Given I am on "/ai-skills?q=home-assistant-scenarios"
     Then I should see "home-assistant-scenarios"

  Scenario: The AI Commands folder lists the command the plugin ships
    Given I am on "/ai-commands?q=home-assistant-test"
     Then I should see "home-assistant-test"

  Scenario: The AI Prompts folder lists the prompts the plugin ships
    Given I am on "/ai-prompts?q=home-assistant-"
     Then I should see "home-assistant-build-and-test"
      And I should see "home-assistant-scenarios-for-an-app"
