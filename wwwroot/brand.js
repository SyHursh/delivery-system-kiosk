function brandLogoFallbackSVG(text) {
  const svg = `
  <svg xmlns="http://www.w3.org/2000/svg" width="420" height="120" viewBox="0 0 420 120">
    <defs>
      <linearGradient id="g" x1="0" x2="1" y1="0" y2="1">
        <stop offset="0%" stop-color="#FFE38F"/>
        <stop offset="100%" stop-color="#FF6A00"/>
      </linearGradient>
    </defs>
    <rect width="100%" height="100%" fill="#0f0f12"/>
    <g>
      <text x="50%" y="58" text-anchor="middle" font-size="36" font-weight="800" fill="url(#g)" font-family="Inter,Segoe UI,Arial,sans-serif">${text}</text>
      <text x="50%" y="98" text-anchor="middle" font-size="16" fill="#FFA86B" font-family="Inter,Segoe UI,Arial,sans-serif">On The Wings</text>
    </g>
  </svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

function applyBrandLogos() {
  const imgs = document.querySelectorAll('img[data-brand-logo]');
  imgs.forEach(img => {
    const src = '/images/logo.png';
    const fallback = brandLogoFallbackSVG('On The Wings');
    img.onerror = () => { img.src = fallback; };
    img.src = src;
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', applyBrandLogos);
} else {
  applyBrandLogos();
}
