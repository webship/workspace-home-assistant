#!/usr/bin/env bash

# Home Assistant for the Webship Workspace: run Home Assistant, the open-source home automation platform, from its
# official image pinned by digest in a container of its own, its configuration in the project's config/ folder; do its
# first run (its onboarding, with the owner from the plugin's users list); back it up and restore it with Home
# Assistant's own backups; and wire the Home Assistant step pack into the testing setup of that app.
#
# Placed by `plugins.sh --install home-assistant` in core/scripts/plugins/home-assistant/functions/, where bootstrap
# sources it after the core's own functions. Everything runs in containers, never on the host: what the builder asks
# of the app (its onboarding, its restart, its backups and their restore) runs in the app's own container, with the
# image's own Python (home-assistant-app.py, beside this folder).
#
# The configuration is the project's: <project>/config is the app's configuration folder (/config in Home Assistant's
# own docs; /var/www/html/config in its container, on every runtime). The row's Backup, which archives the project's
# folder, holds it: configuration.yaml, .storage/ (its accounts, its devices, its dashboards) and the recorder's SQLite
# database with the -wal and -shm the app has open. The archive's database files are the live ones, taken as they were
# mid-write. So the plugin declares the core's database hook (webship/workspace#937, core 1.0.42):
# homeassistant_export_db writes one of Home Assistant's own backups beside the archive (the whole of config/, the
# recorder's database taken while the recorder holds its writes), and homeassistant_import_db restores one through
# Home Assistant's own restore, after checking it; a Restore from the backups list takes that backup over the archive's
# files.
#
# The app runs as the project's user without the image's own supervisor (s6): the builder's serve.sh runs it from its
# configuration folder, and starts it again when it asks for a restart (exit code 100), as s6 does. Its restart from
# its settings and the restore of a backup (it restarts to restore it) need that, on every runtime.
#
# The runtimes:
#   - DDEV (the default): a generic project whose web container keeps the mail catcher; the app is a service of the
#     project (.ddev/docker-compose.home-assistant.yaml), which a crash brings back (restart: on-failure), and the
#     router sends the project's address to it.
#   - Docker Compose, Podman and Kubernetes (--runtime docker, podman, kubernetes): the core's runtime layer
#     (webship/workspace#694, #841): the app's image as the stack (rt_stack image), without its s6 (ENTRYPOINT []), the
#     app as the web container's own server (rt_serve: serve.sh), run as the host user.
# Lando and Docksal are not proven for it yet: asked for one, the builder says so and changes nothing.
#
# The names the core's tools look for:
#   set_homeassistant_users          the owner                              (cmd-tools-add-users.sh <project> homeassistant)
#   add_homeassistant_users          make it through the app's onboarding    (the same tool, and --add-users)
#   cancel_homeassistant_users       says that the owner stays               (cmd-tools-cancel-users.sh <project> homeassistant)
#   testing_configure_homeassistant  the step pack in the testing stack      (cmd-tools-testing.sh <project>)
#   homeassistant_is_project, homeassistant_export_db, homeassistant_import_db, homeassistant_db_extension
#                                    the database hook                      (the row's Backup and Restore)

# The step pack an app is tested with, the release line it is required at, and the webship-js it needs.
readonly HOME_ASSISTANT_STEPS_PACKAGE='@webship-js/home-assistant-steps';
readonly HOME_ASSISTANT_STEPS_VERSION='^2.0.0';
readonly HOME_ASSISTANT_WEBSHIP_JS_VERSION='^2.0.20';

# The releases the builder runs, each from its official image, pinned by digest, by its whole name (Podman resolves no
# short name without a terminal to ask at): the latest, the default, and one of six months before it.
readonly HOME_ASSISTANT_RELEASE='2026.11.3';
readonly HOME_ASSISTANT_RELEASES='2026.11.3 2026.5.4';
readonly HOME_ASSISTANT_IMAGE_2026_11_3='ghcr.io/home-assistant/home-assistant@sha256:24e541ddae5818bf8eb27898b9ba00d0c344a655aa5097e9e9bd4b19356be847';
readonly HOME_ASSISTANT_IMAGE_2026_5_4='ghcr.io/home-assistant/home-assistant@sha256:ceb1202133a5a036e8b03e20a10eb113186cc2f871968323c6fc6c3fc4205716';

# The port the app listens on in its container, the project's folder of its configuration, the builder's own folder,
# and where a container of the app has the project, on every runtime.
readonly HOME_ASSISTANT_PORT='8123';
readonly HOME_ASSISTANT_CONFIG='config';
readonly HOME_ASSISTANT_OWN='.webship-home-assistant';
readonly HOME_ASSISTANT_IN='/var/www/html';

