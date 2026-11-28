#!/bin/sh
# Home Assistant as its image's own service runs it (the image's s6 run script), without s6: from its configuration
# folder, with mimalloc, as the user its container runs as. Written by the Home Assistant builder of the Webship
# Workspace into the project's .webship-home-assistant/serve.sh; build again rather than editing by hand.
#
#   - Its first start writes its default configuration (Home Assistant's own ensure_config script), then the builder's
#     additions to it (.webship-home-assistant/configuration.yaml: the project's address through the runtime's router,
#     the demo), once.
#   - A stop (TERM or INT, from the runtime: the row's Stop, `ddev stop`, a pod deleted) is passed on to Home Assistant
#     once, and this shell waits for it: it shuts down as it does under s6, its recorder closing the database, and its
#     own exit code passes out.
#   - It is started again only when it asks for a restart (exit code 100), as s6's finish script does: a restart from
#     its settings, and the restore of a backup (it restarts to restore it, and again once it is restored). Never after
#     a signal: any other end of it ends the container, with its exit code.
config=/var/www/html/config
own=/var/www/html/.webship-home-assistant
export PYTHONMALLOC="${PYTHONMALLOC:-mimalloc}"
pid=''
stopping=''
stop() {
  if [ -n "${pid}" ] && [ -z "${stopping}" ] ; then
    stopping=yes
    echo "Home Assistant is asked to stop: it shuts down."
    kill -TERM "${pid}" 2> /dev/null
  fi
  if [ -n "${pid}" ] ; then
    wait "${pid}"
    code=$?
    echo "Home Assistant stopped (exit code ${code})."
    exit "${code}"
  fi
  exit 0
}
trap stop TERM INT
if [ ! -f "${config}/configuration.yaml" ] ; then
  mkdir -p "${config}" && python3 -P -m homeassistant --script ensure_config -c "${config}" > /dev/null || exit 1
  if [ -f "${own}/configuration.yaml" ] ; then cat "${own}/configuration.yaml" >> "${config}/configuration.yaml" || exit 1 ; fi
fi
cd "${config}" || exit 1
while : ; do
  python3 -P -m homeassistant --config "${config}" &
  pid=$!
  wait "${pid}"
  code=$?
  pid=''
  [ "${code}" = 100 ] || exit "${code}"
  echo "Home Assistant asked for a restart (exit code 100): it starts again."
done
