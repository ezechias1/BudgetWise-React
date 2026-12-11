// Chart.js color helpers — ported from js/app.js `chartColors()` (line 2235).
// Reads body.classList so the theme matches the current dark/light state.

export function isLight(): boolean {
  return typeof document !== 'undefined' && document.body.classList.contains('light');
}

export function chartColors() {
  const light = isLight();
  return {
    text: light ? '#737373' : '#85858b',
    textStrong: light ? '#525252' : '#a1a1a6',
    grid: light ? 'rgba(23,23,23,0.06)' : 'rgba(237,237,237,0.05)',
    legendText: light ? '#525252' : '#a1a1a6',
    tick: light ? '#737373' : '#85858b',
    accent: light ? '#0f7a52' : '#3ccf91',
    neutral: light ? '#d4d4d8' : '#3a3a3d',
    neutralStrong: light ? '#a1a1aa' : '#5c5c61',
    negative: light ? '#dc2626' : '#e5484d',
  };
}

/** Shared tooltip config used by every chart in the app. */
export function chartTooltip() {
  const light = isLight();
  return {
    backgroundColor: light ? '#171717' : '#232325',
    titleColor: '#ededed',
    bodyColor: '#a1a1a6',
    borderColor: light ? 'rgba(23,23,23,0.2)' : 'rgba(237,237,237,0.1)',
    borderWidth: 1,
    padding: 10,
    cornerRadius: 8,
    titleFont: { family: 'Instrument Sans', weight: 500 as const },
    bodyFont: { family: 'IBM Plex Mono' },
  };
}
