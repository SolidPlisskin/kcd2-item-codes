// Shell equivalents of the settings the Node app writes directly.
//
// Used by the standalone HTML build, which runs in a browser sandbox and cannot
// touch the system. Every key in a profile must produce a command here — a test
// enforces that, so adding a setting cannot silently skip this path.

const FINDER_PLIST = '~/Library/Preferences/com.apple.finder.plist';

const plistSet = (entry, value) =>
  `/usr/libexec/PlistBuddy -c "Set ${entry} ${value}" ${FINDER_PLIST}`;

const bool = (value) => (value ? 'true' : 'false');

/** One entry per setting key. Values are already validated by the schema. */
const COMMANDS = {
  dockTileSize: (v) => `defaults write com.apple.dock tilesize -int ${v}`,
  dockLargeSize: (v) => `defaults write com.apple.dock largesize -int ${v}`,
  dockMagnification: (v) => `defaults write com.apple.dock magnification -bool ${bool(v)}`,
  sidebarIconSize: (v) => `defaults write NSGlobalDomain NSTableViewDefaultSizeMode -int ${v}`,
  safariDefaultZoom: (v) => `defaults write com.apple.Safari DefaultPageZoom -float ${v}`,

  cursorSize: (v) => `defaults write com.apple.universalaccess mouseDriverCursorSize -float ${v}`,
  increaseContrast: (v) =>
    `defaults write com.apple.universalaccess increaseContrast -bool ${bool(v)}`,
  reduceTransparency: (v) =>
    `defaults write com.apple.universalaccess reduceTransparency -bool ${bool(v)}`,

  desktopIconSize: (v) => plistSet(':DesktopViewSettings:IconViewSettings:iconSize', v),
  desktopIconTextSize: (v) => plistSet(':DesktopViewSettings:IconViewSettings:textSize', v),
  finderIconSize: (v) => plistSet(':StandardViewSettings:IconViewSettings:iconSize', v),
  finderIconTextSize: (v) => plistSet(':StandardViewSettings:IconViewSettings:textSize', v),

  // Not a `defaults` domain — VS Code owns a JSON file, so this is a note
  // rather than a command that could be pasted blindly.
  vscodeFontSize: (v) => `# VS Code settings.json: "editor.fontSize": ${v}`,
  vscodeTerminalFontSize: (v) => `# VS Code settings.json: "terminal.integrated.fontSize": ${v}`,
};

/** Every settings key this module knows how to express as a command. */
export const COVERED_KEYS = Object.keys(COMMANDS);

/**
 * A pasteable script for a settings profile.
 *
 * Accessibility writes are grouped and flagged, because they fail silently
 * without Full Disk Access and a user pasting this would otherwise believe
 * they had worked.
 */
export function shellScript(settings) {
  const lines = [
    '# Vision test — display settings',
    '# Run in Terminal. Back up current values first:',
    '#   defaults read com.apple.dock > ~/dock-backup.txt',
    '',
  ];

  const emit = (keys, heading, note) => {
    const present = keys.filter((key) => settings[key] !== undefined && COMMANDS[key]);
    if (present.length === 0) return;
    lines.push(`# ${heading}`);
    if (note) lines.push(`# ${note}`);
    for (const key of present) lines.push(COMMANDS[key](settings[key]));
    lines.push('');
  };

  emit(['dockTileSize', 'dockLargeSize', 'dockMagnification'], 'Dock');
  emit(['sidebarIconSize'], 'Finder sidebar');
  emit(
    ['desktopIconSize', 'desktopIconTextSize', 'finderIconSize', 'finderIconTextSize'],
    'Desktop and Finder icons',
    'cfprefsd can overwrite these — quit Finder first if they do not stick.',
  );
  emit(
    ['cursorSize', 'increaseContrast', 'reduceTransparency'],
    'Accessibility',
    'Needs Full Disk Access for Terminal, or these fail silently.',
  );
  emit(['safariDefaultZoom'], 'Safari', 'Takes effect after Safari restarts.');
  emit(['vscodeFontSize', 'vscodeTerminalFontSize'], 'VS Code', 'Edit by hand — not a defaults key.');

  lines.push('# Reload the affected apps', 'killall Dock', 'killall Finder');
  return lines.join('\n');
}
