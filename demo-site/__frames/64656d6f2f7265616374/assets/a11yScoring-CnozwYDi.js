function t(r){let e=0;for(const n of r)n==="error"?e+=25:n==="warning"?e+=10:e+=3;return Math.max(0,Math.min(100,Math.round(100-e)))}function i(r){return t(r.map(e=>e.severity))}export{i as a};