# The extension of the plugin's own dumps: one of Home Assistant's own backups, a tar.
readonly HOME_ASSISTANT_DB_EXTENSION='.tar';

# The runtimes an app is built on.
readonly HOME_ASSISTANT_RUNTIMES='ddev docker podman kubernetes';

# The owner, the account a scenario signs in as: the onboarding makes it, the app's first account, which can be neither
# removed nor kept from signing in. Accounts are configuration, made once on the app; a test suite never creates or
# deletes one.
function set_homeassistant_users() {
  users=(admin);
  user_admin_name='admin' ; user_admin_mail='' ; user_admin_password='dD.123123ddd' ; user_admin_role='owner' ;
  user_admin_full_name='Webship admin' ;
}

# The image of a release, pinned by digest; nothing for a release the builder does not run.
function homeassistant_image() {
  case "${1:-}" in
    2026.11.3) echo "${HOME_ASSISTANT_IMAGE_2026_11_3}" ;;
    2026.5.4) echo "${HOME_ASSISTANT_IMAGE_2026_5_4}" ;;
    *) return 1 ;;
  esac
}

# The release of the app in this folder, as the builder wrote it.
function homeassistant_release() {
  local release ;
  release="$(cat "${1:-.}/${HOME_ASSISTANT_OWN}/release" 2> /dev/null)" ;
  echo "${release:-${HOME_ASSISTANT_RELEASE}}" ;
}

# The plugin's own settings (core/config/plugin.home-assistant.settings.yml): whether an app it makes has the demo
# integration ("on" by default) and Home Assistant's analytics ("off" by default).
function homeassistant_setting() {
  local key="$1" default="$2" file="${WORKSPACE_CONFIG:-}/plugin.home-assistant.settings.yml" value="" ;
  [ -f "${file}" ] && value="$(sed -n "s/^[[:space:]]*${key}:[[:space:]]*[\"']\{0,1\}\([A-Za-z]*\)[\"']\{0,1\}[[:space:]]*\(#.*\)\{0,1\}$/\1/p" "${file}" | head -1)" ;
  echo "${value:-${default}}" ;
}

# The runtime of the project in this folder, or of a new build (--runtime, else the workspace's setting, else DDEV).
function homeassistant_runtime() {
  if declare -f runtime_of > /dev/null ; then runtime_of ; else echo 'ddev' ; fi
}

# The address of the app in this folder, as its runtime gives it. Asked after `ddev config`.
function homeassistant_url() {
  if declare -f rt_url > /dev/null ; then rt_url ; else echo "https://${PROJECT_NAME}.ddev.site" ; fi
}

# Is this folder a project of the Home Assistant builder? On DDEV it leaves .ddev/config.home-assistant.yaml in it; on
# another runtime it claims the project (`platform: homeassistant` in the x-webship block).
function homeassistant_is_project() {
  local project_path="$1";
  [ -f "${project_path}/.ddev/config.home-assistant.yaml" ] && return 0 ;
  declare -f rt_is_platform > /dev/null && rt_is_platform "${project_path}" homeassistant ;
}

# The service the app runs in: on DDEV its own, on another runtime the web container.
function homeassistant_service() {
  if [ "$(homeassistant_runtime)" = 'ddev' ] ; then echo 'home-assistant' ; else echo 'web' ; fi
}

# A command in the app's container, from the project's folder there, its input passed on.
function homeassistant_exec() {
  ddev exec -s "$(homeassistant_service)" -d "${HOME_ASSISTANT_IN}" "$@" ;
}

# The plugin's script, run in the app's container with the image's own Python: the plugin's current copy goes into the
# project's own folder first (the container has the project, not the workspace's tooling). Run in the project's folder.
function homeassistant_py() {
  local script='home-assistant-app.py' from ;
  from="${WORKSPACE_SCRIPTS}/plugins/home-assistant/${script}" ;
  if [ -f "${from}" ] ; then
    mkdir -p -m 700 "${HOME_ASSISTANT_OWN}" && cp "${from}" "${HOME_ASSISTANT_OWN}/${script}" || return 1 ;
  fi
  if [ ! -f "${HOME_ASSISTANT_OWN}/${script}" ] ; then
    echo "${script} is not in ${from%/*}: install the plugin (plugins.sh --install home-assistant)." >&2 ;
    return 1 ;
  fi
  homeassistant_exec python3 -I "${HOME_ASSISTANT_IN}/${HOME_ASSISTANT_OWN}/${script}" "$@" ;
}

