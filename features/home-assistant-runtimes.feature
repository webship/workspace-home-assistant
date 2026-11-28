Feature: A Home Assistant app on Docker Compose, Podman and Kubernetes
  The builder builds on DDEV by default, and with --runtime on Docker Compose, Podman or a Kubernetes cluster. An app
  built there has the row a DDEV project has: its state, its own address and the runtime's menu, and Home Assistant's
  own server serves it, from its official image.

  # Each scenario drives a real app of that runtime, built with cmd-home-assistant-project.sh --runtime: the first
  # running one the workspace holds. Without one it is skipped, with the reason. In the plugin's CI the Docker Compose
  # app is the one the manifest's featuresSite builds: ci-home-assistant.

  @needs-runtime-docker @needs-platform-homeassistant
  Scenario: A Home Assistant app built on Docker Compose runs at its own address, with the DOCKER menu
    Given I am on the folder of the "docker" site
     Then the row of the "docker" site should show "Running"
      And the row of the "docker" site should link to the address of its runtime
      And the address of the "docker" site should answer
      And the row of the "docker" site should carry the "DOCKER" menu and no DDEV menu

  # The sign-in page is drawn in the browser by Home Assistant's own frontend, which its server serves: its form
  # (ha-auth-flow) and the form's first button, "Log in".
  @needs-runtime-docker @needs-platform-homeassistant
  Scenario: The app on Docker Compose is Home Assistant's own: its sign-in page
    Given I am on the folder of the "docker" site
     When I open "/" on the "docker" site
     Then "ha-auth-flow ha-button" should contain text "Log in" within 60 seconds

  @needs-runtime-podman @needs-platform-homeassistant
  Scenario: A Home Assistant app built on Podman runs at its own address, with the PODMAN menu
    Given I am on the folder of the "podman" site
     Then the row of the "podman" site should show "Running"
      And the row of the "podman" site should link to the address of its runtime
      And the address of the "podman" site should answer
      And the row of the "podman" site should carry the "PODMAN" menu and no DDEV menu

  @needs-runtime-podman @needs-platform-homeassistant
  Scenario: The app on Podman is Home Assistant's own: its sign-in page
    Given I am on the folder of the "podman" site
     When I open "/" on the "podman" site
     Then "ha-auth-flow ha-button" should contain text "Log in" within 60 seconds

  @needs-runtime-kubernetes @needs-platform-homeassistant
  Scenario: A Home Assistant app built on Kubernetes runs at the address of its node, with the K8S menu
    Given I am on the folder of the "kubernetes" site
     Then the row of the "kubernetes" site should show "Running"
      And the row of the "kubernetes" site should link to the address of its runtime
      And the address of the "kubernetes" site should answer
      And the row of the "kubernetes" site should carry the "K8S" menu and no DDEV menu

  @needs-runtime-kubernetes @needs-platform-homeassistant
  Scenario: The app on Kubernetes is Home Assistant's own: its sign-in page
    Given I am on the folder of the "kubernetes" site
     When I open "/" on the "kubernetes" site
     Then "ha-auth-flow ha-button" should contain text "Log in" within 60 seconds
