(function () {
  try {
    var theme = localStorage.getItem('echo.theme');
    if (theme !== 'light' && theme !== 'dark') {
      theme = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    }
    var motion = localStorage.getItem('echo.motion');
    if (['full', 'balanced', 'reduced', 'off'].indexOf(motion) === -1) {
      motion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'reduced'
        : 'balanced';
    }
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.setAttribute('data-motion', motion);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'light' ? '#f4fff8' : '#040a07');
  } catch (e) {}
})();