# The owner, as the app's script reads it on its input: from the environment of one python3, never on a command line,
# never printed. With the plugin's settings for the onboarding (analytics) and for the checks (the demo's devices).
function homeassistant_account() {
  set_homeassistant_users ;
  HOME_ASSISTANT_SETUP_PASSWORD="${user_admin_password}" python3 -c 'import json, os, sys; print(json.dumps({"username": sys.argv[1], "password": os.environ["HOME_ASSISTANT_SETUP_PASSWORD"], "name": sys.argv[2], "analytics": sys.argv[3] == "on", "demo": sys.argv[4] == "on"}))' \
    "${user_admin_name}" "${user_admin_full_name}" "$(homeassistant_setting analytics off)" "$(homeassistant_demo)" ;
}

# Has the app in this folder the demo integration? As its builder wrote its configuration (the settings may have
# changed since).
function homeassistant_demo() {
  if grep -qs '^demo:' "${HOME_ASSISTANT_CONFIG}/configuration.yaml" || grep -qs '^demo:' "${HOME_ASSISTANT_OWN}/configuration.yaml" ; then echo on ; else echo off ; fi
}

# One of the app's ways in (home-assistant-app.py <what>), the owner on its input.
function homeassistant_ask() {
  homeassistant_account | homeassistant_py "$@" ;
}

# Wait until the app serves its pages, asked in its container.
function homeassistant_wait() {
  local attempt code ;
  for attempt in $(seq 1 150) ; do
    code="$(homeassistant_exec "curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:${HOME_ASSISTANT_PORT}/manifest.json" < /dev/null 2> /dev/null | tr -d '\r' | grep -o '[0-9][0-9][0-9]' | tail -1)" ;
    [ "${code}" = 200 ] && return 0 ;
    sleep 2 ;
  done
  echo "The app does not serve its pages at http://127.0.0.1:${HOME_ASSISTANT_PORT}/ in its container." ;
  return 1 ;
}

# Is the app of the project in this folder running? Its container answers.
function homeassistant_running() {
  homeassistant_exec true < /dev/null > /dev/null 2>&1 ;
}

# The builder's own folder in the project (only you can read it): the release it runs, the app's serve.sh, its script,
# and its additions to the app's configuration, which serve.sh puts after Home Assistant's own at its first start:
#   - on DDEV, the project's address through DDEV's router, which says who asked (X-Forwarded-For) and which Home
#     Assistant refuses from a proxy it does not trust (400): the container networks' addresses are trusted. Home
#     Assistant 2026.11 and later take these lines into a store of their own, on trial: the onboarding keeps them there
#     (home-assistant-app.py http). The other runtimes have no router in front of the app;
#   - the demo integration, as the plugin's settings say (on by default): lights, switches, sensors, a lock and more,
#     without hardware.
function homeassistant_write_own() {
  local project_path="$1" release="$2" runtime="${3:-ddev}" from="${WORKSPACE_SCRIPTS}/plugins/home-assistant" script demo ;
  mkdir -p -m 700 "${project_path}/${HOME_ASSISTANT_OWN}" || return 1 ;
  echo "${release}" > "${project_path}/${HOME_ASSISTANT_OWN}/release" || return 1 ;
  for script in home-assistant-serve.sh home-assistant-app.py ; do
    if [ ! -f "${from}/${script}" ] ; then
      echo "${script} is not in ${from}: install the plugin (plugins.sh --install home-assistant)." ;
      return 1 ;
    fi
  done
  cp "${from}/home-assistant-serve.sh" "${project_path}/${HOME_ASSISTANT_OWN}/serve.sh" || return 1 ;
  cp "${from}/home-assistant-app.py" "${project_path}/${HOME_ASSISTANT_OWN}/home-assistant-app.py" || return 1 ;
  demo="$(homeassistant_setting demo on)" ;
  {
    if [ "${runtime}" = ddev ] ; then
      printf '\n# Added by the Home Assistant builder of the Webship Workspace at the app'"'"'s first start: the project'"'"'s address\n' ;
      printf '# through DDEV'"'"'s router, which says who asked (X-Forwarded-For): the app takes it from the container networks.\n' ;
      printf 'http:\n  use_x_forwarded_for: true\n  trusted_proxies:\n' ;
      printf '    - 127.0.0.1\n    - "::1"\n    - 10.0.0.0/8\n    - 172.16.0.0/12\n    - 192.168.0.0/16\n' ;
    fi
    if [ "${demo}" = on ] ; then
      printf '\n# Added by the Home Assistant builder of the Webship Workspace at the app'"'"'s first start: the demo integration\n' ;
      printf '# (lights, switches, sensors, a lock and more, without hardware; demo: "on" in the plugin'"'"'s settings).\ndemo:\n' ;
    fi
  } > "${project_path}/${HOME_ASSISTANT_OWN}/configuration.yaml" || return 1 ;
}

