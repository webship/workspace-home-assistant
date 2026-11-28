#!/usr/bin/env bash

# workspace-name: Home Assistant (home automation)

# Installed by the Home Assistant plugin (plugins.sh --install home-assistant); __WORKSPACE__ is the workspace it was
# installed into.
#
# Run Home Assistant, the open-source home automation platform, from its official image pinned by digest (2026.11.3,
# or 2026.5.4 with --release) in a container of its own, its configuration in the project's config/ folder, as the
# project's user. With --install the app is started (its first start writes its configuration, with the demo
# integration as the plugin's settings say); with --add-users its owner is made through the app's own onboarding. The
# workspace is container-based (DDEV by default, at https://<name>.ddev.site); --runtime docker, podman or kubernetes
# builds it on Docker Compose, Podman or a Kubernetes cluster instead, at the address that runtime gives.

# Bootstrap.
# Find the workspace tooling from this script, so a fresh clone needs no setup.
WORKSPACE_SCRIPTS="${WORKSPACE_SCRIPTS:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../core/scripts" && pwd)}";
source ${WORKSPACE_SCRIPTS}/bootstrap.sh || exit 1 ;

# Load workspace settings.
eval $(parse_yaml ${WORKSPACE_CONFIG}/workspace.__WORKSPACE__.settings.yml);

# Distribution.
distribution_name="homeassistant";
distribution_title="Home Assistant";
distribution_webroot="config";

ARGPARSE_DESCRIPTION="Build a ${distribution_title} app in __WORKSPACE__"
# The args file comes with the plugin: core/scripts/plugins/home-assistant/ is where plugins.sh --install puts it.
source ${WORKSPACE_SCRIPTS}/plugins/home-assistant/args/arg-home-assistant.sh || exit 1 ;

shift $#;

homeassistant_build ;
