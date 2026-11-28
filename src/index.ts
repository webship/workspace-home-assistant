/**
 * Home Assistant for Webship Workspace: a plugin for Home Assistant, the open-source home automation platform.
 *
 * What the package carries is placed by the installer from the manifest: the builder in the sites folders, its
 * functions, argparse and machine files (the app's compose service on DDEV, its serve.sh, the script the builder runs
 * in the app's own container, a first feature) under core/scripts/plugins/home-assistant/, its settings template in
 * core/config/, its AI items (ai/) in the AI folders. The builder runs Home Assistant from its official image, pinned
 * by digest (2026.11.3, or 2026.5.4 with --release), in a container of its own, its configuration in the project's
 * config/ folder, as the project's user without the image's s6: serve.sh starts it again when it asks for a restart
 * (exit code 100) and passes a stop on to it. The builder does the app's first run itself (its configuration with the
 * demo integration, then its onboarding and its owner). The app's configuration and database are the plugin's to back
 * up and restore, with Home Assistant's own backups (the core's database hook). The step pack
 * (@webship-js/home-assistant-steps) goes into the testing setup of such an app with the core's
 * `cmd-tools-testing.sh <project>`. The dashboard needs nothing drawn for it: the builder is in the Build list because
 * it is a cmd-*-project.sh, the row menus are the core's, the AI items are listed like any other. What register() adds
 * is what the assistant is told.
 *
 * Everything the dashboard is asked for goes through `api`; this package requires nothing from the dashboard's own
 * files, so it can be installed from npm and removed without a trace.
 */

import type { PluginApi } from '@webship.co/workspace-plugin-api';

/** The plugin's name, as the installer and the manifest know it. */
export const PLUGIN = 'home-assistant';

/** The name its functions and its claim on a project carry (a bash function takes no dash): homeassistant_*. */
export const PLATFORM = 'homeassistant';

/** The commands the installer places in every sites folder. */
export const COMMANDS = ['cmd-home-assistant-project.sh'];

/** The agents the installer places in the AI Agents folder. */
export const AGENTS = ['home-assistant-app-builder', 'home-assistant-tester'];

/** The skill the installer places in the AI Skills folder (a folder each, with its SKILL.md). */
export const SKILLS = ['home-assistant-scenarios'];

/** The slash command the installer places in the AI Commands folder. */
export const AI_COMMANDS = ['home-assistant-test'];

/** The prompts the installer places in the AI Prompts folder: whole launch commands for a new session. */
export const PROMPTS = ['home-assistant-build-and-test', 'home-assistant-scenarios-for-an-app'];

/** What the assistant is told about Home Assistant in this workspace. */
export function assistantContext(): string {
  return [
    'Home Assistant (a plugin, @webship.co/workspace-home-assistant): its builder runs Home Assistant, the open-source home automation platform,',
    'from its official image in a container of its own, with `bash cmd-home-assistant-project.sh <name> --install --add-users` from a sites folder',
    '(dev, test, sandboxes, demos): Home Assistant 2026.11.3 pinned by digest (`--release 2026.5.4` for the line six months before), at https://<name>.ddev.site.',
    'The app runs as the project\'s user without the image\'s s6: the builder\'s serve.sh starts it again when it asks for a restart (exit code 100),',
    'and passes a stop on to it so that it closes its database. Its first start writes its configuration in the project\'s <name>/config/ folder, with the',
    'demo integration (lights, switches, a lock, covers, sensors) unless core/config/plugin.home-assistant.settings.yml says demo "off"; the builder then does',
    'its onboarding through the app\'s own API: its owner "admin" with the workspace\'s password (never printed), analytics off unless the settings say "on".',
    'The row\'s Backup archives the project; beside the archive the plugin writes one of Home Assistant\'s own backups (<archive>-db.tar: the whole',
    'configuration and the recorder\'s database), which a Restore puts back over the archive\'s files through Home Assistant\'s own restore, after checking it',
    '(never a backup of a newer release, nor one protected by a password). `--runtime docker`, `podman` or `kubernetes` builds it on Docker Compose, Podman or',
    'a Kubernetes cluster instead of DDEV, at the address that runtime gives (the build prints it).',
    '`bash cmd-tools-testing.sh <name>` sets up webship-js with the step pack @webship-js/home-assistant-steps on such an app: its steps sign in to "the smart',
    'home", turn devices on and off from their details and their tiles, read the details of a lock or a cover, make helpers and automations, read the',
    'notifications and the activity, and call the app\'s API, waiting on the app\'s own state, never for a fixed time.',
    `For building or fixing a Home Assistant app (its container, its configuration, its backups, its owner), hand over to the agent \`${AGENTS[0]}\`; for testing one, to \`${AGENTS[1]}\`.`,
    `The plugin also places the skill ${SKILLS.map((a) => `\`${a}\``).join(', ')} (the step pack's phrases) in ai-skills/,`,
    `the command ${AI_COMMANDS.map((a) => `\`/${a} <app>\``).join(', ')} in ai-commands/ and the prompts ${PROMPTS.map((a) => `\`${a}\``).join(' and ')} in ai-prompts/.`,
    'Never run Home Assistant\'s own tools, node, npm or sqlite3 on the host for a project: the builder runs what it needs in the app\'s own container.',
  ].join(' ');
}

export function register(api: PluginApi): void {
  api.addAssistantContext(assistantContext);
}
