export interface Strings {
  appName: string

  // Toolbar
  captureScreen: string
  captureRegion: string
  captureWindow: string
  capturing: string
  savePng: string
  saving: string
  copy: string

  // Status messages
  savedSuccessfully: string
  copiedToClipboard: string
  captureFailed: string
  saveFailed: string
  copyFailed: string

  // Empty state
  emptyStateHint: string
  emptyStateAction: string
  emptyStateSuffix: string

  // Tab labels
  tabFullscreen: string
  tabRegion: string
  tabWindow: string

  // Tools
  toolMove: string
  toolSelect: string
  toolArrow: string
  toolRect: string
  toolText: string
  toolTextbox: string
  toolNumber: string
  toolBlur: string
  toolZoom: string
  zoomReset: string
  zoomIn: string
  zoomOut: string
  zoomFit: string

  // Window picker
  windowPickerTitle: string
  windowPickerLoading: string
  windowPickerEmpty: string
  windowPickerRefresh: string
  windowPickerFilter: string

  // Settings window
  settingsTitle: string
  settingsCaptureSection: string
  settingsMonitorLabel: string
  settingsMonitorPrimary: string
  settingsMonitorAll: string
  settingsMonitorPrimaryBadge: string
  settingsLanguageSection: string
  settingsShortcutsSection: string
  openSettings: string

  // About
  settingsAboutSection: string
  settingsAboutVersion: string
  settingsAboutDesc: string

  // File dialog
  pngImageFilter: string
  defaultFilename: string
}

const en: Strings = {
  appName: 'Kakera Snap',

  captureScreen: 'Capture Screen',
  captureRegion: 'Capture Region',
  captureWindow: 'Capture Window',
  capturing: 'Capturing...',
  savePng: 'Save PNG',
  saving: 'Saving...',
  copy: 'Copy',

  savedSuccessfully: 'Saved successfully',
  copiedToClipboard: 'Copied to clipboard',
  captureFailed: 'Capture failed',
  saveFailed: 'Save failed',
  copyFailed: 'Copy failed',

  emptyStateHint: 'Click',
  emptyStateAction: 'Capture Screen',
  emptyStateSuffix: 'to take a screenshot',

  tabFullscreen: 'Screen',
  tabRegion: 'Region',
  tabWindow: 'Window',

  toolMove: 'Move',
  toolSelect: 'Select',
  toolArrow: 'Arrow',
  toolRect: 'Rectangle',
  toolText: 'Text',
  toolTextbox: 'Text Box',
  toolNumber: 'Number badge',
  toolBlur: 'Blur',
  toolZoom: 'Zoom',
  zoomReset: '100%',
  zoomIn: 'Zoom In',
  zoomOut: 'Zoom Out',
  zoomFit: 'Fit to Window',

  windowPickerTitle: 'Select Window to Capture',
  windowPickerLoading: 'Loading windows...',
  windowPickerEmpty: 'No open windows found',
  windowPickerRefresh: 'Refresh',
  windowPickerFilter: 'Filter windows...',

  settingsTitle: 'Settings',
  settingsCaptureSection: 'Screen Capture',
  settingsMonitorLabel: 'Monitor',
  settingsMonitorPrimary: 'Primary monitor',
  settingsMonitorAll: 'All monitors (one tab each)',
  settingsMonitorPrimaryBadge: 'Primary',
  settingsLanguageSection: 'Language',
  settingsShortcutsSection: 'Keyboard Shortcuts',
  openSettings: 'Settings',

  settingsAboutSection: 'About',
  settingsAboutVersion: 'Version',
  settingsAboutDesc: 'Screenshot capture and annotation tool',

  pngImageFilter: 'PNG Image',
  defaultFilename: 'kakera-snap',
}

export default en
