// Chart.js color helpers — ported from js/app.js `chartColors()` (line 2235).
// Reads body.classList so the theme matches the current dark/light state.

export function isLight(): boolean {
  return typeof document !== 'undefined' && document.body.classList.contains('light');
}

export function chartColors() {
  const light = isLight();
  return {
    text: light ? '#737373' : '#7d877f',
    textStrong: light ? '#525252' : '#9aa39e',
    grid: light ? 'rgba(23,23,23,0.06)' : 'rgba(238,241,238,0.05)',
    legendText: light ? '#525252' : '#9aa39e',
    tick: light ? '#737373' : '#7d877f',
    accent: light ? '#0f7a52' : '#4fe3a3',
    neutral: light ? '#d4d4d8' : '#2c302e',
    neutralStrong: light ? '#a1a1aa' : '#4f5652',
    negative: light ? '#dc2626' : '#e5484d',
  };
}

/** Shared tooltip config used by every chart in the app. */
export function chartTooltip() {
  const light = isLight();
  return {
    backgroundColor: light ? '#171717' : '#181a19',
    titleColor: '#eef1ee',
    bodyColor: '#9aa39e',
    borderColor: light ? 'rgba(23,23,23,0.2)' : 'rgba(238,241,238,0.1)',
    borderWidth: 1,
    padding: 10,
    cornerRadius: 8,
    titleFont: { family: 'Geist', weight: 500 as const },
    bodyFont: { family: 'Geist Mono' },
  };
}
