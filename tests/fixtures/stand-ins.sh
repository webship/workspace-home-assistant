# Stand-ins for the commands the Home Assistant plugin's functions run, for its tests: ddev (and what it runs in the
# app's container: curl to the app, true, and the plugin's Python script), docker, podman, sleep and the core's helpers,
# each call written to $LOG. Nothing here reaches a container or the network, and nothing waits.
#   FAIL     down | backup | check | restore | start | stop: that step fails (down: the app's container does not answer)
#   SETUP    made (the default) | there | refused: what the app's onboarding answers for its owner
#   STOPPED  yes: the app is not running until a `ddev start`

trim_project_name() { :; }
drop_database() { echo "drop_database" >> "${LOG}" ; }
ddev_up() { ddev "$@" ; }
sleep() { :; }
# The core's database hook (webship/workspace#937, core 1.0.42): its presence is what the builder asks for.
export_project_db() { echo "export_project_db $*" >> "${LOG}" ; }

# The project's folder for a path of the app's container (/var/www/html/…), and the app's state, kept beside the log.
in_project() { printf '%s' "${1#/var/www/html/}" ; }
app_state() { cat "${LOG%/*}/app-state" 2> /dev/null || { [ "${STOPPED:-}" = yes ] && echo stopped || echo running ; } ; }

ddev() {
  local all="$*" ;
  echo "ddev ${all}" >> "${LOG}" ;
  case "${all}" in
    "start -y"*) [ "${FAIL:-}" = start ] && return 1 ; echo running > "${LOG%/*}/app-state" ; return 0 ;;
    "stop"*) [ "${FAIL:-}" = stop ] && return 1 ; echo stopped > "${LOG%/*}/app-state" ; return 0 ;;
    "exec -s "*)
      { [ "${FAIL:-}" = down ] || [ "$(app_state)" = stopped ] ; } && return 1 ;
      case "${all}" in
        *"curl -s -o /dev/null -w"*) printf '200' ;;
        *" true") ;;
        *"home-assistant-app.py "*)
          local rest="${all#*home-assistant-app.py }" what body ;
          what="${rest%% *}" ;
          case "${what}" in
            onboard|ready|restart|http|backup|delete|restore) body="$(cat)" ; echo "app ${rest} ${body}" >> "${LOG}" ;;
            *) echo "app ${rest}" >> "${LOG}" ;;
          esac
          case "${what}" in
            onboard)
              case "${SETUP:-made}" in
                made) echo "  admin: made, the owner of the app" ; echo "  the onboarding is done: analytics $(printf '%s' "${body}" | python3 -c 'import json, sys; print("on" if json.load(sys.stdin)["analytics"] else "off")') (core/config/plugin.home-assistant.settings.yml)" ;;
                there) echo "  The app has its owner already." ; echo "  admin: signs in with the workspace's password" ;;
                refused) echo "The workspace's password does not sign \"admin\" in." >&2 ; return 1 ;;
              esac ;;
            ready) echo "  Home Assistant 2026.11.3 answers, its owner signs in: 118 entities (the demo on)" ;;
            http) echo "  the HTTP configuration: the builder's, kept in the app's own store (its trial promoted)" ;;
            backup)
              [ "${FAIL:-}" = backup ] && { echo "The app's backup failed: the disk is full" >&2 ; return 1 ; } ;
              mkdir -p config/backups && printf 'the backup of %s\n' "$(cat config/state 2> /dev/null)" > "config/backups/Webship_Workspace_backup_2026-11-28_06.18_58680674.tar" ;
              printf '90b41bcb\t/var/www/html/config/backups/Webship_Workspace_backup_2026-11-28_06.18_58680674.tar\n' ;;
            delete) rm -f config/backups/*.tar ;;
            check)
              [ "${FAIL:-}" = check ] && { echo "restore-1.tar is a backup of Home Assistant 2026.11.3, newer than this app's 2026.5.4: an app restores a backup of its own release or an older one." >&2 ; return 1 ; } ;
              echo "a backup of Home Assistant 2026.11.3 made 2026-11-28 06:18 UTC (\"Webship Workspace backup 2026-11-28 061858 UTC\"), with its database (304 KB), 28 files" ;;
            restore)
              [ "${FAIL:-}" = restore ] && { echo "Home Assistant did not restore the backup: it could not read it" >&2 ; return 1 ; } ;
              local copy ; copy="$(in_project "${rest#restore }")" ;
              cp "${copy}" config/state 2> /dev/null ;
              echo "  Home Assistant restored the backup and answers on it: 7.6 s" ;;
          esac ;;
      esac ;;
  esac
  return 0 ;
}

docker() { echo "docker $*" >> "${LOG}" ; return 0 ; }
podman() { echo "podman $*" >> "${LOG}" ; return 0 ; }
