// A tap on a [data-quack] duck that is not in a link quacks (docs/plans/done/2026-12-05-hugo-tiles.md H22).
const p=[];let n=0;
document.addEventListener("click",e=>{const d=e.target instanceof Element&&e.target.closest("[data-quack]");if(!d||d.closest("a"))return;
if(!p.length)for(let i=0;i<3;i++)p.push(new Audio("/sounds/duck_quack.mp3"));const a=p[n++%3];a.currentTime=0;a.play().catch(()=>{})});
