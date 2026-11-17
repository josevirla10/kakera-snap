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
  paste: string
  copyElement: string

  // Status messages
  savedSuccessfully: string
  copiedToClipboard: string
  captureFailed: string
  saveFailed: string
  copyFailed: string
  pasteFailed: string
  clipboardNoImage: string
  fontPickerSearch: string
  fontPickerBasic: string
  fontPickerSystem: string
  fontPickerLoading: string
  fontPickerNoResults: string
  noBorder: string
  strokeWidthLabel: string
  textOutlineLabel: string
  fillLabel: string
  noFill: string
  fillSameColor: string

  // Empty state
  emptyStateHint: string
  emptyStateAction: string
  emptyStateSuffix: string

  // Tab labels
  tabFullscreen: string
  tabRegion: string
  tabWindow: string
  tabBlank: string
  newCanvas: string

  // New canvas modal
  newCanvasTitle: string
  newCanvasPreset: string
  newCanvasClipboard: string
  newCanvasCustom: string
  newCanvasWidth: string
  newCanvasHeight: string
  newCanvasBackground: string
  newCanvasWhite: string
  newCanvasBlack: string
  newCanvasTransparent: string
  newCanvasCreate: string
  newCanvasCancel: string

  // Tools
  toolMove: string
  toolSelect: string
  toolCrop: string
  toolArrow: string
  toolRect: string
  toolShape: string
  toolHighlight: string
  toolDraw: string
  toolText: string
  toolTextbox: string
  toolNumber: string
  toolBlur: string
  toolZoom: string
  zoomReset: string
  zoomIn: string
  zoomOut: string
  zoomFit: string
  cropApply: string
  cropCancel: string
  cropCopy: string
  cropCut: string

  // Layer order
  layerSection: string
  bringToFront: string
  bringForward: string
  sendBackward: string
  sendToBack: string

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
  settingsHideOnCapture: string
  settingsHideOnCaptureHint: string
  settingsFocusAfterCapture: string
  settingsFocusAfterCaptureHint: string
  shortcutActiveWindow: string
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
  paste: 'Paste',
  copyElement: 'Copy element',

  savedSuccessfully: 'Saved successfully',
  copiedToClipboard: 'Copied to clipboard',
  captureFailed: 'Capture failed',
  saveFailed: 'Save failed',
  copyFailed: 'Copy failed',
  pasteFailed: 'Paste failed',
  clipboardNoImage: 'No image in the clipboard',
  fontPickerSearch: 'Search fonts…',
  fontPickerBasic: 'Basic',
  fontPickerSystem: 'System fonts',
  fontPickerLoading: 'Loading fonts…',
  fontPickerNoResults: 'No fonts match',
  noBorder: 'No border',
  strokeWidthLabel: 'Stroke width',
  textOutlineLabel: 'Outline width',
  fillLabel: 'Fill',
  noFill: 'No fill',
  fillSameColor: 'Current color',

  emptyStateHint: 'Click',
  emptyStateAction: 'Capture Screen',
  emptyStateSuffix: 'to take a screenshot',

  tabFullscreen: 'Screen',
  tabRegion: 'Region',
  tabWindow: 'Window',
  tabBlank: 'New',
  newCanvas: 'New',

  newCanvasTitle: 'New blank canvas',
  newCanvasPreset: 'Preset',
  newCanvasClipboard: 'Clipboard',
  newCanvasCustom: 'Custom',
  newCanvasWidth: 'Width',
  newCanvasHeight: 'Height',
  newCanvasBackground: 'Background color',
  newCanvasWhite: 'White',
  newCanvasBlack: 'Black',
  newCanvasTransparent: 'Transparent',
  newCanvasCreate: 'Create',
  newCanvasCancel: 'Cancel',

  toolMove: 'Move',
  toolSelect: 'Select',
  toolCrop: 'Crop',
  toolArrow: 'Arrow',
  toolRect: 'Rectangle',
  toolShape: 'Shapes',
  toolHighlight: 'Highlight',
  toolDraw: 'Draw',
  toolText: 'Text',
  toolTextbox: 'Text Box',
  toolNumber: 'Number badge',
  toolBlur: 'Blur',
  toolZoom: 'Zoom',
  zoomReset: '100%',
  zoomIn: 'Zoom In',
  zoomOut: 'Zoom Out',
  zoomFit: 'Fit to Window',
  cropApply: 'Apply crop (Enter)',
  cropCancel: 'Cancel crop (Esc)',
  cropCopy: 'Copy selection',
  cropCut: 'Cut selection',

  layerSection: 'Layer order',
  bringToFront: 'Bring to front',
  bringForward: 'Bring forward',
  sendBackward: 'Send backward',
  sendToBack: 'Send to back',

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
  settingsHideOnCapture: 'Hide Kakera Snap when capturing',
  settingsHideOnCaptureHint: 'Turn off to include the app itself in screen and region captures',
  settingsFocusAfterCapture: 'Show the app after capturing',
  settingsFocusAfterCaptureHint: 'Brings Kakera Snap to the front with the new capture open',
  shortcutActiveWindow: 'Capture active window',
  openSettings: 'Settings',

  settingsAboutSection: 'About',
  settingsAboutVersion: 'Version',
  settingsAboutDesc: 'Screenshot capture and annotation tool',

  pngImageFilter: 'PNG Image',
  defaultFilename: 'kakera-snap',
}

export default en
