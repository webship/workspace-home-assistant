#!/usr/bin/env bash

argparse "$@" <<ARGEOF || exit 1
parser.add_argument('PROJECT_NAME',
                    help='The name of the project: its folder, and its project on the container runtime.')
parser.add_argument('--release',
                    dest='RELEASE',
                    default='2026.11.3',
                    choices=['2026.11.3', '2026.5.4'],
                    help='The release of Home Assistant to run: 2026.11.3 (the default, the latest) or 2026.5.4 (six months before it), each from its official image pinned by digest.')
parser.add_argument('--runtime',
                    dest='RUNTIME',
                    default="_none_",
                    choices=['ddev', 'docker', 'podman', 'kubernetes'],
                    help='The container runtime to build on: ddev (the default, or container.runtime of settings.yml), docker (Docker Compose), podman or kubernetes.')
parser.add_argument('-i', '--install',
                    action='store_true',
                    default=False,
                    help="Start the app (its first start writes its configuration, with the demo as the plugin's settings say) and check that it serves its pages at its address: https://<name>.ddev.site on DDEV, a port of this machine on Docker Compose and Podman, a port of the node on Kubernetes.")
parser.add_argument('-a', '--add-users',
                    action='store_true',
                    default=False,
                    help="Make its owner too, through the app's own onboarding: \"admin\" with the workspace's password, which is never printed, and analytics as the plugin's settings say (cmd-tools-add-users.sh <name> homeassistant does it later).")
parser.add_argument('-l', '--launch',
                    action='store_true',
                    default=False,
                    help='Open the app in a browser when it is ready.')
ARGEOF
