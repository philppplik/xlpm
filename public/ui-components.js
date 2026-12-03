const paths={
  copy:'M9 9h11v11H9z M15 9V4H4v11h5',
  trash:'M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 10v7 M14 10v7'
};
export function iconButton(icon,label){
  const button=document.createElement('button');
  button.type='button';button.className='button button--secondary button--icon-only xlpm-icon-button';
  button.title=label;button.setAttribute('aria-label',label);
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
  path.setAttribute('d',paths[icon]);path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','1.75');path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');
  svg.append(path);button.append(svg);return button;
}