# What DDEV is told: the app's service (the plugin's docker-compose.home-assistant.yaml), its image in .env, and the
# mark that makes it a project of this builder.
function homeassistant_write_ddev_config() {
  local project_path="$1" image="$2" release="$3" from="${WORKSPACE_SCRIPTS}/plugins/home-assistant" ;
  if [ ! -f "${from}/docker-compose.home-assistant.yaml" ] ; then
    echo "docker-compose.home-assistant.yaml is not in ${from}: install the plugin (plugins.sh --install home-assistant)." ;
    return 1 ;
  fi
  mkdir -p "${project_path}/.ddev" || return 1 ;
  cp "${from}/docker-compose.home-assistant.yaml" "${project_path}/.ddev/docker-compose.home-assistant.yaml" || return 1 ;
  printf 'HOME_ASSISTANT_IMAGE=%s\n' "${image}" > "${project_path}/.ddev/.env" || return 1 ;
  cat > "${project_path}/.ddev/config.home-assistant.yaml" <<YAMLEOF
# A Home Assistant app in this project (Home Assistant ${release}): its service (docker-compose.home-assistant.yaml),
# its image in .env, its configuration in ../${HOME_ASSISTANT_CONFIG}/. Written by the Home Assistant builder of the
# workspace; build again rather than editing by hand.
YAMLEOF
}

# The command the web container runs on another runtime: the builder's serve.sh, from the project's folder.
function homeassistant_serve_line() {
  echo "export TZ=Etc/UTC && exec sh ${HOME_ASSISTANT_IN}/${HOME_ASSISTANT_OWN}/serve.sh" ;
}

# On another runtime than DDEV: the plugin's claim, the app's image as the stack, and the app as the web container's
# own server.
function homeassistant_runtime_config() {
  local image="$1" ;
  rt_claim homeassistant || return 1 ;
  rt_stack image "${image}" || return 1 ;
  # The image starts through s6 (/init), which would start Home Assistant as root beside the runtime's start: the
  # runtime's start runs as it is, and serve.sh runs the app as the host user.
  printf '%s\n' "# Home Assistant's image starts through s6 (/init), which would run the app as root: the runtime's start as it is." \
    'ENTRYPOINT []' \
    | rt_web_build home-assistant || return 1 ;
  rt_serve "${HOME_ASSISTANT_PORT}" "$(homeassistant_serve_line)" ;
}

# Into the project of this builder named PROJECT_NAME, from its folder.
function homeassistant_enter_project() {
  local project_path="${WORKSPACE_ROOT}/${doc_name}/${PROJECT_NAME}" ;
  if ! homeassistant_is_project "${project_path}" ; then
    echo "${doc_name}/${PROJECT_NAME} is not a project of the Home Assistant builder." ;
    return 1 ;
  fi
  cd "${project_path}" || return 1 ;
}

# Make the owner through the app's onboarding, as its first page does: the admin, with the workspace's password (never
# printed). When the app has its owner already, it says so and checks that the password signs it in. Then the builder's
# HTTP configuration is kept where the app's release keeps it (on DDEV; see homeassistant_write_own), and the app is
# checked: it answers, its owner signs in, and with the demo on its devices are in.
function add_homeassistant_users() {
  homeassistant_enter_project || return 1 ;
  local status ;
  set_homeassistant_users ;
  echo " ---------------------------------------------------------------- ";
  echo "      User name: ${user_admin_name} (${user_admin_full_name})";
  echo "      User role: ${user_admin_role} (made by the app's onboarding)";
  echo "  User password: the workspace's (set_homeassistant_users), not printed";
  echo " ================================================================= ";
  homeassistant_ask onboard < /dev/null && homeassistant_ask http < /dev/null && homeassistant_ask ready < /dev/null ;
  status=$? ;
  cd ${WORKSPACE_ROOT}/${doc_name};
  return ${status} ;
}

# The owner can be neither removed nor kept from signing in: there is nothing to cancel.
function cancel_homeassistant_users() {
  homeassistant_enter_project || return 1 ;
  set_homeassistant_users ;
  echo "  ${user_admin_name}: the owner of a Home Assistant app can be neither removed nor kept from signing in. Nothing was changed." ;
  cd ${WORKSPACE_ROOT}/${doc_name};
  return 0 ;
}

