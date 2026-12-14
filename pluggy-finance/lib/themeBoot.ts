const KEY = "pf_theme";
/** Script que roda antes da página aparecer, para não piscar o tema errado. */
export const THEME_BOOT = `(function(){try{var m=localStorage.getItem('${KEY}')||'auto';var d=m==='dark'||(m==='auto'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.dataset.theme=d?'dark':'light';}catch(e){document.documentElement.dataset.theme='dark';}})();`;