# Build an app from nothing: the project and its container, its own folder, and with --install the app served (its
# first start writes its configuration), with --add-users its onboarding done and its owner made.
function homeassistant_build() {
  trim_project_name ;
  local base_url runtime release image ;
  runtime="$(homeassistant_runtime)" ;
  release="${RELEASE:-${HOME_ASSISTANT_RELEASE}}" ;
  if ! image="$(homeassistant_image "${release}")" ; then
    echo "Home Assistant ${release} is not a release this builder runs: --release ${HOME_ASSISTANT_RELEASES// / or }. Nothing was changed." ;
    exit 1 ;
  fi
  if [ "${RUNTIME:-_none_}" != '_none_' ] && [ "${RUNTIME}" != "${runtime}" ] ; then
    echo "--runtime ${RUNTIME} needs a Webship Workspace with the container runtimes (webship/workspace#694): update the workspace, or build on DDEV." ;
    exit 1 ;
  fi
  case " ${HOME_ASSISTANT_RUNTIMES} " in
    *" ${runtime} "*) ;;
    *) echo "A Home Assistant app builds on DDEV, Docker Compose, Podman and Kubernetes for now (--runtime ddev, docker, podman or kubernetes), not on ${runtime}: that runtime is not proven for it yet. Nothing was changed." ; exit 1 ;;
  esac
  if ! declare -F export_project_db > /dev/null ; then
    echo "A Home Assistant app keeps its database in its own configuration, which the row's Backup and Restore reach through the core's database hook: it needs Webship Workspace 1.0.42 or newer (webship/workspace#937). Update the workspace. Nothing was changed." ;
    exit 1 ;
  fi
  if [ "${runtime}" != 'ddev' ] && ! declare -f rt_serve > /dev/null ; then
    echo "Home Assistant on ${runtime} needs a Webship Workspace whose runtimes take an application's own image (webship/workspace#841): update the workspace, or build on DDEV." ;
    exit 1 ;
  fi
  if [ ${#PROJECT_NAME} -gt 40 ] || ! [[ "${PROJECT_NAME}" =~ ^[a-z0-9][a-z0-9-]*$ ]] ; then
    echo "The project name ${PROJECT_NAME} must be small letters, digits and dashes (its address and its containers take it). Nothing was changed." ;
    exit 1 ;
  fi
  local project_path="${WORKSPACE_ROOT}/${doc_name}/${PROJECT_NAME}" ;
  cd ${WORKSPACE_ROOT}/${doc_name} || exit 1 ;

  # A project of the same name goes first, with its containers and its configuration.
  drop_database ;
  rm -rf "${PROJECT_NAME:?}" ;
  mkdir -p "${PROJECT_NAME}/${HOME_ASSISTANT_CONFIG}" ;
  cd "${project_path}" || exit 1 ;

  # A generic project without DDEV's database: the app's database is its own, in config/.
  ddev config --project-type=generic --webserver-type=generic --docroot="" --project-name=${PROJECT_NAME} \
    --omit-containers=db --auto < /dev/null || exit 1 ;
  # The address is the runtime's to say, once the project is configured.
  base_url="$(homeassistant_url)" ;
  homeassistant_write_own "${project_path}" "${release}" "${runtime}" || exit 1 ;
  if [ "${runtime}" == 'ddev' ] ; then
    homeassistant_write_ddev_config "${project_path}" "${image}" "${release}" || exit 1 ;
  else
    homeassistant_runtime_config "${image}" || { echo "The app's stack could not be written through the runtime layer." ; exit 1 ; } ;
  fi

  if [ "${INSTALL}" == 'yes' ] || [ "${ADD_USERS}" == 'yes' ] ; then
    echo "Starting the app: Home Assistant ${release}${runtime:+ on ${runtime}}, its configuration in ${HOME_ASSISTANT_CONFIG}/ (demo $(homeassistant_demo))." ;
    ddev_up start -y < /dev/null || exit 1 ;
    homeassistant_wait || exit 1 ;
    if [ "${ADD_USERS}" == 'yes' ] ; then
      add_homeassistant_users || exit 1 ;
    else
      echo "  Its owner is made on its first page (its onboarding), or with: bash cmd-tools-add-users.sh ${PROJECT_NAME} homeassistant" ;
      if [ "${runtime}" = ddev ] && [ "${release%%.*}" -ge 2026 ] && [ "$(echo "${release}" | cut -d. -f2)" -ge 11 ] ; then
        echo "  Home Assistant ${release} tries the builder's HTTP configuration (the project's address through DDEV's router) for 5 minutes" ;
        echo "  from its first start: keep it when the app asks after its onboarding, or let cmd-tools-add-users.sh keep it." ;
      fi
    fi
    echo "${doc_name} ${PROJECT_NAME} is served: Home Assistant ${release}, its configuration in ${HOME_ASSISTANT_CONFIG}/." ;
    echo "Go to ${base_url}" ;
  else
    echo "${doc_name} ${PROJECT_NAME} is ready: Home Assistant ${release}, its configuration to be in ${HOME_ASSISTANT_CONFIG}/." ;
    if [ "${runtime}" = 'ddev' ] ; then
      echo "Serve it with: cd ${PROJECT_NAME} && ddev start   (or build with --install)" ;
    else
      echo "Serve it with Start in its row of the dashboard (or build with --install)" ;
    fi
  fi

  if [ "${LAUNCH}" == 'yes' ] ; then
    ddev launch ;
  fi

  cd ${WORKSPACE_ROOT}/${doc_name};
}

# ---------------------------------------------------------------------------------------------------------------------
# The database hook (webship/workspace#937): the row's Backup and Restore ask these first, on every runtime.
# ---------------------------------------------------------------------------------------------------------------------

# The extension of the plugin's own dumps.
function homeassistant_db_extension() {
  echo "${HOME_ASSISTANT_DB_EXTENSION}" ;
}

# The app of the project in this folder answering, started when it is not (STARTED_FOR_DB says so, for a stop after).
function homeassistant_up_for_db() {
  STARTED_FOR_DB='' ;
  homeassistant_running && homeassistant_wait > /dev/null && return 0 ;
  echo "The app of $(basename "$(pwd)") is not running: it is started for its backup, and stopped again after." ;
  ddev start -y < /dev/null > /dev/null 2>&1 && homeassistant_wait > /dev/null || { echo "The app of $(basename "$(pwd)") did not start." >&2 ; return 1 ; } ;
  STARTED_FOR_DB=yes ;
}

# The app stopped again when it was started for its backup.
function homeassistant_down_after_db() {
  [ -n "${STARTED_FOR_DB}" ] && ddev stop < /dev/null > /dev/null 2>&1 ;
  return 0 ;
}

# Write the app to <file>: one of Home Assistant's own backups, made by the app as its Backups page makes one (the whole
# of config/ but its backups, and the recorder's database, taken while the recorder holds its writes), copied out of
# config/backups and taken out of the app's own list again, so that its backups do not pile up in the project. A name
# ending in .gz gets it gzipped (the safety dump before a remove or a clone asks for a .sql.gz): the database is Home
# Assistant's own, and homeassistant_import_db reads both under any name.
function homeassistant_export_db() {
  local file="$1" project out backup_id inside source status=0 ;
  project="$(basename "$(pwd)")" ;
  if [ -z "${file}" ] ; then
    echo "homeassistant_export_db: where to write the backup (a file)." >&2 ;
    return 1 ;
  fi
  if [ ! -d "${HOME_ASSISTANT_CONFIG}/.storage" ] ; then
    echo "${project} has no configuration yet (${HOME_ASSISTANT_CONFIG}/.storage): build it with --install, or start it once." >&2 ;
    return 1 ;
  fi
  homeassistant_up_for_db || return 1 ;
  # Its id and its file in the container, a tab between them, on its last line.
  if ! out="$(homeassistant_ask backup < /dev/null 2>&1)" ; then
    echo "${out}" | tr -d '\r' | sed 's/\x1b\[[0-9;]*m//g' | grep -v 'Failed to execute command' >&2 ;
    echo "The app of ${project} could not make its backup." >&2 ;
    homeassistant_down_after_db ;
    return 1 ;
  fi
  out="$(echo "${out}" | tr -d '\r' | sed 's/\x1b\[[0-9;]*m//g' | grep -P '^[0-9a-f]+\t' | tail -1)" ;
  backup_id="${out%%$'\t'*}" ; inside="${out#*$'\t'}" ;
  source="${inside#${HOME_ASSISTANT_IN}/}" ;
  if [ -z "${backup_id}" ] || [ "${source}" = "${inside}" ] || [ ! -s "${source}" ] ; then
    echo "The app of ${project} made its backup, but its file is not in ${HOME_ASSISTANT_CONFIG}/backups." >&2 ;
    homeassistant_down_after_db ;
    return 1 ;
  fi
  if [[ "${file}" == *.gz ]] ; then
    gzip -c "${source}" > "${file}" && gzip -t "${file}" || status=1 ;
  else
    cp "${source}" "${file}" && cmp -s "${source}" "${file}" || status=1 ;
  fi
  # Out of the app's own list again, its file with it: the plugin's copy is beside the archive.
  homeassistant_ask delete "${backup_id}" < /dev/null > /dev/null 2>&1 || rm -f "${source}" ;
  homeassistant_down_after_db ;
  if [ "${status}" -ne 0 ] ; then
    echo "The backup of ${project} could not be written to ${file##*/}." >&2 ;
    rm -f "${file}" ;
    return 1 ;
  fi
  echo "The configuration and the database of ${project} (Home Assistant $(homeassistant_release)) are in ${file}: one of its own backups ($(du -h "${file}" | cut -f1), with its database)." ;
}

# Put <file> back as the app's configuration and database, through Home Assistant's own restore, in this order:
#   1. checked first: a tar (gzipped or not) that holds backup.json, then by the app's script in its container: the
#      whole backup read (its homeassistant.tar.gz to its end, gzip's own check with it), not protected by a password,
#      of a release not newer than the app's. A file that is not leaves all as it was;
#   2. uploaded to the app's backups (its own upload, as its Backups page does) and restored with its database: Home
#      Assistant restarts to restore it (exit code 100: serve.sh starts it again), reads it into a folder of its own
#      first, then puts it in place of config/ (but for config/backups) and starts on it. A backup it cannot read
#      leaves config/ as it was;
#   3. once the app answers and its owner signs in, the uploaded copy is taken out of its backups again.
function homeassistant_import_db() {
  local file="$1" project release copy verdict ;
  project="$(basename "$(pwd)")" ;
  release="$(homeassistant_release)" ;
  if ! tar -tf "${file}" 2> /dev/null | grep -qx '\(\./\)\{0,1\}backup\.json' ; then
    echo "${file##*/} is not one of Home Assistant's backups (a tar that holds its backup.json, as the plugin's Backup and Home Assistant's Backups page write it). Nothing was changed." >&2 ;
    return 1 ;
  fi
  mkdir -p -m 700 "${HOME_ASSISTANT_OWN}" || return 1 ;
  copy="${HOME_ASSISTANT_OWN}/restore-$$.tar" ;
  if [ "$(head -c 2 "${file}" | od -An -tx1 | tr -d ' \n')" = '1f8b' ] ; then
    gunzip -c "${file}" > "${copy}" || { rm -f "${copy}" ; echo "${file##*/} could not be read. Nothing was changed." >&2 ; return 1 ; } ;
  else
    cp "${file}" "${copy}" || { rm -f "${copy}" ; echo "${file##*/} could not be read. Nothing was changed." >&2 ; return 1 ; } ;
  fi
  if ! homeassistant_up_for_db ; then
    rm -f "${copy}" ;
    return 1 ;
  fi
  if ! verdict="$(homeassistant_py check "${HOME_ASSISTANT_IN}/${copy}" "${release}" < /dev/null 2>&1)" ; then
    rm -f "${copy}" ;
    homeassistant_down_after_db ;
    # The check's own reason, without the runtime's line about the command that failed.
    echo "${verdict}" | tr -d '\r' | sed 's/\x1b\[[0-9;]*m//g' | grep -v 'Failed to execute command' >&2 ;
    echo "${file##*/} cannot be put back into ${project} (Home Assistant ${release}). Nothing was changed." >&2 ;
    return 1 ;
  fi
  # Its last line, without what a runtime's exec adds to it (Podman's compose colours its output).
  verdict="$(echo "${verdict}" | tr -d '\r' | sed 's/\x1b\[[0-9;]*m//g' | tail -1)" ;
  echo "This replaces the configuration and the database of ${project} (Home Assistant ${release}: ${HOME_ASSISTANT_CONFIG}/, but for its backups) with ${file##*/}, ${verdict}." ;
  if ! homeassistant_ask restore "${HOME_ASSISTANT_IN}/${copy}" < /dev/null ; then
    rm -f "${copy}" ;
    homeassistant_down_after_db ;
    echo "Home Assistant did not restore ${file##*/} into ${project}." >&2 ;
    return 1 ;
  fi
  rm -f "${copy}" ;
  homeassistant_down_after_db ;
  echo "The configuration and the database of ${project} are now ${file##*/}'s." ;
}

# ---------------------------------------------------------------------------------------------------------------------
# The step pack in the testing stack
# ---------------------------------------------------------------------------------------------------------------------

# The step pack in the testing stack of an app of this builder. The core's testing_configure calls this in the project
# folder once webship-js is scaffolded and before the dependencies are installed; for a project that is not an app of
# this builder it changes nothing.
#
# It adds the pack to package.json, with the webship-js it needs; lists its step definitions in cucumber.js after
# webship-js's own; gives the suite the app's address where the scaffold has its placeholder; adds the account the
# scenarios name (worldParameters.users: admin, its password from the environment, the workspace's by default); and
# writes a first feature when the project has none. Every part is skipped when it is already done, so a second run adds
# what the first missed and never resets a suite.
function testing_configure_homeassistant() {
  local project_path="$1";
  homeassistant_is_project "${project_path}" || return 0 ;
  if [ ! -f "${project_path}/cucumber.js" ] || [ ! -f "${project_path}/package.json" ] ; then
    echo "  Home Assistant: cucumber.js is not here yet — run the testing setup again once webship-js is scaffolded." ;
    return 1 ;
  fi
  local address ;
  address="$(cd "${project_path}" && PROJECT_NAME="${PROJECT_NAME:-$(basename "${project_path}")}" homeassistant_url)" ;

  echo "Adding the Home Assistant step pack (${HOME_ASSISTANT_STEPS_PACKAGE} ${HOME_ASSISTANT_STEPS_VERSION}).";

  python3 - "${project_path}" "${HOME_ASSISTANT_STEPS_PACKAGE}" "${HOME_ASSISTANT_STEPS_VERSION}" "${address}" "${HOME_ASSISTANT_WEBSHIP_JS_VERSION}" <<'PYEOF' || return 1
import json, re, sys

project, pack, version, address, webship = sys.argv[1:6]

# package.json: the pack as a dev dependency, at the release line this plugin was proven on, and webship-js at the
# release the pack needs when the scaffold's is older (a range of 2.0.x below it).
pkg_file = project + '/package.json'
pkg = json.load(open(pkg_file))
changed = False
if pack not in pkg.get('dependencies', {}) and pack not in pkg.get('devDependencies', {}):
    pkg.setdefault('devDependencies', {})[pack] = version
    print('  package.json: %s %s' % (pack, version))
    changed = True
need = int(webship.rsplit('.', 1)[1])
for group in ('devDependencies', 'dependencies'):
    have = pkg.get(group, {}).get('webship-js')
    m = re.match(r'^[\^~]?2\.0\.(\d+)$', have or '')
    if m and int(m.group(1)) < need:
        pkg[group]['webship-js'] = webship
        print('  package.json: webship-js %s (the pack needs it; it was %s)' % (webship, have))
        changed = True
if changed:
    open(pkg_file, 'w').write(json.dumps(pkg, indent=2) + '\n')

cucumber_file = project + '/cucumber.js'
src = open(cucumber_file).read()
before = src

# The pack's step definitions after webship-js's own.
if ('node_modules/%s/' % pack) not in src:
    line = "'node_modules/%s/tests/step-definitions/**/*.js'," % pack
    core = re.search(r"^([ \t]*)'node_modules/webship-js/tests/step-definitions/[^']*',.*$", src, re.M)
    opening = re.search(r"^([ \t]*)require:[ \t]*\[[ \t]*$", src, re.M)
    if core:
        src = src[:core.end()] + '\n' + core.group(1) + line + src[core.end():]
    elif opening:
        src = src[:opening.end()] + '\n' + opening.group(1) + '  ' + line + src[opening.end():]
    else:
        sys.exit("  cucumber.js has no require list this can add to. Add this line to it:\n    " + line)
    print('  cucumber.js: the step definitions of %s' % pack)

# The account the scenarios name, in worldParameters (its password from the environment, as the pack's own tests take
# it).
if not re.search(r"^\s*users:\s*\{", src, re.M):
    users = [
        "users: {",
        "  admin: { username: process.env.HA_ADMIN_USER || 'admin', password: process.env.HA_ADMIN_PASSWORD || 'dD.123123ddd' },",
        "},",
    ]
    wp = re.search(r"^([ \t]*)worldParameters:[ \t]*\{[ \t]*$", src, re.M)
    if wp:
        indent = wp.group(1) + '  '
        src = src[:wp.end()] + '\n' + '\n'.join(indent + line for line in users) + src[wp.end():]
        print('  cucumber.js: the account admin (HA_ADMIN_USER, HA_ADMIN_PASSWORD)')

# The address the suite opens when LAUNCH_URL is not set. On DDEV the router sends the project's address to the app's
# own service, so DDEV gives the web container no primary URL, and the scaffold's placeholder would be the suite's
# address: it becomes the app's. On another runtime the tests' container is given LAUNCH_URL, which wins.
placeholder = "process.env.LAUNCH_URL || 'http://localhost:8080'"
if address and placeholder in src:
    src = src.replace(placeholder, "process.env.LAUNCH_URL || '%s'" % address)
    print('  cucumber.js: the address of the app (%s)' % address)

if src != before:
    open(cucumber_file, 'w').write(src)
PYEOF

  # A first feature when the project has none yet.
  local feature="${WORKSPACE_SCRIPTS}/plugins/home-assistant/site.feature" ;
  if [ -f "${feature}" ] && [ ! -f "${project_path}/tests/features/site.feature" ] ; then
    mkdir -p "${project_path}/tests/features" && cp "${feature}" "${project_path}/tests/features/site.feature" \
      && echo "  tests/features/site.feature: a first feature for the app" ;
  fi
}
